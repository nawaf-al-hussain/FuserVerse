// fv47_reconcile_lib.mjs — FV-47 §2: per-clip census reconciliation.
//
// Resolves the shipped data.json classification (237 RootT / 48 in-place /
// 72 unlabeled) against the measured fv-47 census (242 RootT / 42 ConstantT /
// 5 trackless / 55 camera / 13 non-baked) CLIP BY CLIP, with:
//   - a resolution code on every one of the 357 clips,
//   - player eligibility kept SEPARATE from baked status (a clip can be
//     baked-in-GLB but camera-ineligible; a clip can be eligible without any
//     root motion, e.g. the trackless character clips),
//   - the three label decomposition equations as hard-checked invariants,
//   - data.json treated as read-only truth: nothing here relabels it.
//
// Pure module — no GLB parsing, no I/O. `census` is the object returned by
// fv47_census_lib.buildCensus(); `data` is the parsed assets/data.json.
import { eligibility } from './fv47_census_lib.mjs'

// The documented, named residuals (measured deltas that are EXPECTED):
export const KNOWN_INPLACE_ANIMATED = [
  'Armature_MenuPose_Loop 1',
  'CornerSitLoop',
  'PizzaReceive',
  'PizzaReceive_F1',
  'PizzaReceiveF2',
] // data.json says in-place, the GLB bakes a varying root translation track
export const KNOWN_NONE_CHARACTER_TRACKLESS = ['Air', 'AirDown', 'Hit_Add', 'SwingFailDown']
// data.json carries no rootMotion label, but the GLB bakes an Armature-driven
// character clip with no root track (uar-quality clips, proven in v27)
export const KNOWN_INPLACE_TRACKLESS = ['Armature_OwnSuit']
// data.json says in-place, and the GLB carries no root track at all

// djLabel: the data.json view. 'RootT' | 'in-place' | 'None'
const djLabelOf = (d) => (d.rootMotion === 'RootT' ? 'RootT' : d.rootMotion === 'in-place' ? 'in-place' : 'None')

// Resolution codes — one per (djLabel x measuredClass) pair, with the meaning
// spelled out. An unknown pair is a hard problem, never silently accepted.
const RESOLUTIONS = {
  'RootT|RootT': {
    code: 'exact-rootT',
    meaning: 'data.json RootT label and the measured animated root track agree exactly',
  },
  'in-place|ConstantT': {
    code: 'constant-family',
    meaning:
      'data.json in-place (travel owned by movement code, rootSource formula/constant) and the measured exactly-constant baked root track agree in substance',
  },
  'in-place|RootT': {
    code: 'inplace-animated-track',
    meaning:
      'KNOWN RESIDUAL: data.json says in-place but the bake carries a varying root translation track; the census measures the track and does not relabel data.json',
  },
  'in-place|in-place': {
    code: 'inplace-trackless',
    meaning: 'data.json in-place and no baked root track at all — agreement (no root motion in the bake either)',
  },
  'None|camera': {
    code: 'none-camera',
    meaning:
      'data.json carries no rootMotion label and the measured clip animates no Armature bone (cinematic camera/prop path) — agreement in substance',
  },
  'None|in-place': {
    code: 'none-character-trackless',
    meaning:
      'KNOWN RESIDUAL: no data.json rootMotion label, but the GLB bakes an Armature-driven character clip with no root track (Air/AirDown/Hit_Add/SwingFailDown)',
  },
  'None|non-baked': {
    code: 'none-non-baked',
    meaning: 'no data.json rootMotion label and the clip was never baked into the GLB (non-character quality)',
  },
}

// Pure reconciliation. Returns { clips, crossTab, decomposition, eligibility,
// problems } — `problems` non-empty means the reconciliation is broken.
export function buildReconciliation(census, data) {
  const problems = []
  const byNameCensus = new Map(census.census.map((e) => [e.clip, e]))
  const byNameData = new Map(data.clips.map((c) => [c.name, c]))

  const clips = []
  const crossTab = {} // `${djLabel}|${measured}` -> count
  const resolutionCounts = {}

  // every data.json clip gets exactly one row
  for (const d of data.clips) {
    const dj = djLabelOf(d)
    const e = byNameCensus.get(d.name)
    const measured = e ? e.rootMotionClass : 'non-baked'
    const key = `${dj}|${measured}`
    crossTab[key] = (crossTab[key] || 0) + 1

    // the resolution: known pair, or a hard problem
    const res = RESOLUTIONS[key]
    if (!res) problems.push(`no resolution rule for ${d.name}: data.json=${dj} measured=${measured}`)

    // expected residual membership, checked BY NAME — a residual code must
    // name exactly the documented clips (no new strays, none missing)
    if (key === 'in-place|RootT' && !KNOWN_INPLACE_ANIMATED.includes(d.name)) {
      problems.push(`in-place-animated-track residual on an UNDOCUMENTED clip: ${d.name}`)
    }
    if (key === 'None|in-place' && !KNOWN_NONE_CHARACTER_TRACKLESS.includes(d.name)) {
      problems.push(`none-character-trackless residual on an UNDOCUMENTED clip: ${d.name}`)
    }
    if (key === 'in-place|in-place' && !KNOWN_INPLACE_TRACKLESS.includes(d.name)) {
      problems.push(`in-place-trackless on an UNDOCUMENTED clip: ${d.name}`)
    }

    // eligibility: recomputed INDEPENDENTLY here (measured class drives it),
    // then cross-checked against the census's own verdict
    const indep = eligibility({ rootMotionClass: measured, dataJsonRootMotion: d.rootMotion })
    if (e && indep.playerEligible !== e.playerEligible) {
      problems.push(`eligibility disagreement on ${d.name}: census=${e.playerEligible} recomputed=${indep.playerEligible}`)
    }
    if (!res) continue // don't emit a row with an unknown resolution; problems already carries it

    clips.push({
      clip: d.name,
      dataJsonLabel: dj,
      dataJsonRootSource: d.rootSource,
      dataJsonRootCurve: d.rootCurve,
      dataJsonQuality: d.quality,
      measuredClass: measured,
      isBaked: !!e,
      playerEligible: indep.playerEligible,
      eligibilityReason: indep.reason,
      resolution: res.code,
      resolutionMeaning: res.meaning,
    })
  }
  for (const [key, r] of Object.entries(RESOLUTIONS)) {
    resolutionCounts[r.code] = clips.filter((c) => c.resolution === r.code).length
    if (resolutionCounts[r.code] === 0) problems.push(`resolution rule ${r.code} (${key}) matched no clip (stale rule?)`)
  }
  // residual completeness: each documented residual clip must actually carry
  // its residual code (the sets match exactly, both directions)
  for (const n of KNOWN_INPLACE_ANIMATED) {
    const row = clips.find((c) => c.clip === n)
    if (!row || row.resolution !== 'inplace-animated-track') problems.push(`documented residual ${n} not resolved as inplace-animated-track`)
  }
  for (const n of KNOWN_NONE_CHARACTER_TRACKLESS) {
    const row = clips.find((c) => c.clip === n)
    if (!row || row.resolution !== 'none-character-trackless') problems.push(`documented residual ${n} not resolved as none-character-trackless`)
  }
  for (const n of KNOWN_INPLACE_TRACKLESS) {
    const row = clips.find((c) => c.clip === n)
    if (!row || row.resolution !== 'inplace-trackless') problems.push(`documented residual ${n} not resolved as inplace-trackless`)
  }
  // census rows not covered by any data.json clip (name drift)
  for (const e of census.census) if (!byNameData.has(e.clip)) problems.push(`census clip absent from data.json: ${e.clip}`)

  // ---------- the three label decomposition equations ----------
  const djLabels = { RootT: 0, 'in-place': 0, None: 0 }
  for (const d of data.clips) djLabels[djLabelOf(d)]++
  const decomposition = {
    RootT: { total: djLabels.RootT, exact: crossTab['RootT|RootT'] || 0, residual: 0, note: 'every RootT-labeled clip measures as an animated root track' },
    'in-place': {
      total: djLabels['in-place'],
      constantFamily: crossTab['in-place|ConstantT'] || 0,
      animatedTrack: crossTab['in-place|RootT'] || 0,
      trackless: crossTab['in-place|in-place'] || 0,
    },
    None: {
      total: djLabels.None,
      camera: crossTab['None|camera'] || 0,
      characterTrackless: crossTab['None|in-place'] || 0,
      nonBaked: crossTab['None|non-baked'] || 0,
    },
  }
  // hard-check the equations
  if (decomposition.RootT.total !== decomposition.RootT.exact) problems.push(`RootT decomposition broken: ${decomposition.RootT.total} != ${decomposition.RootT.exact}`)
  if (decomposition['in-place'].total !== decomposition['in-place'].constantFamily + decomposition['in-place'].animatedTrack + decomposition['in-place'].trackless) {
    problems.push(`in-place decomposition broken: ${decomposition['in-place'].total} != ${decomposition['in-place'].constantFamily}+${decomposition['in-place'].animatedTrack}+${decomposition['in-place'].trackless}`)
  }
  if (decomposition.None.total !== decomposition.None.camera + decomposition.None.characterTrackless + decomposition.None.nonBaked) {
    problems.push(`None decomposition broken: ${decomposition.None.total} != ${decomposition.None.camera}+${decomposition.None.characterTrackless}+${decomposition.None.nonBaked}`)
  }
  if (clips.length !== data.clips.length) problems.push(`reconciliation covers ${clips.length} clips, data.json has ${data.clips.length}`)

  // ---------- baked status vs player eligibility, kept separate ----------
  const eligibilityTable = {
    bakedInGlb: clips.filter((c) => c.isBaked).length,
    notBaked: clips.filter((c) => !c.isBaked).length,
    playerEligible: clips.filter((c) => c.playerEligible).length,
    notPlayerEligible: clips.filter((c) => !c.playerEligible).length,
    // the full 2x2: baked x eligible
    bakedAndEligible: clips.filter((c) => c.isBaked && c.playerEligible).length,
    bakedButIneligible: clips.filter((c) => c.isBaked && !c.playerEligible).length, // the 55 camera path clips
    notBakedButEligible: clips.filter((c) => !c.isBaked && c.playerEligible).length, // must be 0
    notBakedAndIneligible: clips.filter((c) => !c.isBaked && !c.playerEligible).length, // the 13 non-character
  }
  if (eligibilityTable.notBakedButEligible !== 0) problems.push(`non-baked clips marked player-eligible: ${eligibilityTable.notBakedButEligible}`)
  if (eligibilityTable.bakedAndEligible + eligibilityTable.bakedButIneligible !== eligibilityTable.bakedInGlb) problems.push('baked eligibility 2x2 does not sum')
  if (eligibilityTable.playerEligible + eligibilityTable.notPlayerEligible !== clips.length) problems.push('eligibility totals do not sum')

  return { clips, crossTab, resolutionCounts, decomposition, eligibilityTable, problems, resolutionMeanings: RESOLUTIONS }
}
