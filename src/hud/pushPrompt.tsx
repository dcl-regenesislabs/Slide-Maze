import ReactEcs, { UiEntity } from '@dcl/sdk/react-ecs'
import { FS, OutlineLabel, PAL, S } from './theme'
import { Img } from './sprites'
import { mobile } from './platform'
import { pushPrompt } from '../game/world'
import { t } from '../i18n'
import { coachWantsPush, talk } from '../game/intro'

// Shown at the bottom of the screen while the avatar stands against a block it can push.
// Desktop: one baked "[E] to push" pill (hud/prompt_e_push.png).
// Phone: "Tap to push" next to the block icon (the icon of the action button that appears then, see hud/index.ts),
// only until the first push: after that the button alone is enough.

/** The phone's "Tap to push" hint is retired after the first push (set by the HUD system in hud/index.ts). */
export const phoneHint = { done: false }

export const PushPrompt = () => {
  // hidden while a push is winding up, sliding or cooling down (the button stays, see hud/index.ts)
  if (pushPrompt.block < 0 || pushPrompt.busy) return null
  if (mobile() && phoneHint.done) return null
  // during the level 1 coach it gently grows and shrinks to catch the eye, and sits above the coaching line (hud/npcDialog.tsx)
  const coach = coachWantsPush() && talk.open
  const k = coach ? 1 + 0.08 * (0.5 - 0.5 * Math.cos((Date.now() / 1000) * Math.PI * 2 * 1.3)) : 1
  const h = Math.round(S(56) * k)
  const bottom = coach ? S(mobile() ? 170 : 214) : S(mobile() ? 150 : 110) // the coach's panel (hud/npcDialog.tsx) tops out near S(198), x0.78 on a phone
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { bottom, left: 0 },
        width: '100%',
        flexDirection: 'row',
        justifyContent: 'center',
        pointerFilter: 'none'
      }}
    >
      {mobile() ? (
        <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
          <Img file="tutorial/block.png" h={Math.round(S(46) * k)} margin={{ right: S(10) }} />
          <OutlineLabel value={t('push.tap')} fontSize={Math.round(FS(26) * k)} color={PAL.amber} width={Math.round(S(170) * k)} height={Math.round(S(46) * k)} align="middle-left" />
        </UiEntity>
      ) : (
        <Img file="hud/prompt_e_push.png" h={h} />
      )}
    </UiEntity>
  )
}
