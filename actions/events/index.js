// JSON feed for the viewer page.
//   GET  .../events?key=VIEWER_KEY              -> { calls: [...] }
//   POST .../events?key=VIEWER_KEY  {"clear":true}  -> wipes history
const { readCalls, clearCalls } = require('../lib/store')
const { safeEqual } = require('../lib/auth')

async function main (params) {
  if (params.VIEWER_KEY && !safeEqual(params.key, params.VIEWER_KEY)) {
    return { statusCode: 401, body: { error: 'unauthorized' } }
  }

  try {
    if (params.__ow_method === 'post' && params.clear === true) {
      await clearCalls()
      return { statusCode: 200, body: { cleared: true } }
    }
    const calls = await readCalls()
    return {
      statusCode: 200,
      headers: { 'cache-control': 'no-store' },
      body: { calls }
    }
  } catch (e) {
    console.error(e)
    return { statusCode: 500, body: { error: 'could not read events' } }
  }
}

exports.main = main
