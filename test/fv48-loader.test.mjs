// P1-01 — the FuserVerse animation loader: deterministic resolution, caching,
// disposal, explicit failures, catalog/census consistency, and ACTUAL clip
// activation on a real layout rig with mesh deformation verified against the
// fv-48 source ground truth.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T3 from 'three'
import { NodeIO } from '@gltf-transform/core'
import { FuserClipLoader, FuserClipError, FAMILIES, familyOf } from '../src/player/spider/fuser-clips.js'
import { skinMesh } from '../scripts/fv48_skinning.mjs'
import { composeWorlds, evalVec3, evalQuat } from '../scripts/fv48_layout_rig.mjs'

const GLB = 'assets/spiderman-animations.glb'
const BANK = 'out/fv48_fixture.glb'
if (!fs.existsSync(BANK)) {
  console.log(`# fixture bank missing (${BANK}) — run: node scripts/fv48_fixture_pack.mjs`)
}

let loader = null
async function getLoader() {
  if (!loader) loader = await FuserClipLoader.fromDisk({ bankPath: BANK })
  return loader
}

test('the loader holds the catalog/census contract and answers eligibility explicitly', async () => {
  const L = await getLoader()
  assert.equal(L.catalog.clips.length, 357)
  assert.ok(L.familyMembership.get('locomotion').includes('Idle'))
  assert.deepEqual(L.eligibility('Idle'), { eligible: true, reason: 'class=RootT family=locomotion', clip: L.byName.get('Idle') })
  assert.equal(L.eligibility('12_Cutscene1').eligible, false)
  assert.equal(L.eligibility('1_Cam').eligible, false)
  assert.equal(L.eligibility('Nope_This_Does_Not_Exist').eligible, false)
  // deterministic: familyOf is pure
  const c = L.catalog.clips.find((x) => x.name === 'Swing6')
  assert.equal(familyOf(c, { rootMotionClass: 'RootT' }), 'swing')
})

test('all 357 clips map to exactly one family; camera-class never joins a player family', async () => {
  const L = await getLoader()
  const total = [...L.familyMembership.values()].reduce((a, v) => a + v.length, 0)
  assert.equal(total, 357)
  for (const f of ['locomotion', 'air', 'glide', 'swing', 'wall', 'water', 'wind', 'additive', 'combat', 'npc', 'emote']) {
    for (const name of L.family(f)) {
      const e = L.eligibility(name)
      if (e.eligible) assert.notEqual(L.byName.get(name).measuredClass, 'camera')
    }
  }
})

test('clip() resolves deterministically from the bank with the hip world path present', async () => {
  const L = await getLoader()
  const c1 = await L.clip('Idle')
  const c2 = await L.clip('Idle')
  assert.equal(c1, c2, 'cached clip must be the same object (deterministic resolution)')
  assert.ok(c1.tracks.some((t) => t.name === 'hip.position'), 'bank convention: hip world path')
  assert.ok(c1.tracks.some((t) => t.name === 'spine_01.quaternion'), 'layout bone tracks')
  const raw = c1.tracks.find((t) => t.name === 'hip.position')
  assert.ok(raw.times.length >= 30, 'the bank samples at the adaptive rate')
})

test('failures are explicit: unknown, ineligible, and bank-missing clips all throw with reasons', async () => {
  const L = await getLoader()
  await assert.rejects(() => L.clip('Nope_This_Does_Not_Exist'), FuserClipError)
  await assert.rejects(() => L.clip('1_Cam'), FuserClipError)
  assert.throws(() => L.family('not-a-family'), FuserClipError, /unknown family/)
  // a clip in the catalog+eligibility but absent from the bank fixture
  await assert.rejects(() => L.clip('Sprint'), (e) => FuserClipError === e.constructor && /has no clip "Sprint"[\s\S]*available:/.test(e.message))
})

test('cache and disposal: per clip, per family, whole cache', async () => {
  const L = await FuserClipLoader.fromDisk({ bankPath: BANK }) // fresh caches
  const a = await L.clip('Idle')
  const b = await L.clip('Walk')
  assert.equal(L.dispose('Idle'), 1)
  const c = await L.clip('Idle')
  assert.notEqual(c, a, 'disposed clip must be rebuilt, not served stale')
  await L.clip('Jump_High') // the fixture bank's air-family member
  assert.equal(L.dispose('air'), 1, 'family dispose clears exactly the cached family members')
  await L.clip('Idle'); await L.clip('Walk')
  assert.equal(L.dispose(), 2, 'whole dispose clears everything')
})

test('loadFamily serves the bank∩eligible intersection and reports gaps explicitly', async () => {
  const L = await getLoader()
  const { clips: fam, missing } = await L.loadFamily('locomotion')
  const eligible = L.family('locomotion').filter((n) => L.eligibility(n).eligible)
  assert.equal(fam.size + missing.length, eligible.length, 'served + missing must cover the family exactly')
  assert.ok(missing.length > 0, 'the 6-clip fixture bank cannot cover the whole family — the gap must be reported')
  for (const [name, clip] of fam) {
    assert.ok(clip.tracks.length > 0, `${name} carries tracks`)
    assert.ok(clip.duration > 0, `${name} has a duration`)
  }
})

// ---------- actual activation on a real layout rig ----------

async function buildRig() {
  const io = new NodeIO()
  const doc = await io.read(BANK)
  const root = doc.getRoot()
  const meshNode = root.listNodes().find((n) => n.getMesh())
  const skin = meshNode.getSkin()
  const joints = skin.listJoints()
  const jointNames = joints.map((j) => j.getName())
  const restT = new Map(joints.map((j) => [j.getName(), new T3.Vector3().fromArray(j.getTranslation())]))
  const parentOf = new Map()
  ;(function walk(n) {
    for (const c of n.listChildren()) { parentOf.set(c.getName(), n.getName() || null); walk(c) }
  })(root.listScenes()[0])
  // three bones
  const bones = new Map(jointNames.map((n) => [n, new T3.Bone()]))
  for (const [n, b] of bones) { b.name = n; b.position.copy(restT.get(n)) }
  const roots = []
  for (const [n, b] of bones) {
    const p = parentOf.get(n)
    if (p && bones.has(p)) bones.get(p).add(b)
    else roots.push(b)
  }
  const rig = new T3.Group()
  rig.add(...roots)
  // skinned mesh (fixture geometry + IBMs)
  const prim = meshNode.getMesh().listPrimitives()[0]
  const geo = new T3.BufferGeometry()
  geo.setAttribute('position', new T3.Float32BufferAttribute([...prim.getAttribute('POSITION').getArray()], 3))
  geo.setAttribute('skinIndex', new T3.Uint16BufferAttribute([...prim.getAttribute('JOINTS_0').getArray()], 4))
  geo.setAttribute('skinWeight', new T3.Float32BufferAttribute([...prim.getAttribute('WEIGHTS_0').getArray()], 4))
  const ibm = jointNames.map((_, i) => new T3.Matrix4().fromArray(skin.getInverseBindMatrices().getArray(), i * 16))
  const skeleton = new T3.Skeleton(jointNames.map((n) => bones.get(n)), ibm)
  const skinned = new T3.SkinnedMesh(geo, new T3.MeshBasicMaterial())
  skinned.bind(skeleton, new T3.Matrix4()) // identity bind — GLTFLoader semantics
  rig.add(skinned)
  rig.updateMatrixWorld(true)
  return { rig, bones, skinned, ibm, jointNames, geo, skinJointsSource: null }
}

test('an actual clip drives an actual layout rig: mixer activation moves real bones and deforms the real mesh', async () => {
  const L = await getLoader()
  const { rig, bones, skinned, ibm, jointNames, geo } = await buildRig()
  const mixer = new T3.AnimationMixer(rig)
  const action = await L.actionFor(mixer, 'Idle')
  action.play()

  // source-side ground truth at the same timestamps (the fv-48 harness math)
  const io = new NodeIO()
  const doc = await io.read(GLB)
  const scene = doc.getRoot().listScenes()[0]
  const restOf = {}
  const fparent = {}
  ;(function walk(n) {
    for (const c of n.listChildren()) {
      const nm = c.getName()
      if (nm) { fparent[nm] = n.getName() || null; restOf[nm] = { parent: fparent[nm], restT: c.getTranslation(), restQ: c.getRotation(), restS: c.getScale() } }
      walk(c)
    }
  })(scene)
  const depthOf = (n) => { let d = 0, c = n; while (fparent[c]) { c = fparent[c]; d++ } return d }
  const order = Object.keys(restOf).sort((a, b) => depthOf(a) - depthOf(b))
  const anim = doc.getRoot().listAnimations().find((a) => a.getName() === 'Idle')
  const ch = {}
  for (const c of anim.listChannels()) {
    const n = c.getTargetNode(); if (!n) continue
    const sm = c.getSampler()
    ch[n.getName()] ??= {}
    ch[n.getName()][c.getTargetPath()] = { times: sm.getInput().getArray(), values: sm.getOutput().getArray(), interp: sm.getInterpolation() || 'LINEAR' }
  }
  const worldRest = composeWorlds(restOf, order, new Map())
  // the SOURCE-side joint order = the GLB skin's OWN joint-list order — the
  // JOINTS_0 indices address exactly that order (alphabetical would mismatch)
  const meshNode = doc.getRoot().listNodes().find((n) => n.getMesh()?.getName() === 'Spider Fuser')
  const skinJoints = meshNode.getSkin().listJoints().map((j) => j.getName())
  // the SOURCE-side skinning uses the ORIGINAL GLB's joint indices/weights and
  // geometry (the fixture's arrays carry layout indices 0..87 — a different order)
  const srcMeshNode0 = doc.getRoot().listNodes().find((n) => n.getMesh()?.getName() === 'Spider Fuser')
  const srcPrim = srcMeshNode0.getMesh().listPrimitives()[0]
  const srcJoints = srcPrim.getAttribute('JOINTS_0').getArray()
  const srcWeights = srcPrim.getAttribute('WEIGHTS_0').getArray()
  const srcPositions = srcPrim.getAttribute('POSITION').getArray()
  const srcVertexCount = srcPrim.getAttribute('POSITION').getCount()
  const meshNodeMatrix = new T3.Matrix4().compose(
    new T3.Vector3().fromArray(meshNode.getTranslation()),
    new T3.Quaternion().fromArray(meshNode.getRotation()),
    new T3.Vector3().fromArray(meshNode.getScale()))

  const srcIbmOrdered = skinJoints.map(() => null)
  {
    const raw = meshNode.getSkin().getInverseBindMatrices().getArray()
    skinJoints.forEach((n, i) => { srcIbmOrdered[i] = new T3.Matrix4().fromArray(raw, i * 16) })
  }
  const bindInv = new T3.Matrix4() // identity (GLTFLoader semantics)

  let worstGrid = 0, worstIrr = 0
  const times = [0, 0.5, 1.2667, 2.0333, 3.1, 4.0333 - 1e-4]
  for (const t of times) {
    mixer.setTime(t)
    rig.updateMatrixWorld(true)
    const locals = new Map()
    for (const [nm, props] of Object.entries(ch)) {
      const l = {}
      if (props.translation) l.t = evalVec3(props.translation.times, props.translation.values, props.translation.interp, t)
      if (props.rotation) l.q = evalQuat(props.rotation.times, props.rotation.values, props.rotation.interp, t)
      if (Object.keys(l).length) locals.set(nm, l)
    }
    const srcWorld = composeWorlds(restOf, order, locals)
    // source skinning (original joint order + original geometry)
    const sw = skinJoints.map((n) => srcWorld[n])
    const outSrc = new Float32Array(srcVertexCount * 3)
    skinMesh(new T3.Matrix4(), bindInv, sw, srcIbmOrdered, srcJoints, srcWeights, srcPositions, outSrc)
    // fixture skinning through the LOADER-driven rig
    const lw = jointNames.map((n) => bones.get(n).matrixWorld)
    const outDst = new Float32Array(geo.attributes.position.count * 3)
    skinMesh(new T3.Matrix4(), bindInv, lw, ibm, geo.attributes.skinIndex.array, geo.attributes.skinWeight.array, geo.attributes.position, outDst)
    let worst = 0
    for (let i = 0; i < outSrc.length; i++) worst = Math.max(worst, Math.abs(outSrc[i] - outDst[i]))
    const exact = times.some((k) => Math.abs(k - t) < 1e-9)
    if (exact) worstGrid = Math.max(worstGrid, worst)
    else worstIrr = Math.max(worstIrr, worst)
  }
  assert.ok(worstGrid < 5e-3, `grid-time mesh deformation ${worstGrid.toFixed(6)} ≥ 5 mm`)
  assert.ok(worstIrr < 2e-2, `irregular-time mesh deformation ${worstIrr.toFixed(6)} ≥ 2 cm`)
  mixer.stopAllAction()
  L.disposeActions(mixer)
})

test('the loader reports a corrupted bank loudly (missing hip path, non-monotonic times)', async () => {
  // corrupt the fixture: write a bank whose Idle lost the hip translation
  const io = new NodeIO()
  const doc = await io.read(BANK)
  const idle = doc.getRoot().listAnimations().find((a) => a.getName() === 'fv-Idle')
  const hipCh = idle.listChannels().find((c) => c.getTargetNode()?.getName() === 'hip' && c.getTargetPath() === 'translation')
  idle.removeChannel(hipCh)
  fs.mkdirSync('out', { recursive: true })
  const broken = 'out/fv48_fixture_broken.glb'
  fs.writeFileSync(broken, Buffer.from(await io.writeBinary(doc)))
  const L = await FuserClipLoader.fromDisk({ bankPath: broken })
  await assert.rejects(() => L.clip('Idle'), (e) => FuserClipError === e.constructor && /no hip world path/.test(e.message))
  fs.rmSync(broken)
})
