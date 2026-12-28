// fv_clip_census.mjs — FV-47 CLI: build the machine-readable census from the
// canonical pipeline (GLB + data.json), verify all counts, and fail hard on
// inconsistency. Output: assets/verify/fv47_census.json (reproducible artifact).
import fs from 'node:fs';
import path from 'node:path';
import { buildCensus, VARIATION_EPS } from './fv47_census_lib.mjs';

const GLB = 'assets/spiderman-animations.glb';
const DATA = 'assets/data.json';
const OUT = 'assets/verify/fv47_census.json';

const result = await buildCensus(GLB, DATA);

console.log('=== FV-47 measured class counts (from GLB track data) ===');
console.log(result.measuredClasses);
console.log('data.json labels:', result.dataJsonLabels);
console.log('GLB animations:', result.glbAnimations, '/ data.json clips:', result.dataJsonClips, '/ non-baked:', result.nonBaked.length);
console.log('variation threshold (gap-derived):', VARIATION_EPS);

console.log('\n=== residual label deltas (data.json stays canonical; measured facts recorded) ===');
for (const [k, v] of Object.entries(result.residuals)) {
  if (v.length) console.log(`${k} (${v.length}):`, v.join(', '));
}

console.log('\n=== constant-track family (measured exactly constant) ===');
const constants = result.census.filter((e) => e.rootMotionClass === 'ConstantT');
console.log(constants.length, 'clips:', constants.map((c) => c.clip).join(', '));

console.log('\n=== partial-axis check (data.json partial:xyz vs measured varying axes) ===');
const partials = result.census.filter((e) => (e.dataJsonRootCurve || '').startsWith('partial:'));
let partialProblems = 0;
for (const p of partials) {
  const djAxes = p.dataJsonRootCurve.slice('partial:'.length).split('');
  const measured = p.rootTVaryingAxes;
  const ok = djAxes.every((a) => measured.includes(a));
  if (!ok) { partialProblems++; console.log(`  PARTIAL MISMATCH: ${p.clip} dj=${p.dataJsonRootCurve} measured=${measured.join('')}`); }
}
console.log(`partial-axis clips: ${partials.length}, axis mismatches: ${partialProblems}`);
if (partialProblems) result.problems.push(`partial-axis axis sets disagree with measurement on ${partialProblems} clips`);

// RootT travel sanity: every RootT clip travels or bobs measurably
const smallestAnimated = result.census.filter((e) => e.rootMotionClass === 'RootT').sort((a, b) => a.rootTVariation - b.rootTVariation).slice(0, 5);
console.log('\nsmallest 5 animated (RootT) tracks by variation:');
for (const e of smallestAnimated) console.log(`  ${e.clip}: variation=${e.rootTVariation} xz=${e.rootTXZTravel} y=${e.rootTYRange}`);

console.log('\n=== problems ===');
if (result.problems.length) for (const p of result.problems) console.log(' -', p);
else console.log('none');

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({
  task: 'fv-47',
  generatedFrom: { glb: GLB, dataJson: DATA },
  glbSha256Prefix: 'a1407780',
  variationThreshold: VARIATION_EPS,
  glbAnimations: result.glbAnimations,
  dataJsonClips: result.dataJsonClips,
  measuredClasses: result.measuredClasses,
  dataJsonLabels: result.dataJsonLabels,
  residuals: result.residuals,
  problems: result.problems,
  nonBaked: result.nonBaked,
  constantTrackClips: constants.map((c) => c.clip),
  census: result.census,
}, null, 1));
console.log('\nwrote', OUT);
process.exit(result.problems.length ? 2 : 0);
