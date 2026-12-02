// NPC dialogue state. The panel that draws it is hud/dialogue.tsx; npcs.ts opens it on a click and reads `open` / `npc` to
// decide when an NPC plays its talk animation. Kept in game/ (not hud/) so the game code never imports the HUD.

import type { NpcProfile } from './npcData'
import { Args, t } from '../i18n'

/** One page of a conversation: a text key (src/i18n/*.ts) and its values, translated when drawn. */
export type Page = { key: string; args?: Args }

export const dialogue: { open: boolean; npc: NpcProfile | null; pages: Page[]; page: number; openedAt: number } = {
  open: false,
  npc: null,
  pages: [],
  page: 0,
  openedAt: 0
}

export function openDialogue(npc: NpcProfile, pages: Page[]) {
  dialogue.npc = npc
  dialogue.pages = pages
  dialogue.page = 0
  dialogue.open = true
  dialogue.openedAt = Date.now()
}

/** A page's text in the UI language ('' past the end). */
export const pageText = (i: number): string => {
  const p = dialogue.pages[i]
  return p ? t(p.key, p.args) : ''
}

export const isLastPage = () => dialogue.page >= dialogue.pages.length - 1

/** Next page, or close after the last one. */
export function advanceDialogue() {
  if (!dialogue.open) return
  if (isLastPage()) closeDialogue()
  else {
    dialogue.page++
    dialogue.openedAt = Date.now()
  }
}

export function closeDialogue() {
  dialogue.open = false
}

/** The first-visit tutorial (intro.ts) talks through Juno in its own box: while it does, a click on an NPC opens nothing. */
export const npcGate = { busy: false }

/** Ask an NPC to play its talk clip once (the tutorial's lines use it); npcs.ts reads it. */
export const npcTalkPoke: { id: string; at: number } = { id: '', at: 0 }
export function pokeNpcTalk(id: string) {
  npcTalkPoke.id = id
  npcTalkPoke.at = Date.now()
}
