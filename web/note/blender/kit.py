"""Small modelling kit for the Mohar objects. Blender's axes: x forward, y to the left, z up. Units are metres."""
import bpy, bmesh, math, os
from mathutils import Vector, Matrix, Euler
HERE = os.path.dirname(os.path.abspath(__file__)); PI = math.pi

def srgb(h):
    f = lambda c: c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(f(((h >> s) & 255) / 255) for s in (16, 8, 0)) + (1,)
# name: colour, metalness, roughness, extra
MATS = {
    "rose": (0xc41f5c, 0, .3, {"coat": 1}), "green": (0x0b7a59, 0, .36, {"coat": .7}), "marigold": (0xf0a010, 0, .38, {"coat": .6}), "violet": (0x4d2aa8, 0, .46, {"coat": .25}), "ivory": (0xf4ecd8, 0, .5, {}),
    "chrome": (0xe6e8ee, 1, .16, {}), "steel": (0x8b90a0, 1, .4, {}), "dark": (0x22212c, .35, .55, {}), "rubber": (0x17161c, 0, .82, {}), "brass": (0xd9a03c, 1, .24, {}), "copper": (0xe07a1c, 0, .5, {}),
    "glass": (0xd6ecff, 0, .05, {"alpha": .2}), "lens": (0xfff0c0, 0, .12, {"emit": 1}), "red": (0xc21818, 0, .2, {"coat": 1}), "ink": (0x24105c, 0, .5, {}), "led": (0x5dffa0, 0, .3, {"emit": 1}),
    "skin": (0x8d5637, 0, .55, {}), "skin2": (0xa86b45, 0, .55, {}), "hair": (0x120d10, 0, .6, {}), "white": (0xeeebe4, 0, .85, {}), "sky": (0x3f83c4, 0, .85, {}), "cloth": (0xd63a72, 0, .8, {}), "scarf": (0xf2a51d, 0, .8, {}), "trouser": (0x3d3f55, 0, .85, {}),
    "wood": (0x5a2a86, 0, .28, {"coat": 1}), "wood2": (0x0c7355, 0, .28, {"coat": 1}), "screen": (0xb6e39a, 0, .25, {"emit": .35}), "panel": (0x16264f, .2, .18, {"coat": 1}), "field": (0x4d9a3f, 0, .9, {}), "water": (0x5fb4ea, 0, .05, {"alpha": .75}), "soil": (0x7a4a2c, 0, .95, {}), "plaster": (0xe9bd8f, 0, .85, {}),
}
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name):
    m = bpy.data.materials.get(name)
    if m: return m
    c, metal, rough, x = MATS[name]; m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(c); b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = rough
    if "coat" in x: b.inputs["Coat Weight"].default_value = x["coat"]; b.inputs["Coat Roughness"].default_value = .08
    if "emit" in x: b.inputs["Emission Color"].default_value = srgb(c); b.inputs["Emission Strength"].default_value = x["emit"]
    if "alpha" in x: b.inputs["Alpha"].default_value = x["alpha"]; m.surface_render_method = "BLENDED"
    return m
def put(me, m, name="part", loc=(0, 0, 0), rot=(0, 0, 0), smooth=True, bevel=0, seg=3, sub=0, angle=.6):
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); o.location = loc; o.rotation_euler = rot
    if m: me.materials.clear(); me.materials.append(mat(m))
    if bevel: b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = seg; b.limit_method = "ANGLE"; b.angle_limit = angle
    if sub: s = o.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = sub
    if smooth:
        for p in me.polygons: p.use_smooth = True
    return o
def from_bm(bm, *a, **k):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); me = bpy.data.meshes.new("m"); bm.to_mesh(me); bm.free(); return put(me, *a, **k)
def box(size, loc, m, bevel=.01, rot=(0, 0, 0), seg=3):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts); return from_bm(bm, m, "box", loc, rot, bevel=min(bevel, min(size) * .49), seg=seg)
def ball(r, loc, m, scale=(1, 1, 1), seg=24, rot=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2), radius=r); bmesh.ops.scale(bm, vec=scale, verts=bm.verts); return from_bm(bm, m, "ball", loc, rot)
def grid(f, nu, nv, m, close_u=False, close_v=False, solid=0, sub=0, **k):
    """A surface from a function of two numbers from 0 to 1."""
    bm = bmesh.new(); cu, cv = nu + (0 if close_u else 1), nv + (0 if close_v else 1); v = [[bm.verts.new(f(i / nu, j / nv)) for j in range(cv)] for i in range(cu)]
    for i in range(nu):
        for j in range(nv): 
            q = [v[i][j], v[(i + 1) % cu][j], v[(i + 1) % cu][(j + 1) % cv], v[i][(j + 1) % cv]]
            try: bm.faces.new(q)
            except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); o = from_bm(bm, m, "grid", sub=sub, **k)
    if solid: s = o.modifiers.new("t", "SOLIDIFY"); s.thickness = solid; s.offset = 0
    return o
def lathe(profile, m, loc=(0, 0, 0), rot=(0, 0, 0), seg=48, **k):
    p = profile; n = len(p) - 1; f = lambda u, v: (p[round(v * n)][0] * math.cos(u * 2 * PI), p[round(v * n)][0] * math.sin(u * 2 * PI), p[round(v * n)][1]); return grid(f, seg, n, m, close_u=True, loc=loc, rot=rot, **k)
def tube(points, r, m, smooth_path=True, res=6, ring=5, cyclic=False):
    c = bpy.data.curves.new("c", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = ring; c.resolution_u = res; c.use_fill_caps = True
    if smooth_path and len(points) > 2:
        s = c.splines.new("BEZIER"); s.bezier_points.add(len(points) - 1)
        for b, p in zip(s.bezier_points, points): b.co = p; b.handle_left_type = b.handle_right_type = "AUTO"
    else:
        s = c.splines.new("POLY"); s.points.add(len(points) - 1)
        for b, p in zip(s.points, points): b.co = (*p, 1)
    s.use_cyclic_u = cyclic; o = bpy.data.objects.new("tube", c); bpy.context.scene.collection.objects.link(o); c.materials.append(mat(m)); s.use_smooth = True; return o
def plate(pts, width, m, loc=(0, 0, 0), rot=(0, 0, 0), bevel=.01, holes=(), res=10):
    """A flat outline in x and z, given a thickness along y. A point of six numbers is a curve."""
    c = bpy.data.curves.new("p", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"; c.extrude = max(width / 2 - bevel, 1e-4); c.bevel_depth = bevel; c.bevel_resolution = 3; c.resolution_u = res
    for ring in [pts, *holes]:
        s = c.splines.new("BEZIER"); s.bezier_points.add(len(ring) - 1); s.use_cyclic_u = True
        for b, p in zip(s.bezier_points, ring): b.co = (p[0], p[1], 0); h = "AUTO" if len(p) > 2 and p[2] == "s" else "VECTOR"; b.handle_left_type = b.handle_right_type = h
    o = bpy.data.objects.new("plate", c); bpy.context.scene.collection.objects.link(o); c.materials.append(mat(m)); o.matrix_world = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Rotation(PI / 2, 4, "X"); return o
def words(text, size, m, loc, rot=(0, 0, 0), depth=.006, font="rozha-devanagari", mirror=False):
    c = bpy.data.curves.new("t", "FONT"); c.body = text; c.size = size; c.extrude = depth / 2; c.bevel_depth = depth * .18; c.align_x = "CENTER"; c.align_y = "CENTER"; c.font = bpy.data.fonts.load(os.path.join(os.environ["MOHAR_FONTS"], font + ".ttf"), check_existing=True)
    o = bpy.data.objects.new("text", c); bpy.context.scene.collection.objects.link(o); c.materials.append(mat(m)); o.matrix_world = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4() @ (Matrix.Scale(-1, 4, (1, 0, 0)) if mirror else Matrix()); return o
def limb(points, radii, m, sub=2):
    """A soft body part: a chain of round sections, smoothed."""
    P = [Vector(p) for p in points]; n = len(P)
    def frame(i):
        d = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized(); a = d.cross(Vector((0, 1, 0))); a = a.normalized() if a.length > .1 else Vector((1, 0, 0)); return a, d.cross(a).normalized(), d
    R = [r if isinstance(r, tuple) else (r, r) for r in radii]; rings = []
    a, b, d = frame(0); rings.append([P[0] - d * R[0][0] * .55] * 10)
    for i in range(n): a, b, d = frame(i); rings.append([P[i] + a * math.cos(t * PI / 5) * R[i][0] + b * math.sin(t * PI / 5) * R[i][1] for t in range(10)])
    a, b, d = frame(n - 1); rings.append([P[-1] + d * R[-1][0] * .55] * 10)
    return grid(lambda u, v: rings[round(v * (n + 1))][round(u * 10) % 10], 10, n + 1, m, close_u=True, sub=sub)
def finish(name, keep_apart=("glass", "water")):
    """Turn everything into one mesh, and one more for the see-through parts."""
    out = []; objs = [o for o in bpy.context.scene.objects if o.type in ("MESH", "CURVE", "FONT") and not o.get("done")]; dg = bpy.context.evaluated_depsgraph_get(); groups = {}
    for o in objs:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), depsgraph=dg); me.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0: me.flip_normals()
        n = bpy.data.objects.new("x", me); first = me.materials[0].name if me.materials and me.materials[0] else "steel"; groups.setdefault(first in keep_apart, []).append(n)
    for o in objs: bpy.data.objects.remove(o)
    for clear, os_ in groups.items():
        for o in os_: bpy.context.scene.collection.objects.link(o)
        bpy.ops.object.select_all(action="DESELECT")
        for o in os_: o.select_set(True)
        bpy.context.view_layer.objects.active = os_[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = o.data.name = name + ("_clear" if clear else ""); o["done"] = True
        for p in o.data.polygons: p.use_smooth = True
        bpy.ops.object.shade_auto_smooth(angle=.62); bpy.ops.object.convert(target="MESH"); out.append(bpy.context.view_layer.objects.active)
    return out
def thin(o, ratio):
    """Fewer triangles for the web."""
    d = o.modifiers.new("d", "DECIMATE"); d.ratio = ratio; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="d")
def gpu(samples=64):
    s = bpy.context.scene; s.render.engine = "CYCLES"; p = bpy.context.preferences.addons["cycles"].preferences
    try: p.compute_device_type = "METAL"; p.get_devices(); [setattr(d, "use", d.type == "METAL") for d in p.devices]; s.cycles.device = "GPU"
    except Exception as e: print("CPU render:", e)
    s.cycles.samples = samples; s.cycles.use_denoising = True
def bake_ao(o, path, size=2048, samples=48, dist=.45):
    """Soft contact shadows, baked once into a picture."""
    gpu(samples); bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name="UVMap"); bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=.0012, area_weight=.2); bpy.ops.object.mode_set(mode="OBJECT")
    img = bpy.data.images.new("ao", size, size, float_buffer=False); w = bpy.data.worlds.new("w"); bpy.context.scene.world = w; w.light_settings.distance = dist
    for m in o.data.materials: n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img; n.name = "ao"; m.node_tree.nodes.active = n
    bpy.ops.object.bake(type="AO", margin=6); img.filepath_raw = path; img.file_format = "PNG"; img.save()
    for m in o.data.materials: m.node_tree.nodes.remove(m.node_tree.nodes["ao"])
def export(objs, path):
    bpy.ops.object.select_all(action="DESELECT"); [o.select_set(True) for o in objs]; bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True)
    print("EXPORTED", path, {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs})
