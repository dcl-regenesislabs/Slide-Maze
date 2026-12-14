// A short, subtle camera shake (a block slamming into something). The SDK gives no direct hold on the player's camera, so
// for a few tenths of a second a virtual camera takes its place: it starts exactly where the player's camera is, jitters
// around that pose with a fast-decaying wobble, and hands back with no blend. Skipped whenever another virtual camera is
// in charge (the top-down view, the tutorial's cinematics), so it never fights them.

import { engine, Entity, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { isUnityDesktop } from '../hud/platform'

const DURATION_S = 0.28
const MOVE = 0.07 // metres at full strength
const TILT = 0.8 // degrees of roll/pitch at full strength
const FREQ = 38 // wobbles per second (fast and fine, not a sway)
const FAR = 26 // metres from the camera beyond which an impact does not shake it

let cam: Entity | null = null
let base: { position: Vector3; rotation: Quaternion } | null = null
let t = 0
let amp = 0
let seed = 0

/** Shake the camera, `strength` 0..1, fading with the impact's distance from the camera when `at` is given. */
export function cameraShake(strength: number, at?: Vector3) {
  // Avoid the abrupt switch to a temporary impact camera on Unity desktop (#80).
  if (isUnityDesktop()) return
  const view = Transform.getOrNull(engine.CameraEntity)
  if (view === null) return
  if (at) {
    const d = Vector3.distance(view.position, at)
    if (d > FAR) return
    strength *= 1 - (d / FAR) * 0.7
  }
  // another virtual camera (top-down, cinematics) is in charge: leave it alone
  const main = MainCamera.getOrNull(engine.CameraEntity)
  if (main?.virtualCameraEntity !== undefined && main.virtualCameraEntity !== cam) return
  if (cam !== null) {
    // already shaking: just hit harder, around the same pose
    amp = Math.max(amp * (1 - t / DURATION_S), strength)
    t = 0
    return
  }
  base = { position: view.position, rotation: view.rotation }
  amp = strength
  t = 0
  seed = Math.random() * 100
  cam = engine.addEntity()
  Transform.create(cam, { position: base.position, rotation: base.rotation })
  VirtualCamera.create(cam, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) } })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: cam })
}

function shakeSystem(dt: number) {
  if (cam === null || base === null) return
  const main = MainCamera.getMutableOrNull(engine.CameraEntity)
  t += dt
  if (t >= DURATION_S || main === null || main.virtualCameraEntity !== cam) {
    // done (or someone else took the camera meanwhile): hand it back
    if (main && main.virtualCameraEntity === cam) main.virtualCameraEntity = undefined
    engine.removeEntity(cam)
    cam = null
    base = null
    return
  }
  const k = amp * Math.pow(1 - t / DURATION_S, 2) // fast decay
  const w = (t + seed) * FREQ * Math.PI * 2
  // two detuned sines per axis: a jitter rather than a regular wobble
  const nx = Math.sin(w) * 0.6 + Math.sin(w * 1.73 + 1.3) * 0.4
  const ny = Math.sin(w * 1.21 + 2.1) * 0.6 + Math.sin(w * 2.07 + 0.4) * 0.4
  const nr = Math.sin(w * 0.91 + 3.3) * 0.7 + Math.sin(w * 1.57) * 0.3
  const right = Vector3.rotate(Vector3.Right(), base.rotation)
  const up = Vector3.rotate(Vector3.Up(), base.rotation)
  const tr = Transform.getMutable(cam)
  tr.position = Vector3.add(base.position, Vector3.add(Vector3.scale(right, nx * MOVE * k), Vector3.scale(up, ny * MOVE * k)))
  tr.rotation = Quaternion.multiply(base.rotation, Quaternion.fromEulerDegrees(ny * TILT * 0.5 * k, 0, nr * TILT * k))
}

export function setupCameraShake() {
  engine.addSystem(shakeSystem, undefined, 'sm-camera-shake')
}
