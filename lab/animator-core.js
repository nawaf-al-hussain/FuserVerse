// The FuserController animator, emulated (fv-68).
//
// The lab used to pick clips by hand and guess their hand-offs. This runs the
// game's OWN state machines instead, read from lab-assets/controller.json —
// an export of Spider Fuser's AnimatorController (11 layers, 218 states, every
// blend tree with its authored thresholds and positions, every transition with
// its conditions, exit time and fixed duration). The data comes from
// SpideyReverseEng: assets/animations/controllers/FuserController.json (the
// Unity AssetBundle dump) through scripts/export_controller.py.
//
// What is exact here: the states, their clip(s) and playback speed, the 1D
// blend thresholds, the transition conditions, exit times and fade durations,
// the layer weights and blending modes, the default states.
// What is approximated (and marked so below): Unity's FreeformCartesian 2D
// weighting (this uses an inverse-distance blend that is exact at the authored
// positions) and the additive layers' reference pose: three.js has no
// additive-clip blending, so the additive layers (lean, wind, landing) are
// applied as explicit rotation deltas — the clip's rotation relative to its
// own first frame — premultiplied onto the base pose by their weight. Unity's
// default additive reference is that first frame; the controller dump does not
// carry the reference pose itself.
//
// Pose blending is done by three.js AnimationMixer weights: every clip the
// live states reference plays as a paused action whose time and weight are set
// here each frame.
import * as T from 'three'

const clamp01 = (v) => Math.max(0, Math.min(1, v))
const EPS = 1e-5

// inverse-distance blend over authored positions (exact at the positions)
function idw2(children, x, y) {
  let sum = 0
  const w = children.map((c) => {
    const d = Math.hypot(x - c.pos[0], y - c.pos[1])
    const v = d < 1e-6 ? 1e9 : 1 / (d * d * d * d)
    sum += v
    return v
  })
  return children.map((c, i) => ({ node: c.node, weight: w[i] / sum }))
}

function evalTree(node, p, out, scale) {
  if (node.clip !== undefined) { out.push({ clip: node.clip, weight: scale }); return }
  const kids = node.children
  if (node.type === 0) {                        // 1D
    const v = p[node.param] ?? 0
    const thr = kids.map((k) => k.thr)
    let lo = 0
    while (lo < thr.length - 2 && v >= thr[lo + 1]) lo++
    const t = thr[lo + 1] > thr[lo] ? clamp01((v - thr[lo]) / (thr[lo + 1] - thr[lo])) : 0
    evalTree(kids[lo].node, p, out, scale * (1 - t))
    evalTree(kids[lo + 1].node, p, out, scale * t)
    return
  }
  if (node.type === 4) {                        // Direct
    for (const k of kids) evalTree(k.node, p, out, scale * clamp01(p[k.param] ?? 0))
    return
  }
  // 2D (FreeformCartesian in this controller) — approximated, see the header
  const x = p[node.param] ?? 0, y = p[node.paramY] ?? 0
  for (const k of idw2(kids, x, y)) if (k.weight > 1e-4) evalTree(k.node, p, out, scale * k.weight)
}

export function createAnimator({ mixer, clipOf, poseOnly, controller }) {
  const params = {}
  for (const prm of controller.parameters) params[prm.name] = prm.type === 'bool' ? false : 0
  const layers = controller.layers.map((L, li) => ({
    index: li, blending: L.blending, weight: li === 0 ? 1 : L.weight, default: L.default,
    states: L.states, byName: new Map(L.states.map((s, i) => [s.name, i])), live: [],
  }))
  const actions = new Map()      // clip name -> paused action
  const active = new Map()       // action -> weight this frame
  const additive = []            // [clip, weight, time] of the additive layers this frame
  const addBindings = new Map()  // clip -> [{ node, track, interpolant, reference }]

  function action(name) {
    if (!actions.has(name)) {
      const clip = clipOf(name)
      if (!clip) return null
      const a = mixer.clipAction(poseOnly(clip))
      a.setLoop(T.LoopRepeat, Infinity)
      a.play()
      a.paused = true
      a.enabled = false
      a.setEffectiveWeight(0)
      actions.set(name, a)
    }
    return actions.get(name)
  }

  // the duration that defines a state's normalized time: its longest leaf
  function leavesOf(state) {
    const out = []
    for (const t of state.trees) evalTree(t, params, out, 1)
    return out
  }
  const clipDuration = (name) => clipOf(name)?.duration || 1
  // the longest leaf (states without clips, and cross-fade normalized durations)
  const durationOf = (state) => {
    let d = 0
    const walk = (n) => { if (n.clip !== undefined) d = Math.max(d, clipDuration(n.clip)); else n.children.forEach((k) => walk(k.node)) }
    state.trees.forEach(walk)
    return d || 1
  }
  // Unity keeps a blend tree's clips in normalized-phase sync: the state's
  // length is the weight-blended duration of the clips currently playing, so
  // a lone clip runs at 1x and clips fade their phase together while blending
  const blendedDuration = (state) => {
    let sum = 0, ws = 0
    for (const l of leavesOf(state)) { const w = l.weight; if (!(w > 0) || !l.clip) continue; sum += w * clipDuration(l.clip); ws += w }
    return ws > 0 ? sum / ws : 1
  }
  const hasClips = (state) => state.trees.length > 0

  function find(stateName, layerHint = -1) {
    if (layerHint >= 0 && layers[layerHint].byName.has(stateName)) return { layer: layers[layerHint], state: layers[layerHint].states[layers[layerHint].byName.get(stateName)] }
    for (const L of layers) if (L.byName.has(stateName)) return { layer: L, state: L.states[L.byName.get(stateName)] }
    return null
  }

  function startIn(L, state, { weight = 1, target = 1, rate = 0, normTime = 0 } = {}) {
    const inst = { state, weight, target, rate, normTime, duration: durationOf(state), speed: state.speed || 1 }
    L.live.push(inst)
    return inst
  }
  const clearLayer = (L) => { for (const i of L.live) { i.target = 0; i.rate = 1e9 } }

  const api = {
    params,
    set(name, v) { params[name] = v },
    get(name) { return params[name] ?? 0 },
    setBool(name, v) { params[name] = !!v },
    getBool(name) { return !!params[name] },
    setLayerWeight(li, w) { if (layers[li]) layers[li].weight = li === 0 ? 1 : w },
    getLayerWeight: (li) => layers[li].weight,
    // Animator.Play(name, layer, normalizedTime): an instant switch
    play(stateName, { layer = -1, normTime = 0 } = {}) {
      const f = find(stateName, layer)
      if (!f) { console.warn('animator: no state', stateName); return false }
      clearLayer(f.layer)
      startIn(f.layer, f.state, { normTime })
      return true
    },
    // Animator.CrossFadeInFixedTime(name, fixedDuration, layer, offset)
    crossFade(stateName, seconds, { layer = -1, offset = 0 } = {}) {
      const f = find(stateName, layer)
      if (!f) { console.warn('animator: no state', stateName); return false }
      const L = f.layer
      if (!(seconds > 0) || !L.live.some((i) => i.target > 0)) { api.play(stateName, { layer: L.index, normTime: offset }); return true }
      for (const i of L.live) { i.target = 0; i.rate = 1 / seconds }
      startIn(L, f.state, { weight: 0, target: 1, rate: 1 / seconds, normTime: offset })
      return true
    },
    // Animator.CrossFade(name, normalizedDuration, layer, offset)
    crossFadeNormalized(stateName, normDur, opts = {}) {
      const f = find(stateName, opts.layer ?? -1)
      return f ? api.crossFade(stateName, normDur * durationOf(f.state), opts) : false
    },
    isInTransition(li) { return layers[li].live.length > 1 || layers[li].live.some((i) => i.weight !== i.target) },
    current(li) { const L = layers[li]; const i = L.live[L.live.length - 1]; return i ? i.state.name : null },
    normalizedTime(li) { const L = layers[li]; const i = L.live[L.live.length - 1]; return i ? i.normTime : 0 },
    // FuserController.isTagPlayingAbs(tag, layer): the current or the incoming state carries the tag
    isTagPlaying(tag, layer = -1) {
      for (const L of layers) {
        if (layer >= 0 && L.index !== layer) continue
        for (const i of L.live) if (i.weight > 0.5 && i.state.tag === tag) return true
      }
      return false
    },
    update(dt) {
      active.clear()
      // 1. advance every live instance
      for (const L of layers) {
        for (const i of L.live) {
          if (hasClips(i.state)) i.duration = blendedDuration(i.state)
          i.normTime += (dt * i.speed) / i.duration
          if (i.rate > 0) i.weight = i.weight < i.target ? Math.min(i.target, i.weight + dt * i.rate) : Math.max(i.target, i.weight - dt * i.rate)
          else i.weight = i.target
        }
        L.live = L.live.filter((i) => !(i.target === 0 && i.weight <= 0))
      }
      // 2. transitions of each layer's current state (Unity checks them in order)
      for (const L of layers) {
        const cur = L.live[L.live.length - 1]
        if (!cur || cur.target === 0) continue
        for (const tr of cur.state.transitions) {
          const ok = tr.conds.every(([n, mode, thr]) => {
            const v = params[n] ?? 0
            switch (mode) {
              case 'If': return !!v
              case 'IfNot': return !v
              case 'Greater': return v > thr
              case 'Less': return v < thr
              case 'Equals': return v === thr
              case 'NotEqual': return v !== thr
              default: return false
            }
          })
          if (!ok) continue
          if (tr.hasExit && cur.normTime < tr.exit) continue
          if (tr.to === null || tr.to === undefined) {
            // Exit: the state machine re-enters at its default state (an empty
            // default such as Null / Null_Air empties the layer)
            const def = L.states[L.default]
            if (hasClips(def)) api.crossFade(def.name, tr.fixed ? tr.dur : tr.dur * cur.duration, { layer: L.index, offset: tr.offset })
            else for (const i of L.live) { i.target = 0; i.rate = tr.dur > 0 ? 1 / tr.dur : 1e9 }
            break
          }
          api.crossFade(tr.to, tr.fixed ? tr.dur : tr.dur * cur.duration, { layer: L.index, offset: tr.offset })
          break
        }
      }
      // 3. compose the layers the way Unity stacks them — each override layer
      //    replaces the pose built so far by its contribution c: pose = pose(1-c) + layer(c).
      //    A layer's clips therefore weigh c_j × Π_{k>j}(1 - c_k).
      additive.length = 0
      const contrib = layers.map((L) => {
        if (!(L.weight > 0)) return 0
        const sum = L.live.reduce((s, i) => s + (hasClips(i.state) ? i.weight : 0), 0)
        // an additive layer adds to the pose below and never scales it
        return L.blending === 1 ? 0 : clamp01(sum * L.weight)
      })
      const suffix = new Array(layers.length + 1).fill(1)
      for (let k = layers.length - 1; k >= 0; k--) suffix[k] = suffix[k + 1] * (1 - contrib[k])
      layers.forEach((L, j) => {
        if (L.blending === 1) {
          for (const i of L.live) {
            if (!hasClips(i.state)) continue
            for (const leaf of leavesOf(i.state)) {
              const w = leaf.weight * i.weight * L.weight
              if (w > 1e-3 && leaf.clip && clipOf(leaf.clip)) additive.push([leaf.clip, w, ((i.normTime % 1) + 1) % 1 * (clipOf(leaf.clip).duration || 1)])
            }
          }
          return
        }
        if (contrib[j] <= 0) return
        for (const i of L.live) {
          if (!hasClips(i.state)) continue
          for (const leaf of leavesOf(i.state)) {
            const w = leaf.weight * i.weight * L.weight * suffix[j + 1]
            if (w <= 1e-4 || !leaf.clip) continue
            const a = action(leaf.clip)
            if (!a) continue
            const dur = clipOf(leaf.clip)?.duration ?? 1
            const e = active.get(a)
            // loop the clip's sample time; normTime itself keeps counting for exit times
            if (e) { e.w += w; if (w > e.top) { e.top = w; e.t = ((i.normTime % 1) + 1) % 1 * dur } }
            else active.set(a, { w, top: w, t: ((i.normTime % 1) + 1) % 1 * dur })
          }
        }
      })
      // 4. apply to the mixer
      for (const [name, a] of actions) {
        const e = active.get(a)
        if (!e) { if (a.enabled) { a.enabled = false; a.setEffectiveWeight(0) } continue }
        a.enabled = true
        a.time = e.t
        a.setEffectiveWeight(e.w)
      }
    },
    // applies the additive layers on top of the pose the mixer just wrote
    // (call after mixer.update)
    postUpdate() {
      for (const [name, w, t] of additive) {
        let binds = addBindings.get(name)
        if (!binds) {
          binds = []
          for (const tr of clipOf(name).tracks) {
            if (!tr.name.endsWith('.quaternion')) continue
            const node = T.PropertyBinding.findNode(mixer.getRoot(), tr.name.slice(0, -11))
            if (!node) continue
            const interp = tr.createInterpolant()
            binds.push({ node, interp, ref: new T.Quaternion(...interp.evaluate(0)) })
          }
          addBindings.set(name, binds)
        }
        for (const b of binds) {
          const q = new T.Quaternion(...b.interp.evaluate(t))
          // delta = clip rotation relative to its first frame, by weight, onto the base
          q.premultiply(b.ref.clone().invert()).slerp(new T.Quaternion(), 1 - w)
          b.node.quaternion.premultiply(q)
        }
      }
    },
    // debug: a clip's tracks and the first / last value of every position track
    clipInfo(name) {
      const c = clipOf(name); if (!c) return null
      return { duration: c.duration, tracks: c.tracks.map((t) => { const v = t.values; return [t.name, t.times.length, t.name.endsWith('.position') ? [Array.from(v.slice(0, 3)).map((x) => +x.toFixed(3)), Array.from(v.slice(-3)).map((x) => +x.toFixed(3))] : undefined] }) }
    },
    // Unity's current / next AnimatorStateInfo for a layer, read by tag or by
    // name: the incoming state is the newest live instance, the current one the
    // heaviest (through a transition the source keeps the weight)
    stateInfo(li, key, value) {
      const live = layers[li] ? layers[li].live : []
      let heavy = null
      for (const i of live) if (!heavy || i.weight > heavy.weight) heavy = i
      const next = live.length ? live[live.length - 1] : null
      return { cur: !!heavy && heavy.state[key] === value, next: !!next && next.state[key] === value }
    },
    // FuserController.isTagPlaying(tag, layer): the CURRENT state carries the tag
    isTag(tag, li) { return this.stateInfo(li, 'tag', tag).cur },
    // FuserController.isTagPlayingAbs(tag, layer): the current OR the incoming state does
    isTagPlayingAbs(tag, li) { const t = this.stateInfo(li, 'tag', tag); return t.cur || t.next },
    isNamePlayingAbs(name, li) { const t = this.stateInfo(li, 'name', name); return t.cur || t.next },
    // FuserController.isNamePlayingAbs(name, layer): the current or the incoming state has that NAME
    isStatePlaying(name, layer = -1) {
      for (const L of layers) {
        if (layer >= 0 && L.index !== layer) continue
        for (const i of L.live) if (i.weight > 0.5 && i.state.name === name) return true
      }
      return false
    },
    // the incoming (or current, outside a transition) state's tag on a layer
    nextStateTag(li, tag) {
      const L = layers[li], live = L ? L.live : []
      const i = live.length ? live[live.length - 1] : null
      return !!i && i.state.tag === tag
    },
    // Fuser::CheckCrashFall: the air layer's current state is WallCrashFalling and
    // the incoming state is not yet Null_Air (Unity's GetNextAnimatorStateInfo
    // returns the current state itself outside a transition)
    checkCrashFall() {
      const L = layers[1], live = L ? L.live : []
      const cur = live.length ? live[live.length - 1].state.name : null
      if (cur !== 'WallCrashFalling') return false
      return live.length < 2 || live[live.length - 1].state.name !== 'Null_Air'
    },
    // the clips contributing this frame: [name, weight, time]
    activeClips() { return [...active.entries()].map(([a, e]) => [a.getClip().name, +e.w.toFixed(2), +e.t.toFixed(2)]) },
    debugLayer(li) { return (layers[li] ? layers[li].live : []).map((i) => ({ name: i.state.name, t: +i.normTime.toFixed(3), dur: +i.duration.toFixed(3), speed: i.speed, w: +i.weight.toFixed(2), target: i.target })) },
    debug() {
      return layers.filter((L) => L.live.length).map((L) => `L${L.index}:${L.live.map((i) => `${i.state.name}@${i.normTime.toFixed(2)}×${i.weight.toFixed(2)}`).join('+')}`).join('  ')
    },
  }
  // start every layer in its default state
  for (const L of layers) startIn(L, L.states[L.default])
  return api
}
