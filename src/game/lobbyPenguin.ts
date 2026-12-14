// The lobby penguin: a small penguin (LobbyPenguin.glb, brought over from SlidePenguin) that pushes a slide cube around
// the lobby ice. It never knows quite where to push next: sometimes it stops and thinks (a thought bubble), sometimes it
// waddles all the way round the cube first, sometimes it just pushes. If the local player stands in the cube's way it
// stops, turns to them and protests (angry bubbles, a little jump, penguin chatter) until they move.
//
// It is local to each client (every player sees their own penguin) and only runs while the player is in the lobby.
// Tuning lives in the constants below: the play area, sizes, speeds and how often each behaviour comes up.

import {
  Animator,
  AudioSource,
  Billboard,
  BillboardMode,
  ColliderLayer,
  engine,
  Entity,
  GltfContainer,
  Material,
  MeshCollider,
  MeshRenderer,
  Transform
} from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { mobile, resolvePlatform } from '../hud/platform'
import { lobbyCutout } from './lobbyCutout'
import { dust } from './fx'
import { session } from './session'
import { sfx } from './sfx'

const PENGUIN_MODEL = 'assets/models/LobbyPenguin.glb' // 1.16 m tall, faces +Z; clips Idle, Jump01, SlideIdle
const CUBE_MODEL = 'assets/models/SlideCube01.glb' // 2.7 m, centred on its origin
const TALK_SOUND = 'assets/Sounds/PenguinTalk.mp3'
const BUBBLES = {
  question: 'assets/images/penguin/think_question.png',
  double: 'assets/images/penguin/think_double.png',
  dots: 'assets/images/penguin/think_dots.png',
  grawlix: 'assets/images/penguin/angry_grawlix.png',
  shoo: 'assets/images/penguin/shoo_arrow.png'
}
type Bubble = keyof typeof BUBBLES
const THINK_BUBBLES: Bubble[] = ['question', 'double', 'dots']
const ANGRY_BUBBLES: Bubble[] = ['grawlix', 'shoo']

// ---- Play area: the middle of the lobby ice, clear of the spawn (z 4-8), the Levels door (z 25.5), the crystals and the
// NPCs (Juno stands at 65.7, 19.4; Kade at 59, 3.8; Bram at 51.2, 16). The penguin walks up to 1.7 m outside it. ----
const AREA = { x0: 55, x1: 73, z0: 10.5, z1: 16.5 }
const FLOOR_Y = 0
const START = Vector3.create(64, 0, 13.5)

// ---- Sizes and speeds ----
const CUBE_SIZE = 1.25 // metres
const PENGUIN_SCALE = 1
const GAP = 0.6 // from the cube's face to the penguin's centre while pushing (its belly reaches 0.66 m forward)
const WALK_GAP = 1.05 // from the cube's face while walking round it (the flippers reach 0.93 m out)
const WALK_SPEED = 1.3 // m/s
const PUSH_SPEED = 0.75 // m/s
const TURN_SPEED = 300 // degrees/s
const PUSH_MIN = 1.5 // metres per push
const PUSH_MAX = 5
const BUBBLE_HEIGHT = 1.75 // above the floor
const BUBBLE_SIZE = 1.1

// ---- How the penguin makes up its mind (weights, need not add up to 1) ----
const PLAN_WEIGHTS = {
  thinkThenGo: 3, // thinks where it stands, then walks to the new side and pushes
  goThenThink: 2.5, // walks to the new side, thinks there, then pushes
  lapThenThink: 1.5, // waddles all the way round the cube, thinks, then pushes
  justGo: 2.5 // no thinking at all
}
const THINK_TIME: [number, number] = [1.4, 3.2]
const SECOND_THOUGHT = 0.35 // chance that a think shows a second bubble ("..." then "?")
const REST_TIME: [number, number] = [0.3, 1.4] // pause after a push

// ---- Getting in its way ----
const BLOCK_REACH = 1.7 // metres in front of the cube that count as "in the way"
const BLOCK_SIDE = 0.55 // extra width either side of the cube
const BUMP_DIST = 0.9 // walking into the player also counts
const ANGRY_MIN = 1.6 // seconds it stays cross even if the player moves straight away
const ANGRY_SWAP = 1.3 // seconds between angry bubbles / chatter
const GIVE_UP = 9 // seconds of being blocked before it picks another direction

type Mode = 'rest' | 'walk' | 'think' | 'push' | 'angry'
type Step = { kind: 'walk'; path: Vector3[] } | { kind: 'think' } | { kind: 'push' }

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]
const DIRS = [Vector3.create(1, 0, 0), Vector3.create(0, 0, 1), Vector3.create(-1, 0, 0), Vector3.create(0, 0, -1)]
const OFF = CUBE_SIZE / 2 + GAP // penguin centre to cube centre while pushing
const RING = CUBE_SIZE / 2 + WALK_GAP // penguin centre to cube centre while walking round it

const st = {
  penguin: 0 as Entity,
  cube: 0 as Entity,
  bubble: 0 as Entity,
  cubePos: Vector3.clone(START),
  pos: Vector3.create(START.x, FLOOR_Y, START.z - OFF),
  yaw: 0,
  yawTarget: 0,
  mode: 'rest' as Mode,
  timer: 0.8,
  plan: [] as Step[],
  path: [] as Vector3[],
  dir: 1, // index into DIRS of the current/next push
  pushLeft: 0,
  // angry
  angryFor: 0,
  blockedFor: 0,
  swap: 0,
  resume: 'rest' as Mode,
  // bubble
  bubbleShown: null as Bubble | null,
  bubbleAge: 0,
  bubbleOut: false,
  second: null as Bubble | null,
  // looks
  clock: 0,
  dustAt: 0,
  anim: ''
}

/** Live subjects for the lobby tour's close-up, without altering the penguin AI. */
export function lobbyPenguinFrame() {
  return {penguin:Vector3.clone(st.pos),cube:Vector3.clone(st.cubePos)}
}

export function setupLobbyPenguin() {
  st.cube = engine.addEntity()
  Transform.create(st.cube, { position: cubeWorld(), scale: Vector3.create(CUBE_SIZE / 2.7, CUBE_SIZE / 2.7, CUBE_SIZE / 2.7) })
  GltfContainer.create(st.cube, { src: CUBE_MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  const block = engine.addEntity() // solid box, so players cannot walk through the cube
  Transform.create(block, { parent: st.cube, scale: Vector3.create(2.7, 2.7, 2.7) })
  MeshCollider.setBox(block, ColliderLayer.CL_PHYSICS)

  st.penguin = engine.addEntity()
  Transform.create(st.penguin, { position: st.pos, scale: Vector3.create(PENGUIN_SCALE, PENGUIN_SCALE, PENGUIN_SCALE) })
  GltfContainer.create(st.penguin, { src: PENGUIN_MODEL, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  Animator.create(st.penguin, {
    states: [
      { clip: 'Idle', playing: true, loop: true, speed: 1 },
      { clip: 'Jump01', playing: false, loop: true, speed: 1.2 }
    ]
  })
  st.anim = 'Idle'
  AudioSource.create(st.penguin, { audioClipUrl: TALK_SOUND, playing: false, loop: false, global: false, volume: 0.9 })

  st.bubble = engine.addEntity()
  Transform.create(st.bubble, { position: bubbleWorld(), scale: Vector3.Zero() })
  MeshRenderer.setPlane(st.bubble)
  Billboard.create(st.bubble, { billboardMode: BillboardMode.BM_Y })
  setBubbleTexture('question')
  void resolvePlatform().then(() => {
    if (mobile()) setBubbleTexture(st.bubbleShown ?? 'question')
  })

  st.dir = 1 // starts behind the cube, facing +Z
  engine.addSystem(lobbyPenguinSystem, 7, 'sm-lobby-penguin')
}

// ------------------------------------------------------------------ planning

/** Directions the cube can still be pushed a useful distance in. */
function openDirs(): number[] {
  return DIRS.map((_, i) => i).filter((i) => room(i) >= PUSH_MIN)
}

/** How far the cube can travel along DIRS[i] before leaving the play area. */
function room(i: number): number {
  const d = DIRS[i]
  const h = CUBE_SIZE / 2
  if (d.x > 0) return AREA.x1 - h - st.cubePos.x
  if (d.x < 0) return st.cubePos.x - (AREA.x0 + h)
  if (d.z > 0) return AREA.z1 - h - st.cubePos.z
  return st.cubePos.z - (AREA.z0 + h)
}

function weighted<K extends string>(w: Record<K, number>): K {
  const keys = Object.keys(w) as K[]
  let r = Math.random() * keys.reduce((s, k) => s + w[k], 0)
  for (const k of keys) if ((r -= w[k]) <= 0) return k
  return keys[0]
}

/** Decide the next push and how to get there. */
function makePlan(avoid = -1) {
  let options = openDirs().filter((i) => i !== avoid)
  if (!options.length) options = openDirs()
  if (!options.length) options = [0, 1, 2, 3].sort((a, b) => room(b) - room(a)).slice(0, 1)
  // prefer a change of direction now and then, but the same one is allowed
  st.dir = pick(options)
  st.pushLeft = Math.min(rnd(PUSH_MIN, PUSH_MAX), Math.max(0.5, room(st.dir)))

  const lap = weighted(PLAN_WEIGHTS)
  const to = sideAngle(st.dir)
  const route = (full: boolean) => ({ kind: 'walk' as const, path: around(angleOf(st.pos), to, full) })
  if (lap === 'thinkThenGo') st.plan = [{ kind: 'think' }, route(false), { kind: 'push' }]
  else if (lap === 'goThenThink') st.plan = [route(false), { kind: 'think' }, { kind: 'push' }]
  else if (lap === 'lapThenThink') st.plan = [route(true), { kind: 'think' }, { kind: 'push' }]
  else st.plan = [route(false), { kind: 'push' }]
  nextStep()
}

function nextStep() {
  const step = st.plan.shift()
  if (!step) {
    st.mode = 'rest'
    st.timer = rnd(...REST_TIME)
    return
  }
  if (step.kind === 'walk') {
    st.path = step.path
    st.mode = 'walk'
  } else if (step.kind === 'think') {
    st.mode = 'think'
    st.timer = rnd(...THINK_TIME)
    const first = pick(THINK_BUBBLES)
    st.second = Math.random() < SECOND_THOUGHT ? pick(THINK_BUBBLES.filter((b) => b !== first)) : null
    showBubble(first)
    st.yawTarget = st.yaw + pick([-1, 1]) * rnd(25, 55) // looks off to one side while it ponders
  } else {
    st.mode = 'push'
    hideBubble()
  }
}

/** Angle (degrees, around the cube) where the penguin stands to push along DIRS[i]: on the opposite side. */
function sideAngle(i: number): number {
  const d = DIRS[i]
  return norm(Math.atan2(-d.z, -d.x) * (180 / Math.PI))
}
function angleOf(p: Vector3): number {
  return norm(Math.atan2(p.z - st.cubePos.z, p.x - st.cubePos.x) * (180 / Math.PI))
}
const norm = (a: number) => ((a % 360) + 360) % 360

/** Points on a square ring round the cube (corners every 45 degrees), from one angle to another (the short way, or a full lap). */
function around(from: number, to: number, fullLap: boolean): Vector3[] {
  let delta = norm(to - from)
  if (delta > 180) delta -= 360
  const dirSign = Math.sign(delta) || pick([-1, 1])
  if (fullLap) delta = (Math.abs(delta) + 360) * dirSign
  else if (Math.abs(delta) < 1) return [ringPoint(to, OFF)]
  const pts: Vector3[] = []
  const stepDeg = 45
  // first corner-aligned angle past `from`, then every 45 degrees until `to`
  let a = dirSign > 0 ? Math.floor(from / stepDeg + 1e-6) * stepDeg + stepDeg : Math.ceil(from / stepDeg - 1e-6) * stepDeg - stepDeg
  let walked = norm((a - from) * dirSign)
  while (walked < Math.abs(delta) - 1) {
    pts.push(ringPoint(a, RING))
    a += stepDeg * dirSign
    walked += stepDeg
  }
  pts.push(ringPoint(to, RING), ringPoint(to, OFF)) // round the ring, then step in against the cube
  return pts
}

function ringPoint(deg: number, radius: number): Vector3 {
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const k = radius / Math.max(Math.abs(c), Math.abs(s)) // square ring
  return Vector3.create(st.cubePos.x + c * k, FLOOR_Y, st.cubePos.z + s * k)
}

// ------------------------------------------------------------------ the system

function lobbyPenguinSystem(dt: number) {
  if (!session.inLobby) return
  dt = Math.min(dt, 0.1)
  st.clock += dt
  const player = Transform.has(engine.PlayerEntity) ? Transform.get(engine.PlayerEntity).position : null

  if (st.mode !== 'angry' && player && inTheWay(player)) startAngry()

  switch (st.mode) {
    case 'rest':
      st.timer -= dt
      if (st.timer <= 0) makePlan()
      break
    case 'think':
      st.timer -= dt
      if (st.second && st.timer < 1) {
        showBubble(st.second)
        st.second = null
        st.yawTarget -= pick([-1, 1]) * rnd(40, 80)
      }
      if (st.timer <= 0) {
        hideBubble()
        nextStep()
      }
      break
    case 'walk':
      walk(dt)
      break
    case 'push':
      push(dt)
      break
    case 'angry':
      angry(dt, player)
      break
  }

  // turn smoothly towards where it wants to look
  let diff = norm(st.yawTarget - st.yaw)
  if (diff > 180) diff -= 360
  const turn = TURN_SPEED * dt
  st.yaw += Math.abs(diff) <= turn ? diff : Math.sign(diff) * turn

  pose()
  bubbleTick(dt)
}

function walk(dt: number) {
  const target = st.path[0]
  if (!target) return nextStep()
  const dx = target.x - st.pos.x
  const dz = target.z - st.pos.z
  const dist = Math.hypot(dx, dz)
  const stepLen = WALK_SPEED * dt
  st.yawTarget = Math.atan2(dx, dz) * (180 / Math.PI)
  if (dist <= stepLen) {
    st.pos = Vector3.create(target.x, FLOOR_Y, target.z)
    st.path.shift()
    if (!st.path.length) {
      // arrived on the pushing side: face the cube
      const d = DIRS[st.dir]
      st.yawTarget = Math.atan2(d.x, d.z) * (180 / Math.PI)
      nextStep()
    }
  } else {
    st.pos = Vector3.create(st.pos.x + (dx / dist) * stepLen, FLOOR_Y, st.pos.z + (dz / dist) * stepLen)
  }
}

function push(dt: number) {
  const d = DIRS[st.dir]
  st.yawTarget = Math.atan2(d.x, d.z) * (180 / Math.PI)
  // wait until it is actually facing the cube before shoving
  let diff = norm(st.yawTarget - st.yaw)
  if (diff > 180) diff -= 360
  if (Math.abs(diff) > 10) return
  const stepLen = Math.min(PUSH_SPEED * dt, st.pushLeft)
  st.pushLeft -= stepLen
  st.cubePos = Vector3.create(st.cubePos.x + d.x * stepLen, 0, st.cubePos.z + d.z * stepLen)
  st.pos = Vector3.create(st.cubePos.x - d.x * OFF, FLOOR_Y, st.cubePos.z - d.z * OFF)
  Transform.getMutable(st.cube).position = cubeWorld()
  if (st.clock > st.dustAt) {
    st.dustAt = st.clock + 0.35
    dust(st.pos.x, FLOOR_Y + 0.05, st.pos.z, 2)
    dust(st.cubePos.x + d.x * CUBE_SIZE * 0.5, FLOOR_Y + 0.05, st.cubePos.z + d.z * CUBE_SIZE * 0.5, 2)
  }
  if (st.pushLeft <= 0.001) {
    st.mode = 'rest'
    st.timer = rnd(...REST_TIME)
  }
}

/** Is the player standing where the cube is about to go (while pushing), or right in the penguin's path (walking)? */
function inTheWay(p: Vector3): boolean {
  if (Math.abs(p.y - FLOOR_Y) > 2.5) return false
  if (st.mode === 'push') {
    const d = DIRS[st.dir]
    const rx = p.x - st.cubePos.x
    const rz = p.z - st.cubePos.z
    const along = rx * d.x + rz * d.z
    const side = Math.abs(rx * d.z - rz * d.x)
    return along > 0 && along < CUBE_SIZE / 2 + BLOCK_REACH && side < CUBE_SIZE / 2 + BLOCK_SIDE
  }
  if (st.mode === 'walk') {
    // only when the player is ahead of it, not when walking up behind it
    const r = (st.yaw * Math.PI) / 180
    const ahead = (p.x - st.pos.x) * Math.sin(r) + (p.z - st.pos.z) * Math.cos(r)
    return ahead > 0 && Math.hypot(p.x - st.pos.x, p.z - st.pos.z) < BUMP_DIST
  }
  return false
}

function startAngry() {
  st.resume = st.mode
  if (st.mode === 'walk') st.plan.unshift({ kind: 'walk', path: st.path })
  st.mode = 'angry'
  st.angryFor = 0
  st.blockedFor = 0
  st.swap = 0
  st.second = null
  playAnim('Jump01')
}

function angry(dt: number, player: Vector3 | null) {
  st.angryFor += dt
  st.swap -= dt
  // keep checking with the mode it was in when it got cross
  const prev = st.mode
  st.mode = st.resume
  const still = !!player && inTheWay(player)
  st.mode = prev
  if (still) st.blockedFor += dt
  if (player) st.yawTarget = Math.atan2(player.x - st.pos.x, player.z - st.pos.z) * (180 / Math.PI)
  if (st.swap <= 0) {
    st.swap = ANGRY_SWAP
    showBubble(st.bubbleShown === 'grawlix' ? 'shoo' : st.bubbleShown === 'shoo' ? 'grawlix' : pick(ANGRY_BUBBLES))
    talk()
  }
  if (st.blockedFor > GIVE_UP) {
    // fine, have it your way: go push somewhere else
    calmDown()
    st.plan = []
    makePlan(st.dir)
    return
  }
  if (!still && st.angryFor > ANGRY_MIN) {
    calmDown()
    if (st.resume === 'push') {
      st.mode = 'push'
    } else nextStep()
  }
}

function calmDown() {
  hideBubble()
  playAnim('Idle')
}

function talk() {
  if (sfx.muted || sfx.volume <= 0) return
  AudioSource.getMutable(st.penguin).volume = 0.9 * sfx.volume
  AudioSource.playSound(st.penguin, TALK_SOUND)
}

// ------------------------------------------------------------------ looks

function playAnim(clip: string) {
  if (st.anim === clip) return
  st.anim = clip
  Animator.playSingleAnimation(st.penguin, clip, true)
}

/** Waddle while moving, lean into the cube while pushing, shake while cross. */
function pose() {
  const t = Transform.getMutable(st.penguin)
  let roll = 0
  let pitch = 0
  let bob = 0
  if (st.mode === 'walk') {
    roll = Math.sin(st.clock * 11) * 8
    bob = Math.abs(Math.sin(st.clock * 11)) * 0.05
  } else if (st.mode === 'push') {
    roll = Math.sin(st.clock * 8) * 5
    pitch = 14
  } else if (st.mode === 'angry') {
    roll = Math.sin(st.clock * 30) * 6
  } else if (st.mode === 'think') {
    roll = Math.sin(st.clock * 2) * 4 // head tilt
  }
  t.position = Vector3.create(st.pos.x, FLOOR_Y + bob, st.pos.z)
  t.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, st.yaw, 0), Quaternion.fromEulerDegrees(pitch, 0, roll))
}

const cubeWorld = () => Vector3.create(st.cubePos.x, FLOOR_Y + CUBE_SIZE / 2, st.cubePos.z)
const bubbleWorld = () => Vector3.create(st.pos.x, FLOOR_Y + BUBBLE_HEIGHT * PENGUIN_SCALE, st.pos.z)

function setBubbleTexture(b: Bubble) {
  Material.createOrReplace(st.bubble, lobbyCutout(BUBBLES[b], 0.5))
}

function showBubble(b: Bubble) {
  if (st.bubbleShown !== b) setBubbleTexture(b)
  st.bubbleShown = b
  st.bubbleAge = 0
  st.bubbleOut = false
}

function hideBubble() {
  if (!st.bubbleShown) return
  st.bubbleOut = true
  st.bubbleAge = 0
}

/** Pops in with a little overshoot, bobs gently, shrinks away when hidden. */
function bubbleTick(dt: number) {
  const t = Transform.getMutable(st.bubble)
  st.bubbleAge += dt
  let s = 0
  if (st.bubbleShown && !st.bubbleOut) {
    const k = Math.min(1, st.bubbleAge / 0.22)
    s = k < 1 ? k * 1.15 : 1 + Math.sin(st.clock * 3) * 0.03
  } else if (st.bubbleShown && st.bubbleOut) {
    s = Math.max(0, 1 - st.bubbleAge / 0.15)
    if (s === 0) st.bubbleShown = null
  }
  const size = BUBBLE_SIZE * s
  t.scale = Vector3.create(size, size, size)
  const p = bubbleWorld()
  t.position = Vector3.create(p.x, p.y + size * 0.5, p.z)
}
