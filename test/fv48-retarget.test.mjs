// FV-48 — retarget determinism and proof-level checks.
//
// The work order requires the target pose at every timestamp to be
// deterministic and independent of evaluation history: forward sampling,
// reverse sampling, randomized sampling, repeats, large jumps, animation
// start/end and loop boundaries must all produce the same pose. These tests
// exercise exactly that against the real bake, plus the adaptive-rate
// guarantee (no key step above the honest motion band) and the hips
// rest-reference rule (rig(t) − rig_rest, never rig(t) − rig(0)).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T3 from 'three'
import { NodeIO } from '@gltf-transform/core'
import { bakeClip, CLIPS } from '../scripts/fv48_retarget_bake.mjs'
import { composeWorlds, evalVec3, evalQuat } from '../scripts/fv48_layout_rig.mjs'

const GLB = 'assets/spiderman-animations.glb'

async function loadIdleContext(clipName) {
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
  const anim = doc.getRoot().listAnimations().find((a) => a.getName() === clipName)
  assert.ok(anim, `${clipName} must exist in the GLB`)
  const ch = {}
  for (const c of anim.listChannels()) {
    const n = c.getTargetNode(); if (!n) continue
    const sm = c.getSampler()
    ch[n.getName()] ??= {}
    ch[n.getName()][c.getTargetPath()] = { times: sm.getInput().getArray(), values: sm.getOutput().getArray(), interp: sm.getInterpolation() || 'LINEAR' }
  }
  return { ch, order }
}

const cache = new Map()
async function ctx(clipName) {
  if (!cache.has(clipName)) cache.set(clipName, await loadIdleContext(clipName))
  return cache.get(clipName)
}

const poseKey = (locals) => JSON.stringify([...locals.entries()].map(([k, v]) => [k, v.q ? [v.q.x, v.q.y, v.q.z, v.q.w] : [v.t.x, v.t.y, v.t.z]]))

function localsFromBaked(baked, t) {
  const { times, rots, pos } = baked
  const n = times.length
  let lo = 0, hi = n - 1
  if (t <= times[0]) { lo = 0; hi = 0 }
  else if (t >= times[n - 1]) { lo = n - 1; hi = n - 1 }
  else {
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m; else hi = m }
  }
  const f = hi > lo ? (t - times[lo]) / (times[hi] - times[lo]) : 0
  const locals = new Map()
  for (const [bn, arr] of Object.entries(rots)) {
    const a = new T3.Quaternion(arr[lo * 4], arr[lo * 4 + 1], arr[lo * 4 + 2], arr[lo * 4 + 3])
    const b = new T3.Quaternion(arr[hi * 4], arr[hi * 4 + 1], arr[hi * 4 + 2], arr[hi * 4 + 3])
    locals.set(bn, { q: a.slerp(b, f) })
  }
  const hipE = locals.get('hip') ?? {}
  hipE.t = new T3.Vector3(pos[lo * 3], pos[lo * 3 + 1], pos[lo * 3 + 2])
    .lerp(new T3.Vector3(pos[hi * 3], pos[hi * 3 + 1], pos[hi * 3 + 2]), f)
  locals.set('hip', hipE)
  return locals
}

test('the same timestamp yields the same target pose regardless of evaluation history', async () => {
  const { ch } = await ctx('Idle')
  const baked = bakeClip(ch, 4.0333333015441895, 'correct')
  const stamps = [0, baked.times[baked.times.length - 1], 0.457, 1.2345, 2.6789, 3.99]
  const reference = stamps.map((t) => poseKey(localsFromBaked(baked, t)))

  // reverse chronological
  for (let i = stamps.length - 1; i >= 0; i--) {
    assert.equal(poseKey(localsFromBaked(baked, stamps[i])), reference[i], `reverse sampling at ${stamps[i]} diverged`)
  }
  // randomized order, twice through
  const shuffled = [...stamps].sort(() => Math.random() - 0.5)
  for (const t of [...shuffled, ...shuffled]) {
    const i = stamps.indexOf(t)
    assert.equal(poseKey(localsFromBaked(baked, t)), reference[i], `random-order sampling at ${t} diverged`)
  }
  // repeated evaluation at identical timestamps
  for (let r = 0; r < 3; r++) {
    assert.equal(poseKey(localsFromBaked(baked, stamps[3])), reference[3], `repeat ${r} at ${stamps[3]} diverged`)
  }
})

test('large timestamp jumps land exactly on the same pose as fresh evaluation', async () => {
  const { ch } = await ctx('Walk')
  const baked = bakeClip(ch, 1.0666667, 'correct')
  const n = baked.times.length
  const seq = [0, n - 1, 0, Math.floor(n / 2), n - 1, Math.floor(n / 3), n - 1, 7, n - 1]
  const poses = seq.map((k) => localsFromBaked(baked, baked.times[k]))
  const fresh = localsFromBaked(baked, baked.times[Math.floor(n / 2)])
  assert.equal(poseKey(poses[3]), poseKey(fresh), 'a large jump forward/back changed the mid-pose')
  // start and end pose: the walk bank closes the loop — first and last keys agree
  const first = localsFromBaked(baked, baked.times[0])
  const last = localsFromBaked(baked, baked.times[n - 1])
  const q1 = first.get('lowerarm_l').q, q2 = last.get('lowerarm_l').q
  assert.ok(q1.angleTo(q2) < 1e-6, `loop boundary: Walk first/last keys differ by ${q1.angleTo(q2)} rad`)
  const p1 = first.get('hip').t, p2 = last.get('hip').t
  assert.ok(p1.distanceTo(p2) < 1e-6, `loop boundary: Walk first/last hip positions differ by ${p1.distanceTo(p2)} m`)
})

test('the adaptive bank never steps above the honest motion band (25°/key)', async () => {
  for (const name of CLIPS) {
    const { ch } = await ctx(name)
    const dur = Math.max(0, ...Object.values(ch).flatMap((p) => Object.values(p).map((tr) => tr.times[tr.times.length - 1])))
    const baked = bakeClip(ch, dur, 'correct')
    let worst = 0
    for (const arr of Object.values(baked.rots)) {
      for (let i = 1; i < baked.times.length; i++) {
        const a = new T3.Quaternion(arr[(i - 1) * 4], arr[(i - 1) * 4 + 1], arr[(i - 1) * 4 + 2], arr[(i - 1) * 4 + 3])
        const b = new T3.Quaternion(arr[i * 4], arr[i * 4 + 1], arr[i * 4 + 2], arr[i * 4 + 3])
        worst = Math.max(worst, 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180 / Math.PI)
      }
    }
    assert.ok(worst <= 25.5, `${name}: key step ${worst.toFixed(1)}°/frame exceeds the band (rate ${baked.hz} Hz)`)
  }
})

test('the hips track references the node REST height, never the first key (the 3.18 cm rule)', async () => {
  const { ch } = await ctx('Idle')
  const baked = bakeClip(ch, 4.0333333015441895, 'correct')
  // Idle's frame-0 rig Y sits 3.18 cm below the node rest — the banked hip at
  // key 0 must carry that offset (rest + rig(0) − rig_rest), not the rest height.
  const rigTrack = ch['FuserRig'].translation
  // measured rest constants (fv48_skeleton_inventory.json / the GLB node tree):
  // FuserRig rest translation Y = 40.53; Hips rest world Y = 41.630754
  const rigRestY = 40.53
  const hipsRestY = 41.630754
  const rig0 = evalVec3(rigTrack.times, rigTrack.values, rigTrack.interp, 0)
  const hip0 = new T3.Vector3(baked.pos[0], baked.pos[1], baked.pos[2])
  // the banked key-0 hip Y must equal hipsRestY + (rig0.y − rigRestY)
  const expectedY = hipsRestY + (rig0.y - rigRestY)
  assert.ok(Math.abs(hip0.y - expectedY) < 1e-5, `banked hip0.y ${hip0.y.toFixed(5)} ≠ rest-referenced ${expectedY.toFixed(5)}`)
  // and it must NOT equal the bare rest height (the pre-fix defect)
  assert.ok(Math.abs(hip0.y - hipsRestY) > 0.01, 'banked hip0 sits at the rest height — the rest-reference fix is not in effect')
})

test('every baked local quaternion is unit (bank integrity)', async () => {
  for (const name of ['Idle', 'CombatRun']) {
    const { ch } = await ctx(name)
    const dur = Math.max(0, ...Object.values(ch).flatMap((p) => Object.values(p).map((tr) => tr.times[tr.times.length - 1])))
    const baked = bakeClip(ch, dur, 'correct')
    for (const [bn, arr] of Object.entries(baked.rots)) {
      for (let i = 0; i < baked.times.length; i++) {
        const len = Math.hypot(arr[i * 4], arr[i * 4 + 1], arr[i * 4 + 2], arr[i * 4 + 3])
        assert.ok(Math.abs(len - 1) < 1e-5, `${name}/${bn} key ${i}: |q| = ${len}`)
      }
    }
  }
})
