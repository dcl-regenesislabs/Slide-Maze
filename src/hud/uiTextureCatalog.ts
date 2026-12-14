// Pure asset catalogue for every texture used by our scene's React-ECS UI.
// NPC portraits and language flags live outside the revamp sprite directory.
import { NPC_PROFILES } from '../game/npcData'
import type { Lang } from '../i18n'
import { SPRITE_SIZE } from './spriteSizes'
import { SPRITE_SIZE_I18N } from './spriteSizesI18n'
import { REV, localizedSpritePath } from './spritePaths'
import { REWARD_THUMBS } from '../shared/rewards'

export const LANGUAGE_FLAGS:Record<Lang,{file:string;aspect:number}>={
  en:{file:'assets/images/flags/flag-en.png',aspect:512/342},
  es:{file:'assets/images/flags/flag-es.png',aspect:510/338},
  pt:{file:'assets/images/flags/flag-pt.png',aspect:457/344}
}

const isRuntimeSprite=(file:string)=>!file.split('/').pop()!.startsWith('example_')
const baseFiles=Object.keys(SPRITE_SIZE).filter(isRuntimeSprite)
const localizedFiles=Object.keys(SPRITE_SIZE_I18N).filter(isRuntimeSprite)

export const EXTERNAL_UI_TEXTURES=[
  ...NPC_PROFILES.flatMap(npc=>npc.portrait?[npc.portrait]:[]),
  ...Object.values(LANGUAGE_FLAGS).map(flag=>flag.file),
  ...REWARD_THUMBS
]
const unique=(paths:string[])=>[...new Set(paths)]

/** First warm the current language plus portraits and flags; every generated
 * variant (including pressed/hover/disabled/editor/community art) follows. */
export function uiTexturesForLanguage(lang:Lang):string[] {
  return unique([...EXTERNAL_UI_TEXTURES,...baseFiles.map(file=>REV+localizedSpritePath(file,lang))])
}
export const ALL_UI_TEXTURES=unique([
  ...EXTERNAL_UI_TEXTURES,
  ...baseFiles.map(file=>REV+file),
  ...localizedFiles.map(file=>REV+file)
])
