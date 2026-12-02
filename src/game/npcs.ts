// Lobby NPCs, placed in the scene with the Creator Hub (GLBs under assets/models/NPCS/, grouped under "NPCs").
// Click one and its dialogue opens (see dialogue.ts / hud/dialogue.tsx). When it opens the NPC crossfades into its talk clip,
// plays it ONCE, and crossfades back to its idle loop (even if the dialogue is still open). (Both clips run at once and only
// their weights change, so the pose blends instead of snapping.)
//
// Who they are, their clip names and their lines live in npcData.ts. NPCs are found by entity name, the same way the lobby
// doors are, and their placement is never touched here, so they can be moved freely in the Hub. An NPC without a talk clip
// (Bram, for now) still opens its dialogue and just stays idle.

import { Animator, ColliderLayer, engine, Entity, InputAction, MeshCollider, PointerEvents, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { closeDialogue, dialogue, npcGate, npcTalkPoke, openDialogue } from './dialogue'
import { leaderboard } from './session'
import { NPC_PROFILES, NpcProfile } from './npcData'
import { onLanguageChanged, t } from '../i18n'

// The GLBs have no collider meshes: an invisible box answers the pointer (generous, easy to click) and a thin cylinder
// blocks walking.
const HIT_SIZE = Vector3.create(1.2, 2, 1.2)
const HIT_CENTRE_Y = 1
const BODY_RADIUS = 0.35 // metres: the solid part players bump into
const BODY_HEIGHT = 1.8
const CLICK_DIST = 8 // metres
const WALK_AWAY_DIST = 11 // metres: walking this far from the NPC closes its dialogue
const FADE = 0.25 // seconds to blend between idle and talk, both on the way in and on the way out

interface Npc {
  profile: NpcProfile
  entity: Entity
  blend: number // 0 = all idle, 1 = all talk
  inDialogue: boolean
  talkStart: number // Date.now() when the current talk clip started
  visits: number // conversations started so far: picks the next one from `talks`
  body: Entity | null // the cylinder that blocks walking
}

const npcs: Npc[] = []

/** Solid (blocks walking) or not: the first-visit tutorial (intro.ts) turns Juno's body off while she skates past players. */
export function setNpcSolid(id: string, solid: boolean) {
  const npc = npcs.find((n) => n.profile.id === id)
  if (!npc || npc.body === null) return
  if (solid) MeshCollider.setCylinder(npc.body, 0.5, 0.5, ColliderLayer.CL_PHYSICS)
  else MeshCollider.deleteFrom(npc.body)
}

export function setupNpcs() {
  let tries = 0

  engine.addSystem((dt) => {
    // The Hub entities may not exist on the first frame: look for the missing ones for a few seconds.
    if (npcs.length < NPC_PROFILES.length && tries < 300) {
      tries++
      for (const profile of NPC_PROFILES) {
        if (npcs.some((n) => n.profile === profile)) continue
        const entity = engine.getEntityOrNullByName(profile.entityName)
        if (!entity || !Transform.has(entity)) continue
        const npc: Npc = { profile, entity, blend: 0, inDialogue: false, talkStart: 0, visits: 0, body: null }
        npcs.push(npc)
        makeClickable(npc)
      }
    }

    // Leaving the lobby (or just walking off) closes the dialogue instead of leaving it hanging.
    if (dialogue.open && dialogue.npc) {
      const npc = npcs.find((n) => n.profile === dialogue.npc)
      const player = Transform.getOrNull(engine.PlayerEntity)
      if (npc && player && Vector3.distance(player.position, Transform.get(npc.entity).position) > WALK_AWAY_DIST) closeDialogue()
    }

    for (const npc of npcs) animate(npc, dt)
  })

  function animate(npc: Npc, dt: number) {
    const { idle, talk } = npc.profile
    if (!talk || !Animator.has(npc.entity)) return
    const now = Date.now()
    // its own dialogue, or a line of the first-visit tutorial (a new poke restarts the clip)
    const poked = npcTalkPoke.id === npc.profile.id && now - npcTalkPoke.at < (npc.profile.talkTime ?? 2) * 1000
    if (poked && npcTalkPoke.at > npc.talkStart && npc.inDialogue) npc.inDialogue = false
    const inDialogue = (dialogue.open && dialogue.npc === npc.profile) || poked
    const states = Animator.getMutable(npc.entity).states
    const idleState = states.find((s) => s.clip === idle)
    const talkState = states.find((s) => s.clip === talk)
    if (!idleState || !talkState) return
    if (inDialogue && !npc.inDialogue) {
      // a conversation just started: idle keeps looping underneath, the talk clip starts from its first frame and plays once
      npc.talkStart = now
      idleState.playing = true
      talkState.playing = true
      talkState.loop = false
      talkState.shouldReset = true
    } else {
      talkState.shouldReset = false // the reset only has to happen on the frame the clip starts
    }
    npc.inDialogue = inDialogue
    // blend out FADE seconds before the clip ends so its last frames dissolve into idle
    const talking = inDialogue && now - npc.talkStart < ((npc.profile.talkTime ?? 2) - FADE) * 1000
    if (!talking && npc.blend === 0) return
    npc.blend = Math.min(1, Math.max(0, npc.blend + (talking ? dt : -dt) / FADE))
    idleState.weight = 1 - npc.blend
    talkState.weight = npc.blend
    if (!talking && npc.blend === 0) {
      idleState.weight = 1
      talkState.playing = false
    }
  }

  function makeClickable(npc: Npc) {
    const hit = engine.addEntity()
    Transform.create(hit, { parent: npc.entity, position: Vector3.create(0, HIT_CENTRE_Y, 0), scale: HIT_SIZE })
    MeshCollider.setBox(hit, ColliderLayer.CL_POINTER)
    // the body: a thin cylinder that blocks walking (round, so players slide past instead of catching on corners)
    // sizes are in world metres: the NPC models are scaled up in the scene (x2.2 to x2.9), so undo that for the child
    const k = Transform.get(npc.entity).scale
    const body = engine.addEntity()
    Transform.create(body, {
      parent: npc.entity,
      position: Vector3.create(0, BODY_HEIGHT / 2 / k.y, 0),
      scale: Vector3.create((BODY_RADIUS * 2) / k.x, BODY_HEIGHT / k.y, (BODY_RADIUS * 2) / k.z)
    })
    MeshCollider.setCylinder(body, 0.5, 0.5, ColliderLayer.CL_PHYSICS)
    npc.body = body
    pointerEventsSystem.onPointerDown(
      { entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: t('npc.talkTo', { name: npc.profile.name }), maxDistance: CLICK_DIST } },
      () => {
        if (dialogue.open || npcGate.busy) return // one conversation at a time (the tutorial's included)
        const { talks, leaderboardTalk } = npc.profile
        const n = npc.visits++
        // with a leaderboard talk, every other conversation is about the board (the first is always the introduction)
        const pages = leaderboardTalk && n % 2 === 1 ? leaderboardTalk(leaderboard.myRank) : talks[(leaderboardTalk ? Math.floor(n / 2) : n) % talks.length]
        openDialogue(npc.profile, pages)
      }
    )
    // the hover text is set once with the pointer event, so swap it when the UI language changes
    onLanguageChanged(() => {
      const ev = PointerEvents.getMutableOrNull(hit)
      for (const p of ev?.pointerEvents ?? []) if (p.eventInfo) p.eventInfo.hoverText = t('npc.talkTo', { name: npc.profile.name })
    })
  }
}
