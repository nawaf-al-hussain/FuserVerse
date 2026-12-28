// FV-48 — the independent CPU skinning harness: known-answer fixtures.
//
// Established the hard way this session: the first harness's mesh comparison
// compared two zero-filled arrays ("0.0 error") because a gltf-transform
// Accessor exposes getCount()/getArray(), not .count/.getX, so the skinning
// loop never ran — and the invalid Matrix4.add call it contained was never
// reached (three r180's Matrix4 has no .add). These tests make every part of
// that failure mode fail loudly:
//   - every skinning result is checked against a hand-computed known answer,
//     not against another run of the same code;
//   - the reference oracle is three's own SkinnedMesh.applyBoneTransform;
//   - degenerate inputs (missing arrays, out-of-range joints, all-zero
//     weights, corrupted inverse binds) throw or are detected by error.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T3 from 'three'
import { skinPoint, skinMesh, buildOracleSkinnedMesh } from '../scripts/fv48_skinning.mjs'

const I = () => new T3.Matrix4()
const T = (x, y, z) => new T3.Matrix4().makeTranslation(x, y, z)
const Rz = (deg) => new T3.Matrix4().makeRotationZ(deg * Math.PI / 180)

test('identity pose restores the original mesh vertices', () => {
  const boneWorld = [T(0, 1, 0)]
  const ibm = [T(0, 1, 0).invert()]
  const bind = I(), bindInv = I()
  const v = new T3.Vector3(0.3, -0.2, 0.7)
  const out = skinPoint(boneWorld, ibm, bind, bindInv, [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(out.distanceTo(v) < 1e-9, `identity pose must restore ${v.toArray()}, got ${out.toArray()}`)
})

test('single-bone rotation deforms the expected vertices (hand-computed)', () => {
  // pivot at (0,1,0), 90° CCW about Z: v0=(0,0,0) → pivot-relative (0,-1,0)
  // rotates to (1,0,0) → world (1,1,0)
  const boneWorld = [T(0, 1, 0).multiply(Rz(90))]
  const ibm = [T(0, 1, 0).invert()]
  const out = skinPoint(boneWorld, ibm, I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], new T3.Vector3(0, 0, 0))
  assert.ok(out.distanceTo(new T3.Vector3(1, 1, 0)) < 1e-9, `rotation: got ${out.toArray()}`)
  // and a second vertex on the other side of the pivot: (0,2,0) → (−1,1,0)
  const out2 = skinPoint(boneWorld, ibm, I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], new T3.Vector3(0, 2, 0))
  assert.ok(out2.distanceTo(new T3.Vector3(-1, 1, 0)) < 1e-9, `rotation2: got ${out2.toArray()}`)
})

test('single-bone translation produces the expected displacement', () => {
  const boneWorld = [T(0.5, 1, 0)]
  const ibm = [T(0, 1, 0).invert()]
  const v = new T3.Vector3(1, 2, 3)
  const out = skinPoint(boneWorld, ibm, I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(out.distanceTo(new T3.Vector3(1.5, 2, 3)) < 1e-9, `translation: got ${out.toArray()}`)
})

test('multiple influences produce the correct weighted result (linear blend)', () => {
  // bone0: +30° about Z at pivot (0,1,0); bone1: −30°; vertex w=(0.5,0.5,0,0)
  const B0 = T(0, 1, 0).multiply(Rz(30))
  const B1 = T(0, 1, 0).multiply(Rz(-30))
  const I0 = T(0, 1, 0).invert()
  const v = new T3.Vector3(0.4, 0, 0.1)
  // expected = 0.5·(B0·I0·v) + 0.5·(B1·I0·v), bind pair = identity
  const e1 = v.clone().applyMatrix4(I0).applyMatrix4(B0)
  const e2 = v.clone().applyMatrix4(I0).applyMatrix4(B1)
  const expected = e1.multiplyScalar(0.5).add(e2.multiplyScalar(0.5))
  const out = skinPoint([B0, B1], [I0, I0.clone()], I(), I(), [0, 1, 0, 0], [0.5, 0.5, 0, 0], v)
  assert.ok(out.distanceTo(expected) < 1e-9, `blend: got ${out.toArray()}, want ${expected.toArray()}`)
})

test('inverse-bind restoration returns the rest geometry (moved bone, correct IBM)', () => {
  const boneWorld = [T(2, 3, 4).multiply(Rz(45)).multiply(new T3.Matrix4().makeRotationY(30))]
  const ibm = [boneWorld[0].clone().invert()] // IBM matches the CURRENT world — P = I
  const v = new T3.Vector3(-0.7, 1.1, 2.2)
  const out = skinPoint(boneWorld, ibm, I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(out.distanceTo(v) < 1e-9, `restoration: got ${out.toArray()}`)
})

test('deliberately corrupted inverse bind is detected (never a silent zero)', () => {
  const boneWorld = [T(0, 1, 0).multiply(Rz(90))]
  const v = new T3.Vector3(0.3, -0.2, 0.7)
  // the CORRECT answer first: proper inverse bind reproduces rigid-restoration
  const goodIbm = boneWorld[0].clone().invert() // P = I → v unchanged
  const good = skinPoint(boneWorld, [goodIbm], I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(good.distanceTo(v) < 1e-9, `correct IBM must restore v: got ${good.toArray()}`)
  // corruption 1: IBM = boneWorld (should be its inverse) — must displace
  const bad1 = skinPoint(boneWorld, [boneWorld[0].clone()], I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(bad1.distanceTo(good) > 0.5, `corrupted IBM must displace measurably: ${bad1.toArray()}`)
  // corruption 2: IBM = identity (bind lost entirely) — must differ from correct
  const bad2 = skinPoint(boneWorld, [I()], I(), I(), [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(bad2.distanceTo(good) > 0.5, `identity IBM must not pass as rest: ${bad2.toArray()}`)
})

test('missing bone indices fail explicitly', () => {
  const boneWorld = [I()], ibm = [I()]
  assert.throws(
    () => skinPoint(boneWorld, ibm, I(), I(), [7, 0, 0, 0], [1, 0, 0, 0], new T3.Vector3(1, 1, 1)),
    /out of range/,
  )
  const joints = new Uint16Array([5, 0, 0, 0, 5, 0, 0, 0])
  const weights = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0])
  const pos = new Float32Array([1, 1, 1, 1, 1, 1])
  assert.throws(
    () => skinMesh(I(), I(), boneWorld, ibm, joints, weights, pos, new Float32Array(6)),
    /out of range/,
  )
})

test('zero-weight vertices: unused slots skipped; all-zero weights refuse silently collapsing', () => {
  const boneWorld = [T(0.5, 1, 0), T(0, 2, 0)]
  const ibm = [T(0, 1, 0).invert(), T(0, 2, 0).invert()]
  // slots 1..3 carry zero weight — the result must equal the bone-0 answer
  const out = skinPoint(boneWorld, ibm, I(), I(), [0, 1, 1, 1], [1, 0, 0, 0], new T3.Vector3(1, 2, 3))
  assert.ok(out.distanceTo(new T3.Vector3(1.5, 2, 3)) < 1e-9, `zero slots: got ${out.toArray()}`)
  // all-zero weights must throw — the silent-zero failure mode is forbidden
  assert.throws(
    () => skinPoint(boneWorld, ibm, I(), I(), [0, 1, 0, 1], [0, 0, 0, 0], new T3.Vector3(1, 1, 1)),
    /no positive joint weight/,
  )
  assert.throws(
    () => skinMesh(I(), I(), boneWorld, ibm,
      new Uint16Array([0, 0, 0, 0]), new Float32Array([0, 0, 0, 0]),
      new Float32Array([1, 1, 1]), new Float32Array(3)),
    /no positive joint weight/,
  )
})

test('non-affine / missing inputs fail loudly (no vacuous loops, no zero-fill success)', () => {
  const boneWorld = [I()], ibm = [I()]
  assert.throws(
    () => skinMesh(I(), I(), boneWorld, ibm, new Uint16Array([0, 0, 0, 0]), new Float32Array([1, 0, 0, 0]),
      new Float32Array([1, 1, 1, 9, 9, 9]), new Float32Array(6)), // 2 verts, weights for 1
  )
  // the first harness's exact failure mode: an "accessor" without count/array
  // must throw, never return a zero-filled success
  const bogusAccessor = {} // no getArray, no getCount, no array — .count undefined
  assert.throws(
    () => skinMesh(I(), I(), boneWorld, ibm, new Uint16Array([0, 0, 0, 0]), new Float32Array([1, 0, 0, 0]), bogusAccessor, new Float32Array(3)),
  )
})

test('bind-pair semantics: a scaled mesh node reproduces three.js exactly', () => {
  // mesh node with uniform scale 10 (the canonical suit's own node shape)
  const meshWorld = new T3.Matrix4().makeScale(10, 10, 10)
  const boneWorld = [T(0, 1, 0).multiply(Rz(45))]
  const ibm = [T(0, 1, 0).invert()]
  const v = new T3.Vector3(0.1, 0, 0.05)
  const P = boneWorld[0].clone().multiply(ibm[0])
  // three's applyBoneTransform returns the MESH-LOCAL skinned point:
  //   local = bindMatrixInverse · P · bindMatrix · v
  const expectedLocal = v.clone().applyMatrix4(meshWorld).applyMatrix4(P).applyMatrix4(meshWorld.clone().invert())
  const out = skinPoint(boneWorld, ibm, meshWorld, meshWorld.clone().invert(), [0, 0, 0, 0], [1, 0, 0, 0], v)
  assert.ok(out.distanceTo(expectedLocal) < 1e-9, `scaled bind local: got ${out.toArray()}, want ${expectedLocal.toArray()}`)
  // and the renderer's net world answer (modelMatrix applied after) is P · (M·v)
  const expectedWorld = v.clone().applyMatrix4(meshWorld).applyMatrix4(P)
  const world = out.clone().applyMatrix4(meshWorld)
  assert.ok(world.distanceTo(expectedWorld) < 1e-9, `scaled bind world: got ${world.toArray()}, want ${expectedWorld.toArray()}`)
})

test('reference oracle: matches THREE.SkinnedMesh.applyBoneTransform on rigid poses', () => {
  // three bones, arbitrary rigid transforms, 8 vertices with mixed weights
  const mkRigid = (tx, ty, tz, ax, ay, az) =>
    new T3.Matrix4().makeTranslation(tx, ty, tz)
      .multiply(new T3.Matrix4().makeRotationFromEuler(new T3.Euler(ax * Math.PI / 180, ay * Math.PI / 180, az * Math.PI / 180)))
  const boneWorld = [mkRigid(0, 1, 0, 10, 0, 0), mkRigid(0.2, 1.1, 0, 0, 40, 15), mkRigid(-0.1, 1.3, 0.3, 5, 0, -60)]
  const ibm = [new T3.Matrix4().makeTranslation(0, 1, 0).invert(),
    new T3.Matrix4().makeTranslation(0.2, 1.1, 0).invert(),
    new T3.Matrix4().makeTranslation(-0.1, 1.3, 0.3).invert()]
  const positions = []
  const joints = [], weights = []
  const comb = [
    [0, 1, 2], [0, 0, 0], [1, 2, 0], [2, 0, 1], [1, 1, 1], [0, 2, 2], [2, 2, 0], [0, 1, 0],
  ]
  const wcomb = [
    [0.5, 0.5, 0], [1, 0, 0], [0.3, 0.4, 0.3], [0.8, 0.1, 0.1], [1, 0, 0], [0.2, 0.2, 0.6], [0.34, 0.33, 0.33], [0.9, 0.05, 0.05],
  ]
  for (let i = 0; i < 8; i++) {
    positions.push((i * 0.173) % 0.5 - 0.2, (i * 0.091) % 0.4, (i * 0.211) % 0.3 - 0.1)
    joints.push(...comb[i], comb[i][0])
    weights.push(...wcomb[i], 0)
  }
  const meshWorld = I()
  const oracle = buildOracleSkinnedMesh({ positions, joints, weights, boneWorld, ibm, meshWorld })
  oracle.mesh.updateMatrixWorld(true)
  const v = new T3.Vector3(), mine = new T3.Vector3()
  let worst = 0
  for (let i = 0; i < 8; i++) {
    // three's applyBoneTransform skins the PASSED-IN vector (the caller loads
    // the geometry position first) and reads joints/weights from the geometry.
    v.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
    oracle.mesh.applyBoneTransform(i, v)
    const jj = [joints[i * 4], joints[i * 4 + 1], joints[i * 4 + 2], joints[i * 4 + 3]]
    const ww = [weights[i * 4], weights[i * 4 + 1], weights[i * 4 + 2], weights[i * 4 + 3]]
    // skinPoint RETURNS the skinned vector (it does not mutate its input)
    mine.copy(skinPoint(boneWorld, ibm, meshWorld, meshWorld.clone().invert(), jj, ww,
      new T3.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])))
    worst = Math.max(worst, v.distanceTo(mine))
  }
  // 1e-6: the Float32 geometry-attribute round-trip inside three's oracle
  // (measured 3e-8 on rigid poses — far below any deformation tolerance)
  assert.ok(worst < 1e-6, `oracle mismatch: worst ${worst.toExponential(3)}`)
  // and the mesh loop matches the oracle on the same fixture
  const out = new Float32Array(8 * 3)
  skinMesh(meshWorld, meshWorld.clone().invert(), boneWorld, ibm, joints, weights, positions, out)
  worst = 0
  for (let i = 0; i < 8; i++) {
    v.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])
    oracle.mesh.applyBoneTransform(i, v)
    worst = Math.max(worst, Math.abs(v.x - out[i * 3]) + Math.abs(v.y - out[i * 3 + 1]) + Math.abs(v.z - out[i * 3 + 2]))
  }
  assert.ok(worst < 1e-6, `oracle mesh-loop mismatch: worst ${worst.toExponential(3)}`)
})
