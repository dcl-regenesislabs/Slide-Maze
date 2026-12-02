// The expedition: who the lobby NPCs are, how they sound, and what they say. Pure data (no engine code), so the wording can be
// tuned here without touching the logic in npcs.ts or the panel in hud/dialogue.tsx.
//
// Story: an expedition came down into this frozen cave to find out what is hidden inside. Three of them are still in the
// lobby: Juno (the friendly explorer, who teaches the player), Kade (the rival, who has "already done all this") and Bram
// (the mason, who is interested in building custom rooms).
//
// LINES ARE DRAFTS: placeholder wording in each character's voice so the dialogue UI can be tested. Each entry of `talks` is
// one conversation (a list of pages). Clicking the NPC plays the next conversation and loops back to the first.
// The words themselves live in src/i18n/*.ts (npc.<id>.<conversation>.<page>); here they are named by key.

import type { Page } from './dialogue'

/** Keys npc.<id>.<n>.1 .. npc.<id>.<n>.<pages> as dialogue pages. */
const lines = (id: string, n: number, pages: number): Page[] => Array.from({ length: pages }, (_, i) => ({ key: `npc.${id}.${n}.${i + 1}` }))

export type NpcId = 'juno' | 'kade' | 'bram'

export interface NpcProfile {
  id: NpcId
  /** Entity name set in the Creator Hub (the GLB's own entity). */
  entityName: string
  /** Shown on the nameplate. */
  name: string
  /** Small line under the name (a text key). */
  title: string
  /** Voice and attitude, for whoever writes the lines (not shown in game). */
  personality: string
  /** Colour of the placeholder portrait (and the name tint when there is no portrait yet). */
  accent: string
  /** Face image, e.g. 'assets/images/npcs/juno.png' (square, already cropped to a circle; rendered from the GLB, see design/npc-portraits.md). Missing = a letter badge in `accent`. */
  portrait?: string
  /** Animation clip names exactly as baked into the GLB (they are not consistent between models). */
  idle: string
  /** Missing = the NPC has no talk animation yet and just stays idle while the dialogue is open. */
  talk?: string
  /** Seconds the talk clip lasts. It plays once per conversation (not looped), then the NPC blends back to idle. */
  talkTime?: number
  talks: Page[][]
  /** Optional: lines about the leaderboard standing next to the NPC, picked by the player's place (0 = not on the board). Used on every other click. */
  leaderboardTalk?: (rank: number) => Page[]
}

export const NPC_PROFILES: NpcProfile[] = [
  {
    id: 'juno',
    entityName: 'Explorer.glb',
    name: 'Juno',
    title: 'npc.juno.title',
    personality: 'Good and friendly. Warm, encouraging, a little excitable. Teaches the player the rules and hints; never mocks.',
    accent: '#74f5ae',
    portrait: 'assets/images/npcs/juno.png',
    idle: 'Explorer Idle',
    talk: 'ExplorerTalk',
    talkTime: 1.43,
    talks: [lines('juno', 1, 3), lines('juno', 2, 2)]
  },
  {
    id: 'kade',
    entityName: 'Rival.glb',
    name: 'Kade',
    title: 'npc.kade.title',
    personality:
      'Smug, laughs at the player, brags that he knows every path and already knows this cave inside out. A prick, but not evil: a Gary Oak type rival.',
    accent: '#ff8080',
    portrait: 'assets/images/npcs/kade.png',
    idle: 'RiValIdle',
    talk: 'RivalTalk',
    talkTime: 8.03,
    // Kade stands next to the leaderboard, so he talks about it every other click
    leaderboardTalk: (rank) =>
      rank === 0
        ? [{ key: 'npc.kade.board.none.1' }, { key: 'npc.kade.board.none.2' }]
        : rank === 1
          ? [{ key: 'npc.kade.board.first.1' }, { key: 'npc.kade.board.first.2' }]
          : [{ key: 'npc.kade.board.other.1', args: { rank } }, { key: 'npc.kade.board.other.2' }],
    talks: [lines('kade', 1, 3), lines('kade', 2, 2)]
  },
  {
    id: 'bram',
    entityName: 'Mason.glb',
    name: 'Bram',
    title: 'npc.bram.title',
    personality: 'Honest work. Calm, plain-spoken, proud of a clean joint. Helps the player and is curious about building custom rooms.',
    accent: '#ffc23d',
    portrait: 'assets/images/npcs/bram.png',
    idle: 'MasonIdle', // no talk animation exported yet
    talks: [lines('bram', 1, 3), lines('bram', 2, 1)]
  }
]
