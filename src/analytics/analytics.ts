import { EnvVar, Storage } from '@dcl/sdk/server'
import { getRealm } from '~system/Runtime'
import { signedFetch } from '~system/SignedFetch'
import { tutorialSteps } from '../shared/tutorialSteps'

// Public capture token for Slide Maze (PostHog EU project 412919).
const POSTHOG_KEY = 'phc_xhdpDNVSaz6jhvqCLPbW72xALYd5At6Q6aVdEqmZKpuD'
const sessions = new Map<string, { started: number; steps: Set<number>; completed: boolean }>()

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

export function startSession(wallet: string, level: number, completed: boolean, started: number): void {
  const address = wallet.toLowerCase()
  if (!address || sessions.has(address)) return
  sessions.set(address, { started, steps: new Set(), completed })
  // A player who leaves during the tutorial has no campaign progress on their next visit.
  void (async () => {
    if (!(await analyticsEnabled())) return
    const first = level === 1 && !completed && !(await Storage.player.get<string>(address, 'analyticsVisited'))
    if (first) await Storage.player.set(address, 'analyticsVisited', '1')
    trackServerEvent(address, 'session started', { is_new_user: first, level, tutorial_complete: completed }, started)
  })().catch(() => console.log('[PostHog] Session lookup failed'))
}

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
  for (const [address, { started }] of sessions) {
    if (connected.has(address) || now - started < 5000) continue
    sessions.delete(address)
    trackServerEvent(address, 'session ended', {
      duration_seconds: Math.min(Math.round((now - started) / 1000), 14400),
      source: 'server'
    })
  }
}

// The authoritative server exposes signedFetch even when global fetch is unavailable.
export function trackServerEvent(wallet: string, name: string, properties: Record<string, unknown>, at = Date.now()): void {
  if (!wallet) return
  void analyticsEnabled().then(async active => {
    if (!active) return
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
  }).catch(() => console.log('[PostHog] Capture unavailable'))
}
