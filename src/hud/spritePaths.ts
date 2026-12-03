// Shared by the HUD and the warmer, so localized textures resolve identically.
import { SPRITE_SIZE_I18N } from './spriteSizesI18n'

export const REV = 'assets/images/revamp/'

export function localizedSpritePath(file:string,lang:string):string {
  if(lang==='en')return file
  const candidate=`i18n/${lang}/${file}`
  return SPRITE_SIZE_I18N[candidate]?candidate:file
}
