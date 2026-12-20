"""KashTown — The Time Vault, lower level: the underground workshops and the Archive (the information hub).
Ancients at their daily work with their real tools, c. 1000 BCE. Original characters, KashTown cel-ink style.
Usage: python3 vault_lower.py <out_prefix> <shots comma list> [samples] [w] [h]
shots: hall | archive | forge
"""
import bpy, math, random, sys
from mathutils import Vector
OUTP = sys.argv[1]; SHOTS = sys.argv[2].split(",")
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 32
W = int(sys.argv[4]) if len(sys.argv) > 4 else 1600; H = int(sys.argv[5]) if len(sys.argv) > 5 else 900
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
DETAIL = 2 if any(s in ("archive", "forge") for s in SHOTS) else 1
exec(open("/home/claude/out/blender/crew_v2.py").read())
rnd = random.Random(3000)
P = Kit("props")   # props stay renderable
V = Vector

# ---------------- palette ----------------
LIME = toon("limestone", (0.72, 0.60, 0.42)); LIME_D = toon("limestone_d", (0.45, 0.35, 0.24))
SAND = toon("floor", (0.55, 0.42, 0.28), rim=False)
WOOD = toon("wood", (0.40, 0.24, 0.12)); WOOD_D = toon("wood_d", (0.25, 0.14, 0.07))
CLAY = toon("clay", (0.62, 0.30, 0.15)); CLAY_W = toon("clay_wet", (0.45, 0.2, 0.1))
LINEN = toon("linen_p", (0.92, 0.88, 0.76)); PAPY = toon("papyrus_p", (0.86, 0.76, 0.52))
BRONZE = toon("bronze", (0.72, 0.45, 0.18)); GOLDP = toon("gold_p", (0.95, 0.68, 0.2))
LAPIS = toon("lapis_p", (0.08, 0.16, 0.55)); TURQ = toon("turq_p", (0.12, 0.6, 0.6)); RED = toon("ochre_red", (0.62, 0.14, 0.08))
FIRE = toon("fire", (1, 0.5, 0.1), emit=(1.0, 0.38, 0.05), estr=6)
EMBER = toon("ember", (1, 0.3, 0.05), emit=(1.0, 0.22, 0.03), estr=4)
GLYPH = toon("glyphglow", (1, 0.8, 0.4), emit=(1.0, 0.72, 0.3), estr=3)
STAR = toon("star", (1, 1, 0.9), emit=(1, 0.9, 0.7), estr=6)
NIGHT_BLUE = toon("ceiling", (0.03, 0.05, 0.16), rim=False)
GRAIN = toon("grain", (0.85, 0.7, 0.4)); BREAD = toon("bread", (0.7, 0.42, 0.18))
INKP = toon("ink_pot", (0.03, 0.03, 0.03), rim=False)

def light(kind, loc, energy, color, size=0.3, rot=None):
    bpy.ops.object.light_add(type=kind, location=loc)
    L = bpy.context.active_object; L.data.energy = energy; L.data.color = color
    if kind in ("POINT", "SPOT"): L.data.shadow_soft_size = size
    if kind == "AREA": L.data.size = size
    if rot is not None: L.rotation_euler = rot
    return L

# ---------------- the hall ----------------
HL, HW, HH = 44.0, 26.0, 9.0
P.box((HL, HW, 0.3), (0, 0, -0.15), SAND, outline=0)
P.box((HL, HW, 0.4), (0, 0, HH + 0.2), NIGHT_BLUE, outline=0)
for y in (-HW / 2, HW / 2):
    P.box((HL, 0.8, HH), (0, y, HH / 2), LIME, outline=0)
P.box((0.8, HW, HH), (HL / 2, 0, HH / 2), LIME, outline=0)
P.box((0.8, HW, HH), (-HL / 2, 0, HH / 2), LIME, outline=0)
for k in range(5):
    P.box((0.05, 2.0, 3.2), (-HL / 2 + 0.45, -8 + k * 4, 3.0), LAPIS if k % 2 else RED, outline=0)   # painted wall panels
# painted wall registers: ochre, lapis and turquoise bands with glyph rows
for y in (-HW / 2 + 0.42, HW / 2 - 0.42):
    for z, m in ((1.2, RED), (1.32, GOLDP), (5.8, LAPIS), (5.95, TURQ), (6.1, GOLDP)):
        P.box((HL - 1, 0.04, 0.1), (0, y, z), m, outline=0)
    for k in range(70):
        x = -HL / 2 + 1 + k * 0.6
        P.box((0.18, 0.03, 0.28 + 0.12 * (k % 3)), (x, y, 3.2 + 0.4 * ((k * 7) % 5)), GLYPH if k % 9 == 0 else LIME_D, outline=0)
# star ceiling (astronomical ceiling) — decans as gold stars
for k in range(420):
    P.sph(0.05 + 0.04 * rnd.random(), (rnd.uniform(-HL / 2, HL / 2), rnd.uniform(-HW / 2, HW / 2), HH - 0.02), STAR, seg=8, outline=0)
# papyrus-bundle columns in two rows
for x in range(-18, 19, 6):
    for y in (-5.5, 5.5):
        P.cyl(0.62, HH - 1.4, (x, y, (HH - 1.4) / 2), LIME, v=16, outline=0.02)
        for z in (1.6, 2.2, 6.6):
            P.cyl(0.64, 0.12, (x, y, z), GOLDP if z > 6 else RED, v=16, outline=0)
        P.cyl(0.62, 1.3, (x, y, HH - 0.75), LIME, v=16, r2=1.05, outline=0.02)
        P.box((2.3, 2.3, 0.4), (x, y, HH - 0.1), LIME_D, outline=0)
# light shafts from the surface + braziers
for x in (-15, -3, 9):
    light("SPOT", (x, 0, HH - 0.1), 9000, (1.0, 0.82, 0.55), 0.6, rot=(0, 0, 0))
    bpy.context.active_object.data.spot_size = math.radians(28); bpy.context.active_object.data.spot_blend = 0.6
    P.cyl(0.9, 0.2, (x, 0, HH + 0.05), STAR, v=24, outline=0)    # the opening itself
def brazier(x, y):
    P.cyl(0.35, 0.9, (x, y, 0.45), BRONZE, v=12, r2=0.2)
    P.cyl(0.42, 0.18, (x, y, 0.95), BRONZE, v=16)
    P.cyl(0.32, 0.4, (x, y, 1.18), FIRE, v=10, r2=0.04, outline=0)
    light("POINT", (x, y, 1.55), 450, (1.0, 0.55, 0.22), 0.25)
for x in (-20, -12, -4, 4, 12, 20):
    for y in (-9.5, 9.5): brazier(x, y)

# ---------------- stations: tools and objects ----------------
def oil_lamp(p):
    P.sph(0.07, p + V((0, 0, 0.04)), CLAY, sc=(1.3, 1, 0.5)); P.sph(0.03, p + V((0.09, 0, 0.08)), FIRE, outline=0)
    light("POINT", p + V((0.09, 0, 0.2)), 35, (1, 0.6, 0.25), 0.05)
def scroll(p, ln=0.32, rot=(0, 0, 0), m=None):
    return P.cyl(0.035, ln, p, m or PAPY, v=10, rot=rot, outline=0.004)
def pot(p, h=0.45, r=0.2, m=CLAY):
    P.sph(r, p + V((0, 0, h * 0.45)), m, sc=(1, 1, h / (2 * r) * 1.1))
    P.cyl(r * 0.55, h * 0.25, p + V((0, 0, h * 0.95)), m, v=16, r2=r * 0.45)
    P.torus(r * 0.48, 0.015, p + V((0, 0, h * 1.07)), m)

# 1) THE ARCHIVE — information hub: honeycomb scroll walls, the oracle table, scribes
AX = 14.0
for row in range(7):
    for col in range(14):
        cx = AX - 4.2 + col * 0.62; cz = 0.4 + row * 0.62
        P.box((0.6, 0.55, 0.04), (cx, -HW / 2 + 1.0, cz - 0.3), WOOD, outline=0)
        if rnd.random() < 0.85:
            for k in range(rnd.choice((2, 3, 4))):
                scroll(V((cx - 0.15 + k * 0.1, -HW / 2 + 1.05, cz - 0.2 + (k % 2) * 0.06)), 0.5, rot=(math.pi / 2, 0, 0),
                       m=PAPY if rnd.random() < 0.8 else LINEN)
        if rnd.random() < 0.12:
            P.box((0.08, 0.02, 0.06), (cx, -HW / 2 + 0.75, cz - 0.15), GLYPH, outline=0)   # glowing index tag
    P.box((8.8, 0.6, 0.06), (AX, -HW / 2 + 1.0, 0.4 + row * 0.62 + 0.01), WOOD_D, outline=0)
# the Oracle table: lapis tablets linked by gold threads (where everything the Vault learns is cross-referenced)
P.box((4.2, 2.2, 0.12), (AX, -6.0, 0.86), WOOD, bevel=0.03)
for (lx, ly) in ((-1.6, -0.8), (1.6, -0.8), (-1.6, 0.8), (1.6, 0.8)):
    P.cyl(0.07, 0.8, (AX + lx, -6.0 + ly, 0.4), WOOD_D, v=8)
nodes = []
for k in range(9):
    p = V((AX - 1.6 + (k % 3) * 1.6 + rnd.uniform(-0.2, 0.2), -6.6 + (k // 3) * 0.6, 0.95))
    P.box((0.34, 0.24, 0.03), p, LAPIS, bevel=0.01, outline=0.004)
    P.box((0.24, 0.14, 0.006), p + V((0, 0, 0.018)), GLYPH, outline=0)
    nodes.append(p + V((0, 0, 0.03)))
for a in range(9):
    for b in range(a + 1, 9):
        if rnd.random() < 0.35:
            P.curve_tube([tuple(nodes[a]), tuple((nodes[a] + nodes[b]) / 2 + V((0, 0, 0.12))), tuple(nodes[b])], 0.0028, GLYPH, outline=0)
light("POINT", (AX, -6.0, 1.6), 120, (1.0, 0.75, 0.4), 0.3)
# scribe desks
for k, x in enumerate((AX - 3.2, AX + 3.0)):
    P.box((1.2, 0.6, 0.06), (x, -8.6, 0.32), WOOD, bevel=0.02)
    for (lx, ly) in ((-0.5, -0.24), (0.5, -0.24), (-0.5, 0.24), (0.5, 0.24)):
        P.cyl(0.03, 0.3, (x + lx, -8.6 + ly, 0.15), WOOD_D, v=6, outline=0)
    P.box((0.5, 0.34, 0.006), (x, -8.6, 0.355), PAPY, outline=0.002)        # open papyrus sheet
    for r in range(5):
        P.box((0.38, 0.006, 0.006), (x, -8.72 + r * 0.06, 0.36), INKP, outline=0)  # lines of text
    P.box((0.22, 0.06, 0.02), (x + 0.45, -8.45, 0.36), WOOD_D, outline=0.002)   # scribe's palette
    P.cyl(0.012, 0.006, (x + 0.40, -8.45, 0.372), INKP, v=8, outline=0); P.cyl(0.012, 0.006, (x + 0.44, -8.45, 0.372), RED, v=8, outline=0)
    P.cyl(0.004, 0.25, (x + 0.47, -8.45, 0.38), WOOD, rot=(0, math.pi / 2, 0), v=6, outline=0)  # reed pens
    oil_lamp(V((x - 0.45, -8.45, 0.36)))
    for j in range(3): scroll(V((x - 0.2 + j * 0.08, -8.2, 0.05)), 0.3, rot=(math.pi / 2, 0, 0.2 * j))

# 2) ASTRONOMER's corner: merkhet (plumb-line sighting tool) and a star chart board
AS = V((-19.0, -2.6, 0))
P.box((0.05, 1.8, 1.2), AS + V((-1.2, 0, 1.6)), NIGHT_BLUE, outline=0.004)
for k in range(30):
    P.sph(0.02, AS + V((-1.17, rnd.uniform(-0.8, 0.8), rnd.uniform(1.1, 2.1))), STAR, seg=6, outline=0)
P.cyl(0.015, 0.5, AS + V((0.55, 0.15, 1.75)), WOOD_D, v=6, rot=(0, math.pi / 2, 0))     # merkhet bar
P.cyl(0.002, 0.55, AS + V((0.75, 0.15, 1.47)), LINEN, v=4, outline=0)                    # plumb line
P.sph(0.03, AS + V((0.75, 0.15, 1.2)), BRONZE, outline=0.002)                              # plumb bob
P.cyl(0.03, 0.55, AS + V((0.1, -0.7, 0.9)), WOOD, v=12); P.sph(0.32, AS + V((0.1, -0.7, 1.45)), BRONZE)   # armillary-ish water clock
P.cyl(0.2, 0.3, AS + V((-0.3, 0.9, 0.15)), LIME_D, v=16, r2=0.14)                          # outflow water clock (clepsydra)

# 3) POTTER's wheel and finished jars
PO = V((-11.0, -2.8, 0))
P.cyl(0.3, 0.06, PO + V((0.55, 0, 0.32)), WOOD, v=24); P.cyl(0.05, 0.3, PO + V((0.55, 0, 0.15)), WOOD_D, v=8)
pot(PO + V((0.55, 0, 0.35)), 0.3, 0.13, CLAY_W)
for k in range(7): pot(PO + V((-0.6 + (k % 4) * 0.4, 0.9 + (k // 4) * 0.4, 0)), 0.4 + 0.15 * (k % 3), 0.15 + 0.03 * (k % 2))
P.box((0.6, 0.5, 0.2), PO + V((1.2, -0.7, 0.1)), CLAY, bevel=0.04)          # clay pile

# 4) WEAVER at a horizontal ground loom: beams, pegs, warp threads, linen cloth
WE = V((-4.0, -3.0, 0))
for y in (-0.9, 0.9):
    P.cyl(0.035, 1.6, WE + V((0.9, y * 0.55, 0.08)), WOOD, v=8, rot=(0, math.pi / 2, 0))
P.cyl(0.035, 1.3, WE + V((0.2, 0, 0.08)), WOOD, v=8, rot=(math.pi / 2, 0, 0)); P.cyl(0.035, 1.3, WE + V((1.7, 0, 0.08)), WOOD, v=8, rot=(math.pi / 2, 0, 0))
for k in range(26):
    yy = -0.6 + k * 0.048
    P.cyl(0.0025, 1.5, WE + V((0.95, yy, 0.09)), LINEN, v=4, rot=(0, math.pi / 2, 0), outline=0)
P.box((0.7, 1.2, 0.01), WE + V((1.35, 0, 0.095)), LINEN, outline=0.002)    # woven cloth
P.cyl(0.02, 1.3, WE + V((0.9, 0, 0.12)), WOOD_D, v=6, rot=(math.pi / 2, 0, 0))   # heddle rod
P.cyl(0.03, 0.25, WE + V((0.7, -0.75, 0.05)), WOOD, v=8, rot=(0, math.pi / 2, 0)); P.sph(0.06, WE + V((0.6, -0.9, 0.06)), LINEN)  # spindle + yarn

# 5) SMITH: bronze casting — crucible on coals, blowpipes, moulds, ingots
SM = V((4.0, -2.8, 0))
P.cyl(0.5, 0.25, SM + V((0.7, 0, 0.12)), LIME_D, v=20)
P.cyl(0.42, 0.06, SM + V((0.7, 0, 0.26)), EMBER, v=20, outline=0)
P.cyl(0.13, 0.18, SM + V((0.7, 0, 0.36)), CLAY, v=16, r2=0.1); P.cyl(0.095, 0.01, SM + V((0.7, 0, 0.451)), FIRE, v=16, outline=0)
light("POINT", SM + V((0.7, 0, 0.7)), 260, (1.0, 0.45, 0.12), 0.2)
P.cyl(0.012, 0.75, SM + V((0.33, 0.12, 0.45)), WOOD, v=6, rot=(0, math.radians(68), 0.2))          # blowpipe
for k in range(4): P.box((0.22, 0.09, 0.04), SM + V((1.5, -0.4 + k * 0.2, 0.02)), BRONZE, bevel=0.01)   # ingots
P.box((0.5, 0.3, 0.1), SM + V((1.5, 0.6, 0.05)), LIME_D, bevel=0.02); P.box((0.3, 0.08, 0.01), SM + V((1.5, 0.6, 0.101)), INKP, outline=0)  # stone mould
for k in range(3): P.box((0.04, 0.04, 0.3), SM + V((1.9, -0.2 + k * 0.12, 0.15)), BRONZE, rot=(0, 0.3, 0))   # cast tools

# 6) MASON: limestone block, copper chisel, wooden mallet, square and plumb level
MA = V((11.0, 2.6, 0))
P.box((1.6, 1.0, 1.0), MA + V((0.9, 0, 0.5)), LIME, bevel=0.02)
for k in range(5): P.box((0.01, 0.9, 0.012), MA + V((0.12, 0, 0.3 + k * 0.12)), LIME_D, outline=0)  # chisel marks
P.box((0.6, 0.4, 0.5), MA + V((2.2, 0.8, 0.25)), LIME, bevel=0.02)
P.box((0.25, 0.25, 0.25), MA + V((1.9, -0.8, 0.12)), LIME_D, bevel=0.02)
P.box((0.5, 0.04, 0.04), MA + V((2.4, -0.6, 0.02)), WOOD_D); P.box((0.04, 0.35, 0.04), MA + V((2.62, -0.44, 0.02)), WOOD_D)   # set square
obel = P.cyl(0.35, 3.0, MA + V((-1.4, 1.4, 1.5)), LIME, v=4, r2=0.22, rot=(0, 0, math.pi / 4))      # obelisk under carving
P.cyl(0.24, 0.35, MA + V((-1.4, 1.4, 3.17)), GOLDP, v=4, r2=0.0, rot=(0, 0, math.pi / 4))

# 7) BAKERY: saddle quern, grain, dough, bread loaves, granary jars
BA = V((-11.0, 2.8, 0))
P.box((0.7, 0.35, 0.18), BA + V((0.6, 0, 0.09)), LIME_D, bevel=0.04)
P.sph(0.1, BA + V((0.55, 0, 0.22)), LIME, sc=(1.5, 1.0, 0.5))
P.cyl(0.35, 0.08, BA + V((0.6, 0.7, 0.04)), GRAIN, v=20, outline=0)
for k in range(9): P.sph(0.08, BA + V((1.4 + (k % 3) * 0.2, -0.4 + (k // 3) * 0.2, 0.06)), BREAD, sc=(1, 1, 0.6))
for k in range(5): pot(BA + V((-0.8, -0.8 + k * 0.4, 0)), 0.9, 0.22)
P.cyl(0.4, 0.5, BA + V((2.2, 0.6, 0.25)), LIME_D, v=16, r2=0.3); P.cyl(0.25, 0.1, BA + V((2.2, 0.6, 0.55)), FIRE, v=12, outline=0)  # bread oven

# 8) MARKET: balance scale, deben weights, trade goods — where referrals are weighed and logged
MK = V((-3.0, 2.8, 0))
P.box((1.8, 0.8, 0.08), MK + V((0.8, 0, 0.8)), WOOD, bevel=0.02)
for (lx, ly) in ((0.05, -0.32), (1.55, -0.32), (0.05, 0.32), (1.55, 0.32)): P.cyl(0.04, 0.78, MK + V((lx, ly, 0.39)), WOOD_D, v=8)
P.cyl(0.02, 0.6, MK + V((0.8, 0, 1.14)), WOOD_D, v=8); P.cyl(0.012, 0.7, MK + V((0.8, 0, 1.44)), BRONZE, v=8, rot=(math.pi / 2, 0, 0))
for y in (-0.33, 0.33):
    P.cyl(0.003, 0.3, MK + V((0.8, y, 1.29)), LINEN, v=4, outline=0); P.cyl(0.1, 0.02, MK + V((0.8, y, 1.14)), BRONZE, v=16)
for k in range(4): P.cyl(0.035 + 0.01 * k, 0.04 + 0.01 * k, MK + V((1.3 + k * 0.1, -0.2, 0.86)), BRONZE, v=12)   # deben weights
for k in range(3): pot(MK + V((2.1, -0.4 + k * 0.4, 0)), 0.5, 0.17)
for k in range(5): scroll(V((MK.x + 0.3 + k * 0.08, MK.y + 0.25, 0.86)), 0.28, rot=(math.pi / 2, 0, 0))

# 9) THE STAIR to the surface — the referral hand-off point
ST = V((-20.5, 6.0, 0))
for k in range(12):
    P.box((0.9, 3.0, 0.3), ST + V((-0.45 - k * 0.0, 0, 0.15 + k * 0.3)) + V((-k * 0.0, 0, 0)), LIME, outline=0.006) if False else \
        P.box((1.0, 3.0, 0.3 * (k + 1)), ST + V((0.5 - k * 0.45, 0, 0.15 * (k + 1))), LIME, outline=0.006)
light("AREA", ST + V((-3.0, 0, 5.5)), 1800, (1.0, 0.85, 0.6), 3.0, rot=(0, math.radians(-35), 0))

# ---------------- the people at work ----------------
SK = SKINS
WORKERS = [   # (spec, x, y, yaw)
    (dict(name="scribe_a", skin=SK[1], build=0.95, pose="low+work|sit", hair="wig", bottom=("kilt", (0.94, 0.91, 0.82)), shoes=("sandal", None), acc=["collar"]), AX - 3.2 - 0.62, -8.6, 0.0),
    (dict(name="scribe_b", skin=SK[3], build=0.92, pose="work+low|sit", hair="locs", headband=True, bottom=("kilt", (0.90, 0.85, 0.72)), shoes=("sandal", None), acc=["armlets"]), AX + 3.0 - 0.62, -8.6, 0.0),
    (dict(name="archivist", skin=SK[0], build=0.9, pose="raise+stand", hair="wig", headband=True, top=("robe", (0.93, 0.89, 0.8)), bottom=("robe", (0.93, 0.89, 0.8)), shoes=("sandal", None), acc=["collar"]), AX + 1.2, -HW / 2 + 1.9, math.radians(-90)),
    (dict(name="oracle_keeper", skin=SK[5], build=1.05, pose="work", hair="nemes", bottom=("kilt", (0.95, 0.75, 0.3)), shoes=("sandal", None), acc=["collar", "armlets"]), AX - 2.6, -6.0, 0.0),
    (dict(name="astronomer", skin=SK[2], build=1.0, pose="raise+stand", hair="shaved", headband=True, top=("robe", (0.15, 0.2, 0.45)), bottom=("robe", (0.15, 0.2, 0.45)), shoes=("sandal", None), acc=["collar"]), AS.x + 0.2, AS.y + 0.15, 0.0),
    (dict(name="potter", skin=SK[4], build=1.0, pose="work|kneel", hair="cap", cap_col=(0.6, 0.4, 0.2), bottom=("kilt", (0.75, 0.6, 0.45)), shoes=("sandal", None), acc=[]), PO.x + 0.05, PO.y, 0.0),
    (dict(name="weaver", skin=SK[0], build=0.92, pose="low|kneel", hair="braids", top=("tee", (0.9, 0.86, 0.74)), bottom=("wrap", (0.9, 0.86, 0.74)), shoes=("sandal", None), acc=["collar"]), WE.x + 0.15, WE.y + 0.0, 0.0),
    (dict(name="smith", skin=SK[3], build=1.15, pose="work+low|kneel", hair="locs", beard=True, bottom=("kilt", (0.55, 0.45, 0.35)), shoes=("sandal", None), acc=["armlets"]), SM.x + 0.05, SM.y + 0.1, 0.0),
    (dict(name="mason", skin=SK[1], build=1.12, pose="raise+work|stride", hair="cap", cap_col=(0.85, 0.82, 0.72), bottom=("kilt", (0.82, 0.78, 0.66)), shoes=("sandal", None), acc=[]), MA.x - 0.15, MA.y, 0.0),
    (dict(name="baker", skin=SK[2], build=1.0, pose="low|kneel", hair="wig", bottom=("robe", (0.9, 0.86, 0.75)), top=("tee", (0.9, 0.86, 0.75)), shoes=("sandal", None), acc=[]), BA.x - 0.05, BA.y, 0.0),
    (dict(name="merchant", skin=SK[4], build=1.05, pose="work+stand", hair="cap", beard=True, cap_col=(0.45, 0.08, 0.22), top=("tee", (0.45, 0.08, 0.22)), bottom=("wrap", (0.45, 0.08, 0.22)), shoes=("sandal", None), acc=[]), MK.x - 0.2, MK.y, 0.0),
    (dict(name="messenger", skin=SK[5], build=0.98, pose="carry+stand|stride", hair="locs", headband=True, bottom=("kilt", (0.86, 0.82, 0.7)), shoes=("sandal", None), acc=["armlets"]), ST.x + 2.2, ST.y - 0.3, math.radians(180)),
    (dict(name="king_overseer", skin=SK[3], build=1.1, height=1.05, pose="staff", hair="nemes", bottom=("kilt", (0.95, 0.75, 0.3)), shoes=("sandal", None), acc=["collar", "staff", "armlets"]), 0.0, 1.5, math.radians(200)),
]
for spec, x, y, yaw in WORKERS:
    c = build_character(spec)
    place_character(c, x, y, yaw)
# the scroll the messenger carries up to the surface (a referral heading to the marketing directors)
scroll(V((ST.x + 2.2 - 0.33, ST.y - 0.3 + 0.0, 1.26)), 0.34, rot=(math.pi / 2, 0, 0), m=GLYPH)
# the KashTown Courier waiting on the stair to receive it
courier = dict(KASHTOWN_CREW[1]); courier["name"] = "courier_on_stair"; courier["pose"] = "work+stand"
place_character(build_character(courier), ST.x + 0.2, ST.y - 0.3, 0.0, 1.0, 0.6)

# ---------------- world + render ----------------
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
world.node_tree.nodes.get("Background").inputs[0].default_value = (0.02, 0.015, 0.01, 1)
world.node_tree.nodes.get("Background").inputs[1].default_value = 1.0
light("AREA", (0, 0, HH - 0.5), 1600, (1.0, 0.8, 0.6), 30.0)    # bounce from the sunlit shafts
bpy.ops.object.camera_add(); cam = bpy.context.active_object; scene.camera = cam; cam.data.clip_end = 300
def look(loc, tgt, lens, focus=None, f=4.0):
    cam.location = loc; cam.rotation_euler = (V(tgt) - V(loc)).to_track_quat("-Z", "Y").to_euler(); cam.data.lens = lens
    cam.data.dof.use_dof = focus is not None
    if focus: cam.data.dof.focus_distance = focus; cam.data.dof.aperture_fstop = f
r = scene.render; r.engine = "CYCLES"; scene.cycles.device = "CPU"; scene.cycles.samples = SAMPLES; scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4; scene.cycles.diffuse_bounces = 2; scene.cycles.transparent_max_bounces = 6
r.resolution_x, r.resolution_y = W, H; r.image_settings.file_format = "PNG"; r.use_persistent_data = True
try: scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Punchy"
except Exception: pass
scene.view_settings.exposure = -0.1
for shot in SHOTS:
    if shot == "hall":
        look((19.5, 0.6, 2.1), (-8, -0.4, 0.9), 22)
    elif shot == "archive":
        look((AX + 3.8, -3.2, 1.5), (AX - 1.5, -9.0, 0.9), 30, focus=4.2, f=3.2)
    elif shot == "forge":
        look((SM.x + 2.6, SM.y + 2.0, 1.1), (SM.x + 0.3, SM.y, 0.55), 32, focus=3.0, f=2.8)
    r.filepath = f"{OUTP}_{shot}.png"
    bpy.ops.render.render(write_still=True); print("RENDERED", r.filepath, flush=True)
