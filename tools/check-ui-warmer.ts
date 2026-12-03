import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { NPC_PROFILES } from '../src/game/npcData'
import { ALL_UI_TEXTURES, EXTERNAL_UI_TEXTURES, LANGUAGE_FLAGS, uiTexturesForLanguage } from '../src/hud/uiTextureCatalog'
import { REV, localizedSpritePath } from '../src/hud/spritePaths'
import { SPRITE_SIZE } from '../src/hud/spriteSizes'
import { SPRITE_SIZE_I18N } from '../src/hud/spriteSizesI18n'

const catalog=new Set(ALL_UI_TEXTURES)
assert.equal(catalog.size,ALL_UI_TEXTURES.length,'one mounted texture per path')
for(const path of catalog)assert.ok(existsSync(path),path+' exists on disk')
for(const npc of NPC_PROFILES)if(npc.portrait)assert.ok(catalog.has(npc.portrait),npc.name+' portrait warmed')
for(const flag of Object.values(LANGUAGE_FLAGS))assert.ok(catalog.has(flag.file),'language flag warmed')
for(const lang of ['en','es','pt'] as const){
  const active=uiTexturesForLanguage(lang)
  assert.deepEqual(active.slice(0,EXTERNAL_UI_TEXTURES.length),EXTERNAL_UI_TEXTURES,'portraits and flags prioritized')
  assert.equal(new Set(active).size,active.length)
  for(const file of Object.keys(SPRITE_SIZE)){
    if(file.split('/').pop()!.startsWith('example_'))continue
    const path=REV+localizedSpritePath(file,lang)
    assert.ok(active.includes(path)&&catalog.has(path),path+' warmed')
  }
}
for(const file of Object.keys(SPRITE_SIZE_I18N))if(!file.split('/').pop()!.startsWith('example_'))assert.ok(catalog.has(REV+file),'localized variant '+file)

function walk(directory:string):string[]{
  return readdirSync(directory,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(directory,e.name)):[join(directory,e.name)])
}
// Every shipped sprite asset must be catalogued. Offline source art is already
// excluded by .dclignore; examples are documentation, not game UI.
const ignored=new Set(readFileSync('.dclignore','utf8').split(/\r?\n/).map(s=>s.trim()))
for(const path of walk(REV)){
  if(!/\.(png|jpe?g|webp)$/i.test(path)||ignored.has(path)||path.split('/').pop()!.startsWith('example_'))continue
  assert.ok(catalog.has(path),path+' is a runtime UI asset missing the warmer')
}
// Catch direct UiBackground paths outside the generated sprite directories.
for(const path of walk('src/hud').filter(p=>/\.tsx?$/.test(p))){
  const text=readFileSync(path,'utf8')
  for(const ref of text.matchAll(/assets\/images\/[\w./-]+\.(?:png|jpe?g|webp)/g))assert.ok(catalog.has(ref[0]),path+' references an unwarmed UI file: '+ref[0])
}
console.log(`UI warmer: ${catalog.size} unique textures across all three languages, NPC portraits, flags, editor, community and gameplay assets covered.`)
