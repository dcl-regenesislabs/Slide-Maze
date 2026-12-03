import assert from 'node:assert/strict'
import { fitLevelName, statRowLayout, textUnits } from '../src/hud/statLayout'

// Phones with wider notches, the reported landscape aspect, and desktop.
for (const [available, phone] of [[690, true], [810, true], [1050, false]] as const) {
  const row = statRowLayout(available, phone)
  assert.ok(row.moves + row.name + row.time + row.points + 8 * row.margin <= available)
  assert.ok(row.name > row.time)
  const innerW = row.name - (phone ? 24 : 18)
  for (const name of ['Preview 1: First Slide', 'Nível personalizado difícil', 'WWWWWWWWWWWWWWWWWWWWWWWW', '🧊'.repeat(24)]) {
    const fit = fitLevelName(name, innerW, phone ? 29 : 22, phone ? 21 : 16, phone ? 20 : 16)
    assert.ok(fit.lines.length <= 2)
    assert.equal(fit.lines.join('').replace(/\s/g, ''), name.replace(/\s/g, ''))
    for (const line of fit.lines) assert.ok(textUnits(line) * fit.fontSize <= innerW)
  }
}
console.log('Gameplay HUD: stat widths fit the available row; full names fit within one or two lines.')
