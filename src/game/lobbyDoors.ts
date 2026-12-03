// The three lobby doors, placed in the scene with the Creator Hub (ExitDoor.glb entities). They start shut and dark. When the
// player comes close the runes light up and the doors swing open; walk away and they close and go dark again. Walking into
// the open doorway does the door's job:
//   Levels           -> the first unfinished level (regular play)
//   Community levels -> public level selector
//   Editor           -> the level editor (editor.ts)
//
// Finding the doors: by entity name, matching the current lobby signage.
// Otherwise use the three ground-level ExitDoor.glb entities, west to east: editor, levels, community.
// The doors' own placement and
// turn are never touched here, so they can be moved freely in the Hub: code only reads their transform.

import { Animator, ColliderLayer, engine, Entity, GltfContainer, MeshCollider, Transform, TriggerArea, triggerAreaEventsSystem } from '@dcl/sdk/ecs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { exitGlow } from './doorGlow'
import { openEditor } from './editor'
import { openCommunitySelector } from './communitySelector'
import { LOBBY_CENTRE } from './lobby'
import { EDITOR_ENABLED, progress, session } from './session'
import { loadLevel } from './world'
import { beginPortalTransition, portalTransition } from './portalTransition'

const DOOR_MODEL = 'assets/models/ExitDoor.glb'
const OPEN_DIST = 6 // metres from the door at which it wakes up
const CLOSE_DIST = 8.5 // metres at which it goes back to sleep (further out than OPEN_DIST, so it does not flicker at the edge)
const GLOW_ON = 1.6
const GLOW_TIME = 0.6 // seconds for the runes to light up (and to go dark again)
const OPEN_TIME = 1 // length of the DoorOpen clip in ExitDoor.glb

export type Role = 'levels' | 'community' | 'editor'
// Confirmed against main.composite: each entity is under its matching sign.
const NAMES: Record<Role, string> = { levels: 'Door Levels', community: 'Door Community Levels', editor: 'Door Editor' }
/** Which doors work. The others are kept as scenery: shut, dark and blocking. */
const ENABLED: Record<Role, boolean> = { levels: true, community: true, editor: EDITOR_ENABLED }

interface LobbyDoor {
  role: Role
  entity: Entity
  gate: Entity // invisible collider that keeps the shut doors shut (the leaves move, a model collider would not)
  zone: Entity // the doorway: walking into it with the doors open triggers the door's action
  glow: number // 0..1
  open: number // 0 = shut, 1 = fully open
  inside: boolean // local player occupies the doorway
  used: boolean // re-arm only after leaving the doorway
  want: boolean // the player is close
  forced: boolean // held open whoever is near (the first-visit welcome opens the Levels door for the player, see intro.ts)
  inward: Vector3 // horizontal, from the door towards the lobby
}

const doors: LobbyDoor[] = []

const actions: Record<Role, () => void | Promise<unknown>> = {
  levels: () => {
    const next = progress.findIndex((level) => !level.done)
    return loadLevel(next < 0 ? 0 : next)
  },
  community: openCommunitySelector,
  editor: () => openEditor()
}

function findDoors(): [Role, Entity][] {
  const named = (Object.keys(NAMES) as Role[]).map((r) => [r, engine.getEntityOrNullByName(NAMES[r])] as const)
  // any named door counts (one deleted in the Hub must not shuffle the others' roles)
  if (named.some(([, e]) => e)) return named.filter(([, e]) => e).map(([r, e]) => [r, e as Entity])
  // fall back: every ground-level ExitDoor in the scene, west to east
  const found: { e: Entity; x: number }[] = []
  for (const [e, gltf] of engine.getEntitiesWith(GltfContainer, Transform)) {
    const t = Transform.get(e)
    if (gltf.src === DOOR_MODEL && t.position.y < 2) found.push({ e, x: t.position.x })
  }
  found.sort((a, b) => a.x - b.x)
  const roles: Role[] = ['editor', 'levels', 'community'] // west to east, as the signs above them say
  return found.slice(0, 3).map((f, i) => [roles[i], f.e])
}

/** Where a named lobby door stands and which direction faces the lobby. */
export function lobbyDoorFrame(role:Role): { pos: Vector3; inward: Vector3 } | null {
  const door = doors.find((d) => d.role === role)
  return door && Transform.has(door.entity) ? { pos: Transform.get(door.entity).position, inward: door.inward } : null
}

export const levelsDoorFrame=()=>lobbyDoorFrame('levels')
export const levelsDoorIsOpen=()=>doors.some(d=>d.role==='levels'&&d.open>=1)

/** Light up and open the Levels door whoever is near (true), or hand it back to the player's distance (false). */
export function holdLevelsDoorOpen(on: boolean) {
  const door = doors.find((d) => d.role === 'levels')
  if (door) door.forced = on
}

export function setupLobbyDoors() {
  for (const [role, entity] of findDoors()) {
    const t = Transform.get(entity)
    if (!ENABLED[role]) {
      shutForGood(entity, t)
      continue
    }
    // which way the door looks (+Z of the model) and which side of it the lobby is on; the doorway is on the other side
    const front = Vector3.rotate(Vector3.create(0, 0, 1), t.rotation)
    const toRoom = Vector3.subtract(LOBBY_CENTRE, t.position)
    const inward = Vector3.scale(front, Math.sign(front.x * toRoom.x + front.z * toRoom.z) || 1)

    exitGlow(entity, 0) // dark until someone comes close
    // held on the first frame (closed) with speed 0: an Animator that is not playing can show the open pose
    Animator.createOrReplace(entity, { states: [{ clip: 'DoorOpen', playing: true, loop: false, speed: 0, shouldReset: true }] })

    const gate = engine.addEntity()
    Transform.create(gate, { position: Vector3.create(t.position.x, t.position.y + 2.75, t.position.z), rotation: t.rotation, scale: Vector3.create(3, 5.5, 0.6) })
    MeshCollider.setBox(gate, ColliderLayer.CL_PHYSICS)

    // The doorway: from just in front of the door to just behind it. Not further behind: the Editor door stands against
    // the lobby wall, which starts right at its back, so a zone past the door could never be reached there.
    const zone = engine.addEntity()
    Transform.create(zone, {
      position: Vector3.create(t.position.x + inward.x * 0.3, t.position.y + 1.5, t.position.z + inward.z * 0.3),
      rotation: t.rotation,
      scale: Vector3.create(2.4, 3, 1.6)
    })
    TriggerArea.setBox(zone, ColliderLayer.CL_PLAYER)

    const flat = Vector3.normalize(Vector3.create(inward.x, 0, inward.z))
    const door: LobbyDoor = { role, entity, gate, zone, glow: 0, open: 0, want: false, inside: false, used: false, forced: false, inward: flat }
    triggerAreaEventsSystem.onTriggerEnter(zone, (result) => {
      if (result.trigger?.entity !== engine.PlayerEntity) return
      door.inside = true
    })
    triggerAreaEventsSystem.onTriggerExit(zone, (result) => {
      if (result.trigger?.entity !== engine.PlayerEntity) return
      door.inside = false
      door.used = false
    })
    doors.push(door)
  }
  engine.addSystem(lobbyDoorSystem, 6, 'sm-lobby-doors')
}

/** A door that is out of use: dark, held shut on the clip's first frame, with a solid gate in its doorway. */
function shutForGood(entity: Entity, t: { position: Vector3; rotation: Quaternion }) {
  exitGlow(entity, 0)
  Animator.createOrReplace(entity, { states: [{ clip: 'DoorOpen', playing: true, loop: false, speed: 0, shouldReset: true }] })
  const gate = engine.addEntity()
  Transform.create(gate, { position: Vector3.create(t.position.x, t.position.y + 2.75, t.position.z), rotation: t.rotation, scale: Vector3.create(3, 5.5, 0.6) })
  MeshCollider.setBox(gate, ColliderLayer.CL_PHYSICS)
}

function lobbyDoorSystem(dt: number) {
  if (!Transform.has(engine.PlayerEntity)) return
  const p = Transform.get(engine.PlayerEntity).position
  for (const d of doors) {
    const dp = Transform.get(d.entity).position
    const dist = Math.hypot(p.x - dp.x, p.z - dp.z)
    if (session.inLobby) {
      if (d.forced || dist < OPEN_DIST) d.want = true
      else if (dist > CLOSE_DIST) d.want = false
    } else d.want = false

    // runes light up first, then the doors open; on the way out the doors close first, then the runes go dark
    const before = d.open
    if (d.want) {
      if (d.glow < 1) d.glow = Math.min(1, d.glow + dt / GLOW_TIME)
      if (d.glow >= 1) d.open = Math.min(1, d.open + dt / OPEN_TIME)
    } else {
      if (d.open > 0) d.open = Math.max(0, d.open - dt / OPEN_TIME)
      else if (d.glow > 0) d.glow = Math.max(0, d.glow - dt / GLOW_TIME)
    }
    if (d.open !== before || (d.want && d.glow < 1) || (!d.want && d.open === 0 && d.glow > 0)) exitGlow(d.entity, GLOW_ON * d.glow)

    if (d.open > before && before === 0) {
      const st = Animator.getMutable(d.entity).states[0]
      st.playing = true
      st.speed = 1
      st.shouldReset = true
    } else if (d.open < before && (before === 1 || (Animator.get(d.entity).states[0]?.speed ?? 0) > 0)) {
      const st = Animator.getMutable(d.entity).states[0]
      st.playing = true
      st.speed = -1 // the clip plays backwards
      st.shouldReset = false
    }
    if (session.inLobby && !session.communityOpen && !session.lobbyTour && d.inside && !d.used && d.open >= 1 && !portalTransition.active) {
      d.used = true
      beginPortalTransition(actions[d.role])
    }
    // the doorway is passable once the leaves are well apart
    const blocked = MeshCollider.has(d.gate)
    if (d.open >= 0.5 && blocked) MeshCollider.deleteFrom(d.gate)
    else if (d.open < 0.5 && !blocked) MeshCollider.setBox(d.gate, ColliderLayer.CL_PHYSICS)
  }
}
