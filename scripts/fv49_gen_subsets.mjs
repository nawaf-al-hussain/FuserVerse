#!/usr/bin/env node
// fv49_gen_subsets.mjs — FV-49 deterministic family-subset generator (approach C).
//
// Derives one animation subset GLB per gameplay family from the canonical GLB
// (assets/spiderman-animations.glb, sha256[:8] a1407780) + assets/data.json.
// Node/skin/mesh/texture data is kept COMPLETE — only animations (and the
// accessors only those animations referenced) are pruned, with usage-counted,
// surgical disposal that never touches skin/mesh/texture data (textures are
// never disposed; see fv49_lib.mjs for the measured rationale).
//
// Family membership comes from data.json's own vocabulary (layerName +
// name-prefix table + quality) — see fv49_lib.mjs familyOf() — and is verified
// against the measured fv47 census: all 55 measured camera-path clips must map
// to 'cinematic' and no measured character clip may. Drift = hard failure.
//
// Determinism: every family file is produced by an independent, identical
// pipeline (fresh canonical parse → same prune → same write). No timestamps,
// no randomness, no map-order dependence. Reproduced byte-identically on a
// second run (sha256-stable — asserted by test/fv49-loading.test.mjs and
// recorded in assets/verify/fv49_benchmark.json).
//
// Usage: node scripts/fv49_gen_subsets.mjs [outDir]   (default: out/fv49)

import fs from 'node:fs';
import path from 'node:path';
import {
  CANONICAL_GLB, DATA_JSON, GLB_BYTES, OUT_DIR,
  loadCatalog, loadCensus, verifyFamilyMapping, readCanonicalGlbNames,
  generateAllFamilySubsets, FAMILY_ORDER,
} from './fv49_lib.mjs';

const outDir = process.argv[2] || OUT_DIR;

const glbBuf = fs.readFileSync(CANONICAL_GLB);
const glbSha = await import('node:crypto').then(({ createHash }) => createHash('sha256').update(glbBuf).digest('hex'));
if (!glbSha.startsWith('a1407780')) {
  throw new Error(`canonical GLB sha256 ${glbSha.slice(0, 8)} != a1407780 — refusing to derive subsets from a foreign file`);
}
const dataJson = loadCatalog();
if (dataJson.clips.length !== 357 || dataJson.bakedCount !== 344) {
  throw new Error(`data.json shape drifted: clips=${dataJson.clips.length} bakedCount=${dataJson.bakedCount}, expected 357/344`);
}

console.log(`FV-49 family-subset generator`);
console.log(`  canonical GLB : ${CANONICAL_GLB}`);
console.log(`                 ${glbBuf.length} bytes, sha256[:8] ${glbSha.slice(0, 8)} (verified a1407780)`);
console.log(`  data.json     : ${DATA_JSON} (${dataJson.clips.length} clips, ${dataJson.bakedCount} baked)`);
console.log(`  output dir    : ${outDir}`);
console.log('');

const bakedNames = readCanonicalGlbNames();
const verify = verifyFamilyMapping(dataJson, loadCensus().census);
console.log(`  family mapping verified against fv47 measured census: ${verify.cameraClips} camera-class clips → 'cinematic', 0 character clips mapped there`);
console.log(`  family sizes (data.json membership): ${FAMILY_ORDER.map((f) => `${f}=${verify.families[f]}`).join(' ')}`);
console.log('');

const { manifest } = await generateAllFamilySubsets(outDir, { dataJson, bakedNames });

let totalBytes = 0;
let totalClips = 0;
console.log('  family        clips  bytes        sha256[:8]   file');
for (const m of manifest) {
  totalBytes += m.bytes;
  totalClips += m.clipCount;
  console.log(
    `  ${m.family.padEnd(13)} ${String(m.clipCount).padStart(5)}  ${String(m.bytes).padStart(10)}  ${m.sha256.slice(0, 8)}   subset-${m.family}.glb`,
  );
}
console.log('');
console.log(`  ${manifest.length} subsets, ${totalClips} baked clips total (membership counted once per family), ${totalBytes} bytes total`);
console.log(`  canonical whole-GLB transfer for comparison: ${GLB_BYTES} bytes`);
console.log('  note: per-family fixed payload (~5.3 MB node/skin/mesh/texture set) repeats per family; a runtime loads ONLY the families a state needs.');
console.log('done.');
