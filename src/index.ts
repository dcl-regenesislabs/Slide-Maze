// Static imports first: registerMessages() defines a component, which must happen before the engine seals.
import './shared/messages'
import { isServer } from '@dcl/sdk/network'
import { setupEditor } from './game/editor'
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

export async function main() {
  if (isServer()) {
    // the server never renders: it only stores players' levels
    const { initServer } = await import('./server/server')
    initServer()
    return
  }
  setupLocalization() // first: the setups below read the UI language for their 3D text
  setupWorld()
  setupCommunitySelector()
  setupLobbyDoors()
  setupLobbySignage()
  setupLobbyBoard()
  setupNpcs()
  setupLobbyPenguin()
  setupTopDown()
  setupIntro()
  setupCameraShake()
  setupSoloArea()
  setupEditor()
  setupLevelStore()
  setupHud()
  setupPortalOverlay()
  setupLoadingOverlay()
}
