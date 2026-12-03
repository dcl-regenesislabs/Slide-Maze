// The 3D side of the game (greybox look): spawns a level from data, detects the avatar pushing a block,
// animates the slide, and tells the session when the level is solved. All the rules live in logic.ts.

import { Animator, AssetLoad, AvatarEmoteCommand, ColliderLayer, GltfContainerLoadingState, engine, ParticleSystem, PBParticleSystem_BlendMode, Entity, GltfContainer, InputAction, InputModifier, Material, MeshCollider, MeshRenderer, PointerEventType, inputSystem, Transform, TriggerArea, triggerAreaEventsSystem, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { copyToClipboard, movePlayerTo, stopEmote, triggerSceneEmote } from '~system/RestrictedActions'
import { cameraShake } from './cameraShake'
import { FX_COLORS, clearFx, confetti, dust, holeBurst, plateOn, setupFx, stopBurst, trail, windStreak, iceSpray } from './fx'
import { buildCave, buildLevelLights } from './cave'
import { iceModel, slabEntity, SNOW_MODELS, snowModel, stoneModel } from './tiles'
import { buildCeiling, buildCrystals, buildWallRing, ringAround } from './wallRing'
import { LOBBY_SPAWN } from './lobby'
import { exitGlow, setGlow } from './doorGlow'
import { ARROW_DIR, DIRS, DIR_DELTA, Dir, FAN_DIR, Level, Pt } from './grid'
import { LEVELS, levelCode } from './levels'
import { GameState, blockAt, canReachExit, createState, isPlateCovered, isSolved, playerCanStand, push, reachable } from './logic'
import { Solution, solveFrom, solveSteps } from './solver'
import { levelPar, levelScore } from './score'
import { SFX, playSfx, preloadSfx, startMusic, startWind, stopWind } from './sfx'
import { editor, progress, session } from './session'
import { mobile } from '../hud/platform'
import { editorBoardScale } from '../hud/editorLayout'
import { changedEditorCells } from './editorOps'
import { cancelTestRun, finishTestProof, recordTestPush, resetTestProof } from './testProof'
import { beginPortalTransition, portalTransition } from './portalTransition'
import { t } from '../i18n'

// ---- Tuning (metres, seconds) ----
const TILE = 3 // one grid tile
const ELEV = 12 // the whole level floats this many metres above the ground, so holes and edges are real drops
const FLOOR_THICK = 0.5 // thickness of the ice slab
const FLOOR_TOP = ELEV + FLOOR_THICK // absolute height of the ice surface
const BLOCK_SIZE = 2.7
const WALL_HEIGHT = 3.6 // the exit door annex's side walls
const STEP_HEIGHT = 0.2 // a '#' tile is a ledge this far above the ice: low enough to jump onto easily
const SLIDE_SPEED = 18 // m/s while a block slides
const PUSH_REACH = 0.75 // how far past the block face the avatar may be and still count as touching it
/** Extra reach on top of PUSH_REACH: the level 1 coach (intro.ts) lets a push start from anywhere on its puddle. */
export const pushAssist = { reach: 0 }
const PUSH_WINDUP = 0.35 // seconds from pressing E (against the face) to the block starting to slide, while the push emote plays
const PUSH_COOLDOWN = 0.25 // pause after a slide ends before the next push can start
const FALL_RESET_DELAY = 0.7
const FILL_TIME = 0.45 // seconds for a block to drop into a fillable pit
const PLATE_CLIP = 'PressurePlatePressed' // the plate model's press animation (shape key, 7 frames)
const PLATE_SOLID = true // the avatar collides with the plate model (it is a low step it has to climb); false = walk straight through
const PRESS_SPEED = 40 // the press snaps down (the clip is 0.5 s at speed 1, so this is a few frames)
const RELEASE_SPEED = 0.1 // playback speed when it comes back up (the clip played backward)
const PRESS_TIME = 0.5 / PRESS_SPEED // seconds the press takes
const RELEASE_TIME = 0.5 / RELEASE_SPEED // seconds one full release takes
const BOUNCE_TIME = 0.5 // seconds the landing deformation takes to settle
const BOUNCE_SQUASH = 0.07 // how much a block compresses along its travel direction when it lands (0.07 = 7%)
const WALL_GAP = 14 // metres between the edge of a level and the inner face of the cave walls (the corner modules reach 6 m closer)
const ORIGIN = Vector3.create(64, 0, 64) // world position of the level's centre (scene is 8x8 parcels = 128 m)

// ---- Look ----
const ICE_A = Color4.create(0.72, 0.89, 0.98, 1)
const ICE_B = Color4.create(0.64, 0.82, 0.95, 1) // alternate tiles give a faint checker so tiles stay readable
const STEP = Color4.create(0.3, 0.4, 0.55, 1) // lighter than a full wall so it reads as something you can climb
const STATIC = Color4.create(0.3, 0.36, 0.42, 1)
const MOVABLE = Color4.create(1, 0.55, 0.15, 1) // warm orange vs the cold level, so movable never looks like static
const PIT = Color4.create(0.02, 0.04, 0.08, 1)
const PLATE_OFF = Color4.create(0.95, 0.75, 0.2, 1)
const PLATE_ON = Color4.create(0.3, 1, 0.55, 1)
const PIT_LIP = Color4.create(1, 0.7, 0.2, 1) // amber lip: this hole can be filled (a plain hole has no lip)
const PATCH = Color4.create(0.85, 0.8, 0.62, 1) // the floor that appears once a pit is filled
const SNOW = Color4.create(0.97, 0.99, 1, 1)
const ARROW = Color4.create(0.2, 0.9, 1, 1)
const FAN_BODY = Color4.create(0.2, 0.25, 0.32, 1)
const FAN_BLADE = Color4.create(0.85, 0.95, 1, 1)
const FX_AMBER = FX_COLORS.amber
const DOOR_LEAF = Color4.create(0.28, 0.36, 0.5, 1)
const DOOR_RUNE = Color4.create(0.3, 0.9, 1, 1)
const ISLAND = Color4.create(0.13, 0.17, 0.24, 1) // the rock the floating level hangs on
const ISLAND_LIGHT = Color4.create(0.2, 0.26, 0.35, 1)

interface Slide {
  index: number
  pts: Vector3[] // block centre at the start, then at every tile it passes (the path may turn)
  lens: number[] // length of each leg pts[i] -> pts[i + 1]
  to: Vector3 // the last point
  travelled: number
  total: number
  fell: boolean
  consumed: boolean // the block ends in a fillable pit and is used up
  fallT: number // seconds into the fall / sink (only once the slide has reached the hole or pit)
  burst: boolean // the hole effect has been played
  trailT: number
  snow: boolean // the slide ends on a snow patch
  arrowAt: number[] // distance along the slide at which each arrow tile is reached
  nextArrow: number
  over: Set<number> // plates (by index) the block is over right now, so a pop plays once per plate
  after: GameState // state once the slide ends
}

/** vis: the plate is shown pressed; pressT: seconds since it started pressing; pending: release as soon as the press has finished; relT: seconds since it started releasing (-1 = not releasing) */
interface Plate {
  entity: Entity
  pt: Pt
  on: boolean
  vis: boolean
  pressT: number
  pending: boolean
  relT: number
}

interface Runtime {
  level: Level
  state: GameState
  entities: Entity[]
  ceiling: Entity[]
  editorCanvas?: { rows:string[]; cells:Entity[][][] }
  blocks: Entity[]
  plates: Plate[]
  fans: { x: number; z: number; fx: number; fz: number; len: number }[] // wind lanes, for the wind streaks
  spawn: Vector3 | null // where the player arrives (the entrance annex), or null = the start tile
  door: DoorState | null // the exit door
  entrance: { entity: Entity; y: number; t: number } | null // the entrance model, sunk away once the exit opens (t: seconds sinking)
  openings: { side: Dir; at: number }[] // gaps left in the perimeter walls for the annexes (x or z of the gap's centre)
  fills: { entity: Entity; t: number; toY: number }[] // floor tiles rising into filled pits
  slide: Slide | null
  bounce: { index: number; t: number; dx: number; dz: number; bx: number; bz: number } | null // dx, dz: the way the block was travelling; bx, bz: where it rests
  cooldown: number
  resetIn: number // >0 = counting down to a reset (the player fell)
}

let rt: Runtime | null = null
/** Bumped every time a level is built (also on restart), so other modules can tell a fresh level from the one they knew. */
export let levelGen = 0
let active: { level: Level; index: number; communityId: string | null } = { level: LEVELS[0], index: 0, communityId: null } // index -1 = a custom (editor) level

/**
 * The effort of a push in progress, for the push animation / sound / dust: `active` is true from the moment the avatar
 * starts leaning on a block until it either slides (the wind-up completed) or the avatar lets go (cancelled).
 * `progress` runs 0 -> 1 over PUSH_WINDUP. `lastEvent` changes to 'slide' or 'cancel' for one frame when it ends.
 */
export const pushEffort: { active: boolean; progress: number; dir: Dir; blockIndex: number; lastEvent: '' | 'slide' | 'cancel' } = {
  active: false,
  progress: 0,
  dir: 'N',
  blockIndex: -1,
  lastEvent: ''
}
let dustT = 0
let charge: { index: number; dir: Dir; t: number } | null = null

/**
 * The block the avatar is standing against and could push right now with E (block -1 = none), for the HUD prompt and the
 * phone's action button. Never set in the top-down view, which has its own controls.
 */
/**
 * The block the avatar can push with E (-1 = none) and which way. Latched through a push (windup, slide, cooldown) with
 * `busy` set, so the phone's push button stays put instead of blinking off and on with every push.
 */
export const pushPrompt: { block: number; dir: Dir; busy: boolean } = { block: -1, dir: 'N', busy: false }

// ---- Shoulder-push emote ----
const PUSH_EMOTE = 'assets/Animations/ShoulderPushFast_emote.glb' // original retimed 1.6x; exact on-disk path, case included
const PUSH_EMOTE_LEN = 1.06 // clip length in seconds: 0.76 push + 0.3 eased blend into the rig's idle (Starting_Pose)
const PUSH_UNLOCK_EARLY = 0 // give control back this long before the clip ends, so locomotion takes over while the emote is still finishing
const PUSH_EMOTE_WAIT_MAX = 0.6 // longest wait for the explorer to report the clip started before the block slides anyway
let pushEmoteFrozen = false // the InputModifier is on: walking into the block would otherwise cancel the emote
let pushEmoteLeft = 0 // seconds until the clip is over and control is given back (counts once the clip is playing)
// The block's wind-up only runs once the clip is actually playing. Bevy can take a while to load and start a scene emote
// (more so the first time), and the block used to slide before the shoulder push showed, leaving the emote in the air.
let pushEmotePlaying = false
let pushEmoteWaited = 0
let emoteStampSeen = -1 // newest AvatarEmoteCommand timestamp already accounted for

const ES_STARTED = 0 // EmoteState.ES_STARTED (a const enum the SDK does not export); absent on older explorers

/** Newest emote-started report for the local player, or -1. */
function latestEmoteStart(): number {
  if (!AvatarEmoteCommand.has(engine.PlayerEntity)) return -1
  let newest = -1
  for (const c of AvatarEmoteCommand.get(engine.PlayerEntity)) {
    if ((c.state ?? ES_STARTED) === ES_STARTED && c.timestamp > newest) newest = c.timestamp
  }
  return newest
}

// The shoulder push leans the head forward. Bevy lets the avatar get closer to the block than mobile does, so the head
// went into the cube; when it is nearer than this (metres from the face to the avatar's centre) it is eased back first.
const PUSH_STANDOFF = 0.55

/** Steps the avatar back to PUSH_STANDOFF from block `i`'s face if it is closer, facing the block. */
function backOffFromBlock(i: number, dir: Dir) {
  if (!rt) return
  const p = Transform.get(engine.PlayerEntity).position
  const c = Transform.get(rt.blocks[i]).position
  const d = DIR_DELTA[dir]
  const wx = d.x // grid y grows southward, world z grows northward
  const wz = -d.y
  const gap = (c.x - p.x) * wx + (c.z - p.z) * wz - BLOCK_SIZE / 2
  if (gap >= PUSH_STANDOFF) return
  const back = PUSH_STANDOFF - gap
  const to = Vector3.create(p.x - wx * back, p.y, p.z - wz * back)
  void movePlayerTo({ newRelativePosition: to, avatarTarget: Vector3.create(c.x, p.y, c.z), duration: 0.12 })
}

function startPushEmote(i: number, dir: Dir) {
  if (pushEmoteFrozen) return
  backOffFromBlock(i, dir)
  pushEmoteFrozen = true
  pushEmotePlaying = false
  pushEmoteWaited = 0
  emoteStampSeen = latestEmoteStart()
  pushEmoteLeft = PUSH_EMOTE_LEN - PUSH_UNLOCK_EARLY
  InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
  void triggerSceneEmote({ src: PUSH_EMOTE, loop: false })
}

/** Marks the clip as playing once the explorer reports it (or the wait runs out). */
function trackPushEmote(dt: number) {
  if (!pushEmoteFrozen) return
  if (!pushEmotePlaying) {
    pushEmoteWaited += dt
    if (latestEmoteStart() > emoteStampSeen || pushEmoteWaited >= PUSH_EMOTE_WAIT_MAX) pushEmotePlaying = true
    return
  }
  pushEmoteLeft -= dt
  if (pushEmoteLeft <= 0) endPushEmote(false)
}

/** True while a push emote holds the avatar frozen (its InputModifier is lifted when the clip ends). */
export const pushEmoteActive = () => pushEmoteFrozen

/** Give control back; with `cut` the clip is stopped too (level change), otherwise it has finished by itself. */
function endPushEmote(cut: boolean) {
  if (!pushEmoteFrozen) return
  pushEmoteFrozen = false
  pushEmotePlaying = false
  pushEmoteLeft = 0
  InputModifier.deleteFrom(engine.PlayerEntity)
  if (cut) void stopEmote({})
}

function endCharge(event: 'slide' | 'cancel') {
  charge = null
  pushEffort.active = false
  pushEffort.progress = 0
  pushEffort.blockIndex = -1
  pushEffort.lastEvent = event
}

// ---- Coordinates ----
const tileX = (x: number, level: Level) => ORIGIN.x + (x - (level.width - 1) / 2) * TILE
const tileZ = (y: number, level: Level) => ORIGIN.z + ((level.height - 1) / 2 - y) * TILE // row 0 = north = +z
const tileCentre = (p: Pt, level: Level, y: number) => Vector3.create(tileX(p.x, level), y, tileZ(p.y, level))

// ---- Wind: dust puffs and streaks ----
let streakT = 0
const STREAK_EVERY = 0.3 // seconds between wind streaks, per wind statue
const MOUTH_FORWARD = 1.3 // metres in front of the statue's centre where the wind leaves its mouth
const MOUTH_HEIGHT = 0.9 // and how high above the floor

function fanSystem(dt: number) {
  streakT += dt
  if (!rt || editor.open || streakT <= STREAK_EVERY) return
  streakT = 0
  for (const f of rt.fans) {
    if (f.len < 1) continue
    const start = Math.floor(Math.random() * f.len) // a random tile along the lane
    const dist = Math.min(f.len - start, 3) * TILE
    const off = (TILE * 0.5) + start * TILE
    windStreak(f.x + f.fx * off + (Math.random() - 0.5) * 1.2 * Math.abs(f.fz), FLOOR_TOP + 0.4 + Math.random() * 1.6, f.z + f.fz * off + (Math.random() - 0.5) * 1.2 * Math.abs(f.fx), f.fx, f.fz, dist)
  }
}

/**
 * An arrow tile ('^ > v <'): the ArrowPlate model, which shares the ice tile's origin, so it goes where the ice tile is. Its
 * looping idle animation plays all the time, and its "_collider" child is the only part that collides. The world direction
 * (fx, fz) is the way a block gets turned.
 */
const ARROW_MODEL_YAW = 180 // the model's arrow points along -Z at rotation 0; if the arrows all point the wrong way in game, change this
function arrowPlate(r: Runtime, pos: Vector3, fx: number, fz: number): Entity {
  const yaw = (Math.atan2(fx, fz) * 180) / Math.PI + ARROW_MODEL_YAW
  const e = engine.addEntity()
  Transform.create(e, { position: pos, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  GltfContainer.create(e, {
    src: 'assets/models/arrowPlate01.glb',
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS
  })
  Animator.create(e, { states: [{ clip: 'ArrowPlateIdle', playing: true, loop: true, speed: 1 }] })
  r.entities.push(e)
  return e
}

const WIND_IDLE_SPEED = 1.25 // playback speed of the wind statue's idle animation

/**
 * The wind dust: a soft cloud of cyan-white particles blowing out of the statue's mouth along its lane. A particle lives exactly
 * long enough to reach the end of the lane (`len` tiles, from the mouth), starts small, and shrinks away towards the end. One
 * emitter per statue (mobile allows about 8 emitters in a scene).
 */
function windGust(r: Runtime, c: Vector3, fx: number, fz: number, len: number) {
  const speed = 4.5
  const reach = len * TILE + (TILE / 2 - MOUTH_FORWARD) // from the mouth to the far end of the lane
  const e = engine.addEntity()
  Transform.create(e, {
    position: Vector3.create(c.x + fx * MOUTH_FORWARD, FLOOR_TOP + MOUTH_HEIGHT, c.z + fz * MOUTH_FORWARD),
    rotation: Quaternion.fromEulerDegrees(0, (Math.atan2(fx, fz) * 180) / Math.PI, 0)
  })
  ParticleSystem.create(e, {
    rate: 18,
    maxParticles: 70,
    lifetime: reach / speed,
    initialVelocitySpeed: { start: speed, end: speed },
    initialSize: { start: 0.25, end: 0.45 },
    sizeOverTime: { start: 1.2, end: 0.1 },
    colorOverTime: { start: Color4.create(0.75, 0.97, 1, 0.5), end: Color4.create(0.45, 0.9, 1, 0) },
    texture: { src: 'assets/images/windPuff.png' },
    blendMode: PBParticleSystem_BlendMode.PSB_ADD,
    billboard: true,
    shape: ParticleSystem.Shape.Cone({ angle: 7, radius: 0.25 })
  })
  r.entities.push(e)
}

/** A wind statue: the WindCube model, turned so its mouth faces the way it blows (world direction fx, fz). */
function windCube(r: Runtime, pos: Vector3, fx: number, fz: number): Entity {
  const yaw = (Math.atan2(fx, fz) * 180) / Math.PI
  const e = engine.addEntity()
  Transform.create(e, { position: pos, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  GltfContainer.create(e, {
    src: 'assets/models/WindCube01.glb',
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS
  })
  Animator.create(e, { states: [{ clip: 'WindCubeIdle', playing: true, loop: true, speed: WIND_IDLE_SPEED }] })
  r.entities.push(e)
  return e
}

// ---- Building ----
function pbr(entity: Entity, color: Color4, opts: { metallic?: number; roughness?: number; glow?: number } = {}) {
  Material.setPbrMaterial(entity, {
    albedoColor: color,
    metallic: opts.metallic ?? 0,
    roughness: opts.roughness ?? 0.8,
    emissiveColor: opts.glow ? Color3.create(color.r, color.g, color.b) : undefined,
    emissiveIntensity: opts.glow
  })
}

function box(r: Runtime, pos: Vector3, size: Vector3, color: Color4, collider: boolean, opts = {}): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: pos, scale: size })
  MeshRenderer.setBox(e)
  if (collider) MeshCollider.setBox(e, ColliderLayer.CL_PHYSICS)
  pbr(e, color, opts)
  r.entities.push(e)
  return e
}

const FILL_GAP_MODEL = 'assets/models/FillGapTile01.glb'

// A floor slab (ice, or the stone ledge): see tiles.ts.
function slab(r: Runtime, pos: Vector3, x: number, y: number, model: (n: number) => string): Entity {
  const e = slabEntity(pos, x, y, active.index, model)
  r.entities.push(e)
  return e
}
const iceTile = (r: Runtime, pos: Vector3, x: number, y: number) =>
  slab(r, pos, x, y, iceModel)
const stoneTile = (r: Runtime, pos: Vector3, x: number, y: number) =>
  slab(r, pos, x, y, stoneModel)

// A movable block: the SlideCube model, which is already BLOCK_SIZE metres wide, so its scale is 1 (the squash-and-stretch
// and sink animations scale it relative to that).
function slideCube(r: Runtime, pos: Vector3): Entity {
  const e = engine.addEntity()
  Transform.create(e, { position: pos })
  GltfContainer.create(e, { src: 'assets/models/SlideCube01.glb', visibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS })
  setGlow(e, CUBE_BASE, CUBE_EMISSIVE, 0) // dark until it sits on a plate
  blockGlow.set(e, { level: 0, pop: 0, shown: 0, loaded: false })
  r.entities.push(e)
  return e
}

// ---- Block glow: lit while it rests on a plate, a bright pop when it slides over one ----
const CUBE_BASE = 'assets/images/SlideCube_base.png'
const CUBE_EMISSIVE = 'assets/images/SlideCube_emissive.png'
const CUBE_GLOW_ON = 1.6 // emissive intensity while resting on a plate
const CUBE_POP_PEAK = 3 // extra intensity at the top of a pop
const CUBE_POP_TIME = 0.5 // seconds for a pop to fade
const CUBE_GLOW_RATE = 10 // how fast the steady glow follows its target (per second)
interface BlockGlow {
  level: number // 0..1 steady glow
  pop: number // 1 at the start of a pop, fades to 0
  shown: number // the intensity last sent to the model
  loaded: boolean // the model has finished loading and its glow was sent again after that
}
const GLTF_FINISHED = 4 // LoadingState.FINISHED
const blockGlow = new Map<Entity, BlockGlow>()

function popBlock(e: Entity) {
  const g = blockGlow.get(e)
  if (g) g.pop = 1
}

function glowTick(dt: number) {
  if (!rt) return
  rt.blocks.forEach((e, i) => {
    const g = blockGlow.get(e)
    if (!g) return
    // The glow override sent when the cube was created can land before the model has loaded and be lost, leaving the
    // model's own material (which glows) on screen; send it once more as soon as the model is in.
    if (!g.loaded && GltfContainerLoadingState.getOrNull(e)?.currentState === GLTF_FINISHED) {
      g.loaded = true
      g.shown = -1
    }
    const resting = !(rt!.slide && rt!.slide.index === i)
    const target = resting && rt!.plates.some((p) => blockAt(rt!.state, p.pt) === i) ? 1 : 0
    g.level += (target - g.level) * Math.min(1, dt * CUBE_GLOW_RATE)
    if (Math.abs(target - g.level) < 0.01) g.level = target // land exactly on 0 / 1: the fade never gets there on its own
    g.pop = Math.max(0, g.pop - dt / CUBE_POP_TIME)
    const intensity = CUBE_GLOW_ON * g.level + CUBE_POP_PEAK * g.pop * g.pop
    if (Math.abs(intensity - g.shown) > 0.02 || (intensity === 0 && g.shown !== 0)) {
      g.shown = intensity
      setGlow(e, CUBE_BASE, CUBE_EMISSIVE, intensity)
    }
  })
}

// A static cube ('S'): the WallCube model. Its origin is on the floor (the ice surface), and its "_collider" child is the
// invisible collision mesh, so only that child collides. It is turned in 90 degree steps from a hash of its tile.
function wallCube(r: Runtime, pos: Vector3, x: number, y: number): Entity {
  let h = Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(active.index + 1, 83492791)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  const e = engine.addEntity()
  Transform.create(e, { position: pos, rotation: Quaternion.fromEulerDegrees(0, 90 * ((h >>> 8) & 3), 0) })
  GltfContainer.create(e, {
    src: 'assets/models/Wallcube01.glb',
    visibleMeshesCollisionMask: 0,
    invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS
  })
  r.entities.push(e)
  return e
}

function clearLevel() {
  clearHint()
  endPushEmote(true)
  if (!rt) return
  exitReachCache=null
  blockGlow.clear()
  if (rt.door?.zone) triggerAreaEventsSystem.removeOnTriggerEnter(rt.door.zone)
  if(rt.editorCanvas)for(const row of rt.editorCanvas.cells)for(const cell of row)for(const entity of cell)engine.removeEntity(entity)
  for (const e of rt.entities) engine.removeEntity(e)
  stopWind()
  rt = null
}

function makeRuntime(level:Level):Runtime {
  return {
    level,
    state: createState(level),
    entities: [],
    ceiling: [],
    blocks: [],
    plates: [],
    fans: [],
    spawn: null,
    door: null,
    entrance: null,
    openings: [],
    fills: [],
    slide: null,
    bounce: null,
    cooldown: 0,
    resetIn: 0
  }
}

/** Paint-mode visuals deliberately have no gameplay colliders, particles,
 * underground island, or cave roof. Reuse a tile until its ASCII cell changes. */
function buildEditorBoard(level:Level,index:number) {
  const old=rt?.editorCanvas
  if(!rt||!old||rt.level.width!==level.width||rt.level.height!==level.height){
    clearLevel();clearFx()
    rt=makeRuntime(level)
    rt.editorCanvas={rows:[],cells:Array.from({length:level.height},()=>Array.from({length:level.width},()=>[] as Entity[]))}
    buildEditorFrame(rt)
  }
  const r=rt,canvas=r.editorCanvas!
  active={level,index,communityId:null}
  r.level=level;r.state=createState(level)
  for(const {x,y} of changedEditorCells(canvas.rows,level.rows)){
    for(const entity of canvas.cells[y][x])engine.removeEntity(entity)
    canvas.cells[y][x]=editorCell(level,x,y)
  }
  canvas.rows=level.rows.slice()
  levelGen++
  resetLevelSession(level,index)
}

function editorCell(level:Level,x:number,y:number):Entity[]{
  const out:Entity[]=[],p={x,y},ch=level.rows[y][x],t=level.tiles[y][x]
  const scale=editorBoardScale(level.width,level.height)
  const scaledPos=(p:Vector3)=>Vector3.create(ORIGIN.x+(p.x-ORIGIN.x)*scale,FLOOR_TOP+(p.y-FLOOR_TOP)*scale,ORIGIN.z+(p.z-ORIGIN.z)*scale)
  const scaledSize=Vector3.create(scale,scale,scale)
  const model=(src:string,pos:Vector3,yaw=0,clip?:string)=>{
    const e=engine.addEntity()
    Transform.create(e,{position:scaledPos(pos),scale:scaledSize,rotation:Quaternion.fromEulerDegrees(0,yaw,0)})
    GltfContainer.create(e,{src,visibleMeshesCollisionMask:0,invisibleMeshesCollisionMask:0})
    if(clip)Animator.create(e,{states:[{clip,playing:true,speed:0,loop:false,shouldReset:true}]})
    out.push(e)
  }
  const slab=(pos:Vector3,choose:(n:number)=>string,count=9)=>{
    const e=slabEntity(scaledPos(pos),x,y,-1,choose,count,false)
    Transform.getMutable(e).scale=scaledSize
    GltfContainer.getMutable(e).invisibleMeshesCollisionMask=0
    out.push(e)
  }
  const icePos=tileCentre(p,level,FLOOR_TOP-FLOOR_THICK/2)
  if(t==='O')return out
  if(t==='#'||t==='E'){
    slab(tileCentre(p,level,ELEV+(FLOOR_THICK+STEP_HEIGHT)/2),stoneModel)
    return out
  }
  if(t==='F'){slab(icePos,()=>FILL_GAP_MODEL);return out}
  slab(icePos,iceModel)
  if(ch==='B')model('assets/models/SlideCube01.glb',tileCentre(p,level,FLOOR_TOP+BLOCK_SIZE/2))
  else if(t==='S')model('assets/models/Wallcube01.glb',tileCentre(p,level,FLOOR_TOP),(x+y)%4*90)
  else if(t==='P')model('assets/models/pressurePlate01.glb',icePos,0,PLATE_CLIP)
  else if(t==='N')slab(icePos,snowModel,SNOW_MODELS)
  else if(ARROW_DIR[t]){
    const d=DIR_DELTA[ARROW_DIR[t]]
    model('assets/models/arrowPlate01.glb',icePos,Math.atan2(d.x,-d.y)*180/Math.PI+ARROW_MODEL_YAW,'ArrowPlateIdle')
  }else if(FAN_DIR[t]){
    const d=DIR_DELTA[FAN_DIR[t]]
    model('assets/models/WindCube01.glb',tileCentre(p,level,FLOOR_TOP),Math.atan2(d.x,-d.y)*180/Math.PI,'WindCubeIdle')
  }
  return out
}

function buildLevel(level: Level, index: number, communityId: string | null = null) {
  if(editor.open){buildEditorBoard(level,index);return}
  clearLevel()
  clearFx()
  active = { level, index, communityId }
  const r=makeRuntime(level)
  rt = r
  levelGen++

  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const t = level.tiles[y][x]
      const p = { x, y }
      if (t === '#' || t === 'E') {
        const h = FLOOR_THICK + STEP_HEIGHT
        stoneTile(r, tileCentre(p, level, ELEV + h / 2), x, y)
        if (t === 'E' && level.exitSide) {
          // the exit step is a plain stone ledge; the door stands in the gateway outside the square
          r.door = buildAnnex(r, p, level.exitSide, true)
        }
      } else if (FAN_DIR[t]) {
        // a wind statue (WindCube01) stands on the ice and blows out of its mouth. Its origin is on the floor, its face looks along +Z
        // at rotation 0, its looping idle animation plays all the time, and its "_collider" child is the only part that collides
        const d = DIR_DELTA[FAN_DIR[t]]
        const fx = d.x
        const fz = -d.y
        const c = tileCentre(p, level, 0)
        iceTile(r, tileCentre(p, level, FLOOR_TOP - FLOOR_THICK / 2), x, y)
        windCube(r, tileCentre(p, level, FLOOR_TOP), fx, fz)
        // wind lane length for the streaks: the tiles the rules treat as windy (so they always agree)
        let len = 0
        for (let q = { x: x + d.x, y: y + d.y }; q.x >= 0 && q.y >= 0 && q.x < level.width && q.y < level.height && level.wind[q.y][q.x] === FAN_DIR[t]; q = { x: q.x + d.x, y: q.y + d.y }) len++
        r.fans.push({ x: c.x, z: c.z, fx, fz, len })
        if (len >= 1) windGust(r, c, fx, fz, len)
      } else if (t === 'O') {
        // no floor at all: the level floats, so a block or the avatar that goes in really drops to the ground below
      } else if (t === 'F') {
        // fillable pit: an ice tile with a square shaft cut through it (FillGapTile01). The shaft is as deep as a block is tall, so the
        // block that slides in sinks until its top is flush with the ice and stays there as the floor. Same origin as an ice tile.
        slab(r, tileCentre(p, level, FLOOR_TOP - FLOOR_THICK / 2), x, y, () => FILL_GAP_MODEL)
      } else {
        iceTile(r, tileCentre(p, level, FLOOR_TOP - FLOOR_THICK / 2), x, y)
        if (t === 'N') {
          // snow mound (Snow01-03): sits on the ice tile with the same centre, one of three picked and turned from the tile's hash
          const snow = slabEntity(tileCentre(p, level, FLOOR_TOP - FLOOR_THICK / 2), x, y, active.index + 101, snowModel, SNOW_MODELS, false)
          r.entities.push(snow)
        } else if (ARROW_DIR[t]) {
          const d = DIR_DELTA[ARROW_DIR[t]]
          arrowPlate(r, tileCentre(p, level, FLOOR_TOP - FLOOR_THICK / 2), d.x, -d.y)
        } else if (t === 'P') {
          // the plate model shares the ice tile's origin, so it goes exactly where the ice tile is; its animation presses it
          const plate = engine.addEntity()
          Transform.create(plate, { position: tileCentre(p, level, FLOOR_TOP - FLOOR_THICK / 2) })
          GltfContainer.create(plate, {
            src: 'assets/models/pressurePlate01.glb',
            visibleMeshesCollisionMask: PLATE_SOLID ? ColliderLayer.CL_PHYSICS : 0
          })
          // held on frame 0 (playing, speed 0): a clip that is merely not playing can show its last pose, i.e. pressed
          Animator.create(plate, { states: [{ clip: PLATE_CLIP, playing: true, loop: false, speed: 0, shouldReset: true }] })
          r.entities.push(plate)
          r.plates.push({ entity: plate, pt: p, on: false, vis: false, pressT: 0, pending: false, relT: -1 })
        } else if (t === 'S') {
          wallCube(r, tileCentre(p, level, FLOOR_TOP), x, y)
        }
      }
    }
  }

  for (const b of level.blocks) {
    r.blocks.push(slideCube(r, tileCentre(b, level, FLOOR_TOP + BLOCK_SIZE / 2)))
  }

  buildUnderside(r)
  buildEntrance(r)
  buildPerimeter(r)
  const ring = ringAround({ x: ORIGIN.x, z: ORIGIN.z }, (level.width * TILE) / 2, (level.height * TILE) / 2, WALL_GAP)
  r.ceiling=buildCeiling(ring)
  r.entities.push(...buildWallRing(ring, index + 7),...r.ceiling,...buildCrystals(ring, index + 7))
  setLevelCeilingVisible(!topDownView.on)
  resetLevelSession(level,index,communityId)
  refreshPlates(false)
  startWind(rt.fans.filter((f) => f.len >= 1), FLOOR_TOP + 1)
}

function resetLevelSession(level:Level,index:number,communityId:string|null=null){
  session.inLobby = false
  session.communityLevelId = communityId
  session.unlocked = false
  session.stuck = false
  session.advancing = false
  advanceIn = 0
  session.hasDoor = level.exit !== null
  session.levelIndex = index
  session.name = level.name
  session.code = levelCode(level)
  if (!editor.open && index < 0 && communityId===null) resetTestProof(session.code)
  else if (!editor.open) cancelTestRun()
  session.moves = 0
  session.startedAt = 0
  session.finishedAt = 0
  session.completedAt = 0
  session.solved = false
  session.runScore = 0
  session.runNewBest = false
  session.codeOpen = false
  session.menuOpen = false
  charge = null
  pushEffort.active = false
  pushEffort.progress = 0
  pushEffort.blockIndex = -1
}

/** Hide only the roof, never the puzzle, while a virtual camera looks down. */
export function setLevelCeilingVisible(visible:boolean) {
  for(const e of rt?.ceiling??[]) VisibilityComponent.createOrReplace(e,{visible})
}

/** The visual board frame is below the actual tile surfaces and has no collisions. */
function buildEditorFrame(r:Runtime) {
  const s=editorBoardScale(r.level.width,r.level.height),w=r.level.width*TILE*s,d=r.level.height*TILE*s
  // A local unlit stage hides the lit cave floor and any scenery underneath
  // the mobile editor. Keep it inside the scene; the full-screen UI matte
  // covers the remaining camera view beyond the parcel boundaries.
  if(mobile()){
    const stage=engine.addEntity()
    Transform.create(stage,{position:Vector3.create(ORIGIN.x,FLOOR_TOP-3,ORIGIN.z),scale:Vector3.create(128,.1,128)})
    MeshRenderer.setBox(stage)
    Material.setBasicMaterial(stage,{diffuseColor:Color4.Black(),castShadows:false})
    r.entities.push(stage)
  }
  const navy=Color4.create(.055,.095,.15,1), rim=Color4.create(.20,.34,.48,1)
  box(r,Vector3.create(ORIGIN.x,FLOOR_TOP-1.85*s,ORIGIN.z),Vector3.create(w+1.1*s,1.5*s,d+1.1*s),navy,false)
  for(const side of [-1,1]){
    box(r,Vector3.create(ORIGIN.x+side*(w/2+.28*s),FLOOR_TOP-.83*s,ORIGIN.z),Vector3.create(.46*s,.3*s,d+1.02*s),rim,false)
    box(r,Vector3.create(ORIGIN.x,FLOOR_TOP-.83*s,ORIGIN.z+side*(d/2+.28*s)),Vector3.create(w,.3*s,.46*s),rim,false)
  }
}

/** The level floats, so hang a tapering mass of rock under it (a stepped inverted pyramid with a few spikes). */
function buildUnderside(r: Runtime) {
  const level = r.level
  const w = level.width * TILE
  const d = level.height * TILE
  const layers: [number, number, number, number][] = [
    // [size factor, height, yaw, centre depth below the slab]
    [0.96, 2.8, 4, 1.4], // reaches down past the floor of a fillable pit (2.7 m under the ice top), which is cut out of it
    [0.74, 2.6, -7, 4.1],
    [0.5, 2.6, 9, 6.7],
    [0.3, 2.2, -5, 9.0]
  ]
  // the top layer sits just under the ice, so it is built from runs of cells with the fillable pits left out: their shafts stay open
  const [, topH, , topDepth] = layers[0]
  for (let y = 0; y < level.height; y++) {
    let x = 0
    while (x < level.width) {
      if (level.tiles[y][x] === 'F') {
        x++
        continue
      }
      let x2 = x
      while (x2 < level.width && level.tiles[y][x2] !== 'F') x2++
      box(r, Vector3.create((tileX(x, level) + tileX(x2 - 1, level)) / 2, ELEV - topDepth, tileZ(y, level)), Vector3.create((x2 - x) * TILE, topH, TILE), ISLAND, false, { roughness: 0.95 })
      x = x2
    }
  }
  layers.slice(1).forEach(([k, h, yaw, depth], i0) => {
    const i = i0 + 1
    box(r, Vector3.create(ORIGIN.x, ELEV - depth, ORIGIN.z), Vector3.create(w * k, h, d * k), i % 2 === 0 ? ISLAND : ISLAND_LIGHT, false, { roughness: 0.95 })
    Transform.getMutable(r.entities[r.entities.length - 1]).rotation = Quaternion.fromEulerDegrees(0, yaw, 0)
  })
  // spikes hanging off the edge, in a fixed pattern so a level always looks the same
  const spikes = Math.min(14, 6 + Math.floor(level.width / 2))
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2
    const rx = (w / 2) * 0.82 * (0.7 + 0.3 * Math.abs(Math.sin(i * 2.3)))
    const rz = (d / 2) * 0.82 * (0.7 + 0.3 * Math.abs(Math.cos(i * 1.7)))
    const len = 2.5 + 3 * Math.abs(Math.sin(i * 3.1))
    box(r, Vector3.create(ORIGIN.x + Math.cos(a) * rx, ELEV - 1.5 - len / 2, ORIGIN.z + Math.sin(a) * rz), Vector3.create(1, len, 1), ISLAND_LIGHT, false, { roughness: 0.9 })
  }
}

export const activeLevel = () => active.level

export function teleportToStart() {
  if (!rt) return
  const l = rt.level
  const pos = rt.spawn ?? tileCentre(l.start, l, FLOOR_TOP + 0.1)
  return movePlayerTo({
    newRelativePosition: pos,
    cameraTarget: Vector3.create(ORIGIN.x, FLOOR_TOP + 1, ORIGIN.z)
  })
}

/** Press the plate: the clip plays forward so fast that it snaps to the pressed pose. */
function pressPlate(p: Plate, sound = true) {
  if (sound) playSfx(SFX.plate)
  const st = Animator.getMutable(p.entity).states[0]
  st.playing = true
  st.loop = false
  st.speed = PRESS_SPEED
  st.shouldReset = true
  p.vis = true
  p.pending = false
  p.relT = -1
  p.pressT = 0
}

/** Release the plate (play the clip backward) once the press has had time to finish, so a quick pass still shows a full dip. */
function releasePlate(p: Plate) {
  if (!p.vis) return
  if (p.pressT < PRESS_TIME) {
    p.pending = true
    return
  }
  playSfx(SFX.plate, 0.6)
  const st = Animator.getMutable(p.entity).states[0]
  st.playing = true
  st.loop = false
  st.speed = -RELEASE_SPEED
  st.shouldReset = false
  p.vis = false
  p.pending = false
  p.relT = 0
}

/** Per-frame plate timers: finish a delayed release, and park a released plate back on frame 0. */
function plateTick(dt: number) {
  if (!rt) return
  for (const p of rt.plates) {
    if (p.vis) {
      p.pressT += dt
      if (p.pending && p.pressT >= PRESS_TIME) releasePlate(p)
    } else if (p.relT >= 0) {
      p.relT += dt
      if (p.relT >= RELEASE_TIME + 0.1) {
        const st = Animator.getMutable(p.entity).states[0]
        st.playing = true
        st.speed = 0
        st.shouldReset = true
        p.relT = -1
      }
    }
  }
}

/** While a block slides: a plate presses as the block enters its tile and releases as it leaves, so a block that only passes over plays both. */
function updatePlatesUnder(pos: Vector3, blockIndex: number) {
  if (!rt) return
  rt.plates.forEach((p, k) => {
    const c = tileCentre(p.pt, rt!.level, 0)
    const inside = Math.abs(pos.x - c.x) < TILE / 2 && Math.abs(pos.z - c.z) < TILE / 2
    const over = rt!.slide?.over
    if (over) {
      if (inside && !over.has(k)) {
        over.add(k)
        popBlock(rt!.blocks[blockIndex])
      } else if (!inside) over.delete(k)
    }
    const other = blockAt(rt!.state, p.pt) // a block resting here keeps it pressed (the sliding one is still in the state at its start)
    const held = other !== -1 && other !== blockIndex
    if (inside || held) {
      if (!p.vis) pressPlate(p)
      else p.pending = false
    } else releasePlate(p)
  })
}

/** Sync the plates with the rules: `fx` plays the burst for plates that just became covered. */
function refreshPlates(fx: boolean) {
  if (!rt) return
  for (const p of rt.plates) {
    const on = isPlateCovered(rt.state, p.pt)
    if (on && !p.vis) pressPlate(p, fx)
    else if (on) p.pending = false
    else releasePlate(p)
    if (fx && on && !p.on) {
      const c = Transform.get(p.entity).position
      plateOn(c.x, FLOOR_TOP, c.z)
    }
    p.on = on
  }
}

// ---- Gateways ----
// the annex floor is a stone tile, the same thickness (and so height) as the '#' ledge it joins
const ANNEX_THICK = FLOOR_THICK + STEP_HEIGHT
const ANNEX_TOP = ELEV + ANNEX_THICK

const SIDE_VEC: Record<Dir, { x: number; z: number }> = { N: { x: 0, z: 1 }, S: { x: 0, z: -1 }, E: { x: 1, z: 0 }, W: { x: -1, z: 0 } }

const ENTRANCE_MODEL = 'assets/models/EntranceDoor.glb'
const EXIT_MODEL = 'assets/models/ExitDoor.glb'
const ENTRANCE_STEP = 0.27 // height of the step across the entrance model's opening (from its geometry)
const DOOR_FACE_YAW = 0 // extra turn of both door models (degrees); set 180 if the carved face looks out of the level instead of into it
const DOOR_GLOW_ON = 1.6 // emissive intensity of the exit door's runes once it is unlocked
const DOOR_GLOW_TIME = 0.8 // seconds for the runes to light up
const DOOR_WAIT = 1 // pause between the runes lighting and the doors opening
const DOOR_OPEN_TIME = 1 // length of the DoorOpen clip in ExitDoor.glb

/** The exit door: dark runes and shut until the level is solved, then runes up, a pause, then the DoorOpen clip. */
type DoorState = { entity: Entity; gate: Entity; zone: Entity | null; target: boolean; t: number; started: boolean; open: number; cx: number; cz: number }

/**
 * An invisible box collider, for what the door models do not cover: the shut doors, the open edges of the gateway. `lat` runs
 * across the opening and `along` away from the level; `up` is the height above the annex floor.
 */
function blocker(r: Runtime, c: Vector3, o: { x: number; z: number }, lat: number, along: number, up: number, width: number, height: number, thick: number): Entity {
  const spansX = o.z !== 0
  const e = engine.addEntity()
  Transform.create(e, {
    position: Vector3.create(c.x + (spansX ? lat : 0) + o.x * along, ANNEX_TOP + up, c.z + (spansX ? 0 : lat) + o.z * along),
    scale: spansX ? Vector3.create(width, height, thick) : Vector3.create(thick, height, width)
  })
  MeshCollider.setBox(e, ColliderLayer.CL_PHYSICS)
  r.entities.push(e)
  return e
}

/**
 * A gateway attached to the OUTSIDE of the level's border at `borderPt`, facing `side`: three stone tiles wide (the door models
 * are about 2.3 tiles across), the middle one lined up with the border step, with a door model at the far end. With `withDoor`
 * it is the exit (ExitDoor.glb, shut until the level is solved); without, the broken entrance (EntranceDoor.glb). Being outside
 * the square, it is not part of the puzzle grid.
 */
function buildAnnex(r: Runtime, borderPt: Pt, side: Dir, withDoor: boolean): DoorState {
  const level = r.level
  const o = SIDE_VEC[side]
  const bc = tileCentre(borderPt, level, 0)
  const cx = bc.x + o.x * TILE
  const cz = bc.z + o.z * TILE
  const spansX = o.z !== 0 // the opening faces along z, so it spans x
  r.openings.push({ side, at: spansX ? cx : cz })
  const lateral = (lat: number) => Vector3.create(cx + (spansX ? lat : 0), 0, cz + (spansX ? 0 : lat))
  // a T of four stone tiles: a row of three along the border, and one more straight out past the door so the player walks through onto floor
  const tiles = [-1, 0, 1].map((k) => lateral(k * TILE))
  tiles.push(Vector3.create(cx + o.x * TILE, 0, cz + o.z * TILE))
  tiles.forEach((c, i) => {
    stoneTile(r, Vector3.create(c.x, ELEV + ANNEX_THICK / 2, c.z), borderPt.x + o.x + 17 + i, borderPt.y - o.z + 31 + i)
  })
  box(r, Vector3.create(cx, ELEV - 1.4, cz), spansX ? Vector3.create(TILE * 2.7, 2.2, TILE * 0.9) : Vector3.create(TILE * 0.9, 2.2, TILE * 2.7), ISLAND, false, { roughness: 0.95 })
  box(r, Vector3.create(cx + o.x * TILE, ELEV - 1.4, cz + o.z * TILE), Vector3.create(TILE * 0.9, 2.2, TILE * 0.9), ISLAND, false, { roughness: 0.95 })
  // invisible walls round the T so nobody walks off it (the door models are the only visible parts)
  const c0 = Vector3.create(cx, 0, cz)
  const wall = (lat: number, along: number, width: number, thick: number) => blocker(r, c0, o, lat, along, WALL_HEIGHT / 2, width, WALL_HEIGHT, thick)
  for (const sgn of [-1, 1]) {
    wall(sgn * (TILE * 1.5 - 0.3), -0.35, 0.6, TILE - 0.7) // the two ends of the row
    wall(sgn * TILE * 1.0, TILE / 2 - 0.3, TILE, 0.6) // the outer edge of the row either side of the door
    wall(sgn * (TILE / 2 - 0.3), TILE, 0.6, TILE) // the two sides of the tile past the door
  }
  wall(0, TILE * 1.5 - 0.3, TILE, 0.6) // the far end of that tile
  // the door model stands in the middle of the middle tile (both models are symmetrical around their origin), its +Z face looking into the level
  const edge = Vector3.create(cx, ANNEX_TOP, cz)
  const e = engine.addEntity()
  Transform.create(e, { position: edge, rotation: Quaternion.fromEulerDegrees(0, (Math.atan2(-o.x, -o.z) * 180) / Math.PI + DOOR_FACE_YAW, 0) })
  // the colliders are in the models (ExitDoor_collider is the frame without the two leaves, EntranceDoor_collider the whole shape)
  GltfContainer.create(e, { src: withDoor ? EXIT_MODEL : ENTRANCE_MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS })
  r.entities.push(e)
  let gate = e
  let zone: Entity | null = null
  if (withDoor) {
    exitGlow(e, 0) // dark and dim until unlocked
    // held on its first frame (closed) with speed 0, as the plates do: an Animator that is not playing can show the open pose
    Animator.create(e, { states: [{ clip: 'DoorOpen', playing: true, loop: false, speed: 0, shouldReset: true }] })
    gate = blocker(r, edge, o, 0, 0, 2.75, 3, 5.5, 0.6) // the shut doors (the leaves move, a model collider would not); taken away once they have swung open
    // the trigger: the tile past the door. Walking onto it after the doors are open finishes the level
    zone = engine.addEntity()
    Transform.create(zone, { position: Vector3.create(cx + o.x * TILE, ANNEX_TOP + 1.5, cz + o.z * TILE), scale: Vector3.create(TILE * 0.8, 3, TILE * 0.8) })
    TriggerArea.setBox(zone, ColliderLayer.CL_PLAYER)
    r.entities.push(zone)
    triggerAreaEventsSystem.onTriggerEnter(zone, (result) => {
      if (result.trigger?.entity !== engine.PlayerEntity) return
      if (rt?.door && rt.door.open >= 1 && session.unlocked && !session.solved) completeLevel()
    })
  }
  return { entity: e, gate, zone, target: false, t: 0, started: false, open: 0, cx, cz }
}

// Invisible walls all round the level square: the player can no longer walk or jump off the sides (only holes drop you).
// Blocks already stop at the map edge by the rules, so this is for the avatar only. Each annex (entrance, exit) leaves
// a one-tile gap lined up with its middle tile. Tall enough that a jump, double jump or glide cannot clear it.
const PERIMETER_HEIGHT = 10 // metres above the ice
const PERIMETER_THICK = 0.6

function buildPerimeter(r: Runtime) {
  const level = r.level
  const hw = (level.width * TILE) / 2
  const hh = (level.height * TILE) / 2
  const bottom = ELEV
  const top = FLOOR_TOP + PERIMETER_HEIGHT
  const sides: { side: Dir; spansX: boolean; fixed: number; half: number; base: number }[] = [
    { side: 'N', spansX: true, fixed: ORIGIN.z + hh + PERIMETER_THICK / 2, half: hw, base: ORIGIN.x },
    { side: 'S', spansX: true, fixed: ORIGIN.z - hh - PERIMETER_THICK / 2, half: hw, base: ORIGIN.x },
    { side: 'E', spansX: false, fixed: ORIGIN.x + hw + PERIMETER_THICK / 2, half: hh, base: ORIGIN.z },
    { side: 'W', spansX: false, fixed: ORIGIN.x - hw - PERIMETER_THICK / 2, half: hh, base: ORIGIN.z }
  ]
  for (const sd of sides) {
    // the wall runs past both corners by its thickness so the corners are closed
    const from = sd.base - sd.half - PERIMETER_THICK
    const to = sd.base + sd.half + PERIMETER_THICK
    const gaps = r.openings
      .filter((g) => g.side === sd.side)
      .map((g) => [g.at - TILE / 2, g.at + TILE / 2])
      .sort((a, b) => a[0] - b[0])
    let a = from
    for (const [g0, g1] of [...gaps, [to, to]]) {
      if (g0 - a > 0.01) {
        const mid = (a + g0) / 2
        const len = g0 - a
        const e = engine.addEntity()
        Transform.create(e, {
          position: sd.spansX ? Vector3.create(mid, (bottom + top) / 2, sd.fixed) : Vector3.create(sd.fixed, (bottom + top) / 2, mid),
          scale: sd.spansX ? Vector3.create(len, top - bottom, PERIMETER_THICK) : Vector3.create(PERIMETER_THICK, top - bottom, len)
        })
        MeshCollider.setBox(e, ColliderLayer.CL_PHYSICS)
        r.entities.push(e)
      }
      a = Math.max(a, g1)
    }
  }
}

/** The border side a border tile is on, as the direction pointing out of the square. */
const outwardSide = (level: Level, p: Pt): Dir => (p.x === 0 ? 'W' : p.x === level.width - 1 ? 'E' : p.y === 0 ? 'N' : 'S')

/**
 * The entrance: an open annex outside the border step nearest the start. The player arrives in it and walks in. Only
 * used when the solver confirms that step can be reached from the start, so it never changes what is solvable.
 */
function buildEntrance(r: Runtime) {
  const l = r.level
  const s = l.start
  const reach = reachable(r.state, s).set
  // the four border tiles in line with the start, nearest first
  const options = [
    { d: s.x, x: 0, y: s.y },
    { d: l.width - 1 - s.x, x: l.width - 1, y: s.y },
    { d: s.y, x: s.x, y: 0 },
    { d: l.height - 1 - s.y, x: s.x, y: l.height - 1 }
  ].sort((a, b) => a.d - b.d)
  for (const o of options) {
    if (l.tiles[o.y][o.x] !== '#' || !reach.has(o.y * l.width + o.x)) continue // a step you can actually walk onto
    const annex = buildAnnex(r, { x: o.x, y: o.y }, outwardSide(l, o), false)
    r.entrance = { entity: annex.entity, y: Transform.get(annex.entity).position.y, t: 0 }
    r.spawn = Vector3.create(annex.cx, ANNEX_TOP + ENTRANCE_STEP + 0.1, annex.cz) // on top of the model's step, not beside it
    return
  }
}

// ---- Hint ----
let hintEnts: Entity[] = []

function clearHint() {
  for (const e of hintEnts) engine.removeEntity(e)
  hintEnts = []
  session.hintUntil = 0
}

/** Where the player stands as a tile, for the solver: the top-down player, else the avatar's tile, else the level start. */
function planFrom(r: Runtime): Pt {
  if (topDownView.on) return topDownView.player
  const l = r.level
  if (Transform.has(engine.PlayerEntity)) {
    const p = Transform.get(engine.PlayerEntity).position
    const t = { x: Math.floor((p.x - (ORIGIN.x - (l.width * TILE) / 2)) / TILE), y: Math.floor((ORIGIN.z + (l.height * TILE) / 2 - p.z) / TILE) }
    if (t.x >= 0 && t.y >= 0 && t.x < l.width && t.y < l.height && playerCanStand(r.state, t)) return t
  }
  return l.start
}

/** Recalculate the path only when a block moves or the player changes tile. */
let exitReachCache:{state:GameState;player:Pt;reachable:boolean}|null=null
function exitReachable(r:Runtime):boolean {
  if(!r.door)return true
  const player=planFrom(r)
  if(exitReachCache?.state===r.state&&exitReachCache.player.x===player.x&&exitReachCache.player.y===player.y)return exitReachCache.reachable
  const reachable=canReachExit(r.state,player)
  exitReachCache={state:r.state,player,reachable}
  return reachable
}
/** Covered plates do not end a door puzzle if its exit is still blocked. */
function pushesLocked(r:Runtime):boolean {
  return session.unlocked && exitReachable(r)
}

/** The next push the solver recommends from where things stand now (the hint uses it). */
export type PushPlan =
  | { kind: 'push'; blockIndex: number; block: Pt; dir: Dir; stand: Pt; pushes: number }
  | { kind: 'done' } // every plate is covered
  | { kind: 'stuck' } // proven impossible from here
  | { kind: 'unknown' } // too big to check, or no level running

export function planNextPush(limit = 60_000): PushPlan {
  if (!rt) return { kind: 'unknown' }
  const sol = solveFrom(rt.state, planFrom(rt), limit)
  if (!sol.solvable) return { kind: sol.truncated ? 'unknown' : 'stuck' }
  if (sol.steps.length === 0) return { kind: 'done' }
  const step = sol.steps[0]
  const d = DIR_DELTA[step.dir]
  return {
    kind: 'push',
    blockIndex: blockAt(rt.state, step.block),
    block: step.block,
    dir: step.dir,
    stand: { x: step.block.x - d.x, y: step.block.y - d.y },
    pushes: sol.pushes
  }
}

/** Ask the solver for the next push from where things stand now, and mark it in the world. */
export function showHint() {
  if (!rt || rt.slide || pushesLocked(rt)) return
  clearHint()
  const say = (text: string) => {
    session.hintText = text
    session.hintUntil = Date.now() + 7000
  }
  const l = rt.level
  const plan = planNextPush()
  if (plan.kind === 'unknown') {
    say(t('hint.tooBig'))
    return
  }
  if (plan.kind === 'stuck') {
    say(t('hint.unsolvable'))
    return
  }
  if (plan.kind === 'done') {
    say(t('hint.done'))
    return
  }
  const mark = (pos: Vector3, scale: Vector3) => {
    const e = engine.addEntity()
    Transform.create(e, { position: pos, scale })
    MeshRenderer.setSphere(e)
    Material.setPbrMaterial(e, { albedoColor: FX_COLORS.cyan, emissiveColor: Color3.create(0.3, 0.85, 1), emissiveIntensity: 2.5, roughness: 0.3 })
    hintEnts.push(e)
  }
  mark(tileCentre(plan.block, l, FLOOR_TOP + BLOCK_SIZE + 1.3), Vector3.create(0.9, 0.9, 0.9)) // above the block to push
  mark(standPoint(plan.stand), Vector3.create(2.6, 0.06, 2.6)) // where to stand
  const togo = t(plan.pushes === 1 ? 'hint.push' : 'hint.pushes', { n: plan.pushes })
  say(t(topDownView.on ? 'hint.ringTopDown' : 'hint.ring', { togo }))
}

/** The floor of a tile, a touch above it (stone ledges are raised: a ring would sink into them). */
function standPoint(t: Pt): Vector3 {
  if (!rt) return Vector3.Zero()
  const st = rt.level.tiles[t.y]?.[t.x]
  const lift = st === '#' || st === 'E' ? STEP_HEIGHT : 0
  return tileCentre(t, rt.level, FLOOR_TOP + 0.06 + lift)
}

/** World positions the level 1 cinematic frames (game/intro.ts), or null between levels. */
export function tutorialPoints() {
  if (!rt) return null
  const r = rt
  return {
    blockTop: (i: number) => {
      const e = r.blocks[i]
      if (e === undefined || !Transform.has(e)) return null
      const p = Transform.get(e).position
      return Vector3.create(p.x, FLOOR_TOP + BLOCK_SIZE, p.z)
    },
    stand: (t: Pt) => standPoint(t),
    plates: r.plates.map((p) => tileCentre(p.pt, r.level, FLOOR_TOP)),
    door: r.door && Transform.has(r.door.entity) ? Transform.get(r.door.entity).position : null
  }
}

function hintSystem() {
  if (!hintEnts.length) return
  if (Date.now() > session.hintUntil) {
    clearHint()
    return
  }
  const t = Date.now() / 1000
  const marker = Transform.getMutable(hintEnts[0])
  marker.position = Vector3.create(marker.position.x, marker.position.y + Math.sin(t * 4) * 0.01, marker.position.z)
  const k = 2.6 + Math.sin(t * 5) * 0.25
  const ring = Transform.getMutable(hintEnts[1])
  ring.scale = Vector3.create(k, 0.06, k)
}

// ---- Actions the HUD / editor call ----
export function restartLevel() {
  buildLevel(active.level, active.index, active.communityId)
  teleportToStart()
}

export function loadLevel(index: number) {
  buildLevel(LEVELS[index], index)
  return teleportToStart()
}

/** Restore the lobby inside an already running transition (community entry/exit also uses it). */
export function resetToLobby() {
  cancelTestRun()
  clearLevel()
  clearFx()
  session.inLobby = true
  session.menuOpen = false
  session.codeOpen = false
  session.solved = false
  session.communityLevelId = null
  session.levelIndex = 0
  return movePlayerTo({ newRelativePosition: LOBBY_SPAWN, cameraTarget: Vector3.create(LOBBY_SPAWN.x, 2, LOBBY_SPAWN.z + 10) })
}

// Where the avatar waits while its player is in a room with no avatar of its own (the editor, the community selector):
// on the cave floor under the levels, out of sight of the lobby. Left standing in the lobby instead, it looked frozen
// there to everyone else (issue #65). resetToLobby brings it back to the lobby spawn.
const PARKING = Vector3.create(ORIGIN.x, 0.3, ORIGIN.z)

/** Move the avatar out of the lobby to the parking spot (see PARKING). */
export function parkAvatarAway() {
  return movePlayerTo({ newRelativePosition: PARKING })
}

/** Leave the current level and go back to the lobby. */
export function returnToLobby() {
  beginPortalTransition(resetToLobby)
}

/** Public community play. It has no official-level score or editor ownership. */
export function loadCommunityLevel(level: Level, id: string) {
  buildLevel(level, -1, id)
  return teleportToStart()
}

/** Show a level that is not one of the shipped ones (the editor's working copy). Does not move the player. */
export function buildCustom(level: Level) {
  buildLevel(level, -1)
}

export const hasNextLevel = () => session.levelIndex >= 0 && session.levelIndex + 1 < LEVELS.length

export function nextLevel() {
  if (hasNextLevel()) return loadLevel(session.levelIndex + 1)
}

export function toggleMenu() {
  session.menuOpen = !session.menuOpen
  if (session.menuOpen) session.codeOpen = false
}

export function toggleCode() {
  session.codeOpen = !session.codeOpen
}

export function copyLevelCode() {
  copyToClipboard({ text: session.code }).then(
    () => (session.copiedAt = Date.now()),
    () => {}
  )
}

// While editing, a fall just rebuilds the level in place instead of yanking the camera back to the start.
function resetAfterFall() {
  if (editor.open) buildLevel(active.level, active.index, active.communityId)
  else restartLevel()
}

// ---- Pushing ----
function startPush(index: number, dir: Dir) {
  if (!rt) return
  const res = push(rt.state, index, dir)
  if (!res.moved) {
    rt.cooldown = PUSH_COOLDOWN
    return
  }
  if (!editor.open && session.levelIndex < 0 && session.communityLevelId===null) recordTestPush(session.code,index,dir,res.fell)
  if (rt.bounce && rt.bounce.index === index) endBounce() // pushed again before it finished settling
  const from = Transform.get(rt.blocks[index]).position
  const pts = [Vector3.clone(from), ...res.path.map((p) => tileCentre(p, rt!.level, FLOOR_TOP + BLOCK_SIZE / 2))]
  const lens = pts.slice(1).map((p, i) => Vector3.distance(pts[i], p))
  const arrowAt: number[] = []
  let cum = 0
  res.path.forEach((p, i) => {
    cum += lens[i]
    if (ARROW_DIR[rt!.level.tiles[p.y][p.x]] !== undefined) arrowAt.push(cum)
  })
  rt.slide = {
    index,
    pts,
    lens,
    to: pts[pts.length - 1],
    travelled: 0,
    total: lens.reduce((a, b) => a + b, 0),
    fell: res.fell,
    consumed: res.consumed,
    fallT: 0,
    burst: false,
    trailT: 0,
    snow: res.path.length > 0 && rt.level.tiles[res.path[res.path.length - 1].y][res.path[res.path.length - 1].x] === 'N',
    arrowAt,
    nextArrow: 0,
    over: new Set(rt.plates.flatMap((p, k) => (blockAt(rt!.state, p.pt) === index ? [k] : []))), // it starts on these: no pop for them
    after: res.state
  }
  dust(from.x, FLOOR_TOP + 0.1, from.z, 5)
  playSfx(SFX.slide)
  clearHint()
  // start checking now, while the block slides, so the answer is usually in by the time it stops
  if (!res.fell) startStuckCheck(res.state, rt.state.blocks[index])
  if (!res.fell) {
    session.moves = res.state.moves
    if (!session.startedAt) session.startedAt = Date.now()
  }
}

/** Stop the landing deformation: the block goes back to its exact size and resting place. */
function endBounce() {
  if (!rt || !rt.bounce) return
  const b = rt.bounce
  const e = rt.blocks[b.index]
  rt.bounce = null
  if (!e) return
  const tr = Transform.getMutable(e)
  tr.scale = Vector3.One()
  tr.position = Vector3.create(b.bx, FLOOR_TOP + BLOCK_SIZE / 2, b.bz)
}

function slideSystem(dt: number) {
  if (!rt) return
  plateTick(dt)
  glowTick(dt)

  // landing: the block is squashed along the way it was travelling, its landing side stays put and it bulges a little across and up,
  // then it springs back with a small overshoot (a damped wobble)
  if (rt.bounce) {
    const b = rt.bounce
    b.t += dt
    if (b.t >= BOUNCE_TIME) endBounce()
    else {
      const a = (1 - Math.exp(-b.t / 0.03)) * Math.exp(-4.5 * b.t) * Math.cos(2 * Math.PI * 1.8 * b.t) // 1 = fully squashed
      const squash = BOUNCE_SQUASH * a
      const along = 1 - squash
      const across = 1 + squash * 0.5
      const tr = Transform.getMutable(rt.blocks[b.index])
      const xAxis = Math.abs(b.dx) > Math.abs(b.dz)
      tr.scale = Vector3.create(xAxis ? along : across, across, xAxis ? across : along)
      const half = BLOCK_SIZE / 2
      tr.position = Vector3.create(b.bx + b.dx * half * (1 - along), FLOOR_TOP + (BLOCK_SIZE * across) / 2, b.bz + b.dz * half * (1 - along))
    }
  }

  // floor tiles rising into pits that were just filled
  for (let i = rt.fills.length - 1; i >= 0; i--) {
    const f = rt.fills[i]
    f.t += dt
    const k = Math.min(1, f.t / 0.4)
    const tr = Transform.getMutable(f.entity)
    tr.position = Vector3.create(tr.position.x, f.toY - 2 * (1 - k) * (1 - k), tr.position.z)
    if (k >= 1) rt.fills.splice(i, 1)
  }

  if (!rt.slide || rt.slide.travelled >= rt.slide.total) iceSpray(null) // stopped (or falling, or filling a pit)
  if (!rt.slide) return
  const s = rt.slide
  const t = Transform.getMutable(rt.blocks[s.index])

  if (s.travelled < s.total) {
    s.travelled = Math.min(s.total, s.travelled + SLIDE_SPEED * dt)
    // find the leg we are on (the path may turn at arrows and fans)
    let d = s.travelled
    let i = 0
    while (i < s.lens.length - 1 && d > s.lens[i]) {
      d -= s.lens[i]
      i++
    }
    const a = s.pts[i]
    const b = s.pts[i + 1]
    const len = s.lens[i]
    t.position = Vector3.lerp(a, b, len === 0 ? 1 : Math.min(1, d / len))
    updatePlatesUnder(t.position, s.index)
    while (s.nextArrow < s.arrowAt.length && s.travelled >= s.arrowAt[s.nextArrow]) {
      s.nextArrow++
      playSfx(SFX.arrow)
    }
    if (len > 0) iceSpray(t.position, (b.x - a.x) / len, (b.z - a.z) / len, FLOOR_TOP, BLOCK_SIZE / 2)
    s.trailT += dt
    if (s.trailT > 0.04 && len > 0) {
      s.trailT = 0
      // the shards fly backwards, away from travel
      trail(t.position.x, FLOOR_TOP + 0.15, t.position.z, -(b.x - a.x) / len, -(b.z - a.z) / len)
    }
    return
  }

  if (s.fell) {
    if (!s.burst) {
      s.burst = true
      holeBurst(s.to.x, FLOOR_TOP, s.to.z)
    }
    // the block drops through the hole; then the whole attempt resets
    s.fallT += dt
    t.position = Vector3.create(s.to.x, s.to.y - 5 * s.fallT * s.fallT * 2, s.to.z)
    if (s.fallT >= FALL_RESET_DELAY) resetAfterFall()
    return
  }

  if (s.consumed) {
    // the block drops into the pit until its top is flush with the ice, and stays there as the floor
    if (!s.burst) {
      s.burst = true
      dust(s.to.x, FLOOR_TOP + 0.2, s.to.z, 8, FX_AMBER)
    }
    s.fallT += dt
    const k = Math.min(1, s.fallT / FILL_TIME)
    const ease = 1 - (1 - k) * (1 - k) * (1 - k)
    t.position = Vector3.create(s.to.x, s.to.y - BLOCK_SIZE * ease, s.to.z)
    if (k < 1) return
    // it is no longer a block to push: forget it, but keep the entity (it is cleaned up with the level)
    rt.blocks.splice(s.index, 1)
    dust(s.to.x, FLOOR_TOP + 0.1, s.to.z, 10, FX_AMBER)
    stopBurst(s.to.x, FLOOR_TOP, s.to.z)
    playSfx(SFX.stop)
    cameraShake(0.6, s.to) // it settles into the pit with a thud
    finishSlide(s.after, false)
    return
  }

  finishSlide(s.after, true)
  stopBurst(s.to.x, FLOOR_TOP, s.to.z)
  playSfx(s.snow ? SFX.snow : SFX.stop)
  // the slam: a subtle shake (softer when it ploughs into snow)
  cameraShake(s.snow ? 0.35 : 1, s.to)
}

/** Common end of a slide: adopt the new state, update plates, and check for the win. */
function finishSlide(after: GameState, bounce: boolean) {
  if (!rt || !rt.slide) return
  const s = rt.slide
  rt.state = after
  rt.slide = null
  rt.cooldown = PUSH_COOLDOWN
  if (bounce) {
    // the way it was going when it stopped: the direction of the last leg that moved
    let dx = 0
    let dz = 0
    for (let i = s.lens.length - 1; i >= 0; i--) {
      if (s.lens[i] > 0.01) {
        dx = (s.pts[i + 1].x - s.pts[i].x) / s.lens[i]
        dz = (s.pts[i + 1].z - s.pts[i].z) / s.lens[i]
        break
      }
    }
    endBounce() // a previous wobble that has not finished
    rt.bounce = { index: s.index, t: 0, dx, dz, bx: s.to.x, bz: s.to.z }
  }
  refreshPlates(true)
  if(session.solved)return
  const covered=isSolved(rt.state)
  if(covered){
    if(!session.unlocked){
      session.unlocked=true
      if(rt.door){
        rt.door.target=true
        plateOn(rt.door.cx,FLOOR_TOP,rt.door.cz)
      }else completeLevel()
    }
    // If an extra push is needed to clear the exit, the clock keeps running.
    if(pushesLocked(rt))session.finishedAt ||= Date.now()
    else session.finishedAt=0
  }else if(session.unlocked){
    session.unlocked=false
    session.finishedAt=0
    const d=rt.door
    if(d){
      d.target=false;d.started=false;d.t=0;d.open=0
      exitGlow(d.entity,0)
      if(!MeshCollider.has(d.gate))MeshCollider.setBox(d.gate,ColliderLayer.CL_PHYSICS)
      const anim=Animator.getMutable(d.entity).states[0]
      anim.playing=true;anim.speed=0;anim.shouldReset=true
    }
  }
}

// Most levels search a few thousand states; past this the check gives up (no warning then)
const STUCK_SEARCH_LIMIT = 200_000
const STUCK_BUDGET_MS = 4 // search time per frame: the check is spread over frames, never stalling one

/**
 * After a push: can the level still be finished? If not, the HUD says so and offers a restart, since a block wedged where
 * it cannot be pushed back, or a block used up in a pit, is otherwise easy to miss.
 *
 * The search (up to a few hundred ms on the biggest levels) starts when the push does and runs a few ms per frame
 * (stuckSystem). The answer is shown once the block has stopped, and only if the level is still in the state it was
 * asked about (another push, a restart or a new level drops it).
 */
let stuckJob: { it: Generator<void, Solution, void>; state: GameState; gen: number; result: Solution | null } | null = null

/** `after` is the state the push leads to; the player then stands on `blockWasAt`, where the pushed block was. */
function startStuckCheck(after: GameState, blockWasAt: Pt) {
  session.stuck = false
  stuckJob = isSolved(after) && canReachExit(after,blockWasAt) ? null : { it: solveSteps(after, blockWasAt, STUCK_SEARCH_LIMIT), state: after, gen: levelGen, result: null }
}

function stuckSystem() {
  const job = stuckJob
  if (!job) return
  if (!rt || job.gen !== levelGen || pushesLocked(rt) || session.solved) {
    stuckJob = null
    return
  }
  const t0 = Date.now()
  while (!job.result && Date.now() - t0 < STUCK_BUDGET_MS) {
    const r = job.it.next()
    if (r.done) job.result = r.value
  }
  if (!job.result || rt.slide) return // still searching, or the block is still on its way
  stuckJob = null
  if (rt.state !== job.state) return // something else happened since
  session.stuck = !job.result.solvable && !job.result.truncated
  if (session.stuck) clearHint()
}

/** Set by levelStore so the world can report a finished level to the server without importing it. */
let onComplete: ((index: number, moves: number, timeMs: number) => void) | null = null
export const setCompleteHandler = (fn: (index: number, moves: number, timeMs: number) => void) => (onComplete = fn)

/** The level is finished: record the result and celebrate. */
function completeLevel() {
  if (!rt || session.solved) return
  session.solved = true
  session.completedAt = Date.now()
  if (!session.finishedAt) session.finishedAt = session.completedAt // levels finished without covering a plate (e.g. tests)
  const ms = session.finishedAt - session.startedAt
  if (session.levelIndex < 0 && session.communityLevelId===null) finishTestProof(session.code)
  if (session.levelIndex >= 0) {
    const pr = progress[session.levelIndex]
    // the same score the server will record (it scores the reported moves and time with score.ts too)
    session.runScore = levelScore(levelPar(session.levelIndex), session.moves, ms)
    session.runNewBest = session.runScore > pr.bestScore
    pr.bestScore = Math.max(pr.bestScore, session.runScore)
    pr.done = true
    if (!pr.bestMoves || session.moves < pr.bestMoves) pr.bestMoves = session.moves
    if (!pr.bestTimeMs || ms < pr.bestTimeMs) pr.bestTimeMs = ms
    onComplete?.(session.levelIndex, session.moves, ms)
  }
  for (const p of rt.plates) {
    const c = Transform.get(p.entity).position
    confetti(c.x, FLOOR_TOP, c.z)
  }
  if (rt.door) confetti(rt.door.cx, FLOOR_TOP, rt.door.cz)
  // walking through the door takes you on to the next level, with the result shown as a short toast there
  if (rt.door && hasNextLevel() && !topDownView.on) {
    session.advancing = true
    advanceIn = 1.1
    session.toastText = t('play.levelDone', {
      level: session.levelIndex + 1,
      moves: t(session.moves === 1 ? 'play.move' : 'play.moves', { n: session.moves }),
      time: fmtTime(ms),
      points: session.runScore,
      best: session.runNewBest ? t('play.newBest') : ''
    })
    session.toastUntil = Date.now() + 4500
  }
}

let advanceIn = 0
function advanceSystem(dt: number) {
  if (advanceIn <= 0) return
  // Let any current portal action finish before starting another transition.
  if (portalTransition.active) return
  advanceIn -= dt
  if (advanceIn <= 0) {
    const completed = rt
    beginPortalTransition(() => {
      // A restart or menu selection during the fade cancels the old exit.
      if (rt !== completed || !session.solved || !session.advancing) return
      // Return the teleport promise so the shared lobby fade holds until arrival.
      return nextLevel()
    })
  }
}

function fmtTime(ms: number): string {
  const t = Math.floor(ms / 100)
  const s = Math.floor(t / 10)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}.${t % 10}`
}

/** Runs the exit door's unlock: runes light up, a short pause, the doors open; then the trigger tile past it (see buildAnnex) finishes the level. */
const ENTRANCE_SINK_TIME = 1.2 // seconds for the entrance to sink out of sight
const ENTRANCE_SINK_DEPTH = 7 // metres: the model is about 5.5 m tall

/**
 * Once every plate is covered, the entrance sinks into the floor and is gone, so the open exit is the only door left (two
 * doors at the end of a level read as two ways out, which confused players on phones).
 */
function sinkEntrance(dt: number) {
  const e = rt?.entrance
  if (!rt || !e || !session.unlocked) return
  if (e.t === 0) {
    const p = Transform.get(e.entity).position
    dust(p.x, ANNEX_TOP + 0.2, p.z, 14, FX_COLORS.snow)
  }
  e.t += dt
  const k = Math.min(1, e.t / ENTRANCE_SINK_TIME)
  const t = Transform.getMutable(e.entity)
  t.position = Vector3.create(t.position.x, e.y - ENTRANCE_SINK_DEPTH * k * k, t.position.z) // eases in: slow start, then drops
  if (k >= 1) {
    engine.removeEntity(e.entity) // its collider goes with it; the annex's invisible walls stay
    rt.entrance = null
  }
}

function doorSystem(dt: number) {
  sinkEntrance(dt)
  const d = rt?.door
  if (!rt || !d) return
  if (d.target) {
    const before = d.t
    d.t += dt
    if (before < DOOR_GLOW_TIME) exitGlow(d.entity, DOOR_GLOW_ON * Math.min(1, d.t / DOOR_GLOW_TIME))
    const openAt = DOOR_GLOW_TIME + DOOR_WAIT
    if (!d.started && d.t >= openAt) {
      d.started = true
      const st = Animator.getMutable(d.entity).states[0]
      st.speed = 1
      st.shouldReset = true
    }
    d.open = Math.max(0, Math.min(1, (d.t - openAt) / DOOR_OPEN_TIME))
    if (d.open >= 0.5 && MeshCollider.has(d.gate)) MeshCollider.deleteFrom(d.gate) // the doors are wide enough apart now
  }
}

function pushSystem(dt: number) {
  trackPushEmote(dt)
  if (!Transform.has(engine.PlayerEntity)) return
  const p = Transform.get(engine.PlayerEntity).position

  pushEffort.lastEvent = ''
  const noPrompt = () => {
    pushPrompt.block = -1
    pushPrompt.busy = false
  }
  if (!rt) return noPrompt()
  if (rt.cooldown > 0) rt.cooldown -= dt // also in the top-down view: its pushes wait for the same cooldown
  if (topDownView.on) return noPrompt() // pushes come from the top-down controls, the hidden avatar does nothing
  if (editor.open) return noPrompt() // E belongs to the editor's tool switch there
  if (session.solved || pushesLocked(rt) || rt.resetIn > 0) {
    if (charge) endCharge('cancel')
    return noPrompt()
  }
  // A panel covers the game (Options, level select, My levels...): E does nothing under it, same as the prompt.
  if (session.uiOpen) {
    if (charge) endCharge('cancel')
    return noPrompt()
  }
  // Mid push (sliding or cooling down): keep the prompt on the pushed block so the phone button does not blink.
  if (rt.slide || rt.cooldown > 0) {
    if (charge) endCharge('cancel')
    pushPrompt.busy = pushPrompt.block >= 0
    return
  }
  // Already leaning on a block: keep going while the avatar stays against the same face, else cancel.
  if (charge) {
    if (contactDir(charge.index, p) !== charge.dir) {
      endCharge('cancel')
      return noPrompt()
    }
    pushPrompt.block = charge.index
    pushPrompt.dir = charge.dir
    pushPrompt.busy = true
    if (pushEmotePlaying || !pushEmoteFrozen) charge.t += dt
    pushEffort.progress = Math.min(1, charge.t / PUSH_WINDUP)
    dustT += dt
    if (dustT > 0.1) {
      dustT = 0
      const d = DIR_DELTA[charge.dir]
      dust(p.x + d.x * 0.5, FLOOR_TOP + 0.1, p.z - d.y * 0.5, 1)
    }
    if (charge.t >= PUSH_WINDUP) {
      const { index, dir } = charge
      endCharge('slide')
      startPush(index, dir)
    }
    return
  }

  // Standing against a block face: E pushes it that way (the direction from the avatar to the block). Walking into it no
  // longer pushes on its own. With two blocks in reach, the nearer one wins.
  let near = -1
  let nearDir: Dir = 'N'
  let nearD = Infinity
  for (let i = 0; i < rt.blocks.length; i++) {
    const dir = contactDir(i, p)
    if (!dir) continue
    const c = Transform.get(rt.blocks[i]).position
    const d = Math.hypot(c.x - p.x, c.z - p.z)
    if (d < nearD) {
      near = i
      nearDir = dir
      nearD = d
    }
  }
  if (near < 0) return noPrompt()
  pushPrompt.block = near
  pushPrompt.dir = nearDir
  pushPrompt.busy = false
  // E on desktop; on a phone the Jump button turns into the push button against a block (hud/index.ts)
  const pressed = inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN) || (mobile() && inputSystem.isTriggered(InputAction.IA_JUMP, PointerEventType.PET_DOWN))
  if (!pressed) return
  charge = { index: near, dir: nearDir, t: 0 }
  startPushEmote(near, nearDir)
  pushEffort.active = true
  pushEffort.progress = 0
  pushEffort.dir = nearDir
  pushEffort.blockIndex = near
}

/** Which face of block `i` the avatar is touching (as the direction the push would go), or null. */
function contactDir(i: number, p: Vector3): Dir | null {
  if (!rt) return null
  const c = Transform.get(rt.blocks[i]).position
  const dx = c.x - p.x
  const dz = c.z - p.z
  const alongX = Math.abs(dx) > Math.abs(dz)
  const along = alongX ? Math.abs(dx) : Math.abs(dz)
  const across = alongX ? Math.abs(dz) : Math.abs(dx)
  if (along > BLOCK_SIZE / 2 + PUSH_REACH + pushAssist.reach || across > BLOCK_SIZE / 2 + 0.1) return null
  if (Math.abs(p.y - (FLOOR_TOP + 0.1)) > 1.5) return null // jumping/falling past the block is not a push
  // direction from avatar to block, in grid terms (north = -row = +z)
  return alongX ? (dx > 0 ? 'E' : 'W') : dz > 0 ? 'N' : 'S'
}

let editorRescueIn = 0 // cooldown so one fall teleports once

function playerFallSystem(dt: number) {
  if (!rt) return
  if (editor.open) {
    rt.resetIn = 0 // no level restart while editing: just put the player back on the level
    if (topDownView.on) return // editing from above: the avatar is parked out of the way (parkAvatarAway) and hidden
    if (editorRescueIn > 0) editorRescueIn -= dt
    if (editorRescueIn <= 0 && Transform.has(engine.PlayerEntity)) {
      const p = Transform.get(engine.PlayerEntity).position
      const l = rt.level
      const near = Math.abs(p.x - ORIGIN.x) < (l.width * TILE) / 2 + 12 && Math.abs(p.z - ORIGIN.z) < (l.height * TILE) / 2 + 12
      if (near && p.y < ELEV - 2.5) {
        // painted a hole under their feet (or walked off the edge): back to the start tile
        teleportToStart()
        editorRescueIn = 1.5
      }
    }
    return
  }
  if (rt.resetIn > 0) {
    rt.resetIn -= dt
    if (rt.resetIn <= 0) restartLevel()
    return
  }
  if (topDownView.on) return // the avatar is parked and hidden; it cannot fall
  if (!Transform.has(engine.PlayerEntity)) return
  const p = Transform.get(engine.PlayerEntity).position
  // The level floats ELEV metres up, so anything that drops well below the ice (a hole, an open pit, the outer edge)
  // is a fall. Only count it near the level, so walking around the lobby underneath never triggers it.
  const l = rt.level
  const near = Math.abs(p.x - ORIGIN.x) < (l.width * TILE) / 2 + 12 && Math.abs(p.z - ORIGIN.z) < (l.height * TILE) / 2 + 12
  if (near && p.y < ELEV - 2.5) rt.resetIn = FALL_RESET_DELAY
}

export function setupWorld() {
  buildCave() // the dark cavern around everything
  buildLevelLights(ORIGIN, ELEV)
  // the lobby is authored in the scene (Creator Hub); its doors are wired by lobbyDoors.ts. No level is built until one is picked
  setupFx()
  preloadSfx()
  // Fetch the push emote up front so its first use is not held up by the download.
  AssetLoad.createOrReplace(engine.addEntity(), { assets: [PUSH_EMOTE] })
  startMusic()
  engine.addSystem(pushSystem, 9, 'sm-push')
  engine.addSystem(slideSystem, 8, 'sm-slide')
  engine.addSystem(playerFallSystem, 7, 'sm-player-fall')
  engine.addSystem(fanSystem, 6, 'sm-fan')
  engine.addSystem(doorSystem, 6, 'sm-door')
  engine.addSystem(hintSystem, 5, 'sm-hint')
  engine.addSystem(stuckSystem, 5, 'sm-stuck')
  engine.addSystem(advanceSystem, 5, 'sm-advance')
}

// ---- Top-down view (topDown.ts drives it; these are the hooks it needs into the running level) ----

/** Top-down view state, shared with topDown.ts and the HUD. `player` is where the (hidden) player stands, as a tile. */
export const topDownView = { on: false, player: { x: 0, y: 0 } as Pt }

/** The running level as the top-down controls see it, or null between levels. */
export function playView() {
  if (!rt) return null
  return {
    level: rt.level,
    state: rt.state,
    blocks: rt.blocks.map((e) => Transform.get(e).position),
    // a push cannot start now: a block is moving or settling, the level is over, or it is about to reset
    busy: !!rt.slide || rt.cooldown > 0 || session.solved || pushesLocked(rt) || rt.resetIn > 0,
    sliding:!!rt.slide,
    exitReachable:session.unlocked&&!rt.slide&&exitReachable(rt),
    door: rt.door ? rt.door.open : -1 // how far the exit door has opened (0 - 1), -1 = no door
  }
}

/** Push block `index` the way `dir` from the top-down controls. False if it could not start. */
export function pushFromTopDown(index: number, dir: Dir): boolean {
  if (!rt || rt.slide || rt.cooldown > 0 || session.solved || pushesLocked(rt) || rt.resetIn > 0) return false
  if (!push(rt.state, index, dir).moved) return false
  startPush(index, dir)
  return true
}

/** Finish a door level from the top-down view (there is no avatar to walk out through the door). */
export function completeFromTopDown() {
  completeLevel()
}

/** Level geometry for placing the top-down camera and projecting tiles to the screen. */
export const levelGeometry = () => {
  const scale=editor.open&&rt?.editorCanvas?editorBoardScale(rt.level.width,rt.level.height):1
  return { origin: ORIGIN, tile: TILE*scale, floorTop: FLOOR_TOP, blockSize: BLOCK_SIZE*scale }
}

/** The tile the avatar stands on, if it is one the player can stand on inside the level. */
export function avatarTile(): Pt | null {
  if (!rt || !Transform.has(engine.PlayerEntity)) return null
  const l = rt.level
  const p = Transform.get(engine.PlayerEntity).position
  const t = { x: Math.floor((p.x - (ORIGIN.x - (l.width * TILE) / 2)) / TILE), y: Math.floor((ORIGIN.z + (l.height * TILE) / 2 - p.z) / TILE) }
  return t.x >= 0 && t.y >= 0 && t.x < l.width && t.y < l.height && playerCanStand(rt.state, t) ? t : null
}

/** Put the avatar on a tile (leaving the top-down view), looking at the level centre. */
export function placeAvatarOn(t: Pt) {
  if (!rt) return
  return movePlayerTo({ newRelativePosition: tileCentre(t, rt.level, FLOOR_TOP + 0.1), cameraTarget: Vector3.create(ORIGIN.x, FLOOR_TOP + 1, ORIGIN.z) })
}
