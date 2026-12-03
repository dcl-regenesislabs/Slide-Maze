"""Render a compact set of palette thumbnails from the real Slide Maze GLBs.
Run with Blender in background mode: blender -b --python tools/editor-icons.py
"""
import bpy
from mathutils import Vector
from pathlib import Path
import math

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'assets/images/revamp/editor'
OUT.mkdir(parents=True,exist_ok=True)
MODELS={
    'ice':'IceTiles/iceTile01.glb','step':'StoneTiles/stoneTiles01.glb',
    'pit':'FillGapTile01.glb','exit':'ExitDoor.glb','plate':'pressurePlate01.glb',
    'cube':'Wallcube01.glb','block':'SlideCube01.glb','snow':'Snow01.glb',
    'arrow':'arrowPlate01.glb','fan':'WindCube01.glb'
}
def aim(obj,target):
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()

for name,file in MODELS.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    bpy.ops.import_scene.gltf(filepath=str(ROOT/'assets/models'/file))
    meshes=[o for o in scene.objects if o.type=='MESH']
    # Collider sub-meshes are not art.
    visible=[o for o in meshes if '_collider' not in o.name.lower()]
    for o in meshes:
        o.hide_render=o not in visible
    points=[o.matrix_world@Vector(p) for o in visible for p in o.bound_box]
    mn=Vector(tuple(min(p[i] for p in points) for i in range(3)))
    mx=Vector(tuple(max(p[i] for p in points) for i in range(3)))
    center=(mn+mx)/2
    span=max(mx-mn)
    # Floor pieces look like a top-down tile; cubes and the doorway use a
    # small three-quarter angle so the original silhouette remains recognizable.
    direction=Vector((.10,-.25,1)) if name in ('ice','step','pit','plate','arrow','snow') else Vector((.68,-1,.9))
    if name=='exit':direction=Vector((.15,-1,.18))
    bpy.ops.object.camera_add(location=center+direction.normalized()*span*4)
    camera=bpy.context.object
    aim(camera,center)
    camera.data.type='ORTHO'
    camera.data.clip_end=span*20
    # Fit projected mesh bounds, not its raw world-space AABB.
    inv=camera.rotation_euler.to_matrix().inverted()
    projected=[inv@(p-center) for p in points]
    w=max(p.x for p in projected)-min(p.x for p in projected)
    h=max(p.y for p in projected)-min(p.y for p in projected)
    camera.data.ortho_scale=max(w,h)*1.16
    scene.camera=camera
    for v,power in [((3,-4,5),1600),((-4,1,3),900),((1,4,2),650)]:
        bpy.ops.object.light_add(type='AREA',location=center+Vector(v).normalized()*span*2.5)
        lamp=bpy.context.object
        lamp.data.energy=power*(span/3)**2
        lamp.data.shape='DISK';lamp.data.size=span*3
        aim(lamp,center)
    scene.world=bpy.data.worlds.new('Editor studio')
    scene.world.use_nodes=True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.55,.65,.8,1)
    scene.world.node_tree.nodes['Background'].inputs[1].default_value=.55
    scene.render.engine='CYCLES'
    scene.cycles.samples=12
    scene.cycles.use_denoising=True
    scene.render.resolution_x=128;scene.render.resolution_y=128;scene.render.resolution_percentage=100
    scene.render.film_transparent=True
    scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA'
    scene.view_settings.view_transform='Standard'
    scene.render.filepath=str(OUT/(name+'.png'))
    bpy.ops.render.render(write_still=True)
