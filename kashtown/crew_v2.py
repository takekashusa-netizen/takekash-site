"""KashTown character kit v2 — organic bodies (skin modifier), faces, detailed hair, layered clothing,
cel shading + ink outlines. Original characters only. exec() this file inside a Blender scene script.

build_character(spec) -> collection holding every part; place with place_character(coll, x, y, yaw, scale).
"""
import bpy, bmesh, math, random
from mathutils import Vector, Matrix

_rnd = random.Random(7)
DETAIL = globals().get("DETAIL", 1)   # 1 = crowd/wide, 2 = hero close-up

# ---------------- materials ----------------
_MAT_CACHE = {}
def toon(name, color, emit=None, estr=0.0, rim=True):
    """Cel look in Cycles: diffuse + flat self-light fill + warm fresnel rim."""
    key = (name, tuple(round(c, 3) for c in color), emit, estr)
    if key in _MAT_CACHE: return _MAT_CACHE[key]
    m = bpy.data.materials.new(name); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links
    for x in list(n): n.remove(x)
    out = n.new("ShaderNodeOutputMaterial")
    dif = n.new("ShaderNodeBsdfDiffuse"); dif.inputs["Color"].default_value = (*color, 1)
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (*(emit or color), 1)
    em.inputs["Strength"].default_value = estr if emit else (1.25 if max(color) < 0.2 else 0.9)
    mix = n.new("ShaderNodeMixShader"); mix.inputs[0].default_value = 0.92 if emit else 0.45
    l.new(dif.outputs[0], mix.inputs[1]); l.new(em.outputs[0], mix.inputs[2])
    last = mix
    if rim and not emit:
        fr = n.new("ShaderNodeLayerWeight"); fr.inputs["Blend"].default_value = 0.18
        ramp = n.new("ShaderNodeValToRGB"); ramp.color_ramp.interpolation = "CONSTANT"
        ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
        ramp.color_ramp.elements[1].position = 0.72; ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
        l.new(fr.outputs["Facing"], ramp.inputs[0])
        rimem = n.new("ShaderNodeEmission"); rimem.inputs["Color"].default_value = (1.0, 0.72, 0.42, 1)
        rimem.inputs["Strength"].default_value = 0.9
        add = n.new("ShaderNodeMixShader")
        l.new(ramp.outputs[0], add.inputs[0]); l.new(mix.outputs[0], add.inputs[1]); l.new(rimem.outputs[0], add.inputs[2])
        last = add
    l.new(last.outputs[0], out.inputs[0])
    _MAT_CACHE[key] = m
    return m

def _ink():
    if "INK" in _MAT_CACHE: return _MAT_CACHE["INK"]
    m = bpy.data.materials.new("ink"); m.use_nodes = True
    n = m.node_tree.nodes; l = m.node_tree.links
    for x in list(n): n.remove(x)
    out = n.new("ShaderNodeOutputMaterial"); geo = n.new("ShaderNodeNewGeometry")
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (0.012, 0.009, 0.007, 1)
    tr = n.new("ShaderNodeBsdfTransparent"); mix = n.new("ShaderNodeMixShader")
    l.new(geo.outputs["Backfacing"], mix.inputs[0]); l.new(em.outputs[0], mix.inputs[1]); l.new(tr.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], out.inputs[0])
    _MAT_CACHE["INK"] = m
    return m

INK_BLACK = None
def ink_black():
    return toon("inkline", (0.015, 0.012, 0.01), rim=False)

def _outline(o, t=0.012):
    if o.type != "MESH": return
    if _ink().name not in [m.name for m in o.data.materials if m]:
        o.data.materials.append(_ink())
    s = o.modifiers.new("ink", "SOLIDIFY"); s.thickness = -t; s.offset = 1.0
    s.use_flip_normals = True; s.material_offset = len(o.data.materials) - 1
    s.use_rim = False

# ---------------- primitives into a collection ----------------
class Kit:
    def __init__(self, name):
        self.coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(self.coll)
        self.name = name
    def _take(self, o, m, outline=0.012, smooth=True):
        for c in list(o.users_collection): c.objects.unlink(o)
        self.coll.objects.link(o)
        if m: o.data.materials.append(m)
        if smooth and o.type == "MESH":
            for p in o.data.polygons: p.use_smooth = True
        if outline: _outline(o, outline)
        return o
    def sph(self, r, loc, m, sc=(1, 1, 1), rot=(0, 0, 0), seg=24, outline=0.010):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, rotation=rot, segments=seg, ring_count=max(8, seg // 2))
        o = bpy.context.active_object; o.scale = sc; return self._take(o, m, outline)
    def cyl(self, r, d, loc, m, rot=(0, 0, 0), v=16, r2=None, outline=0.010, smooth=True):
        if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=d, location=loc, rotation=rot)
        else: bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r, radius2=r2, depth=d, location=loc, rotation=rot)
        return self._take(bpy.context.active_object, m, outline, smooth)
    def box(self, sz, loc, m, rot=(0, 0, 0), bevel=0.0, outline=0.008):
        bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot); o = bpy.context.active_object
        o.scale = (sz[0] / 2, sz[1] / 2, sz[2] / 2)
        if bevel:
            b = o.modifiers.new("bv", "BEVEL"); b.width = bevel; b.segments = 2; b.limit_method = "NONE"
        return self._take(o, m, outline, smooth=False)
    def torus(self, R, r, loc, m, rot=(0, 0, 0), sc=(1, 1, 1), outline=0.0):
        bpy.ops.mesh.primitive_torus_add(location=loc, rotation=rot, major_radius=R, minor_radius=r, major_segments=32, minor_segments=10)
        o = bpy.context.active_object; o.scale = sc; return self._take(o, m, outline)
    def skin(self, verts, edges, radii, m, root=0, subsurf=2, outline=0.012, name="skin"):
        """Organic tube body from a joint graph (Skin modifier) — continuous shoulders, elbows, knees."""
        me = bpy.data.meshes.new(name); me.from_pydata(verts, edges, [])
        o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
        o.modifiers.new("skin", "SKIN")
        sv = me.skin_vertices[0].data
        for i, r in enumerate(radii):
            sv[i].radius = r if isinstance(r, (tuple, list)) else (r, r)
            sv[i].use_root = (i == root)
        ss = o.modifiers.new("sub", "SUBSURF"); ss.levels = subsurf; ss.render_levels = subsurf + (1 if DETAIL >= 2 else 0)
        o.modifiers["skin"].use_smooth_shade = True
        return self._take(o, m, outline, smooth=False)
    def curve_tube(self, pts, r, m, outline=0.006, taper_end=0.6):
        cd = bpy.data.curves.new("hair", "CURVE"); cd.dimensions = "3D"; cd.bevel_depth = r; cd.bevel_resolution = 3
        sp = cd.splines.new("POLY"); sp.points.add(len(pts) - 1)
        for i, p in enumerate(pts):
            sp.points[i].co = (*p, 1); sp.points[i].radius = 1.0 - (1 - taper_end) * i / max(1, len(pts) - 1)
        o = bpy.data.objects.new("tube", cd); bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        bpy.ops.object.convert(target="MESH"); o = bpy.context.active_object; o.select_set(False)
        return self._take(o, m, outline)
    def bumpy(self, r, loc, m, sc=(1, 1, 1), strength=0.035, scale=0.08):
        """Coily-hair volume: icosphere displaced by cellular noise."""
        bpy.ops.mesh.primitive_ico_sphere_add(radius=r, subdivisions=4, location=loc)
        o = bpy.context.active_object; o.scale = sc
        tex = bpy.data.textures.new("coil", "VORONOI"); tex.noise_scale = scale
        d = o.modifiers.new("coil", "DISPLACE"); d.texture = tex; d.strength = strength; d.mid_level = 0.6
        return self._take(o, m, 0.010)

# ---------------- the rig (pose as joint positions) ----------------
def skeleton(h=1.0, pose="stand", build=1.0):
    """Joint positions (metres) for a ~1.80 m figure facing +X. build widens shoulders/hips."""
    s = h
    J = {
        "pelvis": (0, 0, 0.98), "spine": (0, 0, 1.16), "chest": (0, 0, 1.33), "neck": (0.01, 0, 1.50),
        "head": (0.015, 0, 1.585),
    }
    hp = 0.095 * build
    arms = {  # left-arm joints (shoulder, elbow, wrist, hand); right mirrors in Y
        "stand": [(0, 0.195, 1.45), (0.0, 0.25, 1.18), (0.04, 0.265, 0.94), (0.06, 0.265, 0.85)],
        "hip":   [(0, 0.195, 1.45), (-0.08, 0.33, 1.20), (0.0, 0.20, 1.00), (0.04, 0.17, 0.97)],
        "cross": [(0, 0.195, 1.45), (0.08, 0.22, 1.20), (0.17, 0.02, 1.28), (0.18, -0.06, 1.30)],
        "staff": [(0, 0.195, 1.45), (0.10, 0.25, 1.20), (0.25, 0.22, 1.17), (0.30, 0.22, 1.17)],
        "work":  [(0, 0.195, 1.45), (0.14, 0.24, 1.20), (0.34, 0.16, 1.08), (0.42, 0.14, 1.06)],
        "low":   [(0, 0.195, 1.45), (0.16, 0.24, 1.17), (0.36, 0.14, 0.92), (0.43, 0.12, 0.88)],
        "raise": [(0, 0.195, 1.45), (0.10, 0.27, 1.66), (0.18, 0.22, 1.86), (0.21, 0.21, 1.93)],
        "carry": [(0, 0.195, 1.45), (0.12, 0.25, 1.22), (0.28, 0.12, 1.25), (0.33, 0.06, 1.26)],
    }
    legs = {"stand": [(0, 0, 0.95), (0.02, 0.005, 0.52), (0.0, 0.01, 0.10), (0.15, 0.015, 0.04)],
            "contra": [(0, 0, 0.95), (0.05, 0.03, 0.53), (0.03, 0.06, 0.10), (0.18, 0.07, 0.04)]}
    legpose = "stand"
    if "|" in pose: pose, legpose = pose.split("|")
    DZ = {"stand": 0.0, "kneel": -0.42, "sit": -0.76, "stride": -0.03}[legpose]
    pl, pr = (pose.split("+") + [pose])[:2] if "+" in pose else (pose, pose)
    for side, key in ((1, pl), (-1, pr)):
        tag = "L" if side > 0 else "R"
        arm = arms.get(key, arms["stand"])
        for nm, p in zip(("sh", "el", "wr", "ha"), arm):
            yy = p[1] * (build if nm == "sh" else 1.0)
            J[nm + tag] = (p[0], side * yy, p[2])
        w = J["wr" + tag]
        J["th" + tag] = (w[0] + 0.045, w[1] - side * 0.02, w[2] - 0.035)
    for k in list(J.keys()):   # lower the whole upper body for kneeling / sitting
        J[k] = (J[k][0], J[k][1], J[k][2] + DZ)
    for side in (1, -1):
        tag = "L" if side > 0 else "R"
        hz = 0.95 + DZ
        if legpose == "kneel":   # left knee down, right foot planted
            if side > 0: L4 = [(0, 0, hz), (0.30, 0.03, 0.30), (0.30, 0.04, 0.10), (0.45, 0.045, 0.04)]
            else:        L4 = [(0, 0, hz), (0.05, 0.02, 0.07), (-0.38, 0.03, 0.07), (-0.50, 0.03, 0.04)]
        elif legpose == "sit":   # cross-legged scribe
            L4 = [(0, 0, hz), (0.22, 0.22, 0.14), (0.24, -0.10, 0.08), (0.30, -0.18, 0.07)]
        elif legpose == "stride":
            L4 = [(0, 0, hz), (0.14 * side, 0.01, 0.50), (0.12 * side - 0.02, 0.01, 0.10), (0.27 * side, 0.015, 0.04)]
        else:
            L4 = legs["stand"]
        J["hip" + tag] = (L4[0][0], side * hp, L4[0][2])
        J["kn" + tag] = (L4[1][0], side * (hp + L4[1][1]), L4[1][2])
        J["an" + tag] = (L4[2][0], side * (hp + L4[2][1]), L4[2][2])
        J["to" + tag] = (L4[3][0], side * (hp + L4[3][1]), L4[3][2])
    return {k: Vector(v) * s for k, v in J.items()}

def graph(J, names, edges):
    idx = {n: i for i, n in enumerate(names)}
    return [tuple(J[n]) for n in names], [(idx[a], idx[b]) for a, b in edges]

def body_graph(J, parts=("torso", "arms", "legs", "neck"), sleeve="long", pants="long"):
    names, edges = ["pelvis"], []
    if "torso" in parts:
        names += ["spine", "chest"]; edges += [("pelvis", "spine"), ("spine", "chest")]
    if "neck" in parts:
        names += ["neck", "head"]; edges += [("chest", "neck"), ("neck", "head")]
    if "arms" in parts:
        for t in "LR":
            names += ["sh" + t]; edges += [("chest", "sh" + t)]
            if sleeve in ("long", "short", "full"):
                names += ["el" + t]; edges += [("sh" + t, "el" + t)]
            if sleeve in ("long", "full"):
                names += ["wr" + t]; edges += [("el" + t, "wr" + t)]
            if sleeve == "full":
                names += ["ha" + t, "th" + t]; edges += [("wr" + t, "ha" + t), ("wr" + t, "th" + t)]
    if "legs" in parts:
        for t in "LR":
            names += ["hip" + t]; edges += [("pelvis", "hip" + t)]
            if pants in ("long", "short", "full"):
                names += ["kn" + t]; edges += [("hip" + t, "kn" + t)]
            if pants in ("long", "full"):
                names += ["an" + t]; edges += [("kn" + t, "an" + t)]
            if pants == "full":
                names += ["to" + t]; edges += [("an" + t, "to" + t)]
    return names, edges

R_BODY = {  # (radius across Y, radius across X) — anatomical profile
    "pelvis": (0.15, 0.11), "spine": (0.135, 0.095), "chest": (0.165, 0.105), "neck": (0.055, 0.055), "head": (0.05, 0.05),
    "shL": (0.062, 0.062), "shR": (0.062, 0.062), "elL": (0.042, 0.042), "elR": (0.042, 0.042),
    "wrL": (0.030, 0.025), "wrR": (0.030, 0.025), "haL": (0.040, 0.018), "haR": (0.040, 0.018),
    "thL": (0.016, 0.016), "thR": (0.016, 0.016),
    "hipL": (0.085, 0.085), "hipR": (0.085, 0.085), "knL": (0.052, 0.052), "knR": (0.052, 0.052),
    "anL": (0.036, 0.036), "anR": (0.036, 0.036), "toL": (0.04, 0.035), "toR": (0.04, 0.035),
}

def radii(names, mult=1.0, extra=None, build=1.0):
    out = []
    for n in names:
        a, b = R_BODY[n]
        k = mult * (extra.get(n, 1.0) if extra else 1.0)
        if n in ("pelvis", "spine", "chest", "shL", "shR"): a *= build
        out.append((a * k, b * k))
    return out

# ---------------- head & face ----------------
def head(K, J, skin_m, spec):
    hc = J["head"] + Vector((0.0, 0, 0.115))
    K.sph(0.112, hc, skin_m, sc=(1.02, 0.92, 1.10), outline=0.010)                    # cranium
    K.sph(0.085, hc + Vector((0.03, 0, -0.065)), skin_m, sc=(1.0, 0.95, 0.9), outline=0.008)   # jaw/cheeks
    for t in (1, -1):
        K.sph(0.026, hc + Vector((-0.005, t * 0.103, -0.005)), skin_m, sc=(0.45, 0.6, 1.0), outline=0.004)  # ears
    K.cyl(0.017, 0.036, hc + Vector((0.113, 0, -0.024)), toon(spec['name'] + '_nose', spec['skin'], rim=False), rot=(0, math.pi / 2 + 0.25, 0), v=12, r2=0.011, outline=0)  # nose
    K.box((0.004, 0.022, 0.004), hc + Vector((0.118, 0.006, -0.038)), ink_black(), rot=(0.25, 0, 0), outline=0)   # nose underside ink stroke
    lip = toon(spec["name"] + "_lip", tuple(c * 0.82 for c in spec["skin"]), rim=False)
    K.sph(0.024, hc + Vector((0.100, 0, -0.068)), lip, sc=(0.3, 1.0, 0.26), outline=0.0)  # lips
    K.box((0.006, 0.042, 0.0035), (hc + Vector((0.1065, 0, -0.068))), ink_black(), outline=0)  # mouth line
    if DETAIL >= 2:
        K.sph(0.006, hc + Vector((0.104, 0, -0.058)), toon("liphi", tuple(min(1, c * 1.5) for c in spec["skin"]), rim=False), sc=(0.4, 2.2, 0.5), outline=0)  # lip highlight
        for t in (1, -1):
            K.box((0.003, 0.004, 0.02), hc + Vector((0.087, t * 0.025, -0.04)), toon("crease", tuple(c * 0.6 for c in spec["skin"]), rim=False), rot=(t * 0.5, 0, 0), outline=0)  # smile lines
            K.sph(0.004, hc + Vector((0.004, t * 0.112, -0.032)), GOLD_T(), outline=0)   # stud earrings
    eye_style = spec.get("eyes", "open")
    if spec.get("shades"):
        lens = toon(spec["name"] + "_lens", spec["shades"], emit=spec["shades"], estr=2.0)
        K.box((0.03, 0.17, 0.035), hc + Vector((0.105, 0, 0.012)), toon("frame", (0.02, 0.02, 0.025), rim=False), bevel=0.008)
        for t in (1, -1):
            K.box((0.006, 0.066, 0.026), hc + Vector((0.121, t * 0.04, 0.012)), lens, outline=0)
    else:
        for t in (1, -1):
            e = hc + Vector((0.098, t * 0.04, 0.012))
            K.sph(0.019, e, toon("sclera", (0.95, 0.93, 0.88), rim=False), sc=(0.45, 1.25, 0.62 if eye_style == "open" else 0.4), outline=0.004)
            K.sph(0.011, e + Vector((0.008, -t * 0.002, -0.001)), toon("iris", (0.12, 0.06, 0.03), rim=False), sc=(0.5, 1, 1), outline=0)
            K.sph(0.004, e + Vector((0.013, -t * 0.006, 0.004)), toon("glint", (1, 1, 1), emit=(1, 1, 1), estr=3), outline=0)
            # heavy anime brow, angled for attitude
            K.box((0.012, 0.05, 0.011), e + Vector((0.006, t * 0.002, 0.032)), ink_black(), rot=(t * spec.get("brow", 0.22), 0, 0), outline=0)
            K.box((0.004, 0.05, 0.004), e + Vector((0.009, 0, 0.013)), ink_black(), outline=0)   # upper lash line
            if DETAIL >= 2:
                for k in range(4):   # individual lashes flicking outward
                    K.box((0.002, 0.003, 0.012), e + Vector((0.011, t * (0.008 + k * 0.006), 0.018)), ink_black(), rot=(t * (0.4 + 0.15 * k), 0, 0), outline=0)
                K.box((0.003, 0.03, 0.002), e + Vector((0.01, 0, -0.012)), toon("lowerlid", tuple(c * 0.6 for c in spec["skin"]), rim=False), outline=0)
    return hc

def hair(K, hc, spec):
    H = toon(spec["name"] + "_hair", spec.get("hair_col", (0.02, 0.015, 0.012)))
    style = spec.get("hair", "fade")
    if style in ("fade", "afro", "puffs", "braids", "locs", "topknot", "cornrows"):
        K.sph(0.113, hc + Vector((-0.024, 0, 0.032)), H, sc=(1.02, 0.97, 0.98), outline=0.006)   # hairline cap
    if style == "afro":
        K.bumpy(0.19, hc + Vector((-0.06, 0, 0.11)), H, sc=(0.95, 1.05, 0.9))
    elif style == "puffs":
        for t in (1, -1): K.bumpy(0.11, hc + Vector((-0.03, t * 0.12, 0.11)), H)
    elif style == "cornrows":
        for k in range(7):
            yy = -0.075 + k * 0.025
            pts = [hc + Vector((0.09 - a * 0.045, yy * (1 - 0.1 * a), 0.105 - 0.012 * a * a)) for a in range(6)]
            K.curve_tube([tuple(p) for p in pts], 0.009, H, outline=0.002, taper_end=0.8)
    elif style == "braids":
        for k in range(9):
            a = math.radians(-70 + k * 17.5)
            base = hc + Vector((-0.06 * math.cos(a) - 0.04, 0.1 * math.sin(a), 0.02))
            pts = [base + Vector((-0.015 * i, 0.004 * math.sin(i + k), -0.07 * i)) for i in range(7)]
            K.curve_tube([tuple(p) for p in pts], 0.011, H, outline=0.003, taper_end=0.7)
    elif style == "locs":
        for k in range(11):
            a = math.radians(-100 + k * 20)
            base = hc + Vector((-0.07 * math.cos(a) - 0.02, 0.105 * math.sin(a), 0.03))
            pts = [base + Vector((-0.012 * i + 0.005 * math.sin(i * 1.7 + k), 0.01 * math.sin(i + k) * (1 if a > 0 else -1), -0.075 * i)) for i in range(7)]
            K.curve_tube([tuple(p) for p in pts], 0.016, H, outline=0.004, taper_end=0.85)
    elif style == "topknot":
        K.sph(0.06, hc + Vector((-0.04, 0, 0.12)), H, outline=0.005)
        K.torus(0.035, 0.008, hc + Vector((-0.035, 0, 0.09)), GOLD_T())
    elif style == "wig":   # Egyptian striated wig framing the face
        K.sph(0.13, hc + Vector((-0.045, 0, 0.025)), H, sc=(1.0, 1.12, 1.05), outline=0.008)
        K.cyl(0.115, 0.24, hc + Vector((-0.07, 0, -0.13)), H, v=24, r2=0.13, outline=0.008)
        for t in (1, -1):
            K.box((0.07, 0.045, 0.24), hc + Vector((0.01, t * 0.115, -0.11)), H, bevel=0.015)
            for k in range(6):
                K.box((0.072, 0.047, 0.004), hc + Vector((0.01, t * 0.115, -0.01 - k * 0.04)), toon("wigline", (0.07, 0.055, 0.04), rim=False), outline=0)
    elif style == "nemes":  # striped royal headcloth (gold / lapis)
        K.sph(0.13, hc + Vector((-0.045, 0, 0.03)), GOLD_T(), sc=(1.0, 1.14, 1.06), outline=0.008)
        lap = toon("lapis", (0.06, 0.12, 0.45))
        for t in (1, -1):
            K.box((0.06, 0.035, 0.24), hc + Vector((0.015, t * 0.125, -0.13)), GOLD_T(), bevel=0.01)
            for k in range(5):
                K.box((0.062, 0.037, 0.012), hc + Vector((0.015, t * 0.125, -0.04 - k * 0.042)), lap, outline=0)
        K.torus(0.118, 0.012, hc + Vector((0.0, 0, 0.04)), lap, sc=(1.0, 0.98, 1))
        K.cyl(0.018, 0.07, hc + Vector((0.11, 0, 0.07)), GOLD_T(), v=10, r2=0.006)   # brow emblem
    elif style == "cap":
        K.sph(0.115, hc + Vector((-0.03, 0, 0.04)), toon(spec["name"] + "_cap", spec.get("cap_col", (0.75, 0.6, 0.25))), sc=(1.02, 0.98, 0.95), outline=0.007)
    if spec.get("beard"):
        K.sph(0.058, hc + Vector((0.05, 0, -0.112)), H, sc=(0.72, 1.12, 0.5), outline=0.004)
    if spec.get("goatee"):
        K.sph(0.019, hc + Vector((0.085, 0, -0.122)), H, sc=(0.8, 0.9, 1.0), outline=0.003)
    if spec.get("headband"):
        K.torus(0.118, 0.010, hc + Vector((0.0, 0, 0.035)), GOLD_T(), sc=(1.0, 0.95, 1))

_GOLD = []
def GOLD_T():
    if not _GOLD: _GOLD.append(toon("goldtoon", (0.95, 0.66, 0.18), emit=(1.0, 0.72, 0.28), estr=0.0))
    return toon("goldtoon2", (0.95, 0.66, 0.18))

# ---------------- clothing ----------------
def outfit(K, J, spec):
    names = spec["name"]
    top = spec.get("top")
    if top:
        kind, col = top
        m = toon(names + "_top", col)
        sleeve = {"tee": "short", "hoodie": "long", "jacket": "long", "tank": "none", "robe": "long", "coat": "long"}.get(kind, "long")
        nm, ed = body_graph(J, parts=("torso", "arms"), sleeve=sleeve)
        vv, ee = graph(J, nm, ed)
        rr = radii(nm, 1.22, {"pelvis": 1.16, "spine": 1.06, "wrL": 1.6, "wrR": 1.6, "elL": 1.3, "elR": 1.3, "shL": 1.15, "shR": 1.15}, build=spec.get("build", 1.0))
        ci = nm.index("chest"); vv.append(tuple(J["neck"] + Vector((0, 0, -0.035)))); ee.append((ci, len(vv) - 1)); rr.append((0.078, 0.074))
        vv.append(tuple(J["pelvis"] + Vector((0.005, 0, -0.16)))); ee.append((0, len(vv) - 1)); rr.append((rr[0][0] * 1.02, rr[0][1] * 1.06))
        top_o = K.skin(vv, ee, rr, m, outline=0.013, name=names + "_top")
        cut_hem(top_o, J["pelvis"].z - 0.075, 0.23)
        if DETAIL >= 2:
            seam = toon(names + "_seam", tuple(c * 0.55 for c in col), rim=False)
            for t in "LR":   # shoulder seams and side seams
                K.box((0.004, 0.006, 0.16), (J["sh" + t] + J["chest"]) / 2 + Vector((0.0, 0, 0.03)), seam, rot=(math.pi / 2, 0, 0), outline=0)
                K.box((0.004, 0.004, 0.34), J["spine"] + Vector((0.0, (1 if t == "L" else -1) * 0.185, -0.05)), seam, outline=0)
            K.box((0.003, 0.30, 0.004), Vector((J["pelvis"].x + 0.13, 0, J["pelvis"].z - 0.055)), seam, outline=0)   # hem stitch
        if kind == "hoodie":
            K.torus(0.11, 0.045, J["neck"] + Vector((-0.06, 0, 0.04)), m, rot=(0, 1.15, 0), sc=(1, 1.1, 1), outline=0.008)
            K.box((0.02, 0.22, 0.12), J["spine"] + Vector((0.125, 0, -0.02)), m, bevel=0.01)              # pocket
            for t in (1, -1): K.cyl(0.004, 0.16, J["chest"] + Vector((0.12, t * 0.04, 0.0)), toon("cord", (0.95, 0.95, 0.92)), v=6)
        if kind == "jacket":
            K.box((0.005, 0.01, 0.5), J["spine"] + Vector((0.155, 0, 0.05)), ink_black(), outline=0)   # zip line
            K.torus(0.075, 0.03, J["neck"] + Vector((0.0, 0, -0.01)), m, sc=(1, 1.25, 0.8), outline=0.006)  # collar
        if kind == "coat":   # long duster flaring to the shins
            sk = K.cyl(0.25, 0.95, J["pelvis"] + Vector((-0.01, 0, -0.38)), m, v=32, r2=0.18, outline=0.014)
            bm = bmesh.new(); bm.from_mesh(sk.data)
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().x > 0.06 and abs(f.normal.z) < 0.9] +
                             [f for f in bm.faces if abs(f.normal.z) > 0.9], context="FACES")
            bm.to_mesh(sk.data); bm.free()
            sol = sk.modifiers.new("thick", "SOLIDIFY"); sol.thickness = 0.015; sk.modifiers.move(len(sk.modifiers) - 1, 0)
            K.torus(0.085, 0.035, J["neck"] + Vector((-0.01, 0, -0.005)), m, sc=(1, 1.3, 1.2), outline=0.007)
    bot = spec.get("bottom")
    if bot:
        kind, col = bot
        m = toon(names + "_bot", col)
        if kind in ("jeans", "pants", "joggers"):
            nm, ed = body_graph(J, parts=("legs",), pants="long")
            ex = {"anL": 1.35, "anR": 1.35} if kind == "joggers" else {"anL": 1.55, "anR": 1.55, "knL": 1.2, "knR": 1.2}
            vv, ee = graph(J, nm, ed); rr = radii(nm, 1.18, ex, build=spec.get("build", 1.0))
            vv.append(tuple(J["pelvis"] + Vector((0, 0, 0.09)))); ee.append((0, len(vv) - 1)); rr.append((rr[0][0] * 0.95, rr[0][1] * 0.98))
            K.skin(vv, ee, rr, m, outline=0.012, name=names + "_pants")
            for t in "LR":
                K.torus(1.0, 0.012, J["an" + t] + Vector((0, 0, 0.03)), m, sc=((0.057 if kind == "joggers" else 0.066),) * 2 + (1.0,), outline=0.003)
        elif kind == "shorts":
            nm, ed = body_graph(J, parts=("legs",), pants="short")
            K.skin(*graph(J, nm, ed), radii(nm, 1.18, build=spec.get("build", 1.0)), m, outline=0.012, name=names + "_shorts")
        elif kind == "kilt":   # pleated shendyt
            K.cyl(0.19, 0.42, J["pelvis"] + Vector((0.0, 0, -0.16)), m, v=28, r2=0.165, outline=0.012)
            for k in range(9):
                a = math.radians(-40 + k * 10)
                K.box((0.003, 0.004, 0.38), J["pelvis"] + Vector((0.185 * math.cos(a), 0.185 * math.sin(a), -0.17)), toon("pleat", tuple(c * 0.8 for c in col), rim=False), rot=(0, -0.05, a), outline=0)
            K.box((0.02, 0.33, 0.05), J["pelvis"] + Vector((0.0, 0, 0.04)), GOLD_T(), bevel=0.01)  # belt
        elif kind == "robe":
            K.cyl(0.21, 0.98, J["pelvis"] + Vector((0.0, 0, -0.43)), m, v=28, r2=0.15, outline=0.013)
        elif kind == "wrap":
            K.cyl(0.2, 0.72, J["pelvis"] + Vector((0.0, 0, -0.3)), m, v=28, r2=0.155, outline=0.012)
            K.box((0.03, 0.06, 0.62), J["chest"] + Vector((0.08, 0.0, -0.05)), m, rot=(0.55, 0, 0), bevel=0.01)
    shoes = spec.get("shoes", ("sneaker", (0.95, 0.95, 0.93)))
    for t in "LR":
        side = 1 if t == "L" else -1
        a, to = J["an" + t], J["to" + t]
        if shoes[0] == "sneaker":
            K.skin([tuple(a + Vector((-0.04, 0, -0.04))), tuple(to + Vector((0.0, 0, -0.01)))], [(0, 1)],
                   [(0.055, 0.05), (0.048, 0.042)], toon(names + "_shoe", shoes[1]), subsurf=2, outline=0.008, name="shoe")
            K.box((0.30, 0.10, 0.025), (a + to) / 2 + Vector((0.0, 0, -0.07)), toon("sole", (0.98, 0.98, 0.96)), bevel=0.008)
            K.box((0.004, 0.06, 0.03), (a + to) / 2 + Vector((0.03, side * 0.045, -0.03)), toon(names + "_swoosh", spec.get("accent", (0.9, 0.7, 0.2)), rim=False), outline=0)
        elif shoes[0] == "boot":
            K.skin([tuple(a + Vector((-0.03, 0, 0.05))), tuple(a + Vector((-0.03, 0, -0.04))), tuple(to + Vector((0.0, 0, -0.01)))], [(0, 1), (1, 2)],
                   [(0.05, 0.05), (0.055, 0.05), (0.048, 0.042)], toon(names + "_boot", shoes[1]), outline=0.008, name="boot")
        elif shoes[0] == "sandal":
            K.box((0.26, 0.09, 0.015), (a + to) / 2 + Vector((0.0, 0, -0.075)), toon("sandal", (0.4, 0.24, 0.1)), bevel=0.005)
            K.cyl(0.035, 0.012, a + Vector((0.03, 0, -0.03)), toon("strap", (0.35, 0.2, 0.08)), rot=(0, 0, 0), v=12, outline=0)
    # accessories
    acc = spec.get("acc", [])
    if "chain" in acc:
        K.torus(0.105, 0.011, J["neck"] + Vector((0.03, 0, -0.07)), GOLD_T(), rot=(0, 0.55, 0), sc=(1.05, 1.2, 1))
        K.cyl(0.026, 0.012, J["chest"] + Vector((0.145, 0, 0.03)), GOLD_T(), rot=(0, math.pi / 2, 0), v=6)
    if "collar" in acc:   # broad wesekh collar: gold, turquoise, carnelian bands
        for k, c in enumerate(((0.95, 0.66, 0.18), (0.10, 0.55, 0.55), (0.7, 0.15, 0.08), (0.95, 0.66, 0.18))):
            K.cyl(0.13 + k * 0.025, 0.018, J["chest"] + Vector((0.0, 0, 0.14 - k * 0.012)), toon("wesekh%d" % k, c), v=32, outline=0.003)
    if "armlets" in acc:
        for t in "LR":
            K.torus(0.052, 0.008, (J["sh" + t] + J["el" + t]) / 2, GOLD_T(), rot=(0, 0, 0), sc=(1, 1, 1))
    if "bow" in acc:
        K.torus(0.62, 0.012, J["haR"] + Vector((0.0, 0.0, 0.25)), toon("bowwood", (0.32, 0.18, 0.08)), rot=(math.pi / 2, 0, 0), sc=(0.35, 1, 1), outline=0.003)
    if "spear" in acc:
        K.cyl(0.014, 2.3, J["haL"] + Vector((0.0, 0.0, 0.45)), toon("shaft", (0.35, 0.22, 0.1)), v=8)
        K.cyl(0.04, 0.2, J["haL"] + Vector((0.0, 0.0, 1.68)), GOLD_T(), v=4, r2=0.0)
    if "staff" in acc:
        K.cyl(0.014, 1.95, Vector((J["haL"].x, J["haL"].y, 0.98)), GOLD_T(), v=8)
        K.sph(0.035, Vector((J["haL"].x, J["haL"].y, 1.97)), GOLD_T())
    if "scroll" in acc:
        K.cyl(0.025, 0.26, J["haR"] + Vector((0.02, 0, 0.0)), toon("papyrus", (0.88, 0.80, 0.6)), rot=(math.pi / 2, 0, 0), v=12)
    if "sword" in acc:  # sheathed blade across the back
        K.cyl(0.018, 1.0, J["spine"] + Vector((-0.14, 0, 0.1)), toon("saya", (0.06, 0.05, 0.05)), rot=(0.75, 0, 0), v=10)
        K.cyl(0.012, 0.22, J["spine"] + Vector((-0.14, -0.33, 0.48)), toon("tsuka", (0.5, 0.06, 0.04)), rot=(0.75, 0, 0), v=8)
    if "headphones" in acc:
        hc = J["head"] + Vector((0.0, 0, 0.115))
        K.torus(0.128, 0.012, hc + Vector((-0.01, 0, 0.02)), toon("hp", (0.05, 0.05, 0.06)), rot=(0, math.pi / 2, 0))
        for t in (1, -1): K.cyl(0.04, 0.03, hc + Vector((0, t * 0.115, 0)), toon(names + "_hpc", spec.get("accent", (0.9, 0.2, 0.2))), rot=(math.pi / 2, 0, 0), v=16)

def cut_hem(o, z, ymax):
    """Bake skin+subsurf, then slice the torso open at z so the hem is a clean edge (sleeves untouched)."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    for mod in [m for m in o.modifiers if m.type == "SOLIDIFY"]: mod.show_viewport = False
    dg.update(); ev = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    for mod in [m for m in o.modifiers if m.type == "SOLIDIFY"]: mod.show_viewport = True
    for mod in [m for m in o.modifiers if m.type in ("SKIN", "SUBSURF")]: o.modifiers.remove(mod)
    bm = bmesh.new(); bm.from_mesh(me)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1))
    kill = [f for f in bm.faces if f.calc_center_median().z < z - 1e-4 and abs(f.calc_center_median().y) < ymax]
    bmesh.ops.delete(bm, geom=kill, context="FACES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # recalc can choose inward for open shells: force outward by comparing with the centroid
    c = sum((v.co for v in bm.verts), Vector()) / max(1, len(bm.verts))
    out = sum(((f.calc_center_median() - c).dot(f.normal) for f in bm.faces))
    if out < 0:
        for f in bm.faces: f.normal_flip()
    bm.to_mesh(me); bm.free()
    old = o.data; o.data = me
    for p in me.polygons: p.use_smooth = True


def hand(K, J, t, S):
    """Palm + four two-joint fingers + thumb, curled slightly, built on the wrist."""
    side = 1 if t == "L" else -1
    w, h = J["wr" + t], J["ha" + t]
    d = (h - w); d = d.normalized() if d.length > 1e-6 else Vector((0, 0, -1))
    up = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    s = d.cross(up).normalized()            # across the knuckles
    n = s.cross(d).normalized()             # palm normal (curl direction)
    if (n.y * side) < 0: n = -n              # curl toward the body side
    palm = w + d * 0.045
    V = [tuple(w), tuple(palm)]; E = [(0, 1)]; R = [(0.030, 0.024), (0.040, 0.017)]
    for k, off in enumerate((-0.021, -0.007, 0.007, 0.021)):
        ln = (0.028, 0.032, 0.030, 0.024)[k]
        b = palm + d * 0.032 + s * off
        kn = b + d * ln + n * 0.006
        tp = kn + d * ln * 0.8 + n * 0.014
        i0 = len(V); V += [tuple(b), tuple(kn), tuple(tp)]
        E += [(1, i0), (i0, i0 + 1), (i0 + 1, i0 + 2)]
        R += [(0.0095, 0.0095), (0.0085, 0.0085), (0.0072, 0.0072)]
    tb = w + d * 0.025 + s * 0.026 * (1 if side > 0 else -1) * -1
    t1 = tb + (d * 0.5 + n * 0.6 - s * 0.2 * side).normalized() * 0.03
    t2 = t1 + (d * 0.8 + n * 0.3).normalized() * 0.026
    i0 = len(V); V += [tuple(tb), tuple(t1), tuple(t2)]
    E += [(0, i0), (i0, i0 + 1), (i0 + 1, i0 + 2)]
    R += [(0.013, 0.013), (0.010, 0.010), (0.0085, 0.0085)]
    K.skin(V, E, R, S, subsurf=1, outline=0.005, name="hand" + t)
    if DETAIL >= 2:
        nail = toon("nail", (0.85, 0.72, 0.62), rim=False)
        for k in range(4):
            tip = Vector(V[4 + k * 3])
            K.sph(0.005, tip + n * -0.004 + d * 0.003, nail, sc=(1, 1, 0.5), outline=0)

def build_character(spec):
    """spec: name, skin, build, pose, hair, top, bottom, shoes, acc, shades, beard..."""
    K = Kit(spec["name"])
    J = skeleton(spec.get("height", 1.0), spec.get("pose", "stand"), spec.get("build", 1.0))
    S = toon(spec["name"] + "_skin", spec["skin"])
    nm, ed = body_graph(J, sleeve="long", pants="full")
    K.skin(*graph(J, nm, ed), radii(nm, 1.0, build=spec.get("build", 1.0)), S, outline=0.012, name=spec["name"] + "_body")
    for t in "LR": hand(K, J, t, S)
    hc = head(K, J, S, spec)
    hair(K, hc, spec)
    outfit(K, J, spec)
    # park the source collection out of the render; instances carry it into the scene
    lc = bpy.context.view_layer.layer_collection.children[K.coll.name]
    lc.exclude = True
    return K.coll

def place_character(coll, x, y, yaw, scale=1.0, z=0.0):
    e = bpy.data.objects.new(coll.name + "_inst", None)
    e.instance_type = "COLLECTION"; e.instance_collection = coll
    e.location = (x, y, z); e.rotation_euler = (0, 0, yaw); e.scale = (scale, scale, scale)
    bpy.context.scene.collection.objects.link(e)
    return e

# ---------------- the cast ----------------
SKINS = [(0.30, 0.16, 0.08), (0.20, 0.10, 0.05), (0.38, 0.22, 0.12), (0.13, 0.065, 0.035), (0.45, 0.28, 0.16), (0.24, 0.12, 0.06)]
STATUS_C = {"live": (0.24, 0.86, 0.52), "build": (0.95, 0.71, 0.29), "you": (0.35, 0.66, 1.0), "llc": (0.69, 0.49, 1.0)}

KASHTOWN_CREW = [
    dict(name="kash", skin=SKINS[0], build=1.08, height=1.04, pose="stand", hair="afro", beard=True, brow=0.3,
         top=("coat", (0.035, 0.035, 0.04)), bottom=("pants", (0.05, 0.05, 0.06)), shoes=("boot", (0.05, 0.04, 0.035)),
         acc=["chain", "sword"], shades=STATUS_C["live"], accent=(0.9, 0.7, 0.2)),
    dict(name="scout", skin=SKINS[1], build=1.0, pose="hip+stand", hair="braids", goatee=True,
         top=("hoodie", (0.62, 0.05, 0.05)), bottom=("jeans", (0.08, 0.12, 0.24)), shoes=("sneaker", (0.95, 0.95, 0.93)),
         acc=["chain"], accent=(0.85, 0.1, 0.1)),
    dict(name="ringer", skin=SKINS[2], build=1.04, pose="cross", hair="locs", beard=True,
         top=("jacket", (0.28, 0.32, 0.15)), bottom=("joggers", (0.12, 0.10, 0.09)), shoes=("boot", (0.35, 0.22, 0.1)),
         acc=["headphones"], shades=STATUS_C["build"], accent=(0.95, 0.7, 0.29)),
    dict(name="broker", skin=SKINS[3], build=1.1, pose="stand", hair="fade", goatee=True, brow=0.32,
         top=("tee", (0.42, 0.18, 0.78)), bottom=("jeans", (0.06, 0.06, 0.07)), shoes=("sneaker", (0.92, 0.75, 0.2)),
         acc=["chain"], accent=(0.69, 0.49, 1.0)),
    dict(name="finder", skin=SKINS[4], build=0.92, height=0.96, pose="stand+hip", hair="puffs",
         top=("jacket", (0.05, 0.55, 0.55)), bottom=("jeans", (0.88, 0.86, 0.80)), shoes=("sneaker", (0.95, 0.95, 0.95)),
         acc=["headphones"], accent=(0.35, 0.66, 1.0)),
    dict(name="ghost", skin=SKINS[5], build=1.0, pose="cross", hair="cornrows",
         top=("hoodie", (0.06, 0.06, 0.07)), bottom=("joggers", (0.06, 0.06, 0.07)), shoes=("sneaker", (0.06, 0.06, 0.06)),
         acc=["sword"], shades=STATUS_C["you"], accent=(0.2, 0.2, 0.2)),
]

# The Beacon's Seven: the seven Kash Bots that draw their power from the Command Center beacon in the Time Vault
BEACON_SEVEN = [
    next(c for c in KASHTOWN_CREW if c["name"] == "ringer"),                       # phone agent
    dict(name="builder", skin=SKINS[2], build=1.12, height=1.02, pose="work", hair="fade", beard=True,
         top=("jacket", (0.80, 0.42, 0.08)), bottom=("pants", (0.16, 0.14, 0.12)), shoes=("boot", (0.30, 0.20, 0.10)),
         acc=["chain"], shades=STATUS_C["build"], accent=(0.95, 0.55, 0.1)),        # website builder
    dict(name="herald", skin=SKINS[4], build=0.94, pose="raise+stand", hair="puffs",
         top=("tee", (0.95, 0.20, 0.45)), bottom=("jeans", (0.10, 0.10, 0.14)), shoes=("sneaker", (0.95, 0.95, 0.95)),
         acc=["headphones"], shades=STATUS_C["live"], accent=(1.0, 0.3, 0.55)),     # social poster
    dict(name="oracle", skin=SKINS[3], build=1.0, height=1.03, pose="staff", hair="locs", beard=True,
         top=("coat", (0.10, 0.16, 0.42)), bottom=("pants", (0.06, 0.07, 0.12)), shoes=("boot", (0.06, 0.05, 0.05)),
         acc=["collar", "staff"], shades=STATUS_C["you"], accent=(0.25, 0.45, 1.0)),  # company brain
    next(c for c in KASHTOWN_CREW if c["name"] == "kash"),                         # crew boss
    dict(name="runner", skin=SKINS[1], build=0.96, pose="stand+stride", hair="cornrows",
         top=("hoodie", (0.05, 0.42, 0.30)), bottom=("joggers", (0.07, 0.07, 0.08)), shoes=("sneaker", (0.30, 0.95, 0.55)),
         acc=["chain"], shades=STATUS_C["live"], accent=(0.2, 0.9, 0.55)),          # browser autopilot
    next(c for c in KASHTOWN_CREW if c["name"] == "scout"),                        # lead machine
]

ANCIENTS_CAST = [   # peoples of c. 1000 BCE — original characters
    dict(name="kushite_archer", skin=SKINS[3], build=1.05, pose="stand", hair="locs", headband=True,
         top=None, bottom=("kilt", (0.86, 0.82, 0.70)), shoes=("sandal", None), acc=["collar", "bow", "armlets"]),
    dict(name="nile_scribe", skin=SKINS[1], build=0.95, pose="stand", hair="wig",
         top=None, bottom=("kilt", (0.94, 0.91, 0.82)), shoes=("sandal", None), acc=["collar", "scroll"]),
    dict(name="kushite_king", skin=SKINS[3], build=1.1, height=1.05, pose="staff", hair="nemes",
         top=None, bottom=("kilt", (0.95, 0.75, 0.3)), shoes=("sandal", None), acc=["collar", "staff", "armlets"]),
    dict(name="queen_mother", skin=SKINS[0], build=0.9, pose="staff", hair="wig", headband=True,
         top=("robe", (0.93, 0.89, 0.80)), bottom=("robe", (0.93, 0.89, 0.80)), shoes=("sandal", None), acc=["collar", "staff"]),
    dict(name="phoenician_sailor", skin=SKINS[4], build=1.02, pose="cross", hair="cap", beard=True, cap_col=(0.45, 0.08, 0.22),
         top=("tee", (0.45, 0.08, 0.22)), bottom=("wrap", (0.45, 0.08, 0.22)), shoes=("sandal", None), acc=[]),
    dict(name="olmec_player", skin=SKINS[2], build=1.08, pose="hip+stand", hair="cap", cap_col=(0.6, 0.4, 0.2), headband=True,
         top=None, bottom=("kilt", (0.55, 0.35, 0.18)), shoes=("sandal", None), acc=["armlets"]),
    dict(name="zhou_minister", skin=SKINS[4], build=0.98, pose="cross", hair="topknot", goatee=True,
         top=("robe", (0.12, 0.10, 0.09)), bottom=("robe", (0.12, 0.10, 0.09)), shoes=("boot", (0.1, 0.08, 0.06)), acc=[]),
    dict(name="kushite_guard", skin=SKINS[5], build=1.1, pose="stand", hair="locs",
         top=None, bottom=("kilt", (0.80, 0.66, 0.38)), shoes=("sandal", None), acc=["spear", "collar", "armlets"]),
]
