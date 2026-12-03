import assert from 'node:assert/strict'
import { DEBUG_EDITOR, DEBUG_TUTORIAL } from '../src/game/debug'
assert.equal(DEBUG_EDITOR,false,'Disable editor debug before committing or deploying')
assert.equal(DEBUG_TUTORIAL,false,'Disable tutorial debug before committing or deploying')
import { editorBoardScale, editorCameraFrame, editorLayout, editorToolsMenu, editorTestHudLayout, Canvas } from '../src/hud/editorLayout'
import { changedEditorCells } from '../src/game/editorOps'
import { decodeLevelCode, encodeLevelCode } from '../src/game/levelCode'

const samples:[boolean,Canvas][]=[
  [false,{width:1920,height:1080,interactableArea:{left:72,right:20,top:40,bottom:30}}],
  [false,{width:3000,height:1740}],
  [true,{width:1600,height:720}],
  [true,{width:2556,height:1179,screenInsetArea:{left:120,right:120,top:20,bottom:42},interactableArea:{left:335,right:315,top:100,bottom:180}}],
  [true,{width:2400,height:1080,screenInsetArea:{left:150,right:175,top:35,bottom:45},interactableArea:{left:380,right:380,bottom:200}}],
  // A wide native HUD exclusion must not push the mobile toolbar off screen.
  [true,{width:2556,height:1179,screenInsetArea:{left:148,right:0},interactableArea:{left:1050,right:680,top:180,bottom:200}}],
  [true,{width:1920,height:1080,screenInsetArea:{left:100,right:30}}]
]
const tanV=Math.tan(Math.PI/6)
for(const [phone,canvas] of samples){
  const layout=editorLayout(phone,canvas)
  const {header,actions,tray,board}=layout
  const testHud=editorTestHudLayout(layout,phone)
  assert.ok(testHud.stats.x>=0&&testHud.stats.x+testHud.stats.w+10<=layout.width-testHud.actionRight-testHud.backW,'test stats never overlap Back to editor even during the moves pop')
  if(phone)assert.ok(testHud.stats.x>=layout.width*.30,'test stats leave room for the system HUD')
  assert.ok(testHud.backH>=48&&testHud.statH>=40,'playtest controls stay readable')
  const dropdown=editorToolsMenu(layout,phone,phone?6:4) // Save, Publish (phone only), New, Resize, My levels, Exit
  assert.ok(dropdown.x>=0&&dropdown.x+dropdown.w<=layout.width,'dropdown stays within the safe canvas')
  assert.ok(dropdown.y>=0&&dropdown.y+dropdown.h<=tray.y,'dropdown leaves the palette and native bottom corners free')
  assert.ok(dropdown.rowH>=36,'menu actions have comfortable tap targets')
  if(phone)assert.ok(dropdown.y>=actions.y+actions.h,'mobile dropdown opens below header actions')
  else assert.ok(dropdown.y>=layout.dock.y+layout.dock.h,'desktop dropdown opens below its trigger')
  assert.ok(header.x+header.w<=actions.x,'header and action controls do not overlap')
  const scale=Math.min(canvas.width/(phone?1600:1920),canvas.height/(phone?720:1080))
  const headerCenter=((canvas.screenInsetArea?.left??0)+(header.x+header.w/2)*scale)/canvas.width
  assert.ok(Math.abs(headerCenter-(board.left+board.right)/2)<1e-9,'title and puzzle share the same horizontal axis')
  assert.ok(tray.x>=0&&tray.x+tray.w<=layout.width&&tray.y+tray.h<=layout.height)
  if(phone){
    assert.ok(tray.x>=layout.width*.19,'leave left joystick and emote zone free')
    assert.ok(layout.width-tray.x-tray.w>=layout.width*.18-.01,'leave right jump zone free')
    const scale=Math.min(canvas.width/1600,canvas.height/720)
    const screenX=(x:number)=>((canvas.screenInsetArea?.left??0)+x*scale)/canvas.width
    const centered=(x:number)=>assert.ok(Math.abs(x-.5)<1e-9,'centered on the physical screen, not an asymmetric inset')
    centered((board.left+board.right)/2)
    centered(screenX(header.x+header.w/2))
    centered(screenX(tray.x+tray.w/2))
    const {leftTools,rightTools}=layout
    assert.ok(leftTools.x>=0&&rightTools.x+rightTools.w<=layout.width,'both tool columns visible')
    assert.ok(screenX(leftTools.x+leftTools.w)<board.left&&screenX(rightTools.x)>board.right,'tool columns flank the board')
    assert.ok(rightTools.y+rightTools.h<=tray.y,'side controls clear the palette')
  }
  assert.ok(board.left>=0&&board.right<=1&&board.top>=0&&board.bottom<=1)
  assert.ok(board.right>board.left&&board.bottom>board.top)
  for(const [w,h] of [[7,7],[12,5],[31,31],[5,31]]){
    const tile=3*editorBoardScale(w,h)
    const aspect=canvas.width/canvas.height
    const {depth,offsetX,offsetZ}=editorCameraFrame(w,h,tile,aspect,tanV,board)
    // Same projection as topDown.ts / topDownOverlay.ts.
    const proj=(x:number,z:number)=>({x:((x+offsetX)/(depth*tanV*aspect)+1)/2,y:(1-(z+offsetZ)/(depth*tanV))/2})
    const nw=proj(-w*tile/2,h*tile/2),se=proj(w*tile/2,-h*tile/2),center=proj(0,0)
    assert.ok(Math.abs(center.x-(board.left+board.right)/2)<1e-9)
    assert.ok(Math.abs(center.y-(board.top+board.bottom)/2)<1e-9)
    assert.ok(nw.x>=board.left&&nw.y>=board.top&&se.x<=board.right&&se.y<=board.bottom)
    assert.ok(depth+12.5<110,'editor camera stays within the practical scene height even for large drafts')
    assert.ok(editorCameraFrame(w,h,tile,aspect,tanV,board,2).depth<=depth)
    if(phone){
      // The black plane at y=floorTop-3 covers the central opening at fit
      // and during zoom/pan. Everything outside that opening is UI-masked.
      for(const zoom of [1,1.5,2,4]){
        const fit=editorCameraFrame(w,h,tile,aspect,tanV,board,zoom)
        for(const sign of [-1,1]){
          const panX=zoom===1?0:sign*w*tile/2,panZ=zoom===1?0:sign*h*tile/2
          for(const x of [board.left,board.right]){
            const wx=64+panX-fit.offsetX+(x*2-1)*(fit.depth+3)*tanV*aspect
            assert.ok(wx>=0&&wx<=128,'stage covers the visible width')
          }
          for(const y of [board.top,board.bottom]){
            const wz=64+panZ-fit.offsetZ+(1-y*2)*(fit.depth+3)*tanV
            assert.ok(wz>=0&&wz<=128,'stage covers the visible height')
          }
        }
      }
    }
  }
}

const initial=['#####','#...#','#.@.#','#...#','#####']
const painted=['#####','#.B.#','#.@.#','#...#','#####']
assert.deepEqual(changedEditorCells(initial,painted),[{x:2,y:1}])
assert.equal(changedEditorCells([],initial).length,25)
assert.deepEqual(changedEditorCells(painted,painted),[])
assert.deepEqual(decodeLevelCode(encodeLevelCode(initial)),initial)
assert.throws(()=>decodeLevelCode('SM1-32x32-.-ABCD'))
assert.throws(()=>decodeLevelCode('SM1-7x7-.8/.7/.7/.7/.7/.7/.7-ABCD'))
console.log('Editor layout: mobile safe areas, camera projection, board scale, incremental painting and level-code bounds passed.')
