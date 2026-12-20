"""KashTown — The Time Vault. Ancient peoples (~1000 BCE) in the KashTown cel-ink style.
Usage: python3 time_vault.py <out_prefix> [samples] [w] [h]
"""
import bpy, math, random, sys
from mathutils import Vector

OUTP = sys.argv[1]
SAMPLES = int(sys.argv[2]) if len(sys.argv) > 2 else 32
W = int(sys.argv[3]) if len(sys.argv) > 3 else 1600
H = int(sys.argv[4]) if len(sys.argv) > 4 else 900
rnd = random.Random(1000)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def pbr(name, c, rough=0.6, metal=0.0, emit=None, estr=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1); b.inputs["Emission Strength"].default_value = estr
    return m

def toon(name, color, emit=None, estr=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links
    for x in list(n): n.remove(x)
    out = n.new("ShaderNodeOutputMaterial")
    dif = n.new("ShaderNodeBsdfDiffuse"); dif.inputs["Color"].default_value = (*color, 1)
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (*(emit or color), 1)
    em.inputs["Strength"].default_value = estr if emit else 1.0
    mix = n.new("ShaderNodeMixShader"); mix.inputs[0].default_value = 0.9 if emit else 0.5
    l.new(dif.outputs[0], mix.inputs[1]); l.new(em.outputs[0], mix.inputs[2]); l.new(mix.outputs[0], out.inputs[0])
    return m

def ink():
    m = bpy.data.materials.new("ink"); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links
    for x in list(n): n.remove(x)
    out = n.new("ShaderNodeOutputMaterial"); geo = n.new("ShaderNodeNewGeometry")
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (0.01, 0.008, 0.006, 1)
    tr = n.new("ShaderNodeBsdfTransparent"); mix = n.new("ShaderNodeMixShader")
    l.new(geo.outputs["Backfacing"], mix.inputs[0]); l.new(em.outputs[0], mix.inputs[1]); l.new(tr.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], out.inputs[0])
    return m
INK = ink()

STONE = pbr("stone", (0.62, 0.50, 0.34), 0.85)
STONE_D = pbr("stone_d", (0.38, 0.29, 0.19), 0.9)
SAND = pbr("sand", (0.78, 0.58, 0.34), 0.95)
GOLD = pbr("gold", (1.0, 0.72, 0.25), 0.2, 1.0, emit=(1.0, 0.7, 0.25), estr=0.6)
GLOW = pbr("glow", (1.0, 0.75, 0.35), 0.3, emit=(1.0, 0.62, 0.22), estr=35)
WATER = pbr("water", (0.03, 0.12, 0.14), 0.05, 0.2)
TRUNK = pbr("trunk", (0.25, 0.17, 0.1), 0.9); FROND = pbr("frond", (0.1, 0.25, 0.05), 0.7)

def obj_add(o, m):
    o.data.materials.append(m); return o
def box(sz, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot); o = bpy.context.active_object
    o.scale = (sz[0] / 2, sz[1] / 2, sz[2] / 2); return obj_add(o, m)
def cyl(r, d, loc, m, v=24, rot=(0, 0, 0), r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=d, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r, radius2=r2, depth=d, location=loc, rotation=rot)
    return obj_add(bpy.context.active_object, m)
def sph(r, loc, m, sc=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=16, ring_count=10)
    o = bpy.context.active_object; o.scale = sc; return obj_add(o, m)

# ---------------- the world outside: desert, river, pyramids ----------------
box((900, 900, 1), (0, 0, -0.5), SAND)
box((900, 26, 0.2), (0, 150, -0.05), WATER)
def pyramid(x, y, base, h, m=STONE):
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=base / math.sqrt(2), radius2=0, depth=h, location=(x, y, h / 2))
    o = bpy.context.active_object; o.rotation_euler = (0, 0, math.pi / 4); obj_add(o, m)
    cyl(base * 0.035, h * 0.07, (x, y, h * 0.965), GOLD, v=4, r2=0, rot=(0, 0, math.pi / 4))
pyramid(-120, 230, 150, 95); pyramid(40, 300, 120, 78); pyramid(170, 250, 70, 45)
for i in range(5):  # step pyramid
    s = 70 - i * 13
    box((s, s, 7), (-260, 160, 3.5 + i * 7), STONE_D)
# obelisks lining the processional way
for side in (-1, 1):
    for k in range(4):
        x = side * 14; y = 40 + k * 22
        cyl(1.4, 20, (x, y, 10), STONE, v=4, r2=0.9, rot=(0, 0, math.pi / 4))
        cyl(0.95, 2.2, (x, y, 21.1), GOLD, v=4, r2=0, rot=(0, 0, math.pi / 4))
# palms by the river
def palm(x, y, h):
    for s in range(6):
        t = s / 6; cyl(0.3 - 0.1 * t, h / 6 * 1.05, (x + 0.5 * t * t, y, h * (s + 0.5) / 6), TRUNK, v=8)
    for f in range(8):
        a = f / 8 * math.tau
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.55, radius2=0.02, depth=3.8,
                                        location=(x + 0.5 + math.cos(a) * 1.6, y + math.sin(a) * 1.6, h - 0.5))
        o = bpy.context.active_object; obj_add(o, FROND); o.scale = (1, 0.12, 1)
        o.rotation_mode = "ZYX"; o.rotation_euler = (0, math.pi / 2 + 0.55, a)
for i in range(26):
    palm(rnd.uniform(-200, 200), 150 + rnd.choice((-1, 1)) * rnd.uniform(16, 30), rnd.uniform(9, 14))

# ---------------- the Time Vault: open-air chamber of columns around a sun-dial floor ----------------
cyl(26, 1.2, (0, 0, 0.6), STONE_D, v=64)
cyl(24, 0.08, (0, 0, 1.24), STONE, v=64)
for k in range(12):  # dial hour lines in gold
    a = k / 12 * math.tau
    box((22, 0.25, 0.05), (math.cos(a) * 11.5, math.sin(a) * 11.5, 1.3), GOLD, rot=(0, 0, a))
bpy.ops.mesh.primitive_torus_add(location=(0, 0, 1.3), major_radius=23.5, minor_radius=0.25)
obj_add(bpy.context.active_object, GOLD)
bpy.ops.mesh.primitive_torus_add(location=(0, 0, 1.3), major_radius=4.0, minor_radius=0.18)
obj_add(bpy.context.active_object, GLOW)
# ---------------- the Command Center: the energy beacon of light at the heart of the Vault ----------------
# Takekash HQ's control center, as the ancients would build it: a gold-banded obelisk that drinks the light
# running in along the dial lines and throws one pillar of light into the sky. Seven tablets orbit it,
# one for each desk of the control center.
def beacon_mat(name, col, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial"); add = nt.nodes.new("ShaderNodeAddShader")
    em = nt.nodes.new("ShaderNodeEmission"); em.inputs[0].default_value = (*col, 1); em.inputs[1].default_value = strength
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    lw = nt.nodes.new("ShaderNodeLayerWeight"); lw.inputs[0].default_value = 0.35       # soft edges: bright core, faint rim
    inv = nt.nodes.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = strength
    nt.links.new(lw.outputs["Facing"], inv.inputs[1]); nt.links.new(inv.outputs[0], mul.inputs[0])
    nt.links.new(mul.outputs[0], em.inputs[1])
    nt.links.new(tr.outputs[0], add.inputs[0]); nt.links.new(em.outputs[0], add.inputs[1]); nt.links.new(add.outputs[0], out.inputs[0])
    try: m.blend_method = "BLEND"
    except Exception: pass
    return m
BEAM = beacon_mat("beacon_beam", (1.0, 0.72, 0.32), 16.0)
HALO = beacon_mat("beacon_halo", (1.0, 0.66, 0.22), 4.0)
CORE = pbr("beacon_core", (1.0, 0.85, 0.5), 0.2, 0.0, emit=(1.0, 0.82, 0.45), estr=40.0)
LINE = pbr("beacon_line", (1.0, 0.7, 0.3), 0.3, 0.0, emit=(1.0, 0.62, 0.2), estr=6.0)
TAB = pbr("beacon_tablet", (0.10, 0.07, 0.04), 0.5)
TXT = pbr("beacon_text", (1.0, 0.75, 0.3), 0.3, 0.0, emit=(1.0, 0.7, 0.28), estr=12.0)

cyl(2.6, 1.4, (0, 0, 1.9), STONE_D, v=8, r2=2.2)                                # stepped plinth
cyl(2.0, 0.6, (0, 0, 2.9), GOLD, v=8, r2=1.7)
cyl(1.25, 15, (0, 0, 10.7), STONE, v=4, r2=0.8, rot=(0, 0, math.pi / 4))         # the obelisk
for zb in (5.0, 9.5, 14.0):
    t = (zb - 3.2) / 15
    cyl(1.25 - 0.45 * t + 0.08, 0.35, (0, 0, zb), GOLD, v=4, rot=(0, 0, math.pi / 4))   # gold bands
for k in range(4):                                                               # glowing glyph seams up each face
    a = k / 4 * math.tau + math.pi / 4 + math.pi / 4
    box((0.12, 0.06, 13.0), (math.cos(a) * 1.02, math.sin(a) * 1.02, 10.2), LINE, rot=(0, -0.0, a))
cyl(0.85, 2.2, (0, 0, 19.3), CORE, v=4, r2=0, rot=(0, 0, math.pi / 4))           # crystal pyramidion, white-hot
cyl(0.7, 380, (0, 0, 210), BEAM, v=32, r2=1.6)                                    # the pillar of light into the sky
# light runs in along the twelve dial lines to the beacon
for k in range(12):
    a = k / 12 * math.tau
    box((19, 0.09, 0.05), (math.cos(a) * 13.0, math.sin(a) * 13.0, 1.36), LINE, rot=(0, 0, a))
# seven tablets orbit the beacon, one for each of the Beacon's Seven Kash Bots
DESKS = ("RINGER\nPHONE", "BUILDER\nSITES", "HERALD\nSOCIAL", "ORACLE\nBRAIN", "KASH\nCREW", "RUNNER\nAUTOPILOT", "SCOUT\nLEADS")
for i, label in enumerate(DESKS):
    a = i / len(DESKS) * math.tau + 0.35
    x, y, z = math.cos(a) * 5.2, math.sin(a) * 5.2, 7.5 + 1.6 * math.sin(i * 1.7)
    box((2.4, 0.14, 1.5), (x, y, z), TAB, rot=(0, 0, a + math.pi / 2))
    box((2.5, 0.1, 1.6), (x, y, z), LINE, rot=(0, 0, a + math.pi / 2))
    for side in (1, -1):   # the name reads from both faces of the tablet
        bpy.ops.object.text_add(location=(x + side * math.cos(a) * 0.09, y + side * math.sin(a) * 0.09, z + 0.18))
        t = bpy.context.active_object; t.data.body = label; t.data.align_x = "CENTER"; t.data.size = 0.36 if len(label) < 14 else 0.3
        t.data.extrude = 0.01; t.data.materials.append(TXT)
        t.rotation_euler = (math.pi / 2, 0, a + math.pi / 2 + (0 if side == 1 else math.pi))
    bpy.ops.object.light_add(type="POINT", location=(x * 1.15, y * 1.15, z)); L = bpy.context.active_object
    L.data.energy = 60; L.data.color = (1, 0.7, 0.3); L.data.shadow_soft_size = 0.8
bpy.ops.mesh.primitive_torus_add(location=(0, 0, 7.5), major_radius=5.2, minor_radius=0.05)   # their orbit
obj_add(bpy.context.active_object, LINE)
bpy.ops.object.light_add(type="POINT", location=(0, 0, 19.3)); L = bpy.context.active_object
L.data.energy = 9000; L.data.color = (1, 0.78, 0.42); L.data.shadow_soft_size = 1.2
bpy.ops.object.light_add(type="POINT", location=(0, 0, 4.0)); L = bpy.context.active_object
L.data.energy = 2500; L.data.color = (1, 0.68, 0.32); L.data.shadow_soft_size = 2.0
# colonnade: 16 lotus-capital columns, open on the river side
for k in range(16):
    a = k / 16 * math.tau
    if abs(math.sin(a) - 1) < 0.25: continue   # leave the processional gap facing the river
    x, y = math.cos(a) * 21, math.sin(a) * 21
    cyl(1.0, 16, (x, y, 9.2), STONE, v=16)
    cyl(1.0, 1.4, (x, y, 17.9), STONE, v=16, r2=1.6)                        # flared lotus capital
    box((2.8, 2.8, 0.8), (x, y, 19.0), STONE_D)
    cyl(1.05, 0.35, (x, y, 5.0), GOLD, v=16)
    cyl(0.5, 1.2, (x * 0.88, y * 0.88, 1.8), STONE_D, v=12)                  # brazier
    cyl(0.32, 0.5, (x * 0.88, y * 0.88, 2.6), GLOW, v=10, r2=0.05)
    bpy.ops.object.light_add(type="POINT", location=(x * 0.88, y * 0.88, 3.2))
    L = bpy.context.active_object; L.data.energy = 260; L.data.color = (1, 0.6, 0.25); L.data.shadow_soft_size = 0.4

# ---------------- the ancients (~1000 BCE) ----------------
SKIN = [(0.24, 0.12, 0.06), (0.16, 0.08, 0.04), (0.34, 0.19, 0.10), (0.42, 0.26, 0.15), (0.30, 0.17, 0.09), (0.12, 0.06, 0.03)]
HAIR = toon("hair", (0.02, 0.015, 0.012))
LINEN = toon("linen", (0.92, 0.88, 0.78))

def person(name, skin, garb, garb_col, head, extras, sc=1.0):
    S = toon(name + "_s", skin); G = toon(name + "_g", garb_col)
    P = []
    for side in (-1, 1):
        P.append(cyl(0.085, 0.86, (0, side * 0.11, 0.47), S, 12, r2=0.07))
        P.append(box((0.28, 0.12, 0.06), (0.05, side * 0.11, 0.03), toon(name + "_sand", (0.35, 0.2, 0.1))))
    P.append(cyl(0.21, 0.56, (0, 0, 1.22), S if garb == "kilt" else G, 14, r2=0.25))
    P.append(sph(0.25, (0, 0, 1.47), S if garb == "kilt" else G, (0.75, 1.0, 0.35)))
    if garb == "kilt": P.append(cyl(0.27, 0.5, (0, 0, 0.82), G, 16, r2=0.21))
    elif garb == "robe": P.append(cyl(0.34, 1.1, (0, 0, 0.6), G, 16, r2=0.22))
    elif garb == "wrap":
        P.append(cyl(0.29, 0.75, (0, 0, 0.75), G, 16, r2=0.22))
        P.append(box((0.08, 0.5, 0.7), (0.0, 0.05, 1.25), G, rot=(0.6, 0, 0)))
    for side in (-1, 1):
        P.append(cyl(0.062, 0.62, (0.02, side * 0.31, 1.18), S, 10, rot=(side * 0.12, -0.08, 0), r2=0.052))
        P.append(sph(0.055, (0.05, side * 0.34, 0.86), S))
    P.append(cyl(0.055, 0.12, (0, 0, 1.58), S, 10))
    P.append(sph(0.13, (0.01, 0, 1.72), S, (1.0, 0.92, 1.12)))
    for side in (-1, 1): P.append(sph(0.016, (0.12, side * 0.045, 1.75), HAIR))   # eyes
    if head == "wig":        # shoulder-length braided wig
        P.append(sph(0.155, (-0.02, 0, 1.76), HAIR, (1.0, 1.05, 1.15)))
        P.append(cyl(0.15, 0.3, (-0.04, 0, 1.6), HAIR, 16, r2=0.17))
    elif head == "cap":      # close cap with gold band
        P.append(sph(0.138, (-0.005, 0, 1.75), toon(name + "_cap", (0.75, 0.6, 0.25)), (1, 1, 0.95)))
    elif head == "locs":
        P.append(sph(0.138, (-0.005, 0, 1.76), HAIR))
        for k in range(6): P.append(cyl(0.022, 0.55, (-0.15, -0.075 + k * 0.03, 1.55), HAIR, 6, rot=(0, 0.25, 0)))
    elif head == "topknot":
        P.append(sph(0.136, (-0.005, 0, 1.75), HAIR, (1, 1, 0.9))); P.append(sph(0.07, (-0.03, 0, 1.9), HAIR))
    elif head == "shaved":
        pass
    if "collar" in extras:   # broad gold collar
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.27, depth=0.06, location=(0, 0, 1.5))
        P.append(obj_add(bpy.context.active_object, GOLD))
    if "spear" in extras:
        P.append(cyl(0.022, 2.4, (0.08, 0.38, 1.15), toon(name + "_shaft", (0.35, 0.22, 0.1)), 6))
        P.append(cyl(0.05, 0.22, (0.08, 0.38, 2.42), GOLD, 4, r2=0.0))
    if "bow" in extras:
        bpy.ops.mesh.primitive_torus_add(location=(-0.12, -0.36, 1.2), major_radius=0.6, minor_radius=0.02)
        o = bpy.context.active_object; o.scale = (0.35, 1, 1); o.rotation_euler = (math.pi / 2, 0, 0)
        P.append(obj_add(o, toon(name + "_bow", (0.3, 0.18, 0.08))))
    if "scroll" in extras:
        P.append(cyl(0.04, 0.32, (0.14, -0.3, 0.98), LINEN, 10, rot=(math.pi / 2, 0, 0)))
    if "staff" in extras:
        P.append(cyl(0.025, 1.9, (0.1, -0.38, 0.95), GOLD, 8))
    if "headband" in extras:
        bpy.ops.mesh.primitive_torus_add(location=(0, 0, 1.78), major_radius=0.135, minor_radius=0.014)
        P.append(obj_add(bpy.context.active_object, GOLD))
    bpy.ops.object.select_all(action="DESELECT")
    for p in P: p.select_set(True)
    bpy.context.view_layer.objects.active = P[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name; bpy.ops.object.shade_smooth()
    o.data.materials.append(INK)
    s = o.modifiers.new("ink", "SOLIDIFY"); s.thickness = -0.018; s.offset = 1.0
    s.use_flip_normals = True; s.material_offset = len(o.data.materials)
    o.scale = (sc, sc, sc)
    return o

exec(open("/home/claude/out/blender/crew_v2.py").read())
spots = [(3.0, -9.0), (6.2, -7.2), (0.2, -6.4), (-3.2, -8.0), (-6.0, -5.6), (8.8, -4.6), (2.6, -4.0), (-1.8, -3.4)]
for (sp, (x, y)) in zip(ANCIENTS_CAST, spots):
    c = build_character(sp)
    place_character(c, x, y, math.atan2(-14.5 - y, 5.0 - x) + rnd.uniform(-0.25, 0.25), 1.0, 1.27)

for i, spec in enumerate(BEACON_SEVEN):
    a = math.radians(-5 + i * (190 / 6)); x, y = math.cos(a) * 6.2, math.sin(a) * 6.2
    c = build_character(spec)
    place_character(c, x, y, math.atan2(-14.5 - y, 5.0 - x), 1.0, 1.27)

# ---------------- light: low sun through the colonnade, warm sky ----------------
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
wn, wl = world.node_tree.nodes, world.node_tree.links
sky = wn.new("ShaderNodeTexSky")
for t in ("MULTIPLE_SCATTERING", "SINGLE_SCATTERING", "NISHITA"):
    try: sky.sky_type = t; break
    except Exception: pass
for k, v in (("sun_elevation", math.radians(3.5)), ("sun_rotation", math.radians(100)), ("air_density", 1.2), ("aerosol_density", 2.5), ("dust_density", 2.5)):
    if hasattr(sky, k):
        try: setattr(sky, k, v)
        except Exception: pass
wl.new(sky.outputs[0], wn.get("Background").inputs[0]); wn.get("Background").inputs[1].default_value = 0.5
bpy.ops.object.light_add(type="SUN"); sun = bpy.context.active_object
sun.data.energy = 5.0; sun.data.color = (1.0, 0.62, 0.35); sun.data.angle = math.radians(1)
sun.rotation_euler = (math.pi / 2 - math.radians(3.5), 0, math.radians(100) + math.pi / 2)
bpy.ops.object.light_add(type="SUN"); key = bpy.context.active_object   # warm key from the camera side so faces read
key.data.energy = 2.6; key.data.color = (1.0, 0.72, 0.48); key.data.angle = math.radians(2)
key.rotation_euler = (Vector((0, 0, 0)) - Vector((-0.45, -0.85, 0.35))).to_track_quat("-Z", "Y").to_euler()
sun.data.energy = 3.2   # the low sun behind them becomes a rim light
bpy.ops.object.light_add(type="AREA", location=(6, -16, 4)); fl = bpy.context.active_object
fl.data.energy = 1500; fl.data.size = 6; fl.data.color = (1, 0.78, 0.55)
fl.rotation_euler = (Vector((1, -6, 1.5)) - fl.location).to_track_quat("-Z", "Y").to_euler()

bpy.ops.object.camera_add(); cam = bpy.context.active_object; scene.camera = cam; cam.data.clip_end = 3000
def look(loc, tgt, lens):
    cam.location = loc; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = lens

r = scene.render; r.engine = "CYCLES"; scene.cycles.device = "CPU"
scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4; scene.cycles.diffuse_bounces = 2; scene.cycles.glossy_bounces = 2; scene.cycles.transparent_max_bounces = 4
r.resolution_x, r.resolution_y = W, H; r.use_persistent_data = True; r.image_settings.file_format = "PNG"
try: scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Punchy"
except Exception: pass
scene.view_settings.exposure = -0.2
SHOTS = sys.argv[5].split(",") if len(sys.argv) > 5 else ["crew", "wide", "beacon"]
for shot in SHOTS:
    cam.data.dof.use_dof = False
    if shot == "crew":
        look((5.0, -14.5, 1.75), (-1.0, 40.0, 8.0), 30)
        cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 7.5; cam.data.dof.aperture_fstop = 4
    elif shot == "beacon":
        look((4.5, -11.5, 2.4), (-0.5, 3.0, 7.6), 20)
    else:
        look((70, -85, 48), (0, 40, 30), 24)
    r.filepath = f"{OUTP}_{shot}.png"
    bpy.ops.render.render(write_still=True); print("RENDERED", r.filepath, flush=True)
