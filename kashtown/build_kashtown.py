"""Build KashTown on a real street layout from OpenStreetMap data (Overpass JSON).

Usage: python3 osm_to_kashtown.py <osm.json> <shot> <out.png> [samples] [w] [h]
Layout (roads, building footprints, parks) comes from the map; look and naming stay KashTown:
golden-hour grade, gold HQ, neon district accents, status-lit bots.
Map data (c) OpenStreetMap contributors, ODbL.
"""
import bpy, bmesh, json, math, random, sys
from mathutils import Vector

SRC, SHOTS, OUTP = sys.argv[1], sys.argv[2].split(","), sys.argv[3]
SHOT = SHOTS[0]
SAMPLES = int(sys.argv[4]) if len(sys.argv) > 4 else 48
W = int(sys.argv[5]) if len(sys.argv) > 5 else 1600
H = int(sys.argv[6]) if len(sys.argv) > 6 else 900
NIGHT = SHOT == "night"
rnd = random.Random(2026)

data = json.load(open(SRC))
els = data["elements"]
lats = [p["lat"] for e in els if "geometry" in e for p in e["geometry"]]
lons = [p["lon"] for e in els if "geometry" in e for p in e["geometry"]]
LAT0, LON0 = sum(lats) / len(lats), sum(lons) / len(lons)
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
def xy(p):
    return ((p["lon"] - LON0) * KX, (p["lat"] - LAT0) * KY)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def mat(name, color, rough=0.5, metal=0.0, emit=None, estr=0.0, coat=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if coat: b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = estr
    return m

M = {
    "ground": mat("ground", (0.36, 0.31, 0.24), 0.95),           # dry SoCal dirt / lots
    "asphalt": mat("asphalt", (0.03, 0.03, 0.035), 0.8),
    "fwy": mat("fwy", (0.05, 0.05, 0.055), 0.75),
    "walk": mat("walk", (0.45, 0.43, 0.40), 0.85),
    "park": mat("park", (0.11, 0.21, 0.06), 0.9),
    "parking": mat("parking", (0.07, 0.07, 0.075), 0.85),
    "line": mat("line", (0.95, 0.75, 0.15), 0.5),
    "stucco": mat("stucco", (0.78, 0.70, 0.58), 0.85),
    "stucco2": mat("stucco2", (0.86, 0.80, 0.70), 0.85),
    "roof": mat("roof", (0.42, 0.20, 0.12), 0.8),                # clay tile tone
    "glass": mat("glass", (0.03, 0.04, 0.05), 0.08, 0.8, coat=1.0),
    "gold": mat("gold", (1.0, 0.72, 0.25), 0.2, 1.0, emit=(1, 0.75, 0.3), estr=6 if NIGHT else 0.6),
    "trunk": mat("trunk", (0.25, 0.17, 0.10), 0.9),
    "frond": mat("frond", (0.09, 0.24, 0.05), 0.7),
    "bot": mat("bot", (0.08, 0.08, 0.09), 0.25, 0.9, coat=0.6),
    "botw": mat("botw", (0.85, 0.85, 0.82), 0.3, 0.2, coat=0.8),
}
ACCENTS = [(1.0, 0.72, 0.18), (0.15, 0.85, 0.80), (0.25, 0.90, 0.45), (0.70, 0.45, 1.0)]
NEON = [mat(f"neon{i}", c, 0.3, emit=c, estr=30 if NIGHT else 3) for i, c in enumerate(ACCENTS)]

ROAD_W = {"motorway": 22, "trunk": 18, "primary": 16, "secondary": 13, "tertiary": 10,
          "residential": 7.5, "unclassified": 7, "service": 4.5, "motorway_link": 8, "primary_link": 7,
          "secondary_link": 7, "tertiary_link": 6, "living_street": 6}

def ribbon(pts, width, m, z):
    """Flat road ribbon with mitred joins."""
    bm = bmesh.new()
    L, R = [], []
    n = len(pts)
    for i in range(n):
        p = Vector((*pts[i], 0))
        a = Vector((*pts[max(i - 1, 0)], 0)); b = Vector((*pts[min(i + 1, n - 1)], 0))
        d = (b - a); d.z = 0
        if d.length < 1e-6: continue
        d.normalize(); nrm = Vector((-d.y, d.x, 0))
        L.append(bm.verts.new(p + nrm * width / 2 + Vector((0, 0, z))))
        R.append(bm.verts.new(p - nrm * width / 2 + Vector((0, 0, z))))
    for i in range(len(L) - 1):
        bm.faces.new((L[i], L[i + 1], R[i + 1], R[i]))
    me = bpy.data.meshes.new("r"); bm.to_mesh(me); bm.free()
    me.materials.append(m)
    return me

def merge_meshes(meshes, name):
    bm = bmesh.new()
    for me in meshes:
        bm.from_mesh(me)
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free()
    if meshes: out.materials.append(meshes[0].materials[0])
    o = bpy.data.objects.new(name, out); scene.collection.objects.link(o)
    return o

def polygon_prism(pts, h, m, z0=0.0, roof_m=None):
    bm = bmesh.new()
    base = [bm.verts.new((x, y, z0)) for x, y in pts]
    try:
        f = bm.faces.new(base)
    except ValueError:
        bm.free(); return None
    if f.normal.z < 0: f.normal_flip()
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    top = [v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=top, vec=(0, 0, h))
    me = bpy.data.meshes.new("b"); bm.to_mesh(me); bm.free()
    me.materials.append(m)
    if roof_m:
        me.materials.append(roof_m)
        for poly in me.polygons:
            if poly.normal.z > 0.9: poly.material_index = 1
    o = bpy.data.objects.new("b", me); scene.collection.objects.link(o)
    return o

# ---- ground
bpy.ops.mesh.primitive_plane_add(size=6000)
bpy.context.active_object.data.materials.append(M["ground"])

roads = {}
buildings, parks, lots = [], [], []
for e in els:
    if e.get("type") != "way" or "geometry" not in e: continue
    t = e.get("tags", {})
    pts = [xy(p) for p in e["geometry"]]
    if "highway" in t and t["highway"] in ROAD_W:
        roads.setdefault(t["highway"], []).append((pts, t))
    elif "building" in t and len(pts) >= 4:
        buildings.append((pts[:-1] if pts[0] == pts[-1] else pts, t))
    elif t.get("leisure") in ("park", "pitch", "golf_course") or t.get("landuse") in ("grass", "recreation_ground", "meadow"):
        parks.append(pts[:-1])
    elif t.get("amenity") == "parking":
        lots.append(pts[:-1])

for pts in parks:
    if len(pts) >= 3: polygon_prism(pts, 0.05, M["park"], 0.01)
for pts in lots:
    if len(pts) >= 3: polygon_prism(pts, 0.03, M["parking"], 0.01)

# roads: sidewalk ribbon underneath, asphalt on top, centre line on big roads
for kind, ways in roads.items():
    w = ROAD_W[kind]
    m = M["fwy"] if kind.startswith("motorway") else M["asphalt"]
    z = 0.12 if kind.startswith("motorway") else 0.06
    merge_meshes([ribbon(p, w, m, z) for p, _ in ways], f"road_{kind}")
    if kind in ("primary", "secondary", "tertiary", "trunk"):
        merge_meshes([ribbon(p, w + 4, M["walk"], 0.04) for p, _ in ways], f"walk_{kind}")
        merge_meshes([ribbon(p, 0.35, M["line"], z + 0.01) for p, _ in ways], f"line_{kind}")

# palms along the arterials (SoCal boulevards) — one palm mesh, instanced
def join_parts(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name
    return o

def make_palm_proto(h=11.0):
    parts = []
    for s in range(6):
        tt = s / 6
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.3 - 0.1 * tt, depth=h / 6 * 1.05,
                                            location=(0.6 * tt * tt, 0, h * (s + 0.5) / 6))
        o = bpy.context.active_object; o.data.materials.append(M["trunk"]); parts.append(o)
    top = Vector((0.6, 0, h))
    for f in range(9):
        a = f / 9 * math.tau
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.55, radius2=0.02, depth=3.8,
                                        location=top + Vector((math.cos(a) * 1.6, math.sin(a) * 1.6, -0.55)))
        o = bpy.context.active_object; o.data.materials.append(M["frond"])
        o.scale = (1, 0.12, 1); o.rotation_mode = "ZYX"; o.rotation_euler = (0, math.pi / 2 + 0.55, a)
        parts.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o = join_parts(parts, "palm_proto")
    return o

PALM = make_palm_proto()
PALM.location = (0, 0, -500)  # proto parked out of view
palm_spots = []
for kind in ("primary", "secondary"):
    for pts, _ in roads.get(kind, []):
        for i in range(len(pts) - 1):
            a, b = Vector(pts[i]), Vector(pts[i + 1]); seg = (b - a).length
            if seg < 1: continue
            d = (b - a) / seg; nrm = Vector((-d.y, d.x))
            s = 20.0
            while s < seg:
                for side in (1, -1):
                    pp = a + d * s + nrm * side * (ROAD_W[kind] / 2 + 1.6)
                    palm_spots.append((pp.x, pp.y))
                s += 38
rnd.shuffle(palm_spots)
placed = []
for (x, y) in palm_spots:
    if len(placed) >= 420: break
    if any((x - px) ** 2 + (y - py) ** 2 < 120 for px, py in placed[-60:]): continue
    o = bpy.data.objects.new("palm", PALM.data); scene.collection.objects.link(o)
    o.location = (x, y, 0); o.rotation_euler = (0, 0, rnd.uniform(0, math.tau))
    sc = rnd.uniform(0.85, 1.2); o.scale = (sc, sc, sc)
    placed.append((x, y))

# buildings: real footprints, KashTown facades
cx_all = [sum(x for x, _ in p) / len(p) for p, _ in buildings] or [0]
cy_all = [sum(y for _, y in p) / len(p) for p, _ in buildings] or [0]
for (pts, t), bx, by in zip(buildings, cx_all, cy_all):
    if math.hypot(bx, by) < 55: continue
    lv = t.get("building:levels")
    try: h = float(t.get("height", "").split()[0])
    except Exception: h = (float(lv) * 3.6) if lv and lv.replace(".", "").isdigit() else rnd.choice([4.5, 5.5, 7, 9])
    big = abs((max(x for x, _ in pts) - min(x for x, _ in pts)) * (max(y for _, y in pts) - min(y for _, y in pts))) > 3000
    m = M["glass"] if (h > 12 or (big and rnd.random() < 0.35)) else rnd.choice([M["stucco"], M["stucco2"]])
    o = polygon_prism(pts, h, m, 0.0, None if m is M["glass"] else M["roof"])
    if o and big:  # neon band on commercial buildings, colour by quadrant
        q = (0 if bx < 0 else 1) + (0 if by < 0 else 2)
        polygon_prism(pts, 0.4, NEON[q], h * 0.55)

# ---- KashTown landmarks: HQ tower at the map centre + bots
def tower(x, y):
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=9, depth=120, location=(x, y, 60))
    bpy.context.active_object.data.materials.append(M["glass"])
    for z in (30, 60, 90, 121):
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=9.4, depth=1.4, location=(x, y, z))
        bpy.context.active_object.data.materials.append(M["gold"])
    bpy.ops.mesh.primitive_ico_sphere_add(radius=4, subdivisions=1, location=(x, y, 130))
    o = bpy.context.active_object; o.scale = (1, 1, 1.6); o.data.materials.append(M["gold"])
tower(0, 0)

STATUS = {"live": (0.24, 0.86, 0.52), "build": (0.95, 0.71, 0.29), "you": (0.35, 0.66, 1.0), "llc": (0.69, 0.49, 1.0)}

# ---- KashTown crew: original characters, cel-shaded with ink outlines
def toon(name, color, flat=0.55, emit=None, estr=0.0):
    """Flattened shading: diffuse + self-lit fill, so light reads as bands, anime-style."""
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; l = nt.links
    for x in list(n): n.remove(x)
    out = n.new("ShaderNodeOutputMaterial")
    dif = n.new("ShaderNodeBsdfDiffuse"); dif.inputs["Color"].default_value = (*color, 1)
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (*(emit or color), 1)
    em.inputs["Strength"].default_value = estr if emit else 1.1
    mix = n.new("ShaderNodeMixShader"); mix.inputs[0].default_value = 0.9 if emit else flat
    l.new(dif.outputs[0], mix.inputs[1]); l.new(em.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], out.inputs[0])
    return m

def ink():
    m = bpy.data.materials.new("ink"); m.use_nodes = True
    nt = m.node_tree; n = nt.nodes; l = nt.links
    for x in list(n): n.remove(x)
    out = n.new("ShaderNodeOutputMaterial")
    geo = n.new("ShaderNodeNewGeometry")
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (0.01, 0.008, 0.008, 1); em.inputs["Strength"].default_value = 1
    tr = n.new("ShaderNodeBsdfTransparent")
    mix = n.new("ShaderNodeMixShader")
    l.new(geo.outputs["Backfacing"], mix.inputs[0]); l.new(em.outputs[0], mix.inputs[1]); l.new(tr.outputs[0], mix.inputs[2])
    l.new(mix.outputs[0], out.inputs[0])
    return m
INK = ink()

SKIN = [(0.28, 0.15, 0.08), (0.20, 0.10, 0.05), (0.36, 0.20, 0.11), (0.14, 0.07, 0.04), (0.42, 0.25, 0.14)]
HAIR = toon("hair", (0.02, 0.015, 0.012))
SHADE = toon("shades", (0.01, 0.01, 0.012))

def part_cyl(r, d, loc, m, rot=(0, 0, 0), v=12, r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=d, location=loc, rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r, radius2=r2, depth=d, location=loc, rotation=rot)
    o = bpy.context.active_object; o.data.materials.append(m); return o
def part_sph(r, loc, m, sc=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=loc, segments=16, ring_count=10)
    o = bpy.context.active_object; o.scale = sc; o.data.materials.append(m); return o
def part_box(sz, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    o = bpy.context.active_object; o.scale = (sz[0] / 2, sz[1] / 2, sz[2] / 2); o.data.materials.append(m); return o

def make_person(name, skin, top, bottom, shoes, hair, outer=None, status="live", chain=False):
    S = toon(name + "_skin", skin); T = toon(name + "_top", top); B = toon(name + "_bot", bottom)
    SH = toon(name + "_shoe", shoes); LENS = toon(name + "_lens", STATUS[status], emit=STATUS[status], estr=6)
    P = []
    for side in (-1, 1):  # legs + shoes
        P.append(part_cyl(0.085, 0.86, (0, side * 0.11, 0.47), B, r2=0.07))
        P.append(part_box((0.30, 0.13, 0.1), (0.06, side * 0.11, 0.05), SH))
    P.append(part_box((0.26, 0.40, 0.2), (0, 0, 0.92), B))                       # hips
    P.append(part_cyl(0.22, 0.56, (0, 0, 1.22), T, r2=0.25))                     # torso
    P.append(part_sph(0.25, (0, 0, 1.47), T, (0.75, 1.0, 0.35)))                # shoulders
    for side in (-1, 1):  # arms + hands
        P.append(part_cyl(0.065, 0.62, (0.02, side * 0.31, 1.18), T, rot=(side * 0.12, -0.08, 0), r2=0.055))
        P.append(part_sph(0.055, (0.05, side * 0.34, 0.86), S))
    P.append(part_cyl(0.055, 0.12, (0, 0, 1.58), S))                              # neck
    P.append(part_sph(0.13, (0.01, 0, 1.72), S, (1.0, 0.92, 1.12)))             # head
    P.append(part_box((0.06, 0.25, 0.045), (0.125, 0, 1.745), SHADE))            # shades frame
    P.append(part_box((0.02, 0.22, 0.03), (0.155, 0, 1.745), LENS))              # status-lit lenses
    if hair == "afro":
        P.append(part_sph(0.24, (-0.04, 0, 1.86), HAIR, (1.0, 1.05, 0.92)))
    elif hair == "puffs":
        for side in (-1, 1): P.append(part_sph(0.13, (-0.03, side * 0.13, 1.9), HAIR))
    elif hair == "braids":
        P.append(part_sph(0.138, (-0.005, 0, 1.75), HAIR, (1.0, 0.95, 1.0)))
        for k in range(7):
            yy = -0.09 + k * 0.03
            P.append(part_cyl(0.016, 0.42, (-0.11, yy, 1.55), HAIR, rot=(0, 0.15, 0), v=6))
    elif hair == "locs":
        P.append(part_sph(0.138, (-0.005, 0, 1.76), HAIR))
        P.append(part_cyl(0.06, 0.12, (-0.08, 0, 1.86), HAIR, rot=(0, -0.8, 0)))
        for k in range(5):
            P.append(part_cyl(0.022, 0.5, (-0.2, -0.06 + k * 0.03, 1.62), HAIR, rot=(0, 0.35, 0), v=6))
    elif hair == "fade":
        P.append(part_sph(0.136, (-0.005, 0, 1.75), HAIR, (1.0, 0.95, 0.9)))
    if outer == "coat":  # long duster, swordsman silhouette
        P.append(part_cyl(0.30, 1.05, (-0.02, 0, 0.98), toon(name + "_coat", (0.03, 0.03, 0.035)), r2=0.25, v=16))
        P.append(part_box((0.06, 0.06, 0.95), (-0.18, -0.18, 1.12), toon(name + "_hilt", (0.35, 0.05, 0.03)), rot=(0.25, 0.35, 0)))
    if outer == "hoodie":
        bpy.ops.mesh.primitive_torus_add(location=(-0.08, 0, 1.6), major_radius=0.13, minor_radius=0.06)
        o = bpy.context.active_object; o.rotation_euler = (0, 1.2, 0); o.data.materials.append(T); P.append(o)
    if chain:
        bpy.ops.mesh.primitive_torus_add(location=(0.1, 0, 1.42), major_radius=0.13, minor_radius=0.018)
        o = bpy.context.active_object; o.rotation_euler = (0, 1.25, 0); o.data.materials.append(M["gold"]); P.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for p in P: p.select_set(True)
    bpy.context.view_layer.objects.active = P[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    o = bpy.context.active_object; o.name = name
    bpy.ops.object.shade_smooth()
    o.data.materials.append(INK)
    sol = o.modifiers.new("ink", "SOLIDIFY"); sol.thickness = -0.018; sol.offset = 1.0
    sol.use_flip_normals = True; sol.material_offset = len(o.data.materials)
    return o

CREW_DESIGNS = [  # (name, skin, top, bottom, shoes, hair, outer, status, chain)
    ("kash",   0, (0.05, 0.05, 0.06), (0.04, 0.04, 0.05), (0.9, 0.9, 0.88), "afro",   "coat",   "live",  True),
    ("scout",  1, (0.65, 0.05, 0.05), (0.08, 0.10, 0.18), (0.9, 0.9, 0.9),  "braids", "hoodie", "live",  False),
    ("ringer", 2, (0.30, 0.33, 0.16), (0.15, 0.12, 0.10), (0.12, 0.1, 0.08),"locs",   None,     "build", True),
    ("broker", 3, (0.40, 0.18, 0.75), (0.06, 0.06, 0.07), (0.9, 0.75, 0.2), "fade",   None,     "llc",   False),
    ("finder", 4, (0.05, 0.55, 0.55), (0.88, 0.86, 0.80), (0.95, 0.95, 0.95),"puffs", None,     "you",   True),
]
PROTOS = []
for i, d in enumerate(CREW_DESIGNS):
    o = make_person(d[0], SKIN[d[1]], d[2], d[3], d[4], d[5], d[6], d[7], d[8])
    o.location = (0, 0, -500 - i * 5)
    PROTOS.append(o)

def place(proto, x, y, yaw, sc=1.0):
    o = bpy.data.objects.new(proto.name + "_i", proto.data); scene.collection.objects.link(o)
    for m in proto.modifiers:
        n = o.modifiers.new(m.name, "SOLIDIFY"); n.thickness = m.thickness; n.offset = m.offset
        n.use_flip_normals = True; n.material_offset = m.material_offset
    o.location = (x, y, 0.02); o.rotation_euler = (0, 0, yaw); o.scale = (sc, sc, sc)
    return o

# the crew stands on the HQ plaza, facing the street camera
CREW_SPOT = Vector((34.0, -30.0))
for i, p in enumerate(PROTOS):
    off = [(0, 0), (-1.2, -1.6), (-1.0, 1.7), (-2.4, -3.0), (-2.2, 3.1)][i]
    place(p, CREW_SPOT.x + off[0], CREW_SPOT.y + off[1], math.atan2(CREW_SPOT.y, CREW_SPOT.x) + rnd.uniform(-0.25, 0.25), 1.18 if i == 0 else 1.0)
# townsfolk scattered on sidewalks of the big boulevards
walk_spots = []
for kind in ("primary", "secondary"):
    for pts, _ in roads.get(kind, []):
        for i in range(0, len(pts) - 1, 2):
            a, b = Vector(pts[i]), Vector(pts[i + 1]); seg = (b - a).length
            if seg < 2: continue
            d = (b - a) / seg; nrm = Vector((-d.y, d.x)); side = rnd.choice((1, -1))
            pp = (a + b) / 2 + nrm * side * (ROAD_W[kind] / 2 + 0.9)
            walk_spots.append((pp.x, pp.y, math.atan2(d.y, d.x) + (0 if side > 0 else math.pi)))
rnd.shuffle(walk_spots)
for (x, y, yaw) in walk_spots[:160]:
    place(rnd.choice(PROTOS), x, y, yaw)

# plaza under the HQ + crew
bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=48, depth=0.12, location=(0, 0, 0.07))
bpy.context.active_object.data.materials.append(mat("plaza", (0.55, 0.50, 0.42), 0.6))
bpy.ops.mesh.primitive_torus_add(location=(0, 0, 0.14), major_radius=48, minor_radius=0.3)
bpy.context.active_object.data.materials.append(M["gold"])

# ---- sky / sun
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
wn, wl = world.node_tree.nodes, world.node_tree.links
sky = wn.new("ShaderNodeTexSky")
for t in ("MULTIPLE_SCATTERING", "SINGLE_SCATTERING", "NISHITA"):
    try: sky.sky_type = t; break
    except Exception: pass
SUN_EL, SUN_ROT = math.radians(-6 if NIGHT else 4), math.radians(240)
for k, v in (("sun_elevation", SUN_EL), ("sun_rotation", SUN_ROT), ("air_density", 1.0), ("aerosol_density", 1.5), ("dust_density", 1.5)):
    if hasattr(sky, k):
        try: setattr(sky, k, v)
        except Exception: pass
wl.new(sky.outputs[0], wn.get("Background").inputs[0])
wn.get("Background").inputs[1].default_value = 0.05 if NIGHT else 0.45
bpy.ops.object.light_add(type="SUN")
sun = bpy.context.active_object
sun.data.energy = 0.06 if NIGHT else 5.5
sun.data.color = (0.55, 0.65, 1.0) if NIGHT else (1.0, 0.66, 0.40)
sun.data.angle = math.radians(1.0)
sun.rotation_euler = (math.pi / 2 - max(SUN_EL, math.radians(20)) if NIGHT else math.pi / 2 - SUN_EL, 0, SUN_ROT + math.pi / 2)

# ---- camera + multi-shot render
bpy.ops.object.camera_add(); cam = bpy.context.active_object; scene.camera = cam; cam.data.clip_end = 8000
def look(loc, tgt, lens):
    cam.location = loc; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = lens

r = scene.render; r.engine = "CYCLES"
scene.cycles.device = "CPU"; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4; scene.cycles.diffuse_bounces = 2; scene.cycles.glossy_bounces = 2
scene.cycles.transparent_max_bounces = 4
r.resolution_x, r.resolution_y = W, H
r.use_persistent_data = True
try:
    scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Punchy"
except Exception: pass
scene.view_settings.exposure = 0.8 if NIGHT else -0.3
r.image_settings.file_format = "PNG"
for shot in SHOTS:
    cam.data.dof.use_dof = False
    if shot in ("aerial", "night"):
        look((640, -760, 470), (0, 0, 10), 30)
    elif shot == "street":   # crew on the plaza, HQ tower behind
        dvec = CREW_SPOT.normalized(); cpos = CREW_SPOT + dvec * 6.2; tpos = CREW_SPOT - dvec * 30
        look((cpos.x, cpos.y, 1.7), (tpos.x, tpos.y, 4.2), 30)
        bpy.ops.object.light_add(type='AREA', location=(cpos.x, cpos.y, 3.2)); fl = bpy.context.active_object
        fl.data.energy = 900; fl.data.size = 4; fl.data.color = (1.0, 0.78, 0.55)
        fl.rotation_euler = (Vector((CREW_SPOT.x, CREW_SPOT.y, 1.0)) - fl.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 6.4; cam.data.dof.aperture_fstop = 2.8
    elif shot == "map":
        look((0, 0, 2400), (0, 0.01, 0), 30)
    r.filepath = f"{OUTP}_{shot}.png"
    bpy.ops.render.render(write_still=True)
    print("RENDERED", r.filepath, flush=True)
print("roads:", sum(len(v) for v in roads.values()), "buildings:", len(buildings))
