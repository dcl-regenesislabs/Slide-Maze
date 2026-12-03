// Community catalog wire/storage contract. Private editor drafts are deliberately not part of this catalog.
import { parseLevel, Level } from '../game/grid'
import { decodeLevelCode } from '../game/levelCode'
import { cleanName } from './names'
import { levelBudget } from './levelBudget'

export const COMMUNITY_PAGE_SIZE = 10
export const MAX_PUBLISHED_LEVELS = 20
export const COMMUNITY_MAX_SIZE = 31
export const COMMUNITY_MAX_QUERY = 4096
// Share codes may be long but are ASCII; arbitrary search text remains bounded well below the message cap.
export function normalizeCommunityQuery(value: string): string {
  const trimmed = value.trim()
  return trimmed.startsWith('SM1-') && /^[\x20-\x7e]+$/.test(trimmed)
    ? trimmed.slice(0, COMMUNITY_MAX_QUERY)
    : Array.from(trimmed).slice(0, 80).join('')
}
export const COMMUNITY_LEVEL_PREFIX = 'community-v1-level-'
export const COMMUNITY_VOTE_PREFIX = 'community-v1-vote-'
export type CommunityVote = -1 | 0 | 1
export interface PublishedCommunityLevel {
  id: string
  owner: string
  name: string
  author: string
  code: string
  publishedAt: number
}
export interface CommunitySummary {
  id: string
  name: string
  author: string
  likes: number
  dislikes: number
  vote: CommunityVote
}
export interface CommunityDetail extends CommunitySummary { code: string }
export interface CommunityPage { items: CommunitySummary[]; total: number; offset: number }
export interface CommunityRandomSelection { detail: CommunityDetail; page: CommunityPage }

/** Carousel navigation wraps across the entire result set, not just the loaded page. */
export function communityCycleTarget(offset: number, index: number, total: number, direction: -1 | 1) {
  if (total < 2) return null
  const target = (offset + index + direction + total) % total
  const pageOffset = Math.floor(target / COMMUNITY_PAGE_SIZE) * COMMUNITY_PAGE_SIZE
  return { offset: pageOffset, index: target - pageOffset }
}

export const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id)
export const validAddress = (address: unknown): address is string => typeof address === 'string' && /^0x[0-9a-fA-F]{40}$/.test(address)
export const validVote = (vote: unknown): vote is CommunityVote => vote === -1 || vote === 0 || vote === 1

/** Size-check before decoding, so a malformed/oversized stored code cannot allocate an enormous grid. */
export function parseCommunityCode(name: string, code: string): Level {
  if (typeof code !== 'string' || code.length > 4096) throw new Error('Invalid level code')
  const parts = code.trim().split('-')
  const size = /^([0-9]{1,2})x([0-9]{1,2})$/.exec(parts[1] ?? '')
  if (parts.length !== 4 || !size) throw new Error('Invalid level size')
  const w = Number(size[1]), h = Number(size[2])
  if (w < 3 || h < 3 || w > COMMUNITY_MAX_SIZE || h > COMMUNITY_MAX_SIZE) throw new Error('Level outside supported size')
  const encoded = parts[2].split('/')
  if (encoded.length !== h) throw new Error('Invalid row count')
  for (const row of encoded) {
    let width = 0, used = 0
    for (const m of row.matchAll(/([^0-9])([0-9]*)/g)) {
      const run = m[2] === '' ? 1 : Number(m[2])
      if (!Number.isInteger(run) || run < 1 || run > w) throw new Error('Invalid tile count')
      width += run
      used += m[0].length
      if (width > w) throw new Error('Invalid row width')
    }
    if (width !== w || used !== row.length) throw new Error('Invalid row')
  }
  const level=parseLevel(name, decodeLevelCode(code))
  if(!levelBudget(level.rows).ok)throw new Error('Level exceeds the model budget')
  return level
}

export function normalizePublished(value: unknown): PublishedCommunityLevel | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<PublishedCommunityLevel>
  if (!validId(v.id) || !validAddress(v.owner) || typeof v.name !== 'string' || typeof v.author !== 'string' ||
      typeof v.code !== 'string' || typeof v.publishedAt !== 'number' || !Number.isFinite(v.publishedAt) || v.publishedAt <= 0) return null
  const name = cleanName(v.name)
  const author = cleanName(v.author)
  if (!name || !author) return null
  try { parseCommunityCode(name, v.code) } catch { return null }
  return { id: v.id, owner: v.owner.toLowerCase(), name, author, code: v.code, publishedAt: v.publishedAt }
}

export interface VoteRecord { id: string; address: string; vote: CommunityVote; at: number }
export const communityLevelKey = (id: string) => COMMUNITY_LEVEL_PREFIX + id
export const communityVoteKey = (id: string, address: string) => COMMUNITY_VOTE_PREFIX + id + ':' + address.toLowerCase()
export function normalizeVote(value: unknown): VoteRecord | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<VoteRecord>
  if (!validId(v.id) || !validAddress(v.address) || !validVote(v.vote) || typeof v.at !== 'number' || !Number.isFinite(v.at) || v.at <= 0) return null
  return { id: v.id, address: v.address.toLowerCase(), vote: v.vote, at: v.at }
}

/** Pure catalog for deterministic ranking/search and a single vote per address per level. */
export class CommunityCatalog {
  private levels = new Map<string, PublishedCommunityLevel>()
  private votes = new Map<string, VoteRecord>()
  private totals = new Map<string, { likes: number; dislikes: number }>()

  private ownerCounts = new Map<string,number>()
  add(level: PublishedCommunityLevel) {
    if(this.levels.has(level.id))return
    this.levels.set(level.id,level)
    const owner=level.owner.toLowerCase()
    this.ownerCounts.set(owner,(this.ownerCounts.get(owner)??0)+1)
  }
  countByOwner(owner:string){return this.ownerCounts.get(owner.toLowerCase())??0}
  /** Whether this creator already has a published level under this name (ignoring case and surrounding spaces). */
  ownerHasName(owner:string,name:string){
    const o=owner.toLowerCase(),n=name.trim().toLowerCase()
    for(const level of this.levels.values()) if(level.owner.toLowerCase()===o&&level.name.trim().toLowerCase()===n) return true
    return false
  }
  get(id: string) { return this.levels.get(id) }
  voteRecord(id: string, address: string) { return this.votes.get(communityVoteKey(id, address)) }
  voteFor(id: string, address: string): CommunityVote { return this.voteRecord(id, address)?.vote ?? 0 }
  applyVote(record: VoteRecord) {
    const key = communityVoteKey(record.id, record.address)
    const old = this.votes.get(key)
    if (old && old.at >= record.at) return
    const counts = this.totals.get(record.id) ?? { likes: 0, dislikes: 0 }
    if (old?.vote === 1) counts.likes--
    if (old?.vote === -1) counts.dislikes--
    if (record.vote === 1) counts.likes++
    if (record.vote === -1) counts.dislikes++
    this.totals.set(record.id, counts)
    this.votes.set(key, record)
  }
  summary(level: PublishedCommunityLevel, address: string): CommunitySummary {
    const counts = this.totals.get(level.id) ?? { likes: 0, dislikes: 0 }
    return { id: level.id, name: level.name, author: level.author, ...counts, vote: this.voteFor(level.id, address) }
  }
  detail(id: string, address: string): CommunityDetail | null {
    const level = this.levels.get(id)
    return level ? { ...this.summary(level, address), code: level.code } : null
  }
  private ranked(query: string, address: string): CommunitySummary[] {
    const cleaned = normalizeCommunityQuery(query)
    const q = cleaned.toLowerCase()
    return [...this.levels.values()].filter((l) => !q || l.name.toLowerCase().includes(q) ||
      l.author.toLowerCase().includes(q) || l.id.toLowerCase() === q || l.code === cleaned)
      .map((l) => ({ level: l, item: this.summary(l, address) }))
      .sort((a,b) => b.item.likes-a.item.likes || a.item.dislikes-b.item.dislikes ||
        b.level.publishedAt-a.level.publishedAt || (a.level.id < b.level.id ? -1 : a.level.id === b.level.id ? 0 : 1))
      .map(e=>e.item)
  }
  private slicePage(ordered: CommunitySummary[], offset: number): CommunityPage {
    const total = ordered.length
    const last = Math.max(0, Math.floor((total-1)/COMMUNITY_PAGE_SIZE)*COMMUNITY_PAGE_SIZE)
    const start = Math.min(last, Math.max(0, Math.floor(offset/COMMUNITY_PAGE_SIZE)*COMMUNITY_PAGE_SIZE))
    return { items: ordered.slice(start,start+COMMUNITY_PAGE_SIZE), total, offset: start }
  }
  page(query: string, offset: number, address: string): CommunityPage {
    return this.slicePage(this.ranked(query,address),offset)
  }
  random(address: string, exclude: string, rng = Math.random): CommunityDetail | null {
    const all = [...this.levels.keys()]
    const candidates = all.length > 1 ? all.filter(id => id !== exclude) : all
    if (!candidates.length) return null
    const index = Math.min(candidates.length-1, Math.max(0, Math.floor(rng()*candidates.length)))
    return this.detail(candidates[index], address)
  }
  /** Return the random level together with its actual ranked page, so the client
   * can preview it and continue browsing normally even if it was outside its old page. */
  randomSelection(address: string, exclude: string, rng = Math.random): CommunityRandomSelection | null {
    const detail = this.random(address,exclude,rng)
    if (!detail) return null
    const ordered = this.ranked('',address)
    const index = ordered.findIndex(item=>item.id===detail.id)
    if (index < 0) return null
    return { detail, page: this.slicePage(ordered,index) }
  }
}
