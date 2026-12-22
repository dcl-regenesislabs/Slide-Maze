// The first visit: a loading screen, Juno's welcome, the level 1 cinematic and the guided level 1.
//
// - Until the server answers, a black loading screen (hud/loadingOverlay.tsx) holds the avatar still.
// - Then Juno (the expedition explorer standing in the lobby, see npcs.ts / npcData.ts) welcomes a first-time player in a
//   six-shot lobby tour, then automatically enters LEVELS through a first-person camera move. On later visits she is just the lobby NPC: "Talk to Juno" opens her
//   own dialogue (hud/dialogue.tsx), which doubles as a short how-to-play.
// - The first time level 1 loads, a short cinematic flies the camera over the maze (overview, the block, the plate, the
//   exit) while Juno explains the goal, then hands the camera back to the player.
// - Then Juno coaches level 1 step by step, and each step waits for the player to do it: walk up against the block where
//   the glowing spot is and push it ("Very good!"), a camera pan up to the top-down view and back (it is in Options), push
//   it again onto the plate (the spot follows the solver, so an unplanned push just gets a new spot), then walk out through
//   the door. Markers: game/coachMarkers.ts. There is no Skip: the tutorial is short and every new player goes through it.
//
// All of it runs once per player: the server's tutorial flag (levelStore.ts) is set when level 1 is finished with the
// coach. The dialog box is hud/npcDialog.tsx; it only reads `talk` and calls nextLine.

import { engine, Entity, InputAction, InputModifier, inputSystem, MainCamera, PointerEventType, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { isStateSyncronized } from '@dcl/sdk/network'
import { tutorialSteps } from '../shared/tutorialSteps'
import { room } from '../shared/messages'
import { markTutorialSeen, tutorial } from './levelStore'
import { beginPortalTransition, portalTransition } from './portalTransition'
import { editor, session } from './session'
import { tutorialDebug } from './debug'
import { loadLevel, levelGen, pushAssist, pushPrompt, levelGeometry, planNextPush, playView, PushPlan, topDownView, tutorialPoints } from './world'
import { NPC_PROFILES } from './npcData'
import { closeDialogue, npcGate, pokeNpcTalk } from './dialogue'
import { hideMarkers, placeArrow, placeRing } from './coachMarkers'
import { mobile } from '../hud/platform'
import { t } from '../i18n'
import { holdLevelsDoorOpen, levelsDoorFrame, levelsDoorIsOpen, lobbyDoorFrame } from './lobbyDoors'
import { lobbyPenguinFrame } from './lobbyPenguin'
import { lobbyTourLayout, penguinShot, tourEase, tourEntryPosition, tourDoorReady, TOUR_ENTRY_SECONDS, TOUR_ENTRY_BLEND_SECONDS, TOUR_OVERVIEW_SECONDS } from './lobbyTourLayout'

/** Testing: greet and play the cinematic on every visit, even for a player the server says has seen them. Keep false when shipping. */
export const INTRO_EVERY_VISIT = false

export const JUNO = NPC_PROFILES.find((p) => p.id === 'juno')
// The loading screen (hud/loadingOverlay.tsx) stays up while the scene is not connected to the server, and lifts once it is.
// - Timing counts from the first frame the player is in the scene, not from when the code loaded: in production the code
//   starts while the explorer's own loading screen still covers everything, so a timer from load ran out unseen.
// - It always shows LOADING_MIN_MS, even when everything is ready at once.
// - No time limit on the connection: the server only sleeps while the scene is empty (a cold wake takes ~15 s), and a
//   server that never answers is broken, so the game stays behind the black screen rather than start without it.
// - Connected, it waits ANSWER_WAIT_MS at most for "has this player seen the intro". Without the answer by then the
//   player is treated as returning (no greeting); if it comes later and says "new", Juno greets them then, in the lobby.
//   (The answer can lag the connection by up to 10 s for a player whose name has not loaded, see levelStore.ts.)
const LOADING_MIN_MS = 1500
const ANSWER_WAIT_MS = 2500

const pushHow = () => t(mobile() ? 'intro.pushHow.mobile' : 'intro.pushHow.desktop')

// ---------------------------------------------------------------- what the dialog box reads

export const talk = {
  open: false,
  lines: [] as string[],
  index: 0,
  /** the level 1 cinematic is playing: the HUD hides the play UI */
  cinematic: false,
  /** a coaching line during play: no Next button, it does not block pushing, it changes when the player acts */
  coach: false,
  /** a coaching line that waits for Next instead of an action (it blocks pushing like a dialog) */
  next: false,
  /** Date.now() when the box closed; a short guard so the E that closes it does not also push a block */
  closedAt: 0,
  lineAt: 0
}

export const currentLine = (): string | null => {
  const key = talk.open ? talk.lines[talk.index] : undefined
  return key === undefined ? null : t(key, { pushHow: pushHow() })
}

function openTalk(lines: string[], cinematic: boolean, coach = false, next = false) {
  talk.open = true
  talk.next = next
  talk.lines = lines
  talk.index = 0
  talk.cinematic = cinematic
  talk.coach = coach
  talk.lineAt = Date.now()
}

function closeTalk() {
  if (!talk.coach) talk.closedAt = Date.now()
  talk.open = false
  talk.coach = false
  talk.next = false
  talk.lines = []
  talk.index = 0
}

/** Next button (or E). */
export function nextLine() {
  if (!talk.open) return
  if (talk.coach) {
    if (talk.next) coachNext()
    return
  }
  if (talk.index >= talk.lines.length - 1) {
    const wasCinematic = talk.cinematic
    const wasTour = !wasCinematic && lobbyTour?.phase==='dialogue'
    closeTalk()
    if (wasCinematic) endCinematic()
    else if (wasTour) startLobbyEntry()
    return
  }
  talk.index++
  talk.lineAt = Date.now()
  if (talk.cinematic) showShot(talk.index)
  else if (lobbyTour?.phase === 'dialogue') {
    const page = lobbyTour.layout.pages[talk.index]
    if (page && page.shot !== lobbyTour.shot) showLobbyShot(page.shot)
  }
}

/** The player left level 1 mid-cinematic (menu, lobby, editor): stop it without counting it, so it plays again next time. */
function abortCinematic() {
  closeTalk()
  talk.cinematic = false
  unfreeze()
  if (cams.length) releaseCamera()
}

// ---------------------------------------------------------------- Juno

/** Juno's entity, placed in the Creator Hub (found by name like npcs.ts does), or null until the scene has it. */
function juno(): Entity | null {
  if (JUNO === undefined) return null
  const e = engine.getEntityOrNullByName(JUNO.entityName)
  return e !== null && Transform.has(e) ? e : null
}

// ---------------------------------------------------------------- first-visit lobby tour

const LOBBY_SHOT_BLEND = 1.25
const removeLater: {e:Entity;at:number}[]=[]
type LocalNpcPose = {entity:Entity;position:Vector3;rotation:Quaternion}
type LobbyTour = {
  layout:ReturnType<typeof lobbyTourLayout>
  cameras:Entity[]
  entryCamera:Entity
  junoPose:LocalNpcPose|null
  hasLevelsDoor:boolean
  phase:'dialogue'|'opening'|'approach'|'transition'
  elapsed:number
  shot:number
  shotAge:number
}
let lobbyTour:LobbyTour|null=null
let handoffAt=0

/** Combined transform of Juno's parents, keeping her authored scale intact. */
function parentFrame(e:Entity){
  let pos=Vector3.Zero(),rot=Quaternion.Identity(),scale=Vector3.One()
  let parent=Transform.get(e).parent
  for(let depth=0;depth<8&&parent!==undefined&&parent!==engine.RootEntity&&Transform.has(parent);depth++){
    const t=Transform.get(parent)
    pos=Vector3.add(Vector3.rotate(Vector3.create(pos.x*t.scale.x,pos.y*t.scale.y,pos.z*t.scale.z),t.rotation),t.position)
    rot=Quaternion.multiply(t.rotation,rot)
    scale=Vector3.create(scale.x*t.scale.x,scale.y*t.scale.y,scale.z*t.scale.z)
    parent=t.parent
  }
  return {pos,rot,scale}
}
function stationJuno(at:Vector3,inward:Vector3):LocalNpcPose|null{
  const e=juno()
  if(e===null)return null
  const t=Transform.get(e)
  const old={entity:e,position:Vector3.clone(t.position),rotation:Quaternion.create(t.rotation.x,t.rotation.y,t.rotation.z,t.rotation.w)}
  const parent=parentFrame(e)
  const inv=Quaternion.create(-parent.rot.x,-parent.rot.y,-parent.rot.z,parent.rot.w)
  const delta=Vector3.rotate(Vector3.subtract(at,parent.pos),inv)
  const mutable=Transform.getMutable(e)
  mutable.position=Vector3.create(delta.x/parent.scale.x,delta.y/parent.scale.y,delta.z/parent.scale.z)
  mutable.rotation=Quaternion.multiply(inv,Quaternion.fromLookAt(Vector3.Zero(),inward))
  return old
}
function makeTourCamera(pos:Vector3,look:Vector3,fov:number,blend:number){
  const e=engine.addEntity()
  try{
    Transform.create(e,{position:pos,rotation:Quaternion.fromLookAt(pos,look)})
    VirtualCamera.create(e,{fov,defaultTransition:{transitionMode:VirtualCamera.Transition.Time(blend)}})
    return e
  }catch(error){engine.removeEntity(e);throw error}
}
function showLobbyShot(index:number){
  const tour=lobbyTour
  const camera=tour?.cameras[index]
  if(!tour||camera===undefined)return
  tour.shot=index
  tour.shotAge=0
  if(index===4){
    const p=lobbyPenguinFrame(),shot=penguinShot(p.penguin,p.cube)
    Transform.createOrReplace(camera,{position:shot.pos,rotation:Quaternion.fromLookAt(shot.pos,shot.look)})
  }
  MainCamera.createOrReplace(engine.CameraEntity,{virtualCameraEntity:camera})
}

/** All shots are inside the lobby. If an authored door is missing, retain
 * a reasonable camera/fallback and still enter Level 1 rather than hang. */
function reportStep(step: typeof tutorialSteps[number]) {
  if (tutorial.known && !tutorial.seen && !tutorialDebug()) room.send('tutorialStep', { index: tutorialSteps.indexOf(step) })
}

function startLobbyTour(){
  reportStep('lobby')
  const actualLevels=levelsDoorFrame()
  const levels=actualLevels??{pos:Vector3.create(64,0,25.5),inward:Vector3.create(0,0,-1)}
  const doors={
    levels,
    editor:lobbyDoorFrame('editor')??{pos:Vector3.create(49.25,0,12.75),inward:Vector3.create(1,0,0)},
    community:lobbyDoorFrame('community')??{pos:Vector3.create(79,0,12.75),inward:Vector3.create(-1,0,0)}
  }
  const p=lobbyPenguinFrame()
  const layout=lobbyTourLayout(doors,p.penguin,p.cube)
  // Reposition before the first shot (normally while loading is fading).
  // Juno never slides, walks through the door, shrinks or disappears on camera.
  const cameras:Entity[]=[]
  let entryCamera:Entity|undefined
  try{
    for(const [i,shot] of layout.shots.entries())cameras.push(makeTourCamera(shot.pos,shot.look,shot.fov,i===0?.7:LOBBY_SHOT_BLEND))
    entryCamera=makeTourCamera(layout.entryStart,layout.entryLook,60,TOUR_ENTRY_BLEND_SECONDS)
    const junoPose=stationJuno(layout.juno,levels.inward)
    lobbyTour={layout,cameras,entryCamera,junoPose,hasLevelsDoor:!!actualLevels,phase:'dialogue',elapsed:0,shot:0,shotAge:0}
  }catch(error){
    for(const e of cameras)engine.removeEntity(e)
    if(entryCamera!==undefined)engine.removeEntity(entryCamera)
    throw error
  }
  session.lobbyTour=true
  session.menuOpen=false
  session.codeOpen=false
  closeDialogue()
  freeze()
  openTalk(layout.pages.map(page => page.key),false)
  showLobbyShot(0)
}

function startLobbyEntry(){
  const tour=lobbyTour
  if(!tour||tour.phase!=='dialogue')return
  tour.phase='opening';tour.elapsed=0
  holdLevelsDoorOpen(true)
  pokeNpcTalk('juno')
  MainCamera.createOrReplace(engine.CameraEntity,{virtualCameraEntity:tour.entryCamera})
}

/** Restore the original talking NPC once the view is black, then let the
 * normal Level 1 cinematic take ownership of the camera and input. */
function releaseLobbyTour(keepFrozen:boolean){
  const tour=lobbyTour
  if(!tour)return
  lobbyTour=null
  holdLevelsDoorOpen(false)
  if(tour.junoPose){
    const t=Transform.getMutableOrNull(tour.junoPose.entity)
    if(t){t.position=tour.junoPose.position;t.rotation=tour.junoPose.rotation}
  }
  const owned=[...tour.cameras,tour.entryCamera]
  const main=MainCamera.getMutableOrNull(engine.CameraEntity)
  if(main?.virtualCameraEntity!==undefined&&owned.some(e=>e===main.virtualCameraEntity))main.virtualCameraEntity=undefined
  for(const e of owned)removeLater.push({e,at:Date.now()+1500})
  if(!keepFrozen){
    session.lobbyTour=false
    handoffAt=0
    closeTalk()
    unfreeze()
  }
}

function lobbyTourSystem(dt:number){
  const tour=lobbyTour
  if(!tour)return
  if(tour.phase!=='transition'&&(!session.inLobby||session.communityOpen||editor.open)){
    releaseLobbyTour(false)
    return
  }
  freeze()
  tour.elapsed+=dt
  if(tour.phase==='dialogue'){
    tour.shotAge+=dt
    // The overview sweeps gently across the lobby. Penguin close-up
    // follows the live penguin AND its moving cube, not a fixed spawn point.
    if(tour.shot===1){
      const k=tourEase(tour.shotAge/TOUR_OVERVIEW_SECONDS)
      const pos=Vector3.lerp(tour.layout.overviewStart,tour.layout.overviewEnd,k)
      const camera=Transform.getMutable(tour.cameras[1])
      camera.position=pos
      camera.rotation=Quaternion.fromLookAt(pos,tour.layout.overviewLook)
    }else if(tour.shot===4){
      const p=lobbyPenguinFrame(),shot=penguinShot(p.penguin,p.cube)
      const camera=Transform.getMutable(tour.cameras[4])
      const k=Math.min(1,dt*3)
      camera.position=Vector3.lerp(camera.position,shot.pos,k)
      camera.rotation=Quaternion.slerp(camera.rotation,Quaternion.fromLookAt(camera.position,shot.look),k)
    }
    return
  }
  if(tour.phase==='opening'){
    const open=!tour.hasLevelsDoor||levelsDoorIsOpen()
    // Wait for the actual runes/door animation, with a bounded fallback.
    if(tourDoorReady(tour.elapsed,open)){
      tour.phase='approach';tour.elapsed=0
    }
    return
  }
  if(tour.phase==='approach'){
    Transform.getMutable(tour.entryCamera).position=tourEntryPosition(tour.layout.entryStart,tour.layout.entryEnd,tour.elapsed)
    if(tour.elapsed<TOUR_ENTRY_SECONDS||portalTransition.active)return
    tour.phase='transition'
    // The avatar did not walk across the lobby. Reuse the existing portal
    // fade and the usual teleport into the first tutorial level.
    beginPortalTransition(async()=>{
      releaseLobbyTour(true)
      try{
        await loadLevel(0)
        handoffAt=Date.now()
      }catch(error){
        console.error('[INTRO] Could not enter Level 1',error)
        session.lobbyTour=false
        unfreeze()
      }
    })
  }
}

// ---------------------------------------------------------------- the level 1 cinematic

interface Shot {
  pos: Vector3
  look: Vector3
  text: string
}

const SHOT_BLEND_S = 1.6 // camera move between shots
const BACK_BLEND_S = 1.2 // the last move, back to where the player's camera was

let shots: Shot[] = []
let cams: Entity[] = []
let frozen = false
let handBackAt = 0 // Date.now() at which the camera is released, 0 = not pending
let removeCamsAt = 0

function buildShots(): Shot[] | null {
  const pts = tutorialPoints()
  const cam = Transform.getOrNull(engine.CameraEntity)
  if (pts === null || cam === null) return null
  const { origin, tile, floorTop } = levelGeometry()
  const centre = Vector3.create(origin.x, floorTop, origin.z)
  const block = pts.blockTop(0) ?? centre
  const plate = pts.plates[0] ?? centre
  const door = pts.door ?? plate
  // the levels have the player's start in the south and the exit in the north (+z): every shot looks north
  const from = (p: Vector3, dx: number, up: number, dz: number) => Vector3.create(p.x + dx, p.y + up, p.z + dz)
  return [
    { pos: from(centre, 0, 20, -16), look: centre, text: 'intro.shot.1' },
    { pos: from(block, -tile * 1.6, 4.5, -tile * 2.2), look: from(block, 0, -1, 0), text: 'intro.shot.2' },
    { pos: from(plate, -tile * 1.6, 5.5, -tile * 2.4), look: plate, text: 'intro.shot.3' },
    { pos: from(door, 0, 6, -tile * 3), look: from(door, 0, 2.5, 0), text: 'intro.shot.4' },
    // back to where the player's camera is now (the avatar stays frozen until then, so this pose is still right)
    // (its rotation is the camera's own, set in startCinematic; `look` is unused)
    { pos: cam.position, look: cam.position, text: 'intro.shot.5' }
  ]
}

function startCinematic(): boolean {
  const built = buildShots()
  const cam = Transform.getOrNull(engine.CameraEntity)
  if (built === null || cam === null) return false
  reportStep('cinematic')
  shots = built
  cams = shots.map((s, i) => {
    const e = engine.addEntity()
    const last = i === shots.length - 1
    Transform.create(e, { position: s.pos, rotation: last ? cam.rotation : Quaternion.fromLookAt(s.pos, s.look) })
    VirtualCamera.create(e, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(last ? BACK_BLEND_S : SHOT_BLEND_S) } })
    return e
  })
  freeze()
  openTalk(
    shots.map((s) => s.text),
    true
  )
  showShot(0)
  session.lobbyTour=false
  handoffAt=0
  return true
}

function showShot(i: number) {
  const e = cams[i]
  if (e === undefined) return
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: e })
  if (i === cams.length - 1) {
    // the last shot is the player's own view: release the avatar now and the camera once the move back has finished
    unfreeze()
    handBackAt = Date.now() + BACK_BLEND_S * 1000 + 100
  }
}

function freeze() {
  if (InputModifier.has(engine.PlayerEntity)) return // something else holds a modifier on it
  InputModifier.create(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
  frozen = true
}

function unfreeze() {
  if (!frozen) return
  frozen = false
  const m = InputModifier.getOrNull(engine.PlayerEntity)?.mode
  if (m?.$case === 'standard' && m.standard.disableAll) InputModifier.deleteFrom(engine.PlayerEntity)
}

function releaseCamera() {
  handBackAt = 0
  const main = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (main && !topDownView.on) main.virtualCameraEntity = undefined
  // keep the camera entities a moment so the view blends back instead of jumping
  removeCamsAt = Date.now() + 1500
}

function endCinematic() {
  talk.cinematic = false
  cineDone = true
  unfreeze()
  if (cams.length) releaseCamera()
  startCoach()
}

// ---------------------------------------------------------------- the level 1 coach

type CoachStep = 'off' | 'push1' | 'nice' | 'topdown' | 'push2' | 'exit'

const PAN_BLEND_S = 1.8 // camera move up to the top-down view, and back
const PAN_HOLD_S = 3.4 // time looking down at the maze

// the puddle to stand on: its width, on the tile next to the block (its centre 1.65 m from the block's face), and the
// extra push reach that covers all of it (its far edge is 2.9 m from the face; PUSH_REACH alone is 0.75 m)
const SPOT_SIZE = 2.5
const PUDDLE_REACH = 2.3

let coachStep: CoachStep = 'off'
/** The coach is waiting for a push: the HUD shows the push prompt over the coaching line, blinking. */
export const coachWantsPush = () => coachStep === 'push1' || coachStep === 'push2'
let coachAge = 0
let coachMoves = -1
let coachGen = -1
let plan: PushPlan | null = null
let panCam: Entity | null = null
let panPhase: 'none' | 'up' | 'back' = 'none'
let panBackAt = 0

function startCoach() {
  reportStep('push1')
  coachStep = 'push1'
  coachAge = 0
  coachMoves = session.moves
  coachGen = levelGen
  plan = null
}

function endCoach(seen: boolean) {
  coachStep = 'off'
  endPan()
  unfreeze()
  hideMarkers()
  if (talk.coach) closeTalk()
  if (seen) markTutorialSeen()
  introDone = true
}

function setCoach(step: CoachStep) {
  if (coachStep === step) return
  if (step !== 'off') reportStep(step)
  coachStep = step
  coachAge = 0
  // "Very good" and the top-down pan hold the avatar still (see coachSystem); every other step hands it back
  if (step !== 'nice' && step !== 'topdown') unfreeze()
}

/** Juno's coaching line; replaced in place when it changes. */
function coachSay(line: string, withNext = false) {
  if (talk.open && !talk.coach) return // a real dialog is up: wait
  if (talk.open && talk.lines[0] === line) return
  openTalk([line], false, true, withNext)
}

/** Next on a coaching line that waits for it. */
function coachNext() {
  talk.closedAt = Date.now() // the E that pressed Next must not also push a block
  if (coachStep !== 'nice') return
  // already looking from above (the player found the top-down view): no pan needed
  if (topDownView.on) setCoach('push2')
  else {
    setCoach('topdown')
    startPan()
  }
}

function startPan() {
  const { origin, floorTop } = levelGeometry()
  const centre = Vector3.create(origin.x, floorTop, origin.z)
  // straight above the maze, a hair south so "look at" has a direction to work with
  const pos = Vector3.create(origin.x, floorTop + 26, origin.z - 0.5)
  panCam = engine.addEntity()
  Transform.create(panCam, { position: pos, rotation: Quaternion.fromLookAt(pos, centre) })
  VirtualCamera.create(panCam, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(PAN_BLEND_S) } })
  freeze()
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: panCam })
  panPhase = 'up'
}

function panBack() {
  panPhase = 'back'
  panBackAt = Date.now()
  const main = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (main && !topDownView.on) main.virtualCameraEntity = undefined
}

function endPan() {
  if (panPhase === 'up') panBack()
  if (panPhase !== 'none') unfreeze()
  panPhase = 'none'
  if (panCam !== null) {
    engine.removeEntity(panCam)
    panCam = null
  }
}

function coachSystem(dt: number) {
  pushAssist.reach = 0 // set again below while a push step is waiting
  if (coachStep === 'off') return
  coachAge += dt
  // only on level 1, in play: anywhere else the coach waits (and starts over when level 1 is loaded again)
  if (editor.open || session.inLobby || session.levelIndex !== 0 || portalTransition.active) {
    endPan()
    unfreeze()
    hideMarkers()
    if (talk.coach) closeTalk()
    return
  }
  if (levelGen !== coachGen) {
    // a restart or a reload of level 1
    coachGen = levelGen
    coachMoves = session.moves
    plan = null
    endPan()
    setCoach(coachStep === 'push1' || coachStep === 'nice' ? 'push1' : 'push2')
  }
  if (session.solved) {
    endCoach(true)
    return
  }
  const pushed = session.moves > coachMoves
  if (session.moves !== coachMoves) {
    coachMoves = session.moves
    plan = null // the blocks moved: ask the solver again
  }
  const pts = tutorialPoints()
  const lift = (p: Vector3 | null, up: number) => (p === null ? null : Vector3.create(p.x, p.y + up, p.z))
  let arrow: Vector3 | null = null
  let arrowSize = 1
  let ring: Vector3 | null = null

  if (session.unlocked) setCoach('exit')
  else if (pushed && coachStep === 'push1') setCoach('nice')

  switch (coachStep) {
    case 'nice':
      // the avatar stays still from the push until the pan is over, so an eager player cannot push the block on and
      // break the lesson. Asked every frame: right after a push the push emote holds its own modifier, and the freeze
      // takes over the moment it lets go.
      freeze()
      coachSay('intro.coach.nice', true)
      break
    case 'topdown':
      freeze()
      coachSay('intro.coach.topDown')
      // the camera starts back down and the next line comes in with it (the avatar is let go once the camera is home)
      if (panPhase === 'up' && coachAge > PAN_BLEND_S + PAN_HOLD_S) {
        panBack()
        setCoach('push2')
      }
      break
    case 'exit':
      coachSay('intro.coach.exit')
      if (pts !== null && pts.door !== null) {
        arrow = lift(pts.door, 6.5)
        arrowSize = 1.5
      }
      break
    case 'push1':
    case 'push2': {
      if (session.stuck) {
        coachSay('intro.coach.stuck')
        break
      }
      // while a block slides or settles the level is not final yet: no ring until it is
      if (playView()?.busy ?? true) {
        plan = null
        break
      }
      if (plan === null) plan = planNextPush()
      if (plan.kind !== 'push' || pts === null) break
      arrow = lift(pts.blockTop(plan.blockIndex), 0.8)
      // the puddle fills the tile to stand on, and while the coach waits for this push E works from anywhere on it
      ring = pts.stand(plan.stand)
      pushAssist.reach = PUDDLE_REACH
      if (topDownView.on) {
        coachSay('intro.coach.topDownPush')
        break
      }
      // "That's the spot" only when the push really is ready: the same contact test that lets E push
      const ready = pushPrompt.block === plan.blockIndex && pushPrompt.dir === plan.dir && !pushPrompt.busy
      if (ready) coachSay('intro.coach.ready')
      else if (coachStep === 'push1') coachSay('intro.coach.push1')
      else coachSay('intro.coach.push2')
      break
    }
  }
  // the camera on its way back from the top-down pan: hold the avatar until it is home
  if (panPhase === 'back') {
    freeze()
    if (Date.now() - panBackAt > PAN_BLEND_S * 1000 + 200) endPan()
  }
  placeArrow(0, arrow, arrowSize)
  placeRing(ring, SPOT_SIZE)
}

// ---------------------------------------------------------------- deciding when

let decided = false

/**
 * The loading screen (hud/loadingOverlay.tsx): black, with ice cubes hopping, until the server has answered (the same
 * moment `decided` turns true, see the timings above). Then it fades out and, for a new player, Juno greets.
 * The avatar is held still while it shows, so a new player is still in front of Juno when it lifts.
 */
export const LOADING_FADE_MS = 600
export const loading = { on: true, endedAt: 0 }
let isNew = false // this player has not seen the intro
let lateAnswer = false // the loading screen gave up before the server answered: still listening for it
let greeted = false
let introDone = false
let cineDone = false // the level 1 cinematic has played this visit
let lastPoke = 0 // talk.lineAt of the last line Juno animated
let greetWait = 0 // wait only briefly for Juno to load
let cineIn = -1
let lastGen = -1
let inSceneAt = 0 // Date.now() of the first frame with the player in the scene
let connectedAt = 0 // Date.now() when the server connection was first seen

function introSystem(dt: number) {
  if (loading.on) freeze() // asked every frame: the avatar may not exist on the very first ones

  if (inSceneAt === 0 && Transform.has(engine.PlayerEntity) && Transform.has(engine.CameraEntity)) inSceneAt = Date.now()
  const shown = inSceneAt === 0 ? 0 : Date.now() - inSceneAt
  if (!tutorialDebug() && connectedAt === 0 && isStateSyncronized()) connectedAt = Date.now()
  const ready = tutorialDebug() || tutorial.known || (connectedAt > 0 && Date.now() - connectedAt > ANSWER_WAIT_MS)
  if (!decided && shown > LOADING_MIN_MS && ready) {
    decided = true
    loading.on = false
    loading.endedAt = Date.now()
    // No answer yet: returning until the server says otherwise.
    isNew = (tutorial.known && !tutorial.seen) || INTRO_EVERY_VISIT || tutorialDebug()
    lateAnswer = !tutorialDebug() && !tutorial.known && !isNew
    if(isNew&&session.inLobby)session.lobbyTour=true
    else unfreeze()
  }
  // a late answer: a new player after all gets the welcome, but only from the lobby (never mid-level)
  if (lateAnswer && tutorial.known) {
    if (tutorial.seen) lateAnswer = false
    else if (session.inLobby && !session.communityOpen && !portalTransition.active && !talk.open) {
      lateAnswer = false
      isNew = true
      session.lobbyTour=true
    }
  }

  // the camera handback and clean-up run whatever else happens
  if (handBackAt && Date.now() >= handBackAt) releaseCamera()
  if (removeCamsAt && Date.now() >= removeCamsAt) {
    removeCamsAt = 0
    for (const e of cams) engine.removeEntity(e)
    cams = []
  }

  lobbyTourSystem(dt)
  // Keep the input locked until the existing Level 1 cinematic takes over.
  if(session.lobbyTour&&!lobbyTour&&!handoffAt&&!greeted&&(!session.inLobby||session.communityOpen||editor.open)){
    session.lobbyTour=false;unfreeze()
  }
  if(session.lobbyTour&&!lobbyTour&&handoffAt){
    freeze()
    if(!portalTransition.active&&(session.inLobby||session.levelIndex!==0||Date.now()-handoffAt>8000)){
      session.lobbyTour=false;handoffAt=0;unfreeze()
    }
  }
  // While Juno talks, her own normal dialogue stays shut.
  npcGate.busy = session.communityOpen || session.lobbyTour || talk.open || loading.on
  if (talk.open && !talk.coach && talk.lineAt > lastPoke) {
    lastPoke = talk.lineAt
    pokeNpcTalk('juno')
  }
  for (let i = removeLater.length - 1; i >= 0; i--) {
    if (Date.now() < removeLater[i].at) continue
    engine.removeEntity(removeLater[i].e)
    removeLater.splice(i, 1)
  }
  coachSystem(dt)

  // E moves a dialog on (desktop; phones tap the button). A coaching line that waits for an action is not a dialog: there
  // E pushes the block.
  if (talk.open && (!talk.coach || talk.next) && inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)) nextLine()

  if (talk.open && !talk.coach) {
    // the lobby welcome belongs to the lobby
    if (!talk.cinematic && (!session.inLobby || editor.open)) closeTalk()
    else if (talk.cinematic) {
      // lines move on with Next only; leaving level 1 mid-cinematic (menu, lobby, editor) ends it
      if (talk.cinematic && (session.inLobby || editor.open || session.levelIndex !== 0)) abortCinematic()
    }
    return
  }

  if (!decided || !isNew || introDone || editor.open || session.communityOpen) return

  // First visit: station Juno and frame the welcome while the loading
  // overlay fades, not after releasing the avatar into the lobby.
  if(session.inLobby&&!greeted&&!portalTransition.active&&!loading.on){
    session.lobbyTour=true
    freeze()
    greetWait+=dt
    if(juno()!==null||greetWait>=2){
      greeted=true
      try{startLobbyTour()}
      catch(error){
        console.error('[INTRO] Could not start lobby tour',error)
        if(lobbyTour)releaseLobbyTour(false)
        else{session.lobbyTour=false;unfreeze()}
      }
      return
    }
  }

  // the cinematic: when level 1 has just loaded and the portal fade is over (once per visit; then the coach takes over)
  if (!cineDone && coachStep === 'off' && !session.inLobby && session.levelIndex === 0 && !topDownView.on && !portalTransition.active && session.moves === 0) {
    if (levelGen !== lastGen) {
      lastGen = levelGen
      cineIn = 0.6 // let the camera settle behind the avatar first
    }
    if (cineIn >= 0) {
      cineIn -= dt
      if (cineIn < 0 && !startCinematic()) cineIn = 0.2 // not ready yet: try again shortly
    }
  } else if (session.inLobby) {
    lastGen = -1
    cineIn = -1
  }
}

export function setupIntro() {
  engine.addSystem(introSystem, undefined, 'slide-maze-intro')
}
