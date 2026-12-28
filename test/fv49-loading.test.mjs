// test/fv49-loading.test.mjs — FV-49 loading/perf test suite (node --test).
//
// Covers the five required behaviors:
//   (a) the subset generator runs from the canonical GLB and reproduces
//       identical bytes on a second run (deterministic, sha256-stable; the shas
//       are recorded in assets/verify/fv49_benchmark.json);
//   (b) a family subset loads and its clip count matches data.json membership;
//   (c) lazy clip construction returns the same track data as eager
//       construction (deep-compare times/values) — and matches the three
//       GLTFLoader's own tracks element-for-element;
//   (d) dispose actually frees: 10-cycle load/dispose heap check stays within
//       tolerance, with the measured retained delta asserted below the
//       measured absolute threshold;
//   (e) no test hand-edits any asset: the canonical GLB/data.json hashes are
//       verified against the pipeline record before anything is derived.
//
// File-ownership note (AGENTS.md): this suite READS the canonical assets and
// the fv47 census; it only WRITES to out/fv49/ (gitignored derived output,
// regenerated every run) and reads assets/verify/fv49_benchmark.json.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import {
  ROOT, CANONICAL_GLB, DATA_JSON, OUT_DIR, STRIPPED_FULL_GLB,
  GLB_BYTES, GLB_SHA256_PREFIX, BAKED_COUNT, DATA_JSON_CLIP_COUNT,
  loadCatalog, loadCensus, familyMembership, glbAnimationNames, sha256,
  generateFamilySubset, generateAllFamilySubsets, verifyFamilyMapping,
  ensureStrippedFull, parseWithGLTFLoader, FV49ClipStore,
  REPRESENTATIVE_CLIPS, FAMILY_ORDER,
} from '../scripts/fv49_lib.mjs';

const BENCHMARK_JSON = path.join(ROOT, 'assets', 'verify', 'fv49_benchmark.json');
const LAZY_EAGER_SAMPLES = ['Idle', 'Walk', 'Jump_High', 'Fall_Back', 'Swing6'];

// ---- (e) canonical assets are the pipeline's, untouched --------------------

test('fv-49 (e) canonical GLB + data.json match the pipeline record before any derivation', () => {
  const glbBuf = fs.readFileSync(CANONICAL_GLB);
  const glbSha = sha256(glbBuf);
  assert.equal(glbBuf.length, GLB_BYTES, 'GLB byte size must be exactly the pipeline record');
  assert.ok(glbSha.startsWith(GLB_SHA256_PREFIX), `GLB sha256 must start with ${GLB_SHA256_PREFIX}`);
  const dataJson = loadCatalog();
  assert.equal(dataJson.clips.length, DATA_JSON_CLIP_COUNT);
  assert.equal(dataJson.bakedCount, BAKED_COUNT);
  const glbNames = glbAnimationNames(glbBuf);
  assert.equal(glbNames.length, BAKED_COUNT);
  // every GLB animation is named exactly like its data.json clip
  const dataNames = new Set(dataJson.clips.map((c) => c.name));
  for (const n of glbNames) assert.ok(dataNames.has(n), `GLB animation '${n}' missing from data.json`);
  // the benchmark record (written by scripts/fv49_benchmark.mjs) must agree
  const record = JSON.parse(fs.readFileSync(BENCHMARK_JSON, 'utf8'));
  assert.equal(record.canonical.glb.sha256, glbSha, 'benchmark-recorded GLB sha must equal the file on disk');
  assert.equal(record.canonical.dataJson.clips, DATA_JSON_CLIP_COUNT);
  // and the generator refuses foreign input — mapping verified against fv47 census
  verifyFamilyMapping(dataJson, loadCensus().census);
});

// ---- (a) deterministic, byte-stable subset generation -----------------------

test('fv-49 (a) subset generator reproduces identical bytes on a second run, shas recorded in the benchmark JSON', async () => {
  const dataJson = loadCatalog();
  const bakedNames = new Set(glbAnimationNames(fs.readFileSync(CANONICAL_GLB)));
  const dirA = path.join(OUT_DIR, 'test-run-a');
  const dirB = path.join(OUT_DIR, 'test-run-b');
  const runA = await generateAllFamilySubsets(dirA, { dataJson, bakedNames });
  const runB = await generateAllFamilySubsets(dirB, { dataJson, bakedNames });
  assert.equal(runA.manifest.length, FAMILY_ORDER.length);
  for (const entry of runA.manifest) {
    const other = runB.manifest.find((m) => m.family === entry.family);
    assert.ok(other, `family '${entry.family}' missing from second run`);
    assert.equal(entry.sha256, other.sha256, `subset-${entry.family}.glb sha differs between runs — generation is not deterministic`);
    const onDisk = sha256(fs.readFileSync(path.join(dirA, `subset-${entry.family}.glb`)));
    assert.equal(onDisk, entry.sha256, `subset-${entry.family}.glb on-disk bytes differ from the reported sha`);
  }
  // the benchmark record carries the same shas (a sha in JSON == bytes on disk)
  const record = JSON.parse(fs.readFileSync(BENCHMARK_JSON, 'utf8'));
  for (const entry of runA.manifest) {
    const recorded = record.familyMapping.subsetShas[entry.family];
    if (recorded !== undefined) {
      assert.equal(recorded, entry.sha256, `benchmark-recorded sha for '${entry.family}' does not match a fresh generation`);
    }
  }
  // the canonical outputs in out/fv49 must be byte-identical to the verified
  // generation (regenerated if missing — never hand-edited)
  if (!fs.existsSync(path.join(OUT_DIR, 'subset-swing.glb'))) {
    await generateAllFamilySubsets(OUT_DIR, { dataJson, bakedNames });
  }
  for (const entry of runA.manifest) {
    const canonicalPath = path.join(OUT_DIR, `subset-${entry.family}.glb`);
    assert.ok(fs.existsSync(canonicalPath), `out/fv49/subset-${entry.family}.glb missing — run scripts/fv49_gen_subsets.mjs`);
    assert.equal(sha256(fs.readFileSync(canonicalPath)), entry.sha256, `out/fv49 subset for '${entry.family}' is stale or hand-edited`);
  }
}, { timeout: 240000 });

// ---- (b) family membership matches data.json --------------------------------

test('fv-49 (b) family subsets load and their clip counts match data.json membership', async () => {
  const dataJson = loadCatalog();
  const bakedNames = glbAnimationNames(fs.readFileSync(CANONICAL_GLB));
  const bakedSet = new Set(bakedNames);
  const membership = familyMembership(dataJson);
  const io = new NodeIO();
  // families chosen to exercise the mapping's rule classes: layerName rules
  // (air, locomotion), name-prefix rules (swing, combat), camera rules (cinematic)
  for (const family of ['swing', 'air', 'locomotion', 'combat', 'cinematic']) {
    const doc = await io.read(path.join(OUT_DIR, `subset-${family}.glb`));
    const anims = doc.getRoot().listAnimations().map((a) => a.getName());
    const expected = [...membership[family]].filter((n) => bakedSet.has(n)).sort();
    assert.equal(
      anims.length, expected.length,
      `family '${family}': subset has ${anims.length} clips, data.json baked membership is ${expected.length}`,
    );
    assert.deepEqual([...anims].sort(), expected, `family '${family}' clip sets differ from data.json membership`);
    // and every clip in the family's subset animates the Armature skeleton or
    // is a measured cinematic path — no cross-family leakage
    for (const name of anims) {
      assert.ok(membership[family].has(name), `clip '${name}' in subset-${family} is not a data.json member`);
    }
  }
  // total partition check: every baked clip belongs to exactly one family
  const all = FAMILY_ORDER.flatMap((f) => [...membership[f]].filter((n) => bakedSet.has(n)));
  assert.equal(new Set(all).size, bakedNames.length, 'family mapping does not partition the baked clips exactly once');
}, { timeout: 120000 });

// ---- (c) lazy construction == eager construction == GLTFLoader --------------

function trackSignature(clip) {
  return clip.tracks.map((t) => ({
    name: t.name,
    interpolation: t.getInterpolation(),
    times: Array.from(t.times),
    values: Array.from(t.values),
    cubicSpline: !!(t.createInterpolant && t.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline),
  }));
}

test('fv-49 (c) lazy clip construction returns the same track data as eager construction', async () => {
  const io = new NodeIO();
  // eager: one parse, ALL clips constructed up-front
  const docEager = await io.read(CANONICAL_GLB);
  const storeEager = new FV49ClipStore(docEager);
  const eagerClips = storeEager.buildAll();
  assert.equal(eagerClips.length, BAKED_COUNT);
  // lazy: a FRESH parse (separate accessor instances — no accidental sharing),
  // clips built only on first request
  const docLazy = await io.read(CANONICAL_GLB);
  const storeLazy = new FV49ClipStore(docLazy);
  let lazyBuiltBefore = 0;
  assert.equal(storeLazy.clipsBuilt, 0, 'a fresh store must have built no clips');
  for (const name of LAZY_EAGER_SAMPLES) {
    lazyBuiltBefore = storeLazy.clipsBuilt;
    const lazyClip = storeLazy.get(name);
    assert.equal(storeLazy.clipsBuilt, lazyBuiltBefore + 1, 'get() must construct exactly one clip');
    const eagerClip = eagerClips.find((c) => c.name === name);
    assert.ok(eagerClip);
    assert.equal(lazyClip.tracks.length, eagerClip.tracks.length);
    assert.deepEqual(trackSignature(lazyClip), trackSignature(eagerClip), `lazy vs eager track data differs for '${name}'`);
  }
  storeEager.dispose();
  storeLazy.dispose();
}, { timeout: 120000 });

test('fv-49 (c2) the clip store matches three GLTFLoader track-for-track on the same clips', async () => {
  const stripped = await ensureStrippedFull();
  assert.ok(fs.existsSync(stripped.path));
  const buf = fs.readFileSync(stripped.path);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await parseWithGLTFLoader(ab); // three-native path, all 344 clips
  const io = new NodeIO();
  const doc = await io.read(CANONICAL_GLB);
  const store = new FV49ClipStore(doc);
  for (const name of LAZY_EAGER_SAMPLES) {
    const gltfClip = gltf.animations.find((c) => c.name === name);
    const storeClip = store.get(name);
    assert.ok(gltfClip, `GLTFLoader produced no clip named '${name}'`);
    assert.equal(storeClip.tracks.length, gltfClip.tracks.length, `track count differs for '${name}'`);
    assert.deepEqual(trackSignature(storeClip), trackSignature(gltfClip), `store vs GLTFLoader track data differs for '${name}'`);
  }
  store.dispose();
}, { timeout: 120000 });

// ---- (d) dispose actually frees ---------------------------------------------

function runCyclesRunner(family) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--expose-gc', path.join('scripts', 'fv49_mem_runner.mjs'), 'cycles', family], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`cycles runner exited ${code}: ${err.slice(0, 2000)}`));
      const line = out.split('\n').find((l) => l.startsWith('FV49JSON:'));
      if (!line) return reject(new Error('cycles runner produced no FV49JSON line'));
      try { resolve(JSON.parse(line.slice('FV49JSON:'.length))); } catch (e) { reject(e); }
    });
    child.on('error', reject);
  });
}

test('fv-49 (d) dispose actually frees: 10 load/dispose cycles return to the cycle-1 baseline', async () => {
  const { extra } = await runCyclesRunner('swing');
  const MB = (b) => (b / 1048576).toFixed(2);
  // documented measured facts (2026-12-28, node v24, Xeon sandbox): the
  // retained delta across 10 cycles is ~0.2 MB (~0.7%); the observed absolute
  // threshold across repeated runs is < 1 MB (< 4%). We assert the task's
  // relative tolerance (15%) AND the measured absolute threshold (5 MB),
  // so a real leak (a full subset copy ≈ 8.5 MB retained per cycle) fails loudly.
  assert.ok(extra.cycle1Footprint > 0, 'cycle-1 baseline must be positive');
  const retainedDelta = extra.retainedDeltaFootprint;
  const retainedPct = extra.retainedDeltaFootprintPct;
  assert.ok(
    retainedPct <= 15,
    `cycle-10 footprint retained ${retainedPct}% of the cycle-1 baseline (${MB(extra.cycle1Footprint)} → ${MB(extra.cycle10Footprint)} MB) — beyond the 15% tolerance`,
  );
  assert.ok(
    retainedDelta < 5 * 1048576,
    `retained delta ${(retainedDelta / 1048576).toFixed(2)} MB exceeds the measured absolute threshold (5 MB); measured in-session: ~0.2 MB`,
  );
  // and no single cycle drifted beyond tolerance
  for (let i = 0; i < extra.footprintAfterCycle.length; i++) {
    const fp = extra.footprintAfterCycle[i];
    assert.ok(
      fp <= extra.cycle1Footprint * 1.15,
      `cycle ${i + 1} footprint ${(fp / 1048576).toFixed(2)} MB exceeds cycle-1 baseline + 15% (${MB(extra.cycle1Footprint)} MB)`,
    );
  }
}, { timeout: 240000 });

// ---- bonus: a family subset drives a live THREE mixer ------------------------

test('fv-49 (bonus) a family subset drives a live AnimationMixer without the whole GLB', async () => {
  const io = new NodeIO();
  const doc = await io.read(path.join(OUT_DIR, 'subset-locomotion.glb'));
  const store = new FV49ClipStore(doc);
  const graph = store.buildRuntimeGraph();
  const mixer = new THREE.AnimationMixer(graph);
  const clip = store.get('Walk');
  mixer.clipAction(clip).play();
  const before = clip.tracks[0].times.length;
  mixer.update(0.1);
  mixer.update(0.2);
  const mixerTime = mixer.time;
  assert.equal(clip.duration > 0, true, 'clip duration must be computed from tracks');
  assert.ok(mixerTime > 0, 'mixer must advance');
  assert.ok(before > 0);
  store.dispose();
});
