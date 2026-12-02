import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { Card, FS, OutlineLabel, PAL, PillButton, S } from './theme'
import { mobile } from './platform'
import { pageText, advanceDialogue, dialogue, isLastPage } from '../game/dialogue'
import type { NpcProfile } from '../game/npcData'
import { t } from '../i18n'

// NPC dialogue: a bubble at the bottom of the screen with the character's face on the left, the name and title above the
// text, page dots and a Next / Close button. Same idea as the Marsh Colony caretaker bubble, built from this HUD's own
// panel and buttons. The face is `portrait` from npcData.ts; until a character has one, a letter badge in their colour stands in.

// On a phone the panel is drawn smaller, so it clears the native touch buttons at the screen edges (same as welcome.tsx).
const PHONE_SCALE = 0.78
export const U = (n: number) => Math.round(S(n) * (mobile() ? PHONE_SCALE : 1))
export const F = (n: number) => Math.round(FS(n) * (mobile() ? PHONE_SCALE : 1))

const hex = (h: string) =>
  Color4.create(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, 1)

export const Portrait = (props: { npc: NpcProfile; size: number }) => {
  const { npc, size } = props
  const frame = U(4)
  return (
    // ice-blue ring, then the face (or the letter badge) inside it
    <UiEntity
      uiTransform={{ width: size, height: size, flexShrink: 0, justifyContent: 'center', alignItems: 'center', borderRadius: Math.round(size / 2), pointerFilter: 'none' }}
      uiBackground={{ color: PAL.rim }}
    >
      {npc.portrait ? (
        <UiEntity
          uiTransform={{ width: size - frame * 2, height: size - frame * 2, pointerFilter: 'none' }}
          uiBackground={{ texture: { src: npc.portrait }, textureMode: 'stretch' }}
        />
      ) : (
        <UiEntity
          uiTransform={{ width: size - frame * 2, height: size - frame * 2, borderRadius: Math.round((size - frame * 2) / 2), justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
          uiBackground={{ color: hex(npc.accent) }}
        >
          <OutlineLabel value={npc.name.charAt(0)} fontSize={Math.round(size * 0.5)} width="100%" height={size - frame * 2} />
        </UiEntity>
      )}
    </UiEntity>
  )
}

export const DialoguePanel = () => {
  const npc = dialogue.npc
  if (!dialogue.open || !npc) return <UiEntity />
  const pad = U(20)
  const portrait = U(124)
  const gap = U(20)
  const width = U(820)
  const height = portrait + pad * 2
  const textW = width - pad * 2 - portrait - gap
  const nameH = U(38)
  const bodyH = U(64)
  const rowH = U(46)
  const last = isLastPage()
  return (
    <UiEntity
      uiTransform={{
        positionType: 'absolute',
        position: { bottom: U(34), left: '50%' },
        margin: { left: -Math.round(width / 2) },
        width,
        height,
        pointerFilter: 'none'
      }}
    >
      <Card width="100%" height="100%" pad={pad} dir="row" align="flex-start" block>
        <Portrait npc={npc} size={portrait} />
        <UiEntity uiTransform={{ width: textW, height: portrait, margin: { left: gap }, flexDirection: 'column', alignItems: 'flex-start', pointerFilter: 'none' }}>
          <UiEntity uiTransform={{ width: textW, height: nameH, flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
            <OutlineLabel value={npc.name} fontSize={F(28)} color={PAL.amber} width={U(170)} height={nameH} align="middle-left" />
            <Label value={t(npc.title)} fontSize={F(16)} font="sans-serif" color={PAL.dim} textAlign="middle-left" uiTransform={{ height: nameH, margin: { left: U(8) } }} />
          </UiEntity>
          <Label
            value={pageText(dialogue.page)}
            fontSize={F(19)}
            font="sans-serif"
            color={PAL.text}
            textAlign="top-left"
            textWrap="wrap"
            uiTransform={{ width: textW, height: bodyH, margin: { top: U(2) } }}
          />
          <UiEntity uiTransform={{ width: textW, height: rowH, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', pointerFilter: 'none' }}>
            <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
              {dialogue.pages.map((_, i) => (
                <UiEntity
                  key={`dot-${i}`}
                  uiTransform={{ width: U(12), height: U(12), borderRadius: U(6), margin: { right: U(8) }, pointerFilter: 'none' }}
                  uiBackground={{ color: i === dialogue.page ? PAL.amber : PAL.rimDim }}
                />
              ))}
            </UiEntity>
            <PillButton id="dialogue-next" label={last ? t('common.close') : t('common.next')} danger={last} width={U(120)} height={rowH} onClick={advanceDialogue} />
          </UiEntity>
        </UiEntity>
      </Card>
    </UiEntity>
  )
}
