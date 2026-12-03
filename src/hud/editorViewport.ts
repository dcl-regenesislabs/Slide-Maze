import { engine, UiCanvasInformation } from '@dcl/sdk/ecs'
import { mobile } from './platform'
import { editorLayout } from './editorLayout'

export const editorViewport = () => editorLayout(mobile(), UiCanvasInformation.getOrNull(engine.RootEntity))
