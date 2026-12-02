// The level 1 coach's markers (game/intro.ts drives them): bouncing amber arrows that point down at what to look at,
// and a glowing cyan ring on the tile to stand on. Plain primitives with no colliders, created on first use.

import { engine, Entity, Material, MaterialTransparencyMode, MeshRenderer, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'

const AMBER = Color4.create(1, 0.78, 0.22, 1)
const AMBER_GLOW = Color3.create(1, 0.7, 0.15)
const RING = Color4.create(0.35, 0.9, 1, 0.55)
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

/** Show the ring on the floor at `at` (null hides it). */
export function placeRing(at: Vector3 | null) {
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

export function hideMarkers() {
  for (let i = 0; i < arrows.length; i++) placeArrow(i, null)
  placeRing(null)
}
