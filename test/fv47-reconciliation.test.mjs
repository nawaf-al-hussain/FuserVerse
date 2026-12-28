// FV-47 §2 — the per-clip census reconciliation.
//
// Verifies, against the canonical GLB and data.json:
//   - every one of the 357 shipped clips carries exactly one resolution,
//     and the three data.json label decompositions hold as equations;
//   - the named residual sets (in-place-labeled animated tracks, None-labeled
//     character clips, the trackless in-place clip) match EXACTLY, both ways;
//   - player eligibility is computed independently of the census's own verdict
//     and is kept separate from baked status (the 2x2 baked x eligible grid);
//   - the on-disk artifact assets/verify/fv47_reconciliation.json is fresh
//     (rebuildable from the current GLB + data.json, byte-equal content).
// data.json is read-only truth here: nothing in this pipeline relabels it.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildCensus } from '../scripts/fv47_census_lib.mjs'
import { buildReconciliation, KNOWN_INPLACE_ANIMATED, KNOWN_NONE_CHARACTER_TRACKLESS, KNOWN_INPLACE_TRACKLESS } from '../scripts/fv47_reconcile_lib.mjs'

const GLB = 'assets/spiderman-animations.glb'
const DATA = 'assets/data.json'
const ARTIFACT = 'assets/verify/fv47_reconciliation.json'

const census = await buildCensus(GLB, DATA)
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'))
const rec = buildReconciliation(census, data)

test('the reconciliation covers every shipped clip exactly once, with zero problems', () => {
  assert.equal(rec.clips.length, data.clips.length, 'one row per data.json clip')
  assert.equal(new Set(rec.clips.map((c) => c.clip)).size, data.clips.length, 'no duplicate rows')
  assert.deepEqual(rec.problems, [], `no reconciliation problems: ${rec.problems.join(' | ')}`)
  const censusNames = new Set(census.census.map((e) => e.clip))
  const dataNames = new Set(data.clips.map((c) => c.name))
  assert.equal(censusNames.size, 344)
  assert.equal(dataNames.size, 357)
  for (const n of censusNames) assert.ok(dataNames.has(n), `GLB clip missing from data.json: ${n}`)
})

test('the measured census classes sum to the shipped catalog (242/42/5/55/13 = 357)', () => {
  assert.deepEqual(census.measuredClasses, { RootT: 242, ConstantT: 42, 'in-place': 5, camera: 55, 'non-baked': 13 })
  const total = Object.values(census.measuredClasses).reduce((a, b) => a + b, 0)
  assert.equal(total, 357)
  assert.deepEqual(census.dataJsonLabels, { RootT: 237, 'in-place': 48, None: 72 })
})

test('label decomposition equation: RootT 237 = 237 exact, zero residuals', () => {
  assert.equal(rec.decomposition.RootT.total, 237)
  assert.equal(rec.decomposition.RootT.exact, 237)
  const wrong = rec.clips.filter((c) => c.dataJsonLabel === 'RootT' && c.resolution !== 'exact-rootT')
  assert.deepEqual(wrong.map((c) => c.clip), [], 'every RootT-labeled clip resolves exact-rootT')
})

test('label decomposition equation: in-place 48 = 42 constant + 5 animated + 1 trackless', () => {
  const d = rec.decomposition['in-place']
  assert.equal(d.total, 48)
  assert.equal(d.constantFamily, 42)
  assert.equal(d.animatedTrack, 5)
  assert.equal(d.trackless, 1)
  assert.equal(d.total, d.constantFamily + d.animatedTrack + d.trackless)
})

test('label decomposition equation: None 72 = 55 camera + 4 trackless character + 13 non-baked', () => {
  const d = rec.decomposition.None
  assert.equal(d.total, 72)
  assert.equal(d.camera, 55)
  assert.equal(d.characterTrackless, 4)
  assert.equal(d.nonBaked, 13)
  assert.equal(d.total, d.camera + d.characterTrackless + d.nonBaked)
})

test('the 5 in-place-labeled animated tracks are EXACTLY the documented residual set, by name', () => {
  const got = rec.clips.filter((c) => c.resolution === 'inplace-animated-track').map((c) => c.clip).sort()
  assert.deepEqual(got, [...KNOWN_INPLACE_ANIMATED].sort())
  assert.deepEqual(got, ['Armature_MenuPose_Loop 1', 'CornerSitLoop', 'PizzaReceive', 'PizzaReceive_F1', 'PizzaReceiveF2'].sort())
  // and the census measured each of them as an actually varying root track
  for (const e of census.census) {
    if (KNOWN_INPLACE_ANIMATED.includes(e.clip)) {
      assert.equal(e.rootMotionClass, 'RootT', `${e.clip} measures RootT`)
      assert.equal(e.rootTVaries, true, `${e.clip} root track varies`)
    }
  }
})

test('the 4 None-labeled character clips are EXACTLY Air/AirDown/Hit_Add/SwingFailDown', () => {
  const got = rec.clips.filter((c) => c.resolution === 'none-character-trackless').map((c) => c.clip).sort()
  assert.deepEqual(got, [...KNOWN_NONE_CHARACTER_TRACKLESS].sort())
  for (const e of census.census) {
    if (KNOWN_NONE_CHARACTER_TRACKLESS.includes(e.clip)) {
      assert.equal(e.isCharacter, true, `${e.clip} drives Armature`)
      assert.equal(e.hasRootTTrack, false, `${e.clip} has no root track`)
    }
  }
})

test('Armature_OwnSuit is the single trackless in-place clip', () => {
  const got = rec.clips.filter((c) => c.resolution === 'inplace-trackless').map((c) => c.clip)
  assert.deepEqual(got, ['Armature_OwnSuit'])
})

test('the 42 constant-family clips are all labeled in-place and measure exactly-constant', () => {
  const got = rec.clips.filter((c) => c.resolution === 'constant-family')
  assert.equal(got.length, 42)
  for (const row of got) {
    assert.equal(row.dataJsonLabel, 'in-place')
    const e = census.census.find((x) => x.clip === row.clip)
    assert.equal(e.rootMotionClass, 'ConstantT')
    assert.equal(e.rootTVaries, false)
  }
  // and the set equals the census artifact's constantTrackClips list
  const artifactClips = JSON.parse(fs.readFileSync('assets/verify/fv47_census.json', 'utf8')).constantTrackClips
  assert.equal(artifactClips.length, 42)
  assert.deepEqual([...got.map((r) => r.clip)].sort(), [...artifactClips].sort())
})

test('player eligibility is separate from baked status: the full 2x2 grid holds', () => {
  const t = rec.eligibilityTable
  assert.equal(t.bakedInGlb, 344)
  assert.equal(t.notBaked, 13)
  assert.equal(t.playerEligible, 289)
  assert.equal(t.notPlayerEligible, 68)
  assert.equal(t.bakedAndEligible, 289, 'all 289 eligible clips are baked')
  assert.equal(t.bakedButIneligible, 55, 'the 55 camera path clips: baked but never player-eligible')
  assert.equal(t.notBakedButEligible, 0, 'no non-baked clip is player-eligible')
  assert.equal(t.notBakedAndIneligible, 13, 'the 13 non-character clips were never baked')
  assert.equal(t.bakedInGlb + t.notBaked, 357)
  assert.equal(t.playerEligible + t.notPlayerEligible, 357)
})

test('eligibility recomputed here (class-driven) matches the census verdict on all 344 baked clips', () => {
  for (const e of census.census) {
    const row = rec.clips.find((c) => c.clip === e.clip)
    assert.ok(row, `row exists for ${e.clip}`)
    const classDriven = ['RootT', 'ConstantT', 'in-place'].includes(e.rootMotionClass)
    assert.equal(row.playerEligible, classDriven, `${e.clip}: eligibility is exactly 'measured class is a character class'`)
    assert.equal(row.playerEligible, e.playerEligible, `${e.clip}: matches the census's own verdict`)
    assert.ok(row.eligibilityReason.length > 0, `${e.clip} carries a reason`)
  }
})

test('data.json is never relabeled: every row carries the shipped label verbatim', () => {
  for (const d of data.clips) {
    const row = rec.clips.find((c) => c.clip === d.name)
    const shipped = d.rootMotion === 'RootT' ? 'RootT' : d.rootMotion === 'in-place' ? 'in-place' : 'None'
    assert.equal(row.dataJsonLabel, shipped, `${d.name}: shipped label preserved`)
    assert.equal(row.dataJsonRootSource, d.rootSource)
    assert.equal(row.dataJsonQuality, d.quality)
  }
})

test('the on-disk reconciliation artifact is fresh (rebuilds byte-equal from the current GLB)', () => {
  const disk = JSON.parse(fs.readFileSync(ARTIFACT, 'utf8'))
  assert.equal(disk.clipCount, rec.clips.length)
  assert.deepEqual(disk.problems, [])
  assert.deepEqual(disk.crossTab, rec.crossTab)
  assert.deepEqual(disk.resolutionCounts, rec.resolutionCounts)
  assert.deepEqual(disk.decomposition, rec.decomposition)
  assert.deepEqual(disk.eligibility, rec.eligibilityTable)
  const diskByName = new Map(disk.clips.map((c) => [c.clip, c]))
  for (const row of rec.clips) {
    const d = diskByName.get(row.clip)
    assert.ok(d, `artifact has a row for ${row.clip}`)
    assert.deepEqual(d, row, `artifact row for ${row.clip} equals the fresh reconciliation`)
  }
})
