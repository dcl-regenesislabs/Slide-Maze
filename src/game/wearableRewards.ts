// Client side of the wearable rewards (src/shared/rewards.ts). The server decides who earned what and sends
// 'claimWearable'; the claim runs here because it POSTs to the Rewards dispenser with this player's wallet as beneficiary.
//
// The dispenser key is the whole authorization (non-captcha dispenser), so the request goes UNSIGNED. signedFetch adds
// the session metadata (realm, origin), which the Rewards API rejects from a preview realm ("Invalid metadata content").
// Same approach as My-Dear-Pet (src/client/wearables.ts there).

import { getPlayer } from '@dcl/sdk/players'
import { engine, InputAction, inputSystem, PointerEventType } from '@dcl/sdk/ecs'
import { signedFetch } from '~system/SignedFetch'
import { room } from '../shared/messages'
import { REWARDS_API, REWARDS_CATALYST, rewardById, rewardReady } from '../shared/rewards'
import { showRewardPopup } from '../hud/rewardPanel'
import { editor, session } from './session'
import { DEBUG_REWARDS } from './debug'

const claiming = new Set<string>() // the server may ask more than once: never claim the same reward twice at a time

type Res = { ok: boolean; status: number; body: string }

async function post(url: string, body: string): Promise<Res> {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
  if (typeof fetch === 'function') {
    try {
      const r = await fetch(url, init)
      return { ok: r.ok, status: r.status, body: await r.text() }
    } catch (e) {
      console.log('[REWARDS] plain fetch unavailable, signing instead', e)
    }
  }
  const r = await signedFetch({ url, init })
  return { ok: r.ok, status: r.status, body: r.body ?? '' }
}

/** The Rewards API's short error code (e.g. campaign_disabled), so a debug toast fits its frame. */
function shortError(body: string): string {
  try {
    const parsed = JSON.parse(body) as { code?: string; error?: string }
    if (parsed.code) return parsed.code
    if (parsed.error) return parsed.error.slice(0, 40)
  } catch {}
  return body.slice(0, 40)
}

async function claim(id: string) {
  const r = rewardById(id)
  if (!rewardReady(r) || claiming.has(id)) return
  const beneficiary = getPlayer()?.userId ?? ''
  if (!beneficiary) return // no wallet yet (guest): the server asks again next time
  claiming.add(id)
  try {
    const res = await post(
      `${REWARDS_API}/${r.campaignId}/rewards`,
      JSON.stringify({ campaign_key: r.campaignKey, beneficiary, catalyst: REWARDS_CATALYST })
    )
    // Only a 2xx whose `data` holds the reward counts. The API's out-of-stock / limit errors read like success
    // ("all rewards have been assigned"), so never judge by the text: an unconfirmed claim stays pending and is retried.
    let ok = false
    if (res.ok) {
      try {
        const parsed = JSON.parse(res.body) as { data?: unknown[] }
        ok = Array.isArray(parsed.data) && parsed.data.length > 0
      } catch {
        ok = false
      }
    }
    if (ok) {
      showRewardPopup(id)
    } else {
      console.log(`[REWARDS] ${id} not confirmed -> ${res.status} ${res.body.slice(0, 200)}`)
      if (DEBUG_REWARDS) {
        session.toastText = `[DEBUG] ${id}: ${res.status} ${shortError(res.body)}` // the full body is in the console
        session.toastUntil = Date.now() + 10000
      }
    }
    room.send('wearableClaimed', { id, ok, detail: ok ? '' : `${res.status}: ${res.body.slice(0, 300)}` })
  } catch (e) {
    console.log('[REWARDS] claim failed', id, e)
    if (DEBUG_REWARDS) {
      session.toastText = `[DEBUG] ${id}: ${String(e).slice(0, 40)}`
      session.toastUntil = Date.now() + 10000
    }
    room.send('wearableClaimed', { id, ok: false, detail: `threw: ${String(e).slice(0, 300)}` })
  } finally {
    claiming.delete(id)
  }
}

export function setupWearableRewards() {
  room.onMessage('claimWearable', (data) => void claim(data.id))
  if (DEBUG_REWARDS) {
    // 1 -> claim the HAT, 2 -> claim the JACKET, 3 / 4 -> preview their popup. Skipped while the editor is open: it uses 1 and 2 for its tools.
    const debugKeys = () => {
      if (editor.open) return
      const pressed = (a: InputAction) => inputSystem.isTriggered(a, PointerEventType.PET_DOWN)
      // 3 / 4: only show the popup (no claim, no mint), to check how it looks
      if (pressed(InputAction.IA_ACTION_5)) return showRewardPopup('hat')
      if (pressed(InputAction.IA_ACTION_6)) return showRewardPopup('jacket')
      const id = pressed(InputAction.IA_ACTION_3) ? 'hat' : pressed(InputAction.IA_ACTION_4) ? 'jacket' : ''
      if (!id) return
      console.log(`[REWARDS][DEBUG] requesting ${id}`)
      session.toastText = `[DEBUG] ${id}: claiming…`
      session.toastUntil = Date.now() + 4000
      room.send('debugGrantWearable', { id })
    }
    engine.addSystem(debugKeys, 3, 'sm-debug-rewards')
  }
}
