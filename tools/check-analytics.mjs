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
function server(baseUrl, isPreview = false) {
  const imports = {
    '~system/Runtime': { getRealm: async () => ({ realmInfo: { baseUrl, isPreview } }) },
    '@dcl/sdk/server': {
      EnvVar: { get: async () => setting },
      Storage: { player: { get: async id => visited.get(id), set: async (id, key, value) => visited.set(id, value) } }
    },
    '~system/SignedFetch': { signedFetch: async ({ init }) => {
      events.push(JSON.parse(init.body))
      return { ok: true }
    } }
  }
  const module = { exports: {} }
  runInNewContext(outputFiles[0].text, {
    module, require: id => imports[id], console, Date: class extends Date { static now() { return now } }
  })
  return module.exports
}

for (const api of [server('localhost', true), server('https://worlds.decentraland.zone')]) {
  api.startSession('0xABC', 1, false, now)
}
await flush()
assert.equal(events.length, 0)
assert.equal(visited.size, 0)

const api = server('https://worlds.decentraland.org')
const start = () => api.startSession('0xABC', 1, false, now)
start()
start()
await flush()
assert.equal(events.length, 1)
assert.equal(events[0].properties.is_new_user, true)
now += 12000
api.endDisconnectedSessions(new Set(['0xabc']))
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
console.log('Analytics checks passed')
