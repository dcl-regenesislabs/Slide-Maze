// Pure camera choreography for the first-visit lobby tour. The door frames
// are resolved from the actual scene, so the tour follows the correct signs.
import { Vector3 } from '@dcl/sdk/math'

export type TourDoor = { pos:Vector3; inward:Vector3 }
export type TourShot = { pos:Vector3; look:Vector3; fov:number; lines:string[] }
export const TOUR_ENTRY_SECONDS = 2.15
export const TOUR_ENTRY_BLEND_SECONDS = .8
export const TOUR_OPEN_TIMEOUT_SECONDS = 3.6
export const TOUR_OVERVIEW_SECONDS = 5
const point=(x:number,y:number,z:number)=>Vector3.create(x,y,z)
const add=(a:Vector3,b:Vector3,n=1)=>point(a.x+b.x*n,a.y+b.y*n,a.z+b.z*n)
const up=(a:Vector3,y:number)=>point(a.x,a.y+y,a.z)
const side=(d:Vector3)=>point(-d.z,0,d.x)
const blend=(a:Vector3,b:Vector3,k:number)=>Vector3.lerp(a,b,k)
export const tourEase=(k:number)=>{k=Math.max(0,Math.min(1,k));return k*k*(3-2*k)}
export const tourDoorReady=(elapsed:number,open:boolean)=>elapsed>=TOUR_ENTRY_BLEND_SECONDS&&(open||elapsed>=TOUR_OPEN_TIMEOUT_SECONDS)
export const tourEntryPosition=(start:Vector3,end:Vector3,elapsed:number)=>blend(start,end,tourEase(elapsed/TOUR_ENTRY_SECONDS))

function doorShot(door:TourDoor,...lines:string[]):TourShot {
  const pos=up(add(door.pos,door.inward,10),3.65)
  return {pos,look:up(door.pos,3.7),fov:58,lines}
}
export function penguinShot(penguin:Vector3,cube:Vector3) {
  const mid=blend(penguin,cube,.5)
  return {pos:point(mid.x+2.25,2.55,mid.z-4.5),look:point(mid.x,.85,mid.z),fov:62}
}
export function lobbyTourLayout(doors:{editor:TourDoor;community:TourDoor;levels:TourDoor},penguin:Vector3,cube:Vector3){
  const levels=doors.levels, centre=blend(doors.editor.pos,doors.community.pos,.5)
  // Juno starts and remains to the right of Levels, outside the passage.
  const juno=add(add(levels.pos,levels.inward,2.7),side(levels.inward),2.75)
  const greetingPos=up(add(add(juno,levels.inward,3.4),side(levels.inward),.6),1.8)
  const overviewStart=point(centre.x-2.1,15.5,centre.z-9.1)
  const overviewEnd=point(centre.x+2.1,15.5,centre.z-9.1)
  const overviewLook=point(centre.x,3,centre.z+4)
  const shots:TourShot[]=[
    {pos:greetingPos,look:up(juno,1.55),fov:50,lines:['intro.greet.1']},
    {pos:overviewStart,look:overviewLook,fov:78,lines:['intro.greet.2']},
    doorShot(doors.editor,'intro.greet.3','intro.greet.editorReward'),
    doorShot(doors.community,'intro.greet.4'),
    {...penguinShot(penguin,cube),lines:['intro.greet.5']},
    doorShot(levels,'intro.greet.6')
  ]
  const pages = shots.flatMap(({ lines }, shot) => lines.map(key => ({ key, shot })))
  // Eye-level push-in: only the camera moves, the real avatar is teleported
  // by the normal portal transition once the view is black.
  const entryStart=up(add(levels.pos,levels.inward,7.5),1.72)
  const entryEnd=up(add(levels.pos,levels.inward,-.65),1.72)
  const entryLook=up(add(levels.pos,levels.inward,-5),1.72)
  return {shots,pages,juno,overviewStart,overviewEnd,overviewLook,entryStart,entryEnd,entryLook}
}
