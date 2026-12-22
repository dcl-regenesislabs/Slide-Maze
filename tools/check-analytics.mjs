// Run with node tools/check-analytics.mjs. No events leave this process.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { runInNewContext } from 'node:vm'
import { setImmediate as flush } from 'node:timers/promises'

const { outputFiles } = await build({
  entryPoints: ['src/analytics/analytics.ts'], bundle: true, format: 'cjs',
  external: ['~system/*', '@dcl/sdk/server'], write: false
})

let now = 100000
let setting = ''
const events = []
const visited = new Map()
function server(baseUrl, isPreview = false, overrides = {}) {
  const imports = {
    '~system/Runtime': { getRealm: async () => ({ realmInfo: { baseUrl, isPreview } }) },
    '@dcl/sdk/server': {
      EnvVar: { get: async () => setting },
      Storage: { player: { get: async id => visited.get(id) ?? null, set: async (id, key, value) => visited.set(id, value), ...overrides.storage } }
    },
    '~system/SignedFetch': { signedFetch: async ({ init }) => {
      events.push(JSON.parse(init.body))
      return overrides.send ? overrides.send() : { ok: true }
    } }
  }
  const module = { exports: {} }
  runInNewContext(outputFiles[0].text, {
    module, require: id => imports[id], console, Date: class extends Date { static now() { return now } }
  })
  return module.exports
}

for (const api of [server('localhost', true), server('https://worlds.decentraland.zone')]) {
  api.startSession('0xABC', 1, false)
}
await flush()
assert.equal(events.length, 0)
assert.equal(visited.size, 0)

const api = server('https://worlds.decentraland.org')
const start = () => api.startSession('0xABC', 1, false)
start()
start()
await flush()
assert.equal(events.length, 1)
assert.equal(events[0].properties.is_new_user, true)
now += 5000
api.endDisconnectedSessions(new Set())
await flush()
assert.equal(events.length, 1)
now += 7000
api.endDisconnectedSessions(new Set(['0xabc']))
api.endDisconnectedSessions(new Set())
await flush()
assert.equal(events.length, 1)
now += 5000
api.endDisconnectedSessions(new Set())
await flush()
assert.equal(events[1].properties.duration_seconds, 12)
start()
await flush()
assert.equal(events[2].properties.is_new_user, false)
for (const index of [0, 0, -1, 99, 2, undefined, undefined, 3]) api.tutorialEvent('0xABC', index)
await flush()
assert.deepEqual(events.slice(3).map(e => e.properties.step ?? e.event), ['lobby', 'push1', 'tutorial completed'])
assert.ok(events.every(e => e.distinct_id === '0xabc' && e.properties.game === 'slidemaze' && e.properties.$lib === 'dcl-sdk7-custom'))
for (const [value, expected] of [['false', 6], ['', 6], ['true', 7]]) {
  now += 61000
  setting = value
  api.trackServerEvent('0xabc', 'level reached', { level: 5 })
  await flush()
  assert.equal(events.length, expected)
}

const fail = async () => { throw new Error('Unavailable') }
for (const [storage, expected] of [[{ get: fail }, false], [{ set: fail }, true]]) {
  const isolated = server('https://worlds.decentraland.org', false, { storage })
  isolated.startSession('0x123', 1, false)
  await flush()
  assert.equal(events.at(-1).distinct_id, '0x123')
  assert.equal(events.at(-1).event, 'session started')
  assert.equal(events.at(-1).properties.is_new_user, expected)
}

// An outage cannot occupy the gameplay slots or create an unbounded backlog.
const held = []
const slow = server('https://worlds.decentraland.org', false, {
  send: () => new Promise((resolve, reject) => held.push({ resolve, reject }))
})
const before = events.length
for (let i = 0; i < 50; i++) slow.trackServerEvent('0xabc', 'level completed', { level: i })
await flush()
assert.equal(held.length, 2)
const originalTime = now
now += 5000
held.shift().reject(new Error('Expected simulated outage'))
await flush()
assert.equal(held.length, 2)
assert.equal(events.at(-1).properties.level, 2)
assert.equal(events.at(-1).timestamp, new Date(originalTime).toISOString())
while (held.length) {
  assert.ok(held.length <= 2)
  held.shift().resolve({ ok: true })
  await flush()
}
assert.equal(events.length - before, 18)
console.log('Analytics checks passed')
