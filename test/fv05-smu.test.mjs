// fv-05 — the SMU runtime retarget: the viewer-proven engine in the game.
//
// Claims, all measured here in node from committed data:
//   - the runtime engine (src/player/spider/smu-retarget.js) is a byte-exact
//     copy of the viewer's v31 engine below its provenance header (the viewer
//     stays the ground truth — drift fails this test);
//   - the offline precompute (assets/verify/smu_restposes.json) holds all 100
//     SMU rigs with the core role set, sane heights, no errors;
//   - a REAL canonical clip retargets onto a REAL precomputed SMU rig with
//     every value finite, every quaternion unit, the duration preserved, and
//     a deterministic re-run (byte-identical track values);
//   - the 100-rig smoke: every rig in the roster retargets the Idle clip with
//     the core role set bound (the node leg of the fv-09 census — the
//     rendered-mesh leg stays with the viewer/browser harness).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { NodeIO } from '@gltf-transform/core'
import * as T3 from 'three'
import { retargetClip, hydrateRest, tgtFromJson, boneRole, xNorm } from '../src/player/spider/smu-retarget.js'

const PRE = 'assets/verify/smu_restposes.json'
const CANONICAL = 'assets/spiderman-animations.glb'

const pre = JSON.parse(fs.readFileSync(PRE, 'utf8'))

// ---------- the drift tripwire: the copy is the viewer engine ----------
test('the runtime engine is a byte-exact copy of the viewer source below its header', () => {
  const copy = fs.readFileSync('src/player/spider/smu-retarget.js', 'utf8')
  const viewer = fs.readFileSync('viewer/utils/smu-retarget.js', 'utf8')
  const start = copy.indexOf(viewer.slice(0, 60))
  assert.ok(start > 0, 'the viewer source is embedded verbatim')
  const embedded = copy.slice(start, start + viewer.length)
  assert.equal(embedded, viewer, 'the embedded engine drifted from viewer/utils/smu-retarget.js — the viewer is the ground truth')
})

// ---------- the precompute census ----------
test('the precompute holds all 100 rigs with the core role set and no errors', () => {
  assert.equal(pre.task, 'fv-05')
  assert.equal(pre.models.length, 100)
  assert.equal(pre.census.models, 100)
  assert.equal(pre.problems.filter((p) => p.error).length, 0, 'no rig failed to parse')
  const CORE = ['hips', 'spine', 'spine1', 'chest', 'neck', 'head', 'l_clav', 'r_clav', 'l_uparm', 'r_uparm', 'l_forearm', 'r_forearm', 'l_hand', 'r_hand', 'l_thigh', 'r_thigh', 'l_calf', 'r_calf', 'l_foot', 'r_foot']
  for (const m of pre.models) {
    for (const r of CORE) assert.ok(m.roles[r], `${m.name}: missing core role ${r}`)
    assert.ok(m.height > 0.5 && m.height < 5, `${m.name}: height ${m.height} outside any human figure range`)
    assert.ok(m.rest.length >= m.boneCount, `${m.name}: rest map smaller than the bone count`)
    for (const e of m.rest) {
      assert.ok(e.q && e.wq && e.pn !== undefined, `${m.name}/${e.name}: incomplete rest entry`)
    }
  }
  const srcRoles = Object.keys(pre.source.roles)
  for (const r of ['hips', 'spine', 'chest', 'neck', 'head', 'l_clav', 'r_clav', 'l_uparm', 'r_uparm', 'l_forearm', 'r_forearm', 'l_hand', 'r_hand', 'l_thigh', 'r_thigh', 'l_calf', 'r_calf', 'l_foot', 'r_foot'])
    assert.ok(srcRoles.includes(r), `the canonical source rig lacks ${r}`)
})

// ---------- real clips from the canonical GLB (textures stripped for node) ----------
async function canonicalClips() {
  const io = new NodeIO()
  const doc = await io.read(CANONICAL)
  // strip materials/textures: node's GLTFLoader must not fetch image files;
  // the retarget reads ANIMATIONS only — materials are irrelevant to it
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) p.setMaterial(null)
  for (const mat of doc.getRoot().listMaterials()) mat.dispose()
  for (const tex of doc.getRoot().listTextures()) tex.dispose()
  const stripped = Buffer.from(await io.writeBinary(doc))
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const gltf = await new GLTFLoader().parseAsync(
    stripped.buffer.slice(stripped.byteOffset, stripped.byteOffset + stripped.byteLength), '')
  return gltf.animations
}

function clipOf(clips, name) {
  const c = clips.find((x) => x.name === name)
  if (!c) throw new Error(`no canonical clip ${name} (have: ${clips.slice(0, 6).map((x) => x.name).join(', ')}…)`)
  return c
}

const srcInfo = { rest: hydrateRest(pre.source.rest), height: pre.source.height }

function assertPoseValid(clip, label) {
  let values = 0
  for (const tr of clip.tracks) {
    values += tr.values.length
    for (let i = 0; i < tr.values.length; i++) {
      assert.ok(Number.isFinite(tr.values[i]), `${label}: non-finite value in ${tr.name} at float ${i}`)
    }
    if (tr.ValueTypeName === 'quaternion') {
      // the engine composes in float64 through the chain walks and ships the
      // quats unnormalized (the viewer's own shipped behavior — its census
      // measured 0.00° pose error); the mixer normalizes on application
      for (let k = 0; k < tr.values.length; k += 4) {
        const len = Math.hypot(tr.values[k], tr.values[k + 1], tr.values[k + 2], tr.values[k + 3])
        assert.ok(Math.abs(len - 1) < 2e-3, `${label}: quaternion drift in ${tr.name} at key ${k / 4} (|q|=${len.toFixed(5)})`)
      }
    }
    for (let i = 1; i < tr.times.length; i++) {
      assert.ok(tr.times[i] >= tr.times[i - 1], `${label}: non-monotonic times in ${tr.name} at key ${i}`)
    }
  }
  assert.ok(values > 0, `${label}: no track values at all`)
  return values
}

test('a real canonical clip retargets onto a real SMU rig: finite, unit, deterministic', async () => {
  const clips = await canonicalClips()
  const idle = clipOf(clips, 'Idle')
  const model = pre.models.find((m) => m.roles['f_l3']) ?? pre.models[0]
  const tgt = tgtFromJson(model)
  const r = retargetClip(idle, srcInfo, tgt)
  assert.ok(r.bound >= 20, `only ${r.bound} of ${r.total} tracks bound — the core role set did not bind`)
  const values = assertPoseValid(r.clip, model.name)
  assert.ok(values > 1000, `only ${values} floats for a ${idle.duration}s clip`)
  assert.ok(Math.abs(r.clip.duration - idle.duration) < 1e-6, 'duration not preserved')
  // determinism: the same inputs, byte-identical tracks
  const again = retargetClip(idle, srcInfo, tgt)
  assert.equal(again.clip.tracks.length, r.clip.tracks.length)
  for (let i = 0; i < r.clip.tracks.length; i++) {
    assert.deepEqual([...again.clip.tracks[i].values], [...r.clip.tracks[i].values], `track ${r.clip.tracks[i].name} differs between runs`)
    assert.deepEqual([...again.clip.tracks[i].times], [...r.clip.tracks[i].times])
  }
})

test('the 100-rig smoke: every roster rig retargets the Idle clip with the core roles bound', async () => {
  const clips = await canonicalClips()
  const idle = clipOf(clips, 'Idle')
  const worst = { bound: Infinity, name: '' }
  let totalBound = 0
  for (const m of pre.models) {
    const r = retargetClip(idle, srcInfo, tgtFromJson(m))
    assert.ok(r.bound > 0, `${m.name}: nothing bound`)
    assertPoseValid(r.clip, m.name)
    totalBound += r.bound
    if (r.bound < worst.bound) { worst.bound = r.bound; worst.name = m.name }
  }
  assert.ok(worst.bound >= 20, `weakest rig ${worst.name} bound only ${worst.bound} tracks`)
  console.log(`    100 rigs × Idle: mean ${(totalBound / pre.models.length).toFixed(1)} tracks bound, weakest ${worst.name} ${worst.bound}`)
})

test('the retarget maps through roles, not names: a canonical bone lands on the SMU bone', async () => {
  const clips = await canonicalClips()
  const idle = clipOf(clips, 'Idle')
  const model = pre.models[0]
  const tgt = tgtFromJson(model)
  const r = retargetClip(idle, srcInfo, tgt)
  const trackNames = new Set(r.clip.tracks.map((t) => t.name))
  // the canonical rig is Mixamo-named; the SMU rig is Clown001-named — a
  // bound track's target bone must be a Clown001-family name with a role
  let roleMapped = 0
  for (const name of trackNames) {
    const bone = name.slice(0, name.lastIndexOf('.'))
    if (/^clown/i.test(bone)) roleMapped++
  }
  assert.ok(roleMapped >= 10, `only ${roleMapped} bound tracks landed on Clown001 bones — names leaked through unmapped`)
})
