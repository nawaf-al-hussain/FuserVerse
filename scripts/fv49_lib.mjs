// fv49_lib.mjs — FV-49 loading & performance benchmark library.
//
// Shared machinery for the three loading approaches measured by the FV-49
// benchmark (owner work order §6, task fv-49 in docs/fuserverse/TASKS.md):
//   A. Whole-GLB load, all 344 clips constructed (three-native GLTFLoader path,
//      plus a store-based eager variant for apples-to-apples comparison).
//   B. Whole-GLB parse once, THREE.AnimationClip objects built LAZILY per clip
//      name on first request, cached, disposable (FV49ClipStore).
//   C. Family-specific animation subsets: per-family GLBs pruned from the
//      canonical GLB (animations only — full node/skin/mesh/texture set kept),
//      membership computed from data.json (layerName + name-prefix mapping),
//      verified against the measured fv47 census.
//
// Measured facts this file relies on (all verified by scripts/fv49_probe*.mjs
// during development and by test/fv49-loading.test.mjs):
//   - canonical GLB: assets/spiderman-animations.glb, 51,182,712 bytes,
//     sha256[:8] a1407780, 344 baked animations (data.json bakedCount 344/357).
//   - GLB JSON chunk lists 3 meshes / 2 skins / 4 textures (~4.7 MB of PNGs)
//     and ~41.2 MB of animation accessor bytes — animation data is ~80% of the
//     file, so per-family subsets are dominated by the ~5.3 MB fixed payload.
//   - JOINTS_0 accessors are VEC4 u16, byteStride 8, max joint index 39 (≤ 87);
//     the texture-strip rewrite must leave them byte-identical (verified; do
//     NOT dispose textures — that corrupted skin accessors in a prior attempt).
//   - three GLTFLoader parses the texture-stripped copy headless in Node
//     (no textures to decode; KHR_texture_transform warning is optional-only).
//   - glTF animation samplers: 11,560 LINEAR / 383 CUBICSPLINE / 9 STEP;
//     11,952 channels; 4 'weights' (morph) channels on node 'Spider Fuser'
//     (Armature_First, Point, SelfiePose, StartMC); CUBICSPLINE samplers store
//     3 values per keyframe (in-tangent, value, out-tangent).
//
// Layer rules: this file is FuserVerse-layer benchmark tooling. It reads the
// canonical assets and NEVER writes under assets/ except the sanctioned
// benchmark record assets/verify/fv49_benchmark.json (written by the harness).
// All derived files land in out/fv49/ (gitignored) and are regenerated.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(SCRIPT_DIR, '..');
export const CANONICAL_GLB = path.join(ROOT, 'assets', 'spiderman-animations.glb');
export const DATA_JSON = path.join(ROOT, 'assets', 'data.json');
export const CENSUS_JSON = path.join(ROOT, 'assets', 'verify', 'fv47_census.json');
export const OUT_DIR = path.join(ROOT, 'out', 'fv49');
export const STRIPPED_DIR = path.join(OUT_DIR, 'stripped');
export const STRIPPED_FULL_GLB = path.join(STRIPPED_DIR, 'stripped-full.glb');

export const GLB_BYTES = 51182712;
export const GLB_SHA256_PREFIX = 'a1407780';
export const DATA_JSON_BYTES = 129945;
export const BAKED_COUNT = 344;
export const DATA_JSON_CLIP_COUNT = 357;

// ---------------------------------------------------------------------------
// Family mapping (approach C membership).
//
// Defined from data.json's OWN vocabulary (name prefixes + layerName +
// quality), in first-match order, with a final 'misc' bucket. The mapping is
// *verified* against the measured fv47 census (assets/verify/fv47_census.json):
// every census 'camera'-class clip must land in 'cinematic' and no measured
// character clip may land there (verifyFamilyMapping throws otherwise), so the
// data.json-derived table cannot silently drift from the measured reality.
// 'cinematic' = non-character path clips (cameras/ambient props, no Armature
// bones animated — fv47 measured 55 baked + 13 data.json-only non-character).
// ---------------------------------------------------------------------------

export const FAMILY_ORDER = [
  'locomotion', 'air', 'glide', 'swing', 'wall', 'water', 'wind', 'additive',
  'combat', 'npc', 'emote', 'cinematic', 'misc',
];

// data.json layerName → family (the layer vocabulary data.json itself carries;
// 'Other' — 319 of 357 clips — falls through to the name-prefix rules below).
const LAYER_FAMILY = {
  Locomotion: 'locomotion',
  Air: 'air',
  Glide: 'glide',
  Water: 'water',
  WallCrawl: 'wall',
  Wind: 'wind',
  Additive: 'additive',
};

// Camera/path clips whose names carry no usable prefix (explicit names taken
// verbatim from data.json; exact match, verified against the fv47 census).
const CINEMATIC_EXACT = new Set([
  'Airplane1', 'Airplane2',
  'C_Idle(Legacy)',
  'Catapul',
  'FastShadowMove',
  'MetroMove',
  'NewsFly',
  'Pigeon_Fly_Intro', 'Pigeon_Fly_Intro_Loop',
  'Police', 'PoliceCarSkidIntro', 'PoliceSiren',
  'Recorded', 'Recorded (3)',
  'TrainBlast', 'TrainRunning',
  'Car1', 'Car2', 'Car3',
]);

// Camera/path name prefixes (Cam*/Camera*/*_Cam/*Cam-style suffixes).
const CINEMATIC_PREFIX_RES = [
  /^Cam\d/,      // Cam1..Cam5, Cam3R
  /^Cam_/,       // Cam_1, Cam_2, Cam_3, Cam_AbsWorkout, Cam_C6, Cam_Seq_2, Cam_Seq_2_A
  /^CamCrash$/,
  /^Camera/,     // Camera_Intro, Camera_Intro2, Camera_Intro_Loop
  /_Cam/,        // 1_Cam..8_Cam, CarQteFail_Cam, Seq4_Cam1..4, Success_Cam
  /Cam$/,        // Start2Cam, FightStartCam, WakeupCam
  /Camera$/,     // MapTowerCamera, ReturnCamera
];

// Player-relevant name prefixes, first match wins (vocabulary from the 319
// layerName='Other' clips; regexes anchored at the start of the clip name).
const PREFIX_RULES = [
  [/^Swing/i, 'swing'], // Swing1..16, SwingEnd*, SwingCut*, SwingFail*, Swingfail
  [/^(Walk\d?|Sprint|Idle|Stand|MoonWalk|InjuredWalk|Getup|FootStop|AfterFootStop|Armature_First|CombatIdle|CombatRun)/, 'locomotion'],
  [/^(Air|Jump|Fall|Flip|Land|Crouch|Roll|SlideDown|PauseFlip|ChargeJump|Vault|CornerJump|GroundPoint_Jump)/, 'air'],
  [/^(Water|Swim|drown|FuserSplash)/i, 'water'],
  [/^Glide/, 'glide'],               // GlideL/R/Up/_New*/_Speed/_Start_* (Fly = flight → glide)
  [/^Fly\d?$/, 'glide'],             // Fly, Fly2 (constant-RootT flight family)
  [/^(Wall|Crawl|Corner|Zip|Front_Zip|Pull_Charge|PointLaunch|Pulls)/, 'wall'],
  [/^(Combat|Hit|Fight|Finisher|DashAttack|Baton|Pistol|GranadeThrow|BaseCombo|Fatality|Jmp_Base|Fighting|WebShoot|WebAnim|Amature)/, 'combat'],
  [/^(Thug|Zombie|NPC|hulk|versus|Death|Die|PlayerDeath|ZombieGetup)/i, 'npc'],
  [/^(Bed|Sit|Lay|DancePose|SelfiePose|Gaming|BeanBag|AbsWorkout|PushUpHold|ShoulderWorkout|Sniff|Pizza|SuitUp|WakeUp|Syringe|Canvas|Catapull|Head|HandsFront|Point$|StartMC|Armature)/, 'emote'],
];

// data.json-driven family assignment. `entry` is a data.json clip record.
export function familyOf(name, entry) {
  // 1. data.json's own non-character flag (13 clips; none are baked into the
  //    GLB — they cannot appear in any subset, membership only).
  if (entry && entry.quality === 'non-character') return 'cinematic';
  // 2. camera/path name rules (must precede gameplay prefixes — e.g.
  //    FastShadowMove would otherwise land in glide).
  for (const re of CINEMATIC_PREFIX_RES) if (re.test(name)) return 'cinematic';
  if (CINEMATIC_EXACT.has(name)) return 'cinematic';
  // 3. data.json layerName vocabulary.
  if (entry && entry.layerName && entry.layerName !== 'Other' && LAYER_FAMILY[entry.layerName]) {
    return LAYER_FAMILY[entry.layerName];
  }
  // 4. gameplay name prefixes.
  for (const [re, fam] of PREFIX_RULES) if (re.test(name)) return fam;
  // 5. everything else (bench/take/sequence leftovers with no gameplay family).
  return 'misc';
}

// Membership of every family over data.json. Returns { family: Set(names) }.
export function familyMembership(dataJson) {
  const out = Object.fromEntries(FAMILY_ORDER.map((f) => [f, new Set()]));
  for (const c of dataJson.clips) out[familyOf(c.name, c)].add(c.name);
  return out;
}

// Cross-check the data.json-derived mapping against the measured fv47 census.
// Throws on drift. census entries carry { clip, rootMotionClass }.
export function verifyFamilyMapping(dataJson, censusEntries) {
  const problems = [];
  const camera = censusEntries.filter((e) => e.rootMotionClass === 'camera').map((e) => e.clip);
  const character = censusEntries.filter((e) => e.rootMotionClass !== 'camera' && e.rootMotionClass !== 'non-baked');
  for (const name of camera) {
    const e = dataJson.clips.find((c) => c.name === name);
    if (familyOf(name, e) !== 'cinematic') problems.push(`measured camera clip not mapped to 'cinematic': ${name}`);
  }
  for (const e of character) {
    const dj = dataJson.clips.find((c) => c.name === e.clip);
    if (familyOf(e.clip, dj) === 'cinematic') problems.push(`measured character clip wrongly mapped to 'cinematic': ${e.clip}`);
  }
  const glbNames = new Set(censusEntries.map((e) => e.clip));
  const fam = familyMembership(dataJson);
  const cinematicBaked = [...fam.cinematic].filter((n) => glbNames.has(n));
  if (cinematicBaked.length !== camera.length) {
    problems.push(`cinematic baked membership ${cinematicBaked.length} != measured camera class ${camera.length}`);
  }
  if (problems.length) throw new Error('FV-49 family mapping drifted from the fv47 measured census:\n  ' + problems.join('\n  '));
  return { cameraClips: camera.length, families: Object.fromEntries(FAMILY_ORDER.map((f) => [f, fam[f].size])) };
}

// ---------------------------------------------------------------------------
// Small helpers.
// ---------------------------------------------------------------------------

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function loadCatalog() {
  return JSON.parse(fs.readFileSync(DATA_JSON, 'utf8'));
}

export function loadCensus() {
  return JSON.parse(fs.readFileSync(CENSUS_JSON, 'utf8'));
}

// Animation names straight from the GLB JSON chunk (no full document parse —
// used by tests and the generator for cheap membership checks).
export function glbAnimationNames(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  if (!json.animations) return [];
  return json.animations.map((a) => a.name);
}

export function readCanonicalGlbNames() {
  return new Set(glbAnimationNames(fs.readFileSync(CANONICAL_GLB)));
}

// Deterministic stats over N runs.
export function summarize(runs, unit = 'ms') {
  const xs = [...runs].sort((a, b) => a - b);
  const n = xs.length;
  const median = n % 2 ? xs[(n - 1) / 2] : (xs[n / 2 - 1] + xs[n / 2]) / 2;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  return { n, unit, median: +median.toFixed(3), min: +xs[0].toFixed(3), max: +xs[n - 1].toFixed(3), mean: +mean.toFixed(3) };
}

// Seeded PRNG (mulberry32) — the "5 random others" pick must be reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickRandomNames(names, k, seed, exclude = new Set()) {
  const rng = mulberry32(seed);
  const pool = [...names].filter((n) => !exclude.has(n)).sort();
  const picked = [];
  const used = new Set(exclude);
  while (picked.length < k) {
    const n = pool[Math.floor(rng() * pool.length)];
    if (!used.has(n)) { used.add(n); picked.push(n); }
  }
  return picked;
}

export const REPRESENTATIVE_CLIPS = ['Idle', 'Walk', 'Jump_High', 'Fall_Back', 'Swing6', 'CombatRun'];
export const SWITCH_CLIPS = ['Idle', 'Jump_High', 'Swing6']; // 3 different families: locomotion / air / swing
export const SWITCH_FAMILIES = ['locomotion', 'air', 'swing'];
export const RANDOM_SEED = 49;

// The 10-clip memory set: 6 representative + 4 of the seeded-random five.
export function memoryClipSet(randomFive) {
  return [...REPRESENTATIVE_CLIPS, ...randomFive.slice(0, 4)];
}

// ---------------------------------------------------------------------------
// Approach C: family subsets.
// ---------------------------------------------------------------------------

// Valid 1×1 transparent PNG (70 bytes) — replacement image for the headless
// stripped copies. Assembled once, verified by the probes and by GLTFLoader
// parity in the test suite.
export const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489' +
  '0000000d4944415478da63f8cfc0f00f000301010018dd8db00000000049454e44ae426082',
  'hex',
);

// Strip every material texture slot and shrink every texture's image to the
// 1×1 PNG so three's GLTFLoader can parse the copy headless (no image decode).
// Textures are NOT disposed (that corrupted skin accessors in a prior attempt
// — see file header) and all non-texture data is left untouched; the test
// suite verifies JOINTS_0/WEIGHTS_0/inverseBindMatrices stay byte-identical.
export function stripTexturesForHeadless(doc) {
  const slots = ['setBaseColorTexture', 'setNormalTexture', 'setEmissiveTexture', 'setMetallicRoughnessTexture', 'setOcclusionTexture'];
  let cleared = 0;
  for (const mat of doc.getRoot().listMaterials()) {
    for (const slot of slots) {
      try { if (mat[slot]()) { mat[slot](null); cleared++; } } catch { /* slot absent */ }
    }
  }
  for (const tex of doc.getRoot().listTextures()) {
    tex.setImage(PNG_1X1);
    tex.setMimeType('image/png');
  }
  return { clearedSlots: cleared, texturesRewritten: doc.getRoot().listTextures().length };
}

export async function writeStrippedCopy(outPath) {
  const io = new NodeIO();
  const doc = await io.read(CANONICAL_GLB);
  const info = stripTexturesForHeadless(doc);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);
  const buf = fs.readFileSync(outPath);
  return { path: outPath, bytes: buf.length, sha256: sha256(buf), ...info };
}

// Generate one family's subset GLB: fresh parse of the canonical GLB, dispose
// every animation outside the family, write. Full node/skin/mesh/texture set
// is kept untouched. Fresh parse per family (NodeIO.read ≈ 0.4 s measured) —
// the simplest determinism story: every output file is produced by an
// independent, identical pipeline from the canonical GLB.
// After animations are pruned, the accessors only they referenced (and the
// bufferViews only those accessors used) must be disposed too — the glTF
// writer serializes every accessor still in the document, so skipping this
// step would leave the pruned families' ~90% of animation bytes in the file.
// This is surgical, usage-counted disposal: accessors referenced by meshes
// (attributes/indices/morph targets), skins (inverseBindMatrices), any
// remaining animation, textures, or images are always kept. Textures are
// NEVER disposed here (that corrupted skin accessors in a prior attempt —
// see file header).
export function disposeAnimationOrphanData(doc) {
  const root = doc.getRoot();
  const usedByStatic = new Set();
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      for (const acc of prim.listAttributes()) usedByStatic.add(acc);
      const idx = prim.getIndices();
      if (idx) usedByStatic.add(idx);
      for (const target of prim.listTargets()) {
        for (const acc of target.listAttributes()) usedByStatic.add(acc);
      }
    }
  }
  for (const skin of root.listSkins()) {
    const ibm = skin.getInverseBindMatrices();
    if (ibm) usedByStatic.add(ibm);
  }
  const usedByAnims = new Set();
  for (const anim of root.listAnimations()) {
    for (const ch of anim.listChannels()) {
      const s = ch.getSampler();
      if (s) { usedByAnims.add(s.getInput()); usedByAnims.add(s.getOutput()); }
    }
  }
  let disposedAccessors = 0;
  for (const acc of root.listAccessors()) {
    if (!usedByStatic.has(acc) && !usedByAnims.has(acc)) { acc.dispose(); disposedAccessors++; }
  }
  // Note: orphan bufferViews cannot be listed via the v4 public API (Root/Buffer
  // expose no listBufferViews) — and they don't need disposal: the writer
  // serializes bufferViews only from the accessors/images it packs. Verified
  // empirically: pruned subsets come out small and re-parse cleanly.
  return { disposedAccessors };
}

export async function generateFamilySubset(family, outPath, opts = {}) {
  const dataJson = opts.dataJson || loadCatalog();
  const bakedNames = opts.bakedNames || readCanonicalGlbNames();
  const membership = opts.membership || familyMembership(dataJson);
  const keep = new Set([...membership[family]].filter((n) => bakedNames.has(n)));
  if (keep.size === 0) throw new Error(`family '${family}' has no baked clips`);
  const io = new NodeIO();
  const doc = await io.read(CANONICAL_GLB);
  const anims = doc.getRoot().listAnimations();
  if (anims.length !== BAKED_COUNT) throw new Error(`canonical GLB has ${anims.length} animations, expected ${BAKED_COUNT}`);
  let disposed = 0;
  for (const anim of anims) {
    if (!keep.has(anim.getName())) { anim.dispose(); disposed++; }
  }
  const gc = disposeAnimationOrphanData(doc);
  const kept = doc.getRoot().listAnimations().map((a) => a.getName()).sort();
  if (kept.length !== keep.size) throw new Error(`family '${family}' kept ${kept.length} animations, expected ${keep.size}`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await io.write(outPath, doc);
  const buf = fs.readFileSync(outPath);
  const expectedBaked = [...keep].sort();
  const missing = expectedBaked.filter((n) => !kept.includes(n));
  if (missing.length) throw new Error(`family '${family}' lost baked clips: ${missing.join(', ')}`);
  return { family, path: outPath, bytes: buf.length, sha256: sha256(buf), clipCount: kept.length, membership: membership[family].size, clips: kept, disposed, ...gc };
}

// Generate every family (FAMILY_ORDER) into outDir. Returns the manifest.
export async function generateAllFamilySubsets(outDir = OUT_DIR, opts = {}) {
  const dataJson = opts.dataJson || loadCatalog();
  const census = opts.census || loadCensus();
  const bakedNames = opts.bakedNames || readCanonicalGlbNames();
  const verify = verifyFamilyMapping(dataJson, census.census);
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = [];
  for (const family of FAMILY_ORDER) {
    const outPath = path.join(outDir, `subset-${family}.glb`);
    const entry = await generateFamilySubset(family, outPath, { dataJson, bakedNames });
    manifest.push(entry);
  }
  return { verify, manifest };
}

// ---------------------------------------------------------------------------
// Approaches A/B: the clip store (lazy/eager THREE.AnimationClip construction
// from a gltf-transform document) + minimal runtime graph for mixer binding.
//
// Track construction REPLICATES three's GLTFLoader animation path exactly
// (node naming via PropertyBinding.sanitizeNodeName + unique-name dedupe,
// track type per glTF target path, CUBICSPLINE custom interpolant, weights →
// NumberKeyframeTrack) so the test suite can deep-compare the store's tracks
// against GLTFLoader's clips element-for-element.
// ---------------------------------------------------------------------------

const PATH_PROPERTIES = {
  translation: 'position',
  rotation: 'quaternion',
  scale: 'scale',
  weights: 'morphTargetInfluences',
};

// glTF sampler interpolation → three (CUBICSPLINE handled by the custom
// interpolant override below; the raw track keeps three's default setting,
// exactly like GLTFLoader does).
const INTERPOLATION = {
  LINEAR: THREE.InterpolateLinear,
  STEP: THREE.InterpolateDiscrete,
  CUBICSPLINE: undefined,
};

// Adapted from three/examples/jsm/loaders/GLTFLoader.js (MIT, three r180):
// glTF CUBICSPLINE interpolants — each keyframe stores [inTangent, value,
// outTangent]; the value element is every third sample.
class GLTFCubicSplineInterpolant extends THREE.Interpolant {
  copySampleValue_(index) {
    const result = this.resultBuffer, values = this.sampleValues, valueSize = this.valueSize;
    const offset = index * valueSize * 3 + valueSize;
    for (let i = 0; i !== valueSize; i++) result[i] = values[offset + i];
    return result;
  }
  interpolate_(i1, t0, t, t1) {
    const result = this.resultBuffer;
    const values = this.sampleValues;
    const stride = this.valueSize;
    const stride2 = stride * 2;
    const stride3 = stride * 3;
    const td = t1 - t0;
    const p = (t - t0) / td;
    const pp = p * p;
    const ppp = pp * p;
    const offset1 = i1 * stride3;
    const offset0 = offset1 - stride3;
    const s2 = -2 * ppp + 3 * pp;
    const s3 = ppp - pp;
    const s0 = 1 - s2;
    const s1 = s3 - pp + p;
    for (let i = 0; i !== stride; i++) {
      const p0 = values[offset0 + i + stride];     // splineVertex_k
      const m0 = values[offset0 + i + stride2] * td; // outTangent_k * td
      const p1 = values[offset1 + i + stride];     // splineVertex_k+1
      const m1 = values[offset1 + i] * td;         // inTangent_k+1 * td
      result[i] = s0 * p0 + s1 * m0 + s2 * p1 + s3 * m1;
    }
    return result;
  }
}
const _quaternion = new THREE.Quaternion();
class GLTFCubicSplineQuaternionInterpolant extends GLTFCubicSplineInterpolant {
  interpolate_(i1, t0, t, t1) {
    const result = super.interpolate_(i1, t0, t, t1);
    _quaternion.fromArray(result).normalize().toArray(result);
    return result;
  }
}

function createCubicSplineTrackInterpolant(track) {
  track.createInterpolant = function InterpolantFactoryMethodGLTFCubicSpline(result) {
    const interpolantType = (this instanceof THREE.QuaternionKeyframeTrack)
      ? GLTFCubicSplineQuaternionInterpolant
      : GLTFCubicSplineInterpolant;
    return new interpolantType(this.times, this.values, this.getValueSize() / 3, result);
  };
  track.createInterpolant.isInterpolantFactoryMethodGLTFCubicSpline = true;
}

// Runtime names for nodes — replicates GLTFLoader.createUniqueName (sanitize +
// dedupe) so track names match GLTFLoader output element-for-element.
function runtimeNamer(doc) {
  const used = new Map();
  const nameFor = (originalName) => {
    const sanitized = THREE.PropertyBinding.sanitizeNodeName(originalName || '');
    if (used.has(sanitized)) {
      const next = used.get(sanitized) + 1;
      used.set(sanitized, next);
      return `${sanitized}_${next}`;
    }
    used.set(sanitized, 0);
    return sanitized;
  };
  const nameByNode = new Map();
  // GLTFLoader names scene-tree nodes in DFS pre-order (parents before
  // children), then any animation-only leftovers in index order.
  const scene = doc.getRoot().getDefaultScene();
  const named = new Set();
  if (scene) {
    const dfs = (node) => {
      if (named.has(node)) return;
      named.add(node);
      nameByNode.set(node, nameFor(node.getName()));
      for (const child of node.listChildren()) dfs(child);
    };
    for (const node of scene.listChildren()) dfs(node);
  }
  for (const node of doc.getRoot().listNodes()) {
    if (!named.has(node)) { named.add(node); nameByNode.set(node, nameFor(node.getName())); }
  }
  return { nameByNode, scene };
}

export class FV49ClipStore {
  // doc: gltf-transform Document (already parsed — approach B's "parse once").
  constructor(doc) {
    this.doc = doc;
    const anims = doc.getRoot().listAnimations();
    this._animByName = new Map(anims.map((a) => [a.getName(), a]));
    this._anims = anims;
    this._cache = new Map();       // clip name → THREE.AnimationClip
    this.clipsBuilt = 0;           // instrumentation for lazy-vs-eager accounting
    this.tracksBuilt = 0;
    const { nameByNode, scene } = runtimeNamer(doc);
    this._nameByNode = nameByNode;
    this._scene = scene;
    this._graph = null;
    // morph-target counts per node (for the runtime graph's influences array)
    this._morphCountByNode = new Map();
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh) continue;
      let nTargets = 0;
      for (const prim of mesh.listPrimitives()) nTargets = Math.max(nTargets, prim.listTargets().length);
      if (nTargets > 0) this._morphCountByNode.set(node, nTargets);
    }
  }

  list() { return this._anims.map((a) => a.getName()); }
  has(name) { return this._animByName.has(name); }

  // Minimal named Object3D hierarchy for AnimationMixer binding (mixer.update
  // needs bindable properties, not renderable meshes). Nodes with meshes that
  // carry morph targets get a morphTargetInfluences array, mirroring GLTFLoader.
  buildRuntimeGraph() {
    if (this._graph) return this._graph;
    const build = (node) => {
      const obj = new THREE.Object3D();
      obj.name = this._nameByNode.get(node);
      const t = node.getTranslation();
      if (t) obj.position.fromArray(t);
      const r = node.getRotation();
      if (r) obj.quaternion.fromArray(r);
      const s = node.getScale();
      if (s) obj.scale.fromArray(s);
      const morphs = this._morphCountByNode.get(node);
      if (morphs) obj.morphTargetInfluences = new Array(morphs).fill(0);
      for (const child of node.listChildren()) obj.add(build(child));
      return obj;
    };
    const root = new THREE.Group();
    root.name = this._scene ? this._scene.getName() : 'FV49Root';
    for (const node of this._scene ? this._scene.listChildren() : []) root.add(build(node));
    this._graph = root;
    return root;
  }

  // Build the THREE.AnimationClip for one glTF animation (the lazy path's
  // per-clip work: track construction + per-track time/value array handling).
  buildClip(anim) {
    const tracks = [];
    for (const channel of anim.listChannels()) {
      const node = channel.getTargetNode();
      const targetPath = channel.getTargetPath();
      const sampler = channel.getSampler();
      if (!node || !sampler) continue;
      const runtimeName = this._nameByNode.get(node);
      const propName = PATH_PROPERTIES[targetPath];
      if (!propName) throw new Error(`unsupported animation target path '${targetPath}'`);

      // GLTFLoader: for weights, traverse the target subtree collecting every
      // object with morphTargetInfluences (one track per such object).
      const targetNames = [];
      if (propName === PATH_PROPERTIES.weights) {
        const graphNode = this.buildRuntimeGraph().getObjectByName(runtimeName);
        if (graphNode) {
          graphNode.traverse((o) => { if (o.morphTargetInfluences) targetNames.push(o.name); });
        }
        if (!targetNames.length) targetNames.push(runtimeName);
      } else {
        targetNames.push(runtimeName);
      }

      let TypedKeyframeTrack;
      if (propName === PATH_PROPERTIES.weights) TypedKeyframeTrack = THREE.NumberKeyframeTrack;
      else if (targetPath === 'rotation') TypedKeyframeTrack = THREE.QuaternionKeyframeTrack;
      else TypedKeyframeTrack = THREE.VectorKeyframeTrack; // translation + scale

      const times = sampler.getInput().getArray();
      const values = sampler.getOutput().getArray();
      const interpolation = sampler.getInterpolation() !== undefined ? INTERPOLATION[sampler.getInterpolation()] : THREE.InterpolateLinear;
      for (const name of targetNames) {
        const track = new TypedKeyframeTrack(`${name}.${propName}`, times, values, interpolation);
        if (sampler.getInterpolation() === 'CUBICSPLINE') createCubicSplineTrackInterpolant(track);
        tracks.push(track);
        this.tracksBuilt++;
      }
    }
    this.clipsBuilt++;
    return new THREE.AnimationClip(anim.getName(), undefined, tracks);
  }

  // LAZY access: construct on first request, cache by clip name.
  get(name) {
    const cached = this._cache.get(name);
    if (cached) return cached;
    const anim = this._animByName.get(name);
    if (!anim) throw new Error(`FV49ClipStore: unknown clip '${name}'`);
    const clip = this.buildClip(anim);
    this._cache.set(name, clip);
    return clip;
  }

  // EAGER: construct every clip up-front (approach A's store-based variant).
  buildAll() {
    for (const anim of this._anims) this.get(anim.getName());
    return [...this._cache.values()];
  }

  // Dispose: drop the clip cache and the parsed document (approach B/C teardown).
  dispose() {
    this._cache.clear();
    this._anims = [];
    this._animByName.clear();
    this._nameByNode.clear();
    this._morphCountByNode.clear();
    this._graph = null;
    this.doc = null;
    this._scene = null;
  }
}

export async function parseCanonicalWithNodeIO() {
  const io = new NodeIO();
  return io.read(CANONICAL_GLB);
}

// ---------------------------------------------------------------------------
// Approach A: three-native GLTFLoader parse (headless: feed the stripped copy).
// ---------------------------------------------------------------------------

export function parseWithGLTFLoader(buffer) {
  const loader = new GLTFLoader();
  return new Promise((resolve, reject) => {
    loader.parse(buffer, '', resolve, reject);
  });
}

// Convenience: ensure the stripped copies used by GLTFLoader measurements
// exist (regenerated deterministically from the canonical GLB every time).
export async function ensureStrippedFull() {
  if (fs.existsSync(STRIPPED_FULL_GLB)) {
    const buf = fs.readFileSync(STRIPPED_FULL_GLB);
    return { path: STRIPPED_FULL_GLB, bytes: buf.length, sha256: sha256(buf) };
  }
  return writeStrippedCopy(STRIPPED_FULL_GLB);
}

// JOINTS_0 / WEIGHTS_0 / inverseBindMatrices verification (stride-aware reads)
// — proves a rewritten GLB's skin accessors survived the texture strip intact.
export function verifySkinAccessors(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString('utf8'));
  const base = 20 + jsonLen + 8;
  const result = { joints: [], weights: [], ibm: [], maxJointIndex: 0 };
  for (const mesh of json.meshes) {
    for (const prim of mesh.primitives) {
      const jIdx = prim.attributes.JOINTS_0;
      if (jIdx !== undefined) {
        const acc = json.accessors[jIdx];
        const bv = json.bufferViews[acc.bufferView];
        const stride = bv.byteStride || 8;
        const dv = new DataView(buf.buffer, buf.byteOffset + base + bv.byteOffset + (acc.byteOffset || 0), acc.count * stride);
        const arr = new Uint16Array(acc.count * 4);
        let max = 0;
        for (let i = 0; i < acc.count; i++) {
          for (let c = 0; c < 4; c++) {
            const v = dv.getUint16(i * stride + c * 2, true);
            arr[i * 4 + c] = v;
            if (v > max) max = v;
          }
        }
        result.joints.push({ mesh: mesh.name, count: acc.count, byteStride: stride, maxJoint: max, values: arr });
        result.maxJointIndex = Math.max(result.maxJointIndex, max);
      }
      const wIdx = prim.attributes.WEIGHTS_0;
      if (wIdx !== undefined) {
        const acc = json.accessors[wIdx];
        const bv = json.bufferViews[acc.bufferView];
        const stride = bv.byteStride || 16;
        const dv = new DataView(buf.buffer, buf.byteOffset + base + bv.byteOffset + (acc.byteOffset || 0), acc.count * stride);
        const arr = new Float32Array(acc.count * 4);
        for (let i = 0; i < acc.count; i++) for (let c = 0; c < 4; c++) arr[i * 4 + c] = dv.getFloat32(i * stride + c * 4, true);
        result.weights.push({ mesh: mesh.name, count: acc.count, values: arr });
      }
    }
  }
  for (const skin of json.skins) {
    const acc = json.accessors[skin.inverseBindMatrices];
    const bv = json.bufferViews[acc.bufferView];
    const off = buf.byteOffset + base + bv.byteOffset + (acc.byteOffset || 0);
    result.ibm.push({ skin: skin.name, count: acc.count, values: new Float32Array(buf.buffer.slice(off, off + acc.count * 64)) });
  }
  return result;
}
