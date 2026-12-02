// The lobby leaderboard: the top 10 written in TextShapes on the stone board placed in the Hub (Leaderboard.glb), on the
// face towards the lobby centre, below the LEADERBOARD title painted on the model. The text hangs from the model, so it
// follows it when it is moved or resized in the Hub.
//
// While the player is in the lobby the ranking is asked for every REFRESH_MS; the rows are rebuilt only when what they
// show changes.

import { engine, Entity, TextAlignMode, TextShape, Transform } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { LOBBY_CENTRE } from './lobby'
import { refreshLeaderboard } from './levelStore'
import { leaderboard, session } from './session'

const BOARD_NAME = 'Leaderboard.glb'
const REFRESH_MS = 30_000
const RETRY_MS = 3_000 // until the first answer arrives (the room may still be connecting)
const ROWS = 10

// The empty part of the model's dark panel, under its painted title, in the model's own units (before its Hub scale).
const FACE = { halfWidth: 1.3, top: 4.18, bottom: 1.38, depth: 0.12 } // bottom stays above the frame's cut corners
const FACE_GAP = 0.03 // metres in front of the surface
const TEXT_PER_ROW = 6 // TextShape font size per metre of row height

const INK = Color3.create(0.043, 0.082, 0.188)
const WHITE = Color4.create(1, 1, 1, 1)
const DIM = Color4.create(0.81, 0.95, 1, 1)
const AMBER = Color4.create(1, 0.76, 0.24, 1)
const PODIUM = [Color4.create(1, 0.8, 0.2, 1), Color4.create(0.85, 0.9, 0.96, 1), Color4.create(0.93, 0.6, 0.35, 1)] // gold, silver, bronze
const NAME_ROOM = 14.5 // widest name that stays clear of the points column, in average lowercase letters

// Places nobody has reached yet: a dim dashed line, so the board always shows its ten places while it fills up.
const EMPTY_NAME = '- - - - - - - -'
const EMPTY_SCORE = '- - -'
const EMPTY = Color4.create(0.81, 0.95, 1, 0.35)

const pts = (n: number) => `${Math.round(n)}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')

// TextShape cannot measure text, so each character's width is estimated: a count of characters would let a name of wide
// letters run into the points while cutting a name of narrow ones too early.
const charWidth = (c: string) => {
  if (/[MW@%]/.test(c) || c.charCodeAt(0) > 0x2e7f) return 1.8 // also CJK, emoji and other full-width characters
  if (/[mw]/.test(c)) return 1.5
  if (/[A-Z_]/.test(c)) return 1.2
  if (/[ijlI.,:;'!| ]/.test(c)) return 0.5
  if (/[frt()\[\]-]/.test(c)) return 0.7
  return 1
}
const textWidth = (chars: string[]) => chars.reduce((sum, c) => sum + charWidth(c), 0)
/** The name as it fits on a row: whole, or cut short with "..." */
const short = (s: string) => {
  const chars = Array.from(s)
  if (textWidth(chars) <= NAME_ROOM) return s
  while (textWidth(chars) + textWidth(['.', '.', '.']) > NAME_ROOM) chars.pop()
  return chars.join('').trimEnd() + '...'
}

type Row = { name: string; score: number; mine: boolean }
/** The players on the board, best first (at most ROWS; the places after them are drawn empty). */
const rows = (): Row[] => leaderboard.top.slice(0, ROWS).map((e, i) => ({ ...e, mine: i + 1 === leaderboard.myRank }))

export function setupLobbyBoard() {
  let board: Entity | null = null
  let content: Entity | null = null
  let shown = ''
  let triedAt = 0
  engine.addSystem(() => {
    if (!board) {
      const found = engine.getEntityOrNullByName(BOARD_NAME)
      if (!found || !Transform.has(found)) return
      board = found
    }

    if (session.inLobby) {
      const now = Date.now()
      if (now - triedAt > (leaderboard.updatedAt ? REFRESH_MS : RETRY_MS)) {
        triedAt = now
        refreshLeaderboard()
      }
    }

    const { position, rotation, scale } = Transform.get(board)
    // A temporarily collapsed axis in the Hub cannot be inverted. Rebuild when its scale is valid again.
    if ([scale.x, scale.y, scale.z].some((axis) => !Number.isFinite(axis) || Math.abs(axis) < 0.000001)) {
      if (content) engine.removeEntityWithChildren(content)
      content = null
      shown = ''
      return
    }
    // which of the model's two faces looks at the lobby: its local +Z or -Z
    const forward = Vector3.rotate(Vector3.create(0, 0, 1), rotation)
    const side = Vector3.dot(forward, Vector3.subtract(LOBBY_CENTRE, position)) >= 0 ? 1 : -1
    const list = rows()
    // Parenting follows position and rotation; changes in scale or readable face also require a new row layout.
    const snap = JSON.stringify([list, scale.x, scale.y, scale.z, side])
    if (snap === shown) return
    shown = snap
    if (content) engine.removeEntityWithChildren(content)
    content = engine.addEntity()
    // the inverse scale undoes the model's, so the rows are laid out in metres and the letters are not stretched
    Transform.create(content, {
      parent: board,
      position: Vector3.create(0, (FACE.top + FACE.bottom) / 2, side * (FACE.depth + FACE_GAP / scale.z)),
      rotation: Quaternion.fromEulerDegrees(0, side === 1 ? 180 : 0, 0), // text is read from its own -Z
      scale: Vector3.create(1 / scale.x, 1 / scale.y, 1 / scale.z)
    })
    buildRows(content, list, FACE.halfWidth * 2 * Math.abs(scale.x), (FACE.top - FACE.bottom) * Math.abs(scale.y))
  })
}

/**
 * A text anchored at (x, y): left-aligned text starts there, right-aligned ends there, centred is centred on it. No box
 * width is given, since explorers do not agree on how a box shifts the text; anchoring on the point works on all of them.
 */
function label(parent: Entity, value: string, x: number, y: number, size: number, color: Color4, align: TextAlignMode) {
  const e = engine.addEntity()
  Transform.create(e, { parent, position: Vector3.create(x, y, 0) })
  TextShape.create(e, {
    text: value,
    fontSize: size,
    textColor: color,
    outlineColor: INK,
    outlineWidth: 0.2,
    textAlign: align,
    textWrapping: false
  })
}

/** The ten rows, filling a width x height area (metres) centred on the parent. */
function buildRows(parent: Entity, list: Row[], width: number, height: number) {
  const rowH = height / ROWS
  const size = rowH * TEXT_PER_ROW
  const left = -width / 2 + width * 0.03
  const right = -left
  const rankW = (right - left) * 0.13 // room for "10." before the name starts

  for (let i = 0; i < ROWS; i++) {
    const y = height / 2 - rowH * (i + 0.5)
    const r = list[i]
    const rankColor = !r ? EMPTY : i < 3 ? PODIUM[i] : DIM
    label(parent, `${i + 1}.`, left, y, size, rankColor, TextAlignMode.TAM_MIDDLE_LEFT)
    if (!r) {
      label(parent, EMPTY_NAME, left + rankW, y, size, EMPTY, TextAlignMode.TAM_MIDDLE_LEFT)
      label(parent, EMPTY_SCORE, right, y, size, EMPTY, TextAlignMode.TAM_MIDDLE_RIGHT)
      continue
    }
    label(parent, short(r.name), left + rankW, y, size, r.mine ? AMBER : WHITE, TextAlignMode.TAM_MIDDLE_LEFT)
    label(parent, pts(r.score), right, y, size, r.mine ? AMBER : rankColor, TextAlignMode.TAM_MIDDLE_RIGHT)
  }
}
