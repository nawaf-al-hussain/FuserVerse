#!/usr/bin/env python3
"""Build the lab's Starfall City GLBs from the reverse-engineering repo's
combined-mesh OBJ exports (SpideyReverseEng/assets/models/Combined_Mesh_*.obj).

The game's city is static-batched into four combined meshes; each OBJ group
(`<mesh>_N`) is one submesh = one material slot of the batched renderer. The
earlier conversion flattened every mesh into a single primitive with a
placeholder texture, which is why the lab's city rendered as one dark slab.
This keeps one GLB primitive per group (`g0`, `g1`, ...) so the lab can shade
streets, walls and roofs from the material table the scene dump gives
(scripts/city_scene_materials.py). Normals are smooth per position index, so
UV seams do not split shading while the batcher's own hard edges stay hard.

Usage: python3 -I city_obj_to_glb.py <models_dir> <out_dir>
"""
import glob
import json
import math
import os
import struct
import sys

models, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)


def read_obj(path):
    pos, uv, groups, cur = [], [], {}, None
    for line in open(path):
        if line.startswith('v '):
            p = line.split()
            pos.append((float(p[1]), float(p[2]), float(p[3])))
        elif line.startswith('vt '):
            p = line.split()
            uv.append((float(p[1]), float(p[2])))
        elif line.startswith('g '):
            cur = line[2:].strip()
            groups.setdefault(cur, [])
        elif line.startswith('f '):
            parts = line.split()[1:]
            f = [p.split('/') for p in parts]
            for i in range(1, len(f) - 1):
                tri = []
                for j in (0, i, i + 1):
                    t = int(f[j][2]) - 1 if len(f[j]) > 2 and f[j][2] else -1
                    tri.append((int(f[j][0]) - 1, t))
                groups[cur].append(tri)
    return pos, uv, groups


def chunk(tag, payload):
    return struct.pack('<II', len(payload), tag) + payload + b'\0' * (-len(payload) % 4)


def write_glb(name, pos, uv, prims, path):
    # vertices are shared per primitive only: a primitive that referenced the
    # whole mesh's vertex pool would make the renderer process every vertex of
    # the mesh once per material slot
    normals = [[0.0, 0.0, 0.0] for _ in pos]
    prim_verts, prim_idx = [], []
    for tris in prims:
        vindex, vdata, posOf, idx = {}, [], [], []
        for tri in tris:
            for (p, t) in tri:
                key = (p, t)
                i = vindex.get(key)
                if i is None:
                    i = len(vdata)
                    vindex[key] = i
                    posOf.append(p)
                    x, y, z = pos[p]
                    tu, tv = uv[t] if 0 <= t < len(uv) else (0.0, 0.0)
                    vdata.append((x, y, z, tu, tv))
                idx.append(i)
        for k in range(0, len(idx), 3):
            a, b, c = (vdata[idx[k + j]] for j in range(3))
            ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
            vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
            nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
            l = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
            for j in range(3):
                q = normals[posOf[idx[k + j]]]
                q[0] += nx / l
                q[1] += ny / l
                q[2] += nz / l
        prim_verts.append((vdata, posOf))
        prim_idx.append(idx)
    # normals are normalized once, after every primitive contributed
    pn = []
    for q in normals:
        l = math.sqrt(q[0] ** 2 + q[1] ** 2 + q[2] ** 2) or 1.0
        pn.append((q[0] / l, q[1] / l, q[2] / l))
    accessors, views, bufs, offset = [], [], [], 0

    def view(data, target):
        nonlocal offset
        pad = -len(data) % 4
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(data), 'target': target,
                      **({'byteStride': 32} if target == 34962 else {})})   # interleaved pos(12) + normal(12) + uv(8)
        bufs.append(data + b'\0' * pad)
        offset += len(data) + pad
        return len(views) - 1

    prim_json = []
    total_verts = 0
    for gi, (vdata, posOf) in enumerate(prim_verts):
        verts = b''.join(struct.pack('<8f', *v[:3], *pn[posOf[i]], *v[3:5]) for i, v in enumerate(vdata))
        total_verts += len(vdata)
        vview = view(verts, 34962)
        base = len(accessors)
        accessors += [
            {'bufferView': vview, 'componentType': 5126, 'count': len(vdata), 'type': 'VEC3', 'byteOffset': 0,
             'min': [min(v[i] for v in vdata) for i in range(3)], 'max': [max(v[i] for v in vdata) for i in range(3)]},
            {'bufferView': vview, 'componentType': 5126, 'count': len(vdata), 'type': 'VEC3', 'byteOffset': 12},
            {'bufferView': vview, 'componentType': 5126, 'count': len(vdata), 'type': 'VEC2', 'byteOffset': 24}]
        idx = prim_idx[gi]
        fmt, ctype = ('<H', 5123) if len(vdata) < 65536 else ('<I', 5125)
        iv = view(b''.join(struct.pack(fmt, i) for i in idx), 34963)
        accessors.append({'bufferView': iv, 'componentType': ctype, 'count': len(idx), 'type': 'SCALAR'})
        prim_json.append({'attributes': {'POSITION': base, 'NORMAL': base + 1, 'TEXCOORD_0': base + 2}, 'indices': base + 3, 'material': gi})
    binchunk = chunk(0x004E4942, b''.join(bufs))
    doc = {
        'asset': {'version': '2.0', 'generator': 'FuserVerse city_obj_to_glb'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': name}],
        'meshes': [{'name': name, 'primitives': prim_json}],
        'materials': [{'name': f'g{gi}', 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': 0.9}} for gi in range(len(prim_verts))],
        'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(binchunk) - 8}],
    }
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + len(binchunk)))
        f.write(chunk(0x4E4F534A, js))
        f.write(binchunk)
    return total_verts, prim_json


for path in sorted(glob.glob(os.path.join(models, 'Combined_Mesh_*.obj'))):
    pos, uv, groups = read_obj(path)
    names = sorted((n for n in groups if groups[n]), key=lambda n: int(n.rsplit('_', 1)[1]))
    prims = [groups[n] for n in names]
    suffix = os.path.basename(path).replace('Combined_Mesh_(root_scene)', '').replace('.obj', '')
    fname = 'city' + (suffix.replace('_', '-') if suffix else '')
    outp = os.path.join(out, fname + '.glb')
    nv, pj = write_glb(fname, pos, uv, prims, outp)
    print(os.path.basename(path), '->', os.path.basename(outp), nv, 'verts', len(pj), 'primitives', os.path.getsize(outp) // 1024, 'KB')
