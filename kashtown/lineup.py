import bpy, math, sys
from mathutils import Vector
CAST = sys.argv[1]; OUT = sys.argv[2]
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 24
W = int(sys.argv[4]) if len(sys.argv) > 4 else 1600; H = int(sys.argv[5]) if len(sys.argv) > 5 else 900
MODE = sys.argv[6] if len(sys.argv) > 6 else ""
CLOSE = MODE == "close"
PORTRAIT = int(MODE.split(":")[1]) if MODE.startswith("portrait:") else None
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
DETAIL = 2
exec(open("/home/claude/out/blender/crew_v2.py").read())
cast = {"crew": KASHTOWN_CREW, "seven": BEACON_SEVEN}.get(CAST, ANCIENTS_CAST)
n = len(cast)
if PORTRAIT is not None:
    cast = [cast[PORTRAIT]]; n = 1
for i, spec in enumerate(cast):
    c = build_character(spec)
    y = (i - (n - 1) / 2) * 0.85
    place_character(c, 0.15 * abs(i - (n - 1) / 2), y, math.radians(180 + (i - (n - 1) / 2) * 4))
# ground + sunset backdrop
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
g = bpy.context.active_object; g.data.materials.append(toon("ground", (0.55, 0.42, 0.30) if CAST != "crew" else (0.30, 0.27, 0.25), rim=False))
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
wn, wl = world.node_tree.nodes, world.node_tree.links
grad = wn.new("ShaderNodeTexGradient"); tc = wn.new("ShaderNodeTexCoord"); mp = wn.new("ShaderNodeMapping")
mp.inputs["Rotation"].default_value = (0, -math.pi / 2, 0)
ramp = wn.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (1.0, 0.45, 0.15, 1); ramp.color_ramp.elements[0].position = 0.45
ramp.color_ramp.elements[1].color = (0.12, 0.10, 0.22, 1); ramp.color_ramp.elements[1].position = 0.62
wl.new(tc.outputs["Generated"], mp.inputs["Vector"]); wl.new(mp.outputs["Vector"], grad.inputs["Vector"])
wl.new(grad.outputs["Fac"], ramp.inputs[0]); wl.new(ramp.outputs[0], wn.get("Background").inputs[0])
wn.get("Background").inputs[1].default_value = 0.8
bpy.ops.object.light_add(type="SUN"); sun = bpy.context.active_object
sun.data.energy = 3.5; sun.data.color = (1.0, 0.7, 0.45); sun.rotation_euler = (math.radians(70), 0, math.radians(200))
bpy.ops.object.light_add(type="AREA", location=(-4, 0, 2.5)); fl = bpy.context.active_object
fl.data.energy = 600; fl.data.size = 5; fl.data.color = (1, 0.85, 0.7)
fl.rotation_euler = (Vector((0, 0, 1.2)) - fl.location).to_track_quat("-Z", "Y").to_euler()
bpy.ops.object.camera_add(); cam = bpy.context.active_object; scene.camera = cam
tgt = Vector((0, 0, 1.0 if not CLOSE else 1.3))
cam.location = Vector((-5.6 * max(1.0, n / 6) , 0.0, 1.35)) if not CLOSE else Vector((-2.6, -1.0, 1.45))
if PORTRAIT is not None:
    h = cast[0].get("height", 1.0); tgt = Vector((0, 0, 1.62 * h)); cam.location = Vector((-1.75, -0.45, 1.7 * h))
    cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 1.8; cam.data.dof.aperture_fstop = 2.8
cam.rotation_euler = (tgt - cam.location).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 38 if not (CLOSE or PORTRAIT is not None) else 50
r = scene.render; r.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.cycles.transparent_max_bounces = 4; scene.cycles.max_bounces = 4
r.resolution_x, r.resolution_y = W, H; r.image_settings.file_format = "PNG"; r.filepath = OUT
try: scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Punchy"
except Exception: pass
bpy.ops.render.render(write_still=True); print("RENDERED", OUT)
