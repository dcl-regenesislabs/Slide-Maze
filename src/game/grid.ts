import { LevelValidationError } from './validationError'
// Pure grid types and the ASCII level format. No SDK imports, so tools/ can run this in Node.
//
// Legend (what you see in a level file / level code):
//   #  step (low ledge: stops blocks, the player can climb on it and push from it)
//   W  full wall (stops blocks AND the player)
//   .  ice floor    O  hole (block or player falling in resets the level)
//   P  pressure plate    S  static cube    B  movable block (on ice)    @  player start (on ice)
//   E  exit (at most one): a walkable step on the border, like #, where the exit door annex is attached OUTSIDE the
//      level square. The door stays sealed until every plate is covered, then you finish by walking out through it.
//      It must be on the border but not in a corner. A level with no E is finished as soon as the plates are covered.
//   F  fillable pit: the first block that slides in is used up and fills it; after that it is plain floor
//   N  snow patch: a sliding block that enters it stops there
//   ^ > v <  arrow: a sliding block that enters it turns to face the arrow and keeps sliding
//   u r d l  fan (up/right/down/left = north/east/south/west): a solid device that blows along the line it faces, up to
//            3 tiles or the first obstacle, whichever is nearer (its wind lane). A sliding block that enters any lane tile is pushed along the wind, like
//            an arrow tile along the whole lane, and keeps sliding that way until something stops it.
// Row 0 is the NORTH edge, so a level reads like a map seen from above.

export interface Pt {
  x: number // column
  y: number // row (0 = north)
}

export type Dir = 'N' | 'E' | 'S' | 'W'
export const DIRS: Dir[] = ['N', 'E', 'S', 'W']
export const DIR_DELTA: Record<Dir, Pt> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 }
}

// Static tiles only. Blocks and the start are separate so a tile is always one of these.
export type Tile = '#' | '.' | 'O' | 'P' | 'S' | 'N' | 'F' | 'E' | '^' | '>' | 'v' | '<' | 'u' | 'r' | 'd' | 'l'

export const ARROW_DIR: Record<string, Dir> = { '^': 'N', '>': 'E', v: 'S', '<': 'W' }
/** How many tiles a wind statue's wind reaches. */
export const WIND_RANGE = 3
export const FAN_DIR: Record<string, Dir> = { u: 'N', r: 'E', d: 'S', l: 'W' }

export interface Level {
  name: string
  width: number
  height: number
  rows: string[] // the original ASCII, kept as the source of truth for the level code
  tiles: Tile[][] // tiles[y][x]
  blocks: Pt[] // movable block start positions
  plates: Pt[]
  fans: { x: number; y: number; dir: Dir }[]
  wind: (Dir | null)[][] // wind[y][x] = the direction the wind blows on that tile (a fan's lane), or null
  exit: Pt | null // the border step where the exit door is attached, if the level has one
  exitSide: Dir | null // which way outside the square the exit door faces (W / E / N / S)
  start: Pt
}

const TILE_CHARS = '#.OPSNFE^>v<urdl'

/**
 * `lenient` is for the editor's live preview: a half-built level (no start yet, a plate with no block, a misplaced exit)
 * is still drawn instead of being skipped, so what you place always appears. Never use it for a level that gets played.
 */
export function parseLevel(name: string, rawRows: string[], lenient = false): Level {
  // 'W' (the old full wall) was merged into the cube: old levels and codes still load
  const rows = rawRows.map((r) => r.replace(/W/g, 'S'))
  if (rows.length < 3) throw new LevelValidationError('editor.error.minRows','level needs at least 3 rows')
  const width = rows[0].length
  const tiles: Tile[][] = []
  const blocks: Pt[] = []
  const plates: Pt[] = []
  const fans: Level['fans'] = []
  let exit: Pt | null = null
  let exitSide: Dir | null = null
  let start: Pt | null = null

  rows.forEach((row, y) => {
    if (row.length !== width) throw new LevelValidationError('editor.error.rowWidth',`row ${y} is ${row.length} wide, expected ${width}`,{row:y+1,actual:row.length,expected:width})
    const line: Tile[] = []
    for (let x = 0; x < width; x++) {
      const ch = row[x]
      if (ch === 'B') {
        blocks.push({ x, y })
        line.push('.')
      } else if (ch === '@') {
        if (start) {
          if (!lenient) throw new LevelValidationError('editor.error.multipleStarts','more than one player start (@)')
        } else start = { x, y }
        line.push('.')
      } else if (TILE_CHARS.includes(ch)) {
        if (ch === 'P') plates.push({ x, y })
        if (FAN_DIR[ch]) fans.push({ x, y, dir: FAN_DIR[ch] })
        if (ch === 'E') {
          if (lenient && (exit || (!(x === 0 || x === width - 1) && !(y === 0 || y === rows.length - 1)) || ((x === 0 || x === width - 1) && (y === 0 || y === rows.length - 1)))) {
            line.push('E') // a misplaced exit is shown as a plain step (no door) until it is fixed
            continue
          }
          if (exit) throw new LevelValidationError('editor.error.multipleExits','more than one exit door (E)')
          const onX = x === 0 || x === width - 1
          const onY = y === 0 || y === rows.length - 1
          if (!onX && !onY) throw new LevelValidationError('editor.error.exitBorder','the exit (E) must be on the border of the level')
          if (onX && onY) throw new LevelValidationError('editor.error.exitCorner','the exit (E) cannot be in a corner')
          exit = { x, y }
          exitSide = x === 0 ? 'W' : x === width - 1 ? 'E' : y === 0 ? 'N' : 'S'
        }
        line.push(ch as Tile)
      } else {
        throw new LevelValidationError('editor.error.unknownTile',`unknown tile '${ch}' at ${x},${y}`,{tile:ch,x:x+1,y:y+1})
      }
    }
    tiles.push(line)
  })

  if (!start) {
    if (!lenient) throw new LevelValidationError('editor.error.noStart','level has no player start (@)')
    start = { x: Math.floor(width / 2), y: Math.floor(rows.length / 2) }
  }
  if (!lenient) {
    if (plates.length === 0) throw new LevelValidationError('editor.error.noPlate','level has no pressure plate (P)')
    if (blocks.length < plates.length) throw new LevelValidationError('editor.error.notEnoughBlocks',`${plates.length} plates but only ${blocks.length} blocks`,{plates:plates.length,blocks:blocks.length})
  }

  // wind lanes: from each fan, along the way it faces, until the first solid tile, but at most WIND_RANGE tiles
  const solid = (t: Tile) => t === '#' || t === 'S' || t === 'E' || FAN_DIR[t] !== undefined
  const wind: (Dir | null)[][] = tiles.map((r) => r.map(() => null))
  for (const fan of fans) {
    const d = DIR_DELTA[fan.dir]
    let n = 0
    for (let qx = fan.x + d.x, qy = fan.y + d.y; qx >= 0 && qy >= 0 && qx < width && qy < rows.length && !solid(tiles[qy][qx]) && n < WIND_RANGE; qx += d.x, qy += d.y, n++) {
      if (wind[qy][qx] === null) wind[qy][qx] = fan.dir
    }
  }

  return { name, width, height: rows.length, rows: rows.slice(), tiles, blocks, plates, fans, wind, exit, exitSide, start }
}
