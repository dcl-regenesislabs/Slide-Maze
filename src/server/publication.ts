import { publishVerifiedCommunityLevel } from './community'
import { allow } from './rateLimit'
import { grantWearable } from './rewards'
import { levelBudget } from '../shared/levelBudget'
import { parseLevel } from '../game/grid'
import { decodeLevelCode, encodeLevelCode } from '../game/levelCode'
import { cleanName, shortAddress } from '../shared/names'
import { room } from '../shared/messages'
import { MAX_TEST_PUSHES, PublicLevel, publicLevelId, publicLevelName, validOwner, verifyTestProof } from '../shared/publication'

const pending=new Set<string>()
const lastPublishAt=new Map<string,number>()
const PUBLISH_INTERVAL_MS=3000

export function setupPublicationServer() {
  room.onMessage('publishLevel',async(data,context)=>{
    if(!context||!validOwner(context.from))return
    const owner=context.from.toLowerCase()
    const reply=(ok:boolean,id='',name='',error='')=>room.send('publishLevelResult',{request:data.request,ok,id,name,error},{to:[context.from]})
    if(pending.has(owner)||!allow(lastPublishAt,owner,PUBLISH_INTERVAL_MS)){reply(false,'','','busy');return}
    pending.add(owner)
    try{
      const name=publicLevelName(data.name,owner)
      if(!name||data.code.length>4096||data.proof.length>MAX_TEST_PUSHES*3){reply(false,'','','invalid');return}
      let rows:string[]
      let level:ReturnType<typeof parseLevel>
      try{rows=decodeLevelCode(data.code);level=parseLevel(name,rows)}
      catch{reply(false,'','','invalid');return}
      if(!levelBudget(rows).ok){reply(false,'','','budget');return}
      const code=encodeLevelCode(rows)
      if(!verifyTestProof(level,data.proof)){reply(false,'','','notSolved');return}
      const id=publicLevelId(owner,name,code)
      // The existing catalog owns both persistence and its live in-memory
      // index, so newly confirmed levels are immediately searchable.
      const record:PublicLevel={id,owner,name,author:cleanName(data.author)||shortAddress(owner),code,publishedAt:Date.now()}
      const result=await publishVerifiedCommunityLevel(record)
      if(result!=='published'){reply(false,'','',result);return}
      reply(true,id,name)
      await grantWearable(context.from,'jacket') // publishing a level earns the jacket
    }catch(e){
      console.log('[SERVER] Publish failed:',String(e))
      reply(false,'','','storage')
    }finally{pending.delete(owner)}
  })
}
