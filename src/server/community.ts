// Authoritative public catalog. One independently stored vote per level/wallet, so two voters
// can never overwrite each other's totals. Storage errors are reported, not treated as an empty catalog.
import { Storage } from '@dcl/sdk/server'
import { room } from '../shared/messages'
import { CommunityVote, normalizeCommunityQuery, PublishedCommunityLevel, validAddress, validId, validVote } from '../shared/community'
import { CommunityRepository } from './communityRepository'

const repository = new CommunityRepository(Storage)
const lastVoteAt = new Map<string, number>()
const lastReadAt = new Map<string, number>()
const READ_INTERVAL_MS = 150
const VOTE_INTERVAL_MS = 600

/**
 * Publication contract for #59. Call ONLY after the editor's server-side solve gate verifies
 * this exact immutable layout/revision. Do not publish directly from the saveLevel draft handler.
 * The editor publication handler verifies the transcript before calling this.
 */
export const publishVerifiedCommunityLevel = (value: PublishedCommunityLevel) => repository.publishVerified(value)

function allow(map: Map<string, number>, key: string, interval: number) {
  const now = Date.now()
  if (now - (map.get(key) ?? 0) < interval) return false
  map.set(key, now)
  // Drop old rate-limit entries opportunistically.
  if (map.size > 2000) for (const [address, at] of map) if (now - at > 60_000) map.delete(address)
  return true
}

export function setupCommunityServer() {
  room.onMessage('requestCommunityPage', async (data, context) => {
    if (!context || !validAddress(context.from)) return
    const to = [context.from]
    try {
      if (!allow(lastReadAt, context.from + ':page', READ_INTERVAL_MS)) throw new Error('rate limit')
      const query = normalizeCommunityQuery(data.query)
      const offset = Number.isSafeInteger(data.offset) ? Math.max(0, data.offset) : 0
      room.send('communityPage', { request: data.request, ok: true, json: JSON.stringify(await repository.page(query, offset, context.from)) }, { to })
    } catch (error) {
      console.log('[SERVER] Community page unavailable', String(error))
      room.send('communityPage', { request: data.request, ok: false, json: '' }, { to })
    }
  })
  room.onMessage('requestCommunityLevel', async (data, context) => {
    if (!context || !validAddress(context.from)) return
    const to = [context.from]
    try {
      if (!validId(data.id) || !allow(lastReadAt, context.from + ':detail', READ_INTERVAL_MS)) throw new Error('Invalid or rate limited')
      const detail = await repository.detail(data.id, context.from)
      room.send('communityLevel', { request: data.request, ok: !!detail, json: detail ? JSON.stringify(detail) : '' }, { to })
    } catch {
      room.send('communityLevel', { request: data.request, ok: false, json: '' }, { to })
    }
  })
  room.onMessage('requestRandomCommunity', async (data, context) => {
    if (!context || !validAddress(context.from)) return
    const to = [context.from]
    try {
      if (!allow(lastReadAt, context.from + ':random', READ_INTERVAL_MS)) throw new Error('rate limit')
      const selection = await repository.randomSelection(context.from, validId(data.exclude) ? data.exclude : '')
      room.send('communityLevel', { request: data.request, ok: !!selection, json: selection ? JSON.stringify(selection) : '' }, { to })
    } catch {
      room.send('communityLevel', { request: data.request, ok: false, json: '' }, { to })
    }
  })
  room.onMessage('voteCommunity', async (data, context) => {
    if (!context || !validAddress(context.from)) return
    const address = context.from.toLowerCase(), to = [context.from]
    try {
      if (!validId(data.id) || !validVote(data.vote) || !allow(lastVoteAt, address, VOTE_INTERVAL_MS)) throw new Error('Invalid vote')
      const detail = await repository.vote(data.id, address, data.vote as CommunityVote)
      room.send('communityVote', { request: data.request, ok: !!detail, json: detail ? JSON.stringify(detail) : '' }, { to })
    } catch {
      room.send('communityVote', { request: data.request, ok: false, json: '' }, { to })
    }
  })
}
