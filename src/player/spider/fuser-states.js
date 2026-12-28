// The FuserVerse state mapping (fv-02/fv-03 / P1-02–03): the foundation
// controller's state vocabulary resolved to AUTHENTIC FuserVerse clips.
//
// This layer only SUPPLIES candidates — the foundation's clips.js chains and
// the controller remain the authority for what actually plays. The mapping
// follows GAMEPLAY-SPEC.md exactly:
//   - the 17 controller states extend to the Fuser vocabulary (families,
//     loops, paces, crossfades, fallbacks);
//   - constant-RootT classes (Fall_*/Glide*/Fly*/SitLoop/Walk1/2/poses) are
//     recorded per state so no future integration treats them as travelling
//     clips (their travel is movement-code owned — the measured rule);
//   - combat chains are NOT invented: the combo order is recreation pending
//     owner captures, so combat states resolve only to idles/runs here;
//   - RootT→motor displacement is NOT implemented here — that exact
//     interface stays behind its owner-approved contract gate (work order
//     §8); the mixer drives bones only, per the foundation's asm2 precedent.
//
// FuserVerse layer (new file): no foundation file is modified by this module.
import { CLASSES } from './fuser-clips.js'

// Per-state authentic candidates, closest intent first. Fields:
//   clips        candidate clip names (data.json spellings, measured class attached)
//   loop/pace/fade  the foundation state-table conventions (clips.js §fields)
//   travel       'clip' (RootT-authored: the clip carries the body path —
//                future motor integration owns its application),
//                'motor' (constant-RootT class: the game's movement code owns
//                travel — the controller must not treat it as travelling),
//                'none' (in-place / no root track)
export const states = {
  idle: {
    clips: [{ name: 'Idle', cls: 'RootT', travel: 'clip' }, { name: 'CombatIdle', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.25,
  },
  walk: {
    clips: [{ name: 'Walk', cls: 'RootT', travel: 'clip' }, { name: 'Walk1', cls: 'ConstantT', travel: 'motor' }, { name: 'Walk2', cls: 'ConstantT', travel: 'motor' }],
    loop: true, pace: 2.0, fade: 0.25,
  },
  run: {
    clips: [{ name: 'Sprint', cls: 'RootT', travel: 'clip' }, { name: 'Walk', cls: 'RootT', travel: 'clip' }],
    loop: true, pace: 6.8, fade: 0.2,
  },
  stop: {
    clips: [{ name: 'FootStop_Loop', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.1,
  },
  crouch: {
    clips: [{ name: 'Crouch_Idle', cls: 'RootT', travel: 'clip' }, { name: 'Crouch_Walk', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.22,
  },
  jump: {
    clips: [{ name: 'Jump_High', cls: 'RootT', travel: 'clip' }, { name: 'Jump_Low', cls: 'RootT', travel: 'clip' }],
    loop: false, span: 0.5, fade: 0.14,
  },
  rise: {
    clips: [{ name: 'Jump_High', cls: 'RootT', travel: 'clip' }, { name: 'ChargeJump_Loop', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.18,
  },
  fall: {
    // the Fall_Back/Front/BL/BR/L/R family is the constant-RootT class
    // (v27-verified): the body height IS the clip's authored root data;
    // travel is movement-code owned. Fall_Start carries the authored arc.
    clips: [{ name: 'Fall_Start', cls: 'RootT', travel: 'clip' }, { name: 'Fall_Back', cls: 'ConstantT', travel: 'motor' }, { name: 'Fall_Front', cls: 'ConstantT', travel: 'motor' }, { name: 'FallL', cls: 'ConstantT', travel: 'motor' }, { name: 'FallR', cls: 'ConstantT', travel: 'motor' }],
    loop: true, pace: 0, fade: 0.25,
  },
  dive: {
    clips: [{ name: 'CornerDive', cls: 'RootT', travel: 'clip' }, { name: 'CornerDive2', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.22,
  },
  land: {
    clips: [{ name: 'Land_F', cls: 'ConstantT', travel: 'motor' }, { name: 'Land', cls: 'RootT', travel: 'clip' }],
    loop: false, span: 0.6, fade: 0.08,
  },
  vault: {
    clips: [{ name: 'FlipF', cls: 'RootT', travel: 'clip' }],
    loop: false, span: 0.9, fade: 0.1,
  },
  wallIn: {
    clips: [{ name: 'WallCrawl_Idle', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.15,
  },
  wall: {
    clips: [{ name: 'WallCrawl_Idle', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.2,
  },
  wallRun: {
    clips: [{ name: 'Wall_Run', cls: 'RootT', travel: 'clip' }, { name: 'WallRun_New', cls: 'RootT', travel: 'clip' }],
    loop: true, pace: 6.0, fade: 0.18,
  },
  wallOut: {
    clips: [{ name: 'Crawl_Off', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.15,
  },
  swingStart: {
    clips: [{ name: 'Swing6', cls: 'RootT', travel: 'clip' }],
    loop: false, span: 0.5, fade: 0.24,
  },
  swing: {
    clips: [{ name: 'Swing6', cls: 'RootT', travel: 'clip' }, { name: 'Swing10', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.2,
  },
  swingHead: {
    clips: [{ name: 'SwingEnd2', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.3,
  },
  swingQuit: {
    clips: [{ name: 'SwingEnd2', cls: 'RootT', travel: 'clip' }, { name: 'Fall_Start', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.16,
  },
  zip: {
    clips: [{ name: 'WebShoot_Start', cls: 'RootT', travel: 'clip' }, { name: 'WebShoot_Loop', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.12,
  },
  swim: {
    clips: [{ name: 'Swim', cls: 'RootT', travel: 'clip' }, { name: 'Swim_Idle', cls: 'RootT', travel: 'clip' }],
    loop: true, fade: 0.3,
  },
}

// The by-speed picks, in the foundation's clips.js convention (jump at 4 m/s,
// land at 9 m/s — the thresholds phases.js uses to tell a step from a roll).
export const bySpeed = {
  jump: { under: 'Jump_Low', over: 'Jump_High', at: 4 },
  land: { under: 'Land_F', over: 'Land', at: 9 },
}

// Ground-speed band — verbatim from the foundation's clips.js (the controller
// owns the decision; this table only documents what the authentic layer
// expects to be asked for at each speed).
export const speeds = { rest: 0.15, walkOn: 0.35, run: 4.6, walk: 3.2, stop: 6.0, fallVy: -0.6 }

// Resolve a controller state to the first AUTHENTIC candidate that the
// availability check accepts. `available` is a fn(clipName) → bool (the
// loader's bank∩eligible intersection). Returns null when nothing authentic
// is available — the caller then falls back to the foundation's own chains
// (the procedural bridge / asm2 bank) EXPLICITLY, never silently.
export function resolve(state, speed = 0, available = null) {
  const entry = states[state]
  if (!entry) return null
  let name = null
  if (entry.clips.length === 1) name = entry.clips[0].name
  else if (bySpeed[state]) name = speed < bySpeed[state].at ? bySpeed[state].under : bySpeed[state].over
  else name = entry.clips[0].name
  if (available && !available(name)) {
    const alt = entry.clips.find((c) => c.name !== name && available(c.name))
    if (!alt) return null
    name = alt.name
  }
  const cand = entry.clips.find((c) => c.name === name)
  return { clip: name, loop: entry.loop ?? false, pace: entry.pace, fade: entry.fade, span: entry.span, travel: cand ? cand.travel : 'none', cls: cand ? cand.cls : null }
}

// The action → state derivation: which row of THIS table the motor's action
// names, in the same vocabulary the foundation's clips.js table uses. This
// only SUPPLIES the state — the caller still goes through resolve() with its
// availability check, and the foundation controller (movement()/phases.js)
// stays the authority over what actually plays. Conservative by design: a
// state the action does not name resolves from the ground gait by speed
// (the same bands clips.js documents), and nothing is invented for moves the
// table does not carry (wall/glide/zip resolve only when the action names
// them).
export function stateOf(action, speed = 0) {
  if (!action) return 'idle'
  const m = action.mode
  if (m === 'swim') return 'swim'
  if (m === 'swing') return action.moveAge != null && action.moveAge < 0.5 && action.anchor ? 'swingStart' : 'swing'
  if (m === 'air' || m === 'jump') {
    if (action.runWall) return 'wallRun'
    if (action.gliding) return 'dive'
    const vy = action.vy ?? (action.velocity ? action.velocity.y : 0)
    if (m === 'jump' && action.moveAge != null && action.moveAge < 0.5) return 'jump'
    if (vy < -0.6) return 'fall'
    if (vy > 0.6) return 'rise'
    return m === 'jump' ? 'jump' : 'fall'
  }
  if (m === 'land') return 'land'
  if (m === 'ground') {
    // the ground gait: the same bands clips.js documents (rest .15, walkOn
    // .35, run 4.6, walk 3.2 — hysteresis is the motor's own runSpeed domain)
    if (action.move === 'skid' || (action.velocity && Math.hypot(action.velocity.x, action.velocity.z) > speeds.stop && speed > speeds.stop)) return 'stop'
    if (action.perched || action.windup) return 'crouch'
    if (speed < speeds.rest) return 'idle'
    if (speed >= speeds.run) return 'run'
    if (speed > speeds.walkOn) return speed >= 2.55 ? 'run' : 'walk'
    return 'walk'
  }
  return null
}

// The measured classes this mapping relies on (fv-47 census), for the record
// and for the loader's eligibility cross-check.
export const reliedClasses = CLASSES
