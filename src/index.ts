// Static imports first: registerMessages() defines a component, which must happen before the engine seals.
import './shared/messages'
import { isServer } from '@dcl/sdk/network'
import { openEditor, setupEditor } from './game/editor'
import { engine, Transform } from '@dcl/sdk/ecs'
import { editorDebug, offlineDebug, tutorialDebug } from './game/debug'
import { resolvePlatform } from './hud/platform'
import { setupLevelStore } from './game/levelStore'
import { setupWorld } from './game/world'
import { setupHud } from './hud'
import { setupCommunitySelector } from './game/communitySelector'
import { setupLobbyDoors } from './game/lobbyDoors'
import { setupSoloArea } from './game/soloArea'
import { setupLobbyBoard } from './game/lobbyBoard'
import { setupLobbySignage } from './game/lobbySignage'
import { setupLobbyPenguin } from './game/lobbyPenguin'
import { setupTopDown } from './game/topDown'
import { setupPortalOverlay } from './hud/portalOverlay'
import { setupLocalization } from './i18n'
import { setupCameraShake } from './game/cameraShake'
import { setupIntro } from './game/intro'
import { setupLoadingOverlay } from './hud/loadingOverlay'
import { setupNpcs } from './game/npcs'
import { setupWearableRewards } from './game/wearableRewards'

export async function main() {
  if (isServer()) {
    // the server never renders: it only stores players' levels
    const { initServer } = await import('./server/server')
    initServer()
    return
  }
  const debugEditor = editorDebug()
  setupLocalization() // first: the setups below read the UI language for their 3D text
  setupWorld()
  setupCommunitySelector()
  setupLobbyDoors()
  setupLobbySignage()
  setupLobbyBoard()
  setupNpcs()
  setupLobbyPenguin()
  setupTopDown()
  if (!debugEditor) setupIntro()
  setupCameraShake()
  setupSoloArea()
  setupEditor()
  if (!offlineDebug()) {
    setupLevelStore()
    setupWearableRewards()
  }
  if(tutorialDebug())console.log('[DEBUG] Offline tutorial: first visit forced, no server sync.')
  setupHud()
  setupPortalOverlay()
  if (!debugEditor) {
    setupLoadingOverlay()
  } else {
    // The editor does not need a network snapshot. Wait only for the local
    // avatar/camera and device type, then enter once (also after hot reload).
    // Cap even that wait: an offline runtime may delay those platform APIs.
    console.log('[DEBUG] Offline editor bootstrap (no server sync or loading screen).')
    let platformReady = false
    let waited = 0
    void resolvePlatform().then(() => { platformReady = true })
    const enterDebugEditor = (dt: number) => {
      waited += dt
      const localReady = platformReady && Transform.has(engine.PlayerEntity) && Transform.has(engine.CameraEntity)
      if (!localReady && waited < 1) return
      engine.removeSystem(enterDebugEditor)
      openEditor()
      console.log('[DEBUG] Editor opened directly; multiplayer features are offline.')
    }
    engine.addSystem(enterDebugEditor, 10, 'sm-debug-editor')
  }
}
