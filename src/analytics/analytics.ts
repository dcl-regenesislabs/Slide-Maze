// Single choke point for PostHog tracking, mirroring the pattern used in cozy-farm / dead-surge / towerOfMadness.
//
// TODO before merging: replace POSTHOG_KEY with the real ingest key for the "Slide Maze" PostHog project
// (create the project in PostHog first, then copy its `phc_...` token here). Until that's done this module
// is inert: ENABLED stays false and every call is a no-op, so it's safe to merge/deploy with the placeholder.

const POSTHOG_KEY = 'phc_REPLACE_ME_WITH_SLIDE_MAZE_PROJECT_KEY'
const POSTHOG_HOST = 'eu.i.posthog.com'
const GAME_ID = 'slidemaze'
const ENABLED = !POSTHOG_KEY.includes('REPLACE_ME')

/**
 * Server-side tracking: takes an explicit wallet address, safe to call from server.ts.
 * Fire-and-forget — never throws, never blocks a message handler.
 */
export function trackServerEvent(wallet: string, name: string, properties: Record<string, unknown> = {}): void {
  if (!ENABLED || !wallet) return
  fetch(`https://${POSTHOG_HOST}/i/v0/e/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: POSTHOG_KEY,
      event: name,
      distinct_id: wallet,
      timestamp: new Date().toISOString(),
      properties: { game: GAME_ID, ...properties }
    })
  }).catch(() => {})
}
