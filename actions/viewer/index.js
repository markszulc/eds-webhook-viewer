// Serves the live viewer page. It polls the sibling "events" action every few
// seconds and renders each webhook call as a card. Open it as:
//   https://<namespace>.adobeioruntime.net/api/v1/web/eds-webhook/viewer?key=VIEWER_KEY

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>EDS webhook viewer</title>
<style>
  :root { --bg:#0f1115; --card:#181b22; --line:#2a2f3a; --text:#e6e8ee; --dim:#8b93a7;
          --accent:#eb1000; --ok:#2fbf71; --warn:#f5a524; --preview:#4c8dff; --live:#2fbf71; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text);
         font:14px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif; }
  header { position:sticky; top:0; z-index:2; background:rgba(15,17,21,.92); backdrop-filter:blur(6px);
           border-bottom:1px solid var(--line); padding:14px 20px; display:flex; gap:16px; align-items:center; flex-wrap:wrap; }
  h1 { font-size:16px; margin:0; font-weight:600; }
  .pulse { width:10px; height:10px; border-radius:50%; background:var(--dim); }
  .pulse.on { background:var(--ok); box-shadow:0 0 0 0 rgba(47,191,113,.6); animation:p 2s infinite; }
  @keyframes p { 70% { box-shadow:0 0 0 10px rgba(47,191,113,0);} 100% { box-shadow:0 0 0 0 rgba(47,191,113,0);} }
  .meta { color:var(--dim); font-size:12px; }
  .spacer { flex:1; }
  button { background:transparent; color:var(--text); border:1px solid var(--line); border-radius:6px;
           padding:6px 12px; font:inherit; cursor:pointer; }
  button:hover { border-color:var(--dim); }
  main { max-width:1100px; margin:0 auto; padding:20px; }
  .empty { color:var(--dim); text-align:center; padding:80px 20px; border:1px dashed var(--line); border-radius:10px; }
  .call { background:var(--card); border:1px solid var(--line); border-radius:10px; margin-bottom:14px; overflow:hidden; }
  .call.fresh { border-color:var(--accent); animation:fade 4s forwards; }
  @keyframes fade { to { border-color:var(--line); } }
  .call-head { display:flex; gap:12px; align-items:baseline; padding:12px 16px; border-bottom:1px solid var(--line); flex-wrap:wrap; }
  .call-head strong { font-weight:600; }
  .err { color:var(--warn); font-size:12px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { text-align:left; padding:7px 16px; border-bottom:1px solid var(--line); vertical-align:top; }
  th { color:var(--dim); font-weight:500; font-size:11px; text-transform:uppercase; letter-spacing:.04em; }
  tr:last-child td { border-bottom:none; }
  td.path { font-family:ui-monospace,Menlo,monospace; word-break:break-all; }
  .tag { display:inline-block; padding:1px 7px; border-radius:4px; font-size:11px; font-weight:600;
         background:#2a2f3a; text-transform:uppercase; }
  .tag.preview { background:rgba(76,141,255,.18); color:var(--preview); }
  .tag.live { background:rgba(47,191,113,.18); color:var(--live); }
  details { padding:0 16px 12px; }
  summary { cursor:pointer; color:var(--dim); font-size:12px; padding-top:10px; }
  pre { background:#0b0d11; border:1px solid var(--line); border-radius:6px; padding:10px; overflow:auto;
        font-size:12px; max-height:320px; }
  .none { color:var(--dim); padding:10px 16px; font-size:13px; }
</style>
</head>
<body>
<header>
  <span id="pulse" class="pulse"></span>
  <h1>EDS webhook viewer</h1>
  <span class="meta" id="status">Connecting...</span>
  <span class="spacer"></span>
  <span class="meta">Polling every 5s. AEM batches changes, so expect up to ~1 min delay.</span>
  <button id="clear" type="button">Clear history</button>
</header>
<main id="list"><div class="empty">Waiting for the first webhook call.<br>Go preview or publish something.</div></main>
<script>
(function () {
  var qs = window.location.search;               // carries ?key=... through to the feed
  var FEED = 'events' + qs;                       // sibling action in the same package
  var seen = new Set();
  var first = true;
  var list = document.getElementById('list');
  var statusEl = document.getElementById('status');
  var pulse = document.getElementById('pulse');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function fmtTime(v) {
    if (v === undefined || v === null || v === '') return '';
    var d = new Date(v);
    return isNaN(d) ? String(v) : d.toLocaleTimeString();
  }
  function routeTag(route) {
    var r = String(route || '?');
    var cls = 'tag';
    if (/preview/i.test(r)) cls += ' preview';
    if (/live|publish/i.test(r)) cls += ' live';
    return el('span', cls, r);
  }
  function entryPath(e) {
    if (e.path) return e.path;
    if (Array.isArray(e.paths)) return e.paths.join(', ');
    return '';
  }

  function renderCall(call, isFresh) {
    var card = el('section', 'call' + (isFresh ? ' fresh' : ''));
    var head = el('div', 'call-head');
    head.appendChild(el('strong', null, fmtTime(call.receivedAt)));
    head.appendChild(el('span', 'meta', (call.org || '?') + ' / ' + (call.site || '?')));
    head.appendChild(el('span', 'meta', (call.entries || []).length + ' change(s)'));
    if (call.error) head.appendChild(el('span', 'err', call.error));
    card.appendChild(head);

    var entries = call.entries || [];
    if (!entries.length) {
      card.appendChild(el('div', 'none', 'Webhook hit, no log entries returned.'));
    } else {
      var table = el('table');
      var thead = el('thead'); var hr = el('tr');
      ['Time', 'Route', 'Method', 'Path', 'User', 'Status'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
      thead.appendChild(hr); table.appendChild(thead);
      var tbody = el('tbody');
      entries.forEach(function (e) {
        var tr = el('tr');
        tr.appendChild(el('td', null, fmtTime(e.timestamp)));
        var tdR = el('td'); tdR.appendChild(routeTag(e.route)); tr.appendChild(tdR);
        tr.appendChild(el('td', null, e.method || ''));
        tr.appendChild(el('td', 'path', entryPath(e)));
        tr.appendChild(el('td', null, e.user || ''));
        tr.appendChild(el('td', null, e.status || ''));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      card.appendChild(table);
    }
    var det = el('details');
    det.appendChild(el('summary', null, 'Raw JSON'));
    det.appendChild(el('pre', null, JSON.stringify(call, null, 2)));
    card.appendChild(det);
    return card;
  }

  function render(calls) {
    if (!calls.length) {
      list.replaceChildren(el('div', 'empty', 'Waiting for the first webhook call. Go preview or publish something.'));
      return;
    }
    var frag = document.createDocumentFragment();
    calls.forEach(function (c) {
      var id = c.receivedAt + '|' + c.org + '|' + c.site;
      var fresh = !first && !seen.has(id);
      seen.add(id);
      frag.appendChild(renderCall(c, fresh));
    });
    list.replaceChildren(frag);
    first = false;
  }

  function poll() {
    fetch(FEED, { cache: 'no-store' })
      .then(function (r) {
        if (r.status === 401) throw new Error('Unauthorized: add ?key=YOUR_VIEWER_KEY to the URL');
        if (!r.ok) throw new Error('Feed error ' + r.status);
        return r.json();
      })
      .then(function (data) {
        render(data.calls || []);
        pulse.classList.add('on');
        statusEl.textContent = 'Live. Last checked ' + new Date().toLocaleTimeString() + ', ' + (data.calls || []).length + ' call(s) stored';
      })
      .catch(function (err) {
        pulse.classList.remove('on');
        statusEl.textContent = err.message;
      });
  }

  document.getElementById('clear').addEventListener('click', function () {
    if (!confirm('Clear all stored webhook calls?')) return;
    fetch(FEED, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clear: true }) })
      .then(function () { seen.clear(); poll(); });
  });

  poll();
  setInterval(poll, 5000);
})();
</script>
</body>
</html>`

async function main () {
  return {
    statusCode: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff'
    },
    body: HTML
  }
}

exports.main = main
