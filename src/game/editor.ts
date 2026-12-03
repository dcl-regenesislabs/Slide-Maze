// In-game level editor: actions only (the panel is hud/editorPanel.tsx, the state is `editor` in session.ts).
// Opened from the lobby with F. It edits in the top-down view: the camera looks straight down on the level, the avatar
// is hidden, and the tiles are painted by clicking (tapping) them on screen (the cell buttons are drawn by
// hud/topDownOverlay.tsx). The level is edited as ASCII rows; every edit rebuilds the real level in the world. Play
// tries it from above with the top-down controls, and Save stores its level code on the server (My levels, and the
// shared registry of player levels once it is solvable, see server.ts).

import { ColliderLayer, engine, Entity, InputAction, inputSystem, PointerEventType, raycastSystem, RaycastQueryType } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { mobile } from '../hud/platform'
import { copyToClipboard } from '~system/RestrictedActions'
import { activeLevel, buildCustom, hideCursor, loadLevel, pickedCell, returnToLobby, setCellClickHandler, setCellHoverHandler, setPlaceHint, teleportToStart, updateCursor } from './world'
import { enterTopDown, exitTopDown, topDownView } from './topDown'
import { portalTransition } from './portalTransition'
import { loading, talk } from './intro'
import { Level, parseLevel } from './grid'
import { Edge, fillRect, flipHorizontal, flipVertical, growEdgeRows, rotateRight } from './editorOps'
import { decodeLevelCode, encodeLevelCode } from './levelCode'
import { solve } from './solver'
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
  say('info', 'Undone.')
  refresh()
}

export function redo() {
  const next = future.pop()
  if (!next) return
  past.push(editor.rows.slice())
  editor.rows = next
  say('info', 'Redone.')
  refresh()
}

const MIN_SIZE = 5
const MAX_SIZE = 31 // 31 tiles = 93 m, inside the 128 m scene with room to walk around it

function say(kind: 'info' | 'ok' | 'bad', text: string) {
  editor.statusKind = kind
  editor.status = text
}

export const setEditorStatus = say

/** Parse the working rows. Returns the level, or the reason it is not playable yet. */
function tryParse(): { level: Level } | { error: string } {
  try {
    return { level: parseLevel('Custom', editor.rows) }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/** Apply the working rows to the world if they form a valid level; otherwise say what is missing. */
function refresh() {
  const res = tryParse()
  if ('error' in res) {
    // No rules while building: draw whatever is there (a plate with no block yet, no start, a stray exit...). The level
    // is only checked when you press Check or Play.
    try {
      buildCustom(parseLevel('Custom', editor.rows, true))
    } catch {
      // nothing drawable: keep the last picture
    }
    refreshCursor()
    return
  }
  buildCustom(res.level)
  if (editor.statusKind === 'bad') say('info', '')
  refreshCursor()
}

/** Re-draw the highlight and preview for the cell under the cursor and the selected item. */
export function refreshCursor() {
  if (editor.open && editor.hover) updateCursor(editor.hover.x, editor.hover.y, editor.tool)
  else hideCursor()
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

/** F opens the editor, but only from the lobby, and not over a panel, a dialog or a level change. */
const canOpenFromLobby = () => session.inLobby && !session.uiOpen && !talk.open && !talk.cinematic && loading.on === false && !portalTransition.active

// Keys: E next item, 1 previous item, 2 turn an arrow / fan, 3 undo, 4 redo. F erases the tile you are aiming at.
function editorInputSystem() {
  if (!editor.open) {
    if (inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN) && canOpenFromLobby()) openEditor()
    return
  }
  const pressed = (a: InputAction) => inputSystem.isTriggered(a, PointerEventType.PET_DOWN)
  if (pressed(InputAction.IA_PRIMARY)) stepTool(1)
  if (pressed(InputAction.IA_ACTION_3)) stepTool(-1)
  if (pressed(InputAction.IA_ACTION_4)) rotateTool()
  if (pressed(InputAction.IA_ACTION_5)) undo()
  if (pressed(InputAction.IA_ACTION_6)) redo()
  if (pressed(InputAction.IA_SECONDARY)) {
    // the client reports which cell the erase action hit; fall back to the hovered cell
    const hit = inputSystem.getInputCommand(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN)?.hit?.entityId
    eraseHovered(hit !== undefined ? pickedCell(hit as Entity) : null)
  }
}

// On a phone the aim is the screen-centre crosshair, and the client does not send hover events for it. So while the editor
// is open we cast a ray from the camera straight ahead against the tile pick colliders and take the cell it hits.
let aimRay = false
function aimSystem() {
  const want = editor.open && mobile()
  if (want && !aimRay) {
    aimRay = true
    raycastSystem.registerLocalDirectionRaycast(
      {
        entity: engine.CameraEntity,
        opts: { direction: Vector3.Forward(), maxDistance: 160, continuous: true, queryType: RaycastQueryType.RQT_HIT_FIRST, collisionMask: ColliderLayer.CL_POINTER }
      },
      (result) => {
        const id = result.hits[0]?.entityId
        const cell = id !== undefined ? pickedCell(id as Entity) : null
        const cur = editor.hover
        if (cell?.x === cur?.x && cell?.y === cur?.y) return
        editor.hover = cell
        refreshCursor()
      }
    )
  } else if (!want && aimRay) {
    aimRay = false
    raycastSystem.removeRaycasterEntity(engine.CameraEntity)
  }
}

export function setupEditor() {
  engine.addSystem(aimSystem, 4, 'sm-editor-aim')
  setCellClickHandler(paint)
  setCellHoverHandler((x, y) => {
    editor.hover = x < 0 ? null : { x, y }
    refreshCursor()
  })
  engine.addSystem(editorInputSystem, 4, 'sm-editor-input')
}

export const togglePanel = () => (editor.panelOpen = !editor.panelOpen)

/** A small level to start from: a ring of steps and the player start. Needs plates, blocks (and maybe an exit). */
const STARTER = ['#######', '#.....#', '#.....#', '#.....#', '#.....#', '#..@..#', '#######']

/**
 * Open the editor. From the lobby it starts on the level left in it this visit (or a starter); back from a play test it
 * goes on with that level, history included.
 */
export function openEditor() {
  if (!EDITOR_ENABLED) return // the editor is out of the game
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
    past.length = 0
    future.length = 0
  }
  editor.open = true
  editor.mode = 'paint'
  editor.anchor = null
  editor.panelOpen = false
  editor.hover = null
  session.menuOpen = false
  session.codeOpen = false
  say('info', 'Pick a tile, then click the grid.')
  refresh()
  setPlaceHint(editor.tool)
  // edit from above (the avatar stays where it is, hidden and frozen)
  if (!topDownView.on) enterTopDown()
}

/** Leave the editor and go back to where it was opened from (the lobby, or the shipped level). */
export function exitEditor() {
  editor.open = false
  editor.hover = null
  hideCursor()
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
  editor.hover = null
  hideCursor()
  buildCustom(res.level)
  // played from above with the top-down controls; the camera re-frames for play now that the editor is closed
  if (!topDownView.on) teleportToStart()
}

const ARROWS: EditorTool[] = ['^', '>', 'v', '<']
const FANS: EditorTool[] = ['u', 'r', 'd', 'l']

export function setTool(tool: EditorTool) {
  editor.tool = tool
  setPlaceHint(tool)
}

/** Palette click. Arrow and Fan are families: clicking one that is already selected turns it a quarter. */
export function pickTool(id: string) {
  const family = id === 'arrow' ? ARROWS : id === 'fan' ? FANS : null
  if (!family) {
    editor.tool = id as EditorTool
    setPlaceHint(editor.tool)
    refreshCursor()
    return
  }
  const i = family.indexOf(editor.tool)
  const next = i >= 0 ? family[(i + 1) % 4] : id === 'arrow' ? editor.lastArrow : editor.lastFan
  if (id === 'arrow') editor.lastArrow = next
  else editor.lastFan = next
  editor.tool = next
  setPlaceHint(next)
  refreshCursor()
}

const MODES: ('paint' | 'rect')[] = ['paint', 'rect']

export function setMode(mode: 'paint' | 'rect') {
  editor.mode = mode
  editor.anchor = null
  say('info', mode === 'paint' ? 'Paint: one tile per click.' : 'Rectangle: click two opposite corners.')
}

export function cycleMode() {
  editor.mode = MODES[(MODES.indexOf(editor.mode) + 1) % MODES.length]
  editor.anchor = null
  say('info', editor.mode === 'paint' ? 'Paint: one tile per click.' : 'Rectangle: click two opposite corners.')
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
  // the player start is unique, so it is always painted one tile at a time
  if (editor.mode === 'rect' && editor.tool !== '@') {
    if (!editor.anchor) {
      editor.anchor = { x, y }
      say('info', 'Click the opposite corner.')
      return
    }
    snapshot()
    editor.rows = fillRect(editor.rows, editor.anchor.x, editor.anchor.y, x, y, editor.tool)
    editor.anchor = null
    refresh()
    return
  }
  if (editor.rows[y][x] === editor.tool) return // nothing to change, nothing to undo
  snapshot()
  const rows = editor.rows.map((r) => r.split(''))
  if (editor.tool === '@') {
    // there is only one player start
    for (const r of rows) for (let i = 0; i < r.length; i++) if (r[i] === '@') r[i] = '.'
  }
  rows[y][x] = editor.tool
  editor.rows = rows.map((r) => r.join(''))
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
  say('info', 'Blank level. Needs a start (@), a plate (P) and a block (B).')
  refresh()
}

export type { Edge }

/** Add or remove one row / column on an edge (see growEdgeRows), with limits and an undo step. */
export function growEdge(edge: Edge, delta: 1 | -1) {
  const vertical = edge === 'N' || edge === 'S'
  const next = (vertical ? editor.rows.length : editor.rows[0].length) + delta
  if (next < MIN_SIZE) {
    say('info', `A level needs at least ${MIN_SIZE} tiles each way.`)
    return
  }
  if (next > MAX_SIZE) {
    say('info', `${MAX_SIZE} tiles is the largest that fits the arena. A bigger level needs a bigger scene.`)
    return
  }
  snapshot()
  editor.rows = growEdgeRows(editor.rows, edge, delta)
  say('info', `${editor.rows[0].length} x ${editor.rows.length}`)
  refresh()
}

/** Grow or shrink the east / south edge (kept for the tools panel's width and height buttons). */
export function resize(dw: number, dh: number) {
  if (dw) growEdge('E', dw > 0 ? 1 : -1)
  if (dh) growEdge('S', dh > 0 ? 1 : -1)
}

/** Open the editor on a level that came from somewhere else (a saved level from My levels). */
export function importIntoEditor(code: string, name: string) {
  let rows: string[]
  try {
    rows = decodeLevelCode(code)
  } catch (e) {
    say('bad', (e as Error).message)
    return
  }
  if (!editor.open) openEditor() // picked from My levels outside the editor (the level menu)
  if (!editor.open) return
  snapshot()
  editor.rows = rows
  editor.levelName = name
  session.menuOpen = false
  session.codeOpen = false
  say('ok', `Loaded "${name}".`)
  refresh()
}

export function importCode(text: string) {
  try {
    const rows = decodeLevelCode(text)
    snapshot()
    editor.rows = rows
    say('ok', 'Level code loaded.')
    refresh()
  } catch (e) {
    say('bad', (e as Error).message)
  }
}

/** Runs the real solver on the working level. Also reports whether it can only be solved by pushing from the ledge. */
export function check() {
  const res = tryParse()
  if ('error' in res) {
    say('bad', res.error)
    return
  }
  const sol = solve(res.level, 150_000)
  if (!sol.solvable) {
    say('bad', sol.truncated ? 'Too big to check here. Send the code to review it.' : 'NOT SOLVABLE. No sequence of pushes covers every plate.')
    return
  }
  // Same level with the steps turned into full walls: if it is unsolvable there, the ledge is required.
  const noLedge = solve(parseLevel('c', editor.rows.map((r) => r.replace(/#/g, 'W'))), 150_000)
  const ledge = noLedge.solvable ? '' : ' (needs pushing from the ledge)'
  say('ok', `Solvable in ${sol.pushes} pushes${ledge}.`)
}

export const editorCode = () => encodeLevelCode(editor.rows)

/** Copy the level code of the working level (works even while the level is not valid yet). */
export function copyEditorCode() {
  copyToClipboard({ text: editorCode() }).then(
    () => {
      session.copiedAt = Date.now()
      say('ok', 'Level code copied. Paste it to share or review.')
    },
    () => say('bad', 'Could not copy. Select the code from the Level code panel instead.')
  )
}
