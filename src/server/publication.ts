import { Storage } from '@dcl/sdk/server'
import { parseLevel } from '../game/grid'
import { decodeLevelCode, encodeLevelCode } from '../game/levelCode'
import { cleanName, shortAddress } from '../shared/names'
import { room } from '../shared/messages'
import { MAX_TEST_PUSHES, PUBLIC_LEVEL_PREFIX, PublicLevel, publicLevelId, publicLevelName, validOwner, verifyTestProof } from '../shared/publication'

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
      const id=publicLevelId(owner,name,code),key=PUBLIC_LEVEL_PREFIX+id
      const existing=await Storage.get<PublicLevel>(key)
      if(existing){
        if(existing.owner!==owner||existing.name!==name||existing.code!==code){reply(false,'','','storage');return}
        reply(true,id,name);return
      }
      // Compatible with the immutable community-v1 catalog. Retrying an
      // identical revision returns its original ID; editing creates a new one.
      const record:PublicLevel={id,owner,name,author:cleanName(data.author)||shortAddress(owner),code,publishedAt:Date.now()}
      if(!(await Storage.set(key,record))){reply(false,'','','storage');return}
      reply(true,id,name)
    }catch(e){
      console.log('[SERVER] Publish failed:',String(e))
      reply(false,'','','storage')
    }finally{pending.delete(owner)}
  })
}
