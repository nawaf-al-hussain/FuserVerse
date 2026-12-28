// fv48_skinning.mjs — FV-48: independent CPU skinning, three.js SkinnedMesh
// semantics, raw-array math. Deliberately dependency-light on three: only
// Matrix4 in/out, all arithmetic explicit, every degenerate input fails loudly
// (the silent-zero failure mode that invalidated the first harness is exactly
// what this module refuses to reproduce).
//
// Semantics (matches THREE.SkinnedMesh.applyBoneTransform / the glTF 2.0 spec
// with a bind matrix):
//   v_local = bindMatrix · v_geom
//   v_local = Σ_k w_k · (boneWorld_k · IBM_k) · v_local        (linear blend)
//   v_out   = bindMatrixInverse · v_local
// With bindMatrix = bindMatrixInverse = the mesh node's world matrix M:
//   v_out = M · [Σ_k w_k · (boneWorld_k · IBM_k) · M · v_geom]
// (For a uniform-scale M the bind pair cancels exactly: v_out =
//   Σ_k w_k · (boneWorld_k · IBM_k) · (M · v_geom) — the implementation keeps
// the full pair so non-uniform mesh nodes behave like three's.)
// A missing joint index, an all-zero-weight vertex, a non-finite input or a
// non-finite result throws — nothing here can silently return a zero pose.
import * as T3 from 'three';

const _m = new T3.Matrix4();

// skinPoint: one vertex, full three semantics with the bind pair.
//   boneWorld: array of Matrix4 (current world matrices, joint order)
//   ibm:       array of Matrix4 (inverse bind matrices, same order)
//   bindMatrix / bindMatrixInverse: Matrix4 pair (mesh node world / inverse)
//   joints: [i0..i3], weights: [w0..w3]
export function skinPoint(boneWorld, ibm, bindMatrix, bindMatrixInverse, joints, weights, v) {
  if (!(boneWorld && ibm && boneWorld.length === ibm.length && boneWorld.length > 0))
    throw Error('skinning: boneWorld/ibm arrays missing or length-mismatched');
  if (!bindMatrix || !bindMatrixInverse)
    throw Error('skinning: bind matrix pair missing');
  if (!v || !(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)))
    throw Error('skinning: non-finite input vertex');
  let sumW = 0;
  const acc = new T3.Vector3(0, 0, 0);
  for (let k = 0; k < 4; k++) {
    const w = weights[k];
    if (w === 0) continue; // zero-weight influence: skipped, never blended
    if (!(w > 0) || !Number.isFinite(w)) throw Error(`skinning: invalid weight ${w} at slot ${k}`);
    const j = joints[k];
    if (!(Number.isInteger(j) && j >= 0 && j < boneWorld.length))
      throw Error(`skinning: joint index ${j} out of range (0..${boneWorld.length - 1}) at slot ${k}`);
    _m.copy(boneWorld[j]).multiply(ibm[j]);
    acc.addScaledVector(_mk(v).applyMatrix4(bindMatrix).applyMatrix4(_m), w);
    sumW += w;
  }
  if (sumW <= 0) throw Error('skinning: vertex carries no positive joint weight (all-zero weights) — refuse to collapse it silently');
  const out = acc.applyMatrix4(bindMatrixInverse);
  if (!Number.isFinite(out.x + out.y + out.z)) throw Error('skinning: non-finite skinned vertex');
  return out;
}

const _vTmp = new T3.Vector3();
const _mk = (v) => _vTmp.set(v.x, v.y, v.z);
const _v2 = new T3.Vector3();

// skinMesh: whole-mesh raw-array loop. positions = {array, comps} (gltf-transform
// accessor-compatible: reads .getArray()/.getCount() when present, else .array).
// joints/weights = raw arrays of 4-component values. out = Float32Array(n*3) of
// WORLD-space skinned positions. Explicit element math: no Matrix4.add, no
// BufferAttribute assumption — the two silent-zero traps of the first harness.
export function skinMesh(bindMatrix, bindMatrixInverse, boneWorld, ibm, jointArray, weightArray, positions, out) {
  if (!(boneWorld && ibm && boneWorld.length === ibm.length && boneWorld.length > 0))
    throw Error('skinning: boneWorld/ibm arrays missing or length-mismatched');
  // positions: a gltf-transform Accessor (getArray/getCount), a plain object
  // with .array, or a raw typed/plain array — never silently empty.
  const isRaw = Array.isArray(positions) || ArrayBuffer.isView(positions);
  const arr = isRaw ? positions : (positions.getArray ? positions.getArray() : positions.array);
  if (!arr) throw Error('skinning: positions carries no array (getArray()/array/raw)');
  const count = isRaw ? arr.length / 3
    : positions.getCount ? positions.getCount()
      : arr.length / (positions.getElementSize ? positions.getElementSize() : 3);
  if (!(count > 0)) throw Error('skinning: zero vertex count (the silent-empty failure mode is forbidden)');
  if (!out || out.length < count * 3) throw Error('skinning: output buffer too small');
  const e = new Float64Array(16); // accumulated Σ w·(bone·IBM) — explicit elements
  const bm = bindMatrix.elements, bmi = bindMatrixInverse.elements;
  for (let i = 0; i < count; i++) {
    const x = arr[i * 3], y = arr[i * 3 + 1], z = arr[i * 3 + 2];
    if (!Number.isFinite(x + y + z)) throw Error(`skinning: non-finite geometry at vertex ${i}`);
    // v_local = bindMatrix · v (4-component)
    const vx = bm[0] * x + bm[4] * y + bm[8] * z + bm[12];
    const vy = bm[1] * x + bm[5] * y + bm[9] * z + bm[13];
    const vz = bm[2] * x + bm[6] * y + bm[10] * z + bm[14];
    const vw = bm[3] * x + bm[7] * y + bm[11] * z + bm[15]; // affine: = 1
    if (Math.abs(vw - 1) > 1e-6) throw Error('skinning: bindMatrix must be affine (last row 0,0,0,1)');
    // Σ_k w·(bone·IBM)·v_local — explicit element accumulation
    let ox = 0, oy = 0, oz = 0, sumW = 0;
    for (let k = 0; k < 4; k++) {
      const w = weightArray[i * 4 + k];
      if (w === 0) continue;
      if (!(w > 0) || !Number.isFinite(w)) throw Error(`skinning: invalid weight at vertex ${i} slot ${k}: ${w}`);
      const j = jointArray[i * 4 + k];
      if (!(Number.isInteger(j) && j >= 0 && j < boneWorld.length))
        throw Error(`skinning: joint index ${j} out of range at vertex ${i} slot ${k} (bones: ${boneWorld.length})`);
      const b = boneWorld[j].elements, ib = ibm[j].elements;
      // P = bone·IBM (explicit 4×4 multiply, affine rows)
      const p00 = b[0] * ib[0] + b[4] * ib[1] + b[8] * ib[2] + b[12] * ib[3];
      const p01 = b[0] * ib[4] + b[4] * ib[5] + b[8] * ib[6] + b[12] * ib[7];
      const p02 = b[0] * ib[8] + b[4] * ib[9] + b[8] * ib[10] + b[12] * ib[11];
      const p03 = b[0] * ib[12] + b[4] * ib[13] + b[8] * ib[14] + b[12] * ib[15];
      const p10 = b[1] * ib[0] + b[5] * ib[1] + b[9] * ib[2] + b[13] * ib[3];
      const p11 = b[1] * ib[4] + b[5] * ib[5] + b[9] * ib[6] + b[13] * ib[7];
      const p12 = b[1] * ib[8] + b[5] * ib[9] + b[9] * ib[10] + b[13] * ib[11];
      const p13 = b[1] * ib[12] + b[5] * ib[13] + b[9] * ib[14] + b[13] * ib[15];
      const p20 = b[2] * ib[0] + b[6] * ib[1] + b[10] * ib[2] + b[14] * ib[3];
      const p21 = b[2] * ib[4] + b[6] * ib[5] + b[10] * ib[6] + b[14] * ib[7];
      const p22 = b[2] * ib[8] + b[6] * ib[9] + b[10] * ib[10] + b[14] * ib[11];
      const p23 = b[2] * ib[12] + b[6] * ib[13] + b[10] * ib[14] + b[14] * ib[15];
      ox += w * (p00 * vx + p01 * vy + p02 * vz + p03 * vw);
      oy += w * (p10 * vx + p11 * vy + p12 * vz + p13 * vw);
      oz += w * (p20 * vx + p21 * vy + p22 * vz + p23 * vw);
      sumW += w;
    }
    if (sumW <= 0) throw Error(`skinning: vertex ${i} carries no positive joint weight — refusing silent collapse`);
    // v_out = bindMatrixInverse · Σ
    out[i * 3] = bmi[0] * ox + bmi[4] * oy + bmi[8] * oz + bmi[12];
    out[i * 3 + 1] = bmi[1] * ox + bmi[5] * oy + bmi[9] * oz + bmi[13];
    out[i * 3 + 2] = bmi[2] * ox + bmi[6] * oy + bmi[10] * oz + bmi[14];
    if (!Number.isFinite(out[i * 3] + out[i * 3 + 1] + out[i * 3 + 2]))
      throw Error(`skinning: non-finite skinned vertex ${i}`);
  }
  return out;
}

// Build a THREE.SkinnedMesh from plain data — the reference oracle for tests:
// geometry (position/skinIndex/skinWeight BufferAttributes), bone world
// matrices via a live hierarchy, skeleton with inverse binds, bound with the
// given bind matrix pair semantics (mesh node at `meshWorld`).
export function buildOracleSkinnedMesh({ positions, joints, weights, boneWorld, ibm, meshWorld }) {
  const geo = new T3.BufferGeometry();
  geo.setAttribute('position', new T3.Float32BufferAttribute(positions, 3));
  geo.setAttribute('skinIndex', new T3.Uint16BufferAttribute(joints, 4));
  geo.setAttribute('skinWeight', new T3.Float32BufferAttribute(weights, 4));
  const bones = boneWorld.map(() => new T3.Bone());
  const root = new T3.Group();
  root.add(...bones);
  const skeleton = new T3.Skeleton(bones, ibm);
  const mesh = new T3.SkinnedMesh(geo, new T3.MeshBasicMaterial());
  mesh.add(root);
  mesh.bind(skeleton, meshWorld);
  // pose the bones to the given world matrices (mesh node carries meshWorld)
  mesh.matrixAutoUpdate = false;
  if (meshWorld) { mesh.matrix.copy(meshWorld); mesh.matrix.decompose(mesh.position, mesh.quaternion, mesh.scale); }
  const _q = new T3.Quaternion(), _p = new T3.Vector3(), _s = new T3.Vector3();
  for (let i = 0; i < bones.length; i++) {
    boneWorld[i].decompose(_p, _q, _s);
    bones[i].position.copy(_p);
    bones[i].quaternion.copy(_q);
    bones[i].scale.copy(_s);
    if (i > 0) bones[0].add(bones[i]); // flat under bone 0: worlds are set explicitly below
  }
  // three recomputes matrixWorld from the hierarchy — force our exact worlds:
  // make every bone a direct child of the mesh with local = world (mesh at
  // meshWorld identity-frame relative), then correct matrixWorld by hand.
  root.clear();
  for (const b of bones) mesh.add(b);
  mesh.updateMatrixWorld(true);
  for (let i = 0; i < bones.length; i++) bones[i].matrixWorld.copy(boneWorld[i]);
  return { mesh, bones, skeleton };
}
