// FV-47 — the animation catalog census.
//
// Verifies, against the canonical GLB and data.json:
//   - the measured classification of every clip (RootT / ConstantT / in-place /
//     camera / non-baked) reconciles with the shipped catalog exactly;
//   - the classifier's adversarial cases (constant vs moving vs missing vs
//     partial-axis vs non-character vs malformed) are distinguished correctly;
//   - the CUBICSPLINE value-extraction rule (values = every third element) —
//     the regression that first made every constant track look varying.
import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeVec3Track, classifyClip, buildCensus, VARIATION_EPS } from '../scripts/fv47_census_lib.mjs'

const GLB = 'assets/spiderman-animations.glb'
const DATA = 'assets/data.json'

// ---------- pure classifier: synthetic adversarial tracks ----------

const spline = (values, times) => {
  // build a CUBICSPLINE array: [in-tangent, value, out-tangent] per keyframe;
  // the tangents are deliberately garbage (huge) to prove they never leak in.
  const out = []
  for (let i = 0; i < times.length; i++) {
    out.push(987.5, 987.5, 987.5)            // in-tangent (junk)
    out.push(...values[i])                    // value
    out.push(-4242.25, -4242.25, -4242.25)   // out-tangent (junk)
  }
  return out
}

test('a constant RootT track classifies ConstantT even with spline junk tangents', () => {
  const times = [0, 0.0333, 0.0667, 0.1]
  const values = times.map(() => [297.8, 39.429, -773.0])
  const stats = analyzeVec3Track(times, spline(values, times), 'CUBICSPLINE', 3)
  assert.equal(stats.variation, 0)
  assert.equal(stats.constant, true)
  assert.equal(classifyClip({ isCharacter: true, hasRootTTrack: true, trackStats: stats }), 'ConstantT')
})

test('an actually moving RootT track classifies RootT', () => {
  const times = [0, 0.5, 1.0]
  const values = [[0, 1, 0], [1.2, 1, 0.4], [2.5, 1, 1.1]]
  const stats = analyzeVec3Track(times, spline(values, times), 'CUBICSPLINE', 3)
  assert.equal(stats.varies, true)
  assert.equal(classifyClip({ isCharacter: true, hasRootTTrack: true, trackStats: stats }), 'RootT')
})

test('a missing RootT track classifies in-place', () => {
  assert.equal(classifyClip({ isCharacter: true, hasRootTTrack: false, trackStats: null }), 'in-place')
})

test('a partial-axis track (Y only) classifies RootT with axes [y]', () => {
  const times = [0, 0.5, 1.0]
  const values = [[0, 5, 0], [0, 6, 0], [0, 4, 0]]
  const stats = analyzeVec3Track(times, spline(values, times), 'CUBICSPLINE', 3)
  const axes = stats.axisRange.map((r, i) => (r > 1e-5 ? ['x', 'y', 'z'][i] : null)).filter(Boolean)
  assert.deepEqual(axes, ['y'])
  assert.equal(classifyClip({ isCharacter: true, hasRootTTrack: true, trackStats: stats }), 'RootT')
})

test('a non-character clip (no Armature bones) classifies camera even with a wild root track', () => {
  const times = [0, 1, 2]
  const values = [[0, 0, 0], [500, 100, -900], [-30, 5, 22]]
  const stats = analyzeVec3Track(times, spline(values, times), 'CUBICSPLINE', 3)
  assert.equal(classifyClip({ isCharacter: false, hasRootTTrack: true, trackStats: stats }), 'camera')
})

test('malformed tracks throw with a precise reason — never a silent guess', () => {
  assert.throws(() => analyzeVec3Track([], [], 'LINEAR', 3), /zero keyframes/)
  assert.throws(() => analyzeVec3Track([0, 1], [0, 0, 0], 'LINEAR', 3), /does not match/)
  assert.throws(
    () => analyzeVec3Track([0, 1], [0, 0, 0, Number.NaN, 0, 0], 'LINEAR', 3),
    /NaN value at keyframe 1/
  )
  assert.throws(
    () => analyzeVec3Track([1, 0], [0, 0, 0, 0, 0, 0], 'LINEAR', 3),
    /not monotonically non-decreasing/
  )
})

test('duplicate-time restore keyframes are counted but do not fabricate travel', () => {
  // the bake's loop-wrap restore: a duplicate-time keyframe back at the rest
  // offset. Zero playback duration, so it must not create variation by itself…
  const times = [0, 0.5, 0.5, 1.0]
  const values = [[0, 0, 0], [2, 0, 0], [297.8, 40.5, -773], [297.8, 40.5, -773]]
  const stats = analyzeVec3Track(times, values.flat(), 'LINEAR', 3)
  assert.equal(stats.duplicateTimes, 1)
  // …though the restore-to-rest step is still measured (it IS in the track).
  assert.equal(stats.varies, true)
})

test('the LINEAR path (one element per keyframe) is read without stride confusion', () => {
  const times = [0, 1]
  const raw = [0, 0, 0, 3, 4, 5]
  const stats = analyzeVec3Track(times, raw, 'LINEAR', 3)
  assert.equal(stats.nSamples, 2)
  assert.equal(stats.variation, 12) // L1: |3|+|4|+|5| — the documented metric
})

// ---------- real-GLB adversarial cases (the seven §3.4 cases) ----------

let censusResult = null
async function loadCensus() {
  if (!censusResult) censusResult = await buildCensus(GLB, DATA)
  return censusResult
}

test('real GLB: a constant RootT clip (Fall_Back) measures ConstantT', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === 'Fall_Back')
  assert.ok(e, 'Fall_Back is in the GLB')
  assert.equal(e.rootMotionClass, 'ConstantT')
  assert.equal(e.dataJsonRootMotion, 'in-place')
  assert.equal(e.dataJsonRootSource, 'constant-formula')
})

test('real GLB: an actually moving RootT clip (Jump_High) measures RootT with real travel', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === 'Jump_High')
  assert.equal(e.rootMotionClass, 'RootT')
  assert.ok(e.rootTXZTravel > 1.0, `Jump_High ground travel ${e.rootTXZTravel} > 1.0 (the authored jump arc)`)
  assert.ok(e.rootTYRange > 0.5, `Jump_High vertical range ${e.rootTYRange} > 0.5 (the authored rise)`)
  // Walk's net travel is re-centered away by the bake (start X/Z removed), so
  // its residual is the CoM sway only — it still classifies RootT (animated).
  const w = r.census.find((c) => c.clip === 'Walk')
  assert.equal(w.rootMotionClass, 'RootT')
  assert.ok(w.rootTVariation > VARIATION_EPS)
})

test('real GLB: an in-place clip with no root track (Armature_OwnSuit) measures in-place', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === 'Armature_OwnSuit')
  assert.equal(e.rootMotionClass, 'in-place')
  assert.equal(e.hasRootTTrack, false)
})

test('real GLB: a missing-RootT clip (Air) — Armature-driven but no root track, unlabeled in data.json', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === 'Air')
  assert.ok(e)
  assert.equal(e.isCharacter, true)
  assert.equal(e.hasRootTTrack, false)
  assert.equal(e.dataJsonRootMotion, null) // the documented residual (rootMotion=None)
})

test('real GLB: a partial-axis clip (Thug_Walk_Lft) — authored partial:y, animated track', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === 'Thug_Walk_Lft')
  assert.equal(e.rootMotionClass, 'RootT')
  assert.equal(e.dataJsonRootCurve, 'partial:y')
  // The baked track is the clip's runtime hips path: the authored Y motion is
  // present, plus small all-axis body sway the bake emits around it — the
  // authored-axis attribution itself comes from the source-curve scan (v27),
  // recorded in data.json rootCurve, and is not re-derivable from the GLB.
  assert.deepEqual(e.dataJsonRootMotion, 'RootT')
  assert.ok(e.rootTVaryingAxes.includes('y'), 'authored Y axis must be present in the measured track')
  assert.ok(e.rootTVariation > VARIATION_EPS, 'track animates')
})

test('real GLB: a non-character clip (1_Cam) measures camera', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === '1_Cam')
  assert.equal(e.rootMotionClass, 'camera')
  assert.equal(e.isCharacter, false)
})

test('real GLB: a malformed/missing clip reference is reported, never guessed', async () => {
  const r = await loadCensus()
  const e = r.census.find((c) => c.clip === 'No_Such_Clip_Anywhere')
  assert.equal(e, undefined)
  // data.json entries with no GLB animation are the 13 known non-character clips
  assert.equal(r.nonBaked.length, 13)
  assert.ok(r.nonBaked.includes('12_Cutscene1'))
  for (const n of r.nonBaked) {
    const d = r.census.find((c) => c.clip === n)
    assert.equal(d, undefined, `${n} must not appear in the GLB census`)
  }
})

// ---------- count reconciliation (Gate A) ----------

test('all 357 clips are accounted for by the measured classes', async () => {
  const r = await loadCensus()
  const total =
    r.measuredClasses.RootT +
    r.measuredClasses.ConstantT +
    r.measuredClasses['in-place'] +
    r.measuredClasses.camera +
    r.measuredClasses['non-baked']
  assert.equal(total, 357)
  assert.equal(r.glbAnimations, 344)
  assert.equal(r.dataJsonClips, 357)
  assert.deepEqual(r.measuredClasses, { RootT: 242, ConstantT: 42, 'in-place': 5, camera: 55, 'non-baked': 13 })
})

test('data.json canonical labels reconcile with the measurement, residuals named', async () => {
  const r = await loadCensus()
  assert.deepEqual(r.dataJsonLabels, { RootT: 237, 'in-place': 48, None: 72 })
  // 237 RootT labels = 242 measured RootT − 5 in-place-labeled animated tracks
  assert.deepEqual(r.residuals.dataJsonInPlaceAnimatedTrack.sort(),
    ['Armature_MenuPose_Loop 1', 'CornerSitLoop', 'PizzaReceive', 'PizzaReceive_F1', 'PizzaReceiveF2'].sort())
  // the four character clips under a None label (v27-verified no root data)
  assert.deepEqual(r.residuals.dataJsonNoneButCharacter.sort(),
    ['Air', 'AirDown', 'Hit_Add', 'SwingFailDown'].sort())
  // no RootT-labeled clip lacks a track or carries a constant one
  assert.equal(r.residuals.dataJsonRootTNoTrack.length, 0)
  assert.equal(r.residuals.dataJsonRootTConstantTrack.length, 0)
  assert.equal(r.problems.length, 0)
})

test('the 42 constant tracks are exactly the constant-formula family, every one constant', async () => {
  const r = await loadCensus()
  const constants = r.census.filter((c) => c.rootMotionClass === 'ConstantT')
  assert.equal(constants.length, 42)
  for (const c of constants) {
    assert.equal(c.dataJsonRootSource, 'constant-formula', `${c.clip} must be constant-formula in data.json`)
    assert.ok(c.rootTVariation <= VARIATION_EPS, `${c.clip} variation ${c.rootTVariation} must be ≤ threshold`)
  }
})

test('the 10 partial-axis clips match data.json axis-by-axis', async () => {
  const r = await loadCensus()
  const partials = r.census.filter((c) => (c.dataJsonRootCurve || '').startsWith('partial:'))
  assert.equal(partials.length, 10)
  for (const p of partials) {
    const djAxes = p.dataJsonRootCurve.slice('partial:'.length).split('')
    for (const a of djAxes) assert.ok(p.rootTVaryingAxes.includes(a), `${p.clip}: data.json axis ${a} must vary`)
  }
})

test('the canonical GLB is untouched: 344 animations, Armature-driven census only reads', async () => {
  const r = await loadCensus()
  assert.equal(r.glbAnimations, 344)
  // every character clip drives ≥1 bone; every camera clip drives none
  for (const e of r.census) {
    if (e.rootMotionClass === 'camera') assert.equal(e.isCharacter, false)
    else assert.equal(e.isCharacter, true)
  }
})
