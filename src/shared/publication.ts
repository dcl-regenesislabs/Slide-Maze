// Public storage contract shared with feature/community-selector. A private
// draft is never a public revision. Display suffixes are not storage IDs.
import { Dir, DIRS, DIR_DELTA, Level } from '../game/grid'
import { canReachExit, createState, isSolved, push, reachable } from '../game/logic'
import { cleanName, NAME_MAX } from './names'

export const PUBLIC_LEVEL_PREFIX = 'community-v1-level-'
export const MAX_TEST_PUSHES = 1024
export type PublicLevel = { id:string; owner:string; name:string; author:string; code:string; publishedAt:number }
export const validOwner = (value:string) => /^0x[0-9a-f]{40}$/i.test(value)

/** Keep the wallet suffix visible even when the catalog applies cleanName. */
export function publicLevelName(name:string, owner:string) {
  const suffix = ' #' + owner.slice(-4).toUpperCase()
  const base = Array.from(cleanName(name)).slice(0,NAME_MAX-suffix.length).join('').trim()
  return base ? base+suffix : ''
}

function hash(text:string, seed:number) {
  let h=seed
  for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),0x01000193)
  return (h>>>0).toString(16).padStart(8,'0')
}
/** Stable for retries, distinct wallets and new name/layout revisions. */
export function publicLevelId(owner:string,name:string,code:string) {
  const content=name+'\n'+code
  return owner.toLowerCase().slice(2)+'-'+hash(content,0x811c9dc5)+hash(content,0x9e3779b9)
}

export function encodeTestPush(index:number,dir:Dir) {
  return index.toString(36).padStart(2,'0')+dir
}

/** Replay every move from the exact initial layout. Don't trust a client's
 * "solved" flag, move count or just the solver's existence of a solution. */
export function verifyTestProof(level:Level, proof:string):boolean {
  if(typeof proof!=='string'||proof.length===0||proof.length%3!==0||proof.length>MAX_TEST_PUSHES*3)return false
  let state=createState(level),player=level.start
  for(let i=0;i<proof.length;i+=3){
    const token=proof.slice(i,i+3)
    if(!/^[0-9a-z]{2}[NESW]$/.test(token)||isSolved(state))return false
    const index=parseInt(token.slice(0,2),36),dir=token[2] as Dir
    if(!DIRS.includes(dir)||index>=state.blocks.length)return false
    const block=state.blocks[index],delta=DIR_DELTA[dir]
    const from={x:block.x-delta.x,y:block.y-delta.y}
    if(from.x<0||from.y<0||from.x>=level.width||from.y>=level.height||!reachable(state,player).set.has(from.y*level.width+from.x))return false
    const result=push(state,index,dir)
    if(!result.moved||result.fell)return false
    state=result.state;player=block
  }
  return isSolved(state)&&canReachExit(state,player)
}
