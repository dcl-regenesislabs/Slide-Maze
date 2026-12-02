import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { currentLine, nextLine, NPC_NAME, talk } from '../game/intro'
import { Card, FS, OutlineLabel, PAL, PillButton, S } from './theme'
import { mobile } from './platform'

// Frost's dialog box (game/intro.ts writes `talk`): his name, the current line and Next (or E). The tutorial is short and
// has no Skip. A coaching line that waits for the player to act has no Next and a shorter box. Sits at the bottom centre,
// clear of the top bar and the Options button.
//
// Each change of line plays a switch like an old TV: the box folds shut from top and bottom into a thin glowing line
// across the middle, the line holds for a beat, and the next box opens out of it. The text fades out before the fold and
// back in once the box is nearly open. The first line opens out of the line, and the box folds away when Frost is done.
//
// S() draws everything 1.5x on a phone for thumb-sized targets; this box would then cover half the screen, so the phone
// numbers below are its own, compact sizes (in S units).

const CLOSE_MS = 320
const HOLD_MS = 130 // the thin line between two boxes
const OPEN_MS = 400
const SEAM = 0.06 // below this share of the full height the box is drawn as the glowing line

interface Shown {
  line: string
  withNext: boolean
  label: string
}

const anim = { cur: null as Shown | null, prev: null as Shown | null, at: 0 }

/** Note what the box shows now; a different line restarts the switch. */
function track(next: Shown | null) {
  const same = next !== null && anim.cur !== null && next.line === anim.cur.line && next.label === anim.cur.label
  if (same || (next === null && anim.cur === null)) return
  anim.prev = anim.cur
  anim.cur = next
  anim.at = Date.now()
}

const easeIn = (p: number) => p * p * p
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3)
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))

/** Always mounted (so it can fold away after the last line); `visible` is whether Frost's dialog may show now. */
export const NpcDialog = (props: { visible: boolean }) => {
  const line = props.visible ? currentLine() : null
  const last = talk.index >= talk.lines.length - 1
  track(line === null ? null : { line, withNext: !talk.coach || talk.next, label: last ? (talk.cinematic ? "Let's go!" : 'OK') : 'Next' })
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
  const phone = mobile()
  const withNext = props.shown.withNext
  const w = S(phone ? 560 : 760)
  const h = S(phone ? (withNext ? 104 : 80) : withNext ? 172 : 128)
  const pad = S(phone ? 10 : 16)
  const btnH = S(phone ? 30 : 38)
  const seamH = Math.max(3, S(4))
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { bottom: S(phone ? 10 : 40), left: 0 }, width: '100%', height: h, justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
    >
      {props.k < SEAM ? (
        // the thin glowing line the box folds into and opens out of
        <UiEntity
          uiTransform={{ width: w, height: seamH, borderRadius: seamH, opacity: props.seamFade ?? 1, pointerFilter: 'none' }}
          uiBackground={{ color: PAL.amber }}
        />
      ) : (
        <Card width={w} height={Math.max(seamH * 3, Math.round(h * props.k))} rim={PAL.amber} dir="column" align="flex-start" justify="flex-start" pad={pad} block>
          {props.text > 0 && (
            <UiEntity uiTransform={{ width: '100%', height: '100%', flexDirection: 'column', opacity: props.text, pointerFilter: 'none' }}>
              <OutlineLabel value={NPC_NAME} fontSize={FS(phone ? 14 : 20)} color={PAL.amber} width="100%" height={S(phone ? 18 : 28)} align="middle-left" />
              <Label
                value={props.shown.line}
                fontSize={FS(phone ? 13 : 18)}
                color={PAL.text}
                font="sans-serif"
                textAlign="top-left"
                textWrap="wrap"
                uiTransform={{ width: '100%', flexGrow: 1, flexShrink: 1, margin: { top: S(phone ? 2 : 6) }, pointerFilter: 'none' }}
              />
              {withNext && (
                <UiEntity uiTransform={{ width: '100%', height: btnH, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', pointerFilter: 'none' }}>
                  {/* only the settled box takes the press, so a double tap cannot skip the line that is just opening */}
                  <PillButton id="intro-next" label={props.shown.label} accent width={S(phone ? 96 : 130)} height={btnH} onClick={() => props.live && nextLine()} />
                </UiEntity>
              )}
            </UiEntity>
          )}
        </Card>
      )}
    </UiEntity>
  )
}
