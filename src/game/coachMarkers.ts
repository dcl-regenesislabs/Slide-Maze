// The level 1 coach's markers (game/intro.ts drives them): bouncing amber arrows that point down at what to look at,
// and a puddle of meltwater on the spot to stand on. Plain primitives with no colliders, created on first use.

import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

const AMBER = Color4.create(1, 0.78, 0.22, 1)
const AMBER_GLOW = Color3.create(1, 0.7, 0.15)
const RING_GLOW = Color3.create(0.3, 0.85, 1)

const arrows: Entity[] = []
let ring: Entity | null = null

function makeArrow(): Entity {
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
  return root
}

/** Show arrow i pointing down at `tip` (null hides it). */
export function placeArrow(i: number, tip: Vector3 | null, size = 1) {
  while (arrows.length <= i) arrows.push(makeArrow())
  const tr = Transform.getMutable(arrows[i])
  if (tip === null) {
    tr.scale = Vector3.Zero()
    return
  }
  const t = Date.now() / 1000
  tr.position = Vector3.create(tip.x, tip.y + Math.abs(Math.sin(t * 3 + i)) * 0.6 * size, tip.z)
  tr.rotation = Quaternion.fromEulerDegrees(0, (t * 60) % 360, 0)
  tr.scale = Vector3.create(size, size, size)
}

// The spot to stand on: a little puddle of meltwater on the ice, with ripples spreading over it now and then.
const PUDDLE_TEX = 'assets/images/coach/puddle.png'
const RIPPLE_TEX = 'assets/images/coach/ripple.png'
const RIPPLES = 2
const RIPPLE_S = 1.8 // seconds for a ripple to spread out and fade
const FLAT = Quaternion.fromEulerDegrees(90, 0, 0) // planes stand up along +Z: lay them on the floor

let ripples: Entity[] = []

function flatPlane(tex: string, glow: number, alpha: number): Entity {
  const e = engine.addEntity()
  Transform.create(e, { rotation: FLAT, scale: Vector3.Zero() })
  MeshRenderer.setPlane(e)
  const texture = Material.Texture.Common({ src: tex })
  Material.setPbrMaterial(e, {
    texture,
    emissiveTexture: texture,
    albedoColor: Color4.create(1, 1, 1, alpha),
    emissiveColor: RING_GLOW,
    emissiveIntensity: glow,
    roughness: 0.15,
    metallic: 0,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
  return e
}

/** Show the puddle on the floor at `at` (its surface), `size` metres across (null hides it). */
export function placeRing(at: Vector3 | null, size = 2.5) {
  if (ring === null) {
    ring = flatPlane(PUDDLE_TEX, 0.7, 1)
    ripples = Array.from({ length: RIPPLES }, () => flatPlane(RIPPLE_TEX, 1.2, 1))
  }
  const tr = Transform.getMutable(ring)
  if (at === null) {
    tr.scale = Vector3.Zero()
    for (const r of ripples) Transform.getMutable(r).scale = Vector3.Zero()
    return
  }
  const t = Date.now() / 1000
  // it shimmers a touch, never pulses much: a puddle, not a beacon
  const k = size * (1 + Math.sin(t * 2.2) * 0.025)
  tr.position = Vector3.create(at.x, at.y + 0.02, at.z)
  tr.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, 25, 0), FLAT)
  tr.scale = Vector3.create(k, k, 1)
  ripples.forEach((r, i) => {
    const p = ((t / RIPPLE_S + i / RIPPLES) % 1 + 1) % 1 // 0..1 through this ripple
    const rt = Transform.getMutable(r)
    const rk = size * (0.15 + p * 0.75)
    rt.position = Vector3.create(at.x, at.y + 0.03, at.z)
    rt.scale = Vector3.create(rk, rk, 1)
    const m = Material.getMutableOrNull(r)
    if (m?.material?.$case === 'pbr') m.material.pbr.albedoColor = Color4.create(1, 1, 1, (1 - p) * 0.8)
  })
}

export function hideMarkers() {
  for (let i = 0; i < arrows.length; i++) placeArrow(i, null)
  placeRing(null)
}
