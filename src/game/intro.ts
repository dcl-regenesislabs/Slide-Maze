// The first visit: a loading screen, Juno's welcome, the level 1 cinematic and the guided level 1.
//
// - Until the server answers, a black loading screen (hud/loadingOverlay.tsx) holds the avatar still.
// - Then Juno (the expedition explorer standing in the lobby, see npcs.ts / npcData.ts) welcomes a first-time player in a
//   camera close-up and sends them to the LEVELS door. On later visits she is just the lobby NPC: "Talk to Juno" opens her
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
import { markTutorialSeen, tutorial } from './levelStore'
import { portalTransition } from './portalTransition'
import { editor, session } from './session'
import { levelGen, pushAssist, pushPrompt, levelGeometry, planNextPush, playView, PushPlan, topDownView, tutorialPoints } from './world'
import { NPC_PROFILES } from './npcData'
import { npcGate, pokeNpcTalk } from './dialogue'
import { setNpcSolid } from './npcs'
import { hideMarkers, placeArrow, placeRing } from './coachMarkers'
import { mobile } from '../hud/platform'
import { holdLevelsDoorOpen, levelsDoorFrame } from './lobbyDoors'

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

const GREETING = [
  "Hey, you made it! I'm Juno. Our expedition came down into this frozen cave, and down here everything slides.",
  "The cave is full of icy mazes. I'll show you how they work.",
  "I'll open the LEVELS door for you. Meet me inside!"
]

const pushHow = () => (mobile() ? 'tap the cube button' : 'press E')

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

export const currentLine = (): string | null => (talk.open ? talk.lines[talk.index] ?? null : null)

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
    const wasGreeting = !wasCinematic && greetCam !== null
    closeTalk()
    if (wasCinematic) endCinematic()
    else if (wasGreeting && !startSendOff()) unframeNpc()
    return
  }
  talk.index++
  talk.lineAt = Date.now()
  if (talk.cinematic) showShot(talk.index)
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

/** Where an entity stands in the scene, through its parents (Juno sits in the Hub's "NPCs" group). */
function worldPosition(e: Entity): Vector3 {
  let pos = Transform.get(e).position
  let parent = Transform.get(e).parent
  for (let depth = 0; depth < 8 && parent !== undefined && parent !== engine.RootEntity && Transform.has(parent); depth++) {
    const t = Transform.get(parent)
    const scaled = Vector3.create(pos.x * t.scale.x, pos.y * t.scale.y, pos.z * t.scale.z)
    pos = Vector3.add(Vector3.rotate(scaled, t.rotation), t.position)
    parent = t.parent
  }
  return pos
}

// The first-visit welcome is framed: the camera cuts to a close-up of Juno while she talks, and comes back to the player
// when the dialog closes.
const GREET_CAM_BLEND_S = 0.7
let greetCam: Entity | null = null

function frameNpc() {
  const npc = juno()
  if (npc === null) return
  const me = Transform.getOrNull(engine.PlayerEntity)
  const at = worldPosition(npc)
  const head = Vector3.create(at.x, at.y + 1.55, at.z)
  // from Juno towards the player, a little to the side, at eye height
  let dx = me ? me.position.x - at.x : 0
  let dz = me ? me.position.z - at.z : -1
  const d = Math.hypot(dx, dz) || 1
  dx /= d
  dz /= d
  const pos = Vector3.create(at.x + dx * 2.8 - dz * 0.9, at.y + 1.75, at.z + dz * 2.8 + dx * 0.9)
  greetCam = engine.addEntity()
  Transform.create(greetCam, { position: pos, rotation: Quaternion.fromLookAt(pos, head) })
  VirtualCamera.create(greetCam, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(GREET_CAM_BLEND_S) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: greetCam })
  freeze()
}

function unframeNpc() {
  if (greetCam === null) return
  const main = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (main && main.virtualCameraEntity === greetCam) main.virtualCameraEntity = undefined
  unfreeze()
  const cam = greetCam
  greetCam = null
  // keep it a moment so the view blends back instead of jumping
  removeLater.push({ e: cam, at: Date.now() + 1200 })
}

const removeLater: { e: Entity; at: number }[] = []

function greet(lines: string[]) {
  if (juno() === null) return
  openTalk(lines, false)
  frameNpc()
}

// ---------------------------------------------------------------- the send-off: Juno skates to the LEVELS door

// After her last welcome line Juno skates across the ice to the LEVELS door (no walk clip: on ice she slides), the camera
// following her; the door's runes light up and it swings open, she glides through and is gone ("Meet me inside!"), and the
// camera comes back to the player. The door is held open until the player goes through. She is back at her spot the next
// time the player is in the lobby.

const SKATE_SPEED = 4 // metres per second at full glide
const TURN_S = 0.45 // turning on the spot to face where she goes
const DOOR_GAP = 2.6 // metres in front of the door where she stops while it opens
const DOOR_WAIT_S = 2.2 // the runes (0.6 s) and the doors (1 s), and a beat
const INTO_S = 1.1 // gliding through the doorway
const FADE_S = 0.35 // shrinking away once inside
const LEAN = 0.12 // radians she leans into the glide

interface SendOff {
  e: Entity
  local: { position: Vector3; rotation: Quaternion; scale: Vector3 } // her Hub placement, restored later
  parent: { pos: Vector3; rot: Quaternion; scale: Vector3 } // her parents' combined transform (world = parent ∘ local)
  start: Vector3 // world
  stop: Vector3 // in front of the door
  inside: Vector3 // past the doors
  skateS: number
  t: number
  phase: 'turn' | 'skate' | 'door' | 'into' | 'fade' | 'hold' | 'back'
  follow: Entity // camera that keeps her in frame
  doorCam: Entity
  from: Quaternion // world facing at the start of a turn
}

let sendOff: SendOff | null = null
let junoAway: { e: Entity; local: SendOff['local']; at: number } | null = null
const JUNO_BACK_MS = 15000 // the player has not followed her in: she is back at her spot, the door back to normal

/** The combined transform of an entity's parents (Juno sits in the Hub's "NPCs" group). */
function parentFrame(e: Entity): SendOff['parent'] {
  let pos = Vector3.Zero()
  let rot = Quaternion.Identity()
  let scale = Vector3.One()
  let parent = Transform.get(e).parent
  for (let depth = 0; depth < 8 && parent !== undefined && parent !== engine.RootEntity && Transform.has(parent); depth++) {
    const t = Transform.get(parent)
    // world = t ∘ acc
    pos = Vector3.add(Vector3.rotate(Vector3.create(pos.x * t.scale.x, pos.y * t.scale.y, pos.z * t.scale.z), t.rotation), t.position)
    rot = Quaternion.multiply(t.rotation, rot)
    scale = Vector3.create(scale.x * t.scale.x, scale.y * t.scale.y, scale.z * t.scale.z)
    parent = t.parent
  }
  return { pos, rot, scale }
}

/** Put her at a world position and facing (through her parents). */
function placeJuno(s: SendOff, world: Vector3, facing: Quaternion, shrink = 1) {
  const inv = Quaternion.create(-s.parent.rot.x, -s.parent.rot.y, -s.parent.rot.z, s.parent.rot.w)
  const d = Vector3.rotate(Vector3.subtract(world, s.parent.pos), inv)
  const t = Transform.getMutable(s.e)
  t.position = Vector3.create(d.x / s.parent.scale.x, d.y / s.parent.scale.y, d.z / s.parent.scale.z)
  t.rotation = Quaternion.multiply(inv, facing)
  t.scale = Vector3.scale(s.local.scale, shrink)
}

const flatTo = (a: Vector3, b: Vector3) => Vector3.normalize(Vector3.create(b.x - a.x, 0, b.z - a.z))
const faceDir = (dir: Vector3) => Quaternion.fromLookAt(Vector3.Zero(), dir) // the model looks along +Z
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)

function startSendOff(): boolean {
  const e = juno()
  const door = levelsDoorFrame()
  const me = Transform.getOrNull(engine.PlayerEntity)
  if (e === null || door === null || me === null) return false
  const t = Transform.get(e)
  const start = worldPosition(e)
  const y = start.y
  const stop = Vector3.create(door.pos.x + door.inward.x * DOOR_GAP, y, door.pos.z + door.inward.z * DOOR_GAP)
  const inside = Vector3.create(door.pos.x - door.inward.x * 1.6, y, door.pos.z - door.inward.z * 1.6)
  const dist = Vector3.distance(start, stop)

  // the follow shot: off to the side of her path (the player's side), far enough to see the whole run
  const dir = flatTo(start, stop)
  let side = Vector3.create(-dir.z, 0, dir.x)
  const mid = Vector3.lerp(start, stop, 0.5)
  if ((me.position.x - mid.x) * side.x + (me.position.z - mid.z) * side.z < 0) side = Vector3.scale(side, -1)
  const back = Math.max(6, dist * 0.75)
  const followPos = Vector3.create(mid.x + side.x * back - dir.x * 2, y + 3.6, mid.z + side.z * back - dir.z * 2)
  const follow = engine.addEntity()
  Transform.create(follow, { position: followPos, rotation: Quaternion.fromLookAt(followPos, start) })
  VirtualCamera.create(follow, { lookAtEntity: e, defaultTransition: { transitionMode: VirtualCamera.Transition.Time(1) } })

  // the door shot: from the lobby, looking at the doors, Juno in front of them
  const doorPos = Vector3.create(door.pos.x + door.inward.x * 9 + side.x * 2.5, door.pos.y + 3.2, door.pos.z + door.inward.z * 9 + side.z * 2.5)
  const doorCam = engine.addEntity()
  Transform.create(doorCam, { position: doorPos, rotation: Quaternion.fromLookAt(doorPos, Vector3.create(door.pos.x, door.pos.y + 2.4, door.pos.z)) })
  VirtualCamera.create(doorCam, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(1.2) } })

  sendOff = {
    e,
    local: { position: t.position, rotation: t.rotation, scale: t.scale },
    parent: parentFrame(e),
    start,
    stop,
    inside,
    skateS: Math.max(1.2, dist / SKATE_SPEED),
    t: 0,
    phase: 'turn',
    follow,
    doorCam,
    from: Quaternion.multiply(parentFrame(e).rot, t.rotation)
  }
  // the close-up hands over to the follow shot (the avatar stays frozen until the camera is back)
  const old = greetCam
  greetCam = null
  if (old !== null) removeLater.push({ e: old, at: Date.now() + 1500 })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: follow })
  freeze()
  setNpcSolid('juno', false) // she skates through, never into, the (frozen) player
  return true
}

function sendOffSystem(dt: number) {
  // she is back at her spot whenever the player is back in the lobby after going through
  if (junoAway !== null && sendOff === null && (!session.inLobby || (!portalTransition.active && Date.now() - junoAway.at > JUNO_BACK_MS))) junoBack()
  const s = sendOff
  if (s === null) return
  if (!session.inLobby || editor.open) {
    finishSendOff(true)
    return
  }
  s.t += dt
  const dir = flatTo(s.start, s.stop)
  switch (s.phase) {
    case 'turn': {
      const k = Math.min(1, s.t / TURN_S)
      placeJuno(s, s.start, Quaternion.slerp(s.from, faceDir(dir), ease(k)))
      if (k >= 1) next(s, 'skate')
      break
    }
    case 'skate': {
      const k = Math.min(1, s.t / s.skateS)
      const at = Vector3.lerp(s.start, s.stop, ease(k))
      // a lean into the glide, strongest mid-run, and a gentle sway like skating strides
      const lean = Math.sin(Math.PI * k) * LEAN
      const sway = Math.sin(s.t * 5) * 0.08 * Math.sin(Math.PI * k)
      const tilt = Quaternion.fromEulerDegrees(lean * 57.3, 0, sway * 57.3)
      placeJuno(s, at, Quaternion.multiply(faceDir(dir), tilt))
      if (k >= 1) {
        next(s, 'door')
        holdLevelsDoorOpen(true)
        MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: s.doorCam })
        pokeNpcTalk('juno') // a little flourish when she gets there
      }
      break
    }
    case 'door': {
      // she turns back towards the camera while the door opens
      const doorCam = Transform.get(s.doorCam).position
      const k = Math.min(1, s.t / TURN_S)
      placeJuno(s, s.stop, Quaternion.slerp(faceDir(dir), faceDir(flatTo(s.stop, doorCam)), ease(k)))
      if (s.t >= DOOR_WAIT_S) {
        s.from = faceDir(flatTo(s.stop, doorCam))
        next(s, 'into')
      }
      break
    }
    case 'into': {
      const k = Math.min(1, s.t / INTO_S)
      const into = flatTo(s.stop, s.inside)
      placeJuno(s, Vector3.lerp(s.stop, s.inside, ease(k)), Quaternion.slerp(s.from, faceDir(into), Math.min(1, k * 3)))
      if (k >= 1) next(s, 'fade')
      break
    }
    case 'fade': {
      const k = Math.min(1, s.t / FADE_S)
      placeJuno(s, s.inside, faceDir(flatTo(s.stop, s.inside)), Math.max(0.001, 1 - ease(k)))
      if (k >= 1) next(s, 'hold')
      break
    }
    case 'hold':
      if (s.t >= 0.6) {
        next(s, 'back')
        const main = MainCamera.getMutableOrNull(engine.CameraEntity)
        if (main) main.virtualCameraEntity = undefined
      }
      break
    case 'back':
      if (s.t >= 1.2) finishSendOff(false)
      break
  }
}

function next(s: SendOff, phase: SendOff['phase']) {
  s.phase = phase
  s.t = 0
}

/** The camera is back with the player: let them go. `abort` (they left the lobby midway) puts Juno straight back. */
function finishSendOff(abort: boolean) {
  const s = sendOff
  if (s === null) return
  sendOff = null
  const main = MainCamera.getMutableOrNull(engine.CameraEntity)
  if (main && (main.virtualCameraEntity === s.follow || main.virtualCameraEntity === s.doorCam)) main.virtualCameraEntity = undefined
  removeLater.push({ e: s.follow, at: Date.now() + 1500 }, { e: s.doorCam, at: Date.now() + 1500 })
  unfreeze()
  junoAway = { e: s.e, local: s.local, at: Date.now() } // hidden inside the door until the player goes through (or a while)
  if (abort) junoBack()
}

/** Juno back at her Hub spot, the Levels door back to normal. */
function junoBack() {
  if (junoAway === null) return
  const t = Transform.getMutableOrNull(junoAway.e)
  if (t) {
    t.position = junoAway.local.position
    t.rotation = junoAway.local.rotation
    t.scale = junoAway.local.scale
  }
  junoAway = null
  holdLevelsDoorOpen(false)
  setNpcSolid('juno', true)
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
    { pos: from(centre, 0, 20, -16), look: centre, text: 'This is your first maze. Let me show you around!' },
    { pos: from(block, -tile * 1.6, 4.5, -tile * 2.2), look: from(block, 0, -1, 0), text: 'This is an ice block. Push it and it slides until something stops it.' },
    { pos: from(plate, -tile * 1.6, 5.5, -tile * 2.4), look: plate, text: 'You need to push the block onto this plate on the ground.' },
    { pos: from(door, 0, 6, -tile * 3), look: from(door, 0, 2.5, 0), text: 'Cover the plate and the exit opens. Walk through it to finish the level!' },
    // back to where the player's camera is now (the avatar stays frozen until then, so this pose is still right)
    // (its rotation is the camera's own, set in startCinematic; `look` is unused)
    { pos: cam.position, look: cam.position, text: "Your turn! Let's push that block together." }
  ]
}

function startCinematic(): boolean {
  const built = buildShots()
  const cam = Transform.getOrNull(engine.CameraEntity)
  if (built === null || cam === null) return false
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
      coachSay("Very good! You're almost done.", true)
      break
    case 'topdown':
      freeze()
      coachSay('Psst... you can also switch to the top-down view from Options, to see the whole maze like this!')
      // the camera starts back down and the next line comes in with it (the avatar is let go once the camera is home)
      if (panPhase === 'up' && coachAge > PAN_BLEND_S + PAN_HOLD_S) {
        panBack()
        setCoach('push2')
      }
      break
    case 'exit':
      coachSay('You did it! The exit is open. Now walk through the door to finish the level.')
      if (pts !== null && pts.door !== null) {
        arrow = lift(pts.door, 6.5)
        arrowSize = 1.5
      }
      break
    case 'push1':
    case 'push2': {
      if (session.stuck) {
        coachSay("Oops! That block can't reach the plate anymore. Press Restart and try again.")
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
        coachSay('Tap the glowing block, then the arrow that points away from the glowing spot.')
        break
      }
      // "That's the spot" only when the push really is ready: the same contact test that lets E push
      const ready = pushPrompt.block === plan.blockIndex && pushPrompt.dir === plan.dir && !pushPrompt.busy
      if (ready) coachSay(`That's the spot! Now ${pushHow()} to push the block.`)
      else if (coachStep === 'push1') coachSay('Go push the block! Walk up to the glowing spot against it.')
      else coachSay('Now push it once more, onto the plate! Walk up to the glowing spot.')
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
const loadingFaded = () => !loading.on && Date.now() - loading.endedAt > LOADING_FADE_MS
let isNew = false // this player has not seen the intro
let lateAnswer = false // the loading screen gave up before the server answered: still listening for it
let greeted = false
let introDone = false
let cineDone = false // the level 1 cinematic has played this visit
let lastPoke = 0 // talk.lineAt of the last line Juno animated
let greetIn = -1 // seconds until the welcome opens, -1 = not counting
let cineIn = -1
let lastGen = -1
let inSceneAt = 0 // Date.now() of the first frame with the player in the scene
let connectedAt = 0 // Date.now() when the server connection was first seen

function introSystem(dt: number) {
  if (loading.on) freeze() // asked every frame: the avatar may not exist on the very first ones

  if (inSceneAt === 0 && Transform.has(engine.PlayerEntity) && Transform.has(engine.CameraEntity)) inSceneAt = Date.now()
  const shown = inSceneAt === 0 ? 0 : Date.now() - inSceneAt
  if (connectedAt === 0 && isStateSyncronized()) connectedAt = Date.now()
  const ready = tutorial.known || (connectedAt > 0 && Date.now() - connectedAt > ANSWER_WAIT_MS)
  if (!decided && shown > LOADING_MIN_MS && ready) {
    decided = true
    loading.on = false
    loading.endedAt = Date.now()
    unfreeze()
    // no answer yet: returning until the server says otherwise
    isNew = (tutorial.known && !tutorial.seen) || INTRO_EVERY_VISIT
    lateAnswer = !tutorial.known && !isNew
  }
  // a late answer: a new player after all gets the welcome, but only from the lobby (never mid-level)
  if (lateAnswer && tutorial.known) {
    if (tutorial.seen) lateAnswer = false
    else if (session.inLobby && !portalTransition.active && !talk.open) {
      lateAnswer = false
      isNew = true
    }
  }

  // the camera handback and clean-up run whatever else happens
  if (handBackAt && Date.now() >= handBackAt) releaseCamera()
  if (removeCamsAt && Date.now() >= removeCamsAt) {
    removeCamsAt = 0
    for (const e of cams) engine.removeEntity(e)
    cams = []
  }

  if (greetCam !== null && sendOff === null && (!talk.open || talk.cinematic || talk.coach)) unframeNpc()
  sendOffSystem(dt)
  // while Juno talks in our box, her own "Talk to Juno" dialogue stays shut
  npcGate.busy = talk.open || loading.on || sendOff !== null || junoAway !== null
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

  if (!decided || !isNew || introDone || editor.open) return

  // the welcome: once per visit, as soon as the loading screen has gone (Juno is the first thing a new player sees)
  if (session.inLobby && !greeted && !portalTransition.active && loadingFaded() && juno() !== null) {
    if (greetIn < 0) greetIn = 0.25
    greetIn -= dt
    if (greetIn < 0) {
      greeted = true
      greet(GREETING)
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
