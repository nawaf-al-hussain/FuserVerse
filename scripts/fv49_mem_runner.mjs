#!/usr/bin/env node
// fv49_mem_runner.mjs — FV-49 child-process memory measurement runner.
//
// Spawned by scripts/fv49_benchmark.mjs (and by test/fv49-loading.test.mjs for
// the dispose check) with `node --expose-gc` so every measurement starts from
// a clean heap. Prints exactly one line starting with 'FV49JSON:' containing
// the measurement result (all other output is library chatter on stderr).
//
// Modes:
//   gltfloader-full         approach A (three-native): stripped full GLB →
//                           GLTFLoader.parse → all 344 clips constructed.
//   store-all               approach A (store-based): canonical GLB → NodeIO →
//                           runtime graph + buildAll() (all 344 clips eager).
//   store-10 <namesJSON>    approach B: canonical GLB → NodeIO → graph + 10
//                           lazily-constructed clips.
//   family <family>         approach C: family subset GLB → NodeIO → graph +
//                           all of that family's clips constructed.
//   cycles <family>         10× (parse subset → build graph → construct all
//                           family clips → mixer actions → update → dispose →
//                           gc) with a heap sample per cycle.

import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import {
  CANONICAL_GLB, OUT_DIR, FV49ClipStore, parseWithGLTFLoader,
} from './fv49_lib.mjs';

const hasGC = typeof global.gc === 'function';
const gc = () => { if (hasGC) global.gc(); };

function sample(label, stages, t0) {
  const m = process.memoryUsage();
  stages.push({
    label,
    tMs: +(performance.now() - t0).toFixed(1),
    heapUsed: m.heapUsed,
    heapTotal: m.heapTotal,
    arrayBuffers: m.arrayBuffers,
    external: m.external,
    rss: m.rss,
  });
}

function subsetPath(family) {
  return `${OUT_DIR}/subset-${family}.glb`;
}

async function main() {
  const [mode, arg] = process.argv.slice(2);
  const t0 = performance.now();
  const stages = [];
  const extra = { mode, arg: arg || null, gcAvailable: hasGC };
  gc();
  sample('baseline', stages, t0);

  const io = new NodeIO();

  if (mode === 'gltfloader-full') {
    // approach A, three-native: the texture-free headless copy of the whole GLB.
    let buf = fs.readFileSync(`${OUT_DIR}/stripped/stripped-full.glb`);
    let ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    buf = null; // a real consumer drops its read buffer; the loader keeps its own chunks
    sample('bytesRead', stages, t0);
    const gltf = await parseWithGLTFLoader(ab);
    ab = null; // drop the caller's reference before the retention sample
    sample('parsed', stages, t0);
    extra.clips = gltf.animations.length;
    extra.sceneObjects = (() => { let n = 0; gltf.scene.traverse(() => n++); return n; })();
    gc(); gc(); // second pass clears weak handles for stable external-memory numbers
    sample('afterGC', stages, t0);
  } else if (mode === 'store-all') {
    // approach A, store-based eager: isolates eager clip-construction cost.
    const doc = await io.read(CANONICAL_GLB);
    sample('parsed', stages, t0);
    const store = new FV49ClipStore(doc);
    const graph = store.buildRuntimeGraph();
    store.buildAll();
    const mixer = new THREE.AnimationMixer(graph);
    for (const name of store.list()) mixer.clipAction(store.get(name));
    mixer.update(0.016);
    sample('constructed', stages, t0);
    extra.clips = store.clipsBuilt;
    extra.tracks = store.tracksBuilt;
    gc(); gc();
    sample('afterGC', stages, t0);
  } else if (mode === 'store-10') {
    // approach B: whole-GLB parse + a fixed set of lazily-constructed clips.
    const names = JSON.parse(arg);
    const doc = await io.read(CANONICAL_GLB);
    sample('parsed', stages, t0);
    const store = new FV49ClipStore(doc);
    const graph = store.buildRuntimeGraph();
    const mixer = new THREE.AnimationMixer(graph);
    for (const name of names) mixer.clipAction(store.get(name));
    mixer.update(0.016);
    sample('constructed', stages, t0);
    extra.clips = store.clipsBuilt;
    extra.names = names;
    gc(); gc();
    sample('afterGC', stages, t0);
  } else if (mode === 'family') {
    // approach C: one family subset parsed + all of its clips constructed.
    const buf = fs.readFileSync(subsetPath(arg));
    sample('bytesRead', stages, t0);
    const doc = await io.read(subsetPath(arg));
    sample('parsed', stages, t0);
    const store = new FV49ClipStore(doc);
    const graph = store.buildRuntimeGraph();
    store.buildAll();
    const mixer = new THREE.AnimationMixer(graph);
    for (const name of store.list()) mixer.clipAction(store.get(name));
    mixer.update(0.016);
    sample('constructed', stages, t0);
    extra.clips = store.clipsBuilt;
    extra.tracks = store.tracksBuilt;
    extra.bytes = buf.length;
    gc(); gc();
    sample('afterGC', stages, t0);
  } else if (mode === 'cycles') {
    // repeated load/dispose cycles: heap must return to the cycle-1 baseline.
    // stages[0] ('baseline') is the pre-cycle heap; every cycle samples its
    // own post-gc memory into extra.*AfterCycle (heapUsed AND arrayBuffers —
    // the doc's typed arrays live outside the V8 heap, so the footprint
    // heapUsed + arrayBuffers is the honest dispose metric).
    const heapAfterCycle = [];
    const abAfterCycle = [];
    let cycle1 = null;
    let cycle1Footprint = null;
    for (let cycle = 1; cycle <= 10; cycle++) {
      const doc = await io.read(subsetPath(arg));
      const store = new FV49ClipStore(doc);
      const graph = store.buildRuntimeGraph();
      store.buildAll();
      const mixer = new THREE.AnimationMixer(graph);
      for (const name of store.list()) mixer.clipAction(store.get(name));
      mixer.update(0.016);
      // dispose: stop + uncache everything, drop doc/graph/clip references
      mixer.stopAllAction();
      mixer.uncacheRoot(graph);
      store.dispose();
      // settle: gc, yield to the event loop so typed-array finalizers run,
      // then gc again — measures what a settled runtime would retain
      gc();
      await new Promise((r) => setTimeout(r, 20));
      gc(); gc();
      const m = process.memoryUsage();
      heapAfterCycle.push(m.heapUsed);
      abAfterCycle.push(m.arrayBuffers);
      if (cycle === 1) { cycle1 = m.heapUsed; cycle1Footprint = m.heapUsed + m.arrayBuffers; }
    }
    extra.heapAfterCycle = heapAfterCycle;
    extra.arrayBuffersAfterCycle = abAfterCycle;
    extra.footprintAfterCycle = heapAfterCycle.map((h, i) => h + abAfterCycle[i]);
    extra.cycle1 = cycle1;
    extra.cycle1Footprint = cycle1Footprint;
    extra.cycle10 = heapAfterCycle[9];
    extra.cycle10Footprint = extra.footprintAfterCycle[9];
    extra.retainedDelta = heapAfterCycle[9] - cycle1;
    extra.retainedDeltaPct = +((heapAfterCycle[9] - cycle1) / cycle1 * 100).toFixed(2);
    extra.retainedDeltaFootprint = extra.footprintAfterCycle[9] - cycle1Footprint;
    extra.retainedDeltaFootprintPct = +((extra.footprintAfterCycle[9] - cycle1Footprint) / cycle1Footprint * 100).toFixed(2);
  } else {
    throw new Error(`unknown mode '${mode}'`);
  }

  console.log('FV49JSON:' + JSON.stringify({ stages, extra }));
}

main().catch((err) => {
  console.error('FV49 runner failed:', err && err.stack || err);
  process.exit(1);
});
