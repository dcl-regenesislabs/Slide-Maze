import { EnvVar, Storage } from '@dcl/sdk/server'
import { getRealm } from '~system/Runtime'
import { signedFetch } from '~system/SignedFetch'
import { tutorialSteps } from '../shared/tutorialSteps'

// Public capture token for Slide Maze (PostHog EU project 412919).
const POSTHOG_KEY = 'phc_xhdpDNVSaz6jhvqCLPbW72xALYd5At6Q6aVdEqmZKpuD'
const sessions = new Map<string, { started: number; steps: Set<number>; completed: boolean; missedAt?: number }>()

// Mirror the SDK storage environment split. Keep preview and .zone out of production metrics.
let enabled: boolean | undefined
let refreshAt = 0
let pending: Promise<void> | undefined

async function refreshSetting(): Promise<void> {
  const value = (await EnvVar.get('ANALYTICS_ENABLED')).trim().toLowerCase()
  if (value) {
    enabled = ['1', 'true', 'yes', 'on'].includes(value)
  } else if (enabled === undefined) {
    const { realmInfo } = await getRealm({})
    if (realmInfo) enabled = !realmInfo.isPreview && !realmInfo.baseUrl.includes('.zone')
  }
}

async function analyticsEnabled(): Promise<boolean> {
  if (Date.now() >= refreshAt && !pending) {
    refreshAt = Date.now() + 60000
    pending = refreshSetting()
      .catch(() => console.log('[PostHog] Keeping previous setting'))
      .finally(() => { pending = undefined })
  }
  await pending
  return enabled === true
}

// Each job uses at most one fetch at a time, including EnvVar and player storage.
// Leave three shared slots for gameplay. A single win can emit three events,
// so buffer short bursts and drop excess work during an outage.
const MAX_IN_FLIGHT = 2
const MAX_WAITING = 16
const waiting: Array<() => Promise<void>> = []
let inFlight = 0

function schedule(job: () => Promise<void>): void {
  if (inFlight >= MAX_IN_FLIGHT) {
    if (waiting.length < MAX_WAITING) waiting.push(job)
    return
  }
  inFlight++
  void job().catch(() => console.log('[PostHog] Capture unavailable')).finally(() => {
    inFlight--
    const next = waiting.shift()
    if (next) schedule(next)
  })
}

async function firstVisit(address: string): Promise<boolean> {
  try {
    if ((await Storage.player.get<string>(address, 'analyticsVisited')) !== null) return false
  } catch {
    return false // Unknown history must not suppress the session or inflate new users.
  }
  await Storage.player.set(address, 'analyticsVisited', '1').catch(() => false)
  return true
}

export function startSession(wallet: string, level: number, completed: boolean): void {
  const address = wallet.toLowerCase()
  if (!address || sessions.has(address)) return
  const started = Date.now()
  sessions.set(address, { started, steps: new Set(), completed })
  schedule(async () => {
    if (!(await analyticsEnabled())) return
    const first = level === 1 && !completed && (await firstVisit(address))
    await capture(address, 'session started', { is_new_user: first, level, tutorial_complete: completed }, started)
  })
}

// Steps are client-reported observations, not proof of an ordered path. Players
// already in top-down view can legitimately skip the topdown camera transition.
export function tutorialEvent(wallet: string, index?: number): void {
  const session = sessions.get(wallet.toLowerCase())
  if (!session || session.completed) return
  const seconds_in_session = Math.round((Date.now() - session.started) / 1000)
  if (index === undefined) {
    session.completed = true
    trackServerEvent(wallet, 'tutorial completed', { seconds_in_session })
    return
  }
  const step = tutorialSteps[index]
  if (!step || session.steps.has(index)) return
  session.steps.add(index)
  trackServerEvent(wallet, 'tutorial step reached', {
    step, step_index: index, chapter: step === 'lobby' ? 'lobby' : 'level_1', seconds_in_session
  })
}

export function endDisconnectedSessions(connected: Set<string>): void {
  const now = Date.now()
  for (const [address, session] of sessions) {
    if (connected.has(address)) {
      session.missedAt = undefined
      continue
    }
    if (session.missedAt === undefined) {
      session.missedAt = now
      continue
    }
    // Confirm on the second miss without counting the confirmation interval as play.
    const duration = Math.round((session.missedAt - session.started) / 1000)
    sessions.delete(address)
    trackServerEvent(address, 'session ended', {
      duration_seconds: Math.min(duration, 14400),
      source: 'server'
    })
  }
}

export function trackServerEvent(wallet: string, name: string, properties: Record<string, unknown>): void {
  if (!wallet) return
  const at = Date.now()
  schedule(async () => {
    if (await analyticsEnabled()) await capture(wallet, name, properties, at)
  })
}

// Use the same signedFetch transport as SDK server Storage and EnvVar.
async function capture(wallet: string, name: string, properties: Record<string, unknown>, at: number): Promise<void> {
  const response = await signedFetch({
    url: 'https://eu.i.posthog.com/i/v0/e/',
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: POSTHOG_KEY,
        event: name,
        distinct_id: wallet.toLowerCase(),
        timestamp: new Date(at).toISOString(),
        properties: { ...properties, game: 'slidemaze', $lib: 'dcl-sdk7-custom' }
      })
    }
  })
  if (!response.ok) console.log('[PostHog] Capture failed', response.status)
}
