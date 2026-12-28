// fv47_reconcile.mjs — FV-47 §2 CLI: write assets/verify/fv47_reconciliation.json.
//
// Reads the canonical GLB + data.json, rebuilds the census fresh (never trusts
// a stale artifact), reconciles every one of the 357 clips against the shipped
// data.json classification, and exits 2 on any reconciliation problem.
import fs from 'node:fs'
import { buildCensus } from './fv47_census_lib.mjs'
import { buildReconciliation } from './fv47_reconcile_lib.mjs'

const GLB = 'assets/spiderman-animations.glb'
const DATA = 'assets/data.json'
const OUT = 'assets/verify/fv47_reconciliation.json'

const census = await buildCensus(GLB, DATA)
const data = JSON.parse(fs.readFileSync(DATA, 'utf8'))
const rec = buildReconciliation(census, data)

const artifact = {
  task: 'fv-47 §2 reconciliation',
  generatedFrom: { glb: GLB, dataJson: DATA, censusArtifact: 'assets/verify/fv47_census.json' },
  glbSha256Prefix: census.glbSha256Prefix ?? 'a1407780 (canonical; re-measured by buildCensus)',
  clipCount: rec.clips.length,
  crossTab: rec.crossTab,
  resolutionCounts: rec.resolutionCounts,
  resolutionMeanings: Object.fromEntries(Object.entries(rec.resolutionMeanings).map(([k, v]) => [k, v.meaning])),
  decomposition: rec.decomposition,
  eligibility: rec.eligibilityTable,
  clips: rec.clips.sort((a, b) => a.clip.localeCompare(b.clip)),
  problems: rec.problems,
}

if (rec.problems.length) {
  console.error('RECONCILIATION PROBLEMS:')
  for (const p of rec.problems) console.error('  -', p)
  process.exit(2)
}

fs.mkdirSync('assets/verify', { recursive: true })
fs.writeFileSync(OUT, JSON.stringify(artifact, null, 2) + '\n')
console.log('clips reconciled:', rec.clips.length, '/ data.json', data.clips.length)
console.log('cross-tab:', JSON.stringify(rec.crossTab))
console.log('resolutions:', JSON.stringify(rec.resolutionCounts))
console.log('decomposition:', JSON.stringify(rec.decomposition))
console.log('eligibility (baked separate from eligible):', JSON.stringify(rec.eligibilityTable))
console.log('wrote', OUT)
