// The SMU roster player (fv-08) — the state machine on a FOREIGN rig.
//
// makeSpiderPlayer drives the game's own skeleton; a roster figure is a
// Clown001-biped SMU package. This player gives it the same STATE vocabulary
// (fuser-states' stateOf/resolve — the same rows the native fuser layer
// serves) while the POSE comes from the viewer-proven retarget engine:
// every state's authentic clip retargets onto the figure's rest
// (retargetClip — sync, ~10 ms a clip, cached per figure) and plays on the
// figure's own mixer with the foundation's crossfade conventions.
//
// Ownership, unchanged: the mixer drives BONES only; the caller owns the
// figure root's position and yaw. The retargeted hips track carries the
// authored body path in the figure's local frame — its per-frame consumption
// rides the fv-53 consumer interface when the roster enters the game (the
// in-game leg is fv-22-blocked); this player exposes the same
// consumeTravel(fn) surface so the wiring is one call, not new machinery.
//
// No procedural fallback exists under a foreign rig — instead every
// unresolved state is EXPLICIT: the resolve null lands in the event ring and
// the figure holds its last pose, exactly like the viewer's own behavior.
import * as T from 'three'
import { retargetClip } from './smu-retarget.js'
import { resolve as resolveState, stateOf } from './fuser-states.js'

const EVENT_LIMIT = 200

export function createSmuPlayer({ scene, rest, height, label, srcInfo, clipSource }) {
  const mixer = new T.AnimationMixer(scene)
  const runtime = {
    disposed: false,
    state: null, clip: null, direct: false,
    weight: 0, target: 0,
    speedRef: { speed: 0 },
    actions: new Map(),      // clip name → { action, row, direct }
    retargeted: new Map(),   // clip name → retargeted THREE.AnimationClip
    travelConsumer: null,
    travelConsumed: false, lastTravel: null, travelTrack: null,
    shotDone: false,
    events: [],
  }
  const event = (kind, detail = {}) => {
    runtime.events.push({ t: performance.now() / 1000, kind, ...detail })
    if (runtime.events.length > EVENT_LIMIT) runtime.events.shift()
  }
  const tgt = { root: scene, rest, height, label }

  // the retargeted clip for one name — cached per figure
  function retargetedClip(name) {
    if (runtime.retargeted.has(name)) return runtime.retargeted.get(name)
    const src = clipSource.clip(name) // eligibility enforced, throws loudly
    const r = retargetClip(src, srcInfo, tgt)
    if (!r.bound) throw new Error(`clip "${name}" bound nothing onto ${label}`)
    runtime.retargeted.set(name, r.clip)
    return r.clip
  }

  function startClip(name, { state = null, loop = false, pace = null, fade = 0.2, direct = false }) {
    const prev = runtime.clip
    let entry = runtime.actions.get(name)
    if (!entry) {
      const clip = retargetedClip(name)
      const action = mixer.clipAction(clip)
      runtime.actions.set(name, { action, direct })
      entry = runtime.actions.get(name)
      const hip = clip.tracks.find((tr) => tr.name.endsWith('.position') && /hips|pelvis|clown\d*pelvis/i.test(tr.name))
      runtime.travelTrack = hip ? { interp: hip.createInterpolant(), name: hip.name } : null
    }
    runtime.state = state
    runtime.clip = name
    runtime.direct = direct
    runtime.shotDone = false
    entry.action.setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1)
    entry.action.clampWhenFinished = !loop
    entry.action.reset().fadeIn(fade).play()
    if (pace != null && (state === 'run' || state === 'walk' || state === 'wallRun')) {
      entry.action.setEffectiveTimeScale(Math.min(Math.max(runtime.speedRef.speed / pace, 0.8), 2.2))
    } else {
      entry.action.setEffectiveTimeScale(1)
    }
    if (prev && prev !== name && runtime.actions.get(prev)?.action.isRunning()) {
      runtime.actions.get(prev).action.fadeOut(fade)
      event('crossfade', { from: prev, to: name, fade, direct })
    } else {
      event('activate', { state, clip: name, direct })
    }
    return true
  }

  // the scripted one-shot surface (the demo/override path, never a chain)
  async function playOnce(name, fade = 0.2) {
    if (runtime.disposed) return false
    const ok = startClip(name, { loop: false, fade, direct: true })
    if (ok) runtime.weight = Math.max(runtime.weight, 0.01)
    return ok
  }

  // the fv-53 travel consumer — same contract as the native fuser layer
  function consumeTravel(fn) {
    runtime.travelConsumer = fn || null
    if (!fn) runtime.travelConsumed = false
    return () => { runtime.travelConsumer = null; runtime.travelConsumed = false }
  }

  function update(t, dt, speed, reset, action, dancing) {
    if (runtime.disposed) return
    runtime.speedRef.speed = speed
    if (reset) {
      mixer.stopAllAction()
      runtime.actions.clear()
      runtime.state = runtime.clip = null
      runtime.weight = runtime.target = 0
      runtime.shotDone = false
      event('reset')
      return
    }
    const state = stateOf(action, speed)
    const directIn = runtime.direct && runtime.clip && runtime.actions.get(runtime.clip)?.action.isRunning()
    let row = null
    if (state && !dancing && !directIn) {
      row = resolveState(state, speed, (n) => clipSource.eligibility(n).eligible)
      if (!row && state !== runtime.lastUnserved) {
        runtime.lastUnserved = state
        event('fallback', { state, clip: null, reason: 'no authentic candidate is roster-eligible for this state' })
      }
      if (row) runtime.lastUnserved = null
    }
    const stateTarget = row ? row.clip : null
    runtime.target = (stateTarget || directIn) ? 1 : 0
    runtime.weight += (runtime.target - runtime.weight) * (1 - Math.exp(-dt * 9))
    if (stateTarget && stateTarget !== runtime.clip) {
      startClip(stateTarget, { state, loop: row.loop, pace: row.pace, fade: row.fade ?? 0.2, travel: row.travel })
    } else if (stateTarget && stateTarget === runtime.clip && state !== runtime.state) {
      runtime.state = state
      event('state-shift', { state, clip: runtime.clip })
    }
    if (runtime.weight < 0.01 && !stateTarget && !directIn) {
      if (runtime.clip) {
        const e = runtime.actions.get(runtime.clip)
        if (e && e.action.isRunning()) e.action.stop()
        runtime.state = runtime.clip = runtime.direct = null
        event('hand-back', { reason: 'state unservable' })
      }
      return
    }
    mixer.update(dt)
    // the fv-53 travel payload (see smu-retarget/fuser-layer): the retargeted
    // hips track carries the authored body path; the consumer decides what
    // reaches the motor — the mixer never moves the root
    if (runtime.travelConsumer && runtime.travelTrack && runtime.clip) {
      const e = runtime.actions.get(runtime.clip)
      if (e && e.action.isRunning()) {
        const tt = e.action.time
        const t0 = Math.max(0, tt - dt)
        if (tt >= t0) {
          const p0 = runtime.travelTrack.interp.evaluate(t0)
          const prev = [p0[0], p0[1], p0[2]]
          const now = runtime.travelTrack.interp.evaluate(tt)
          const payload = {
            clip: runtime.clip, state: runtime.state, direct: runtime.direct,
            cls: clipSource.eligibility(runtime.clip)?.clip?.measuredClass ?? null,
            dx: now[0] - prev[0], dy: now[1] - prev[1], dz: now[2] - prev[2], t: tt,
          }
          runtime.lastTravel = payload
          if (Math.abs(payload.dx) + Math.abs(payload.dy) + Math.abs(payload.dz) > 0) {
            runtime.travelConsumed = true
            runtime.travelConsumer(payload)
          }
        }
      }
    }
    const e = runtime.actions.get(runtime.clip)
    if (e && !runtime.loop && !e.action.isRunning() && e.action.time >= (e.action.getClip().duration - 1e-4) && !runtime.shotDone) {
      runtime.shotDone = true
      event('one-shot-complete', { clip: runtime.clip })
    }
  }

  const probe = {
    get ready() { return true },
    get state() { return runtime.state },
    get clip() { return runtime.clip },
    get weight() { return +runtime.weight.toFixed(4) },
    get served() { return [...runtime.retargeted.keys()] },
    get fallbacks() { return runtime.events.filter((e) => e.kind === 'fallback').length },
    get events() { return runtime.events },
    get travelConsumed() { return runtime.travelConsumed },
    get lastTravel() { return runtime.lastTravel },
    label,
  }

  function dispose() {
    if (runtime.disposed) return 0
    runtime.disposed = true
    mixer.stopAllAction()
    let n = 0
    for (const [name, e] of runtime.actions) { mixer.uncacheAction(e.action.getClip()); n++ }
    runtime.actions.clear()
    runtime.retargeted.clear()
    runtime.state = runtime.clip = null
    event('dispose', { uncached: n })
    return n
  }

  return { update, playOnce, consumeTravel, probe, dispose, mixer }
}
