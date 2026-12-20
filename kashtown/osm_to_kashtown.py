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
import os
REAL = os.environ.get("KT_REAL") == "1"
if REAL:
    exec(open("/home/claude/out/blender/real_materials.py").read()); apply_real(M); apply_polyhaven(M)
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
        f = bm.faces.new((L[i], L[i + 1], R[i + 1], R[i])); f.normal_update()
        if f.normal.z < 0: f.normal_flip()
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
    # tiny per-way z steps: coincident overlapping ribbons self-shadow to black in Cycles
    merge_meshes([ribbon(p, w, m, z + (i % 5) * 0.001) for i, (p, _) in enumerate(ways)], f"road_{kind}")
    if kind in ("primary", "secondary", "tertiary", "trunk"):
        merge_meshes([ribbon(p, w + 4, M["walk"], 0.03 + (i % 9) * 0.002) for i, (p, _) in enumerate(ways)], f"walk_{kind}")
        merge_meshes([ribbon(p, 0.35, M["line"], z + 0.01) for p, _ in ways], f"line_{kind}")


# ---- traffic: glossy cars instanced along the big roads (realistic mode)
if REAL:
    def car_proto(color, i):
        coll = bpy.data.collections.new("car%d" % i); scene.collection.children.link(coll)
        paint = bpy.data.materials.new("paint%d" % i); paint.use_nodes = True
        pb = paint.node_tree.nodes.get("Principled BSDF"); pb.inputs["Base Color"].default_value = (*color, 1)
        pb.inputs["Metallic"].default_value = 0.6; pb.inputs["Roughness"].default_value = 0.22; pb.inputs["Coat Weight"].default_value = 1.0
        glass = bpy.data.materials.new("cglass%d" % i); glass.use_nodes = True
        gb = glass.node_tree.nodes.get("Principled BSDF"); gb.inputs["Base Color"].default_value = (0.01, 0.012, 0.015, 1); gb.inputs["Roughness"].default_value = 0.03; gb.inputs["Metallic"].default_value = 0.4
        tire = bpy.data.materials.new("tire%d" % i); tire.use_nodes = True; tire.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (0.02, 0.02, 0.02, 1)
        parts = []
        bpy.ops.mesh.primitive_cube_add(location=(0, 0, 0.62)); o = bpy.context.active_object; o.scale = (2.25, 0.95, 0.36); parts.append((o, paint))
        bpy.ops.mesh.primitive_cube_add(location=(-0.25, 0, 1.18)); o = bpy.context.active_object; o.scale = (1.2, 0.85, 0.32); parts.append((o, glass))
        for wx in (-1.4, 1.4):
            for wy in (-0.92, 0.92):
                bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.36, depth=0.26, location=(wx, wy, 0.36), rotation=(math.pi / 2, 0, 0)); parts.append((bpy.context.active_object, tire))
        for o, mm in parts:
            o.data.materials.append(mm)
            if mm is not tire:
                bv = o.modifiers.new("bv", "BEVEL"); bv.width = 0.2; bv.segments = 4; bv.limit_method = "NONE"
                sub = o.modifiers.new("sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 2
            for c in list(o.users_collection): c.objects.unlink(o)
            coll.objects.link(o)
        bpy.context.view_layer.layer_collection.children[coll.name].exclude = True
        return coll
    CARS = [car_proto(c, i) for i, c in enumerate([(0.55, 0.02, 0.02), (0.02, 0.06, 0.25), (0.85, 0.85, 0.83), (0.02, 0.02, 0.02),
                                                   (0.45, 0.45, 0.47), (0.08, 0.2, 0.1), (0.9, 0.5, 0.05), (0.15, 0.15, 0.17)])]
    n_cars = 0
    for kind in ("primary", "secondary", "motorway"):
        for pts, _ in roads.get(kind, []):
            for i in range(len(pts) - 1):
                a, b = Vector(pts[i]), Vector(pts[i + 1]); seg = (b - a).length
                if seg < 12 or rnd.random() > 0.55 or n_cars > 260: continue
                d = (b - a) / seg; nrm = Vector((-d.y, d.x))
                lane = rnd.choice((-1, 1)) * ROAD_W[kind] * 0.22
                p = a + d * rnd.uniform(4, seg - 4) + nrm * lane
                e = bpy.data.objects.new("car", None); e.instance_type = "COLLECTION"; e.instance_collection = rnd.choice(CARS)
                e.location = (p.x, p.y, 0.1 if not kind.startswith("motorway") else 0.16)
                e.rotation_euler = (0, 0, math.atan2(d.y, d.x) + (math.pi if lane < 0 else 0))
                scene.collection.objects.link(e); n_cars += 1

if REAL:
    LAMP = ph_model_collection("street_lamp_01"); HYD = ph_model_collection("fire_hydrant"); TREE = ph_model_collection("jacaranda_tree")
    def inst(coll, x, y, yaw, sc=1.0):
        if coll is None: return
        e = bpy.data.objects.new("prop", None); e.instance_type = "COLLECTION"; e.instance_collection = coll
        e.location = (x, y, 0.05); e.rotation_euler = (0, 0, yaw); e.scale = (sc, sc, sc); scene.collection.objects.link(e)
    k = 0
    for kind in ("primary", "secondary"):
        for pts, _ in roads.get(kind, []):
            for i in range(len(pts) - 1):
                a, b = Vector(pts[i]), Vector(pts[i + 1]); seg = (b - a).length
                if seg < 10: continue
                d = (b - a) / seg; nrm = Vector((-d.y, d.x)); s0 = 8.0
                while s0 < seg:
                    for side in (1, -1):
                        pp = a + d * s0 + nrm * side * (ROAD_W[kind] / 2 + 0.9)
                        inst(LAMP, pp.x, pp.y, math.atan2(-nrm.y * side, -nrm.x * side))
                        k += 1
                        if k % 7 == 0:
                            hh = a + d * (s0 + 4) + nrm * side * (ROAD_W[kind] / 2 + 0.6); inst(HYD, hh.x, hh.y, 0)
                    s0 += 32
    for j in range(14):
        ang = j / 14 * math.tau; inst(TREE, math.cos(ang) * 40, math.sin(ang) * 40, rnd.uniform(0, 6.28), rnd.uniform(0.8, 1.1))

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

# ---- KashTown crew v2: organic bodies, faces, detailed hair (crew_v2.py)
exec(open("/home/claude/out/blender/crew_v2.py").read())
PROTOS = [build_character(sp) for sp in KASHTOWN_CREW]
def place(proto, x, y, yaw, sc=1.0):
    return place_character(proto, x, y, yaw, sc, 0.13)

# the crew stands on the HQ plaza, facing the street camera
CREW_SPOT = Vector((34.0, -30.0))
for i, p in enumerate(PROTOS):
    off = [(0, 0), (-1.0, -1.3), (-0.9, 1.4), (-2.0, -2.5), (-1.9, 2.6), (-2.8, 0.2)][i]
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
if REAL: ph_world(scene, 0.8, 120)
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
    scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Base Contrast" if REAL else "AgX - Punchy"
except Exception: pass
scene.view_settings.exposure = 0.8 if NIGHT else (-0.6 if REAL else -0.3)
r.image_settings.file_format = "PNG"
for shot in SHOTS:
    cam.data.dof.use_dof = False
    if shot in ("aerial", "night"):
        look((640, -760, 470), (0, 0, 10), 30)
    elif shot == "street":   # crew on the plaza, HQ tower behind
        dvec = CREW_SPOT.normalized(); cpos = CREW_SPOT + dvec * 5.0; tpos = CREW_SPOT - dvec * 30
        look((cpos.x, cpos.y, 1.7), (tpos.x, tpos.y, 4.2), 30)
        bpy.ops.object.light_add(type='AREA', location=(cpos.x, cpos.y, 3.2)); fl = bpy.context.active_object
        fl.data.energy = 900; fl.data.size = 4; fl.data.color = (1.0, 0.78, 0.55)
        fl.rotation_euler = (Vector((CREW_SPOT.x, CREW_SPOT.y, 1.0)) - fl.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.dof.use_dof = True; cam.data.dof.focus_distance = 6.4; cam.data.dof.aperture_fstop = 2.8
    elif shot == "boulevard":
        bp = None
        for pts, _ in sorted(roads.get("primary", []), key=lambda w: -len(w[0])):
            bp = pts; break
        a, b = Vector(bp[len(bp)//2]), Vector(bp[len(bp)//2 + 1]); d = (b - a).normalized(); nrm = Vector((-d.y, d.x))
        c0 = a - d * 34 + nrm * 6
        look((c0.x, c0.y, 4.2), (a.x + d.x * 70, a.y + d.y * 70, 3.0), 26)
    elif shot == "map":
        look((0, 0, 2400), (0, 0.01, 0), 30)
    r.filepath = f"{OUTP}_{shot}.png"
    bpy.ops.render.render(write_still=True)
    print("RENDERED", r.filepath, flush=True)
print("roads:", sum(len(v) for v in roads.values()), "buildings:", len(buildings))
