// Select one offline preview mode before the SDK starts its compiler/watch.
// One checkout has one generated bundle; don't change mode mid-preview.
import { readFileSync, writeFileSync } from 'node:fs'

const mode = process.argv[2]
if (!['on', 'editor', 'tutorial', 'rewards', 'off'].includes(mode)) throw new Error('Expected editor, tutorial, rewards or off')
const file = new URL('../src/game/debug.ts', import.meta.url)
const before = readFileSync(file, 'utf8')
function flag(source, key, value) {
  const pattern = new RegExp(`export const ${key} = (true|false)\\b`)
  if (!pattern.test(source)) throw new Error(`${key} flag not found`)
  return source.replace(pattern, `export const ${key} = ${value}`)
}
let after = flag(before, 'DEBUG_EDITOR', mode === 'on' || mode === 'editor')
after = flag(after, 'DEBUG_TUTORIAL', mode === 'tutorial')
after = flag(after, 'DEBUG_REWARDS', mode === 'rewards') // every other mode (deploy included) turns it off
if (before !== after) writeFileSync(file, after)
