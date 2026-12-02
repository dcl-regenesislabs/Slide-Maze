// UI localization (English, Spanish, Portuguese), the same pattern as marsh-colony and wordcubes:
//   * phones follow the Decentraland app's language (the scene reads it, and hears when it changes);
//   * desktop uses the language picked in the Language panel, saved on the server with the player's progress, and
//     the Explorer's language until one is picked (today desktop Explorers report English).
// Text: t('key', { args }) from the dictionaries in en.ts / es.ts / pt.ts ({name} placeholders; a missing key falls back
// to English, then to the key itself). Sprites with a baked label have localized copies in
// assets/images/revamp/i18n/<lang>/ (tools/i18n-sprites.py); hud/sprites.tsx swaps them in, see localSprite().

import { getPlayerLanguage, onPlayerLanguageChanged } from '@dcl/sdk/platform'
import { mobile } from '../hud/platform'
import { SPRITE_SIZE_I18N } from '../hud/spriteSizesI18n'
import { EN } from './en'
import { ES } from './es'
import { PT } from './pt'

export const LANGS = ['en', 'es', 'pt'] as const
export type Lang = (typeof LANGS)[number]

/** Each language's own name, as shown in the picker. */
export const LANG_NAMES: Record<Lang, string> = { en: 'English', es: 'Español', pt: 'Português' }

export type Args = Record<string, string | number>

const STRINGS: Record<Lang, Record<string, string>> = { en: EN, es: ES, pt: PT }

let platformLang: Lang = 'en'
let pickedLang: Lang | null = null // desktop: picked in the panel (or saved from an earlier visit)
let shown: Lang = 'en'
const listeners = new Set<() => void>()

/** An Explorer BCP-47 tag ('es-AR', 'pt-BR', ...) as one of our languages. */
export function langFromTag(tag: string | null | undefined): Lang {
  const v = (tag ?? '').toLowerCase()
  if (v === 'es' || v.startsWith('es-')) return 'es'
  if (v === 'pt' || v.startsWith('pt-')) return 'pt'
  return 'en'
}

/** The UI language right now. */
export function uiLang(): Lang {
  if (mobile()) return platformLang
  return pickedLang ?? platformLang
}

/** Whether the language follows the device (phones), so the picker only explains where to change it. */
export const followsDevice = (): boolean => mobile()

/** Text for a key in the UI language. */
export function t(key: string, args: Args = {}): string {
  const lang = uiLang()
  const template = STRINGS[lang][key] ?? EN[key] ?? key
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (args[name] === undefined ? `{${name}}` : String(args[name])))
}

/**
 * The sprite to draw for `file` (a path under assets/images/revamp/) in the UI language: a sprite with a baked label
 * has localized copies in i18n/<lang>/ (tools/i18n-sprites.py), used when the language has one; others are shared.
 */
export function localSprite(file: string, lang: Lang = uiLang()): string {
  if (lang === 'en') return file
  const loc = `i18n/${lang}/${file}`
  return SPRITE_SIZE_I18N[loc] ? loc : file
}

/** Run `fn` whenever the UI language changes (for text that is not redrawn every frame: 3D signs, hover texts). */
export function onLanguageChanged(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function checkChanged() {
  const now = uiLang()
  if (now === shown) return
  shown = now
  for (const fn of listeners) fn()
}

/** Desktop picker: switch now (saving it is the caller's job, see levelStore.ts). */
export function pickLang(lang: Lang) {
  pickedLang = lang
  checkChanged()
}

/** A language saved on the server from an earlier visit (-1 = never picked). */
export function applySavedLang(index: number) {
  if (pickedLang) return // picked in this session already: that wins
  const lang = LANGS[index]
  if (!lang) return
  pickedLang = lang
  checkChanged()
}

export function setupLocalization() {
  try {
    platformLang = langFromTag(getPlayerLanguage())
  } catch (e) {
    platformLang = 'en'
  }
  try {
    onPlayerLanguageChanged.add(({ language }) => {
      platformLang = langFromTag(language)
      checkChanged()
    })
  } catch (e) {
    // no language events on this Explorer: keep what we read
  }
  // the platform answer (phone or desktop) arrives a moment after start, and decides which language source counts
  checkChanged()
}

/** Called every frame by the HUD system so a late platform answer still fires the listeners. */
export const pollLanguage = checkChanged
