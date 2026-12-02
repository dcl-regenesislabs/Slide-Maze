// Local-only miniature of the selected community puzzle. No gameplay runtime, colliders, triggers,
// music or session mutations; the real level is built only after Jump.
import { Animator, engine, Entity, GltfContainer, LightSource, Material, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { ARROW_DIR, DIR_DELTA, FAN_DIR, Level } from './grid'
import { iceModel, stoneModel } from './tiles'

export const PREVIEW_CENTER = Vector3.create(64, 39, 64)
export const PREVIEW_CAMERA = Vector3.create(64, 57, 43)
export const PREVIEW_FOV = 44
const TILE = 3
const MINI_SIZE = 12.5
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
type Display = { root: Entity; specs: Part[]; next: number; x: number; targetX: number }
let display: Display | null = null
let outgoing: Display | null = null
let backdrop: Entity | null = null
let stageLight: Entity | null = null
export const previewStatus = { ready: false }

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
function remove(d: Display | null) {
  if (d) engine.removeEntityWithChildren(d.root)
}

export function openPreviewStage() {
  if (backdrop === null) {
    // A dark display floor below the miniature, separating it from the lobby and the sky.
    backdrop = part(null, { pos: Vector3.create(64,30,64), size: Vector3.create(80,.3,80), color: Color4.create(.025,.055,.105,1) })
    stageLight=engine.addEntity()
    Transform.create(stageLight,{position:Vector3.create(64,48,56)})
    LightSource.create(stageLight,{type:LightSource.Type.Point({}),color:Color3.create(.82,.94,1),intensity:12000,range:24,shadow:false})
  }
}
export function clearPreview() {
  remove(display); remove(outgoing)
  display = outgoing = null
  previewStatus.ready = false
}
export function closePreviewStage() {
  clearPreview()
  if (backdrop !== null) engine.removeEntity(backdrop)
  backdrop = null
  if(stageLight!==null)engine.removeEntity(stageLight)
  stageLight=null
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

export function showPreview(level: Level, direction: number) {
  if (outgoing) remove(outgoing)
  outgoing = display
  const specs=pieces(level)
  // Never keep two expensive boards alive; the new one still slides into place.
  const hadPrevious=outgoing!==null
  if(outgoing&&(outgoing.specs.length>300||specs.length>300)){remove(outgoing);outgoing=null}
  if (outgoing) outgoing.targetX = direction >= 0 ? -7 : 7
  const root=engine.addEntity()
  const scale=MINI_SIZE/(Math.max(level.width,level.height)*TILE)
  const x=hadPrevious ? (direction>=0 ? 7 : -7) : 0
  Transform.create(root,{ position:Vector3.create(PREVIEW_CENTER.x+x,PREVIEW_CENTER.y,PREVIEW_CENTER.z),scale:Vector3.create(scale,scale,scale) })
  display={ root,specs,next:0,x,targetX:0 }
  previewStatus.ready=false
}

function animate(d: Display,dt: number) {
  d.x+=(d.targetX-d.x)*Math.min(1,dt*11)
  if(Math.abs(d.x-d.targetX)<.03) d.x=d.targetX
  const transform=Transform.getMutable(d.root)
  transform.position=Vector3.create(PREVIEW_CENTER.x+d.x,PREVIEW_CENTER.y,PREVIEW_CENTER.z)
}

export function setupCommunityPreview() {
  engine.addSystem(dt=>{
    if (outgoing) {
      animate(outgoing,dt)
      if (Math.abs(outgoing.x-outgoing.targetX)<.05) {remove(outgoing);outgoing=null}
    }
    if (!display) return
    animate(display,dt)
    // Chunk creation over frames, so even a 31x31 preview does not block input or the fade.
    for(let i=0;i<80&&display.next<display.specs.length;i++) {
      part(display.root,display.specs[display.next++])
    }
    previewStatus.ready=display.next===display.specs.length
  },5,'sm-community-preview')
}
