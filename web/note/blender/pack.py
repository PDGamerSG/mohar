"""Shrinks the finished models for the web. blender -b -P pack.py -- <in folder> <out folder>"""
import bpy, sys, os
a, b = sys.argv[sys.argv.index("--") + 1:][:2]
for n in ("rickshaw", "small", "seal", "sign"):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.join(a, n + ".glb")); out = os.path.join(b, n + ".glb")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True, export_texcoords=n == "rickshaw", export_meshopt_compression_enable=True); print("PACKED", n, os.path.getsize(out))
