"""Lights and camera for still pictures."""
from kit import *
def studio(cam, look, lens=60, size=(1200, 800), samples=48, clear=True, floor=True, power=1.0):
    s = bpy.context.scene; gpu(samples); s.render.resolution_x, s.render.resolution_y = size; s.render.film_transparent = clear; s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - Medium High Contrast"
    w = bpy.data.worlds.new("studio"); s.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"]; bg.inputs[0].default_value = srgb(0xd9d2f2); bg.inputs[1].default_value = .55 * power
    def area(loc, size, energy, color): l = bpy.data.lights.new("a", "AREA"); l.size = size; l.energy = energy * power; l.color = srgb(color)[:3]; o = bpy.data.objects.new("a", l); s.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    area((3.2, -3.4, 4.2), 2.2, 420, 0xfff0d8); area((-3.8, -2.2, 2.4), 2.6, 170, 0xc9b8ff); area((.5, 4.2, 3.4), 2.4, 260, 0xffd9ea)
    c = bpy.data.cameras.new("c"); c.lens = lens; o = bpy.data.objects.new("c", c); s.collection.objects.link(o); o.location = cam; o.rotation_euler = (Vector(look) - Vector(cam)).to_track_quat("-Z", "Y").to_euler(); s.camera = o
    if floor is not False: bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0 if floor is True else floor)); bpy.context.active_object.is_shadow_catcher = True
def shoot(path): bpy.context.scene.render.filepath = path; bpy.context.scene.render.image_settings.file_format = "PNG"; bpy.context.scene.render.image_settings.color_mode = "RGBA"; bpy.ops.render.render(write_still=True)
