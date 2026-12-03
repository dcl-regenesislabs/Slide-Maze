import { publishVerifiedCommunityLevel } from './community'
import { parseLevel } from '../game/grid'
import { decodeLevelCode, encodeLevelCode } from '../game/levelCode'
import { cleanName, shortAddress } from '../shared/names'
import { room } from '../shared/messages'
import { MAX_TEST_PUSHES, PublicLevel, publicLevelId, publicLevelName, validOwner, verifyTestProof } from '../shared/publication'

const pending=new Set<string>()

export function setupPublicationServer() {
  room.onMessage('publishLevel',async(data,context)=>{
    if(!context||!validOwner(context.from))return
    const owner=context.from.toLowerCase()
    const reply=(ok:boolean,id='',name='',error='')=>room.send('publishLevelResult',{request:data.request,ok,id,name,error},{to:[context.from]})
    if(pending.has(owner)){reply(false,'','','busy');return}
    pending.add(owner)
    try{
      const name=publicLevelName(data.name,owner)
      if(!name||data.code.length>4096||data.proof.length>MAX_TEST_PUSHES*3){reply(false,'','','invalid');return}
      let rows:string[]
      let level:ReturnType<typeof parseLevel>
      try{rows=decodeLevelCode(data.code);level=parseLevel(name,rows)}
      catch{reply(false,'','','invalid');return}
      const code=encodeLevelCode(rows)
      if(!verifyTestProof(level,data.proof)){reply(false,'','','notSolved');return}
      const id=publicLevelId(owner,name,code)
      // The existing catalog owns both persistence and its live in-memory
      // index, so newly confirmed levels are immediately searchable.
      const record:PublicLevel={id,owner,name,author:cleanName(data.author)||shortAddress(owner),code,publishedAt:Date.now()}
      if(!(await publishVerifiedCommunityLevel(record))){reply(false,'','','storage');return}
      reply(true,id,name)
    }catch(e){
      console.log('[SERVER] Publish failed:',String(e))
      reply(false,'','','storage')
    }finally{pending.delete(owner)}
  })
}
