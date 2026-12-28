// fv47_census_lib.mjs — FV-47 clip-classification library.
//
// Classifies every animation in the canonical GLB from measured track data
// (never from data.json labels), and exposes the pure classifier for tests.
//
// GLB root-track structure (measured, documented in the FV-47 report):
//   FuserRig (scene root node, rest translation ≈ (297.8, 40.5, −773))
//     └─ Armature └─ mixamorig:* bone chain (the authored character skeleton)
//   A clip is a CHARACTER clip iff it animates ≥1 bone inside Armature.
//   Clips that animate only FuserRig / WebLine / SFX nodes are cinematic
//   PATH clips (authored cameras / ambient props) — the viewer replays their
//   root path through the camera and never applies it to a skeleton.
//   CUBICSPLINE samplers store 3 elements per keyframe (in-tangent, value,
//   out-tangent); the VALUES are every third element. Reading the raw array
//   without this correction misreads every constant track as wildly varying.
//
// Classes (all explicit, measured):
//   RootT      — character clip, root track present, values VARY (animated
//                body-CoM path; data.json labels it rootMotion=RootT)
//   ConstantT  — character clip, root track present, values CONSTANT (the
//                constant-formula family: Fall_*/Glide*/Fly*/SitLoop/Walk1/2/
//                poses — data.json labels them rootMotion=in-place with
//                rootSource=constant-formula; travel is movement-code owned)
//   in-place   — character clip with NO FuserRig translation track
//   camera     — non-character path clip (no Armature bones animated)
//   non-baked  — in data.json but with no GLB animation (13 non-character)
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';

export const CLASSES = ['RootT', 'ConstantT', 'in-place', 'camera', 'non-baked'];

// Variation above this = the track animates. Threshold derived from the measured
// data and the v27 verification band: the constant-formula family measures
// EXACTLY 0.000000 (41 clips) with Bed_Loop the largest at 0.001404 (1.4 mm —
// inside the 1.7–11 mm band in which v27 verified the constant tracks reproduce
// the game's constant formula), while the smallest clearly animated track
// (PizzaReceive_F1) measures 0.015442 (15.4 mm). The threshold sits in that
// 10× gap: 5 mm total track variation = animated, below it = constant.
export const VARIATION_EPS = 0.005;

// Pure sampler analysis — unit-testable, GLB-independent.
// times: Float32Array/Array of keyframe times; raw: output array; comps: 3.
// interpolation: 'LINEAR' | 'STEP' | 'CUBICSPLINE' (glTF 2.0 spec).
// Malformed inputs throw with a precise reason — classification never guesses.
export function analyzeVec3Track(times, raw, interpolation = 'LINEAR', comps = 3) {
  if (!times || !raw) throw new Error('malformed track: missing times or values array');
  if (!(times.length > 0)) throw new Error('malformed track: zero keyframes');
  if (times.length !== raw.length / comps / (interpolation === 'CUBICSPLINE' ? 3 : 1)) {
    throw new Error(
      `malformed track: ${raw.length} floats / ${comps} comps` +
      `${interpolation === 'CUBICSPLINE' ? ' / CUBICSPLINE stride 3' : ''} does not match ${times.length} keyframes`
    );
  }
  const stride = interpolation === 'CUBICSPLINE' ? 3 : 1;
  for (let i = 1; i < times.length; i++) {
    if (times[i] < times[i - 1]) throw new Error('malformed track: times not monotonically non-decreasing');
  }
  const min = new Array(comps).fill(Infinity);
  const max = new Array(comps).fill(-Infinity);
  let variation = 0;
  let maxStep = 0;
  let prev = null;
  for (let i = 0; i < times.length; i++) {
    const vals = new Array(comps);
    const base = (i * stride + (interpolation === 'CUBICSPLINE' ? 1 : 0)) * comps; // +1: value element (splines)
    for (let c = 0; c < comps; c++) {
      const v = raw[base + c];
      if (Number.isNaN(v)) throw new Error(`malformed track: NaN value at keyframe ${i}, component ${c}`);
      vals[c] = v;
      if (v < min[c]) min[c] = v;
      if (v > max[c]) max[c] = v;
    }
    if (prev) {
      let step = 0;
      for (let c = 0; c < comps; c++) step += Math.abs(vals[c] - prev[c]);
      variation += step;
      if (step > maxStep) maxStep = step;
    }
    prev = vals;
  }
  const axisRange = min.map((m, c) => max[c] - m);
  let duplicateTimes = 0;
  for (let i = 1; i < times.length; i++) if (times[i] === times[i - 1]) duplicateTimes++;
  return {
    nSamples: times.length,
    interpolation,
    min,
    max,
    axisRange,
    variation,
    maxStep,
    varies: variation > VARIATION_EPS,
    constant: variation <= VARIATION_EPS,
    duplicateTimes,
  };
}
// Pure classification — the single classifier used by the CLI, the tests and
// (later) the P1 loader's catalog checks.
export function classifyClip({ isCharacter, hasRootTTrack, trackStats }) {
  if (!isCharacter) return 'camera';
  if (!hasRootTTrack || !trackStats) return 'in-place';
  return trackStats.varies ? 'RootT' : 'ConstantT';
}

// Eligibility for the native player, with the explicit reason recorded.
export function eligibility(entry) {
  if (entry.rootMotionClass === 'camera') return { playerEligible: false, reason: 'non-character path clip (camera/props) — no Armature bones animated' };
  if (entry.rootMotionClass === 'non-baked') return { playerEligible: false, reason: 'non-character clip — not baked into the GLB' };
  if (entry.rootMotionClass === 'in-place' && entry.dataJsonRootMotion === null) {
    return { playerEligible: true, reason: 'Armature-driven character clip with no root track; data.json carries no rootMotion label (known residual: Air/AirDown/Hit_Add/SwingFailDown)' };
  }
  return { playerEligible: true, reason: `Armature-driven character clip; rootMotionClass=${entry.rootMotionClass}` };
}

// Full census: parse the GLB, measure, classify, reconcile against data.json.
export async function buildCensus(glbPath, dataJsonPath) {
  const io = new NodeIO();
  const doc = await io.read(glbPath);
  const root = doc.getRoot();
  const animations = root.listAnimations();
  const data = JSON.parse(fs.readFileSync(dataJsonPath, 'utf8'));
  const byName = new Map(data.clips.map((c) => [c.name, c]));

  const armature = root.listNodes().find((n) => n.getName() === 'Armature');
  if (!armature) throw new Error('GLB structure: no Armature node');
  const boneNames = new Set((function collect(n) {
    const out = [n.getName()];
    for (const c of n.listChildren()) out.push(...collect(c));
    return out;
  })(armature));

  const census = [];
  for (const anim of animations) {
    let drivesArmature = false;
    let rootChannel = null;
    for (const ch of anim.listChannels()) {
      const n = ch.getTargetNode();
      if (!n) continue;
      if (boneNames.has(n.getName())) drivesArmature = true;
      if (n.getName() === 'FuserRig' && ch.getTargetPath() === 'translation') rootChannel = ch;
    }
    let trackStats = null;
    if (rootChannel) {
      const s = rootChannel.getSampler();
      trackStats = analyzeVec3Track(s.getInput().getArray(), s.getOutput().getArray(), s.getInterpolation(), 3);
    }
    const d = byName.get(anim.getName());
    const rootMotionClass = classifyClip({ isCharacter: drivesArmature, hasRootTTrack: !!rootChannel, trackStats });
    const elig = eligibility({ rootMotionClass, dataJsonRootMotion: d ? d.rootMotion : null });
    census.push({
      clip: anim.getName(),
      inDataJson: !!d,
      dataJsonRootMotion: d ? d.rootMotion : null,
      dataJsonRootSource: d ? d.rootSource : null,
      dataJsonRootCurve: d ? d.rootCurve : null,
      isCharacter: drivesArmature,
      hasRootTTrack: !!rootChannel,
      rootTSamples: trackStats ? trackStats.nSamples : 0,
      rootTInterpolation: trackStats ? trackStats.interpolation : null,
      rootTVaries: trackStats ? trackStats.varies : false,
      rootTAxisRange: trackStats ? trackStats.axisRange.map((v) => +v.toFixed(6)) : [0, 0, 0],
      rootTXZTravel: trackStats ? +(Math.max(trackStats.axisRange[0], trackStats.axisRange[2])).toFixed(6) : 0,
      rootTYRange: trackStats ? +trackStats.axisRange[1].toFixed(6) : 0,
      rootTVariation: trackStats ? +trackStats.variation.toFixed(6) : 0,
      rootTVaryingAxes: trackStats
        ? trackStats.axisRange.map((r, i) => (r > 1e-5 ? ['x', 'y', 'z'][i] : null)).filter(Boolean)
        : [],
      rootTDuplicateTimes: trackStats ? trackStats.duplicateTimes : 0,
      rootMotionClass,
      isBaked: true,
      playerEligible: elig.playerEligible,
      eligibilityReason: elig.reason,
    });
  }
  census.sort((a, b) => a.clip.localeCompare(b.clip));

  // ---------- reconciliation ----------
  const problems = [];
  const glbNames = new Set(census.map((c) => c.clip));
  const dataNames = new Set(data.clips.map((c) => c.name));
  const nonBaked = [...dataNames].filter((n) => !glbNames.has(n));
  for (const n of nonBaked) {
    const d = byName.get(n);
    if (d.quality !== 'non-character') problems.push(`data.json character clip not baked into the GLB: ${n}`);
  }
  for (const n of glbNames) if (!dataNames.has(n)) problems.push(`GLB clip missing from data.json: ${n}`);
  if (data.clips.length !== 357) problems.push(`data.json clips = ${data.clips.length}, expected 357`);
  if (data.bakedCount !== animations.length) problems.push(`data.json bakedCount=${data.bakedCount} != GLB animations=${animations.length}`);
  if (animations.length + nonBaked.length !== data.clips.length) {
    problems.push(`GLB ${animations.length} + non-baked ${nonBaked.length} != data.json ${data.clips.length}`);
  }
  // canonical-label consistency (data.json is the read-only truth; the census
  // verifies it and reports the measured residuals BY NAME, never re-labels):
  const residuals = { dataJsonInPlaceAnimatedTrack: [], dataJsonNoneButCharacter: [], dataJsonRootTNoTrack: [], dataJsonRootTConstantTrack: [] };
  for (const e of census) {
    if (!e.inDataJson) continue;
    if (e.dataJsonRootMotion === 'in-place' && e.rootMotionClass === 'RootT') residuals.dataJsonInPlaceAnimatedTrack.push(e.clip);
    if (e.dataJsonRootMotion === null && e.isCharacter) residuals.dataJsonNoneButCharacter.push(e.clip);
    if (e.dataJsonRootMotion === 'RootT' && e.rootMotionClass === 'in-place') residuals.dataJsonRootTNoTrack.push(e.clip);
    if (e.dataJsonRootMotion === 'RootT' && e.rootMotionClass === 'ConstantT') residuals.dataJsonRootTConstantTrack.push(e.clip);
  }
  // hard failures = the canonical labeling is broken beyond the known residuals
  if (residuals.dataJsonRootTNoTrack.length) problems.push(`data.json RootT clips with NO root track: ${residuals.dataJsonRootTNoTrack.join(', ')}`);
  if (residuals.dataJsonRootTConstantTrack.length) problems.push(`data.json RootT clips with CONSTANT root tracks: ${residuals.dataJsonRootTConstantTrack.join(', ')}`);
  for (const n of residuals.dataJsonNoneButCharacter) {
    // the four known no-root-track character clips are the documented residual;
    // anything else under a None label is a hard problem.
    if (!['Air', 'AirDown', 'Hit_Add', 'SwingFailDown'].includes(n)) {
      problems.push(`data.json rootMotion=None but the GLB bakes it as a character clip: ${n}`);
    }
  }

  const measuredClasses = { RootT: 0, ConstantT: 0, 'in-place': 0, camera: 0, 'non-baked': 0 };
  for (const e of census) measuredClasses[e.rootMotionClass]++;
  for (const n of nonBaked) measuredClasses['non-baked']++;
  const djLabels = { RootT: 0, 'in-place': 0, None: 0 };
  for (const d of data.clips) {
    if (d.rootMotion === 'RootT') djLabels.RootT++;
    else if (d.rootMotion === 'in-place') djLabels['in-place']++;
    else djLabels.None++;
  }

  return {
    glbPath,
    glbAnimations: animations.length,
    dataJsonClips: data.clips.length,
    measuredClasses,
    dataJsonLabels: djLabels,
    residuals,
    problems,
    census,
    nonBaked,
  };
}
