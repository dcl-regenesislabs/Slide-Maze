// Public capture token for Slide Maze (PostHog EU project 412919).
const POSTHOG_KEY = 'phc_xhdpDNVSaz6jhvqCLPbW72xALYd5At6Q6aVdEqmZKpuD'
const sessions = new Map<string, number>()

export function startSession(wallet: string): void {
  const address = wallet.toLowerCase()
  if (!address || sessions.has(address)) return
  sessions.set(address, Date.now())
  trackServerEvent(address, 'session started')
}

export function endDisconnectedSessions(connected: Set<string>): void {
  const now = Date.now()
  for (const [address, started] of sessions) {
    // Allow identity replication to catch up with the first progress request.
    if (connected.has(address) || now - started < 5000) continue
    sessions.delete(address)
    trackServerEvent(address, 'session ended', {
      duration_seconds: Math.min(Math.round((now - started) / 1000), 14400),
      source: 'server'
    })
  }
}

export function trackServerEvent(wallet: string, name: string, properties: Record<string, unknown> = {}): void {
  if (!wallet) return
  fetch('https://eu.i.posthog.com/i/v0/e/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: POSTHOG_KEY,
      event: name,
      distinct_id: wallet.toLowerCase(),
      timestamp: new Date().toISOString(),
      properties: { ...properties, game: 'slidemaze' }
    })
  }).then(response => {
    if (!response.ok) console.log('[PostHog] Capture failed', response.status)
  }).catch(() => console.log('[PostHog] Capture unavailable'))
}
