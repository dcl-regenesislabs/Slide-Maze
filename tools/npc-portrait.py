import bpy, sys, math
from mathutils import Vector

# usage: blender -b -P portrait.py -- <glb> <out.png> [zoom] [yaw_deg]
argv = sys.argv[sys.argv.index('--') + 1:]
glb, out = argv[0], argv[1]
zoom = float(argv[2]) if len(argv) > 2 else 1.0
yaw = float(argv[3]) if len(argv) > 3 else 0.0
down = float(argv[4]) if len(argv) > 4 else 0.0

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
scn = bpy.context.scene
scn.frame_set(1)
bpy.context.view_layer.update()

arm = next(o for o in scn.objects if o.type == 'ARMATURE')
head = arm.pose.bones['mixamorig:Head']
neck = arm.pose.bones['mixamorig:Neck']
top = arm.pose.bones['mixamorig:HeadTop_End']
h_world = arm.matrix_world @ head.head
t_world = arm.matrix_world @ top.head
n_world = arm.matrix_world @ neck.head
head_h = (t_world - n_world).length
centre = (h_world + t_world) / 2 - Vector((0, 0, down * head_h))
print('HEAD', h_world, t_world, 'height', head_h)

# camera in front of the face (glTF forward +Z becomes Blender -Y)
cam_data = bpy.data.cameras.new('cam')
cam_data.type = 'ORTHO'
cam_data.ortho_scale = head_h * 2.5 / zoom
cam = bpy.data.objects.new('cam', cam_data)
scn.collection.objects.link(cam)
d = 5
a = math.radians(yaw)
cam.location = centre + Vector((math.sin(a) * d, -math.cos(a) * d, 0))
direction = centre - cam.location
cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
scn.camera = cam

# soft three-point light
def light(name, kind, energy, loc, color=(1, 1, 1)):
    l = bpy.data.lights.new(name, kind)
    l.energy = energy
    l.color = color
    o = bpy.data.objects.new(name, l)
    o.location = centre + Vector(loc)
    scn.collection.objects.link(o)
    o.rotation_euler = (centre - o.location).to_track_quat('-Z', 'Y').to_euler()
    return o
light('key', 'SUN', 3.0, (2, -3, 2), (1, 0.97, 0.92))
light('fill', 'SUN', 1.2, (-3, -2, 0.5), (0.8, 0.9, 1.0))
light('rim', 'SUN', 1.5, (0, 3, 2), (0.7, 0.95, 1.0))
scn.world = bpy.data.worlds.new('w')
scn.world.use_nodes = True
bg = scn.world.node_tree.nodes['Background']
bg.inputs[0].default_value = (0.55, 0.65, 0.8, 1)
bg.inputs[1].default_value = 0.6

# render settings: transparent square
scn.render.resolution_x = 512
scn.render.resolution_y = 512
scn.render.film_transparent = True
scn.render.image_settings.file_format = 'PNG'
scn.render.image_settings.color_mode = 'RGBA'
scn.render.filepath = out
for eng in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE', 'CYCLES'):
    try:
        scn.render.engine = eng
        break
    except TypeError:
        continue
if scn.render.engine == 'CYCLES':
    scn.cycles.samples = 24
bpy.ops.render.render(write_still=True)
print('DONE', out, scn.render.engine)
