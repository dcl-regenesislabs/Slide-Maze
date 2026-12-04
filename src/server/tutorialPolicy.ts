/** Resolve the tutorial for this visit without changing the player's saved history. */
export async function tutorialSeenForVisit(
  readSeen: () => Promise<unknown>,
  readEnv: (key: string) => Promise<string>
): Promise<boolean> {
  const [seen, force] = await Promise.all([
    readSeen(),
    // Storage environment variables can change while the server is running.
    // Read on every new visit; an absent or unavailable flag is disabled.
    readEnv('FORCE_TUTORIAL').catch(() => '')
  ])
  return force.trim().toLowerCase() !== 'true' && !!seen
}
