import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Quaternion, Vector3 } from '@dcl/sdk/math'
import { lobbyTourLayout, penguinShot, TourDoor, tourEntryPosition, tourDoorReady, TOUR_ENTRY_SECONDS, TOUR_ENTRY_BLEND_SECONDS, TOUR_OPEN_TIMEOUT_SECONDS, TOUR_OVERVIEW_SECONDS, tourEase } from '../src/game/lobbyTourLayout'
import { EN } from '../src/i18n/en'
import { ES } from '../src/i18n/es'
import { PT } from '../src/i18n/pt'

const composite=JSON.parse(readFileSync('assets/scene/main.composite','utf8'))
const components=Object.fromEntries(composite.components.map((c:any)=>[c.name,c.data]))
const names=Object.fromEntries(Object.entries(components['core-schema::Name']).map(([id,value]:[string,any])=>[value.json.value,id]))
const transform=(name:string)=>components['core::Transform'][names[name]].json
const getDoor=(name:string):TourDoor=>{
  const t=transform(name),pos:Vector3=t.position
  const front=Vector3.rotate(Vector3.create(0,0,1),t.rotation)
  const centre=Vector3.create(64,0,14)
  const sign=Math.sign(front.x*(centre.x-pos.x)+front.z*(centre.z-pos.z))||1
  return {pos,inward:Vector3.normalize(Vector3.scale(front,sign))}
}
const doors={editor:getDoor('Door Editor'),community:getDoor('Door Community Levels'),levels:getDoor('Door Levels')}
const penguin=Vector3.create(64,0,12),cube=Vector3.create(64,0,13.5)
const layout=lobbyTourLayout(doors,penguin,cube)
assert.equal(layout.shots.length,6)
assert.deepEqual(layout.pages, [
  { key: 'intro.greet.1', shot: 0 },
  { key: 'intro.greet.2', shot: 1 },
  { key: 'intro.greet.3', shot: 2 },
  { key: 'intro.greet.editorReward', shot: 2 },
  { key: 'intro.greet.4', shot: 3 },
  { key: 'intro.greet.5', shot: 4 },
  { key: 'intro.greet.6', shot: 5 }
])
for(const {key} of layout.pages)assert.ok(EN[key]&&ES[key]&&PT[key],key+' translated')

/** Pinhole projection of a world point into a shot. This checks the actual
 * composite signs, not just the nominal door centres. */
function project(pos:Vector3,look:Vector3,fov:number,aspect:number,p:Vector3){
  const forward=Vector3.normalize(Vector3.subtract(look,pos))
  const right=Vector3.normalize(Vector3.cross(Vector3.Up(),forward))
  const up=Vector3.cross(forward,right)
  const delta=Vector3.subtract(p,pos),depth=Vector3.dot(delta,forward)
  const tan=Math.tan(fov*Math.PI/360)
  return {x:Vector3.dot(delta,right)/(depth*tan*aspect),y:Vector3.dot(delta,up)/(depth*tan),depth}
}
for(const aspect of [16/9,2556/1179]){
  for(const [i,name] of [[2,'EditorPanel.glb'],[3,'CommunityPanel.glb'],[5,'LevelsPanel.glb']] as const){
    const shot=layout.shots[i],sign=transform(name).position
    const projected=project(shot.pos,shot.look,shot.fov,aspect,sign)
    assert.ok(projected.depth>0&&Math.abs(projected.x)<.8&&Math.abs(projected.y)<.85,name+' in shot')
  }
  // Overview covers both side-door signs and Levels throughout its sweep.
  for(const t of [0,TOUR_OVERVIEW_SECONDS/2,TOUR_OVERVIEW_SECONDS]){
    const k=tourEase(t/TOUR_OVERVIEW_SECONDS)
    const pos=Vector3.lerp(layout.overviewStart,layout.overviewEnd,k)
    for(const name of ['EditorPanel.glb','CommunityPanel.glb','LevelsPanel.glb']){
      const p=project(pos,layout.overviewLook,layout.shots[1].fov,aspect,transform(name).position)
      assert.ok(p.depth>0&&Math.abs(p.x)<1&&Math.abs(p.y)<1,name+' visible in overview')
    }
  }
  // The penguin camera tracks both live subjects even as they move.
  for(const [x,z] of [[55,11],[64,14],[73,16]]){
    const p=Vector3.create(x,0,z),b=Vector3.create(x+1,0,z+.7),shot=penguinShot(p,b)
    for(const subject of [p,b]){
      const at=project(shot.pos,shot.look,shot.fov,aspect,Vector3.add(subject,Vector3.create(0,.65,0)))
      assert.ok(at.depth>0&&Math.abs(at.x)<.75&&Math.abs(at.y)<.75)
    }
  }
}
assert.deepEqual(tourEntryPosition(layout.entryStart,layout.entryEnd,0),layout.entryStart)
assert.deepEqual(tourEntryPosition(layout.entryStart,layout.entryEnd,TOUR_ENTRY_SECONDS),layout.entryEnd)
const side=Vector3.create(-doors.levels.inward.z,0,doors.levels.inward.x)
assert.ok(Math.abs(Vector3.dot(Vector3.subtract(layout.juno,doors.levels.pos),side))>2,'Juno stays outside the portal path')
assert.ok(Vector3.dot(Vector3.subtract(layout.entryStart,doors.levels.pos),doors.levels.inward)>0)
assert.ok(Vector3.dot(Vector3.subtract(layout.entryEnd,doors.levels.pos),doors.levels.inward)<0)
assert.equal(layout.entryStart.y,layout.entryEnd.y,'first-person eye-level approach')
assert.equal(tourDoorReady(.2,true),false,'wait for eye-level camera blend')
assert.equal(tourDoorReady(TOUR_ENTRY_BLEND_SECONDS,false),false,'wait for the actual door')
assert.equal(tourDoorReady(1.8,true),true,'enter once door is open')
assert.equal(tourDoorReady(TOUR_OPEN_TIMEOUT_SECONDS,false),true,'bounded fallback if door cannot notify readiness')
console.log('Lobby tour: seven translated lines across six shots, actual door signs, panoramic sweep, moving penguin framing and stationary Juno/entry path passed.')
