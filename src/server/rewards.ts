// Wearable grants, per player in Player Storage. The server records what a player earned; the client claims it from the
// dispenser and reports back, and only then is the grant marked delivered. Anything undelivered is asked for again the
// next time the player connects, so a failed claim (no wallet yet, dispenser out of stock...) is retried.

import { Storage } from '@dcl/sdk/server'
import { room } from '../shared/messages'
import { RewardId, rewardById, rewardReady, WEARABLE_REWARDS } from '../shared/rewards'
import { DEBUG_REWARDS } from '../game/debug'

const KEY = 'wearables'
type Grants = Partial<Record<RewardId, { at: number; delivered: boolean }>>

// One queue per player, so two grants arriving together cannot overwrite each other.
const queues = new Map<string, Promise<unknown>>()
// A storage error is logged, never thrown: a reward must not break the result it is attached to (e.g. a publish reply).
function withGrants(address: string, change: (g: Grants) => void | Promise<void>): Promise<void> {
  const prev = queues.get(address) ?? Promise.resolve()
  const run = prev
    .then(async () => change(await load(address)))
    .catch((e) => console.log(`[SERVER] wearable grants for ${address} failed: ${String(e)}`))
  queues.set(address, run)
  return run
}

async function load(address: string): Promise<Grants> {
  const raw = await Storage.player.get<string>(address, KEY)
  if (!raw) return {}
  try {
    const g = JSON.parse(raw)
    return g && typeof g === 'object' ? g : {}
  } catch {
    return {}
  }
}

const save = async (address: string, g: Grants) => {
  if (!(await Storage.player.set(address, KEY, JSON.stringify(g)))) console.log(`[SERVER] could not save wearable grants for ${address}`)
}

/** Asks the client to claim every earned, undelivered reward whose dispenser is configured. */
function askToClaim(address: string, g: Grants) {
  for (const r of WEARABLE_REWARDS) {
    const grant = g[r.id]
    if (grant && !grant.delivered && rewardReady(r)) room.send('claimWearable', { id: r.id }, { to: [address] })
  }
}

/** Records that the player earned this reward (once) and asks for the claim. */
export const grantWearable = (address: string, id: RewardId) =>
  withGrants(address, async (g) => {
    if (!g[id]) {
      g[id] = { at: Date.now(), delivered: false }
      await save(address, g)
      console.log(`[SERVER] ${address} earned the ${id} wearable`)
    }
    askToClaim(address, g)
  })

/** DEBUG_REWARDS only: forget this grant and earn it again, so the claim flow runs on every key press. */
const debugGrant = (address: string, id: RewardId) =>
  withGrants(address, async (g) => {
    const r = rewardById(id)
    if (!r) return
    if (!r.campaignKey) console.log(`[SERVER][DEBUG] ${id}: no campaignKey in src/shared/rewards.ts, it will not be claimed`)
    g[id] = { at: Date.now(), delivered: false }
    await save(address, g)
    console.log(`[SERVER][DEBUG] granted ${id} to ${address}`)
    askToClaim(address, g)
  })

/** On connect: ask again for anything still pending. */
export const requestPendingClaims = (address: string) => withGrants(address, (g) => askToClaim(address, g))

export function setupRewardsServer() {
  // Registered only in debug, so it does not exist in a shipped build.
  if (DEBUG_REWARDS) {
    room.onMessage('debugGrantWearable', async (data, context) => {
      if (context && (data.id === 'hat' || data.id === 'jacket')) await debugGrant(context.from, data.id)
    })
  }
  room.onMessage('wearableClaimed', async (data, context) => {
    if (!context) return
    const address = context.from
    console.log(`[SERVER] wearableClaimed ${data.id} ok=${data.ok} from ${address}${data.ok ? '' : ` -> ${data.detail.slice(0, 300)}`}`)
    if (!data.ok || !rewardById(data.id)) return
    await withGrants(address, async (g) => {
      const grant = g[data.id as RewardId]
      if (!grant || grant.delivered) return
      grant.delivered = true
      await save(address, g)
    })
  })
}
