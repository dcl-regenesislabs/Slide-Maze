// The lobby's painted signs all keep their Creator Hub entities, meshes and poses.
// The language variants differ only in their external texture URI (three portals share one atlas).
import { engine, Entity, GltfContainer } from '@dcl/sdk/ecs'
import { onLanguageChanged, uiLang } from '../i18n'

const MODELS = ['Leaderboard', 'LevelsPanel', 'EditorPanel', 'CommunityPanel'] as const
const ROOT = 'assets/models/Lobby/'

export function setupLobbySignage() {
  const signs = new Map<(typeof MODELS)[number], Entity>()
  const apply = () => {
    const lang = uiLang()
    for (const [model, entity] of signs) {
      if (!GltfContainer.has(entity)) continue
      const variant = model === 'Leaderboard' && lang !== 'en' ? 'ranking' : lang
      const src = ROOT + model + (variant === 'en' ? '' : '.' + variant) + '.glb'
      if (GltfContainer.get(entity).src !== src) GltfContainer.getMutable(entity).src = src
    }
  }
  onLanguageChanged(apply)
  // The composite can become available after main(). Bind its signs once, then only change
  // their sources when the player's language changes.
  engine.addSystem(() => {
    if (signs.size === MODELS.length) return
    let found = false
    for (const model of MODELS) {
      if (signs.has(model)) continue
      const entity = engine.getEntityOrNullByName(model + '.glb')
      if (entity === null || !GltfContainer.has(entity)) continue
      signs.set(model, entity)
      found = true
    }
    if (found) apply()
  })
}
