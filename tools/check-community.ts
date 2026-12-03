import assert from 'node:assert/strict'
import { CommunityCatalog, COMMUNITY_PAGE_SIZE, COMMUNITY_LEVEL_PREFIX, COMMUNITY_VOTE_PREFIX, communityCycleTarget, communityLevelKey, communityVoteKey, normalizeCommunityQuery, normalizePublished, parseCommunityCode, PublishedCommunityLevel } from '../src/shared/community'
import { CommunityRepository, CommunityStorage } from '../src/server/communityRepository'
import { encodeLevelCode } from '../src/game/levelCode'

const wallet = (n: number) => '0x' + n.toString(16).padStart(40,'0')
const code = encodeLevelCode(['#####','#@..#','#.B.#','#.P.#','##E##'])
const level = (i: number): PublishedCommunityLevel => ({id:'level-'+i,owner:wallet(100+i),name:'Ice maze '+i,author:i%2?'Juno':'Bram',code,publishedAt:100+i})
class FakeStorage implements CommunityStorage {
  values=new Map<string,unknown>()
  failRead=false
  failWrite=false
  writes=0
  async getValues({prefix,offset,limit}:{prefix:string;offset:number;limit:number}) {
    if(this.failRead)throw Error('Storage temporarily unavailable')
    const entries=[...this.values.entries()].filter(([key])=>key.startsWith(prefix))
    // deliberately force more than one page even for a small catalogue
    return {data:entries.slice(offset,offset+Math.min(limit,3)).map(([key,value])=>({key,value:structuredClone(value)})),pagination:{offset,total:entries.length}}
  }
  async set(key:string,value:unknown) {
    await Promise.resolve()
    if(this.failWrite)return false
    this.writes++
    this.values.set(key,structuredClone(value))
    return true
  }
}

async function main(){
  const parsed=parseCommunityCode('Test',code)
  assert.equal(parsed.width,5)
  assert.equal(parsed.blocks.length,1)
  assert.throws(()=>parseCommunityCode('bad','SM1-31x31-.999999999999999999999999-0000'))
  assert.throws(()=>parseCommunityCode('bad','SM1-2x2-@B/P.-0000'))
  assert.throws(()=>parseCommunityCode('bad',code.slice(0,-1)+'!'))
  assert.equal(normalizePublished({...level(1),id:'../../private'}),null)
  assert.equal(normalizePublished({...level(1),code:'broken'}),null)
  assert.equal(normalizePublished({...level(1),owner:'not-a-wallet'}),null)
  assert.equal(normalizePublished({...level(1),name:'<b>Maze</b>'})?.name,'b Maze /b')

  const storage=new FakeStorage()
  let now=10000
  const repo=new CommunityRepository(storage,()=>now)
  // Empty and unavailable are different: an unavailable storage request must never become an empty page.
  storage.failRead=true
  await assert.rejects(repo.page('',0,wallet(1)))
  storage.failRead=false
  assert.deepEqual(await repo.page('',0,wallet(1)),{items:[],offset:0,total:0})

  // Private editor drafts are not public catalog data.
  storage.values.set('levels',[level(99)])
  for(let i=0;i<13;i++) assert.equal(await repo.publishVerified(level(i)),true)
  assert.equal(await repo.publishVerified(level(0)),true)
  assert.equal(await repo.publishVerified({...level(0),name:'Changed layout name'}),false)
  assert.equal(await repo.publishVerified({...level(0),id:'bad/id'}),false)
  assert.equal(await repo.detail('level-99',wallet(1)),null)

  const first=await repo.page('',0,wallet(1))
  assert.equal(first.items.length,COMMUNITY_PAGE_SIZE)
  assert.equal(first.total,13)
  assert.equal(first.items[0].id,'level-12') // deterministic newest-first tie
  assert.equal((await repo.page('',10,wallet(1))).items.length,3)
  assert.equal((await repo.page('',999,wallet(1))).offset,10)
  assert.equal((await repo.page('juno',0,wallet(1))).total,6)
  assert.equal((await repo.page('ICE MAZE 12',0,wallet(1))).items[0].id,'level-12')
  assert.equal((await repo.page('level-7',0,wallet(1))).items[0].id,'level-7')
  assert.equal((await repo.page(code,0,wallet(1))).total,13)
  assert.equal(normalizeCommunityQuery('😀'.repeat(100)).length,160)
  assert.equal((await repo.page('not matching',0,wallet(1))).total,0)
  // A single pair of carousel arrows covers all results, including a one-item final page.
  assert.deepEqual(communityCycleTarget(0,9,13,1),{offset:10,index:0})
  assert.deepEqual(communityCycleTarget(10,0,13,-1),{offset:0,index:9})
  assert.deepEqual(communityCycleTarget(10,2,13,1),{offset:0,index:0})
  assert.deepEqual(communityCycleTarget(0,0,13,-1),{offset:10,index:2})
  assert.deepEqual(communityCycleTarget(10,0,11,-1),{offset:0,index:9})
  assert.equal(communityCycleTarget(0,0,1,1),null)
  assert.equal(communityCycleTarget(0,0,0,-1),null)

  // Concurrent votes on the same puzzle must both persist, and repeated requests are idempotent.
  const [v1,v2]=await Promise.all([repo.vote('level-1',wallet(1),1),repo.vote('level-1',wallet(2),1)])
  assert.equal(v1?.likes,1)
  assert.equal(v2?.likes,2)
  const writes=storage.writes
  assert.equal((await repo.vote('level-1',wallet(2),1))?.likes,2)
  assert.equal(storage.writes,writes)
  assert.equal((await repo.page('',0,wallet(1))).items[0].id,'level-1')
  assert.equal((await repo.detail('level-1',wallet(1)))?.vote,1)
  assert.equal((await repo.detail('level-1',wallet(3)))?.vote,0)

  // Change and undo a vote without inflating the count; a failed write leaves the last confirmed tally intact.
  assert.equal((await repo.vote('level-1',wallet(1),-1))?.likes,1)
  assert.equal((await repo.detail('level-1',wallet(1)))?.dislikes,1)
  storage.failWrite=true
  assert.equal(await repo.vote('level-1',wallet(1),0),null)
  assert.equal((await repo.detail('level-1',wallet(1)))?.vote,-1)
  storage.failWrite=false
  assert.equal((await repo.vote('level-1',wallet(1),0))?.dislikes,0)
  assert.equal(await repo.vote('missing',wallet(1),1),null)
  assert.equal(await repo.vote('level-1','invalid',1),null)

  // Fresh process reloads persistent records and ignores mismatched storage keys.
  storage.values.set(COMMUNITY_LEVEL_PREFIX+'wrong',level(77))
  storage.values.set(COMMUNITY_VOTE_PREFIX+'wrong',{id:'level-1',address:wallet(9),vote:1,at:999999})
  const afterRestart=new CommunityRepository(storage,()=>now)
  assert.equal((await afterRestart.page('',0,wallet(1))).total,13)
  assert.equal((await afterRestart.detail('level-1',wallet(2)))?.likes,1)
  assert.equal((await afterRestart.detail('level-1',wallet(2)))?.vote,1)
  assert.equal((await afterRestart.detail('level-1',wallet(1)))?.vote,0)
  assert.notEqual((await afterRestart.random(wallet(1),'level-1'))?.id,'level-1')
  const randomSelection=await afterRestart.randomSelection(wallet(1),'level-1')
  assert.ok(randomSelection)
  assert.notEqual(randomSelection.detail.id,'level-1')
  assert.equal(randomSelection.page.total,13)
  assert.ok(randomSelection.page.items.some(item=>item.id===randomSelection.detail.id))
  assert.ok(Buffer.byteLength(JSON.stringify(randomSelection))<13000)
  assert.ok(Buffer.byteLength(JSON.stringify(await afterRestart.page('',0,wallet(1))))<13000)
  assert.ok(Buffer.byteLength(JSON.stringify(await afterRestart.detail('level-1',wallet(1))))<13000)

  // A later refresh discovers a publication from another server; stale listings do not undo newer votes.
  storage.values.set(communityLevelKey('level-13'),level(13))
  const voteKey=communityVoteKey('level-1',wallet(2))
  const last=storage.values.get(voteKey) as {at:number}
  storage.values.set(voteKey,{id:'level-1',address:wallet(2),vote:-1,at:last.at-1})
  now+=61_000
  assert.equal((await repo.page('',0,wallet(1))).total,14)
  assert.equal((await repo.detail('level-1',wallet(2)))?.vote,1)
  const catalog=new CommunityCatalog()
  assert.equal(catalog.random(wallet(1),'',()=>0),null)
  assert.equal(catalog.randomSelection(wallet(1),'',()=>0),null)
  catalog.add(level(1))
  assert.equal(catalog.random(wallet(1),'level-1',()=>0)?.id,'level-1')
  assert.equal(catalog.randomSelection(wallet(1),'level-1',()=>0)?.detail.id,'level-1')
  for(let i=2;i<=13;i++)catalog.add(level(i))
  // Deterministically select a level outside the initial top 10 and verify its rank/page.
  const outside=catalog.randomSelection(wallet(1),'level-13',()=>0)
  assert.equal(outside?.detail.id,'level-1')
  assert.equal(outside?.page.offset,10)
  assert.equal(outside?.page.items[2].id,'level-1')
  console.log('Community catalog: ranking, search, pagination, random, immutable publication, per-wallet voting, persistence, refresh and failure handling passed.')
}
void main().catch(e=>{console.error(e);process.exitCode=1})
