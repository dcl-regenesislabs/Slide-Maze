// Local-only miniature of the selected community puzzle. No gameplay runtime, colliders, triggers,
// music or session mutations; the real level is built only after Jump.
import { Animator, engine, Entity, GltfContainer, LightSource, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ARROW_DIR, DIR_DELTA, FAN_DIR, Level } from './grid'
import { iceModel, stoneModel } from './tiles'
import { buildWallRing } from './wallRing'

export const PREVIEW_CENTER = Vector3.create(64, 83, 64)
export const PREVIEW_CAMERA = Vector3.create(64, 101, 43)
export const PREVIEW_FOV = 44
const TILE = 3
const MINI_SIZE = 11.5
const MODEL = 'assets/models/'
const ICE = Color4.create(.50,.80,.94,1)
const STEP = Color4.create(.25,.40,.55,1)
const ORANGE = Color4.create(.99,.49,.14,1)
const GOLD = Color4.create(.95,.79,.25,1)
const SNOW = Color4.create(.91,.97,1,1)
const WIND = Color4.create(.36,.82,.98,1)
const VOID = Color4.create(.025,.065,.11,1)
const BASE = Color4.create(.04,.12,.22,1)
const START = Color4.create(.30,.94,.73,1)
const EXIT = Color4.create(.90,.71,.25,1)

type Part = { pos: Vector3; size?: Vector3; color?: Color4; model?: string; yaw?: number; clip?: string; cone?: boolean }
type Piece = { entity: Entity; spec: Part; position: Vector3; scale: Vector3 }
type Motion = { piece: Piece; from: Vector3; to: Vector3; fromScale: Vector3; toScale: Vector3; delay: number; remove: boolean; lift: number }
let root: Entity | null = null
let piecesOnStage: Piece[] = []
let motions: Motion[] = []
let pending: Part[] = []
let boardScale = 1
let elapsed = 0
let stage: Entity[] = []
let stageDirection = 1
const MAX_ANIMATED = 260
let runeRing: Entity | null = null
let runeAngle = 0
let runeSpeed = 0
let waitingForBoard = false
export function setPreviewWaiting(waiting: boolean) { waitingForBoard=waiting }
export const previewStatus = { ready: false, visible: false }
const zero = () => Vector3.create(.001,.001,.001)
const scaled = (v: Vector3) => Vector3.scale(v,boardScale)
const ease = (t: number) => t*t*(3-2*t)

function part(parent: Entity | null, spec: Part): Entity {
  const e = engine.addEntity()
  Transform.create(e, { parent: parent ?? undefined, position: spec.pos, scale: spec.size ?? Vector3.One(), rotation: Quaternion.fromEulerDegrees(spec.cone ? 90 : 0,spec.yaw ?? 0,0) })
  if (spec.model) {
    GltfContainer.create(e, { src: spec.model, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    if (spec.clip) Animator.create(e, { states: [{ clip: spec.clip, playing: true, speed: 0, loop: false, shouldReset: true }] })
  } else {
    if (spec.cone) MeshRenderer.setCylinder(e,0,.5)
    else MeshRenderer.setBox(e)
    Material.setBasicMaterial(e, { diffuseColor: spec.color ?? ICE, castShadows: false })
  }
  return e
}
// A fully enclosed, temporary cinematic chamber above the gameplay cave. All surfaces stay
// inside the existing 128 × 128 m world footprint; nothing is changed in the lobby or gameplay.
export function openPreviewStage() {
  if (stage.length) return
  const shell = Color4.create(.035,.065,.105,1)
  const add = (spec: Part) => { const e=part(null,spec); stage.push(e); return e }
  const box = (x:number,y:number,z:number,w:number,h:number,d:number) =>
    add({pos:Vector3.create(x,y,z),size:Vector3.create(w,h,d),color:shell})
  const floor=73
  box(64,floor,64,80,1,80)
  box(64,111,64,80,1,80)
  box(24,92,64,1,38,80); box(104,92,64,1,38,80)
  box(64,92,24,80,38,1); box(64,92,104,80,38,1)
  // Use the same sculpted cave wall assets as gameplay, backed by the opaque shell.
  for(const e of buildWallRing({x0:25,x1:103,z0:25,z1:103},3187,false,.8)){
    const t=Transform.getMutable(e)
    t.position=Vector3.add(t.position,Vector3.create(0,floor,0))
    GltfContainer.getMutable(e).invisibleMeshesCollisionMask=0
    stage.push(e)
  }
  // A circular, layered stone dais under the hovering miniature.
  for(const [y,w,h,col] of [[76.1,23,5.8,BASE],[79.2,21,.45,STEP],[79.55,20,.18,Color4.create(.08,.42,.56,1)],[79.68,19.4,.12,BASE]] as [number,number,number,Color4][]){
    const e=add({pos:Vector3.create(64,y,64),size:Vector3.create(w,h,w),color:col})
    MeshRenderer.setCylinder(e)
  }
  // Rune segments on the dais act as an in-world loading/transition indicator.
  runeRing=engine.addEntity()
  stage.push(runeRing)
  Transform.create(runeRing,{position:Vector3.create(64,79.84,64)})
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8
    const e=part(runeRing,{pos:Vector3.create(Math.sin(a)*8.9,0,Math.cos(a)*8.9),size:Vector3.create(.75,.08,.22),color:WIND,yaw:i*22.5})
    stage.push(e)
  }
  runeAngle=0; runeSpeed=0
  // Crystal formations at the back and sides, with cold highlights instead of flat black void.
  for(let i=0;i<12;i++){
    const a=(i/12)*Math.PI*2
    const r=17+(i%3)*3
    const x=64+Math.cos(a)*r,z=64+Math.sin(a)*r
    for(let k=0;k<3;k++){
      const h=3+((i*7+k*3)%5)
      const e=add({pos:Vector3.create(x+(k-1)*1.8,floor+h/2,z),size:Vector3.create(1.1+k*.2,h,1.1+k*.2),color:WIND})
      MeshRenderer.setCylinder(e,0,.5)
      Transform.getMutable(e).rotation=Quaternion.fromEulerDegrees((k-1)*12,i*31,(k-1)*16)
      Material.setPbrMaterial(e,{albedoColor:Color4.create(.12,.48,.65,1),emissiveColor:Color3.create(.16,.68,.85),emissiveIntensity:1.4,roughness:.65,metallic:0})
    }
  }
  for(const [x,y,z,intensity,range] of [[64,94,56,12000,26],[44,86,78,10000,32],[84,86,78,10000,32]]){
    const e=engine.addEntity(); stage.push(e)
    Transform.create(e,{position:Vector3.create(x,y,z)})
    LightSource.create(e,{type:LightSource.Type.Point({}),color:Color3.create(.68,.89,1),intensity,range,shadow:false})
  }
}

export function clearPreview() {
  if(root!==null)engine.removeEntityWithChildren(root)
  root=null; piecesOnStage=[]; motions=[]; pending=[]
  previewStatus.ready=false; previewStatus.visible=false; waitingForBoard=false
}
export function closePreviewStage() {
  clearPreview()
  // Remove children before their parent.
  for(const e of stage.slice().reverse())engine.removeEntity(e)
  stage=[];runeRing=null
}

function pieces(level: Level): Part[] {
  const specs: Part[] = []
  const pos = (x: number, y: number, height = 0) => Vector3.create((x+.5-level.width/2)*TILE,height,(level.height/2-y-.5)*TILE)
  const box = (p: Vector3, size: Vector3, color: Color4) => specs.push({ pos:p, size, color })
  const model = (p: Vector3, file: string, yaw = 0, clip?: string) => specs.push({ pos:p, model:MODEL+file, yaw, clip })
  const detailed = level.width*level.height <= 144
  // Detailed models for small/medium puzzles. Large grids use at most one inexpensive primitive
  // per tile (ordinary floor/ledge runs are merged), to stay within mobile draw-call budgets.
  box(Vector3.create(0,-1.2,0),Vector3.create(level.width*TILE+.7,.65,level.height*TILE+.7),BASE)
  if (!detailed) {
    for (let y=0;y<level.height;y++) for(let x=0;x<level.width;) {
      const ch=level.rows[y][x]
      const t=level.tiles[y][x]
      if(t==='O'){x++;continue}
      if(ch==='.'||ch==='#'){
        let end=x+1
        while(end<level.width&&level.rows[y][end]===ch)end++
        const step=ch==='#'
        box(pos((x+end-1)/2,y,step?-.15:-.25),Vector3.create((end-x)*TILE-.04,step ? .7 : .5,TILE-.04),step?STEP:ICE)
        x=end
        continue
      }
      if(ARROW_DIR[t]||FAN_DIR[t]){
        const d=DIR_DELTA[ARROW_DIR[t]??FAN_DIR[t]]
        specs.push({pos:pos(x,y,.25),size:Vector3.create(1.7,2.4,1.2),color:FAN_DIR[t]?WIND:GOLD,yaw:Math.atan2(d.x,-d.y)*180/Math.PI,cone:true})
      }else{
        const h=ch==='B'||t==='S'?2.7:t==='N' ? .9 : .5
        const color=ch==='B'?ORANGE:t==='S'?STEP:t==='P'?GOLD:t==='N'?SNOW:t==='F'?VOID:t==='E'?EXIT:ch==='@'?START:ICE
        box(pos(x,y,h/2-.5),Vector3.create(TILE*.92,h,TILE*.92),color)
      }
      x++
    }
    return specs
  }
  for (let y=0;y<level.height;y++) for (let x=0;x<level.width;x++) {
    const t=level.tiles[y][x]
    if(t==='O')continue
    const step=t==='#'||t==='E'
    const choice=1+(x*11+y*7)%9
    const file=t==='F' ? MODEL+'FillGapTile01.glb' : step ? stoneModel(choice) : iceModel(choice)
    specs.push({ pos:pos(x,y,step ? -.15 : -.25), model:file, yaw:(x+y)%4*90 })
  }
  for (let y=0;y<level.height;y++) for(let x=0;x<level.width;x++) {
    const t=level.tiles[y][x]
    if (t==='P') model(pos(x,y,-.25),'pressurePlate01.glb',0,'PressurePlatePressed')
    else if (t==='S') model(pos(x,y),'Wallcube01.glb',(x+y)%4*90)
    else if (t==='N') model(pos(x,y,-.25),'Snow01.glb',(x+y)%4*90)
    else if (ARROW_DIR[t]) {
      const d=DIR_DELTA[ARROW_DIR[t]]
      model(pos(x,y,-.25),'arrowPlate01.glb',Math.atan2(d.x,-d.y)*180/Math.PI+180)
    } else if (FAN_DIR[t]) {
      const d=DIR_DELTA[FAN_DIR[t]]
      model(pos(x,y),'WindCube01.glb',Math.atan2(d.x,-d.y)*180/Math.PI)
    } else if (t==='E') box(pos(x,y,.35),Vector3.create(TILE*.78,.3,TILE*.78),EXIT)
    else if (t==='O') box(pos(x,y,-.81),Vector3.create(TILE*.94,.05,TILE*.94),VOID)
  }
  for (const p of level.blocks) model(pos(p.x,p.y,1.35),'SlideCube01.glb')
  // The green start marker and gold exit marker are readable from the fixed camera.
  box(pos(level.start.x,level.start.y,.06),Vector3.create(TILE*.62,.12,TILE*.62),START)
  return specs
}

// Identical models/primitive kinds can move directly to their new tile instead of respawning.
function kind(spec: Part) {
  return spec.model ? spec.model+':'+(spec.yaw??0)+':'+(spec.clip??'') :
    JSON.stringify([spec.color,spec.cone??false,spec.yaw??0])
}
function distance(a: Vector3,b: Vector3){
  return (a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2
}
function queueMotion(piece:Piece, to:Vector3, toScale:Vector3, delay:number, remove=false,lift=0){
  const t=Transform.get(piece.entity)
  motions.push({piece,from:Vector3.clone(t.position),to,fromScale:Vector3.clone(t.scale),toScale,delay,remove,lift})
}
export function showPreview(level: Level, direction: number) {
  // Finish any outstanding visual state before targeting another puzzle.
  for(const m of motions){
    if(m.remove)engine.removeEntity(m.piece.entity)
    else {const t=Transform.getMutable(m.piece.entity);t.position=m.to;t.scale=m.toScale}
  }
  motions=[];pending=[];elapsed=0;waitingForBoard=false
  stageDirection=direction<0?-1:1
  if(root===null){
    root=engine.addEntity()
    Transform.create(root,{position:PREVIEW_CENTER})
  }
  boardScale=MINI_SIZE/(Math.max(level.width,level.height)*TILE)
  const specs=pieces(level)
  const old=piecesOnStage
  piecesOnStage=[]
  // Limit peak entity count for unusually large puzzles.
  const large=old.length+specs.length>400
  const available=new Map<string,Piece[]>()
  for(const p of old){
    const key=kind(p.spec)
    const list=available.get(key)??[]
    list.push(p);available.set(key,list)
  }
  for(const spec of specs){
    const target=scaled(spec.pos)
    const scale=scaled(spec.size??Vector3.One())
    const list=available.get(kind(spec))
    if(list?.length){
      let best=0
      if(!large)for(let i=1;i<list.length;i++)if(distance(list[i].position,target)<distance(list[best].position,target))best=i
      const p=list.splice(best,1)[0]
      const moved=distance(p.position,target)>.001||distance(p.scale,scale)>.001
      p.spec=spec;p.position=target;p.scale=scale;piecesOnStage.push(p)
      if(motions.length<MAX_ANIMATED)queueMotion(p,target,scale,Math.max(0,(target.x*stageDirection+6)*.024),false,moved ? .65 : .16)
      else {const t=Transform.getMutable(p.entity);t.position=target;t.scale=scale}
    }else pending.push(spec)
  }
  for(const list of available.values())for(const p of list){
    if(large||motions.length>=MAX_ANIMATED)engine.removeEntity(p.entity)
    else queueMotion(p,Vector3.add(p.position,Vector3.create(-stageDirection*.8,-1.9,0)),zero(),(p.position.x*stageDirection+6)*.022,true)
  }
  previewStatus.ready=false
  previewStatus.visible=old.length>0||specs.length>0
}

export function setupCommunityPreview() {
  engine.addSystem(dt=>{
    if(runeRing!==null){
      const targetSpeed=waitingForBoard||motions.length>0||pending.length>0 ? 75 : 8
      runeSpeed+=(targetSpeed-runeSpeed)*Math.min(1,dt*4)
      runeAngle=(runeAngle+runeSpeed*dt)%360
      Transform.getMutable(runeRing).rotation=Quaternion.fromEulerDegrees(0,runeAngle,0)
    }
    if(root===null)return
    elapsed+=Math.min(dt,.1)
    // New pieces rise from an icy wave beneath the board, meeting sliding tiles in place.
    for(let i=0;i<65&&pending.length;i++){
      const spec=pending.shift()!
      const position=scaled(spec.pos),scale=scaled(spec.size??Vector3.One())
      const animate=motions.length<MAX_ANIMATED
      const entity=part(root,{...spec,pos:animate?Vector3.add(position,Vector3.create(stageDirection*.8,-2.2,0)):position,size:animate?zero():scale})
      const p={entity,spec,position,scale}
      piecesOnStage.push(p)
      if(animate)queueMotion(p,position,scale,elapsed+Math.max(0,(position.x*stageDirection+6)*.024),false,.45)
    }
    for(let i=motions.length-1;i>=0;i--){
      const m=motions[i]
      const k=Math.max(0,Math.min(1,(elapsed-m.delay)/.58)),u=ease(k)
      const t=Transform.getMutable(m.piece.entity)
      const pos=Vector3.lerp(m.from,m.to,u)
      pos.y+=Math.sin(k*Math.PI)*m.lift
      t.position=pos;t.scale=Vector3.lerp(m.fromScale,m.toScale,u)
      if(k===1){
        if(m.remove)engine.removeEntity(m.piece.entity)
        motions.splice(i,1)
      }
    }
    previewStatus.ready=pending.length===0&&motions.length===0&&piecesOnStage.length>0
  },5,'sm-community-preview')
}
