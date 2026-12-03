// Runs on the headless server only. Stores each player's saved levels (as level codes) and progress in Player Storage,
// scores finished levels (score.ts) and keeps the leaderboard in Scene Storage.
// Every code is decoded and parsed here before it is stored, so storage only ever holds valid levels.

import { Storage } from '@dcl/sdk/server'
import { Level, parseLevel } from '../game/grid'
import { decodeLevelCode } from '../game/levelCode'
import { LEVELS } from '../game/levels'
import { levelPar, levelScore } from '../game/score'
import { solve } from '../game/solver'
import { cleanName, shortAddress } from '../shared/names'
import { LEADERBOARD_SENT, LEADERBOARD_SIZE, MAX_LEVEL_SIZE, MAX_NAME_LENGTH, MAX_SAVED_LEVELS, room } from '../shared/messages'

interface SavedLevel {
  id: string
  name: string
  code: string
  savedAt: number
}

const KEY = 'levels'

// ---- Shared registry of player levels ----
// Every saved level that the solver can finish is also kept in Scene Storage, one key per level ('ulevel:<address>:<id>'),
// so the game can list and render players' levels later (Storage.getValues({ prefix: USER_LEVEL_PREFIX })). The code is
// the same level code the editor saves; `pushes` is the fewest pushes that solve it (its par). A save that is not
// solvable yet stays a draft in the player's own list and is taken out of the registry.
export const USER_LEVEL_PREFIX = 'ulevel:'
export interface UserLevel {
  id: string
  author: string // wallet address
  authorName: string
  name: string
  code: string
  width: number
  height: number
  pushes: number
  savedAt: number
}
const userLevelKey = (address: string, id: string) => `${USER_LEVEL_PREFIX}${address.toLowerCase()}:${id}`
const PUBLISH_SEARCH_LIMIT = 150_000 // solver states (the editor's Check uses the same); a level that needs more is kept as a draft. The search blocks the server while it runs, so keep this modest

/** Publish (or update) a level in the shared registry. Returns the fewest pushes, or why it was not published. */
async function publishLevel(address: string, authorName: string, saved: SavedLevel, level: Level): Promise<{ pushes: number } | { reason: string }> {
  const key = userLevelKey(address, saved.id)
  const sol = solve(level, PUBLISH_SEARCH_LIMIT)
  if (!sol.solvable) {
    await Storage.delete(key).catch(() => false) // an older solvable version must not stay published
    return { reason: sol.truncated ? 'too big to check' : 'not solvable yet' }
  }
  const entry: UserLevel = {
    id: saved.id,
    author: address.toLowerCase(),
    authorName: cleanName(authorName) || shortAddress(address),
    name: saved.name,
    code: saved.code,
    width: level.width,
    height: level.height,
    pushes: sol.pushes,
    savedAt: saved.savedAt
  }
  if (!(await Storage.set(key, entry))) return { reason: 'could not publish right now' }
  return { pushes: sol.pushes }
}
const PROGRESS_KEY = 'progress'
const TUTORIAL_KEY = 'tutorialSeen' // '1' once the player has closed How to play
const LANG_KEY = 'uiLanguage' // '0' / '1' / '2': the UI language picked on desktop (src/i18n LANGS order)
const LANG_COUNT = 3

type Progress = Record<string, { m: number; t: number; s?: number }> // s: best points (absent in records saved before scoring)

const fewestPushes = levelPar // fewest possible pushes per level (baked table, src/game/pars.ts)
// Each push needs the wind-up against the face (0.35 s) plus the emote start and getting round to the next face, so a
// result faster than this per push cannot be real. Kept below the fastest real play so no honest run is rejected; it
// still cannot stop a forged report of par moves at a plausible time (that needs the moves replayed on the server).
const MIN_MS_PER_PUSH = 1_000

async function loadProgress(address: string): Promise<Progress> {
  const raw = await Storage.player.get<string>(address, PROGRESS_KEY)
  if (!raw) return {}
  try {
    const p = JSON.parse(raw)
    return p && typeof p === 'object' ? p : {}
  } catch {
    return {}
  }
}

async function loadLevels(address: string): Promise<SavedLevel[]> {
  const raw = await Storage.player.get<string>(address, KEY)
  if (!raw) return []
  try {
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

/** Best points per level; records saved before scoring get points from their best moves and time. */
function withScores(progress: Progress): Progress {
  for (const key of Object.keys(progress)) {
    const i = parseInt(key, 10)
    const p = progress[key]
    if (p.s === undefined && i >= 0 && i < LEVELS.length) p.s = levelScore(fewestPushes(i), p.m, p.t)
  }
  return progress
}

const totalScore = (progress: Progress) => Object.values(progress).reduce((sum, p) => sum + (p.s ?? 0), 0)

// ---- Leaderboard ----
// One Scene Storage key holds the top LEADERBOARD_SIZE players, best first. Every change goes through `boardQueue`, so two
// players finishing at the same moment cannot overwrite each other's update.
const BOARD_KEY = 'leaderboard'
type BoardEntry = { a: string; n: string; s: number } // address, display name, total points
let boardQueue: Promise<unknown> = Promise.resolve()

/** The stored board, or null when it could not be read (then nothing must be written over it). */
async function loadBoard(): Promise<BoardEntry[] | null> {
  try {
    const list = await Storage.get<BoardEntry[]>(BOARD_KEY)
    return Array.isArray(list) ? list : []
  } catch (e) {
    console.log(`[SERVER] could not read the leaderboard: ${(e as Error).message}`)
    return null
  }
}

/** Runs a change to the stored board in the queue. The change returns false to skip the write. Null if unreadable. */
function changeBoard(change: (board: BoardEntry[]) => boolean): Promise<BoardEntry[] | null> {
  const run = boardQueue.then(async () => {
    const board = await loadBoard()
    if (!board) return null
    if (change(board) && !(await Storage.set(BOARD_KEY, board))) console.log('[SERVER] could not save the leaderboard')
    return board
  })
  boardQueue = run.catch(() => undefined)
  return run
}

/**
 * Puts a player's total on the board (or updates it) and keeps it sorted and trimmed. An empty name (profile not loaded
 * yet) keeps the name already on the board, and only a new entry falls back to the short address.
 */
const updateBoard = (address: string, name: string, total: number) =>
  changeBoard((board) => {
    const i = board.findIndex((e) => e.a === address)
    const known = i >= 0 ? board[i].n : ''
    if (i >= 0) board.splice(i, 1)
    if (total > 0) board.push({ a: address, n: cleanName(name) || known || shortAddress(address), s: total })
    board.sort((x, y) => y.s - x.s)
    board.length = Math.min(board.length, LEADERBOARD_SIZE)
    return true
  })

/** Fixes a player's name on the board when it changed (e.g. it went in as the short address before the profile loaded). */
const renameOnBoard = (address: string, name: string) =>
  changeBoard((board) => {
    const entry = board.find((e) => e.a === address)
    const n = cleanName(name)
    if (!entry || !n || entry.n === n) return false
    entry.n = n
    return true
  })

// The rank comes from the board itself, so a refresh needs no Player Storage read.
function sendBoard(address: string, maybeBoard: BoardEntry[] | null) {
  const board = maybeBoard ?? []
  const rank = board.findIndex((e) => e.a === address) + 1
  const json = JSON.stringify({ top: board.slice(0, LEADERBOARD_SENT).map((e) => ({ n: e.n, s: e.s })), rank })
  room.send('leaderboardData', { json }, { to: [address] })
}

// Storage writes can fail silently (they resolve to false), so always report that to the player.
const storeLevels = (address: string, list: SavedLevel[]) => Storage.player.set(address, KEY, JSON.stringify(list))

const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36)

function sendList(address: string, list: SavedLevel[]) {
  room.send('levelList', { json: JSON.stringify(list.map((l) => ({ id: l.id, name: l.name }))) }, { to: [address] })
}

function reply(address: string, ok: boolean, message: string) {
  room.send('saveResult', { ok, message }, { to: [address] })
}

export function initServer() {
  console.log('[SERVER] Slide Maze server up')

  // Sent once when a player connects: their progress, and their place on the board (which also brings players who
  // finished levels before scoring existed onto it).
  room.onMessage('requestProgress', async (data, context) => {
    if (!context) return
    const address = context.from
    const progress = withScores(await loadProgress(address))
    room.send('progressData', { json: JSON.stringify(progress) }, { to: [address] })
    const rawLang = await Storage.player.get<string>(address, LANG_KEY)
    const savedLang = rawLang === null || rawLang === undefined || rawLang === '' ? -1 : Number(rawLang) // never picked: -1
    room.send(
      'tutorialState',
      { seen: !!(await Storage.player.get<string>(address, TUTORIAL_KEY)), lang: Number.isInteger(savedLang) && savedLang >= 0 && savedLang < LANG_COUNT ? savedLang : -1 },
      { to: [address] }
    )
    const total = totalScore(progress)
    sendBoard(address, total > 0 ? await updateBoard(address, data.name, total) : await loadBoard())
  })

  // Periodic refresh. It also carries the name, so a board entry made before the profile loaded gets its real name.
  room.onMessage('requestLeaderboard', async (data, context) => {
    if (!context) return
    const address = context.from
    sendBoard(address, cleanName(data.name) ? await renameOnBoard(address, data.name) : await loadBoard())
  })

  // Clients report their own results, so check what can be checked: a real level, at least the optimal number of
  // pushes, and not faster than the wind-up allows. This stops casual cheating, not a determined one.
  room.onMessage('reportComplete', async (data, context) => {
    if (!context) return
    const address = context.from
    const i = data.level
    if (!Number.isInteger(i) || i < 0 || i >= LEVELS.length) return
    if (data.moves < fewestPushes(i) || data.timeMs < data.moves * MIN_MS_PER_PUSH) {
      console.log(`[SERVER] rejected result from ${address} for level ${i}: ${data.moves} moves in ${data.timeMs} ms`)
      return
    }
    const progress = withScores(await loadProgress(address))
    const old = progress[String(i)]
    // the score is for this run as a whole, so the best score is kept on its own (the best moves and best time may
    // come from different runs)
    const score = levelScore(fewestPushes(i), data.moves, data.timeMs)
    progress[String(i)] = {
      m: old ? Math.min(old.m, data.moves) : data.moves,
      t: old ? Math.min(old.t, data.timeMs) : data.timeMs,
      s: Math.max(old?.s ?? 0, score)
    }
    if (!(await Storage.player.set(address, PROGRESS_KEY, JSON.stringify(progress)))) {
      console.log(`[SERVER] could not save progress for ${address}`)
    }
    room.send('progressData', { json: JSON.stringify(progress) }, { to: [address] })
    sendBoard(address, await updateBoard(address, data.name, totalScore(progress)))
  })

  room.onMessage('tutorialSeen', async (_data, context) => {
    if (!context) return
    if (!(await Storage.player.set(context.from, TUTORIAL_KEY, '1'))) console.log(`[SERVER] could not save the tutorial flag for ${context.from}`)
  })

  room.onMessage('setLanguage', async (data, context) => {
    if (!context) return
    if (!Number.isInteger(data.v) || data.v < 0 || data.v >= LANG_COUNT) return
    if (!(await Storage.player.set(context.from, LANG_KEY, String(data.v)))) console.log(`[SERVER] could not save the language for ${context.from}`)
  })

  room.onMessage('requestLevels', async (_data, context) => {
    if (!context) return
    sendList(context.from, await loadLevels(context.from))
  })

  room.onMessage('saveLevel', async (data, context) => {
    if (!context) return
    const address = context.from
    const name = data.name.trim().slice(0, MAX_NAME_LENGTH) || 'Untitled'
    let level: Level
    try {
      level = parseLevel(name, decodeLevelCode(data.code))
      if (level.width > MAX_LEVEL_SIZE || level.height > MAX_LEVEL_SIZE) throw new Error(`levels can be at most ${MAX_LEVEL_SIZE}x${MAX_LEVEL_SIZE}`)
    } catch (e) {
      reply(address, false, `Not a valid level: ${(e as Error).message}`)
      return
    }
    const list = await loadLevels(address)
    const existing = list.findIndex((l) => l.name === name)
    if (existing >= 0) list[existing] = { ...list[existing], code: data.code, savedAt: Date.now() }
    else if (list.length >= MAX_SAVED_LEVELS) {
      reply(address, false, `You can keep ${MAX_SAVED_LEVELS} levels. Delete one first.`)
      return
    } else list.push({ id: newId(), name, code: data.code, savedAt: Date.now() })
    if (!(await storeLevels(address, list))) {
      reply(address, false, 'Could not save right now. Try again in a moment.')
      return
    }
    const saved = list[existing >= 0 ? existing : list.length - 1]
    const pub = await publishLevel(address, data.author, saved, level)
    const what = existing >= 0 ? `Updated "${name}"` : `Saved "${name}"`
    reply(address, true, 'pushes' in pub ? `${what} and shared (${pub.pushes} pushes).` : `${what} as a draft (${pub.reason}, so not shared).`)
    sendList(address, list)
  })

  room.onMessage('deleteLevel', async (data, context) => {
    if (!context) return
    const list = (await loadLevels(context.from)).filter((l) => l.id !== data.id)
    if (!(await storeLevels(context.from, list))) {
      reply(context.from, false, 'Could not delete right now. Try again in a moment.')
      return
    }
    await Storage.delete(userLevelKey(context.from, data.id)).catch(() => false)
    sendList(context.from, list)
  })

  room.onMessage('getLevel', async (data, context) => {
    if (!context) return
    const found = (await loadLevels(context.from)).find((l) => l.id === data.id)
    if (!found) {
      reply(context.from, false, 'That level was not found.')
      return
    }
    room.send('levelData', { id: found.id, name: found.name, code: found.code }, { to: [context.from] })
  })
}
