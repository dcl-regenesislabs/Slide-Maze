// The lobby's painted signs keep their Creator Hub entities and meshes.
// Keep the original GLB mounted for its entire lifetime. Only the paint changes with language:
// replacing GltfContainer.src during startup caused Bevy to lose the three localized meshes.
import { engine, Entity, GltfContainer, GltfContainerLoadingState, GltfNodeModifiers, Material, Transform } from '@dcl/sdk/ecs'
import { Color4 } from '@dcl/sdk/math'
import { lobbyCutout } from './lobbyCutout'
import { isUnityDesktop, mobile, resolvePlatform } from '../hud/platform'
import { onLanguageChanged, uiLang } from '../i18n'

const MODELS = ['Leaderboard', 'LevelsPanel', 'EditorPanel', 'CommunityPanel'] as const
const ROOT = 'assets/models/Lobby/signage-textures/'

export function setupLobbySignage() {
  const signs = new Map<(typeof MODELS)[number], Entity>()
  const reported = new Map<Entity, number>()
  const applied = new Map<Entity, string>()
  let platformReady = false
  const apply = () => {
    const lang = uiLang()
    for (const [model, entity] of signs) {
      if (!GltfContainer.has(entity)) continue
      const variant = model === 'EditorPanel' ? 'en' : model === 'Leaderboard' && lang !== 'en' ? 'ranking' : lang
      if (applied.get(entity) === variant) continue
      if (model === 'Leaderboard') {
        if (!platformReady || !Transform.has(entity)) continue
        // Both faces share the same title. Unity desktop mirrors both materials,
        // Bevy only the localized override. lobbyBoard cancels the signed scale for its rows.
        const mirror = !mobile() && (isUnityDesktop() || variant === 'ranking')
        const x = Transform.get(entity).scale.x
        const target = Math.abs(x) * (mirror ? -1 : 1)
        if (x !== target) Transform.getMutable(entity).scale.x = target
      }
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
            material: model === 'Leaderboard'
              ? { material: { $case: 'unlit', unlit: { texture: Material.Texture.Common({ src }), diffuseColor: Color4.White(), castShadows: false } } }
              : lobbyCutout(src, 0.25)
          }]
        })
      }
    }
  }
  onLanguageChanged(apply)
  void resolvePlatform().then(() => {
    platformReady = true
    if (mobile()) applied.clear()
    apply()
  })
  // The composite can become available after main(). Bind its signs once.
  engine.addSystem(() => {
    let found = false
    for (const model of MODELS) {
      if (signs.has(model)) continue
      const entity = engine.getEntityOrNullByName(model + '.glb')
      if (entity === null || !GltfContainer.has(entity)) continue
      if (model === 'Leaderboard' && !Transform.has(entity)) continue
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
