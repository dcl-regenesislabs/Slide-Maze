// Local preview development switches. The npm preview/deploy scripts select
// a mode before starting the SDK compiler; both are false for normal play.
export const DEBUG_EDITOR = false
export const DEBUG_TUTORIAL = false
export const editorDebug = () => DEBUG_EDITOR
export const tutorialDebug = () => DEBUG_TUTORIAL
export const offlineDebug = () => DEBUG_EDITOR || DEBUG_TUTORIAL
