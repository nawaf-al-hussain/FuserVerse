// fv48_layout_rig.mjs — FV-48 shared module: the engine layout skeleton built
// from the Fuser bind (the spider-native.mjs construction, with this repo's
// legitimate rig-layout tree), the Fuser→layout joint map, and the pure math
// the retarget bake and the validation harness share (track evaluation,
// skeleton composition, skinning). DOM-free, mixer-free — deterministic.
import * as T3 from 'three';
import { tree, names as layoutNames } from '../src/crowd/rig-layout.js';

// mixamorig joint -> layout joint (complete over the GLB's 40 skin joints).
export const MAP = {
  'mixamorig:Hips': 'hip', 'mixamorig:Spine': 'spine_01', 'mixamorig:Spine1': 'spine_02',
  'mixamorig:Spine2': 'spine_03', 'mixamorig:Neck': 'neck', 'mixamorig:Head': 'head',
};
for (const [side, C] of [['l', 'Left'], ['r', 'Right']]) {
  MAP[`mixamorig:${C}Shoulder`] = `shoulder_${side}`;
  MAP[`mixamorig:${C}Arm`] = `upperarm_${side}`;
  MAP[`mixamorig:${C}ForeArm`] = `lowerarm_${side}`;
  MAP[`mixamorig:${C}Hand`] = `hand_${side}`;
  MAP[`mixamorig:${C}UpLeg`] = `upperleg_${side}`;
  MAP[`mixamorig:${C}Leg`] = `lowerleg_${side}`;
  MAP[`mixamorig:${C}Foot`] = `foot_${side}`;
  MAP[`mixamorig:${C}ToeBase`] = `ball_${side}`;
  for (const [fam, i] of [['Thumb', 'thumb'], ['Index', 'index'], ['Ring', 'ring']])
    for (let k = 1; k <= 3; k++) MAP[`mixamorig:${C}Hand${fam}${k}`] = `${i}_0${k}_${side}`;
}

// Synthesized layout bones (no Fuser source): stay at rest, riding parents.
const LAYOUT_SYNTH = {
  head_end: 'head', jaw: 'head', jaw_end: 'head', eye: 'head', eye_end: 'head',
  mouth: 'head', eyelid: 'head', eyelid_end: 'head', eyebrow: 'head',
  upperarm_twist: 'arm', lowerarm_twist: 'arm', lowerleg_twist: 'calf',
  upperleg_twist: 'calf', foot_end: 'foot',
};
const fingerRe = /^(thumb|index|middle|ring|pinky)(_\d\d?|_end)?$/;

// Build the layout skeleton with the Fuser bind's mapped world positions and
// tree-offset synthesized bones (spider-native.mjs lines 92–138, verbatim math).
// `fuserWorldPos(name)` -> THREE.Vector3 of a Fuser bind joint.
// Returns {order, parent, restWorld, restLocal} — rest rotations identity.
export function buildLayoutSkeleton(fuserWorldPos) {
  const lenF = (a, b) => fuserWorldPos(a).distanceTo(fuserWorldPos(b));
  const scale = {
    hand: lenF('mixamorig:LeftHand', 'mixamorig:LeftForeArm') / .25,
    arm: lenF('mixamorig:LeftArm', 'mixamorig:LeftShoulder') / .13,
    calf: lenF('mixamorig:LeftLeg', 'mixamorig:LeftUpLeg') / .42,
    foot: lenF('mixamorig:LeftToeBase', 'mixamorig:LeftFoot') / Math.hypot(.06, .13),
    head: lenF('mixamorig:Head', 'mixamorig:Neck') / .08,
  };
  for (const [k, v] of Object.entries(scale))
    if (!(v > .3 && v < 3)) throw Error('Implausible proportion ' + k + ': ' + v.toFixed(2));
  const world = {};
  for (const name of layoutNames) {
    const [parent, x, y, z] = tree[name];
    const side = name.endsWith('_l') ? 'l' : name.endsWith('_r') ? 'r' : null;
    const base = side ? name.slice(0, name.length - 2) : name;
    const mapped = Object.values(MAP).includes(name)
      ? Object.keys(MAP).find((k) => MAP[k] === name) : null;
    if (mapped) world[name] = fuserWorldPos(mapped);
    else if (base === 'root') world[name] = new T3.Vector3(0, 0, 0);
    else {
      const key = LAYOUT_SYNTH[base] ?? (fingerRe.test(base) ? 'hand' : undefined);
      if (key === undefined) throw Error('No scale for ' + name);
      world[name] = world[parent].clone().add(new T3.Vector3(x, y, z).multiplyScalar(scale[key]));
    }
  }
  const local = {};
  for (const name of layoutNames) {
    const [parent] = tree[name];
    local[name] = world[name].clone();
    if (parent) local[name].sub(world[parent]);
  }
  const parent = Object.fromEntries(layoutNames.map((n) => [n, tree[n][0]]));
  const depth = (n) => { let d = 0, c = n; while (parent[c]) { c = parent[c]; d++; } return d; };
  const order = [...layoutNames].sort((a, b) => depth(a) - depth(b));
  return { order, parent, restWorld: world, restLocal: local, scale };
}

// ---------- track evaluation (pure; mirrors the GLB sampler semantics) ----------
// CUBICSPLINE: output = 3 elements per key (in-tangent, value, out-tangent).
// Hermite on components; quaternions normalized after (three's own
// QuaternionCubicSplineInterpolant does exactly this).
const h0 = (f) => 2 * f * f * f - 3 * f * f + 1;
const h1 = (f) => f * f * f - 2 * f * f + f;
const h2 = (f) => -2 * f * f * f + 3 * f * f;
const h3 = (f) => f * f * f - f * f;

export function evalScalar(times, raw, interpolation, t) {
  if (!times || !times.length) throw Error('evalScalar: empty track');
  const stride = interpolation === 'CUBICSPLINE' ? 3 : 1;
  const n = times.length;
  if (t <= times[0]) return raw[(interpolation === 'CUBICSPLINE' ? 1 : 0)];
  if (t >= times[n - 1]) return raw[((n - 1) * stride + (interpolation === 'CUBICSPLINE' ? 1 : 0))];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
  const t1 = times[lo], t2 = times[hi];
  const f = t2 > t1 ? (t - t1) / (t2 - t1) : 0;
  if (interpolation === 'CUBICSPLINE') {
    // key block: [in-tangent, value, out-tangent]; Hermite uses
    // p0 + out(lo), p1 = value(hi), d1 = in(hi)
    const v1 = raw[lo * stride + 1], m1 = raw[lo * stride + 2];
    const v2 = raw[hi * stride + 1], m2 = raw[hi * stride];
    return h0(f) * v1 + h1(f) * (t2 - t1) * m1 + h2(f) * v2 + h3(f) * (t2 - t1) * m2;
  }
  const v1 = raw[lo], v2 = raw[hi];
  return v1 * (1 - f) + v2 * f;
}

export function evalVec3(times, raw, interpolation, t, out = new T3.Vector3()) {
  if (!times || !times.length) throw Error('evalVec3: empty track');
  const stride = interpolation === 'CUBICSPLINE' ? 3 : 1;
  const n = times.length;
  const base = (i) => (i * stride + (interpolation === 'CUBICSPLINE' ? 1 : 0)) * 3;
  if (t <= times[0]) return out.set(raw[base(0)], raw[base(0) + 1], raw[base(0) + 2]);
  if (t >= times[n - 1]) return out.set(raw[base(n - 1)], raw[base(n - 1) + 1], raw[base(n - 1) + 2]);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
  const t1 = times[lo], t2 = times[hi];
  const f = t2 > t1 ? (t - t1) / (t2 - t1) : 0;
  if (interpolation === 'CUBICSPLINE') {
    for (let c = 0; c < 3; c++) {
      // key block of 9 floats: [in(3), val(3), out(3)]; Hermite uses
      // val(lo), out(lo), val(hi), in(hi)
      const o = lo * stride * 3, e = hi * stride * 3;
      const v1 = raw[o + 3 + c], m1 = raw[o + 6 + c];
      const v2 = raw[e + 3 + c], m2 = raw[e + c];
      out.setComponent(c, h0(f) * v1 + h1(f) * (t2 - t1) * m1 + h2(f) * v2 + h3(f) * (t2 - t1) * m2);
    }
    return out;
  }
  for (let c = 0; c < 3; c++) out.setComponent(c, raw[lo * 3 + c] * (1 - f) + raw[hi * 3 + c] * f);
  return out;
}

export function evalQuat(times, raw, interpolation, t, out = new T3.Quaternion()) {
  if (!times || !times.length) throw Error('evalQuat: empty track');
  const stride = interpolation === 'CUBICSPLINE' ? 3 : 1;
  const n = times.length;
  const base = (i) => (i * stride + (interpolation === 'CUBICSPLINE' ? 1 : 0)) * 4;
  if (t <= times[0]) return out.set(raw[base(0)], raw[base(0) + 1], raw[base(0) + 2], raw[base(0) + 3]);
  if (t >= times[n - 1]) return out.set(raw[base(n - 1)], raw[base(n - 1) + 1], raw[base(n - 1) + 2], raw[base(n - 1) + 3]);
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
  const t1 = times[lo], t2 = times[hi];
  const f = t2 > t1 ? (t - t1) / (t2 - t1) : 0;
  if (interpolation === 'CUBICSPLINE') {
    // key block of 12 floats: [in(4), val(4), out(4)]; Hermite components,
    // then normalize (three's own GLTFCubicSplineQuaternionInterpolant path)
    const o = lo * stride * 4, e = hi * stride * 4;
    const a = new T3.Quaternion();
    for (let c = 0; c < 4; c++) {
      const v1 = raw[o + 4 + c], m1 = raw[o + 8 + c];
      const v2 = raw[e + 4 + c], m2 = raw[e + c];
      a.setComponent(c, h0(f) * v1 + h1(f) * (t2 - t1) * m1 + h2(f) * v2 + h3(f) * (t2 - t1) * m2);
    }
    return out.copy(a).normalize();
  }
  const a = new T3.Quaternion(raw[lo * 4], raw[lo * 4 + 1], raw[lo * 4 + 2], raw[lo * 4 + 3]);
  const b = new T3.Quaternion(raw[hi * 4], raw[hi * 4 + 1], raw[hi * 4 + 2], raw[hi * 4 + 3]);
  return out.copy(a).slerp(b, f);
}

// ---------- skeleton composition (rest + animated locals -> worlds) ----------
// nodes: {name -> {parent, restT:[...], restQ:[...], restS:[...]}}
// locals: {name -> {t:Vector3|null, q:Quaternion|null}} (null = rest)
export function composeWorlds(nodes, order, locals) {
  const world = {};
  for (const name of order) {
    const n = nodes[name];
    const l = locals.get(name);
    const t = l && l.t ? l.t : new T3.Vector3().fromArray(n.restT);
    const q = l && l.q ? l.q : new T3.Quaternion().fromArray(n.restQ);
    const s = new T3.Vector3().fromArray(n.restS);
    const m = new T3.Matrix4().compose(t, q, s);
    world[name] = n.parent && world[n.parent] ? world[n.parent].clone().multiply(m) : m;
  }
  return world;
}

// ---------- skinning (glTF 2.0: meshNode.world * Σ w·(bone·IBM) * v) ----------
export function skinVertices(meshNodeMatrix, boneWorld, ibm, skinIndex, skinWeight, positions, out) {
  const v = new T3.Vector3(), sum = new T3.Matrix4(), m = new T3.Matrix4();
  for (let i = 0; i < positions.count; i++) {
    sum.identity();
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.array[i * 4 + k];
      if (w <= 0) continue;
      const j = skinIndex.array[i * 4 + k];
      m.copy(boneWorld[j]).multiply(ibm[j]).multiplyScalar(w);
      sum.add(m);
    }
    v.fromBufferAttribute(positions, i).applyMatrix4(sum).applyMatrix4(meshNodeMatrix);
    out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
  }
  return out;
}
