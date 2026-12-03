// Pure gameplay HUD sizing: measured in the SDK's virtual canvas units.
// Keep the math independent of React-ECS so it can be tested offline.
export function statRowLayout(available: number, phone: boolean) {
  const s = (n: number) => Math.round(n * (phone ? 1.5 : 1.15))
  const margin = s(4)
  const inner = Math.max(1, Math.floor(available) - 8 * margin)
  const preferred = [s(phone ? 76 : 94), s(phone ? 108 : 122), s(phone ? 100 : 115)]
  // Reserve the widest slot for the name, even when a phone has large safe-area insets.
  const scale = Math.min(1, Math.max(0, (inner - s(phone ? 180 : 190)) / preferred.reduce((a, b) => a + b, 0)))
  const [moves, time, points] = preferred.map(n => Math.max(1, Math.floor(n * scale)))
  const name = Math.max(1, Math.min(s(phone ? 250 : 290), inner - moves - time - points))
  return { moves, name, time, points, margin }
}

/** Conservative estimate of proportional sans-serif glyph advances, in ems. */
export function textUnits(value: string): number {
  return Math.max(1, Array.from(value).reduce((width, c) => {
    if (/\s/.test(c)) return width + .35
    if (/[ilI1.,:!'|]/.test(c)) return width + .36
    if (/[MW@%]/.test(c)) return width + .95
    if (c.codePointAt(0)! > 0x2fff) return width + 1.1
    return width + .66
  }, 0))
}

export function fitTextSize(value: string, width: number, preferred: number): number {
  return Math.max(1, Math.min(preferred, Math.floor(width / textUnits(value))))
}

/** Prefer one readable line; split long names instead of truncating them. */
export function fitLevelName(value: string, width: number, preferred: number, singleLineMin: number, twoLineMax: number) {
  const fontSize = fitTextSize(value, width, preferred)
  if (fontSize >= singleLineMin || Array.from(value).length < 2) return { lines: [value], fontSize }

  const chars = Array.from(value)
  const breaks = chars.map((c, i) => c === ' ' && i > 0 ? i : -1).filter(i => i > 0)
  const candidates = chars.slice(1).map((_, i) => i + 1)
  let lines = [value]
  let best = Infinity
  for (const i of candidates) {
    const a = chars.slice(0, i).join('').trimEnd()
    const b = chars.slice(i).join('').trimStart()
    if (!b) continue
    // Prefer whole words unless they produce a badly unbalanced line.
    const cost = Math.max(textUnits(a), textUnits(b)) + (breaks.includes(i) ? 0 : 1.5)
    if (cost < best) { best = cost; lines = [a, b] }
  }
  return { lines, fontSize: Math.min(...lines.map(line => fitTextSize(line, width, twoLineMax))) }
}
