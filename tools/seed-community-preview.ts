// Local SDK preview fixture only. NEVER used by scene/server code or deployed.
// Stop preview before running: node tools/run.mjs tools/seed-community-preview.ts --seed|--clear
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { LEVELS, levelCode } from '../src/game/levels'
import { COMMUNITY_LEVEL_PREFIX, COMMUNITY_VOTE_PREFIX, communityLevelKey, communityVoteKey, PublishedCommunityLevel } from '../src/shared/community'

const path=resolve('node_modules/@dcl/sdk-commands/.runtime-data/server-storage.json')
const command=process.argv[2]
if(command!=='--seed'&&command!=='--clear')throw Error('Use --seed or --clear (local preview only, with preview stopped).')
if(existsSync(path+'.lock'))throw Error('Local SDK storage is locked; stop the preview first.')
const storage=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{env:{},world:{},players:{}}
if(!storage||typeof storage!=='object'||!storage.world||typeof storage.world!=='object'||Array.isArray(storage.world))throw Error('Unexpected local storage format; not modifying it.')
const world=storage.world as Record<string,unknown>
const prefix='preview-community-'
for(const k of Object.keys(world)){
  if(k.startsWith(COMMUNITY_LEVEL_PREFIX+prefix)||k.startsWith(COMMUNITY_VOTE_PREFIX+prefix))delete world[k]
}
if(command==='--seed'){
  const owner='0x0000000000000000000000000000000000001234'
  const indices=[0,2,3,5,6,8,9,11,12,13,15,16].filter(i=>i<LEVELS.length)
  indices.forEach((i,index)=>{
    const id=prefix+String(i+1)
    const fixture:PublishedCommunityLevel={id,owner,name:`Preview ${i+1}: ${LEVELS[i].name}`,author:'Local test',code:levelCode(LEVELS[i]),publishedAt:Date.now()-index}
    world[communityLevelKey(id)]=fixture
    for(let v=0;v<indices.length-index;v++){
      const address='0x'+String(v+1).padStart(40,'0')
      world[communityVoteKey(id,address)]={id,address,vote:1,at:Date.now()}
    }
  })
  console.log(`Seeded ${indices.length} LOCAL preview examples and sample votes. No deployed storage was touched.`)
}else console.log('Removed the local preview examples and their votes; other storage remains unchanged.')
mkdirSync(dirname(path),{recursive:true})
const tmp=path+'.community-preview.tmp'
writeFileSync(tmp,JSON.stringify(storage,null,2))
renameSync(tmp,path)
