# EDS webhook viewer (App Builder hello world)

Leave a browser tab open, preview or publish in your Edge Delivery site, and watch the changes land.

```
 AEM Edge Delivery ──POST {org,site,nextToken}──▶ webhook action ──GET log?nextToken──▶ api.aem.live
                                                       │
                                                       ▼
                                               App Builder State
                                                       ▲
 Browser tab ──every 5s──▶ events action ──────────────┘
      ▲
      └── viewer action (serves the HTML page)
```

Three web actions in one package (`eds-webhook`):

| Action    | Who calls it        | What it does |
|-----------|---------------------|--------------|
| `webhook` | AEM                 | Checks the secret, uses `nextToken` to page through the Admin API log, saves the result to State |
| `events`  | The viewer page     | Returns the last 50 webhook calls as JSON (POST `{"clear":true}` wipes them) |
| `viewer`  | You, in a browser   | Live page that polls `events` |

Why State? Actions are stateless, so the webhook action needs somewhere to leave events for the page to pick up. App Builder State comes with every workspace, no setup.

**Set expectations for the demo:** the webhook payload is only a cursor, not the change itself. AEM calls you at most once a minute and batches everything since the last call. So you'll preview a page and see it show up within roughly a minute, not instantly.

---

## 0. What you need

- Node 20+ and the AIO CLI: `npm install -g @adobe/aio-cli`
- An Adobe Developer Console org with App Builder entitlement
- Admin role on the Edge Delivery site (`org` / `site`) you want to watch
- Your site's `org` and `site` names, e.g. `main--website--acme.aem.page` means org `acme`, site `website`

## 1. Create the App Builder project

1. Go to https://developer.adobe.com/console, **Create new project from template** → **App Builder**.
2. Name it something like `EDS Webhook Viewer`. Keep the default `Stage` workspace.

## 2. Bind this code to that workspace and deploy once

```bash
cd eds-webhook-viewer
npm install
aio login
aio app use          # pick your org → the project → Stage. This writes .env and .aio
```

Open `.env` and paste the three variables from `.env.example` underneath the `AIO_*` lines. Set `VIEWER_KEY` to any random string now (`openssl rand -hex 16`). Leave the other two blank for the moment.

```bash
aio app deploy
```

The output lists three URLs like:

```
https://<namespace>.adobeioruntime.net/api/v1/web/eds-webhook/webhook
https://<namespace>.adobeioruntime.net/api/v1/web/eds-webhook/events
https://<namespace>.adobeioruntime.net/api/v1/web/eds-webhook/viewer
```

Open the viewer with your key: `.../eds-webhook/viewer?key=<VIEWER_KEY>`. You should see "Waiting for the first webhook call" and a green dot.

**Smoke test before touching AEM** (secret blank, so no auth needed yet):

```bash
curl -i -X POST "https://<namespace>.adobeioruntime.net/api/v1/web/eds-webhook/webhook" \
  -H 'content-type: application/json' \
  -d '{"org":"acme","site":"website","nextToken":"test"}'
```

You get `204`, and within 5s a card appears in the viewer with an error like `ADMIN_API_TOKEN is not configured` or `Log fetch failed: HTTP 401`. That's fine, it proves the pipe works end to end.

## 3. Get an Admin API key that can read logs

You need an auth token to call the Admin API for setup. Easiest: sign in at https://admin.hlx.page/login (or via Sidekick) and copy the `auth_token` cookie value. Use it as `{your-auth-token}` below.

Create a site API key for the webhook action to use:

```bash
curl -X POST https://admin.hlx.page/config/{org}/sites/{site}/apiKeys.json \
  -H 'content-type: application/json' \
  -H 'x-auth-token: {your-auth-token}' \
  --data '{ "description": "webhook viewer - log reader", "roles": ["publish"] }'
```

Copy `value` from the response into `.env` as `ADMIN_API_TOKEN`. It's shown once only.

> If the viewer later shows `Log fetch failed: HTTP 403`, the role doesn't have log read permission. Recreate the key with `"roles": ["admin"]`.

## 4. Create a site secret (recommended)

This is what AEM sends in the `authorization` header so randoms can't hit your webhook.

```bash
curl -X POST https://admin.hlx.page/config/{org}/sites/{site}/secrets.json \
  -H 'x-auth-token: {your-auth-token}'
```

The response has an `id` and a `value`. Put `value` in `.env` as `WEBHOOK_SECRET` and keep the `id` for the next step. (You can also manage secrets at https://tools.aem.live if you prefer a UI.)

Redeploy so the action picks up both values:

```bash
aio app deploy
```

## 5. Register the webhook with AEM

```bash
curl -X POST https://api.aem.live/{org}/sites/{site}/config/webhooks.json \
  -H 'content-type: application/json' \
  -H 'x-auth-token: {your-auth-token}' \
  --data '{
    "secretId": "<secret id from step 4>",
    "url": "https://<namespace>.adobeioruntime.net/api/v1/web/eds-webhook/webhook"
  }'
```

You get back an `id` for the registration. Keep it so you can remove it later.

## 6. Demo it

1. Open `.../eds-webhook/viewer?key=<VIEWER_KEY>` and leave it up.
2. In your authoring environment, edit a page, hit **Preview**, then **Publish**.
3. Within about a minute a card appears (red outline = new) with rows for each change: time, route (`preview` / `live`), method, path, user, status. Expand **Raw JSON** to show the full log entries.

## Troubleshooting

| What you see | Cause |
|---|---|
| Viewer says `Unauthorized: add ?key=...` | Missing or wrong `?key=` in the URL |
| Nothing ever arrives | Check registration with `GET https://api.aem.live/{org}/sites/{site}/config/webhooks.json`. Check logs with `aio rt activation list` then `aio rt activation logs <id>` |
| Card shows `Log fetch failed: HTTP 401` | `ADMIN_API_TOKEN` wrong or expired, or you didn't redeploy after editing `.env` |
| Card shows `HTTP 403` | API key role can't read logs, see step 3 |
| Webhook returns 401 in activation logs | `WEBHOOK_SECRET` doesn't match the secret whose `id` you registered |

Live logs while you click around: `aio app logs --tail` (or `aio rt activation poll`).

## Clean up

```bash
curl -X DELETE https://api.aem.live/{org}/sites/{site}/config/webhooks/{id}.json \
  -H 'x-auth-token: {your-auth-token}'
aio app undeploy
```

## Notes

- The viewer and feed are public URLs guarded only by `VIEWER_KEY`. Log entries include author emails, so treat the link like a password and don't put it on a slide.
- History is the last 50 calls, kept for 7 days. Change the limits at the top of `actions/lib/store.js`.
- If State write fails the webhook returns 500, so AEM doesn't advance its cursor and resends those changes on the next call.
