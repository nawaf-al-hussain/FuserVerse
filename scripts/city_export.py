#!/usr/bin/env python3
"""Build the lab's Starfall City assets from the reverse-engineering repo's
pipeline output and the game's own asset bundle.

  lab-assets/city/city*.glb        geometry, one primitive per material slot
                                   (scripts/city_obj_to_glb.py)
  lab-assets/city/materials.json   submesh -> material for every combined mesh,
                                   with each material's shader parameters
                                   (SpideyReverseEng/scripts/city_scene_materials.py)
  lab-assets/city/sky/sunny-N.jpg  the six faces of the game's `Sunny` sky cubemap
  lab-assets/city/env/ref-N.jpg    the six faces of the game's `Ref` reflection cubemap
  lab-assets/city/tex/*.jpg        InteriorMapping (rooms behind windows), Fan

Usage: python3 -I city_export.py <SpideyReverseEng dir> <data.unity3d> <FuserVerse dir>
"""
import json
import os
import subprocess
import sys

from PIL import Image

re, bundle, fv = sys.argv[1:4]
out = os.path.join(fv, 'lab-assets', 'city')
for d in ('sky', 'env', 'tex'):
    os.makedirs(os.path.join(out, d), exist_ok=True)

# 1. geometry
subprocess.run([sys.executable, '-I', os.path.join(fv, 'scripts', 'city_obj_to_glb.py'),
                os.path.join(re, 'assets', 'models'), out], check=True)

# 2. material slots + parameters
scene = json.load(open(os.path.join(re, 'assets', 'other', 'city', 'scene.json')))
used = set()
for s in scene['slots'].values():
    used.update(s.values())
keep_colors = ('_Color', '_Color2', '_FColor', '_FloorColor', '_VariationTint', '_Rooms', '_SpecColor')
keep_floats = ('_Hue', '_HueRange', '_RoomAlpha', '_Scale', '_Scale2', '_PScale', '_ReflectValue', '_Shininess', '_SnowInfluence', '_PuddleInfluence', '_FresnelPower', '_Gloss', '_Specular', '_RotationSpeed')
mats = {}
for k in sorted(used, key=lambda k: scene['materials'][k]['name']):
    m = scene['materials'][k]
    mats[m['name']] = {
        'shader': m['shaderName'],
        'colors': {c: [round(x, 4) for x in m['colors'][c]] for c in keep_colors if c in m['colors']},
        'floats': {f: round(m['floats'][f], 4) for f in keep_floats if f in m['floats']},
        'textures': {t: v[0] for t, v in m['textures'].items()},
    }
slots = {name: {str(i): scene['materials'][m]['name'] for i, m in sorted(s.items())} for name, s in scene['slots'].items()}
lights = scene['lights']
json.dump({'slots': slots, 'materials': mats, 'lights': lights}, open(os.path.join(out, 'materials.json'), 'w'), indent=1)
print('materials.json:', len(slots), 'meshes,', len(mats), 'materials')

# 3. cubemap faces + textures straight from the game bundle
import UnityPy  # noqa: E402
from UnityPy.export import Texture2DConverter as tc  # noqa: E402

env = UnityPy.load(bundle)
for o in env.objects:
    if o.type.name == 'Cubemap':
        c = o.read()
        if c.m_Name not in ('Sunny', 'Ref'):
            continue
        data = c.get_image_data()
        stride = len(data) // c.m_ImageCount
        size = 1024 if c.m_Name == 'Sunny' else 256
        folder = 'sky' if c.m_Name == 'Sunny' else 'env'
        stem = 'sunny' if c.m_Name == 'Sunny' else 'ref'
        for i in range(6):
            img = tc.parse_image_data(data[i * stride:(i + 1) * stride], c.m_Width, c.m_Height, c.m_TextureFormat, (0, 0, 0, 0), 0, None, True).convert('RGB')
            img.resize((size, size), Image.LANCZOS).save(os.path.join(out, folder, f'{stem}-{i}.jpg'), quality=88)
        print(c.m_Name, 'cubemap ->', folder, size)
    elif o.type.name == 'Texture2D':
        c = o.read()
        if c.m_Name in ('InteriorMapping', 'Fan'):
            # several textures share a name: keep the largest (the one the materials sample)
            img = tc.get_image_from_texture2d(c).convert('RGB')
            name = 'interior' if c.m_Name == 'InteriorMapping' else 'fan'
            dst = os.path.join(out, 'tex', f'{name}.jpg')
            if not os.path.exists(dst) or os.path.getsize(dst) < img.size[0] * img.size[1]:
                img.save(dst, quality=88)
                print(c.m_Name, img.size, '-> tex')
print('done')
