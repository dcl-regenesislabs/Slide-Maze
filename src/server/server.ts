// Runs on the headless server only. Stores each player's saved levels (as level codes) and progress in Player Storage,
// scores finished levels (score.ts) and keeps the leaderboard in Scene Storage.
// Every code is decoded and parsed here before it is stored, so storage only ever holds valid levels.

import { setupCommunityServer } from './community'
import { engine, PlayerIdentityData } from '@dcl/sdk/ecs'
import { endDisconnectedSessions, startSession, trackServerEvent, tutorialEvent } from '../analytics/analytics'
import { Storage } from '@dcl/sdk/server'
import { Level, parseLevel } from '../game/grid'
import { decodeLevelCode } from '../game/levelCode'
import { LEVELS } from '../game/levels'
import { levelPar, levelScore } from '../game/score'
import { setupPublicationServer } from './publication'
import { grantWearable, requestPendingClaims, setupRewardsServer } from './rewards'
import { HAT_LEVELS } from '../shared/rewards'
import { levelBudget } from '../shared/levelBudget'
import { cleanName, shortAddress } from '../shared/names'
import { LEADERBOARD_SENT, LEADERBOARD_SIZE, MAX_LEVEL_SIZE, MAX_NAME_LENGTH, MAX_SAVED_LEVELS, room } from '../shared/messages'

interface SavedLevel {
  id: string
  name: string
  code: string
  savedAt: number
}

const KEY = 'levels'

// Old mutable registry keys are cleaned up when deleting an old draft.
const userLevelKey = (address:string,id:string) => `ulevel:${address.toLowerCase()}:${id}`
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

/** Finishing HAT_LEVELS different main levels earns the hat (also for players who got there before rewards existed). */
const hasHatLevels = (progress: Progress) => Object.keys(progress).length >= HAT_LEVELS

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

const sameName = (name: string) => name.trim().toLowerCase()

const newId = () => Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36)

function sendList(address: string, list: SavedLevel[]) {
  room.send('levelList', { json: JSON.stringify(list.map((l) => ({ id: l.id, name: l.name }))) }, { to: [address] })
}

function reply(address: string, ok: boolean, message: string, id = '', reason = '') {
  room.send('saveResult', { ok, message, id, reason }, { to: [address] })
}

export function initServer() {
  let elapsed = 0
  engine.addSystem((dt) => {
    elapsed += dt
    if (elapsed < 5) return
    elapsed = 0
    const connected = new Set<string>()
    for (const [, identity] of engine.getEntitiesWith(PlayerIdentityData)) {
      connected.add(identity.address.toLowerCase())
    }
    endDisconnectedSessions(connected)
  }, 3, 'sm-session-cleanup')

  console.log('[SERVER] Slide Maze server up')
  setupPublicationServer()
  setupCommunityServer()
  setupRewardsServer()

  // Sent once when a player connects: their progress, and their place on the board (which also brings players who
  // finished levels before scoring existed onto it).
  room.onMessage('requestProgress', async (data, context) => {
    if (!context) return
    const address = context.from
    const progress = withScores(await loadProgress(address))
    room.send('progressData', { json: JSON.stringify(progress) }, { to: [address] })
    const rawLang = await Storage.player.get<string>(address, LANG_KEY)
    const savedLang = rawLang === null || rawLang === undefined || rawLang === '' ? -1 : Number(rawLang) // never picked: -1
    const seen = !!(await Storage.player.get<string>(address, TUTORIAL_KEY))
    const next = LEVELS.findIndex((_, i) => !progress[String(i)])
    startSession(address, next < 0 ? LEVELS.length : next + 1, seen)
    room.send(
      'tutorialState',
      { seen, lang: Number.isInteger(savedLang) && savedLang >= 0 && savedLang < LANG_COUNT ? savedLang : -1 },
      { to: [address] }
    )
    const total = totalScore(progress)
    sendBoard(address, total > 0 ? await updateBoard(address, data.name, total) : await loadBoard())
    // grant silently (players who reached it before rewards existed), then one ask for everything still pending
    if (hasHatLevels(progress)) await grantWearable(address, 'hat', false)
    await requestPendingClaims(address)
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
    const level = i + 1
    if (!(await Storage.player.set(address, PROGRESS_KEY, JSON.stringify(progress)))) {
      console.log(`[SERVER] could not save progress for ${address}`)
    } else if (!old && [1, 5, 10, 15, 20, LEVELS.length].includes(level)) {
      trackServerEvent(address, 'level reached', { level })
    }
    room.send('progressData', { json: JSON.stringify(progress) }, { to: [address] })
    trackServerEvent(address, 'level completed', {
      level, moves: data.moves, timeMs: data.timeMs, score, isNewLevel: !old, metrics_source: 'client_reported'
    })
    sendBoard(address, await updateBoard(address, data.name, totalScore(progress)))
    // only the run that completes a NEW level can cross the threshold; grantWearable ignores repeats
    if (!old && hasHatLevels(progress)) await grantWearable(address, 'hat')
  })

  room.onMessage('tutorialStep', (data, context) => {
    if (context) tutorialEvent(context.from, data.index)
  })

  room.onMessage('tutorialSeen', async (_data, context) => {
    if (!context) return
    tutorialEvent(context.from)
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
      level = parseLevel(name, decodeLevelCode(data.code), true)
      if (!levelBudget(level.rows).ok) throw new Error('Level exceeds the model budget')
      if (level.width > MAX_LEVEL_SIZE || level.height > MAX_LEVEL_SIZE) throw new Error(`levels can be at most ${MAX_LEVEL_SIZE}x${MAX_LEVEL_SIZE}`)
    } catch (e) {
      reply(address, false, `Not a valid level: ${(e as Error).message}`)
      return
    }
    const list = await loadLevels(address)
    // A name belongs to one draft: saving the draft that has it updates it, any other save under it is refused (it used
    // to overwrite that draft silently). Names compare without case or surrounding spaces.
    const key = sameName(name)
    const mine = data.id ? list.findIndex((l) => l.id === data.id) : -1
    const clash = list.findIndex((l, i) => i !== mine && sameName(l.name) === key)
    if (clash >= 0) {
      reply(address, false, `You already have a level called "${list[clash].name}". Pick another name.`, '', 'nameTaken')
      return
    }
    let saved: SavedLevel
    if (mine >= 0) saved = list[mine] = { ...list[mine], name, code: data.code, savedAt: Date.now() }
    else if (list.length >= MAX_SAVED_LEVELS) {
      reply(address, false, `You can keep ${MAX_SAVED_LEVELS} levels. Delete one first.`)
      return
    } else list.push((saved = { id: newId(), name, code: data.code, savedAt: Date.now() }))
    if (!(await storeLevels(address, list))) {
      reply(address, false, 'Could not save right now. Try again in a moment.')
      return
    }
    const what = mine >= 0 ? `Updated "${name}"` : `Saved "${name}"`
    reply(address, true, `${what} as a private draft.`, saved.id)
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
