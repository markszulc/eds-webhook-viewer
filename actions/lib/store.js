// Tiny wrapper around App Builder State (a key/value store every App Builder
// workspace gets for free). Actions are stateless, so this is how the webhook
// action hands events to the viewer.
const stateLib = require('@adobe/aio-lib-state')

const KEY = 'eds-webhook-calls'
const MAX_CALLS = 50 // keep the last 50 webhook invocations
const MAX_ENTRIES_PER_CALL = 50 // and at most 50 log entries per invocation
const MAX_BYTES = 900 * 1024 // State values are capped at 1MB
const TTL_SECONDS = 7 * 24 * 60 * 60 // keep a week of history

async function readCalls (state) {
  const s = state || (await stateLib.init())
  const res = await s.get(KEY)
  if (!res || !res.value) return []
  try {
    const parsed = JSON.parse(res.value)
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

async function addCall (call) {
  const state = await stateLib.init()
  const existing = await readCalls(state)
  call.entries = (call.entries || []).slice(0, MAX_ENTRIES_PER_CALL)
  let calls = [call, ...existing].slice(0, MAX_CALLS) // newest first
  let json = JSON.stringify(calls)
  while (Buffer.byteLength(json) > MAX_BYTES && calls.length > 1) {
    calls = calls.slice(0, -1)
    json = JSON.stringify(calls)
  }
  await state.put(KEY, json, { ttl: TTL_SECONDS })
}

async function clearCalls () {
  const state = await stateLib.init()
  await state.delete(KEY)
}

module.exports = { readCalls, addCall, clearCalls }
