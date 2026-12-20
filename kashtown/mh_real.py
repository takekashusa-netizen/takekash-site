"""Realistic Kash Bot humans with MPFB + the CC0 MakeHuman system assets. Usage: python3 mh_real.py out.png samples w h"""
import bpy, math, addon_utils, sys
from mathutils import Vector
import os
SKIN_TYPE = os.environ.get("SKIN_TYPE", "ENHANCED_SSS"); ARM = float(os.environ.get("ARM", "65")); AXIS_SIGN = float(os.environ.get("AXIS_SIGN", "1")); ONLY = os.environ.get("ONLY")
OUT = sys.argv[1]; S = int(sys.argv[2]); W = int(sys.argv[3]); H = int(sys.argv[4])
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
addon_utils.enable("bl_ext.user_default.mpfb", default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService as HS
from bl_ext.user_default.mpfb.services.targetservice import TargetService
D = "/root/.config/blender/5.3/extensions/.user/user_default/mpfb/data/"
CREW = [  # name, gender, muscle, height, skin, hair, eyebrows, clothes, shoes, x
    ("kash",   1.0, 0.7, 0.62, "young_african_male",   "afro01",   "eyebrow001", "male_casualsuit05", "shoes02", -1.6),
    ("oracle", 1.0, 0.55,0.66, "middleage_african_male","short02", "eyebrow006", "male_elegantsuit01","shoes06", -0.55),
    ("herald", 0.0, 0.5, 0.5,  "young_african_female", "bob02",    "eyebrow010", "female_sportsuit01","shoes04", 0.55),
    ("scout",  1.0, 0.6, 0.55, "young_african_male",   "short04",  "eyebrow002", "male_casualsuit01", "shoes03", 1.6),
]
def asset(kind, name, ext="mhclo"):
    import glob; f = glob.glob(f"{D}{kind}/{name}/*.{ext}"); return f[0]
for (name, g, mus, ht, skin, hair, brow, cloth, shoe, x) in [c for c in CREW if not ONLY or c[0] == ONLY]:
    mi = TargetService.get_default_macro_info_dict()
    for r in ("african", "asian", "caucasian"): mi["race"][r] = 1.0 if r == "african" else 0.0
    mi["gender"] = g; mi["muscle"] = mus; mi["height"] = ht
    h = HS.create_human(macro_detail_dict=mi); h.name = name
    rig = HS.add_builtin_rig(h, "default")
    HS.set_character_skin(asset("skins", skin, "mhmat"), h, skin_type=SKIN_TYPE)
    HS.add_mhclo_asset(f"{D}eyes/high-poly/high-poly.mhclo", h, asset_type="Eyes", subdiv_levels=0, material_type="PROCEDURAL_EYES")
    for kind, nm, t in (("eyebrows", brow, "Eyebrows"), ("eyelashes", "eyelashes01", "Eyelashes"), ("hair", hair, "Hair"), ("clothes", cloth, "Clothes"), ("clothes", shoe, "Clothes")):
        try: HS.add_mhclo_asset(asset(kind, nm), h, asset_type=t, subdiv_levels=1 if t == "Clothes" else 0, material_type="MAKESKIN")
        except Exception as e: print("ASSET FAIL", name, nm, e)
    for side in ("L", "R"):   # relaxed arms: swing each upper arm down by ARM degrees around the body's front axis, in world space
        pb = rig.pose.bones[f"upperarm01.{side}"]
        bpy.context.view_layer.update()
        axis = Vector((0, 1, 0)) if side == "L" else Vector((0, -1, 0))
        from mathutils import Matrix
        rest = rig.matrix_world @ pb.bone.matrix_local
        world_rot = Matrix.Rotation(math.radians(ARM) * AXIS_SIGN, 4, axis)
        pb.matrix = rig.matrix_world.inverted() @ (Matrix.Translation(rest.to_translation()) @ world_rot @ Matrix.Translation(-rest.to_translation()) @ rest)
    rig.location.x = x
    print("BUILT", name, flush=True)
# Finishing pass: dark brown irises, and hair dyed to each character's color (the stock textures are blond or light).
HAIR_TINT = {"kash": (0.03, 0.022, 0.018), "oracle": (0.05, 0.045, 0.04), "herald": (0.06, 0.035, 0.02), "scout": (0.025, 0.02, 0.016)}
for m in bpy.data.materials:
    owner = m.name.split(".")[0]
    if not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.bl_idname == "ShaderNodeGroup" and n.node_tree and n.node_tree.name.startswith("EnhancedEye"):
            n.inputs["IrisMajorColor"].default_value = (0.09, 0.045, 0.02, 1); n.inputs["IrisMinorColor"].default_value = (0.03, 0.015, 0.008, 1)
            n.inputs["IrisSection4Color"].default_value = (0.02, 0.01, 0.005, 1)
            n.inputs["EyeWhiteColor"].default_value = (0.75, 0.70, 0.66, 1)
    di = m.node_tree.nodes.get("diffuseIntensity")
    if di and owner in HAIR_TINT and any(h in m.name for h in ("afro", "bob", "short", "long", "braid", "ponytail", "eyebrow")):
        di.blend_type = "MULTIPLY"; di.inputs[0].default_value = 1.0
        di.inputs["Color1"].default_value = (*[c * 3.5 for c in HAIR_TINT[owner]], 1)
scene = bpy.context.scene
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
nt = world.node_tree; env = nt.nodes.new("ShaderNodeTexEnvironment")
env.image = bpy.data.images.load("/home/claude/real/ph/hdri/highway_bridge_sunset_2k.hdr")
nt.links.new(env.outputs[0], nt.nodes["Background"].inputs[0]); nt.nodes["Background"].inputs[1].default_value = 1.0
bpy.ops.mesh.primitive_plane_add(size=40); fl = bpy.context.active_object
m = bpy.data.materials.new("floor"); m.use_nodes = True; m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.05, 0.045, 0.04, 1)
m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.35; fl.data.materials.append(m)
bpy.ops.object.light_add(type="AREA", location=(2.5, -3.5, 3.2)); k = bpy.context.active_object; k.data.energy = 900; k.data.size = 2.5
k.rotation_euler = (Vector((0, 0, 1.2)) - k.location).to_track_quat("-Z", "Y").to_euler()
bpy.ops.object.light_add(type="AREA", location=(-3, 2.5, 2.8)); r = bpy.context.active_object; r.data.energy = 700; r.data.color = (1, 0.75, 0.4); r.data.size = 1.5
r.rotation_euler = (Vector((0, 0, 1.4)) - r.location).to_track_quat("-Z", "Y").to_euler()
bpy.ops.object.camera_add(location=(0, -6.2, 1.25)); cam = bpy.context.active_object; scene.camera = cam
cam.rotation_euler = (Vector((0, 0, 0.98)) - cam.location).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = 42
scene.render.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = S; scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = W, H; scene.render.filepath = OUT
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Base Contrast"
bpy.ops.render.render(write_still=True); print("RENDERED", OUT)
