// Client side of "My levels": talks to the server through the messages in shared/messages.ts and keeps the list the
// HUD shows. Saving needs the server, which can take ~15 s to wake up after nobody has been in the scene for a while.

import { engine } from '@dcl/sdk/ecs'
import { isStateSyncronized } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'
import { MAX_NAME_LENGTH, room } from '../shared/messages'
import { cleanName } from '../shared/names'
import { editorCode, importIntoEditor } from './editor'
import { offlineDebug } from './debug'
import { testProof } from './testProof'
import { publicLevelName, validOwner } from '../shared/publication'
import { editor, leaderboard, progress, session } from './session'
import { setCompleteHandler } from './world'
import { LANGS, Lang, applySavedLang, pickLang, t } from '../i18n'

export const myLevels = {
  list: [] as { id: string; name: string }[],
  panelOpen: false,
  waitingSince: 0, // Date.now() of the last request still waiting for an answer, 0 = idle
  message: ''
}

const SERVER_TIMEOUT_MS = 10_000

// Save feedback belongs to the save form, not the painting instructions.
export const saveFeedback = { text: '', kind: 'info' as 'info'|'ok'|'bad', pendingSince: 0, confirmedSaves:0 }
export function resetSaveFeedback() {
  if (!saveFeedback.pendingSince) Object.assign(saveFeedback,{text:'',kind:'info'})
}

export const publishFeedback = {
  phase:'summary' as 'summary'|'confirm'|'publishing'|'published'|'error',
  request:0, startedAt:0, id:'', name:'', error:''
}
export function resetPublishFeedback() {
  if(publishFeedback.phase==='publishing')return
  Object.assign(publishFeedback,{phase:'summary',startedAt:0,id:'',name:'',error:''})
}
export const creatorAddress=()=>getPlayer()?.userId??''
export const creatorName=()=>cleanName(getPlayer()?.name??'')||creatorAddress().slice(-4)
export const hasPublishName=()=>!!cleanName(editor.levelName)
export const hasSavedPublishDraft=()=>!!editor.savedId&&hasPublishName()
export const hasCreatorWallet=()=>validOwner(creatorAddress())
export const proposedPublicName=()=>hasCreatorWallet()?publicLevelName(editor.levelName,creatorAddress()):''
export const hasCompletedEditorTest=()=>!!testProof.proof&&testProof.code===editorCode()
export const canPublishEditorLevel=()=>hasSavedPublishDraft()&&hasCompletedEditorTest()&&!!proposedPublicName()
export const completedEditorTestRun=()=>session.solved&&session.levelIndex<0&&session.communityLevelId===null&&testProof.runningCode===session.code&&testProof.code===session.code&&hasCompletedEditorTest()
export function confirmPublication(){
  if(publishFeedback.phase!=='confirm'||!canPublishEditorLevel())return
  if(offlineDebug()||!isStateSyncronized()){
    Object.assign(publishFeedback,{phase:'error',error:offlineDebug()?'offlineDebug':'connecting'})
    return
  }
  publishFeedback.request=(publishFeedback.request+1)%2147483647
  Object.assign(publishFeedback,{phase:'publishing',startedAt:Date.now(),id:'',name:'',error:''})
  room.send('publishLevel',{request:publishFeedback.request,name:editor.levelName,code:editorCode(),proof:testProof.proof,author:creatorName()})
}

function send(fn: () => void): boolean {
  if (offlineDebug()) {
    myLevels.message = t('mine.offlineDebug')
    return false
  }
  if (!isStateSyncronized()) {
    myLevels.message = t('mine.connecting')
    return false
  }
  myLevels.waitingSince = Date.now()
  myLevels.message = ''
  fn()
  return true
}

export function refreshMyLevels() {
  send(() => room.send('requestLevels', { v: 1 }))
}

export function openMyLevels() {
  myLevels.panelOpen = true
  refreshMyLevels()
}

export const closeMyLevels = () => (myLevels.panelOpen = false)

export function saveCurrentLevel():boolean {
  if (saveFeedback.pendingSince) return false
  const name = editor.levelName.trim().slice(0, MAX_NAME_LENGTH)
  if (!name) {
    Object.assign(saveFeedback,{kind:'bad',text:t('editor.nameRequired')})
    return false
  }
  // another draft already has this name (the server checks too; this answers at once when the list is known)
  const taken = myLevels.list.find((l) => l.id !== editor.savedId && l.name.trim().toLowerCase() === name.toLowerCase())
  if (taken) {
    Object.assign(saveFeedback,{kind:'bad',text:t('editor.nameTaken',{name:taken.name})})
    return false
  }
  if (send(() => room.send('saveLevel', { id: editor.savedId, name, code: editorCode(), author: myName() }))) {
    Object.assign(saveFeedback,{kind:'info',text:t('editor.saving'),pendingSince:Date.now()})
    return true
  }
  Object.assign(saveFeedback,{kind:'bad',text:myLevels.message})
  return false
}

export const loadMyLevel = (id: string) => send(() => room.send('getLevel', { id }))
export const deleteMyLevel = (id: string) => send(() => room.send('deleteLevel', { id }))

// ---- Saved progress and leaderboard ----
// Results are reported to the server when a level is finished; the server scores them (score.ts), keeps the best per
// level and sends the whole record back, which fills the level menu (done / best moves / points), then sends the
// leaderboard. Reports wait here until the connection is ready.
const myName = () => getPlayer()?.name?.trim() ?? ''
const pendingReports: { level: number; moves: number; timeMs: number }[] = []
let progressRequested = false
let syncedAt = 0
// The first request puts the player on the shared board under this name, so it waits for the profile to load; past
// NAME_WAIT_MS it goes anyway (the board shows the short address, and the next refresh, which carries the name, fixes it).
const NAME_WAIT_MS = 10_000

/**
 * Whether this player has already seen How to play (stored on the server with their progress). `known` turns true when
 * the server answers; until then the HUD waits (with a fallback, see hud/index.ts).
 */
export const tutorial = { known: false, seen: false }
let tutorialToSave = false

/**
 * Desktop language picker (the Language panel): switch the UI now and save the choice with the player's
 * progress, so it is there on the next visit (sent once the connection is ready). Phones follow the device instead.
 */
let langToSave = -1
export function chooseLanguage(lang: Lang) {
  pickLang(lang)
  langToSave = LANGS.indexOf(lang)
}

/** The player closed How to play: remember it on the server so it does not open on arrival next time. */
export function markTutorialSeen() {
  if (tutorial.seen) return
  tutorial.seen = true
  tutorialToSave = true
}

export function reportCompletion(level: number, moves: number, timeMs: number) {
  pendingReports.push({ level, moves, timeMs })
}

function progressSystem() {
  if (!isStateSyncronized()) return
  if (!progressRequested) {
    syncedAt ||= Date.now()
    if (!myName() && Date.now() - syncedAt < NAME_WAIT_MS) return
    progressRequested = true
    room.send('requestProgress', { name: myName() })
  }
  while (pendingReports.length) {
    const r = pendingReports.shift()!
    room.send('reportComplete', { ...r, name: myName() })
  }
  if (tutorialToSave) {
    tutorialToSave = false
    room.send('tutorialSeen', { v: 1 })
  }
  if (langToSave >= 0) {
    room.send('setLanguage', { v: langToSave })
    langToSave = -1
  }
}

function applyProgress(json: string) {
  try {
    const saved = JSON.parse(json) as Record<string, { m: number; t: number; s?: number }>
    for (const key of Object.keys(saved)) {
      const i = parseInt(key, 10)
      if (!progress[i]) continue
      progress[i].done = true
      // keep whichever is better, so a result that is still on its way is not overwritten by an older record
      progress[i].bestMoves = progress[i].bestMoves ? Math.min(progress[i].bestMoves, saved[key].m) : saved[key].m
      progress[i].bestTimeMs = progress[i].bestTimeMs ? Math.min(progress[i].bestTimeMs, saved[key].t) : saved[key].t
      progress[i].bestScore = Math.max(progress[i].bestScore, saved[key].s ?? 0)
    }
  } catch {
    /* a bad record is ignored: progress simply stays as it is */
  }
}

function applyLeaderboard(json: string) {
  try {
    const data = JSON.parse(json) as { top: { n: string; s: number }[]; rank: number }
    leaderboard.top = data.top.map((e) => ({ name: cleanName(e.n), score: e.s }))
    leaderboard.myRank = data.rank
    leaderboard.updatedAt = Date.now()
  } catch {
    /* keep the last good board */
  }
}

/** Ask for a fresh leaderboard (e.g. when its panel opens). False while the server is not connected yet. */
export function refreshLeaderboard(): boolean {
  if (offlineDebug() || !isStateSyncronized()) return false
  room.send('requestLeaderboard', { name: myName() })
  return true
}

function timeoutSystem() {
  if(publishFeedback.phase==='publishing'&&Date.now()-publishFeedback.startedAt>SERVER_TIMEOUT_MS){
    Object.assign(publishFeedback,{phase:'error',error:'timeout'})
  }
  if (saveFeedback.pendingSince && Date.now() - saveFeedback.pendingSince > SERVER_TIMEOUT_MS) {
    Object.assign(saveFeedback,{kind:'bad',text:t('mine.asleep'),pendingSince:0})
  }
  if (myLevels.waitingSince && Date.now() - myLevels.waitingSince > SERVER_TIMEOUT_MS) {
    myLevels.waitingSince = 0
    myLevels.message = t('mine.asleep')
  }
}

export function setupLevelStore() {
  room.onMessage('levelList', (data) => {
    myLevels.waitingSince = 0
    try {
      myLevels.list = JSON.parse(data.json)
    } catch {
      myLevels.list = []
    }
  })
  room.onMessage('progressData', (data) => applyProgress(data.json))
  room.onMessage('leaderboardData', (data) => applyLeaderboard(data.json))
  room.onMessage('tutorialState', (data) => {
    tutorial.known = true
    tutorial.seen = tutorial.seen || data.seen
    applySavedLang(data.lang) // -1 when this player never picked one
  })
  setCompleteHandler(reportCompletion)
  engine.addSystem(progressSystem, 3, 'sm-progress')
  room.onMessage('levelData', (data) => {
    myLevels.waitingSince = 0
    myLevels.panelOpen = false
    importIntoEditor(data.code, data.name, data.id)
  })
  room.onMessage('publishLevelResult',data=>{
    if(publishFeedback.request!==data.request||publishFeedback.phase!=='publishing')return
    Object.assign(publishFeedback,{phase:data.ok?'published':'error',id:data.id,name:data.name,error:data.error})
  })
  room.onMessage('saveResult', (data) => {
    myLevels.waitingSince = 0
    if (data.ok && data.id) {
      editor.savedId = data.id
      saveFeedback.confirmedSaves++
    }
    const text = data.reason === 'nameTaken' ? t('editor.nameTaken', { name: editor.levelName.trim() }) : data.message
    Object.assign(saveFeedback,{kind:data.ok?'ok':'bad',text,pendingSince:0})
    myLevels.message = data.ok ? '' : data.message
  })
  engine.addSystem(timeoutSystem, 3, 'sm-store-timeout')
}
