// The lobby's painted signs all keep their Creator Hub entities, meshes and poses.
// Each locale uses a self-contained GLB; portal textures are cropped to the word they actually display.
import { engine, Entity, GltfContainer, GltfContainerLoadingState } from '@dcl/sdk/ecs'
import { onLanguageChanged, uiLang } from '../i18n'

const MODELS = ['Leaderboard', 'LevelsPanel', 'EditorPanel', 'CommunityPanel'] as const
const ROOT = 'assets/models/Lobby/'

export function setupLobbySignage() {
  const signs = new Map<(typeof MODELS)[number], Entity>()
  const reported = new Map<Entity, number>()
  const apply = () => {
    const lang = uiLang()
    for (const [model, entity] of signs) {
      if (!GltfContainer.has(entity)) continue
      const variant = model === 'EditorPanel' ? 'en' : model === 'Leaderboard' && lang !== 'en' ? 'ranking' : lang
      const src = ROOT + model + (variant === 'en' ? '' : '.' + variant) + '.glb'
      if (GltfContainer.get(entity).src !== src) {
        GltfContainer.getMutable(entity).src = src
        reported.delete(entity)
      }
    }
  }
  onLanguageChanged(apply)
  // The composite can become available after main(). Bind its signs once, then only change
  // their sources when the player's language changes.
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
