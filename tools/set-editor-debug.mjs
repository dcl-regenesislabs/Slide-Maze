// Select the preview mode before the SDK starts its compiler/watch process.
// One checkout has one generated bundle; don't change the mode mid-preview.
import { readFileSync, writeFileSync } from 'node:fs'

const mode = process.argv[2]
if (mode !== 'on' && mode !== 'off') throw new Error('Expected on or off')
const file = new URL('../src/game/debug.ts', import.meta.url)
const before = readFileSync(file, 'utf8')
const after = before.replace(/export const DEBUG_EDITOR = (true|false)\b/, 'export const DEBUG_EDITOR = ' + (mode === 'on'))
if (before === after && !before.includes('export const DEBUG_EDITOR = ' + (mode === 'on'))) {
  throw new Error('Editor debug flag not found')
}
if (before !== after) writeFileSync(file, after)
