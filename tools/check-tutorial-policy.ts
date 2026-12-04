import assert from 'node:assert/strict'
import { tutorialSeenForVisit } from '../src/server/tutorialPolicy'

let saved: string | undefined = '1'
let flag = 'true'
let reads = 0
const visit = () => tutorialSeenForVisit(async () => saved, async key => {
  assert.equal(key, 'FORCE_TUTORIAL')
  reads++
  return flag
})

assert.equal(await visit(), false, 'returning player gets the tutorial when forced')
assert.equal(saved, '1', 'forcing does not clear tutorial history')
flag = ' TRUE '
assert.equal(await visit(), false)
for (flag of ['false', '', 'invalid']) {
  assert.equal(await visit(), true, 'returning player skips tutorial when flag is disabled')
}
saved = undefined
flag = ''
assert.equal(await visit(), false, 'new players still get the tutorial by default')
flag = 'true'
assert.equal(await visit(), false, 'new players get the tutorial when forced')
saved = '1'
flag = 'false'
assert.equal(await visit(), true, 'disabling force restores saved history')
assert.equal(reads, 8, 'the flag is fetched on each visit')
assert.equal(await tutorialSeenForVisit(async () => '1', async () => { throw new Error('Storage unavailable') }), true)

console.log('Tutorial policy checks passed')
