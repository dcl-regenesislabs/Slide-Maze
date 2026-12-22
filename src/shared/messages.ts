// Messages between the client and the headless server. This module must be imported statically at the top of
// index.ts: registerMessages() defines a component, which has to happen before the engine seals.

import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'

export const Messages = {
  // client -> server
  requestLevels: Schemas.Map({ v: Schemas.Int }),
  // id: the draft being saved again ('' = a new one); a name can only be used by one draft of a player
  saveLevel: Schemas.Map({ id: Schemas.String, name: Schemas.String, code: Schemas.String, author: Schemas.String }), // author: display name, kept with the shared copy
  publishLevel: Schemas.Map({ request: Schemas.Int, name: Schemas.String, code: Schemas.String, proof: Schemas.String, author: Schemas.String }),
  deleteLevel: Schemas.Map({ id: Schemas.String }),
  getLevel: Schemas.Map({ id: Schemas.String }),
  requestProgress: Schemas.Map({ name: Schemas.String }), // name: shown on the leaderboard
  reportComplete: Schemas.Map({ level: Schemas.Int, moves: Schemas.Int, timeMs: Schemas.Int, name: Schemas.String }),
  requestLeaderboard: Schemas.Map({ name: Schemas.String }), // name: repairs a board entry made before the profile loaded
  tutorialStep: Schemas.Map({ index: Schemas.Int }),
  tutorialSeen: Schemas.Map({ v: Schemas.Int }), // the player closed the How to play panel: do not show it on arrival again
  setLanguage: Schemas.Map({ v: Schemas.Int }), // desktop language picker: 0 English, 1 Spanish, 2 Portuguese (src/i18n LANGS)
  requestCommunityPage: Schemas.Map({ request: Schemas.Int, query: Schemas.String, offset: Schemas.Int }),
  requestCommunityLevel: Schemas.Map({ request: Schemas.Int, id: Schemas.String }),
  requestRandomCommunity: Schemas.Map({ request: Schemas.Int, exclude: Schemas.String }),
  voteCommunity: Schemas.Map({ request: Schemas.Int, id: Schemas.String, vote: Schemas.Int }),
  // the client tried to claim a wearable reward from its dispenser (src/shared/rewards.ts); detail: the error when it failed
  wearableClaimed: Schemas.Map({ id: Schemas.String, ok: Schemas.Boolean, detail: Schemas.String }),
  debugGrantWearable: Schemas.Map({ id: Schemas.String }), // DEBUG_REWARDS only (keys 1 / 2): earn this reward again now
  // server -> client (each message must stay well under 13 KB, so the list carries names only and codes come one by one)
  levelList: Schemas.Map({ json: Schemas.String }),
  levelData: Schemas.Map({ id: Schemas.String, name: Schemas.String, code: Schemas.String }),
  // id: the saved draft (so the editor saves it again in place); reason: 'nameTaken' when another draft already has that name
  saveResult: Schemas.Map({ ok: Schemas.Boolean, message: Schemas.String, id: Schemas.String, reason: Schemas.String }),
  publishLevelResult: Schemas.Map({ request: Schemas.Int, ok: Schemas.Boolean, id: Schemas.String, name: Schemas.String, error: Schemas.String }),
  progressData: Schemas.Map({ json: Schemas.String }), // { "<level index>": { m: best moves, t: best time ms, s: best points } }
  leaderboardData: Schemas.Map({ json: Schemas.String }), // { top: [{ n: name, s: points }], rank: 1-based or 0 }
  // sent with the progress: has this player seen How to play, and the UI language they picked (-1 = never picked)
  tutorialState: Schemas.Map({ seen: Schemas.Boolean, lang: Schemas.Int }),
  communityPage: Schemas.Map({ request: Schemas.Int, ok: Schemas.Boolean, json: Schemas.String }),
  communityLevel: Schemas.Map({ request: Schemas.Int, ok: Schemas.Boolean, json: Schemas.String }),
  communityVote: Schemas.Map({ request: Schemas.Int, ok: Schemas.Boolean, json: Schemas.String }),
  claimWearable: Schemas.Map({ id: Schemas.String }) // the player earned this reward and it is not delivered yet: claim it
}

export const room = registerMessages(Messages)

// Limits shared by the server (enforces them) and the editor (explains them).
export const MAX_SAVED_LEVELS = 20
export const MAX_NAME_LENGTH = 32
export const MAX_LEVEL_SIZE = 31
export const LEADERBOARD_SIZE = 100 // players kept on the board
export const LEADERBOARD_SENT = 10 // of those, how many are sent to a client
