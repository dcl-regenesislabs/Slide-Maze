// The expedition: who the lobby NPCs are, how they sound, and what they say. Pure data (no engine code), so the wording can be
// tuned here without touching the logic in npcs.ts or the panel in hud/dialogue.tsx.
//
// Story: an expedition came down into this frozen cave to find out what is hidden inside. Three of them are still in the
// lobby: Juno (the friendly explorer, who teaches the player), Kade (the rival, who has "already done all this") and Bram
// (the mason, who is interested in building custom rooms).
//
// LINES ARE DRAFTS: placeholder wording in each character's voice so the dialogue UI can be tested. Each entry of `talks` is
// one conversation (a list of pages). Clicking the NPC plays the next conversation and loops back to the first.

export type NpcId = 'juno' | 'kade' | 'bram'

export interface NpcProfile {
  id: NpcId
  /** Entity name set in the Creator Hub (the GLB's own entity). */
  entityName: string
  /** Shown on the nameplate. */
  name: string
  /** Small line under the name. */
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
  talks: string[][]
  /** Optional: lines about the leaderboard standing next to the NPC, picked by the player's place (0 = not on the board). Used on every other click. */
  leaderboardTalk?: (rank: number) => string[]
}

export const NPC_PROFILES: NpcProfile[] = [
  {
    id: 'juno',
    entityName: 'Explorer.glb',
    name: 'Juno',
    title: 'Expedition Explorer',
    personality: 'Good and friendly. Warm, encouraging, a little excitable. Teaches the player the rules and hints; never mocks.',
    accent: '#74f5ae',
    portrait: 'assets/images/npcs/juno.png',
    idle: 'Explorer Idle',
    talk: 'ExplorerTalk',
    talkTime: 1.43,
    talks: [
      [
        "Hey, you made it! I'm Juno. Our expedition came down into this cave to find out what's hidden inside.",
        'The whole place is a puzzle. Walk into a block to push it, and it keeps sliding until something stops it.',
        'Cover every plate with a block and the exit door opens. Easy... mostly. You can do this!'
      ],
      [
        "Stuck? Don't worry, everyone gets stuck down here. The Options menu has a hint button.",
        "And if you push a block into a hole, just restart the level. I've done it a hundred times!"
      ]
    ]
  },
  {
    id: 'kade',
    entityName: 'Rival.glb',
    name: 'Kade',
    title: 'Cave Expert (his words)',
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
        ? [
            'See that leaderboard over there? Top ten players, best scores first.',
            "You're not on it. Not even a little. Hahaha! Finish a level and put your name up there... if you can."
          ]
        : rank === 1
          ? [
              "WHAT? You're number one on the leaderboard?!",
              "Beginner's luck. Next time I take that spot back. I know this cave better than anyone!"
            ]
          : [
              `Number ${rank} on the leaderboard? Not bad... for a rookie.`,
              "Of course, I'd be number one if I felt like trying. I just don't need to prove anything. Hahaha!"
            ],
    talks: [
      [
        "Ha! Look who finally showed up. I'm Kade. I've been through this cave so many times I could do it blindfolded.",
        "Don't bother asking me for the way. I know every path, every block, every secret. You'd only slow me down.",
        'Go on, try the first level. I will watch. This is going to be great. Hahaha!'
      ],
      [
        "Still here? I solved that one in my sleep. Slide the block, hit the plate, done. How hard can it be?",
        "Smell that? That's the smell of someone about to restart a level. Hahaha!"
      ]
    ]
  },
  {
    id: 'bram',
    entityName: 'Mason.glb',
    name: 'Bram',
    title: 'Stonemason',
    personality: 'Honest work. Calm, plain-spoken, proud of a clean joint. Helps the player and is curious about building custom rooms.',
    accent: '#ffc23d',
    portrait: 'assets/images/npcs/bram.png',
    idle: 'MasonIdle', // no talk animation exported yet
    talks: [
      [
        "Name's Bram. Mason. Honest work.",
        'Whoever built these halls knew their stone. Look at those joints. Not a gap in them.',
        "If you ever want a room of your own, come and find me. I'll show you how it's built."
      ],
      ['Good stone does not need talking about. Mind the edges, friend.']
    ]
  }
]
