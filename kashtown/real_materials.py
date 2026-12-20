"""Photoreal procedural PBR materials for the KashTown city (no texture downloads needed).
exec() after M is defined in osm_to_kashtown.py; replaces M entries in place."""
import bpy

def _nodes(m):
    m.use_nodes = True; nt = m.node_tree
    for x in list(nt.nodes): nt.nodes.remove(x)
    out = nt.nodes.new("ShaderNodeOutputMaterial"); b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    tc = nt.nodes.new("ShaderNodeTexCoord")
    return nt, b, tc

def real_asphalt(name="r_asphalt", base=(0.045, 0.045, 0.05), scale=1.0):
    m = bpy.data.materials.new(name); nt, b, tc = _nodes(m); n = nt.nodes; l = nt.links
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 40 * scale; noise.inputs["Detail"].default_value = 12
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    vor = n.new("ShaderNodeTexVoronoi"); vor.feature = "DISTANCE_TO_EDGE"; vor.inputs["Scale"].default_value = 3 * scale
    l.new(tc.outputs["Object"], vor.inputs["Vector"])
    crack = n.new("ShaderNodeMapRange"); crack.inputs["From Min"].default_value = 0.0; crack.inputs["From Max"].default_value = 0.015
    l.new(vor.outputs["Distance"], crack.inputs["Value"])
    col = n.new("ShaderNodeMix"); col.data_type = "RGBA"
    col.inputs[6].default_value = (base[0] * 0.5, base[1] * 0.5, base[2] * 0.5, 1); col.inputs[7].default_value = (*base, 1)
    l.new(crack.outputs[0], col.inputs[0])
    var = n.new("ShaderNodeMix"); var.data_type = "RGBA"; var.blend_type = "MULTIPLY"; var.inputs[0].default_value = 0.6
    l.new(col.outputs[2], var.inputs[6]); l.new(noise.outputs["Color"], var.inputs[7])
    bright = n.new("ShaderNodeBrightContrast"); bright.inputs["Bright"].default_value = 0.02
    l.new(var.outputs[2], bright.inputs["Color"]); l.new(bright.outputs[0], b.inputs["Base Color"])
    rr = n.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value = 0.65; rr.inputs["To Max"].default_value = 0.95
    l.new(noise.outputs["Fac"], rr.inputs["Value"]); l.new(rr.outputs[0], b.inputs["Roughness"])
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.35
    l.new(noise.outputs["Fac"], bump.inputs["Height"]); l.new(bump.outputs[0], b.inputs["Normal"])
    return m

def real_concrete(name="r_concrete", base=(0.48, 0.46, 0.43), tile=1.5):
    m = bpy.data.materials.new(name); nt, b, tc = _nodes(m); n = nt.nodes; l = nt.links
    br = n.new("ShaderNodeTexBrick"); br.inputs["Scale"].default_value = 1.0 / tile
    br.inputs["Mortar Size"].default_value = 0.012; br.inputs["Brick Width"].default_value = 1.0; br.inputs["Row Height"].default_value = 1.0
    br.inputs["Color1"].default_value = (*base, 1); br.inputs["Color2"].default_value = tuple(c * 0.92 for c in base) + (1,)
    br.inputs["Mortar"].default_value = tuple(c * 0.55 for c in base) + (1,)
    l.new(tc.outputs["Object"], br.inputs["Vector"])
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 18; noise.inputs["Detail"].default_value = 10
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "OVERLAY"; mix.inputs[0].default_value = 0.35
    l.new(br.outputs["Color"], mix.inputs[6]); l.new(noise.outputs["Color"], mix.inputs[7]); l.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.82
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.25; bump.invert = True
    l.new(br.outputs["Fac"], bump.inputs["Height"]); l.new(bump.outputs[0], b.inputs["Normal"])
    return m

def real_stucco(name="r_stucco", base=(0.80, 0.72, 0.60)):
    m = bpy.data.materials.new(name); nt, b, tc = _nodes(m); n = nt.nodes; l = nt.links
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 60; noise.inputs["Detail"].default_value = 14
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    big = n.new("ShaderNodeTexNoise"); big.inputs["Scale"].default_value = 1.5
    l.new(tc.outputs["Object"], big.inputs["Vector"])
    mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 0.18
    mix.inputs[6].default_value = (*base, 1); l.new(big.outputs["Color"], mix.inputs[7]); l.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.9
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.15
    l.new(noise.outputs["Fac"], bump.inputs["Height"]); l.new(bump.outputs[0], b.inputs["Normal"])
    return m

def real_tile_roof(name="r_roof", base=(0.50, 0.20, 0.11)):
    m = bpy.data.materials.new(name); nt, b, tc = _nodes(m); n = nt.nodes; l = nt.links
    wave = n.new("ShaderNodeTexWave"); wave.inputs["Scale"].default_value = 6; wave.wave_profile = "SIN"
    l.new(tc.outputs["Object"], wave.inputs["Vector"])
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 3
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    mix = n.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 0.4
    mix.inputs[6].default_value = (*base, 1); l.new(noise.outputs["Color"], mix.inputs[7]); l.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.7
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.6
    l.new(wave.outputs["Fac"], bump.inputs["Height"]); l.new(bump.outputs[0], b.inputs["Normal"])
    return m

def real_glass_facade(name="r_glass", tint=(0.05, 0.08, 0.10), mullion=(0.35, 0.36, 0.38)):
    """Curtain wall: reflective glass panes in a metal mullion grid, a few panes lit from inside."""
    m = bpy.data.materials.new(name); nt, b, tc = _nodes(m); n = nt.nodes; l = nt.links
    sxyz = n.new("ShaderNodeSeparateXYZ"); l.new(tc.outputs["Object"], sxyz.inputs[0])
    around = n.new("ShaderNodeMath"); around.operation = "ADD"; l.new(sxyz.outputs[0], around.inputs[0]); l.new(sxyz.outputs[1], around.inputs[1])
    mp = n.new("ShaderNodeCombineXYZ")   # wrap the grid around the facade: (x+y) across, z up
    ax = n.new("ShaderNodeMath"); ax.operation = "MULTIPLY"; ax.inputs[1].default_value = 0.42; l.new(around.outputs[0], ax.inputs[0])
    az = n.new("ShaderNodeMath"); az.operation = "MULTIPLY"; az.inputs[1].default_value = 0.30; l.new(sxyz.outputs[2], az.inputs[0])
    l.new(ax.outputs[0], mp.inputs[0]); l.new(az.outputs[0], mp.inputs[1])
    br = n.new("ShaderNodeTexBrick"); br.offset = 0.0; br.inputs["Mortar Size"].default_value = 0.04
    br.inputs["Color1"].default_value = (0, 0, 0, 1); br.inputs["Color2"].default_value = (1, 1, 1, 1)
    l.new(mp.outputs["Vector"], br.inputs["Vector"])
    pane = n.new("ShaderNodeMath"); pane.operation = "SUBTRACT"; pane.inputs[0].default_value = 1.0
    l.new(br.outputs["Fac"], pane.inputs[1])
    col = n.new("ShaderNodeMix"); col.data_type = "RGBA"; col.inputs[6].default_value = (*mullion, 1); col.inputs[7].default_value = (*tint, 1)
    l.new(pane.outputs[0], col.inputs[0]); l.new(col.outputs[2], b.inputs["Base Color"])
    rough = n.new("ShaderNodeMapRange"); rough.inputs["To Min"].default_value = 0.35; rough.inputs["To Max"].default_value = 0.03
    l.new(pane.outputs[0], rough.inputs["Value"]); l.new(rough.outputs[0], b.inputs["Roughness"])
    b.inputs["Metallic"].default_value = 0.85
    sep = n.new("ShaderNodeSeparateColor"); l.new(br.outputs["Color"], sep.inputs[0])
    lit = n.new("ShaderNodeMath"); lit.operation = "GREATER_THAN"; lit.inputs[1].default_value = 0.8
    l.new(sep.outputs[0], lit.inputs[0])
    em = n.new("ShaderNodeMath"); em.operation = "MULTIPLY"; em.inputs[1].default_value = 1.5
    l.new(lit.outputs[0], em.inputs[0])
    b.inputs["Emission Color"].default_value = (1.0, 0.78, 0.5, 1); l.new(em.outputs[0], b.inputs["Emission Strength"])
    return m

def real_grass(name="r_grass"):
    m = bpy.data.materials.new(name); nt, b, tc = _nodes(m); n = nt.nodes; l = nt.links
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 25; noise.inputs["Detail"].default_value = 8
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (0.05, 0.12, 0.02, 1); ramp.color_ramp.elements[1].color = (0.18, 0.28, 0.06, 1)
    l.new(noise.outputs["Fac"], ramp.inputs[0]); l.new(ramp.outputs[0], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.95
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.5
    l.new(noise.outputs["Fac"], bump.inputs["Height"]); l.new(bump.outputs[0], b.inputs["Normal"])
    return m

def real_dirt(name="r_dirt", base=(0.42, 0.34, 0.24)):
    m = real_stucco(name, base); m.node_tree.nodes.get("Principled BSDF").inputs["Roughness"].default_value = 0.97
    return m

def apply_real(M):
    M["asphalt"] = real_asphalt(); M["fwy"] = real_asphalt("r_fwy", (0.06, 0.06, 0.065), 0.6)
    M["parking"] = real_asphalt("r_lot", (0.055, 0.055, 0.058), 1.3)
    M["walk"] = real_concrete(); M["ground"] = real_dirt(); M["park"] = real_grass()
    M["stucco"] = real_stucco(); M["stucco2"] = real_stucco("r_stucco2", (0.88, 0.84, 0.76))
    M["roof"] = real_tile_roof(); M["glass"] = real_glass_facade()
    lm = bpy.data.materials.new("r_line"); lm.use_nodes = True
    pb = lm.node_tree.nodes.get("Principled BSDF"); pb.inputs["Base Color"].default_value = (0.85, 0.62, 0.08, 1); pb.inputs["Roughness"].default_value = 0.55
    M["line"] = lm
    return M
