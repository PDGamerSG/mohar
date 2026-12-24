"""Thins out the big e-rickshaw for the web. The shape and the places on the shade texture stay. blender -b -P lighten.py -- <in.glb> <out.glb> <ratio>"""
import bpy, sys, os
a, b, r = sys.argv[sys.argv.index("--") + 1:][:3]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a)
for o in [x for x in bpy.data.objects if x.type == "MESH"]:
    bpy.context.view_layer.objects.active = o; w = o.modifiers.new("w", "WELD"); w.merge_threshold = .00002; bpy.ops.object.modifier_apply(modifier="w")
    if len(o.data.polygons) > 400: d = o.modifiers.new("d", "DECIMATE"); d.ratio = float(r); bpy.ops.object.modifier_apply(modifier="d")
    print("THIN", o.name, len(o.data.polygons))
bpy.ops.export_scene.gltf(filepath=b, export_format="GLB", export_yup=True, export_texcoords=True, export_meshopt_compression_enable=True); print("SIZE", os.path.getsize(b))
