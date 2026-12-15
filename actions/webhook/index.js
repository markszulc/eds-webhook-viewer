// AEM Edge Delivery calls this action (at most once a minute) with:
//   { "org": "acme", "site": "website", "nextToken": "..." }
// The payload is only a cursor. We use it to page through the Admin API log
// endpoint and pull the actual changes, then stash everything in State so the
// viewer page can show it.
const { addCall } = require('../lib/store')
const { safeEqual } = require('../lib/auth')

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,99}$/i
const ALLOWED_HOSTS = ['api.aem.live', 'admin.hlx.page']
const MAX_PAGES = 10

async function fetchLogEntries (org, site, nextToken, apiToken) {
  let url = `https://api.aem.live/${org}/sites/${site}/log/?nextToken=${encodeURIComponent(nextToken)}`
  const entries = []
  for (let page = 0; url && page < MAX_PAGES; page++) {
    // eslint-disable-next-line no-await-in-loop
    const res = await fetch(url, {
      headers: { 'x-auth-token': apiToken, 'content-type': 'application/json' }
    })
    if (!res.ok) {
      return { entries, error: `Log fetch failed: HTTP ${res.status}` }
    }
    // eslint-disable-next-line no-await-in-loop
    const json = await res.json()
    entries.push(...(json.entries || []))
    url = json.links && json.links.next
    // Never follow a "next" link off the Admin API (it gets our token).
    if (url && !ALLOWED_HOSTS.includes(new URL(url).hostname)) {
      return { entries, error: 'Stopped: next link pointed at an unexpected host' }
    }
  }
  return { entries }
}

async function main (params) {
  const headers = params.__ow_headers || {}

  // 1. Check the shared secret, if one is configured.
  if (params.WEBHOOK_SECRET) {
    const expected = `token ${params.WEBHOOK_SECRET}`
    if (!safeEqual(headers.authorization, expected)) {
      return { statusCode: 401, body: { error: 'unauthorized' } }
    }
  }

  // 2. Read the payload (App Builder merges the JSON body into params).
  const { org, site, nextToken } = params
  const call = {
    receivedAt: new Date().toISOString(),
    org: typeof org === 'string' ? org : null,
    site: typeof site === 'string' ? site : null,
    hasToken: Boolean(nextToken),
    entries: []
  }

  // 3. Pull the real changes from the log endpoint.
  if (!NAME_RE.test(call.org || '') || !NAME_RE.test(call.site || '') || typeof nextToken !== 'string') {
    call.error = 'Payload missing or invalid org / site / nextToken'
  } else if (!params.ADMIN_API_TOKEN) {
    call.error = 'ADMIN_API_TOKEN is not configured'
  } else {
    try {
      const { entries, error } = await fetchLogEntries(call.org, call.site, nextToken, params.ADMIN_API_TOKEN)
      call.entries = entries
      call.entryCount = entries.length
      if (error) call.error = error
    } catch (e) {
      call.error = 'Log fetch threw an error'
      console.error(e)
    }
  }

  // 4. Save for the viewer. If saving fails, return 500 so AEM keeps its
  //    cursor where it was and re-sends these changes next time.
  try {
    await addCall(call)
  } catch (e) {
    console.error('State write failed', e)
    return { statusCode: 500, body: { error: 'storage failed' } }
  }

  console.info(`Webhook: ${call.org}/${call.site}, ${call.entries.length} entries${call.error ? `, error: ${call.error}` : ''}`)
  return { statusCode: 204 }
}

exports.main = main
