// Injectable storage boundary: server routes stay small and the persistence/race behavior can
// be exercised in Node without a running Explorer or network service.
import {
  CommunityCatalog, COMMUNITY_LEVEL_PREFIX, COMMUNITY_VOTE_PREFIX, MAX_PUBLISHED_LEVELS, PublishedCommunityLevel,
  CommunityVote, VoteRecord, communityLevelKey, communityVoteKey, normalizePublished, normalizeVote,
  validId, validAddress, validVote
} from '../shared/community'

export interface CommunityStorage {
  getValues(options: { prefix: string; limit: number; offset: number }): Promise<{
    data: { key: string; value: unknown }[]
    pagination: { total: number; offset: number }
  }>
  set(key: string, value: unknown): Promise<boolean>
}

const REFRESH_MS = 60_000
export class CommunityRepository {
  private catalog = new CommunityCatalog()
  private loadedAt: number | null = null
  private loading: Promise<void> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private storage: CommunityStorage, private now = Date.now) {}

  private async scan(prefix: string, receive: (key: string, value: unknown) => void) {
    let offset = 0
    for (;;) {
      const page = await this.storage.getValues({ prefix, limit: 100, offset })
      for (const row of page.data) receive(row.key, row.value)
      offset += page.data.length
      if (offset >= page.pagination.total) return
      if (page.data.length === 0) throw new Error('Incomplete community storage page')
    }
  }

  private ready(): Promise<void> {
    if (this.loadedAt !== null && this.now() - this.loadedAt < REFRESH_MS) return Promise.resolve()
    if (!this.loading) {
      this.loading = (async () => {
        // Merge rather than replace: a stale storage listing must not erase a newer confirmed vote
        // or a newly published immutable level from this live server.
        await this.scan(COMMUNITY_LEVEL_PREFIX, (key, value) => {
          const level = normalizePublished(value)
          if (level && key === communityLevelKey(level.id)) this.catalog.add(level)
        })
        await this.scan(COMMUNITY_VOTE_PREFIX, (key, value) => {
          const record = normalizeVote(value)
          if (record && key === communityVoteKey(record.id, record.address)) this.catalog.applyVote(record)
        })
        this.loadedAt = this.now()
      })().finally(() => { this.loading = null })
    }
    return this.loading
  }

  private serialize<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn)
    this.queue = next.catch(() => undefined)
    return next
  }

  async page(query: string, offset: number, address: string) {
    await this.ready()
    return this.catalog.page(query, offset, address)
  }
  async detail(id: string, address: string) {
    await this.ready()
    return this.catalog.detail(id, address)
  }
  async random(address: string, exclude: string) {
    await this.ready()
    return this.catalog.random(address, exclude)
  }
  async randomSelection(address: string, exclude: string) {
    await this.ready()
    return this.catalog.randomSelection(address, exclude)
  }

  /** An absolute vote, never an increment. Only a confirmed persistent write changes the live total. */
  vote(id: string, address: string, vote: CommunityVote) {
    return this.serialize(async () => {
      if (!validId(id) || !validAddress(address) || !validVote(vote)) return null
      await this.ready()
      if (!this.catalog.get(id)) return null
      if (this.catalog.voteFor(id, address) !== vote) {
        const old = this.catalog.voteRecord(id, address)
        const record: VoteRecord = { id, address: address.toLowerCase(), vote, at: Math.max(this.now(), (old?.at ?? 0) + 1) }
        if (!(await this.storage.set(communityVoteKey(id, address), record))) return null
        this.catalog.applyVote(record)
      }
      return this.catalog.detail(id, address)
    })
  }

  /** Serialize cap enforcement with publication. Existing immutable IDs are
   * idempotent even when the creator has reached the cap. A creator's public names are unique: another layout under
   * a name they already published is refused ('nameTaken'), so the catalog never lists two same-titled entries of one
   * creator. */
  publishVerifiedStatus(value: PublishedCommunityLevel): Promise<'published'|'limit'|'invalid'|'storage'|'nameTaken'> {
    return this.serialize(async () => {
      const level = normalizePublished(value)
      if (!level) return 'invalid'
      await this.ready()
      const existing = this.catalog.get(level.id)
      if (existing) return existing.owner === level.owner && existing.code === level.code && existing.name === level.name ? 'published' : 'invalid'
      if (this.catalog.countByOwner(level.owner) >= MAX_PUBLISHED_LEVELS) return 'limit'
      if (this.catalog.ownerHasName(level.owner, level.name)) return 'nameTaken'
      if (!(await this.storage.set(communityLevelKey(level.id), level))) return 'storage'
      this.catalog.add(level)
      return 'published'
    })
  }

  async publishVerified(value: PublishedCommunityLevel): Promise<boolean> {
    return (await this.publishVerifiedStatus(value)) === 'published'
  }
}
