import { TOP_DOWN_OVERLAY_Z, setupTopDownOverlay } from './topDownOverlay'
import { CameraModeArea, CameraType, engine, InputAction, InputModifier, SkyboxTime, Transform, TouchScreenControls } from '@dcl/sdk/ecs'
import { ReactEcsRenderer } from '@dcl/sdk/react-ecs'
import { Hud, completeShowing, options, languagePanel } from './hud'
import { topDownView } from '../game/topDown'
import { pushEffort, pushPrompt } from '../game/world'
import { EDITOR_ENABLED, editor, session } from '../game/session'
import { soundPanel } from '../game/sfx'
import { myLevels } from '../game/levelStore'
import { welcome } from './welcome'
import { talk } from '../game/intro'
import { phoneHint } from './pushPrompt'
import { Vector3 } from '@dcl/sdk/math'
import { mobile, resolvePlatform } from './platform'
import { pollLanguage } from '../i18n'

// Jump off while the Jump button pushes. The push emote and the top-down view set their own (freeze-all) modifier on the
// player and lift it when done; this only adds its own when there is none, and only removes the one it added.
let jumpLocked = false
function lockJump(on: boolean) {
  const p = engine.PlayerEntity
  const mine = () => {
    const m = InputModifier.getOrNull(p)?.mode
    return m?.$case === 'standard' && !!m.standard.disableJump && !m.standard.disableAll
  }
  if (on) {
    if (!InputModifier.has(p)) InputModifier.create(p, { mode: InputModifier.Mode.Standard({ disableJump: true }) })
    jumpLocked = true
  } else if (jumpLocked) {
    if (mine()) InputModifier.deleteFrom(p)
    jumpLocked = false
  }
}

export function setupHud() {
  resolvePlatform()
  // Phones: keep the joystick (the only way to walk) and the central Jump button, drop every other native control so
  // they stop covering the HUD. No-op on desktop.
  TouchScreenControls.hideCrosshair()
  TouchScreenControls.hide([
    InputAction.IA_POINTER,
    InputAction.IA_PRIMARY,
    InputAction.IA_SECONDARY,
    InputAction.IA_ACTION_3,
    InputAction.IA_ACTION_4,
    InputAction.IA_ACTION_5,
    InputAction.IA_ACTION_6
  ])
  // The interact (hand) button and the crosshair come back wherever the player has to aim and tap: in the editor (to place
  // tiles) and in the lobby (level terminal). They stay hidden while playing a level.
  // Jump also goes while the Options menu or any full panel (level select, level code, My levels, sound) is open, so
  // it does not sit over them.
  let aiming: boolean | null = null
  let erasing: boolean | null = null
  let jumpHidden: boolean | null = null
  let joystickHidden: boolean | null = null
  let pushShown: boolean | null = null
  let editorButton: boolean | null = null
  const eraserIcon = { tex: { $case: 'texture' as const, texture: { src: 'assets/images/icon-eraser.png' } } }
  const editorIcon = { tex: { $case: 'texture' as const, texture: { src: 'assets/images/revamp/icons/icon_editor.png' } } }
  const pushIcon = { tex: { $case: 'texture' as const, texture: { src: 'assets/images/revamp/tutorial/block_button.png' } } } // tight square crop, so the cube fills the button
  // A player's first visit gets Juno's welcome and the level 1 cinematic (game/intro.ts decides when). The animated How to
  // play panel stays in the Options menu.
  let wasInLobby = session.inLobby
  engine.addSystem(() => {
    // the phone / desktop answer arrives a moment after start and decides which language counts: tell 3D text when it lands
    pollLanguage()
    // --- UI state the HUD render reads (kept out of the render itself) ---
    // the panel (opened from Options) belongs to the lobby: starting a level or opening the editor puts it away
    if (welcome.open && ((wasInLobby && !session.inLobby) || editor.open)) welcome.open = false
    wasInLobby = session.inLobby
    // The Options menu lives in SideButtons, which unmounts in the editor; drop a stale open flag there so it cannot
    // keep Jump hidden after the editor is opened from the lobby terminal.
    if (editor.open) options.open = false
    // Level Complete stands alone: Options and the settings panels close under it
    const complete = completeShowing()
    if (complete) {
      options.open = false
      soundPanel.open = false
      languagePanel.open = false
    }
    // the phone's "Tap to push" hint is retired by the first push
    if (pushEffort.active) phoneHint.done = true
    const panelOpen = options.open || session.menuOpen || session.codeOpen || myLevels.panelOpen || soundPanel.open || languagePanel.open || welcome.open || complete || (talk.open && (!talk.coach || talk.next))
    // world.ts: E does not push under a panel, nor in the moment after Juno's dialog closes (that E only closed it)
    session.uiOpen = panelOpen || Date.now() - talk.closedAt < 300

    // --- phone touch controls ---
    // (not in the top-down editor: its tiles are tapped on screen, there is nothing to aim at)
    const want = (editor.open && !topDownView.on) || session.inLobby
    // the top-down view has no avatar to move: no joystick, no jump
    const hideJump = panelOpen || topDownView.on
    // Against a block, the phone's Jump button becomes the push button (world.ts reads IA_JUMP as a push there): same
    // place under the thumb, the cube icon, and the avatar does not jump while it is one
    const canPush = pushPrompt.block >= 0 && !hideJump
    lockJump(mobile() && canPush)
    // In the lobby the phone gets an editor button: the same action as F on desktop (IA_SECONDARY), which opens the
    // editor there (editor.ts). In the editor that button is the eraser.
    const lobbyEditor = EDITOR_ENABLED && session.inLobby && !editor.open && !panelOpen
    if (want === aiming && editor.open === erasing && hideJump === jumpHidden && topDownView.on === joystickHidden && canPush === pushShown && lobbyEditor === editorButton) return
    editorButton = lobbyEditor
    pushShown = canPush
    joystickHidden = topDownView.on
    aiming = want
    erasing = editor.open
    jumpHidden = hideJump
    // Hand = IA_POINTER (place), eraser = IA_SECONDARY (the same action as F on desktop). The joystick and Jump stay.
    TouchScreenControls.createOrReplace(engine.RootEntity, {
      touchInputs: [
        { inputAction: InputAction.IA_POINTER, hide: !want },
        { inputAction: InputAction.IA_SECONDARY, hide: !editor.open && !lobbyEditor, icon: editor.open ? eraserIcon : editorIcon },
        { inputAction: InputAction.IA_JUMP, hide: hideJump, ...(canPush ? { icon: pushIcon } : {}) },
        { inputAction: InputAction.IA_PRIMARY, hide: true },
        { inputAction: InputAction.IA_ACTION_3, hide: true },
        { inputAction: InputAction.IA_ACTION_4, hide: true },
        { inputAction: InputAction.IA_ACTION_5, hide: true },
        { inputAction: InputAction.IA_ACTION_6, hide: true }
      ],
      hideJoystick: topDownView.on,
      hideCrosshair: !want
    })
  })
  // The level select hides the toast and hint banners; hold their timers while it is open so they are not used up
  // behind it.
  // Measured on the same wall clock as the deadlines, so a long stay in the menu does not drift.
  let heldAt = 0
  engine.addSystem(() => {
    const now = Date.now()
    if (session.menuOpen && heldAt) {
      const ms = now - heldAt
      if (session.toastUntil > heldAt) session.toastUntil += ms
      if (session.hintUntil > heldAt) session.hintUntil += ms
    }
    heldAt = session.menuOpen ? now : 0
  })
  // No canvas options: the SDK picks 1920x1080 (desktop) / 1600x720 (phone) and applies the device safe-area inset.
  // zIndex only orders it above the top-down overlay, which has its own full-screen renderer.
  ReactEcsRenderer.setUiRenderer(Hud, { zIndex: TOP_DOWN_OVERLAY_Z + 1 })
  setupTopDownOverlay()
  // Phones play in a fixed morning sky (09:00). Applied once, as soon as the platform lookup answers.
  let skySet = false
  engine.addSystem(() => {
    if (skySet || !mobile()) return
    skySet = true
    SkyboxTime.createOrReplace(engine.RootEntity, { fixedTime: 32400 })
    // ...and the camera stays third person: a box over the whole 8x8-parcel scene (128 m) forces it.
    const cam = engine.addEntity()
    Transform.create(cam, { position: Vector3.create(64, 60, 64) })
    CameraModeArea.create(cam, { area: Vector3.create(128, 120, 128), mode: CameraType.CT_THIRD_PERSON })
  })
}
