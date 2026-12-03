// Shared layout for the editor HUD and its world-space camera. All UI rectangles
// are in virtual units relative to the device-safe canvas; board is normalized
// against the FULL canvas because the grid overlay has screenInset: 'none'.
export type Insets = { left?: number; right?: number; top?: number; bottom?: number }
export type Canvas = { width: number; height: number; screenInsetArea?: Insets; interactableArea?: Insets }
export type Rect = { x: number; y: number; w: number; h: number }
/** Large drafts are miniatures of the real level, not a camera placed beyond
 * the scene's height budget. Test mode still builds at the original scale. */
export const editorBoardScale=(columns:number,rows:number)=>Math.min(1,16/Math.max(1,columns,rows))
export function editorLayout(phone: boolean, canvas?: Canvas | null) {
  const designW = phone ? 1600 : 1920, designH = phone ? 720 : 1080
  const width = canvas?.width && canvas.width > 0 ? canvas.width : designW
  const height = canvas?.height && canvas.height > 0 ? canvas.height : designH
  const scale = Math.min(width / designW, height / designH)
  const inset = canvas?.screenInsetArea ?? {}
  const left = Math.max(0, inset.left ?? 0), right = Math.max(0, inset.right ?? 0)
  const top = Math.max(0, inset.top ?? 0), bottom = Math.max(0, inset.bottom ?? 0)
  const w = (width - left - right) / scale, h = (height - top - bottom) / scale
  // The Explorer reports additional reserved space beyond the hardware notch.
  const interactive = canvas?.interactableArea ?? {}
  const extra = (edge: keyof Insets, device: number) => Math.max(0, ((interactive[edge] ?? device) - device) / scale)
  // On mobile interactableArea may reserve a whole HUD column even while the
  // joystick is hidden. Use the hardware safe area and explicit *regional*
  // native-control exclusions instead; a column-wide inset shifts the board
  // and can push the side tools completely off screen.
  if (phone) {
    const pad=18, headerH=62, headerY=12
    const cx=(width/2-left)/scale
    const halfSafe=Math.min(cx,w-cx)
    const actionsW=310
    const actions={x:w-pad-actionsW,y:headerY,w:actionsW,h:headerH}
    const headerHalf=Math.min(cx-Math.max(pad,w*.30),actions.x-pad-cx)
    const headerW=Math.max(1,Math.min(460,headerHalf*2))
    const header={x:cx-headerW/2,y:headerY,w:headerW,h:headerH}
    // Reserve both bottom corners symmetrically for native touch controls.
    const trayHalf=Math.max(1,halfSafe-w*.19)
    const tray={x:cx-trayHalf,y:h-20-138,w:trayHalf*2,h:138}
    const sideW=Math.min(126,w*.1)
    const by=headerY+headerH+18,bb=tray.y-14
    const boardHalf=Math.max(1,Math.min(halfSafe-sideW-pad*2,(bb-by)*.83))
    const bx=cx-boardHalf,br=cx+boardHalf
    const sideY=Math.max(by+14,125)
    const leftTools={x:bx-sideW-pad,y:sideY,w:sideW,h:186}
    const rightTools={x:br+pad,y:sideY,w:sideW,h:Math.min(350,tray.y-sideY-20)}
    const board={left:(left+bx*scale)/width,right:(left+br*scale)/width,
      top:(top+by*scale)/height,bottom:(top+bb*scale)/height}
    return {width:w,height:h,header,actions,tray,dock:{x:0,y:0,w:0,h:0},leftTools,rightTools,board}
  }
  const pad = 24
  const headerH = 76
  const headerY = Math.max(16, Math.min(extra('top',top),32))
  const nativeLeft = Math.max(64,extra('left',left))
  const nativeRight = Math.max(pad,extra('right',right))
  const actionsW = 470
  const actions = { x:w-nativeRight-actionsW, y:headerY, w:actionsW, h:headerH }
  const bottomPad = Math.max(22, Math.min(extra('bottom',bottom),36))
  const trayLeft = Math.max(pad+64,extra('left',left))
  const trayRight = nativeRight+pad
  const trayH = 140
  const tray = { x:trayLeft, y:h-bottomPad-trayH, w:Math.max(120,w-trayLeft-trayRight), h:trayH }
  const dockW = Math.min(320, w*.23)
  const dock = { x:w-nativeRight-dockW-pad, y:headerY+headerH+24, w:dockW, h:362 }
  const sideW = 54
  const sideY = headerY+headerH+26
  const leftTools = { x:trayLeft, y:sideY, w:sideW, h:180 }
  const rightTools = { x:w-nativeRight-sideW-pad, y:sideY, w:sideW, h:Math.min(350,tray.y-sideY-20) }
  const bx = leftTools.x+sideW+24
  const br = dock.x-30
  const by = headerY+headerH+10
  const bb = tray.y-16
  const boardUI = { x:bx, y:by, w:Math.max(1,br-bx), h:Math.max(1,bb-by) }
  // The title and subtitle follow the board's viewport centre, not the
  // midpoint of the wider header row (which reserves different controls).
  const cx=boardUI.x+boardUI.w/2
  const titleHalf=Math.max(1,Math.min(cx-nativeLeft-pad,actions.x-pad-cx))
  const header={x:cx-titleHalf,y:headerY,w:titleHalf*2,h:headerH}
  const board = {
    left:(left+boardUI.x*scale)/width, right:(left+(boardUI.x+boardUI.w)*scale)/width,
    top:(top+boardUI.y*scale)/height, bottom:(top+(boardUI.y+boardUI.h)*scale)/height
  }
  return { width:w, height:h, header, actions, tray, dock, leftTools, rightTools, board }
}

/** Fit a horizontal board into an asymmetric full-screen viewport. The centre
 * of the rendered floor and the hit overlay must have the same projection. */
export function editorCameraFrame(
  columns:number, rows:number, tile:number, aspect:number, tanV:number,
  frame:{left:number;right:number;top:number;bottom:number}, zoom=1
) {
  const fw=Math.max(.05,frame.right-frame.left), fh=Math.max(.05,frame.bottom-frame.top)
  const halfX=(columns+.8)*tile/2, halfZ=(rows+.8)*tile/2
  const fitDepth=Math.max(halfX/(tanV*aspect*fw),halfZ/(tanV*fh)) + tile*.75
  const depth=Math.max(tile*2,fitDepth/zoom)
  // NDC offsets of the board's desired centre, positive in +X and +Z.
  const cx=frame.left+frame.right-1, cy=1-frame.top-frame.bottom
  return {depth,offsetX:cx*depth*tanV*aspect,offsetZ:cy*depth*tanV}
}

/** A compact menu anchored to its trigger, not a centred blocking dialog. */
/** The Level tools dropdown, `rows` entries tall: the rows grow (up to a cap) to fill the room under it. */
export function editorToolsMenu(layout:ReturnType<typeof editorLayout>,phone:boolean,rows:number) {
  const pad=10
  const w=phone?Math.min(270,layout.width*.32):layout.dock.w
  const x=phone?layout.actions.x+layout.actions.w-w:layout.dock.x
  const y=phone?layout.actions.y+layout.actions.h+6:layout.dock.y+layout.dock.h+6
  const rowH=Math.min(phone?60:56,Math.floor((layout.tray.y-y-pad*2-8)/Math.max(1,rows)))
  return {x,y,w,h:rows*rowH+2*pad,pad,rowH}
}

/** Playtest HUD: a compact three-stat strip between the native controls and
 * the dedicated Back/Options column. It never inherits the scored-game HUD. */
export function editorTestHudLayout(layout:ReturnType<typeof editorLayout>,phone:boolean) {
  const right=layout.width-layout.actions.x-layout.actions.w
  const backW=phone?210:200,backH=phone?50:48
  const left=phone?Math.max(18,layout.width*.30):layout.leftTools.x
  const end=layout.width-right-backW-20
  const available=Math.max(1,end-left)
  const desired=[112,300,150]
  const gap=10
  const scale=Math.min(1,available/(desired.reduce((a,b)=>a+b,0)+gap*3))
  const [movesW,nameW,timeW]=desired.map(w=>Math.floor(w*scale))
  const margin=Math.floor(gap*scale/2)
  const statW=movesW+nameW+timeW+6*margin
  const statH=Math.round((phone?74:68)*scale)
  const y=layout.header.y
  return {stats:{x:left+(available-statW)/2,y,w:statW,h:statH},movesW,nameW,timeW,margin,statH,
    actionRight:right,actionY:y+Math.max(0,(statH-backH)/2),backW,backH}
}
