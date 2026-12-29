// fv-08 — the SMU roster runtime: the state machine on a foreign rig, driven
// through the REAL canonical clips and a REAL precomputed roster rig.
//
// Claims, all measured in node from committed data:
//   - the canonical clip source serves the authentic library with the same
//     eligibility authority the bank loader applies (camera/non-baked refuse);
//   - a roster figure (precomputed rest + name tree) plays the state machine:
//     idle → walk → run → fall all resolve to authentic clips, retarget onto
//     the figure, and MOVE its bones (measured quaternion deltas);
//   - the scripted one-shot path (CombatRun) plays and completes explicitly;
//   - the travel payload flows through the fv-53 consumer contract;
//   - an unavailable state is an explicit fallback, never a silent hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import { CanonicalClipSource } from '../src/player/spider/smu-clips.js'
import { createSmuPlayer } from '../src/player/spider/smu-player.js'
import { hydrateRest, tgtFromJson } from '../src/player/spider/smu-retarget.js'

const PRE = 'assets/verify/smu_restposes.json'
const pre = JSON.parse(fs.readFileSync(PRE, 'utf8'))
const srcInfo = { rest: hydrateRest(pre.source.rest), height: pre.source.height }

// one shared canonical source (the stripped parse takes seconds)
const source = await CanonicalClipSource.fromDisk()

function groundAction(velocity = [0, 0, 0]) {
  const v = Array.isArray(velocity) ? new T.Vector3(...velocity) : velocity
  return { mode: 'ground', velocity: v, move: null, moveAge: 0, age: 0 }
}
function airAction(vy = -2) {
  return { mode: 'air', velocity: new T.Vector3(0, vy, 0), move: null, moveAge: 0, age: 0 }
}
async function drive(player, { frames = 90, dt = 1 / 60, speed = 0, action = null } = {}) {
  for (let i = 0; i < frames; i++) {
    player.update(i * dt, dt, speed, i === 0 && false, action)
    await new Promise((r) => setTimeout(r, 0))
  }
}

test('the canonical clip source serves the authentic library with the loader eligibility', () => {
  assert.ok(source.size >= 340, `only ${source.size} clips parsed from the canonical GLB`)
  const idle = source.clip('Idle')
  assert.ok(idle.duration > 1, 'Idle serves with its real duration')
  assert.throws(() => source.clip('_Cam_Menu_01'), /not roster-eligible/, 'camera-path clips refuse')
  assert.throws(() => source.clip('Not_A_Real_Clip'), /not roster-eligible/, 'unknown names refuse')
})

test('a roster figure plays the state machine: idle → walk → run → fall, bones actually move', async (t) => {
  const model = pre.models.find((m) => m.name.includes('Agent Venom')) ?? pre.models[0]
  const tgt = tgtFromJson(model)
  const player = createSmuPlayer({ scene: tgt.root, rest: tgt.rest, height: tgt.height, label: tgt.label, srcInfo, clipSource: source })
  // a rest snapshot for the motion proof
  const node = tgt.root.children.find((c) => c.name === model.roles['l_forearm']) ?? tgt.root.children[0]
  const restQ = node.quaternion.clone()
  const states = []
  const dt = 1 / 60
  let i = 0
  const phase = async (frames, speed, action) => {
    for (let k = 0; k < frames; k++, i++) {
      player.update(i * dt, dt, speed, false, action)
      const clip = player.probe.clip
      if (clip && (states.at(-1)?.clip !== clip)) states.push({ state: player.probe.state, clip })
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  await phase(70, 0, groundAction())            // idle
  await phase(120, 2, groundAction([0, 0, 2]))  // walk
  await phase(120, 6, groundAction([0, 0, 6]))  // run
  await phase(120, 0, airAction(-2))            // fall
  const served = new Set(states.map((s) => s.clip))
  assert.ok(served.has('Idle'), `Idle never served (got: ${[...served].join(', ')})`)
  assert.ok([...served].some((c) => /^(Walk|Sprint)/.test(c)), `no walk clip served (got: ${[...served].join(', ')})`)
  assert.ok([...served].some((c) => /^Fall/.test(c)), `no fall clip served (got: ${[...served].join(', ')})`)
  assert.ok(player.probe.fallbacks === 0, `${player.probe.fallbacks} fallbacks — the core states must resolve on a full-role rig`)
  // the retarget moved the figure: the forearm rides a real quaternion delta
  const moved = restQ.angleTo(node.quaternion)
  assert.ok(moved > 0.05, `the forearm moved only ${moved.toFixed(4)} rad — the mixer is not driving the figure`)
  console.log(`    ${model.name}: states ${states.map((s) => `${s.state}→${s.clip}`).join(', ')} | forearm moved ${moved.toFixed(3)} rad`)
  player.dispose()
})

test('the scripted one-shot plays, completes explicitly, and its travel flows through fv-53', async (t) => {
  const model = pre.models[0]
  const tgt = tgtFromJson(model)
  const player = createSmuPlayer({ scene: tgt.root, rest: tgt.rest, height: tgt.height, label: tgt.label, srcInfo, clipSource: source })
  const deltas = []
  player.consumeTravel((p) => deltas.push(p))
  const played = await player.playOnce('CombatRun')
  assert.equal(played, true, 'CombatRun (direct one-shot) refused')
  const dt = 1 / 120
  let done = false
  for (let i = 0; i < 400 && !done; i++) {
    player.update(i * dt, dt, 0, false, null)
    done = player.probe.events.some((e) => e.kind === 'one-shot-complete')
    await new Promise((r) => setTimeout(r, 0))
  }
  assert.equal(done, true, 'the one-shot never completed')
  assert.ok(deltas.length > 0, 'no travel payload flowed for a travelling clip')
  assert.equal(deltas[0].clip, 'CombatRun')
  assert.ok(deltas[0].cls, 'the class rides the payload')
  player.dispose()
})

test('an unavailable state is an explicit fallback, never a silent hold', async (t) => {
  const model = pre.models[0]
  const tgt = tgtFromJson(model)
  // a source where every ground candidate is ineligible
  const stubSource = {
    eligibility: (n) => ({ eligible: false, reason: 'stub' }),
    clip: (n) => { throw new Error('should not be asked') },
    size: 0,
  }
  const player = createSmuPlayer({ scene: tgt.root, rest: tgt.rest, height: tgt.height, label: tgt.label, srcInfo, clipSource: stubSource })
  await drive(player, { frames: 60, speed: 0, action: groundAction() })
  assert.equal(player.probe.fallbacks, 1, 'the unservable state must be recorded exactly once per entry')
  assert.equal(player.probe.clip, null, 'nothing served')
  player.dispose()
})
