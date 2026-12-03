import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { currentLine, JUNO, nextLine, talk } from '../game/intro'
import { session } from '../game/session'
import { Card, OutlineLabel, PAL, PillButton } from './theme'
import { F, Portrait, U } from './dialogue'
import { t as tr } from '../i18n'

// Juno's tutorial box (game/intro.ts writes `talk`): the same panel as her "Talk to Juno" dialogue (hud/dialogue.tsx), with
// her face, name and title, the current line, page dots and Next (or E). The tutorial is short and
// has no Skip. A coaching line that waits for the player to act has no Next and a shorter box. Sits at the bottom centre,
// clear of the top bar and the Options button.
//
// Each change of line plays a switch like an old TV: the box folds shut from top and bottom into a thin glowing line
// across the middle, the line holds for a beat, and the next box opens out of it. The text fades out before the fold and
// back in once the box is nearly open. The first line opens out of the line, and the box folds away when Juno is done.
//
// On a phone it uses the dialogue panel's own smaller scale (U/F in hud/dialogue.tsx).

const CLOSE_MS = 320
const HOLD_MS = 130 // the thin line between two boxes
const OPEN_MS = 400
const SEAM = 0.06 // below this share of the full height the box is drawn as the glowing line

interface Shown {
  line: string
  withNext: boolean
  label: string
  index: number // page dots: this line of `count` (a coaching line has none)
  count: number
}

const anim = { cur: null as Shown | null, prev: null as Shown | null, at: 0 }

/** Note what the box shows now; a different line restarts the switch. */
function track(next: Shown | null) {
  const same = next !== null && anim.cur !== null && next.line === anim.cur.line && next.label === anim.cur.label && next.index === anim.cur.index
  if (same || (next === null && anim.cur === null)) return
  anim.prev = anim.cur
  anim.cur = next
  anim.at = Date.now()
}

const easeIn = (p: number) => p * p * p
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3)
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/** Always mounted (so it can fold away after the last line); `visible` is whether Juno's dialog may show now. */
export const NpcDialog = (props: { visible: boolean }) => {
  const line = props.visible ? currentLine() : null
  const last = talk.index >= talk.lines.length - 1
  track(
    line === null
      ? null
      : { line, withNext: !talk.coach || talk.next, label: last ? tr(talk.cinematic||session.lobbyTour ? 'intro.letsGo' : 'intro.ok') : tr('common.next'), index: talk.index, count: talk.coach ? 0 : talk.lines.length }
  )
  const t = Date.now() - anim.at
  const fold = anim.prev !== null ? CLOSE_MS + HOLD_MS : HOLD_MS
  if (anim.prev !== null && t < CLOSE_MS) {
    // folding shut: the text goes first, then the height
    const p = t / CLOSE_MS
    return <Box shown={anim.prev} k={1 - easeIn(p)} text={clamp01(1 - p * 2.5)} live={false} />
  }
  if (anim.cur === null) {
    // after the last line: the seam fades out
    const p = anim.prev !== null ? clamp01((t - CLOSE_MS) / HOLD_MS) : 1
    return p < 1 && anim.prev !== null ? <Box shown={anim.prev} k={0} text={0} live={false} seamFade={1 - p} /> : null
  }
  if (t < fold) return <Box shown={anim.cur} k={0} text={0} live={false} />
  const p = clamp01((t - fold) / OPEN_MS)
  return <Box shown={anim.cur} k={easeOut(p)} text={clamp01((p - 0.6) / 0.4)} live={p >= 1} />
}

const Box = (props: { shown: Shown; k: number; text: number; live: boolean; seamFade?: number }) => {
  const npc = JUNO
  const { shown } = props
  // the same panel as "Talk to Juno" (hud/dialogue.tsx): face on the left, name and title, the line, dots and the button
  const pad = U(20)
  const portrait = U(124)
  const gap = U(20)
  const width = U(820)
  const height = portrait + pad * 2
  const textW = width - pad * 2 - portrait - gap
  const nameH = U(38)
  const bodyH = U(64)
  const rowH = U(46)
  const seamH = Math.max(3, U(4))
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { bottom: U(34), left: 0 }, width: '100%', height, justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
    >
      {props.k < SEAM ? (
        // the thin glowing line the box folds into and opens out of
        <UiEntity
          uiTransform={{ width, height: seamH, borderRadius: seamH, opacity: props.seamFade ?? 1, pointerFilter: 'none' }}
          uiBackground={{ color: PAL.amber }}
        />
      ) : (
        <Card width={width} height={Math.max(seamH * 3, Math.round(height * props.k))} pad={pad} dir="row" align="flex-start" block>
          {props.text > 0 && npc && (
            <UiEntity uiTransform={{ width: '100%', height: portrait, flexDirection: 'row', alignItems: 'flex-start', opacity: props.text, pointerFilter: 'none' }}>
              <Portrait npc={npc} size={portrait} />
              <UiEntity uiTransform={{ width: textW, height: portrait, margin: { left: gap }, flexDirection: 'column', alignItems: 'flex-start', pointerFilter: 'none' }}>
                <UiEntity uiTransform={{ width: textW, height: nameH, flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
                  <OutlineLabel value={npc.name} fontSize={F(28)} color={PAL.amber} width={U(170)} height={nameH} align="middle-left" />
                  <Label value={tr(npc.title)} fontSize={F(16)} font="sans-serif" color={PAL.dim} textAlign="middle-left" uiTransform={{ width: textW - U(178), height: nameH, margin: { left: U(8) } }} />
                </UiEntity>
                <Label
                  value={shown.line}
                  fontSize={F(19)}
                  font="sans-serif"
                  color={PAL.text}
                  textAlign="top-left"
                  textWrap="wrap"
                  uiTransform={{ width: textW, height: bodyH, margin: { top: U(2) } }}
                />
                <UiEntity uiTransform={{ width: textW, height: rowH, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', pointerFilter: 'none' }}>
                  <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', pointerFilter: 'none' }}>
                    {shown.count > 1 &&
                      Array.from({ length: shown.count }, (_, i) => (
                        <UiEntity
                          key={`intro-dot-${i}`}
                          uiTransform={{ width: U(12), height: U(12), borderRadius: U(6), margin: { right: U(8) }, pointerFilter: 'none' }}
                          uiBackground={{ color: i === shown.index ? PAL.amber : PAL.rimDim }}
                        />
                      ))}
                  </UiEntity>
                  {/* only the settled box takes the press, so a double tap cannot skip the line that is just opening */}
                  {shown.withNext && <PillButton id="intro-next" label={shown.label} width={U(120)} height={rowH} onClick={() => props.live && nextLine()} />}
                </UiEntity>
              </UiEntity>
            </UiEntity>
          )}
        </Card>
      )}
    </UiEntity>
  )
}
