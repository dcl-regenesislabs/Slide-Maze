// Lobby NPCs, placed in the scene with the Creator Hub (GLBs under assets/models/NPCS/, grouped under "NPCs").
// Click one and its dialogue opens (see dialogue.ts / hud/dialogue.tsx). When it opens the NPC crossfades into its talk clip,
// plays it ONCE, and crossfades back to its idle loop (even if the dialogue is still open). (Both clips run at once and only
// their weights change, so the pose blends instead of snapping.)
//
// Who they are, their clip names and their lines live in npcData.ts. NPCs are found by entity name, the same way the lobby
// doors are, and their placement is never touched here, so they can be moved freely in the Hub. An NPC without a talk clip
// (Bram, for now) still opens its dialogue and just stays idle.

import { Animator, ColliderLayer, engine, Entity, InputAction, MeshCollider, pointerEventsSystem, Transform } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { closeDialogue, dialogue, openDialogue } from './dialogue'
import { leaderboard } from './session'
import { NPC_PROFILES, NpcProfile } from './npcData'

// The GLBs have no collider meshes, so clicks need an invisible box. It only answers the pointer: it never blocks walking.
const HIT_SIZE = Vector3.create(1.2, 2, 1.2)
const HIT_CENTRE_Y = 1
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
}

const npcs: Npc[] = []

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
        const npc: Npc = { profile, entity, blend: 0, inDialogue: false, talkStart: 0, visits: 0 }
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
    const inDialogue = dialogue.open && dialogue.npc === npc.profile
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
    pointerEventsSystem.onPointerDown(
      { entity: hit, opts: { button: InputAction.IA_POINTER, hoverText: `Talk to ${npc.profile.name}`, maxDistance: CLICK_DIST } },
      () => {
        if (dialogue.open) return // one conversation at a time
        const { talks, leaderboardTalk } = npc.profile
        const n = npc.visits++
        // with a leaderboard talk, every other conversation is about the board (the first is always the introduction)
        const pages = leaderboardTalk && n % 2 === 1 ? leaderboardTalk(leaderboard.myRank) : talks[(leaderboardTalk ? Math.floor(n / 2) : n) % talks.length]
        openDialogue(npc.profile, pages)
      }
    )
  }
}
