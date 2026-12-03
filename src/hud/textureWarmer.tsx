import ReactEcs, { ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { engine } from '@dcl/sdk/ecs'
import { uiLang } from '../i18n'
import { ALL_UI_TEXTURES, uiTexturesForLanguage } from './uiTextureCatalog'

// Keep exactly one persistent set of real UiBackground references, independent
// of which panel is mounted. The UI cache is separate from world/native UI.
const INVISIBLE={r:1,g:1,b:1,a:0}
const BATCH_SIZE=16
const BATCH_INTERVAL=.075
const warmed:string[]=[]
const seen=new Set<string>()
let installed=false

function warm(paths:readonly string[],limit=Infinity){
  let count=0
  for(const path of paths){
    if(seen.has(path))continue
    seen.add(path)
    warmed.push(path)
    if(++count>=limit)break
  }
}

// A dedicated renderer survives changes between lobby, editor, community,
// game, tutorial and portal overlay. Never hide it with display:none: some
// clients defer textures on hidden nodes.
export function setupUiTextureWarmer(){
  if(installed)return
  installed=true
  let language=uiLang(),elapsed=0
  warm(uiTexturesForLanguage(language))
  ReactEcsRenderer.addUiRenderer(engine.addEntity(),UiTextureWarmer,{screenInset:'none',zIndex:0})
  const warmRemaining=(dt:number)=>{
    const next=uiLang()
    if(next!==language){
      language=next
      warm(uiTexturesForLanguage(language))
    }
    elapsed+=dt
    if(elapsed>=BATCH_INTERVAL){
      elapsed=0
      // Other language variants are warmed in small batches rather than
      // increasing the initial texture burst on mobile.
      warm(ALL_UI_TEXTURES,BATCH_SIZE)
    }
    if(seen.size===ALL_UI_TEXTURES.length)engine.removeSystem(warmRemaining)
  }
  engine.addSystem(warmRemaining,1000,'sm-ui-texture-warmer')
}

function buildWarmTree(){
  return <UiEntity uiTransform={{positionType:'absolute',position:{top:0,left:0},width:1,height:1,pointerFilter:'none'}}>
    {warmed.map(src=><UiEntity key={src}
      uiTransform={{positionType:'absolute',position:{top:0,left:0},width:1,height:1,pointerFilter:'none'}}
      uiBackground={{textureMode:'stretch',texture:{src},color:INVISIBLE}}/>)}
  </UiEntity>
}

// The SDK renders every frame, but these nodes are static after warming.
// Reuse the same tree instead of allocating hundreds of elements per frame.
let cachedTree:ReturnType<typeof buildWarmTree>|undefined
let cachedCount=-1
export function UiTextureWarmer(){
  if(!cachedTree||cachedCount!==warmed.length){
    cachedTree=buildWarmTree()
    cachedCount=warmed.length
  }
  return cachedTree
}
