import ReactEcs, { ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { engine } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { loading, LOADING_FADE_MS } from '../game/intro'
import { S } from './theme'
import { REV } from './sprites'

// The loading screen shown until the server answers (game/intro.ts owns `loading`): black, with a row of ice cubes that
// hop one after another, squash when they land and cast a little shadow, over "Loading the ice...". It fades out once the
// server has answered, and then Juno greets the player.
//
// Its own renderer over the WHOLE screen (screenInset 'none'), above the HUD and below the portal fade.

const LOADING_Z = 50
const CUBES = 4
const HOP_S = 0.9 // one cube's hop
const STAGGER_S = 0.16 // delay between neighbours

const ICE = Color4.create(0.72, 0.9, 1, 1)
const ICE_EDGE = Color4.create(0.9, 0.98, 1, 1)
const ICE_SHINE = Color4.create(1, 1, 1, 0.85)
const SHADOW = Color4.create(0.45, 0.75, 1, 0.25)

export function setupLoadingOverlay() {
  ReactEcsRenderer.addUiRenderer(engine.addEntity(), () => <LoadingOverlay />, { screenInset: 'none', zIndex: LOADING_Z })
}

const LoadingOverlay = () => {
  const fade = loading.on ? 1 : 1 - (Date.now() - loading.endedAt) / LOADING_FADE_MS
  if (fade <= 0) return null
  const t = Date.now() / 1000
  const size = S(46)
  const gap = S(22)
  const rise = S(40)
  // three characters always (dots, then spaces), so the centred line does not jump as the dots count up
  const n = 1 + (Math.floor(t * 2.5) % 3)
  const dots = '.'.repeat(n) + ' '.repeat(3 - n)
  return (
    <UiEntity
      uiTransform={{ width: '100%', height: '100%', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', opacity: Math.max(0, fade), pointerFilter: 'block' }}
      uiBackground={{ color: Color4.create(0.01, 0.02, 0.05, 1) }}
    >
      <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'flex-end', height: size + rise + S(14), pointerFilter: 'none' }}>
        {Array.from({ length: CUBES }, (_, i) => {
          // 0..1 through this cube's hop; it rests on the ground for the rest of the cycle
          const cycle = HOP_S + STAGGER_S * CUBES
          const p = (((t - i * STAGGER_S) % cycle) + cycle) % cycle / HOP_S
          const air = p < 1 ? Math.sin(p * Math.PI) : 0
          // squash on take-off and landing, stretch at the top
          const squash = p < 1 ? (p < 0.12 || p > 0.88 ? 0.82 : 1 + air * 0.1) : 1
          const h = Math.round(size * squash)
          const w = Math.round(size * (2 - squash))
          return (
            <UiEntity key={`cube${i}`} uiTransform={{ width: size, height: size + rise + S(14), margin: { left: i === 0 ? 0 : gap }, flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', pointerFilter: 'none' }}>
              <UiEntity
                uiTransform={{ width: w, height: h, margin: { bottom: Math.round(air * rise) }, borderRadius: S(9), borderWidth: Math.max(2, S(3)), borderColor: ICE_EDGE, pointerFilter: 'none' }}
                uiBackground={{ color: ICE }}
              >
                <UiEntity
                  uiTransform={{ positionType: 'absolute', position: { top: S(6), left: S(7) }, width: Math.round(w * 0.32), height: S(7), borderRadius: S(4), pointerFilter: 'none' }}
                  uiBackground={{ color: ICE_SHINE }}
                />
              </UiEntity>
              <UiEntity
                uiTransform={{ width: Math.round(size * (1 - air * 0.45)), height: S(7), margin: { top: S(4) }, borderRadius: S(4), pointerFilter: 'none' }}
                uiBackground={{ color: SHADOW }}
              />
            </UiEntity>
          )
        })}
      </UiEntity>
      <UiEntity uiTransform={{ width: S(300), height: S(56), margin: { top: S(22) }, pointerFilter: 'none' }}>
        {/* Lilita One, the UI's lettering, baked into sprites (Labels only have the system fonts): one per dot count (1 to 3) */}
        <UiEntity
          uiTransform={{ width: S(300), height: S(56), pointerFilter: 'none' }}
          uiBackground={{ texture: { src: `${REV}labels/loading_ice_${n}.png` }, textureMode: 'stretch' }}
        />
      </UiEntity>
    </UiEntity>
  )
}
