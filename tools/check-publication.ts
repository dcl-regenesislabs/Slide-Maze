import { CommunityRepository, CommunityStorage } from '../src/server/communityRepository'
import { communityLevelKey, normalizePublished } from '../src/shared/community'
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

// Integration: a verified revision is searchable immediately in a catalog
// that was already loaded, and retrying it does not create a duplicate.
const values=new Map<string,unknown>()
const storage:CommunityStorage={
  async getValues({prefix,offset,limit}){
    const entries=[...values.entries()].filter(([key])=>key.startsWith(prefix))
    return {data:entries.slice(offset,offset+limit).map(([key,value])=>({key,value})),pagination:{offset,total:entries.length}}
  },
  async set(key,value){values.set(key,value);return true}
}
const repo=new CommunityRepository(storage)
assert.equal((await repo.page('',0,other)).total,0)
const code=levelCode(LEVELS[0]),publicName=publicLevelName('New icy puzzle',owner)
const record={id:publicLevelId(owner,publicName,code),owner,name:publicName,author:'Creator',code,publishedAt:Date.now()}
assert.deepEqual(normalizePublished(record),record)
assert.equal(await repo.publishVerified(record),true)
assert.equal(await repo.publishVerified(record),true)
assert.equal(values.size,1)
assert.deepEqual(values.get(communityLevelKey(record.id)),record)
const found=await repo.page('New icy puzzle',0,other)
assert.equal(found.total,1)
assert.equal(found.items[0].name,'New icy puzzle #ABCD')
assert.equal((await repo.detail(record.id,other))?.code,code)
console.log('Publication -> live Community Levels catalog integration passed.')

// A valid solve can cover all plates before the player can reach the exit.
// The extra push clearing the exit is part of the proof, not padding.
import { parseLevel } from '../src/game/grid'
import { isSolved, canReachExit } from '../src/game/logic'
const blockedExit=parseLevel('Blocked exit',[
  'SSSSSSS',
  'S@..SSS',
  'S.BPSSS',
  'S..B..S',
  'SSS.SSS',
  'SSS.SSS',
  'SSSESSS'
])
const partial=push(createState(blockedExit),0,'E')
assert.ok(partial.moved&&isSolved(partial.state))
assert.equal(canReachExit(partial.state,{x:2,y:2}),false)
assert.equal(verifyTestProof(blockedExit,'00E'),false)
assert.equal(verifyTestProof(blockedExit,'00E01E'),true)
assert.equal(verifyTestProof(blockedExit,'00E01E01W'),false)

// The cap is persistent and enforced inside the serialized repository write.
// Concurrent requests cannot each consume the final slot; retries of an
// existing revision still succeed after the cap has been reached.
import { MAX_PUBLISHED_LEVELS } from '../src/shared/community'
const records=Array.from({length:MAX_PUBLISHED_LEVELS},(_,i)=>({...record,id:'cap-'+i,name:'Cap '+i}))
const results=await Promise.all(records.map(r=>repo.publishVerifiedStatus(r)))
assert.equal(results.filter(x=>x==='published').length,MAX_PUBLISHED_LEVELS-1)
assert.equal(results.filter(x=>x==='limit').length,1)
assert.equal(await repo.publishVerifiedStatus(record),'published')
const reloaded=new CommunityRepository(storage)
assert.equal(await reloaded.publishVerifiedStatus({...record,id:'extra'}),'limit')
assert.equal(await repo.publishVerifiedStatus({...record,owner:other,id:'other-creator'}),'published')
// One public name per creator (#64): another layout under a name they already published is refused, whatever the case.
assert.equal(await repo.publishVerifiedStatus({...record,owner:other,id:'other-same-name',name:record.name.toUpperCase()+' '}),'nameTaken')
assert.equal(await repo.publishVerifiedStatus({...record,owner:other,id:'other-new-name',name:'Another name'}),'published')
console.log('Publication: blocked-exit replay and persistent per-creator cap passed.')
