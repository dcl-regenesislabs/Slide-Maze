// The welcome and the level 1 intro (they replace the old guided tutorial: rings, arrows and the instruction strip).
//
// - Frost, an avatar NPC in the lobby, greets a first-time player ("Welcome to Slide Maze!") and sends them to the LEVELS
//   door. On later visits clicking Frost gives a short line.
// - The first time level 1 loads, a short cinematic flies the camera over the maze (overview, the block, the plate, the
//   exit) while Frost explains the goal, then hands the camera back to the player.
// - Then Frost coaches level 1 step by step, and each step waits for the player to do it: walk to the glowing ring and
//   push the block ("Very good!"), a camera pan up to the top-down view and back (it is in Options), push it again onto
//   the plate (the ring follows the solver, so an unplanned push just gets a new ring), then walk out through the door.
//   Markers: game/coachMarkers.ts. There is no Skip: the tutorial is short and every new player goes through it.
//
// All of it runs once per player: the server's tutorial flag (levelStore.ts) is set when level 1 is finished with the
// coach.
// Frost stands at NPC_POS unless the scene has an entity named 'NPC Frost' (placed in the Creator Hub): then there.
// The dialog box is hud/npcDialog.tsx; it only reads `talk` and calls nextLine.

import {
  AvatarShape,
  ColliderLayer,
  engine,
  Entity,
  InputAction,
  InputModifier,
  inputSystem,
  MainCamera,
  MeshCollider,
  PointerEventType,
  pointerEventsSystem,
  Transform,
  VirtualCamera
} from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { markTutorialSeen, tutorial } from './levelStore'
import { LOBBY_SPAWN } from './lobby'
import { portalTransition } from './portalTransition'
import { editor, session } from './session'
import { avatarTile, levelGen, levelGeometry, planNextPush, playView, PushPlan, topDownView, tutorialPoints } from './world'
import { levelsDoorPosition } from './lobbyDoors'
import { hideMarkers, placeArrow, placeRing } from './coachMarkers'
import { mobile } from '../hud/platform'

/** Testing: greet and play the cinematic on every visit, even for a player the server says has seen them. Keep false when shipping. */
export const INTRO_EVERY_VISIT = true

export const NPC_NAME = 'Frost'
const NPC_ENTITY_NAME = 'NPC Frost'
/** Where Frost stands if the scene has no 'NPC Frost' entity: a few steps in front of the spawn, off the walking line. */
const NPC_POS = Vector3.create(LOBBY_SPAWN.x + 3, 0, LOBBY_SPAWN.z + 3.5)
const GREET_DIST = 9 // metres: a first-time player this close to Frost gets the welcome
const TALK_DIST = 8 // metres: how far the "Talk" click reaches
const DECIDE_FALLBACK_MS = 10000 // the server has not said whether this player has seen the intro: treat them as new

const WEAR = (n: string) => `urn:decentraland:off-chain:base-avatars:${n}`

const GREETING = [
  'Welcome to Slide Maze!',
  "I'm Frost. I look after these icy mazes, and out here everything slides.",
  'Walk through the LEVELS door and I will show you how it works.'
]
const GREETING_AGAIN = ['Welcome back! The LEVELS door takes you to your next maze.']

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
    closeTalk()
    if (wasCinematic) endCinematic()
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

// ---------------------------------------------------------------- Frost

let npc: Entity | null = null
let waveCount = 0

function spawnNpc() {
  const placed = engine.getEntityOrNullByName(NPC_ENTITY_NAME)
  const where = placed && Transform.has(placed) ? Transform.get(placed) : null
  npc = engine.addEntity()
  Transform.create(npc, {
    position: where ? where.position : NPC_POS,
    // facing the spawn point
    rotation: where ? where.rotation : Quaternion.fromLookAt(NPC_POS, Vector3.create(LOBBY_SPAWN.x, 0, LOBBY_SPAWN.z))
  })
  if (placed) engine.removeEntity(placed) // the Hub entity is only a marker
  AvatarShape.create(npc, {
    id: 'frost-0001', // the Explorer shows the last 4 characters after the name
    name: NPC_NAME,
    bodyShape: WEAR('BaseMale'),
    wearables: [
      WEAR('eyebrows_02'),
      WEAR('mouth_01'),
      WEAR('eyes_03'),
      WEAR('curly_hair'),
      WEAR('elegant_sweater'),
      WEAR('cargo_pants'),
      WEAR('sport_shoes')
    ],
    hairColor: { r: 0.92, g: 0.95, b: 1 }, // frosty white
    skinColor: { r: 0.94, g: 0.82, b: 0.7 },
    emotes: []
  })
  // AvatarShape has no collider of its own: an invisible box catches the "Talk" click
  const hit = engine.addEntity()
  Transform.create(hit, { parent: npc, position: Vector3.create(0, 1, 0), scale: Vector3.create(0.9, 2, 0.9) })
  MeshCollider.setBox(hit, ColliderLayer.CL_POINTER)
  pointerEventsSystem.onPointerDown(
    { entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: 'Talk', maxDistance: TALK_DIST } },
    () => {
      if (talk.open || !session.inLobby) return
      greet(GREETING_AGAIN)
    }
  )
}

// The first-visit welcome is framed: the camera cuts to a close-up of Frost while he talks, and comes back to the player
// when the dialog closes.
const GREET_CAM_BLEND_S = 0.7
let greetCam: Entity | null = null

function frameFrost() {
  if (npc === null) return
  const me = Transform.getOrNull(engine.PlayerEntity)
  const at = Transform.get(npc).position
  const head = Vector3.create(at.x, at.y + 1.55, at.z)
  // from Frost towards the player, a little to the side, at eye height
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

function unframeFrost() {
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

function greet(lines: string[], framed = false) {
  if (npc === null) return
  // turn to the player and wave
  const me = Transform.getOrNull(engine.PlayerEntity)
  const tr = Transform.getMutable(npc)
  if (me) tr.rotation = Quaternion.fromLookAt(tr.position, Vector3.create(me.position.x, tr.position.y, me.position.z))
  const a = AvatarShape.getMutable(npc)
  a.expressionTriggerId = 'wave'
  a.expressionTriggerTimestamp = waveCount++
  openTalk(lines, false)
  if (framed) frameFrost()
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

let coachStep: CoachStep = 'off'
let coachAge = 0
let coachMoves = -1
let coachGen = -1
let plan: PushPlan | null = null
let panCam: Entity | null = null
let panPhase: 'none' | 'up' | 'back' = 'none'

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

/** Frost's coaching line; replaced in place when it changes. */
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
      if (panPhase === 'up' && coachAge > PAN_BLEND_S + PAN_HOLD_S) panBack()
      if (panPhase === 'back' && coachAge > PAN_BLEND_S * 2 + PAN_HOLD_S + 0.2) {
        endPan()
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
      ring = pts.stand(plan.stand)
      if (topDownView.on) {
        coachSay('Tap the glowing block, then the arrow that points away from the ring.')
        break
      }
      const here = avatarTile()
      const onRing = here !== null && here.x === plan.stand.x && here.y === plan.stand.y
      if (onRing) coachSay(`That's the spot! Now ${pushHow()} to push the block.`)
      else if (coachStep === 'push1') coachSay('Go push the block! First walk to the glowing ring next to it.')
      else coachSay('Now push it once more, onto the plate! Walk to the glowing ring.')
      break
    }
  }
  placeArrow(0, arrow, arrowSize)
  placeRing(ring)
}

// ---------------------------------------------------------------- deciding when

let decided = false

/**
 * The loading screen (hud/loadingOverlay.tsx): black, with ice cubes hopping, until the server has answered (the same
 * moment `decided` turns true, or the fallback after DECIDE_FALLBACK_MS). Then it fades out and Frost greets.
 * The avatar is held still while it shows, so a new player is still in front of Frost when it lifts.
 */
export const LOADING_FADE_MS = 600
export const loading = { on: true, endedAt: 0 }
const loadingFaded = () => !loading.on && Date.now() - loading.endedAt > LOADING_FADE_MS
let isNew = false // this player has not seen the intro
let greeted = false
let introDone = false
let cineDone = false // the level 1 cinematic has played this visit
let greetIn = -1 // seconds until the welcome opens, -1 = not counting
let cineIn = -1
let lastGen = -1
const startedAt = Date.now()

function introSystem(dt: number) {
  if (npc === null) spawnNpc()
  if (loading.on) freeze() // asked every frame: the avatar may not exist on the very first ones

  if (!decided && (tutorial.known || Date.now() - startedAt > DECIDE_FALLBACK_MS)) {
    decided = true
    loading.on = false
    loading.endedAt = Date.now()
    unfreeze()
    isNew = !tutorial.seen || INTRO_EVERY_VISIT
  }

  // the camera handback and clean-up run whatever else happens
  if (handBackAt && Date.now() >= handBackAt) releaseCamera()
  if (removeCamsAt && Date.now() >= removeCamsAt) {
    removeCamsAt = 0
    for (const e of cams) engine.removeEntity(e)
    cams = []
  }

  if (greetCam !== null && (!talk.open || talk.cinematic || talk.coach)) unframeFrost()
  for (let i = removeLater.length - 1; i >= 0; i--) {
    if (Date.now() < removeLater[i].at) continue
    engine.removeEntity(removeLater[i].e)
    removeLater.splice(i, 1)
  }
  coachSystem(dt)
  lobbyArrow()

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

  // the welcome: once per visit, when a new player is near Frost in the lobby
  if (session.inLobby && !greeted && !portalTransition.active && loadingFaded() && npc !== null) {
    const me = Transform.getOrNull(engine.PlayerEntity)
    const near = me !== null && Vector3.distance(me.position, Transform.get(npc).position) < GREET_DIST
    if (near && greetIn < 0) greetIn = 0.25
    if (greetIn >= 0) {
      greetIn -= dt
      if (greetIn < 0) {
        greeted = true
        greet(GREETING, true)
      }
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

/** A new player who has been welcomed gets a big arrow over the LEVELS door until they go through it. */
function lobbyArrow() {
  if (!session.inLobby) {
    if (coachStep === 'off') placeArrow(0, null) // in a level the arrows are the coach's
    return
  }
  const show = decided && isNew && !introDone && (greeted || coachStep !== 'off') && !editor.open && !portalTransition.active
  const door = show ? levelsDoorPosition() : null
  placeArrow(0, door === null ? null : Vector3.create(door.x, door.y + 7, door.z), 1.8)
}

export function setupIntro() {
  engine.addSystem(introSystem, undefined, 'slide-maze-intro')
}
