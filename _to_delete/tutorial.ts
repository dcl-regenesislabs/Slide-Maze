// The guided first visit: a big arrow leads the player from the lobby to the LEVELS door, then walks them through
// level 1 ("First Slide") one push at a time. Each step names one thing to do and waits for the player to do it:
// a glowing ring marks where to stand and an arrow marks the block; the next push comes from the same solver as the
// hint, so a push that goes somewhere unplanned is simply followed by a new ring. Halfway it points at the top-down
// view. It ends when level 1 is finished (or skipped) and the server remembers it (levelStore.ts markTutorialSeen).
//
// The HUD strip that shows `guide.text` lives in hud/tutorialStrip.tsx. Replay the "How to play" panel from Options.

import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { markTutorialSeen } from './levelStore'
import { levelsDoorPosition } from './lobbyDoors'
import { editor, session } from './session'
import { avatarTile, levelGen, planNextPush, playView, PushPlan, topDownView, tutorialPoints } from './world'
import { mobile } from '../hud/platform'

export type GuideStep = 'off' | 'lobby' | 'goal' | 'stand' | 'push' | 'slid' | 'topdown' | 'topdownOn' | 'exit' | 'paused'

/** What the HUD strip reads. `chapter` counts 1..CHAPTERS for the progress dots. */
export const guide = {
  active: false,
  step: 'off' as GuideStep,
  text: '',
  chapter: 0,
  /** point the HUD's bouncing arrow at the Options button */
  pointOptions: false
}
export const CHAPTERS = 5

/** Testing: run the guided tutorial on every visit, even for a player the server says has seen it. Keep false when shipping. */
export const GUIDE_EVERY_VISIT = false

const GOAL_S = 5.5 // how long the goal line stays before the first ring appears
const SLID_S = 3.2
const TOPDOWN_WAIT_S = 14 // the top-down tip gives up after this long
const TOPDOWN_ON_S = 8

let age = 0
let lastGen = -1
let lastMoves = -1
let plan: PushPlan | null = null
let introShown = false
let tipDone = false

/** Start the guided tutorial (first visit, decided in hud/index.ts). */
export function startGuide() {
  if (guide.active) return
  guide.active = true
  setStep(session.inLobby ? 'lobby' : 'paused')
}

/** Stop it; `seen` tells the server it never has to run again for this player. */
export function stopGuide(seen: boolean) {
  guide.active = false
  guide.step = 'off'
  guide.text = ''
  guide.pointOptions = false
  hideAll()
  if (seen) markTutorialSeen()
}

function setStep(step: GuideStep) {
  if (guide.step === step) return
  guide.step = step
  age = 0
}

function textFor(step: GuideStep): { text: string; chapter: number } {
  const phone = mobile()
  switch (step) {
    case 'lobby':
      return { text: 'Welcome to Slide Maze! Walk through the LEVELS door to start.', chapter: 1 }
    case 'goal':
      return { text: 'Push the orange block onto the yellow plate, in as few pushes as you can.', chapter: 2 }
    case 'stand':
      return topDownView.on
        ? { text: 'Tap the glowing block, then the arrow that points away from the ring.', chapter: 3 }
        : { text: 'Step onto the glowing ring next to the block.', chapter: 3 }
    case 'push':
      return phone
        ? { text: 'Now tap the cube button to push the block!', chapter: 3 }
        : { text: 'Now press E to push the block!', chapter: 3 }
    case 'slid':
      return { text: 'Blocks slide until something stops them. Plan where they will stop!', chapter: 3 }
    case 'topdown':
      return { text: 'Tip: open Options > Top-down view to see the whole maze from above.', chapter: 4 }
    case 'topdownOn':
      return { text: 'From up here you see everything. Tap a block, then an arrow to push. Back to 3D: Options > 3D view.', chapter: 4 }
    case 'exit':
      return { text: 'The plate is covered and the exit is open. Walk through the door!', chapter: 5 }
    default:
      return { text: '', chapter: 0 }
  }
}

// ---------------------------------------------------------------- the step machine

function guideSystem(dt: number) {
  if (!guide.active) return
  age += dt
  if (editor.open) {
    setStep('paused')
  } else if (session.inLobby) {
    setStep('lobby')
  } else if (session.levelIndex !== 0) {
    setStep('paused') // another level: wait for the player to come back to the lobby or level 1
  } else {
    levelOne()
  }
  if (!guide.active) return
  const t = textFor(guide.step)
  guide.text = t.text
  guide.chapter = t.chapter
  guide.pointOptions = guide.step === 'topdown'
  drawMarkers()
}

function levelOne() {
  if (levelGen !== lastGen) {
    // a fresh load or a restart of level 1
    lastGen = levelGen
    lastMoves = -1
    plan = null
    setStep(introShown ? 'stand' : 'goal')
    introShown = true
  }
  if (session.solved) {
    stopGuide(true)
    return
  }
  if (session.moves !== lastMoves) {
    const pushed = lastMoves >= 0 && session.moves > lastMoves
    lastMoves = session.moves
    plan = null // the blocks moved: ask the solver again
    if (pushed && !tipDone) setStep('slid')
  }
  if (session.unlocked) {
    setStep('exit')
    return
  }
  if (session.stuck) {
    setStep('paused') // the Stuck panel says it and offers Restart
    return
  }
  switch (guide.step) {
    case 'goal':
      if (age > GOAL_S) setStep('stand')
      return
    case 'slid':
      if (age > SLID_S) setStep(tipDone ? 'stand' : 'topdown')
      return
    case 'topdown':
      if (topDownView.on) setStep('topdownOn')
      else if (age > TOPDOWN_WAIT_S) {
        tipDone = true
        setStep('stand')
      }
      return
    case 'topdownOn':
      tipDone = true
      if (!topDownView.on || age > TOPDOWN_ON_S) setStep('stand')
      return
  }
  // stand / push (and the way back from a pause or the exit). While a block slides or settles the level's state is not
  // final yet: no ring until it is, then ask the solver.
  if (playView()?.busy ?? true) {
    plan = null
    return
  }
  if (plan === null) plan = planNextPush()
  if (plan.kind !== 'push') {
    setStep('stand')
    return
  }
  const here = topDownView.on ? null : avatarTile()
  const onRing = here !== null && here.x === plan.stand.x && here.y === plan.stand.y
  setStep(onRing ? 'push' : 'stand')
}

// ---------------------------------------------------------------- the markers

const AMBER = Color4.create(1, 0.78, 0.22, 1)
const AMBER_GLOW = Color3.create(1, 0.7, 0.15)
const RING = Color4.create(0.35, 0.9, 1, 0.55)
const RING_GLOW = Color3.create(0.3, 0.85, 1)

interface Arrow {
  root: Entity
}

const arrows: Arrow[] = []
let ring: Entity | null = null

function makeArrow(): Arrow {
  const root = engine.addEntity()
  Transform.create(root, { scale: Vector3.Zero() })
  const glow = { albedoColor: AMBER, emissiveColor: AMBER_GLOW, emissiveIntensity: 1.8, roughness: 0.4, metallic: 0 }
  const shaft = engine.addEntity()
  Transform.create(shaft, { parent: root, position: Vector3.create(0, 1.35, 0), scale: Vector3.create(0.32, 1.1, 0.32) })
  MeshRenderer.setCylinder(shaft)
  Material.setPbrMaterial(shaft, glow)
  const head = engine.addEntity()
  // a cone with its tip down: radius 0 at the bottom, full at the top
  Transform.create(head, { parent: root, position: Vector3.create(0, 0.4, 0), scale: Vector3.create(1.1, 0.8, 1.1) })
  MeshRenderer.setCylinder(head, 0, 0.5)
  Material.setPbrMaterial(head, glow)
  return { root }
}

function arrow(i: number): Arrow {
  while (arrows.length <= i) arrows.push(makeArrow())
  return arrows[i]
}

/** Show arrow i pointing down at `tip` (null hides it). */
function placeArrow(i: number, tip: Vector3 | null, size = 1) {
  const a = arrow(i)
  const tr = Transform.getMutable(a.root)
  if (tip === null) {
    tr.scale = Vector3.Zero()
    return
  }
  const t = Date.now() / 1000
  tr.position = Vector3.create(tip.x, tip.y + Math.abs(Math.sin(t * 3 + i)) * 0.6 * size, tip.z)
  tr.rotation = Quaternion.fromEulerDegrees(0, (t * 60) % 360, 0)
  tr.scale = Vector3.create(size, size, size)
}

function placeRing(at: Vector3 | null) {
  if (ring === null) {
    ring = engine.addEntity()
    Transform.create(ring, { scale: Vector3.Zero() })
    MeshRenderer.setCylinder(ring)
    Material.setPbrMaterial(ring, {
      albedoColor: RING,
      emissiveColor: RING_GLOW,
      emissiveIntensity: 1.6,
      roughness: 1,
      metallic: 0,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
    })
  }
  const tr = Transform.getMutable(ring)
  if (at === null) {
    tr.scale = Vector3.Zero()
    return
  }
  const k = 2.5 + Math.sin((Date.now() / 1000) * 5) * 0.2
  tr.position = at
  tr.scale = Vector3.create(k, 0.05, k)
}

function hideAll() {
  for (let i = 0; i < arrows.length; i++) placeArrow(i, null)
  placeRing(null)
}

function drawMarkers() {
  const lift = (p: Vector3 | null, up: number) => (p === null ? null : Vector3.create(p.x, p.y + up, p.z))
  let a0: Vector3 | null = null
  let a0size = 1
  let a1: Vector3 | null = null
  let ringAt: Vector3 | null = null
  const pts = tutorialPoints()
  switch (guide.step) {
    case 'lobby':
      a0 = lift(levelsDoorPosition(), 7)
      a0size = 1.8
      break
    case 'goal':
      if (pts !== null) {
        a0 = lift(pts.blockTop(0), 0.8)
        a1 = lift(pts.plates[0] ?? null, 1.2)
      }
      break
    case 'stand':
    case 'push':
      if (pts !== null && plan !== null && plan.kind === 'push') {
        a0 = lift(pts.blockTop(plan.blockIndex), 0.8)
        ringAt = pts.stand(plan.stand)
      }
      break
    case 'exit':
      if (pts !== null && pts.door !== null) {
        a0 = lift(pts.door, 6.5)
        a0size = 1.5
      }
      break
  }
  placeArrow(0, a0, a0size)
  placeArrow(1, a1)
  placeRing(ringAt)
}

export function setupGuide() {
  engine.addSystem(guideSystem, undefined, 'slide-maze-guide')
}

