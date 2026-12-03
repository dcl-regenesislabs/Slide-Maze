import assert from 'node:assert/strict'
import { EN } from '../src/i18n/en'
import { ES } from '../src/i18n/es'
import { PT } from '../src/i18n/pt'
import { LevelValidationError } from '../src/game/validationError'
import { parseLevel } from '../src/game/grid'
import { decodeLevelCode } from '../src/game/levelCode'
import { LEVELS } from '../src/game/levels'
import { levelBudget, MAX_LEVEL_TRIANGLES } from '../src/shared/levelBudget'
import { allow } from '../src/server/rateLimit'

const keys=Object.keys(EN).filter(k=>k.startsWith('editor.'))
for(const key of keys){
  assert.ok(ES[key]&&PT[key],key+' translated')
  const placeholders=(s:string)=>[...s.matchAll(/\{\w+\}/g)].map(m=>m[0]).sort()
  assert.deepEqual(placeholders(ES[key]),placeholders(EN[key]))
  assert.deepEqual(placeholders(PT[key]),placeholders(EN[key]))
}
for(const fn of [()=>parseLevel('bad',['#####','#...#','#####']),()=>decodeLevelCode('bad')]){
  assert.throws(fn,e=>e instanceof LevelValidationError&&!!EN[e.key]&&!!ES[e.key]&&!!PT[e.key])
}
assert.ok(LEVELS.every(l=>levelBudget(l.rows).ok))
assert.ok(levelBudget(Array.from({length:31},()=>'.'.repeat(31))).ok)
const huge=levelBudget(Array.from({length:31},()=>'u'.repeat(31)))
assert.ok(!huge.ok&&huge.triangles>MAX_LEVEL_TRIANGLES)
assert.equal(levelBudget(['B','u','S']).triangles,1852)
const map=new Map<string,number>()
assert.ok(allow(map,'one',3000,0))
assert.ok(!allow(map,'one',3000,2999))
assert.ok(allow(map,'two',3000,2999))
assert.ok(allow(map,'one',3000,3000))
console.log('Editor review: translations and placeholders, structured validation errors, model budget and cooldown passed.')
