// The lobby's painted signs all keep their Creator Hub entities, meshes and poses.
// Keep the original GLB mounted for its entire lifetime. Only the paint changes with language:
// replacing GltfContainer.src during startup caused Bevy to lose the three localized meshes.
import { engine, Entity, GltfContainer, GltfContainerLoadingState, GltfNodeModifiers, Material } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { onLanguageChanged, uiLang } from '../i18n'

const MODELS = ['Leaderboard', 'LevelsPanel', 'EditorPanel', 'CommunityPanel'] as const
const ROOT = 'assets/models/Lobby/signage-textures/'

export function setupLobbySignage() {
  const signs = new Map<(typeof MODELS)[number], Entity>()
  const reported = new Map<Entity, number>()
  const applied = new Map<Entity, string>()
  const apply = () => {
    const lang = uiLang()
    for (const [model, entity] of signs) {
      if (!GltfContainer.has(entity)) continue
      const variant = model === 'EditorPanel' ? 'en' : model === 'Leaderboard' && lang !== 'en' ? 'ranking' : lang
      if (applied.get(entity) === variant) continue
      applied.set(entity, variant)
      if (variant === 'en') {
        // English is baked into the original model, including Editor in every language.
        if (GltfNodeModifiers.has(entity)) GltfNodeModifiers.deleteFrom(entity)
      } else {
        const src = ROOT + model.toLowerCase() + '-' + variant + '.png'
        GltfNodeModifiers.createOrReplace(entity, {
          modifiers: [{
            path: '',
            castShadows: false,
            material: {
              material: {
                $case: 'unlit',
                unlit: {
                  texture: Material.Texture.Common({ src }),
                  diffuseColor: Color4.White(),
                  // Letter cutouts use exactly the same alpha threshold as the GLB.
                  alphaTest: model === 'Leaderboard' ? undefined : .25,
                  castShadows: false
                }
              }
            }
          }]
        })
      }
    }
  }
  onLanguageChanged(apply)
  // The composite can become available after main(). Bind its signs once.
  engine.addSystem(() => {
    let found = false
    for (const model of MODELS) {
      if (signs.has(model)) continue
      const entity = engine.getEntityOrNullByName(model + '.glb')
      if (entity === null || !GltfContainer.has(entity)) continue
      signs.set(model, entity)
      found = true
    }
    if (found) apply()
    // Diagnose a missing model independently from its world-space lighting or placement.
    for (const [model,entity] of signs) {
      const state=GltfContainerLoadingState.getOrNull(entity)?.currentState
      if (state===undefined||reported.get(entity)===state) continue
      reported.set(entity,state)
      if (state===2||state===3) console.error('[Lobby signage]',model,'load failed',state,GltfContainer.get(entity).src)
      else if (state===4) console.log('[Lobby signage]',model,'loaded',GltfContainer.get(entity).src)
    }
  })
}
