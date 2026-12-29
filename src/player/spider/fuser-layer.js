// The FuserVerse runtime layer (P1-02/03 wiring, fv-50 integration): the
// production player's mixer driven by AUTHENTIC FuserVerse clips through the
// fuser loader (fuser-clips.js) and the fuser state mapping (fuser-states.js).
//
// What this layer is: a SECOND clip layer beside the asm2 locomotion layer in
// the spider player's update. It resolves the motor's action to a state row,
// lazily loads the state's family from the bank, activates the resolved clip
// on its own mixer, and blends the mixer's pose over the procedural pose with
// the same capture/blend convention the asm2 layer established (procedural
// pose captured, mixer pose on top, weight eased by the state's fade). When
// it cannot serve a state — family not loaded yet, clip missing from the
// bank, resolve() explicit-null — it says so in its event log and steps
// aside: the procedural pose (and the asm2 bank where configured) continues.
//
// Ownership, kept honest:
//   - the mixer drives BONES only. The layer never writes the player root's
//     position or yaw — the motor owns those (play.js copies motor.position
//     into actor.root every frame).
//   - RootT: the bank's hip track carries the authored body path (the fv-48
//     proof). The layer consumes the Y (the authored body height — the
//     foundation's clip-bounce convention, exactly what the asm2 bank does)
//     and STRIPS the XZ travel: the hip's XZ delta is never applied, so no
//     authored travel leaks into the figure while the RootT→motor interface
//     waits behind its owner-approved gate. `travelConsumed` stays false and
//     the state mapping's travel:'clip' rows are recorded per activation.
//   - procedural fallback: without look.fuser this layer does not exist and
//     the player is byte-for-byte the previous machine.
//
// Config (look.fuser): { bank (bank GLB url), catalog?, census? } — catalog/
// census accept prefetched objects or URLs (fetched on init). Diagnostics:
// the layer exposes a read-only probe (state, clip, weight, families,
// fallbacks, events) the tests and the browser fixture record.
import * as T from 'three'
import { FuserClipLoader, FuserClipError } from './fuser-clips.js'
import { bankReaderFor } from './fuser-bank-web.js'
import { resolve as resolveState, stateOf } from './fuser-states.js'

const EVENT_LIMIT = 200

async function fetchJson(source) {
  if (typeof source === 'object') return source
  const res = await fetch(source)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${source}`)
  return res.json()
}

export function createFuserLayer({ asset, bones, look }) {
  const cfg = look?.fuser
  if (!cfg?.bank) throw new Error('fuser layer needs look.fuser.bank')
  const mixer = new T.AnimationMixer(asset.scene)
  const boneFor = new Map(bones.map((b) => [b.name, b]))
  // the hip's own rest local — the XZ anchor the ownership convention holds
  const hipBone = boneFor.get('hip')
  if (!hipBone) throw new Error('fuser layer: the rig has no hip bone')
  const hipRest = hipBone.position.clone()

  const runtime = {
    ready: false, disposed: false,
    loader: null, mixer,
    state: null, clip: null, loop: false, direct: false,
    weight: 0, target: 0,
    speedRef: { speed: 0 },     // the caller's speed, for the stride pace
    actions: new Map(),       // clip name -> mixer action (this layer's mixer)
    served: new Set(),        // clips the loaded families serve (bank∩eligible)
    loading: new Map(),       // family -> in-flight promise
    failed: false, error: null,
    events: [],               // bounded ring, newest last
    travelConsumed: false,    // true only while a registered consumer is fed
    travelConsumer: null,     // fv-53: the RootT consumer (none → XZ stripped, unconsumed)
    travelTrack: null,        // the ACTIVE clip's bank-faithful hip track + interpolant
    lastTravel: null,         // the last delta handed to the consumer
    shotDone: false,          // the current one-shot completed
    drivenFor: new Map(),     // clip name -> [{bone, pos}] blend set
    hipRestBank: null,        // the bank's own hip rest, from the bank GLB
  }
  const event = (kind, detail = {}) => {
    runtime.events.push({ t: performance.now() / 1000, kind, ...detail })
    if (runtime.events.length > EVENT_LIMIT) runtime.events.shift()
  }

  // ---------- init: loader from the configured sources ----------
  const init = (async () => {
    try {
      const loaderArgs = { bankReader: cfg.bankReader ?? bankReaderFor(), bankPath: cfg.bank }
      if (cfg.catalog !== undefined && cfg.census !== undefined) {
        const [catalog, census] = await Promise.all([fetchJson(cfg.catalog), fetchJson(cfg.census)])
        loaderArgs.catalog = catalog
        loaderArgs.census = census
      }
      runtime.loader = new FuserClipLoader(loaderArgs)
      // the bank's own hip rest — the rebase anchor for the body height. With
      // a per-family bank map (fv-51) the anchor comes from the first family
      // file (locomotion): every family bank carries the SAME skeleton, so
      // the hip's rest local is identical in all of them.
      const firstBankPath = typeof cfg.bank === 'string'
        ? cfg.bank
        : cfg.bank?.bankBase
          ? cfg.bank.bankBase + 'locomotion.glb'
          : cfg.bank?.locomotion ?? Object.values(cfg.bank ?? {})[0]
      const bank = await runtime.loader._bankFor(firstBankPath)
      runtime.hipRestBank = bank.nodeRests?.hip ?? null
      runtime.ready = true
      event('ready', {
        bank: typeof cfg.bank === 'string' ? cfg.bank : `per-family map (${Object.keys(cfg.bank ?? {}).length} families)`,
        clips: bank.banks.size,
      })
      return true
    } catch (e) {
      runtime.failed = true
      runtime.error = e.message
      event('load-error', { error: e.message })
      // explicit: the layer stays down; the player keeps playing procedurally
      return false
    }
  })()

  // ---------- family loading (lazy, deduped, explicit) ----------
  const famLoaded = new Set() // families whose load completed — even when the
  // bank covered none of them (the miss list is the result; no re-request flood)
  async function ensureFamily(family) {
    if (!runtime.ready || famLoaded.has(family)) return true
    if (runtime.loading.has(family)) return runtime.loading.get(family)
    const p = (async () => {
      event('family-load', { family })
      const { clips, missing } = await runtime.loader.loadFamily(family)
      for (const n of clips.keys()) runtime.served.add(n)
      if (missing.length) event('family-missing', { family, missing })
      famLoaded.add(family)
      return true
    })()
    runtime.loading.set(family, p)
    try {
      return await p
    } catch (e) {
      event('load-error', { family, error: e.message })
      famLoaded.add(family) // a failed family does not re-request every frame
      return false
    } finally {
      runtime.loading.delete(family)
    }
  }

  // the bank's hip track, rebased into this rig's frame with the XZ travel
  // stripped (the ownership convention). Returns a fresh track — the loader's
  // cache stays bank-faithful.
  function hipTrackFor(track) {
    const times = track.times, values = track.values
    const out = new Float32Array(values.length)
    const bankRestY = runtime.hipRestBank ? runtime.hipRestBank.y : 0
    for (let i = 0; i < times.length; i++) {
      out[i * 3] = hipRest.x                     // XZ travel stripped
      out[i * 3 + 1] = hipRest.y + (values[i * 3 + 1] - bankRestY) // authored body height kept
      out[i * 3 + 2] = hipRest.z                 // XZ travel stripped
    }
    return new T.VectorKeyframeTrack('hip.position', [...times], [...out])
  }

  // the blend set for a clip: every track's bone, with the hip rebased
  function drivenFor(clip) {
    if (runtime.drivenFor.has(clip.name)) return runtime.drivenFor.get(clip.name)
    const driven = []
    for (const tr of clip.tracks) {
      const dot = tr.name.lastIndexOf('.')
      const bone = boneFor.get(tr.name.slice(0, dot))
      if (!bone) continue
      if (tr.name === 'hip.position') continue // handled specially below
      driven.push({ bone, pos: false })
    }
    driven.push({ bone: hipBone, pos: true })
    runtime.drivenFor.set(clip.name, driven)
    return driven
  }

  // ---------- the per-frame resolve (sync; async loads ride alongside) ----------
  // Returns the resolved row when a clip is servable NOW, else null (the
  // caller keeps the asm2/procedural path; the family load lands later).
  function targetOf(action, speed, dancing) {
    if (!runtime.ready || runtime.disposed) return null
    const state = stateOf(action, speed)
    if (!state || dancing) return null
    const available = (n) => runtime.served.has(n)
    const row = resolveState(state, speed, available)
    if (!row) return null
    return { state, ...row }
  }

  // a family to prefetch for a state, even while the current one is unresolved
  function familyOfState(state, speed = 0) {
    if (!runtime.ready) return null
    const row = resolveState(state, speed, null) // first candidate regardless of the bank
    if (!row) return null
    return runtime.loader.eligibility(row.clip).clip?.family ?? null
  }

  // ---------- activation (the one code path both the state machine and a
  // scripted direct one-shot ride) ----------
  async function startClip(clipName, { state = null, loop = false, pace = null, fade = 0.2, travel = 'none', direct = false }) {
    const loader = runtime.loader
    const prev = runtime.clip
    let action = runtime.actions.get(clipName)
    if (!action) {
      try {
        const clip = await loader.clip(clipName)
        if (runtime.disposed) return false // the continuation must not land on a dead layer
        // the hip track is rebased per rig at activation (a fresh track)
        const tracks = clip.tracks.map((tr) => tr.name === 'hip.position' ? hipTrackFor(tr) : tr)
        const rigClip = new T.AnimationClip(clip.name, clip.duration, tracks)
        action = mixer.clipAction(rigClip)
        runtime.actions.set(clipName, action)
        runtime.drivenFor.set(clipName, drivenFor(rigClip))
        // fv-53: the travel consumer reads the AUTHORED path from the
        // bank-faithful track (the loader's cache — never the stripped mixer
        // track), through the track's own interpolant
        const hip = clip.tracks.find((tr) => tr.name === 'hip.position')
        runtime.travelTrack = hip ? { interp: hip.createInterpolant(), dur: clip.duration } : null
      } catch (e) {
        if (runtime.disposed) return false
        if (!(e instanceof FuserClipError)) throw e
        event('fallback', { state, clip: clipName, reason: e.message })
        runtime.retryAt = performance.now() + 500 // bounded retry, never a spin
        return false
      }
    }
    if (runtime.disposed) return false // the cache hit path guards too
    runtime.state = state
    runtime.clip = clipName
    runtime.direct = direct
    runtime.loop = loop
    // the XZ strip is unconditional in this build: the authored RootT travel
    // is NEVER applied to the figure while the RootT→motor interface waits at
    // its owner gate (the per-activation 'travel' value is recorded in the
    // event log; the body-height Y rides through the bounce convention)
    runtime.travelConsumed = false
    runtime.shotDone = false
    action.setLoop(loop ? T.LoopRepeat : T.LoopOnce, loop ? Infinity : 1)
    action.clampWhenFinished = !loop
    action.reset().fadeIn(fade).play()
    if (pace != null && (state === 'run' || state === 'walk' || state === 'wallRun')) {
      // the stride pace, in the foundation convention: time scaled so the
      // feet track what moves under them
      action.setEffectiveTimeScale(Math.min(Math.max(runtime.speedRef.speed / pace, 0.8), 2.2))
    } else {
      action.setEffectiveTimeScale(1)
    }
    if (prev && prev !== clipName && runtime.actions.get(prev)?.isRunning()) {
      runtime.actions.get(prev).fadeOut(fade)
      event('crossfade', { from: prev, to: clipName, fade, direct })
    } else {
      event('activate', { state, clip: clipName, travel, travelConsumed: runtime.travelConsumed, direct })
    }
    return true
  }

  // An explicit, scripted one-shot OUTSIDE the state vocabulary: the demo
  // surface for the combat-family leg (the six-bank activation requirement).
  // No combat chain is invented — this never fires from the controller, only
  // from a caller asking for a named clip by name, through the same mixer
  // path, blend convention and ownership rules as a state clip.
  async function playOnce(name, fade = 0.2) {
    if (!runtime.ready || runtime.disposed) return false
    const ok = await startClip(name, { loop: false, fade, direct: true })
    if (!ok) return false
    runtime.weight = Math.max(runtime.weight, 0.01) // the easer takes it from here
    return true
  }

  // ---------- per-frame update (called by the player after the asm2 layer) ----------
  function update(t, dt, speed, reset, action, dancing) {
    if (runtime.disposed) return
    if (reset) {
      mixer.stopAllAction()
      runtime.actions.clear()
      runtime.state = runtime.clip = null
      runtime.weight = runtime.target = 0
      runtime.shotDone = false
      event('reset')
      return
    }
    if (!runtime.ready) return
    // family prefetch for the state the motor names (even while unresolved)
    const wantState = stateOf(action, speed)
    if (wantState && !dancing) {
      const fam = familyOfState(wantState, speed)
      if (fam) ensureFamily(fam)
    }
    const target = targetOf(action, speed, dancing)
    runtime.speedRef.speed = speed
    // a scripted direct one-shot holds the bones while it runs: the state
    // path steps aside (this is the documented playOnce override, never an
    // automatic chain) and hands back when the one-shot finishes
    const directIn = runtime.direct && runtime.clip && runtime.actions.get(runtime.clip)?.isRunning()
    const stateTarget = directIn ? null : target
    runtime.target = (stateTarget || directIn) ? 1 : 0
    // an explicitly unserved state (resolve() returned null with the family
    // loaded) is a fallback like any other — recorded once per state entry
    if (!stateTarget && !directIn && wantState && wantState !== runtime.lastUnserved && !dancing) {
      runtime.lastUnserved = wantState
      event('fallback', { state: wantState, clip: null, reason: 'no authentic candidate is served for this state' })
    }
    if (stateTarget) runtime.lastUnserved = null
    // activation fires on a clip CHANGE only — a finished one-shot holds its
    // clamped pose (the state row owns the decision, not the mixer clock),
    // and a failed activation retries on the bounded cooldown
    if (stateTarget && stateTarget.clip !== runtime.clip && performance.now() >= (runtime.retryAt ?? 0)) {
      startClip(stateTarget.clip, { state: stateTarget.state, loop: stateTarget.loop, pace: stateTarget.pace, fade: stateTarget.fade ?? 0.2, travel: stateTarget.travel })
    } else if (stateTarget && stateTarget.clip === runtime.clip && stateTarget.state !== runtime.state) {
      // the same clip serves the next row of the vocabulary (swingStart →
      // swing loops on Swing6): the state shifts, the mixer clock continues
      runtime.state = stateTarget.state
      event('state-shift', { state: stateTarget.state, clip: runtime.clip })
    }
    // the weight easing: in while a clip is servable, out when it is not
    runtime.weight += (runtime.target - runtime.weight) * (1 - Math.exp(-dt * 9))
    if (runtime.weight < 0.01 && !stateTarget && !directIn) {
      if (runtime.clip) {
        const a = runtime.actions.get(runtime.clip)
        if (a && a.isRunning()) a.stop()
        runtime.state = runtime.clip = runtime.direct = null
        event('hand-back', { reason: 'state unservable' })
      }
      return
    }
    if (!runtime.clip) return
    const driven = runtime.drivenFor.get(runtime.clip) ?? []
    if (!driven.length) return
    // capture the procedural pose (already blended with asm2 by the caller),
    // let the mixer write its pose, then blend by the eased weight
    const rest = driven.map((d) => d.pos ? d.bone.position.clone() : d.bone.quaternion.clone())
    mixer.update(dt)
    // fv-53: the authored travel, handed over ONLY while a consumer is
    // registered. Delta over the frame from the bank-faithful hip track; a
    // loop wrap (t0 > t) contributes nothing — the game's own loop convention
    // snaps the root back. The mixer's XZ strip is untouched: the consumer
    // carries the travel to the motor, the figure never moves itself.
    if (runtime.travelConsumer && runtime.travelTrack && runtime.clip) {
      const a = runtime.actions.get(runtime.clip)
      if (a && a.isRunning()) {
        const t = a.time
        const t0 = Math.max(0, t - dt)
        if (t >= t0) {
          // Interpolant.evaluate(t) returns a SHARED internal buffer and takes
          // no destination argument — copy the first evaluation before the
          // second overwrites it (the probe measured exactly that: every
          // delta 0)
          const p0 = runtime.travelTrack.interp.evaluate(t0)
          const prev = [p0[0], p0[1], p0[2]]
          const now = runtime.travelTrack.interp.evaluate(t)
          const delta = { dx: now[0] - prev[0], dy: now[1] - prev[1], dz: now[2] - prev[2], t }
          const elig = runtime.loader?.eligibility(runtime.clip)
          const payload = {
            clip: runtime.clip, state: runtime.state, direct: runtime.direct,
            cls: elig?.clip?.measuredClass ?? null, ...delta,
          }
          runtime.lastTravel = payload
          if (Math.abs(payload.dx) + Math.abs(payload.dy) + Math.abs(payload.dz) > 0) {
            runtime.travelConsumed = true
            runtime.travelConsumer(payload)
          }
        }
      }
    }
    // one-shot completion: LoopOnce actions finish on their own; report it
    const a = runtime.actions.get(runtime.clip)
    if (a && !runtime.loop && !a.isRunning() && a.time >= (a.getClip().duration - 1e-4) && !runtime.shotDone) {
      runtime.shotDone = true
      event('one-shot-complete', { clip: runtime.clip })
    }
    const hipRestBankY = runtime.hipRestBank ? runtime.hipRestBank.y : null
    for (let i = 0; i < driven.length; i++) {
      const d = driven[i]
      if (d.pos) {
        const bankY = d.bone.position.y
        // the mixer wrote the bank-frame hip; rebase Y into this rig's rest,
        // hold XZ at the rig's own rest (travel stripped), blend by weight —
        // the TARGET XZ is the constant rest local, never this frame's
        // procedural sway
        const targetY = hipRestBankY != null ? hipRest.y + (bankY - hipRestBankY) : bankY
        d.bone.position.set(
          rest[i].x + (hipRest.x - rest[i].x) * runtime.weight,
          rest[i].y + (targetY - rest[i].y) * runtime.weight,
          rest[i].z + (hipRest.z - rest[i].z) * runtime.weight)
      } else {
        rest[i].slerp(d.bone.quaternion, runtime.weight)
        d.bone.quaternion.copy(rest[i])
      }
    }
  }

  // ---------- diagnostics ----------
  const probe = {
    get ready() { return runtime.ready },
    get failed() { return runtime.failed },
    get error() { return runtime.error },
    get state() { return runtime.state },
    get clip() { return runtime.clip },
    get loop() { return runtime.loop },
    get weight() { return +runtime.weight.toFixed(4) },
    get families() { return [...new Set([...runtime.served].map((n) => runtime.loader?.eligibility(n).clip?.family).filter(Boolean))] },
    get served() { return [...runtime.served] },
    get fallbacks() { return runtime.events.filter((e) => e.kind === 'fallback').length },
    get events() { return runtime.events },
    get travelConsumed() { return runtime.travelConsumed },
    get lastTravel() { return runtime.lastTravel },
    config: { bank: cfg.bank },
  }

  // ---------- disposal ----------
  function dispose() {
    if (runtime.disposed) return 0
    runtime.disposed = true
    mixer.stopAllAction()
    let n = 0
    if (runtime.loader) {
      n += runtime.loader.disposeActions(mixer)
      n += runtime.loader.dispose()
    }
    runtime.actions.clear()
    runtime.served.clear()
    runtime.state = runtime.clip = null
    runtime.direct = false
    event('dispose', { actionsCleared: n })
    return n
  }

  // ---------- fv-53: the RootT travel consumer ----------
  // Registers (or clears, with null) the consumer of the clip's authored root
  // travel. While one is registered, every frame the layer computes the
  // AUTHORED hip path's delta over the frame (bank-frame XZ + Y, from the
  // bank-faithful track — the mixer's own strip is untouched) and hands it to
  // the consumer with the clip's class and the state row's travel authority;
  // travelConsumed is true exactly while deltas are being handed over. The
  // consumer decides what reaches the motor: the GAMEPLAY-SPEC rule stands —
  // RootT paths feed the motor, they never move the figure directly; travel
  // is consumed ONLY for clips whose authored data moves (the constant-RootT
  // family stays movement-code-driven), so the payload carries the class and
  // the row's travel authority for the consumer to gate on. No consumer →
  // exactly the shipped machine: XZ stripped, travelConsumed false.
  function consumeTravel(fn) {
    runtime.travelConsumer = fn || null
    if (!fn) runtime.travelConsumed = false
    return () => { runtime.travelConsumer = null; runtime.travelConsumed = false }
  }

  return { update, targetOf, probe, dispose, init, playOnce, consumeTravel }
}
