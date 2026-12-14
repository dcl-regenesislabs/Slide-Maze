// Wearable rewards (Decentraland Rewards). One campaign, one dispenser per wearable, same setup as My-Dear-Pet:
// the server decides WHO earned WHAT, and the client does the claim (it POSTs to the dispenser with the player's wallet).
// A reward whose campaignKey is still '' is never claimed: the grant stays pending until the key is filled in.

export type RewardId = 'hat' | 'jacket'

export interface WearableReward {
  id: RewardId
  name: string // shown in the toast when it is delivered
  campaignId: string
  // Dispenser key. Not sensitive for a non-captcha dispenser limited to one per wallet (the per-wallet cap and the
  // supply bound any abuse), so it is kept inline like in our other scenes.
  campaignKey: string
}

/** Slide-Maze campaign on decentraland.org/rewards. */
const CAMPAIGN_ID = '6338d29f-b093-4b53-adae-b692bb12e196'

export const WEARABLE_REWARDS: WearableReward[] = [
  // Finish HAT_LEVELS different main levels.
  { id: 'hat', name: 'Slide Maze Hat', campaignId: CAMPAIGN_ID, campaignKey: 'wgN8houBTYaZiDLi2bhdJWM40p+wk0tTra62krsS4ZY=.OoKXJrXFcFL/SFn8FyVoTvRQGY326XWJ8D8JS6/a8kA=' },
  // Publish a level from the editor.
  { id: 'jacket', name: 'Slide Maze Jacket', campaignId: CAMPAIGN_ID, campaignKey: '360QNu+1QjGWQCi2VkUbh2M40p+wk0tTra62krsS4ZY=.94C5lBOeZg1UJ2gEqP6eu1BDvL2gEdWX48mBeonBqAU=' }
]

/** How many different main levels a player must finish to earn the hat. */
export const HAT_LEVELS = 5

/** Delivery POSTs to {REWARDS_API}/{campaignId}/rewards. */
export const REWARDS_API = 'https://rewards.decentraland.org/api/campaigns'
/** Required `catalyst` field: the Rewards API resolves the beneficiary's profile against it. */
export const REWARDS_CATALYST = 'https://realm-provider-ea.decentraland.org'

/** Popup thumbnail: a cut-out screenshot of the wearable (the marketplace thumbnails look poor at this size). */
export const rewardThumb = (id: RewardId) => `assets/images/rewards/${id}.png`
export const REWARD_THUMBS = WEARABLE_REWARDS.map((r) => rewardThumb(r.id)) // warmed with the rest of the UI (hud/uiTextureCatalog.ts)

export const rewardById = (id: string): WearableReward | undefined => WEARABLE_REWARDS.find((r) => r.id === id)
export const rewardReady = (r: WearableReward | undefined): r is WearableReward => !!r && !!r.campaignId && !!r.campaignKey
