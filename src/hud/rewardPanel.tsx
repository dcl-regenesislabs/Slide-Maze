import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { Card, OutlineLabel, PAL, PillButton, S as hudScale } from './theme'
import { mobile } from './platform'
import { Sparkles } from './sprites'
import { t } from '../i18n'
import { rewardById, rewardThumb } from '../shared/rewards'

// "Wearable on its way!" popup, shown when a Rewards dispenser confirms a wearable for this player (game/wearableRewards.ts).
// Thumbnails: rewardThumb() in shared/rewards.ts (cut-out screenshots, warmed by uiTextureCatalog.ts).

const popup = { id: '' } // '' = closed
const queue: string[] = [] // two rewards confirmed together are shown one after the other

export function showRewardPopup(id: string) {
  if (popup.id === id || queue.includes(id)) return
  if (popup.id) queue.push(id)
  else popup.id = id
}
export const rewardPopupOpen = () => popup.id !== ''
const closePopup = () => {
  popup.id = queue.shift() ?? ''
}

export const RewardPanel = () => {
  const r = rewardById(popup.id)
  if (!r) return null
  // The default phone scale makes this card 750px tall on a 720px canvas.
  const S = mobile() ? (n: number) => Math.round(n * 1.1) : hudScale
  const width = S(460)
  const height = S(500)
  const plate = S(210)
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { top: '50%', left: '50%' },
        margin: { top: -Math.round(height / 2), left: -Math.round(width / 2) },
        width,
        height,
        pointerFilter: 'none'
      }}
    >
      <Card width="100%" height="100%" pad={S(22)} block>
        <OutlineLabel value={t('reward.title')} fontSize={S(30)} color={PAL.amber} width="100%" height={S(44)} />
        <UiEntity
          uiTransform={{
            width: plate,
            height: plate,
            margin: { top: S(12), bottom: S(10) },
            borderRadius: S(26),
            borderWidth: S(4),
            borderColor: PAL.rim,
            alignItems: 'center',
            justifyContent: 'center',
            pointerFilter: 'none'
          }}
          uiBackground={{ color: PAL.panelHi }}
        >
          <UiEntity
            uiTransform={{ width: plate - S(20), height: plate - S(20), pointerFilter: 'none' }}
            uiBackground={{ textureMode: 'stretch', texture: { src: rewardThumb(r.id) } }}
          />
        </UiEntity>
        <OutlineLabel value={r.name} fontSize={S(24)} width="100%" height={S(36)} />
        <Label
          value={t('reward.body')}
          fontSize={S(18)}
          textWrap="wrap"
          font="sans-serif"
          color={PAL.dim}
          textAlign="middle-center"
          uiTransform={{ width: '100%', height: S(52), margin: { bottom: S(12) } }}
        />
        <PillButton id="reward-ok" label={t('reward.ok')} width={S(180)} height={S(48)} fontSize={S(20)} accent onClick={closePopup} />
      </Card>
      <Sparkles width={width} size={S(30)} />
    </UiEntity>
  )
}
