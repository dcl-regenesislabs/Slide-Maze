import assert from 'node:assert/strict'
import { LEVELS, levelCode } from '../src/game/levels'
import { createState, push } from '../src/game/logic'
import { solve } from '../src/game/solver'
import { encodeTestPush, MAX_TEST_PUSHES, publicLevelId, publicLevelName, verifyTestProof } from '../src/shared/publication'
import { cleanName } from '../src/shared/names'
import { beginTestProof, finishTestProof, leaveTestProof, recordTestPush, resetTestProof, testProof } from '../src/game/testProof'

const owner='0x'+ 'a'.repeat(36)+'abcd'
const other='0x'+ 'b'.repeat(36)+'abcd'
const name=publicLevelName('An excessively long level title that needs clipping',owner)
assert.ok(name.endsWith(' #ABCD'))
assert.equal(name,cleanName(name),'catalog cleaning preserves creator suffix')
assert.ok(!publicLevelName('<>\n',owner))
assert.equal(publicLevelId(owner,name,'same'),publicLevelId(owner.toUpperCase(),name,'same'))
assert.notEqual(publicLevelId(owner,name,'same'),publicLevelId(other,name,'same'),'same last four cannot collide')
assert.notEqual(publicLevelId(owner,name,'one'),publicLevelId(owner,name,'two'),'different layouts are immutable revisions')

for(const level of LEVELS){
  let state=createState(level)
  const sol=solve(level)
  assert.ok(sol.solvable)
  let proof=''
  const code=levelCode(level)
  beginTestProof(code)
  for(const step of sol.steps){
    const index=state.blocks.findIndex(b=>b.x===step.block.x&&b.y===step.block.y)
    proof+=encodeTestPush(index,step.dir)
    const res=push(state,index,step.dir)
    assert.ok(res.moved&&!res.fell)
    recordTestPush(code,index,step.dir,false)
    state=res.state
  }
  finishTestProof(code)
  assert.equal(testProof.proof,proof)
  assert.ok(verifyTestProof(level,proof),level.name)
  assert.ok(!verifyTestProof(level,proof.slice(0,-3)),'incomplete solve rejected')
  assert.ok(!verifyTestProof(level,'zzN'+proof),'out-of-range block rejected')
  assert.ok(!verifyTestProof(level,proof+'00N'),'extra moves after solve rejected')
  assert.ok(!verifyTestProof(level,'00N'.repeat(MAX_TEST_PUSHES+1)),'bounded transcript')
  leaveTestProof(code)
  assert.equal(testProof.code,code,'return from successful test preserves approval')
  leaveTestProof(code+'changed')
  assert.equal(testProof.code,'','editing invalidates approval')
  beginTestProof(code)
  recordTestPush(code,0,'N',false)
  resetTestProof(code)
  assert.equal(testProof.runningProof,'','restart clears old pushes')
}
console.log('Publication: wallet suffix, unique revision IDs, verified playtest replay, invalid attempts and edit/restart invalidation passed.')
