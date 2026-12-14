// Local preview development switches. The npm preview/deploy scripts select
// a mode before starting the SDK compiler; both are false for normal play.
export const DEBUG_EDITOR = false
export const DEBUG_TUTORIAL = false
// `npm run start:rewards`: press 1 to earn the HAT, 2 to earn the JACKET, 3 / 4 to only preview their popup (outside the editor, which uses those keys). The
// server forgets that grant first, so the claim flow runs on every press. It mints for real (stock, POL, one per wallet).
export const DEBUG_REWARDS = false
export const editorDebug = () => DEBUG_EDITOR
export const tutorialDebug = () => DEBUG_TUTORIAL
export const offlineDebug = () => DEBUG_EDITOR || DEBUG_TUTORIAL
