// fv48_retarget_bake.mjs — FV-48 §4.3/§4.4: the Fuser→native-layout retarget
// proof of concept, offline, following the foundation's own bake precedent
// (scripts/spider-native.mjs: sample at 30 Hz, compose the source world pose,
// express bind-relative deltas, identity at rest, hips carry the root path).
//
// The proof is MEASURED, not asserted: for each clip the harness skins the
// canonical suit mesh twice — (a) on the source Fuser rig driven by the
// canonical clip, (b) on the engine layout skeleton driven by the retargeted
// bank — and compares world-space vertex positions, bone orientations, joint
// positions, foot contact and hand placement at grid and irregular timestamps.
// Two bake variants are measured against the source:
//   correct      local[bn](t) = accumulated(parent)⁻¹ × worldDelta[bn](t)
//                (the standard bind-delta pull-back; identity at rest)
//   spiderNative local[bn](t) = worldDelta[bn](t)  (the shipped pack's formula)
// The harness decides from the deformation error.
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import * as T3 from 'three';
import {
  MAP, buildLayoutSkeleton, composeWorlds, evalVec3, evalQuat,
} from './fv48_layout_rig.mjs';
import { skinMesh } from './fv48_skinning.mjs';

const GLB = 'assets/spiderman-animations.glb';
export const CLIPS = ['Idle', 'Walk', 'Jump_High', 'Fall_Back', 'Swing6', 'CombatRun'];
const BAKE_HZ = 30;

const io = new NodeIO();
const doc = await io.read(GLB);
const root = doc.getRoot();

// ---------- Fuser skeleton structure ----------
const scene = root.listScenes()[0];
const fuserParent = {};
const restOf = {};
(function walk(n) {
  for (const c of n.listChildren()) {
    const name = c.getName();
    if (name) {
      fuserParent[name] = n.getName() || null;
      restOf[name] = {
        parent: fuserParent[name],
        restT: c.getTranslation(), restQ: c.getRotation(), restS: c.getScale(),
      };
    }
    walk(c);
  }
})(scene);
const depthOf = (n) => { let d = 0, c = n; while (fuserParent[c]) { c = fuserParent[c]; d++; } return d; };
const fuserOrder = Object.keys(restOf).sort((a, b) => depthOf(a) - depthOf(b));

const wposCache = {};
const fuserWorldPos = (name) => {
  if (wposCache[name]) return wposCache[name].clone();
  const worlds = composeWorlds(restOf, fuserOrder, new Map());
  for (const [k, m] of Object.entries(worlds)) wposCache[k] = new T3.Vector3().setFromMatrixPosition(m);
  return wposCache[name].clone();
};

// ---------- layout skeleton ----------
const layout = buildLayoutSkeleton(fuserWorldPos);
const layoutNodes = {};
for (const name of layout.order) {
  layoutNodes[name] = {
    parent: layout.parent[name],
    restT: layout.restLocal[name].toArray(),
    restQ: [0, 0, 0, 1],
    restS: [1, 1, 1],
  };
}
const layoutBySource = {}; // source joint name -> layout bone name
for (const [k, v] of Object.entries(MAP)) layoutBySource[k] = v;
const mappedSources = new Set(Object.keys(MAP));

// ---------- mesh data (the canonical suit mesh) ----------
const mesh = root.listMeshes().find((m) => m.getName() === 'Spider Fuser');
if (!mesh) throw Error('No "Spider Fuser" suit mesh in the GLB');
const prim = mesh.listPrimitives()[0];
const posAcc = prim.getAttribute('POSITION');
const idxAcc = prim.getAttribute('JOINTS_0');
const wtAcc = prim.getAttribute('WEIGHTS_0');
// mesh node matrix (the "Spider Fuser" node carries scale 10)
const meshNode = root.listNodes().find((n) => n.getMesh() === mesh);
const skin = meshNode.getSkin();
if (!skin) throw Error('Suit mesh node carries no skin');
const skinJoints = skin.listJoints().map((j) => j.getName());
const ibmRaw = skin.getInverseBindMatrices().getArray();
const srcIbm = skinJoints.map((_, i) => new T3.Matrix4().fromArray(ibmRaw, i * 16));
const meshNodeMatrix = new T3.Matrix4().compose(
  new T3.Vector3().fromArray(meshNode.getTranslation()),
  new T3.Quaternion().fromArray(meshNode.getRotation()),
  new T3.Vector3().fromArray(meshNode.getScale()),
);

// new joint order = layout order; new IBMs from the layout bind worlds
const layoutOrderIndex = new Map(layout.order.map((n, i) => [n, i]));
// Layout bind worlds (identity rotations, translation chains) — the retarget
// target's own bind frame.
const layoutBindWorld = layout.order.map((name) => {
  const chain = [];
  let cur = name;
  while (cur) { chain.unshift(cur); cur = layout.parent[cur]; }
  const m = new T3.Matrix4().identity();
  for (const c of chain) m.multiply(new T3.Matrix4().makeTranslation(
    layout.restLocal[c].x, layout.restLocal[c].y, layout.restLocal[c].z));
  return m;
});
// The file's bind convention, decoded (measured, not assumed):
// three's GLTFLoader binds with an IDENTITY bind matrix, so the net skin
// transform for the canonical GLB is  Σ(t) = B(t)·IBM_file = D(t)·C_joint,
// with D(t) = B(t)·B(0)⁻¹ the world rotation delta of the joint node and
// C_joint = B(0)·IBM_file a per-joint CONSTANT. C encodes the exporter's
// bind space (a Z-up, ×10-scaled export frame — measured: IBM_file·B(0)
// carries the rig offset transposed and scaled). The retarget preserves
// that convention exactly: the layout skin must produce D(t)·C too, so
//   IBM_layout[bn] = B_layout0(bn)⁻¹ · C_joint(source(bn))
// which makes Σ_layout(t) = B_layout(t)·IBM_layout = D(t)·C_joint — identical
// to the source's effective skin transform at every timestamp, bind included.
const srcBindWorld = Object.fromEntries(skinJoints.map((n) => [n, worldRestOf(n)]));
function worldRestOf(name) {
  // compose the Fuser rest world for one node (walk parents, cached)
  const chain = [];
  let cur = name;
  while (cur) { chain.unshift(cur); cur = fuserParent[cur]; }
  const m = new T3.Matrix4().identity();
  for (const c of chain) {
    const n = restOf[c];
    m.multiply(new T3.Matrix4().compose(
      new T3.Vector3().fromArray(n.restT),
      new T3.Quaternion().fromArray(n.restQ),
      new T3.Vector3().fromArray(n.restS)));
  }
  return m;
}
const C_joint = new Map(); // source joint name -> B(0)·IBM_file
const ibmRawAll = skin.getInverseBindMatrices().getArray();
skinJoints.forEach((name, i) => {
  const IBM = new T3.Matrix4().fromArray(ibmRawAll, i * 16);
  C_joint.set(name, srcBindWorld[name].clone().multiply(IBM));
});
export const layoutIbm = layout.order.map((name) => {
  const src = Object.keys(MAP).find((k) => MAP[k] === name);
  const B0inv = layoutBindWorld[layout.order.indexOf(name)].clone().invert();
  if (!src) return B0inv; // synthesized bone: no weights — convention irrelevant
  return B0inv.multiply(C_joint.get(src)); // D(t)·C — the source convention
});
// rebind: per-vertex accumulate weights onto the mapped layout joints
const rebindJoints = new Uint16Array(idxAcc.getCount() * 4);
const rebindWeights = new Float32Array(idxAcc.getCount() * 4);
{
  const comp = idxAcc.getElementSize();
  const oldIdx = idxAcc.getArray(), oldWt = wtAcc.getArray();
  for (let v = 0; v < idxAcc.getCount(); v++) {
    const acc = {};
    for (let k = 0; k < comp; k++) {
      const src = skinJoints[oldIdx[v * comp + k]];
      const dst = layoutBySource[src];
      if (!dst) throw Error('Unmapped skin joint: ' + src);
      acc[dst] = (acc[dst] ?? 0) + oldWt[v * comp + k];
    }
    const top = Object.entries(acc).sort((a, b) => b[1] - a[1]).slice(0, 4);
    let sum = 0; for (const [, w] of top) sum += w;
    for (let k = 0; k < 4; k++) {
      rebindJoints[v * 4 + k] = k < top.length ? layoutOrderIndex.get(top[k][0]) : 0;
      rebindWeights[v * 4 + k] = k < top.length ? top[k][1] / sum : 0;
    }
  }
}

// ---------- per-clip source channels ----------
function clipChannels(anim) {
  const ch = {};
  for (const c of anim.listChannels()) {
    const n = c.getTargetNode();
    if (!n) continue;
    const name = n.getName();
    const sm = c.getSampler();
    ch[name] ??= {};
    ch[name][c.getTargetPath()] = {
      times: sm.getInput().getArray(),
      values: sm.getOutput().getArray(),
      interp: sm.getInterpolation() || 'LINEAR',
    };
  }
  return ch;
}

function sourceLocals(ch, t) {
  const locals = new Map();
  for (const [name, props] of Object.entries(ch)) {
    const l = {};
    if (props.translation) l.t = evalVec3(props.translation.times, props.translation.values, props.translation.interp, t);
    if (props.rotation) l.q = evalQuat(props.rotation.times, props.rotation.values, props.rotation.interp, t);
    if (Object.keys(l).length) locals.set(name, l);
  }
  return locals;
}

// source bind-relative world rotation delta per mapped joint at time t
function sourceWorldDeltas(ch, t, worldRest) {
  const locals = sourceLocals(ch, t);
  const world = composeWorlds(restOf, fuserOrder, locals);
  const q = {};
  for (const src of mappedSources) {
    if (!world[src]) continue;
    q[src] = new T3.Quaternion().setFromRotationMatrix(world[src])
      .multiply(new T3.Quaternion().setFromRotationMatrix(worldRest[src]).invert());
  }
  // guard: bone scales must be unit for the rotation-delta read to be exact
  for (const src of mappedSources) {
    const s = new T3.Vector3().setFromMatrixScale(world[src]);
    if (Math.abs(s.x - 1) > 1e-4 || Math.abs(s.y - 1) > 1e-4 || Math.abs(s.z - 1) > 1e-4)
      throw Error(`Fuser bone ${src} carries animated scale ${s.toArray()} — rotation-delta read invalid`);
  }
  return { world, q };
}

// ---------- the bake ----------
// variant 'correct': local[bn] = accumulated(parent)⁻¹ × qW[bn]
// variant 'spiderNative': local[bn] = qW[bn]  (the shipped pack's formula)
function bakeClipAtRate(ch, dur, variant, hz) {
  if (!(dur > 0)) throw Error('Empty clip');
  const n = Math.max(2, Math.round(dur * hz));
  // fv-51: the grid carries the authored rig-path keys too. The FuserRig
  // translation is CUBICSPLINE in the source; a uniform resample alone
  // straddles its bends (measured: WallCrash's impact drifted 8.3 mm off the
  // authored path between 30 Hz keys, Swim 1.7 mm — the fv-51 harness run).
  // Authored keys are pinned exactly; between keys the LINEAR bank stays
  // inside the fv-48 harness's irregular-time band. Sorted, deduped.
  const rigGrid = ch['FuserRig']?.translation?.times;
  let times;
  if (rigGrid?.length) {
    const all = [];
    for (let i = 0; i <= n; i++) all.push(i * dur / n);
    for (const t of rigGrid) all.push(Math.min(dur, Math.max(0, t)));
    all.sort((a, b) => a - b);
    const merged = [];
    for (const t of all) if (!merged.length || t - merged[merged.length - 1] > 1e-6) merged.push(t);
    times = Float32Array.from(merged);
  } else {
    times = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) times[i] = i * dur / n;
  }
  // fv-51 chord refinement: subdivide any interval where the rig path's
  // curvature makes the LINEAR bank chord deviate from the authored curve —
  // exactly the deviation the fv-48 harness's hips-path check scores. The
  // refinement threshold (0.1 mm) sits well inside the harness's 0.5 mm band;
  // five passes bound the worst interval to ~1 ms.
  const rigTrackRef = ch['FuserRig']?.translation;
  if (rigTrackRef) {
    for (let pass = 0; pass < 5; pass++) {
      const out = [];
      let added = false;
      const cur = new T3.Vector3(), a = new T3.Vector3(), b = new T3.Vector3();
      for (let i = 0; i < times.length; i++) {
        out.push(times[i]);
        if (i + 1 === times.length) break;
        const t1 = times[i], t2 = times[i + 1];
        const mid = (t1 + t2) / 2;
        evalVec3(rigTrackRef.times, rigTrackRef.values, rigTrackRef.interp, mid, cur);
        evalVec3(rigTrackRef.times, rigTrackRef.values, rigTrackRef.interp, t1, a);
        evalVec3(rigTrackRef.times, rigTrackRef.values, rigTrackRef.interp, t2, b);
        a.lerp(b, 0.5);
        if (cur.distanceTo(a) > 1e-4) { out.push(mid); added = true; }
      }
      if (!added) break;
      times = Float32Array.from(out);
    }
  }
  const worldRest = composeWorlds(restOf, fuserOrder, new Map());
  const rots = {}, hipPos = new Float32Array(times.length * 3);
  const hipRest = layout.restWorld['hip'].clone();
  for (let i = 0; i < times.length; i++) {
    const { world, q } = sourceWorldDeltas(ch, times[i], worldRest);
    // hips path: FuserRig translation track, referenced to the node's REST
    // translation — NOT to the track's first key. The track's Y is absolute
    // body height (the pipeline never zeroes it at the first frame), so
    // rig(0) ≠ rig_rest in general (Idle starts 3.18 cm below rest); a
    // first-key reference would leave the whole layout body standing at the
    // rest height while the source body plays at its frame-0 height — a
    // constant full-body offset (measured 3.18 cm on Idle before this fix).
    const rigTrack = ch['FuserRig']?.translation;
    const rigNow = rigTrack ? evalVec3(rigTrack.times, rigTrack.values, rigTrack.interp, times[i]) : fuserWorldPos('FuserRig');
    const rigRest = new T3.Vector3().fromArray(restOf['FuserRig'].restT);
    const delta = rigNow.clone().sub(rigRest);
    hipPos[i * 3] = hipRest.x + delta.x;
    hipPos[i * 3 + 1] = hipRest.y + delta.y;
    hipPos[i * 3 + 2] = hipRest.z + delta.z;
    // layout locals, parents first. For mapped bones the accumulated world
    // delta IS the goal (the source's bind-relative world delta); the local is
    // the goal pulled back into the parent's animated frame. Synthesized bones
    // ride their parent rigidly (identity local, accumulated = parent's).
    const acc = {}; // layout bone -> accumulated world-rotation delta
    for (const bn of layout.order) {
      const src = Object.keys(MAP).find((k) => MAP[k] === bn);
      const parent = layout.parent[bn];
      const pw = parent ? acc[parent] : new T3.Quaternion();
      if (src) {
        acc[bn] = q[src].clone(); // the goal, by definition
        const local = variant === 'correct'
          ? pw.clone().invert().multiply(q[src])
          : q[src].clone();
        (rots[bn] ??= new Float32Array(times.length * 4));
        if (!Number.isFinite(local.x + local.y + local.z + local.w)) throw Error(`non-finite local at ${bn} t=${times[i]}`);
        local.toArray(rots[bn], i * 4);
      } else {
        acc[bn] = pw.clone(); // synthesized: rigid rider
      }
    }
  }
  // drop joints that never leave the bind (foundation convention). A pure
  // 180° flip stores xyz = 0 and would read as "unmoved" — compare the FULL
  // quaternion against identity, both signs.
  const used = {};
  for (const [bn, arr] of Object.entries(rots)) {
    let moved = false;
    for (let i = 0; i < arr.length; i += 4) {
      const dx = arr[i], dy = arr[i + 1], dz = arr[i + 2], dw = arr[i + 3];
      const dev = Math.min(
        Math.abs(dx) + Math.abs(dy) + Math.abs(dz) + Math.abs(dw - 1),
        Math.abs(dx) + Math.abs(dy) + Math.abs(dz) + Math.abs(dw + 1));
      if (dev > 1e-5) { moved = true; break; }
    }
    if (moved) used[bn] = arr;
  }
  return { dur, times, rots: used, pos: hipPos, variant, hz };
}

// Adaptive bake: sample at the foundation's 30 Hz, then double the rate while
// any consecutive key pair still steps more than MAX_KEY_STEP (a fast clip's
// authored snap must survive the resample — CombatRun's lower leg steps 49° at
// 30 Hz; 60 Hz halves it into the honest motion band). Capped at 4× the
// foundation rate — beyond that the clip itself is discontinuous and the
// harness's interpolation check must flag it, not hide it.
const MAX_KEY_STEP = 25; // degrees between consecutive banked keys
export function bakeClip(ch, dur, variant = 'correct') {
  let baked = bakeClipAtRate(ch, dur, variant, BAKE_HZ);
  // fv-51: the cap is 8× the foundation rate (240 Hz) — the fv-50 §6
  // convergence proof measured the mid-key deltas halving per doubling (O(h)),
  // and the full-library bake needs the headroom (Swim measured 2.35°
  // irregular / BaseCombo_Enemy_Hit01 0.264° grid at the 120 Hz cap).
  for (let mult = 2; mult <= 8; mult *= 2) {
    const step = maxKeyStepDeg(baked);
    if (step <= MAX_KEY_STEP) break;
    baked = bakeClipAtRate(ch, dur, variant, BAKE_HZ * mult);
  }
  return baked;
}

function maxKeyStepDeg(baked) {
  let worst = 0;
  for (const arr of Object.values(baked.rots)) {
    for (let i = 1; i < baked.times.length; i++) {
      const a = new T3.Quaternion(arr[(i - 1) * 4], arr[(i - 1) * 4 + 1], arr[(i - 1) * 4 + 2], arr[(i - 1) * 4 + 3]);
      const b = new T3.Quaternion(arr[i * 4], arr[i * 4 + 1], arr[i * 4 + 2], arr[i * 4 + 3]);
      worst = Math.max(worst, 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180 / Math.PI);
    }
  }
  return worst;
}

// ---------- evaluation of a baked bank (LINEAR/slerp) ----------
function evalBaked(baked, t) {
  const { times, rots, pos } = baked;
  const n = times.length;
  const locals = new Map();
  let lo = 0, hi = n - 1;
  if (t <= times[0]) { lo = 0; hi = 0; }
  else if (t >= times[n - 1]) { lo = n - 1; hi = n - 1; }
  else {
    lo = 0; hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m; }
  }
  const f = hi > lo ? (t - times[lo]) / (times[hi] - times[lo]) : 0;
  for (const [bn, arr] of Object.entries(rots)) {
    const a = new T3.Quaternion(arr[lo * 4], arr[lo * 4 + 1], arr[lo * 4 + 2], arr[lo * 4 + 3]);
    const b = new T3.Quaternion(arr[hi * 4], arr[hi * 4 + 1], arr[hi * 4 + 2], arr[hi * 4 + 3]);
    locals.set(bn, { q: a.slerp(b, f) });
  }
  const p0 = new T3.Vector3(pos[lo * 3], pos[lo * 3 + 1], pos[lo * 3 + 2]);
  const p1 = new T3.Vector3(pos[hi * 3], pos[hi * 3 + 1], pos[hi * 3 + 2]);
  // MERGE the hip's position into its existing entry — overwriting the entry
  // would silently drop the hip's baked ROTATION (the first harness did
  // exactly that and lost the whole body's hip-frame delta downstream).
  const hipEntry = locals.get('hip') ?? {};
  hipEntry.t = p0.lerp(p1, f);
  locals.set('hip', hipEntry);
  return locals;
}

// ---------- skinning helpers ----------
function layoutBoneWorlds(locals) {
  const worlds = composeWorlds(layoutNodes, layout.order, locals);
  return layout.order.map((n) => worlds[n]);
}
function sourceBoneWorlds(locals) {
  const worlds = composeWorlds(restOf, fuserOrder, locals);
  return skinJoints.map((n) => worlds[n]);
}

// ---------- the validation harness ----------
const IRREGULAR = [0.0371, 0.1132, 0.2549, 0.4183, 0.5019, 0.6771, 0.8417, 0.9234]; // non-uniform fractions

export async function bakeAndValidate(clipNames = CLIPS, variant = 'correct') {
  const worldRest = composeWorlds(restOf, fuserOrder, new Map());
  const results = {};
  for (const name of clipNames) {
    const anim = root.listAnimations().find((a) => a.getName() === name);
    if (!anim) throw Error('No GLB animation ' + name);
    const ch = clipChannels(anim);
    // RootQ policy: character clips must not carry a rig rotation track
    if (ch['FuserRig']?.rotation) {
      throw Error(`${name}: FuserRig carries a rotation track — root orientation is withheld by policy (GAMEPLAY-SPEC rule 5); refuse to bake it silently`);
    }
    const dur = Math.max(0, ...Object.values(ch).flatMap((p) =>
      Object.values(p).map((tr) => tr.times[tr.times.length - 1])));
    const baked = bakeClip(ch, dur, variant);
    const report = { clip: name, duration: +dur.toFixed(4), gridSamples: baked.times.length, variant, checks: {}, failures: [] };
    const ok = (label, value, tol) => {
      report.checks[label] = { value: +value.toFixed(6), tolerance: tol };
      if (!(value <= tol)) report.failures.push(`${label}=${value.toFixed(6)} > tol ${tol}`);
    };

    // sample timestamps: EXACT 30 Hz bake-grid keys (tight tolerances — the
    // bake reproduces these verbatim) + irregular fractions (loose tolerances
    // — the 30 Hz resample between keys is the only error source there).
    // Fractions like dur/3 are NOT bake keys and must not be scored tight.
    const gk = (k) => baked.times[Math.max(0, Math.min(baked.times.length - 1, Math.round(k * (baked.times.length - 1))))];
    const gridT = [gk(0), gk(0.31), gk(0.5), gk(0.77), gk(1)];
    const irrT = IRREGULAR.slice(0, 6).map((f) => f * dur);

    // bind-pose exactness (rest identity → both rigs reproduce the bind):
    // the composed rest worlds must equal the rest translations element-wise
    {
      const locals = new Map();
      const lw = layoutBoneWorlds(locals);
      let worst = 0;
      for (let i = 0; i < layout.order.length; i++) {
        const n = layout.order[i];
        const p = new T3.Vector3().setFromMatrixPosition(lw[i]);
        worst = Math.max(worst, p.distanceTo(layout.restWorld[n]));
        const r = new T3.Quaternion().setFromRotationMatrix(lw[i]);
        worst = Math.max(worst, 2 * Math.asin(Math.min(1, Math.hypot(r.x, r.y, r.z))));
      }
      ok('bindPoseDeviation', worst, 1e-5);
    }

    // per-bone world-orientation + joint-position + segment-length checks
    let worstAngleGrid = 0, worstAngleIrr = 0, worstPosGrid = 0, worstPosIrr = 0, worstSeg = 0;
    let worstAngleGridAt = '', worstAngleIrrAt = '', worstPosGridAt = '';
    const perBone = new Map();
    for (const t of [...gridT, ...irrT]) {
      const { world: srcWorld, q } = sourceWorldDeltas(ch, t, worldRest);
      const locals = evalBaked(baked, t);
      const lw = layoutBoneWorlds(locals);
      const lq = new Map(layout.order.map((n, i) => [n, new T3.Quaternion().setFromRotationMatrix(lw[i])]));
      const lp = new Map(layout.order.map((n, i) => [n, new T3.Vector3().setFromMatrixPosition(lw[i])]));
      for (const [src, bn] of Object.entries(MAP)) {
        // world orientation: layout accumulated delta vs source world delta
        const goal = q[src];
        const accDelta = lq.get(bn).clone().multiply(
          new T3.Quaternion().setFromRotationMatrix(
            new T3.Matrix4().makeTranslation(layout.restWorld[bn].x, layout.restWorld[bn].y, layout.restWorld[bn].z)).invert());
        const ang = 2 * Math.acos(Math.min(1, Math.abs(goal.dot(accDelta)))) * 180 / Math.PI;
        perBone.set(bn, Math.max(perBone.get(bn) ?? 0, ang));
        if (process.env.FV48_DEBUG && ang > (parseFloat(process.env.FV48_DEBUG_MIN) || 30) && (bn === (process.env.FV48_DEBUG_BONE || bn)))
          console.log(`[dbg] ${name} t=${t.toFixed(4)} ${bn} (${src}) ang=${ang.toFixed(2)}\n  goal     =[${[goal.x,goal.y,goal.z,goal.w].map(v=>+v.toFixed(4))}]\n  accDelta =[${[accDelta.x,accDelta.y,accDelta.z,accDelta.w].map(v=>+v.toFixed(4))}]\n  lq=${lq.get(bn).toArray().map(v=>+v.toFixed(4))}  bakedLocal?=${baked.rots[bn] ? 'yes' : 'DROPPED'}`);
        const irregular = irrT.includes(t);
        if (irregular && ang > worstAngleIrr) { worstAngleIrr = ang; worstAngleIrrAt = `${bn}@${t.toFixed(3)}`; }
        else if (!irregular && ang > worstAngleGrid) { worstAngleGrid = ang; worstAngleGridAt = `${bn}@${t.toFixed(3)}`; }
        // joint position (world)
        const sp = new T3.Vector3().setFromMatrixPosition(srcWorld[src]);
        const diff = sp.distanceTo(lp.get(bn));
        if (irregular) worstPosIrr = Math.max(worstPosIrr, diff);
        else if (diff > worstPosGrid) { worstPosGrid = diff; worstPosGridAt = `${bn}@${t.toFixed(3)}`; }
      }
      // segment lengths preserved (rotation-only transfer)
      for (const bn of ['upperleg_l', 'lowerleg_l', 'foot_l', 'upperarm_l', 'lowerarm_l']) {
        const parent = layout.parent[bn];
        const seg = lp.get(bn).distanceTo(lp.get(parent));
        const restSeg = layout.restWorld[bn].distanceTo(layout.restWorld[parent]);
        worstSeg = Math.max(worstSeg, Math.abs(seg - restSeg));
      }
    }
    // 0.25°: the float32 bank-storage bound. glTF accessors ship FLOAT32 (the
    // format the game itself will read); an 11-bone chain of float32-stored
    // locals accumulates ~0.1–0.2° of world-orientation noise (measured:
    // 0.13–0.19° on the deepest finger bones, chain depth 11; torso bones
    // measure ~0.02°). The first harness's real defects (124° hip-frame loss,
    // 3.18 cm rest-reference offset, sign flips) are 100–1000× above it.
    ok('worstWorldAngleGridDeg', worstAngleGrid, 0.25);
    report.checks.worstWorldAngleGridAt = { value: worstAngleGridAt, tolerance: 'attribution' };
    report.checks.perBoneWorstDeg = { value: [...perBone.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([k, v]) => `${k}:${v.toFixed(2)}`).join(' '), tolerance: 'attribution' };
    ok('worstWorldAngleIrrDeg', worstAngleIrr, 2.0);
    report.checks.worstWorldAngleIrrAt = { value: worstAngleIrrAt, tolerance: 'attribution' };
    ok('worstJointPosGrid', worstPosGrid, 1e-4);   // exact bake keys: deterministic
    report.checks.worstJointPosGridAt = { value: worstPosGridAt, tolerance: 'attribution' };
    ok('worstJointPosIrr', worstPosIrr, 0.02);
    ok('worstSegmentLengthDrift', worstSeg, 1e-5);

    // hips path (root separation): the layout hip rides the rig path exactly
    {
      const rigTrack = ch['FuserRig']?.translation;
      const rigRest = new T3.Vector3().fromArray(restOf['FuserRig'].restT);
      let worst = 0;
      for (const t of irrT) {
        const rigNow = rigTrack ? evalVec3(rigTrack.times, rigTrack.values, rigTrack.interp, t) : fuserWorldPos('FuserRig');
        const want = layout.restWorld['hip'].clone().add(rigNow.clone().sub(rigRest));
        const locals = evalBaked(baked, t);
        const got = locals.get('hip').t;
        worst = Math.max(worst, want.distanceTo(got));
      }
      ok('worstHipsPathDrift', worst, 5e-4); // float32 bank + irregular-time slerp
    }

    // mesh deformation: skin the canonical mesh on both rigs with the
    // oracle-verified CPU skinning (fv48_skinning.mjs) and compare worlds.
    // KNOWN ANSWER first: the bind-pose skin of the SOURCE rig (the file's
    // own IBMs through three's GLTFLoader semantics) is the ground truth;
    // the LAYOUT rig's bind skin must reproduce it exactly (its IBMs carry
    // the same C_joint convention). Non-degeneracy is asserted before any
    // comparison counts — the zero-vs-zero "success" is impossible here.
    {
      const count = posAcc.getCount();
      const outSrc = new Float32Array(count * 3), outDst = new Float32Array(count * 3);
      let worstGrid = 0, worstIrr = 0, worstBind = 0;
      const bindInv = meshNodeMatrix.clone().invert();
      const jointArraySrc = idxAcc.getArray();
      const weightArraySrc = wtAcc.getArray();
      {
        const lw = layoutBoneWorlds(new Map());
        skinMesh(meshNodeMatrix, bindInv, lw, layoutIbm, rebindJoints, rebindWeights, posAcc, outDst);
        const sw = sourceBoneWorlds(new Map());
        skinMesh(meshNodeMatrix, bindInv, sw, srcIbm, jointArraySrc, weightArraySrc, posAcc, outSrc);
        const variance = (a) => {
          let mn = Infinity, mx = -Infinity;
          for (let i = 0; i < a.length; i++) { if (a[i] < mn) mn = a[i]; if (a[i] > mx) mx = a[i]; }
          return mx - mn;
        };
        if (!(variance(outSrc) > 1e-3) || !(variance(outDst) > 1e-3))
          throw Error('bind skin output degenerate (zero-filled?) — refuse to score it');
        let worstKnown = 0;
        for (let i = 0; i < count * 3; i++) worstKnown = Math.max(worstKnown, Math.abs(outSrc[i] - outDst[i]));
        ok('meshBindKnownAnswer', worstKnown, 1e-4);
        worstBind = worstKnown;
      }
      ok('meshBindDeviation', worstBind, 1e-4);
      for (const t of [...gridT, ...irrT]) {
        const { world: srcWorld } = sourceWorldDeltas(ch, t, worldRest);
        const sw = skinJoints.map((n) => srcWorld[n]);
        skinMesh(meshNodeMatrix, bindInv, sw, srcIbm, jointArraySrc, weightArraySrc, posAcc, outSrc);
        const locals = evalBaked(baked, t);
        const lw = layoutBoneWorlds(locals);
        skinMesh(meshNodeMatrix, bindInv, lw, layoutIbm, rebindJoints, rebindWeights, posAcc, outDst);
        let worst = 0;
        for (let i = 0; i < count * 3; i++) worst = Math.max(worst, Math.abs(outSrc[i] - outDst[i]));
        const irregular = irrT.includes(t);
        if (irregular) worstIrr = Math.max(worstIrr, worst);
        else worstGrid = Math.max(worstGrid, worst);
      }
      ok('meshDeformationGridMax', worstGrid, 0.005); // 5 mm at grid samples
      ok('meshDeformationIrrMax', worstIrr, 0.02);    // 2 cm off-grid (30 Hz resample)
    }

    // foot contact: lowest toe/foot world Y matches the source's
    {
      let worst = 0;
      for (const t of [...gridT, ...irrT]) {
        const { world: srcWorld } = sourceWorldDeltas(ch, t, worldRest);
        const srcY = Math.min(
          ...['mixamorig:LeftFoot', 'mixamorig:RightFoot', 'mixamorig:LeftToeBase', 'mixamorig:RightToeBase']
            .map((n) => new T3.Vector3().setFromMatrixPosition(srcWorld[n]).y));
        const locals = evalBaked(baked, t);
        const lw = layoutBoneWorlds(locals);
        const li = new Map(layout.order.map((n, i) => [n, i]));
        const dstY = Math.min(
          ...['foot_l', 'foot_r', 'ball_l', 'ball_r'].map((n) => new T3.Vector3().setFromMatrixPosition(lw[li.get(n)]).y));
        worst = Math.max(worst, Math.abs(srcY - dstY));
      }
      ok('worstFootContactDrift', worst, 0.02); // exact keys exact; irregular ≤ resample band
    }

    // transition discontinuity: max angular step between consecutive 30 Hz keys
    {
      let worst = 0, worstBone = '';
      for (const [bn, arr] of Object.entries(baked.rots)) {
        for (let i = 1; i < baked.times.length; i++) {
          const a = new T3.Quaternion(arr[(i - 1) * 4], arr[(i - 1) * 4 + 1], arr[(i - 1) * 4 + 2], arr[(i - 1) * 4 + 3]);
          const b = new T3.Quaternion(arr[i * 4], arr[i * 4 + 1], arr[i * 4 + 2], arr[i * 4 + 3]);
          const step = 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180 / Math.PI;
          if (step > worst) { worst = step; worstBone = bn; }
        }
      }
      report.checks.worstKeyStepDeg = { value: +worst.toFixed(4), bone: worstBone, note: 'informational — flags broken interpolation (>40°/frame)' };
      if (worst > 40) report.failures.push(`broken interpolation: ${worstBone} steps ${worst.toFixed(1)}°/frame`);
    }

    results[name] = report;
  }
  return results;
}

// ---------- CLI ----------
const isMain = process.argv[1] && process.argv[1].endsWith('fv48_retarget_bake.mjs');
if (isMain) {
  const variant = process.argv[2] || 'correct';
  const results = await bakeAndValidate(CLIPS, variant);
  let failures = 0;
  console.log(`=== FV-48 retarget PoC validation (variant: ${variant}) ===`);
  for (const [name, r] of Object.entries(results)) {
    console.log(`\n${name} (${r.duration}s, ${r.gridSamples} grid keys)`);
    for (const [k, v] of Object.entries(r.checks)) {
      console.log(`  ${k.padEnd(28)} ${String(v.value).padStart(10)}  (tol ${v.tolerance ?? '—'})${v.bone ? '  ' + v.bone : ''}`);
    }
    if (r.failures.length) { failures++; console.log('  FAILURES:', r.failures.join('; ')); }
  }
  const OUT = 'assets/verify/fv48_retarget_validation.json';
  fs.mkdirSync('assets/verify', { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ task: 'fv-48', variant, results }, null, 1));
  console.log('\nwrote', OUT);
  process.exit(failures ? 2 : 0);
}

// Exported for the fv-50 §6 convergence harness: the bake-vs-bake rate
// comparison drives these internals directly. No behavior change — the
// adaptive bakeClip above stays the bank path.
export { bakeClipAtRate, evalBaked, layoutBoneWorlds, maxKeyStepDeg };
