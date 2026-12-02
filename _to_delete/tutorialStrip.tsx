import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { CHAPTERS, guide, stopGuide } from '../game/tutorial'
import { Card, FS, PAL, PillButton, S } from './theme'
import { Img, REV } from './sprites'
import { mobile } from './platform'

// The guided tutorial's instruction strip (game/tutorial.ts writes the text): one line of what to do now under the top bar,
// a block icon, progress dots and a Skip button. While the tutorial points at the top-down view, a bouncing arrow sits
// under the Options button.

const DOT_ON = PAL.amber
const DOT_OFF = Color4.create(1, 1, 1, 0.3)

export const TutorialStrip = () => {
  const phone = mobile()
  const w = S(phone ? 760 : 720)
  const h = S(phone ? 92 : 84)
  const iconH = Math.round(h * 0.56)
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: S(84), left: 0 }, width: '100%', height: h, justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
    >
      <Card width={w} height={h} rim={PAL.amber} dir="row" justify="flex-start" pad={S(12)} block>
        <Img file="tutorial/block.png" h={iconH} margin={{ right: S(14) }} />
        <UiEntity uiTransform={{ flexGrow: 1, flexShrink: 1, height: '100%', flexDirection: 'column', justifyContent: 'center', pointerFilter: 'none' }}>
          <Label
            value={guide.text}
            fontSize={FS(phone ? 19 : 17)}
            color={PAL.text}
            font="sans-serif"
            textAlign="middle-left"
            textWrap="wrap"
            uiTransform={{ width: '100%', height: Math.round(h * 0.62), pointerFilter: 'none' }}
          />
          <UiEntity uiTransform={{ flexDirection: 'row', height: S(10), alignItems: 'center', pointerFilter: 'none' }}>
            {Array.from({ length: CHAPTERS }, (_, i) => (
              <UiEntity
                key={`dot${i}`}
                uiTransform={{ width: S(i + 1 === guide.chapter ? 22 : 9), height: S(9), margin: { right: S(6) }, borderRadius: S(5), pointerFilter: 'none' }}
                uiBackground={{ color: i + 1 <= guide.chapter ? DOT_ON : DOT_OFF }}
              />
            ))}
          </UiEntity>
        </UiEntity>
        <PillButton id="guide-skip" label="Skip" width={S(phone ? 100 : 86)} height={S(phone ? 44 : 36)} margin={{ left: S(10) }} onClick={() => stopGuide(true)} />
      </Card>
    </UiEntity>
  )
}

/** A bouncing arrow under the Options button (its spot is fixed in SideButtons: top-right, S(150) wide). */
export const OptionsPointer = () => {
  const size = S(46)
  const bounce = Math.round(Math.abs(Math.sin(Date.now() / 220)) * S(12))
  const optionsBottom = S(10) + Math.round((S(60) - S(42)) / 2) + S(42)
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { top: optionsBottom + S(4) + bounce, right: S(12) + Math.round((S(150) - size) / 2) },
        width: size,
        height: size,
        pointerFilter: 'none'
      }}
      // the chevron points down; flipped, it points up at the button
      uiBackground={{ texture: { src: REV + 'icons/icon_chevron.png' }, textureMode: 'stretch', uvs: [0, 1, 0, 0, 1, 0, 1, 1] }}
    />
  )
}
