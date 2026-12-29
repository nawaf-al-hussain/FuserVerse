#!/usr/bin/env node
// fv05_smu_precompute.mjs — fv-05: the offline rest-pose precompute for the
// SMU runtime retarget.
//
// The viewer's v31 retarget engine (viewer/utils/smu-retarget.js, proven
// 100/100 rigs in the viewer census) needs two rest maps per retarget:
//   srcInfo = { rest: captureRest(<canonical Fuser rig>), height }   — ONE rig
//   tgt     = { root, rest: captureRest(<loaded SMU scene>), height } — per rig
// This script captures BOTH offline, from committed assets only, and writes
// assets/verify/smu_restposes.json:
//   - `source`: the canonical GLB's rig rest (what FUSER_SRC is in the viewer);
//   - `models[]`: every SMU package's rest map, role index, bone names and
//     height, parsed with the page's own ColladaLoader semantics (jsdom shim
//     in node: same DOMParser, same Z-UP→Y-UP rotation, same node names).
// The runtime (src/player/spider/smu-retarget.js) hydrates these maps instead
// of re-parsing the 49 MB canonical GLB for its rest data, and the 100-rig
// census runs in node — no browser needed for the skeleton-level smoke.
//
// Rest entries are serializations of captureRest's map values:
//   { name, q, p, wq, wp, pq, pp, pn, ws } — locals, world pose, parent world
//   pose, normalized parent name, world scale. Quaternion arrays are [x,y,z,w].
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

// ---------- the DOM shim (same parsing semantics as the page) ----------
const dom = new JSDOM('<!DOCTYPE html>');
globalThis.DOMParser = dom.window.DOMParser;
globalThis.XMLSerializer = dom.window.XMLSerializer;
globalThis.Node = dom.window.Node;
// texture loads must never touch a DOM in node: a stub element that never
// fires — parse completes; texture images stay pending (irrelevant here)
globalThis.document = { createElementNS: () => ({ addEventListener() {}, set src(v) {}, style: {} }) };

const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
const { NodeIO } = await import('@gltf-transform/core');
const T3 = (await import('three')).default ?? (await import('three'));
const { captureRest, bboxSmart, boneRole, xNorm } = await import('../viewer/utils/smu-retarget.js');

const SMU_JSON = 'assets/smu.json';
const CANONICAL = 'assets/spiderman-animations.glb';
const OUT = 'assets/verify/smu_restposes.json';

const ser = (q) => q && [q.x, q.y, q.z, q.w];
const vec = (v) => v && [v.x, v.y, v.z];
function serializeRest(map) {
  const out = [];
  for (const [key, e] of map) {
    out.push({
      name: key,
      q: ser(e.q), p: vec(e.p), wq: ser(e.wq), wp: vec(e.wp),
      pq: ser(e.pq), pp: vec(e.pp), pn: e.pn ?? null, ws: e.ws ?? 1,
    });
  }
  return out;
}
function hydrateRest(entries) {
  const map = new Map();
  for (const e of entries) {
    map.set(e.name, {
      q: new T3.Quaternion(...e.q), p: new T3.Vector3(...e.p),
      wq: new T3.Quaternion(...e.wq), wp: new T3.Vector3(...e.wp),
      pq: e.pq ? new T3.Quaternion(...e.pq) : null,
      pp: e.pp ? new T3.Vector3(...e.pp) : null,
      pn: e.pn, ws: e.ws,
    });
  }
  return map;
}

function loadDae(path) {
  let text = fs.readFileSync(path, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // Models Resource BOM
  const loader = new ColladaLoader();
  return loader.parse(text, '');
}

// ---------- the canonical source rig (FUSER_SRC, once) ----------
// glTFLoader would fetch the GLB's external textures in node — the source
// rig's REST data comes from gltf-transform (reads without textures) instead:
// the node TRS tree composed into THREE bones, exactly the GLTFLoader node
// semantics (name, parent, translation/rotation/scale), then captureRest.
{
  var buildCanonicalScene = async () => {
    const io2 = new NodeIO();
    const doc2 = await io2.read(CANONICAL);
    const root2 = doc2.getRoot();
    const scene2 = root2.listScenes()[0];
    const bones = new Map();
    const build = (n) => {
      const o = n.getMesh() || n.getSkin() || n.getCamera() ? new T3.Object3D() : new T3.Bone();
      o.name = n.getName() || '';
      o.position.fromArray(n.getTranslation());
      if (n.getRotation()) o.quaternion.fromArray(n.getRotation());
      if (n.getScale()) o.scale.fromArray(n.getScale());
      bones.set(n, o);
      for (const c of n.listChildren()) o.add(build(c));
      return o;
    };
    const group = new T3.Group();
    for (const n of scene2.listChildren()) group.add(build(n));
    group.updateMatrixWorld(true);
    return group;
  };
}
const srcScene = await buildCanonicalScene();
const srcBB = bboxSmart(srcScene);
const srcRest = captureRest(srcScene);
const srcHeight = Math.max(srcBB.max.y - srcBB.min.y, 1e-6);
// the roles the retarget engine needs on the SOURCE side, present?
const srcRoles = {};
for (const k of srcRest.keys()) { const r = boneRole(k); if (r && !srcRoles[r]) srcRoles[r] = k; }
console.log(`canonical source rig: ${srcRest.size} named nodes, height ${srcHeight.toFixed(3)}, ${Object.keys(srcRoles).length} roles`);

// ---------- every SMU package ----------
const smu = JSON.parse(fs.readFileSync(SMU_JSON, 'utf8'));
const models = [];
const problems = [];
let index = 0;
for (const entry of smu.models) {
  index++;
  try {
    const dir = entry.dir; // already 'assets/smu_models/<pkg>/'
    const daeFile = entry.dae ?? fs.readdirSync(dir).find((f) => f.endsWith('.dae'));
    if (!daeFile) throw new Error('no .dae in package');
    const res = loadDae(`${dir}/${daeFile}`);
    const root = res.scene;
    root.updateMatrixWorld(true);
    const rest = captureRest(root);
    const bb = bboxSmart(root);
    const height = Math.max(bb.max.y - bb.min.y, 1e-6);
    const roles = {};
    for (const k of rest.keys()) { const r = boneRole(k); if (r && !roles[r]) roles[r] = k; }
    const names = [];
    root.traverse((o) => { if (o.isBone) names.push(xNorm(o.name)); });
    // census: the roles the retarget engine's chain walks cannot do without
    const missing = ['hips', 'spine', 'chest', 'neck', 'head', 'l_clav', 'r_clav', 'l_uparm', 'r_uparm', 'l_forearm', 'r_forearm', 'l_hand', 'r_hand', 'l_thigh', 'r_thigh', 'l_calf', 'r_calf', 'l_foot', 'r_foot']
      .filter((r) => !roles[r]);
    if (!rest.has(xNorm(daeFile.replace(/\.dae$/i, '') + 'Pelvis')) && !roles.hips) throw new Error('no hips role resolved');
    if (missing.length) problems.push({ model: entry.name, missingRoles: missing });
    models.push({
      name: entry.name,
      dir,
      dae: daeFile,
      files: entry.files ?? null,
      height: +height.toFixed(6),
      boneCount: names.length,
      roles,
      rest: serializeRest(rest),
    });
    if (index % 20 === 0) console.log(`  ${index}/${smu.models.length}…`);
  } catch (e) {
    problems.push({ model: entry.name, error: e.message });
    console.log(`  FAIL ${entry.name}: ${e.message}`);
  }
}
console.log(`models: ${models.length}/${smu.models.length} precomputed`);

const rolesCoverage = {};
for (const m of models) for (const r of Object.keys(m.roles)) rolesCoverage[r] = (rolesCoverage[r] ?? 0) + 1;

const record = {
  task: 'fv-05',
  generatedBy: 'scripts/fv05_smu_precompute.mjs',
  engine: 'viewer/utils/smu-retarget.js (v31, imported unmodified — the viewer-proven engine)',
  canonical: { path: CANONICAL, sha256_8: 'a1407780' },
  source: { height: +srcHeight.toFixed(6), roles: srcRoles, rest: serializeRest(srcRest) },
  models,
  census: { models: models.length, of: smu.models.length, rolesCoverage },
  problems,
};
fs.mkdirSync('assets/verify', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(record));
const mb = (fs.statSync(OUT).size / 1048576).toFixed(1);
console.log(`wrote ${OUT} (${mb} MB)`);
const hard = problems.filter((p) => p.error);
if (hard.length) { console.log('PROBLEMS:'); for (const p of hard) console.log(' -', p.model, p.error); process.exit(2); }
console.log('fv-05 precompute: PASS');
