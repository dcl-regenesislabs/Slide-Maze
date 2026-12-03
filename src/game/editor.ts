// In-game level editor: actions only (the panel is hud/editorPanel.tsx, the state is `editor` in session.ts).
// Opened by walking through the lobby's Editor door (lobbyDoors.ts). It edits in the top-down view: the camera looks straight down on the level, the avatar
// is hidden, and the tiles are painted by clicking (tapping) them on screen (the cell buttons are drawn by
// hud/topDownOverlay.tsx). The level is edited as ASCII rows; only changed cells update in the world. Play
// tries it from above with the top-down controls; Save stores a private draft and Publish verifies a completed test.

import { engine, InputAction, inputSystem, PointerEventType } from '@dcl/sdk/ecs'
import { mobile } from '../hud/platform'
import { t } from '../i18n'
import { copyToClipboard } from '~system/RestrictedActions'
import { activeLevel, buildCustom, loadLevel, parkAvatarAway, returnToLobby, teleportToStart } from './world'
import { enterTopDown, exitTopDown, fitEditorView, topDownView } from './topDown'
import { Level, parseLevel } from './grid'
import { Edge, fillRect, flipHorizontal, flipVertical, growEdgeRows, rotateRight } from './editorOps'
import { decodeLevelCode, encodeLevelCode } from './levelCode'
import { beginTestProof, leaveTestProof } from './testProof'
import { solveSteps, Solution } from './solver'
import { createState } from './logic'
import { LevelValidationError } from './validationError'
import { levelBudget } from '../shared/levelBudget'
import { EDITOR_ENABLED, editor, EditorTool, session } from './session'

// Undo / redo: a snapshot of the rows is taken before every change.
const MAX_HISTORY = 100
const past: string[][] = []
const future: string[][] = []

function snapshot() {
  past.push(editor.rows.slice())
  if (past.length > MAX_HISTORY) past.shift()
  future.length = 0
}

export const canUndo = () => past.length > 0
export const canRedo = () => future.length > 0

export function undo() {
  const prev = past.pop()
  if (!prev) return
  future.push(editor.rows.slice())
  editor.rows = prev
  say('info',t('editor.undone'))
  refresh()
}

export function redo() {
  const next = future.pop()
  if (!next) return
  past.push(editor.rows.slice())
  editor.rows = next
  say('info',t('editor.redone'))
  refresh()
}

const MIN_SIZE = 5
const MAX_SIZE = 31 // 31 tiles = 93 m, inside the 128 m scene with room to walk around it

function say(kind: 'info' | 'ok' | 'bad', text: string) {
  editor.statusKind = kind
  editor.status = text
}

/** Parse the working rows. Returns the level, or the reason it is not playable yet. */
function localizedError(error:unknown) {
  return error instanceof LevelValidationError?t(error.key,error.args):t('editor.error.invalid')
}
function fitsBudget(rows:string[]) {
  if(levelBudget(rows).ok)return true
  say('bad',t('editor.error.budget'))
  return false
}
function tryParse(): { level: Level } | { error: string } {
  if(!levelBudget(editor.rows).ok)return {error:t('editor.error.budget')}
  try {
    return { level: parseLevel(editor.levelName.trim()||'Custom', editor.rows) }
  } catch (e) {
    return { error: localizedError(e) }
  }
}

/** Apply the working rows to the world if they form a valid level; otherwise say what is missing. */
let lastSize=''
function refresh() {
  checkJob=null
  leaveTestProof(encodeLevelCode(editor.rows))
  if(editor.checking)say('info',t('editor.changed'))
  editor.checking=false
  const size=`${editor.rows[0]?.length??0}x${editor.rows.length}`
  if(size!==lastSize){lastSize=size;fitEditorView()}
  if(editor.hover&&!editor.rows[editor.hover.y]?.[editor.hover.x])editor.hover=null
  if(editor.anchor&&!editor.rows[editor.anchor.y]?.[editor.anchor.x])editor.anchor=null
  if(!fitsBudget(editor.rows))return
  const res = tryParse()
  if ('error' in res) {
    // No rules while building: draw whatever is there (a plate with no block yet, no start, a stray exit...). The level
    // is only checked when you press Check or Play.
    try {
      buildCustom(parseLevel(editor.levelName.trim()||'Custom', editor.rows, true))
    } catch {
      // nothing drawable: keep the last picture
    }
    return
  }
  buildCustom(res.level)
  if (editor.statusKind === 'bad') say('info', '')
}

/** Put every block back where the level starts them (after test pushes) without touching the avatar. */
export function resetBlocks() {
  refresh()
}

const PALETTE_ORDER = ['.', '#', 'O', 'F', 'E', 'P', 'S', 'B', '@', 'N', 'arrow', 'fan']
const paletteId = (t: EditorTool) => ('^>v<'.includes(t) ? 'arrow' : 'urdl'.includes(t) ? 'fan' : t)

/** Move to the next (+1) or previous (-1) item in the hotbar. */
export function stepTool(delta: number) {
  const i = PALETTE_ORDER.indexOf(paletteId(editor.tool))
  pickTool(PALETTE_ORDER[(i + delta + PALETTE_ORDER.length) % PALETTE_ORDER.length])
}

/** Turn the selected arrow or fan a quarter. */
export function rotateTool() {
  const id = paletteId(editor.tool)
  if (id === 'arrow' || id === 'fan') pickTool(id)
}

/** Erase the tile under the cursor (turn it back into plain ice). */
export function eraseHovered(at?: { x: number; y: number } | null) {
  const h = at ?? editor.hover
  if (!h || editor.rows[h.y][h.x] === '.') return
  snapshot()
  const rows = editor.rows.map((r) => r.split(''))
  rows[h.y][h.x] = '.'
  editor.rows = rows.map((r) => r.join(''))
  refresh()
}

// Keys: E next item, 1 previous item, 2 turn an arrow / fan, 3 undo, 4 redo. (Mistakes are taken back with Undo.)
function editorInputSystem() {
  if (!editor.open || editor.panelOpen || mobile()) return
  const pressed = (a: InputAction) => inputSystem.isTriggered(a, PointerEventType.PET_DOWN)
  if (pressed(InputAction.IA_PRIMARY)) stepTool(1)
  if (pressed(InputAction.IA_ACTION_3)) stepTool(-1)
  if (pressed(InputAction.IA_ACTION_4)) rotateTool()
  if (pressed(InputAction.IA_ACTION_5)) undo()
  if (pressed(InputAction.IA_ACTION_6)) redo()
}

export function setupEditor() {
  engine.addSystem(editorInputSystem, 4, 'sm-editor-input')
  engine.addSystem(checkSystem,4,'sm-editor-check')
}

export const togglePanel = () => (editor.panelOpen = !editor.panelOpen)

/** A small level to start from: a ring of steps and the player start. Needs plates, blocks (and maybe an exit). */
const STARTER = ['#######', '#.....#', '#.....#', '#.....#', '#.....#', '#..@..#', '#######']

/**
 * Open the editor. From the lobby it starts on the level left in it this visit (or a starter); back from a play test it
 * goes on with that level, history included.
 */
export function openEditor() {
  if (!EDITOR_ENABLED || session.communityOpen || session.communityLevelId!==null) return // never edit a public community revision
  const fromLobby = session.inLobby
  const backFromTest = !fromLobby && session.levelIndex < 0 // a custom level is running: the one being made
  if (fromLobby) {
    editor.fromLobby = true
    if (!editor.rows.length) {
      editor.rows = STARTER.slice()
      past.length = 0
      future.length = 0
    }
  } else if (!backFromTest) {
    // from a shipped level: edit a copy of it, and go back to it on Exit
    editor.fromLobby = false
    editor.sourceIndex = session.levelIndex
    editor.rows = activeLevel().rows.slice()
    editor.savedId = '' // a new level: saving it must not rename or overwrite the draft edited before
    editor.levelName = ''
    past.length = 0
    future.length = 0
  }
  editor.open = true
  editor.mode = 'paint'
  editor.anchor = null
  editor.panelOpen = false
  editor.hover = null
  fitEditorView()
  session.menuOpen = false
  session.codeOpen = false
  say('info','')
  refresh()
  // edit from above; the avatar is hidden and frozen, and when it came from the lobby it is moved out of it, so the
  // players there do not see it standing still (issue #65)
  if (!topDownView.on) enterTopDown()
  if (fromLobby) void parkAvatarAway()
}

/** Leave the editor and go back to where it was opened from (the lobby, or the shipped level). */
export function exitEditor() {
  editor.open = false
  editor.panelOpen=false
  checkJob=null
  editor.checking=false
  editor.hover = null
  exitTopDown(false) // the avatar is moved right below
  if (editor.fromLobby) returnToLobby()
  else loadLevel(editor.sourceIndex)
}

/** Close the panel and play the level as it is now, from its start. */
export function playTest() {
  const res = tryParse()
  if ('error' in res) {
    say('bad', res.error)
    return
  }
  editor.open = false
  editor.panelOpen=false
  checkJob=null
  editor.checking=false
  editor.hover = null
  beginTestProof(editorCode())
  buildCustom(res.level)
  // played from above with the top-down controls; the camera re-frames for play now that the editor is closed
  if (!topDownView.on) teleportToStart()
}

const ARROWS: EditorTool[] = ['^', '>', 'v', '<']
const FANS: EditorTool[] = ['u', 'r', 'd', 'l']

export function setTool(tool: EditorTool) {
  editor.tool = tool
  editor.category='.#OFEN'.includes(tool)?'terrain':'pieces'
}

/** Palette click. Arrow and Fan are families: clicking one that is already selected turns it a quarter. */
export function pickTool(id: string) {
  const family = id === 'arrow' ? ARROWS : id === 'fan' ? FANS : null
  if (!family) {
    setTool(id as EditorTool)
    return
  }
  const i = family.indexOf(editor.tool)
  const next = i >= 0 ? family[(i + 1) % 4] : id === 'arrow' ? editor.lastArrow : editor.lastFan
  if (id === 'arrow') editor.lastArrow = next
  else editor.lastFan = next
  setTool(next)
}

const MODES: ('paint' | 'rect')[] = ['paint', 'rect']

export function setMode(mode: 'paint' | 'rect') {
  editor.mode = mode
  editor.anchor = null
  say('info',mode==='paint'?'':t('editor.areaFirst'))
}

export function cycleMode() {
  editor.mode = MODES[(MODES.indexOf(editor.mode) + 1) % MODES.length]
  editor.anchor = null
  say('info',editor.mode==='paint'?'':t('editor.areaFirst'))
}

/** Apply a whole-grid operation (flip, rotate) as one undoable step. */
function transform(fn: (rows: string[]) => string[]) {
  snapshot()
  editor.rows = fn(editor.rows)
  refresh()
}
export const flipH = () => transform(flipHorizontal)
export const flipV = () => transform(flipVertical)
export const rotate = () => transform(rotateRight)

export function paint(x: number, y: number) {
  if(!editor.open||editor.panelOpen||!editor.rows[y]||x<0||x>=editor.rows[y].length)return
  // the player start is unique, so it is always painted one tile at a time
  if (editor.mode === 'rect' && editor.tool !== '@') {
    if (!editor.anchor) {
      editor.anchor = { x, y }
      say('info',t('editor.areaSecond'))
      return
    }
    const rows=fillRect(editor.rows, editor.anchor.x, editor.anchor.y, x, y, editor.tool)
    if(!fitsBudget(rows)){editor.anchor=null;return}
    snapshot()
    editor.rows = rows
    editor.anchor = null
    say('info',t('editor.areaFirst'))
    refresh()
    return
  }
  if (editor.rows[y][x] === editor.tool) return // nothing to change, nothing to undo
  const rows = editor.rows.map((r) => r.split(''))
  if (editor.tool === '@') {
    // there is only one player start
    for (const r of rows) for (let i = 0; i < r.length; i++) if (r[i] === '@') r[i] = '.'
  }
  rows[y][x] = editor.tool
  const nextRows=rows.map(r=>r.join(''))
  if(!fitsBudget(nextRows))return
  snapshot()
  editor.rows = nextRows
  say('info','')
  refresh()
}

/** Blank level of the given size with a ring of steps (#) around it. */
export function newBlank(w = 7, h = 7) {
  w = Math.max(MIN_SIZE, Math.min(MAX_SIZE, w))
  h = Math.max(MIN_SIZE, Math.min(MAX_SIZE, h))
  snapshot()
  editor.rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => (x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.')).join('')
  )
  editor.anchor=null
  editor.savedId = '' // a new level: saving it makes a new draft
  editor.levelName = ''
  fitEditorView()
  say('info',t('editor.blank'))
  refresh()
}

export type { Edge }

/** Add or remove one row / column on an edge (see growEdgeRows), with limits and an undo step. */
export function growEdge(edge: Edge, delta: 1 | -1) {
  const vertical = edge === 'N' || edge === 'S'
  const next = (vertical ? editor.rows.length : editor.rows[0].length) + delta
  if (next < MIN_SIZE) {
    say('info',t('editor.minSize',{n:MIN_SIZE}))
    return
  }
  if (next > MAX_SIZE) {
    say('info',t('editor.maxSize',{n:MAX_SIZE}))
    return
  }
  const rows=growEdgeRows(editor.rows, edge, delta)
  if(!fitsBudget(rows))return
  snapshot()
  editor.rows = rows
  editor.anchor=null
  editor.hover=null
  fitEditorView()
  say('info', `${editor.rows[0].length} x ${editor.rows.length}`)
  refresh()
}

/** Grow or shrink the east / south edge (kept for the tools panel's width and height buttons). */
export function resize(dw: number, dh: number) {
  if (dw) growEdge('E', dw > 0 ? 1 : -1)
  if (dh) growEdge('S', dh > 0 ? 1 : -1)
}

/** Open the editor on a level that came from somewhere else: a saved level from My levels (`id`: its draft). */
export function importIntoEditor(code: string, name: string, id = '') {
  let rows: string[]
  try {
    rows = decodeLevelCode(code)
  } catch (e) {
    say('bad', localizedError(e))
    return
  }
  if(!fitsBudget(rows))return
  if (!editor.open) openEditor() // picked from My levels outside the editor (the level menu)
  if (!editor.open) return
  snapshot()
  editor.rows = rows
  editor.anchor=null
  fitEditorView()
  editor.levelName = name
  editor.savedId = id // saving it again updates this draft
  session.menuOpen = false
  session.codeOpen = false
  say('ok',t('editor.loaded',{name}))
  refresh()
}

export function importCode(text: string) {
  try {
    const rows = decodeLevelCode(text)
    if(!fitsBudget(rows))return
    snapshot()
    editor.rows = rows
    editor.savedId = '' // another level: a new draft when saved
    editor.levelName = ''
    editor.anchor=null
    fitEditorView()
    say('ok',t('editor.codeLoaded'))
    refresh()
  } catch (e) {
    say('bad', localizedError(e))
  }
}

type CheckJob = { solver:Generator<void,Solution,void>; level:Level; pushes?:number }
let checkJob:CheckJob|null=null
/** Run the real solver in small slices so Check never freezes the touch UI. */
export function check() {
  if(editor.checking)return
  const res = tryParse()
  if ('error' in res) {
    say('bad', res.error)
    return
  }
  editor.checking=true
  say('info',t('editor.checking'))
  checkJob={solver:solveSteps(createState(res.level),res.level.start,150_000),level:res.level}
}
function checkSystem(){
  if(!editor.open||!checkJob)return
  const deadline=Date.now()+4
  while(checkJob&&Date.now()<=deadline){
    const res:IteratorResult<void,Solution>=checkJob.solver.next()
    if(!res.done)continue
    const sol:Solution=res.value
    if(checkJob.pushes!==undefined){
      say('ok',t(!sol.solvable&&!sol.truncated?'editor.solvableLedge':'editor.solvable',{n:checkJob.pushes}))
      checkJob=null;editor.checking=false;return
    }
    if(!sol.solvable){
      say('bad',t(sol.truncated?'editor.checkTooBig':'editor.notSolvable'))
      checkJob=null;editor.checking=false;return
    }
    const without=parseLevel('c',checkJob.level.rows.map(r=>r.replace(/#/g,'W')))
    checkJob={solver:solveSteps(createState(without),without.start,150_000),level:checkJob.level,pushes:sol.pushes}
  }
}

export const editorCode = () => encodeLevelCode(editor.rows)

/** Copy the level code of the working level (works even while the level is not valid yet). */
export function copyEditorCode() {
  copyToClipboard({ text: editorCode() }).then(
    () => {
      session.copiedAt = Date.now()
      say('ok',t('editor.copied'))
    },
    () => say('bad',t('editor.copyFailed'))
  )
}
