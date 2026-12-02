import ReactEcs, { Label, UiEntity } from '@dcl/sdk/react-ecs'
import { currentLine, nextLine, NPC_NAME, talk } from '../game/intro'
import { Card, FS, INK, PAL, PillButton, S } from './theme'
import { REV } from './sprites'
import { mobile } from './platform'

// Juno's tutorial box (game/intro.ts writes `talk`): her name, the current line and Next (or E). The tutorial is short and
// has no Skip. A coaching line that waits for the player to act has no Next and a shorter box. Sits at the bottom centre,
// clear of the top bar and the Options button.
//
// Each change of line plays a switch like an old TV: the box folds shut from top and bottom into a thin glowing line
// across the middle, the line holds for a beat, and the next box opens out of it. The text fades out before the fold and
// back in once the box is nearly open. The first line opens out of the line, and the box folds away when Juno is done.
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

/** Always mounted (so it can fold away after the last line); `visible` is whether Juno's dialog may show now. */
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
  const h = S(phone ? (withNext ? 116 : 92) : withNext ? 184 : 140)
  const pad = S(phone ? 10 : 16)
  const btnH = S(phone ? 30 : 38)
  const seamH = Math.max(3, S(4))
  // name tag (name_<npc>.png is 239x133, Lilita One baked with its outline)
  const tagH = S(phone ? 24 : 36)
  const nameH = Math.round(tagH * 0.95)
  const nameW = Math.round(nameH * (239 / 133))
  const tagW = nameW + S(phone ? 16 : 24)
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
              {/* the name tag: a small panel of its own in the box's corner, the name in the UI's lettering */}
              <UiEntity
                uiTransform={{ width: tagW, height: tagH, flexShrink: 0, borderRadius: Math.round(tagH * 0.3), borderWidth: Math.max(2, S(2)), borderColor: PAL.amber, justifyContent: 'center', alignItems: 'center', pointerFilter: 'none' }}
                uiBackground={{ color: INK }}
              >
                <UiEntity uiTransform={{ width: nameW, height: nameH, margin: { top: Math.round(nameH * 0.12) }, pointerFilter: 'none' }} uiBackground={{ texture: { src: `${REV}labels/name_${NPC_NAME.toLowerCase()}.png` }, textureMode: 'stretch' }} />
              </UiEntity>
              <Label
                value={props.shown.line}
                fontSize={FS(phone ? 13 : 18)}
                color={PAL.text}
                font="sans-serif"
                textAlign="top-left"
                textWrap="wrap"
                uiTransform={{ width: '100%', flexGrow: 1, flexShrink: 1, margin: { top: S(phone ? 3 : 6) }, pointerFilter: 'none' }}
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
