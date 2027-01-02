// CamControl — the game's third-person camera, ported from the decompile
// (SpideyReverseEng code/ghidra_project/decompiled/CamControl/: LateUpdate,
// OrbitPosition, UpdateFOV, PitchLock, AutoCenter, UpdateSwingAngle,
// UpdateOriginOffset, LerpProperties and the state rules at the head of
// UpdateCameraProperties). Serialized values (the 14 view profiles, the swing
// curve, pitchClamp, sensitivity, DynamicFOV.lerpSpeed, the collision settings)
// come from assets/monobehaviours/CamControl/37687.json → lab-assets/camera.json.
//
// Frame order (CamControl::LateUpdate, verbatim):
//   DynamicFOV.Update(dt) → look input → rotation = Slerp(rotation,
//   Euler(pitch + swingPitch, yaw, roll), dt × 10) → position = OrbitPosition()
//   → _smoothFOV = Lerp(_smoothFOV, UpdateFOV(), dt × 8) → _smoothCollider =
//   Lerp(_smoothCollider, ignoreColliders ? 0 : 1, dt × 4) → _optionFOVLerp →
//   fov = _optionFOVLerp + _smoothFOV + DynamicFOV.Value → UpdateCameraProperties
//   (state) → UpdateOriginOffset(state) → pitch = PitchLock(state).
//
// Also ported: AdvCamCollision::CameraCollision (method 3: a SphereCast pull-in,
// four near-plane corner Linecasts, a final center Linecast with a push-out),
// ValuePulseModifier / PulseEvent (the DynamicFOV pulses: amplitude × curve over
// the duration, summed and eased at lerpSpeed; AddInOutEvent builds the curve
// EaseInOut(0, 0, 1, ·) + key(outTime, 1)), and InputManager::RStick's mapping
// (touch delta / 3.5 px per frame, × sensitive × _optionSensitivity).
// What is recreation: the look input's pixel scale (the game's runtime
// _optionSensitivity is not in the dump; the lab keeps a 0.0032 rad/px drag
// rate — STICK_PER_PIXEL), the raycast backend (the lab casts against the city
// meshes; the game casts against physics colliders on a layer mask), the
// final push-out's scale factors (the compact decompile's register reuse leaves
// them ambiguous — the frustum half-sizes are used), and the camAnimation
// pitch term (a CamAnimation component in the gameplay scene; the lab has
// none). Each is marked below.
import * as T from 'three'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const clamp01 = (v) => clamp(v, 0, 1)
const DEG = Math.PI / 180
const lerp = (a, b, t) => a + (b - a) * t
// the game's `Mathf.Lerp(a, b, clamp01(t))`: t is clamped, never extrapolated
const lerp01 = (a, b, t) => lerp(a, b, clamp01(t))
const angleDiff = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
// Mathf.Repeat-style wrap of a degree difference into (−180, 180]
const wrap180 = (d) => { d = d - Math.floor(d / 360) * 360; return d > 180 ? d - 360 : d }
export function evalHermite(keys, t) {
  if (t <= keys[0].time) return keys[0].value
  const last = keys[keys.length - 1]
  if (t >= last.time) return last.value
  for (let i = 1; i < keys.length; i++) {
    const k1 = keys[i]
    if (t <= k1.time) {
      const k0 = keys[i - 1], dt = k1.time - k0.time, u = (t - k0.time) / dt
      const u2 = u * u, u3 = u2 * u, m0 = k0.outSlope * dt, m1 = k1.inSlope * dt
      return (2 * u3 - 3 * u2 + 1) * k0.value + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * k1.value + (u3 - u2) * m1
    }
  }
  return last.value
}
// Fuser.state values (the lab's movement-core keeps the same numbers)
const S = { Locomotion: 1, Air: 2, WallCrawling: 4, ZipToPoint: 8, Crouch: 0x10, Combat: 0x20, Swinging: 0x40, Gliding: 0x80, Interaction: 0x100 }

// ValuePulseModifier — the DynamicFOV component (decompiled):
//   PulseEvent(amplitude, duration, curve, name): timeLeft = duration
//   PulseEvent.Update(dt): if (!done) { timeLeft −= dt; t = clamp01(1 − timeLeft / duration);
//                                     value = amplitude × curve.Evaluate(t) }
//   ValuePulseModifier.Update(dt): for every event: Update; sum += value;
//     remove it once timeLeft ≤ 0 and !done; TotalValue = Lerp(TotalValue, sum, clamp01(lerpSpeed × dt))
//   AddInOutEvent(amplitude, duration, name, outTime): curve = EaseInOut(0, 0, 1, ·) + key(outTime, 1)
//     — a smoothstep up to 1 at outTime, flat to 1; the "out" is the modifier's own lerp.
function createValuePulse(lerpSpeed) {
  const events = []
  const pulse = {
    _v: 0,
    update(dt) {
      let sum = 0
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i]
        e.t += dt
        if (e.t >= e.dur) { events.splice(i, 1); continue }
        sum += e.amplitude * evalHermite(e.keys, clamp01(e.t / e.dur))
      }
      this._v = lerpSpeed >= 30 ? sum : lerp01(this._v, sum, lerpSpeed * dt)
    },
    // AddInOutEvent(amplitude, duration, name, outTime)
    add(amplitude, duration, outTime = 0.3) {
      events.push({ amplitude, dur: duration, t: 0, keys: [{ time: 0, value: 0, inSlope: 0, outSlope: 0 }, { time: clamp01(outTime), value: 1, inSlope: 0, outSlope: 0 }, { time: 1, value: 1, inSlope: 0, outSlope: 0 }] })
    },
    clearAll() { events.length = 0 },
    get value() { return this._v },
  }
  return pulse
}

// collide(from, to) → the farthest allowed distance along from→to (or Infinity)
export function createCamControl({ camera, data, raycast = null }) {
  // InputManager::RStick (decompiled): on mobile the right-half touch delta maps to
  // (−deltaPosition.x / 3.5, deltaPosition.y / 3) per frame; LateUpdate multiplies by
  // sensitive (1.0 serialized) and _optionSensitivity (runtime). The runtime value is not in
  // the dump, so the lab's pointer scale is a RECREATION kept at its previous feel.
  const STICK_PER_PIXEL = 0.0032
  const INITIAL_PITCH = 16          // RECREATION: the lab's starting pitch (the game's is set by its opening cutscene)
  const cam = { yaw: 0, pitch: INITIAL_PITCH, roll: 0, swingPitch: 0 }
  // currentProperties — lerped toward the state's profile (LerpProperties)
  const current = { offset: { ...data.profiles.Movement.offset }, fov: data.profiles.Movement.fov, fovVelocityMultiplier: data.profiles.Movement.fovVelocityMultiplier }
  const dynFov = createValuePulse(data.fovLerpSpeed)
  // Unity → three.js: the game's forward is +Z with a positive pitch looking down and
  // a left-handed right vector; Euler(−pitch, yaw + 180°, −roll) in YXZ order gives the
  // same forward and up, and three's right is the negative of Unity's
  const toThree = (q, pitch, yaw, roll) => q.setFromEuler(new T.Euler(-pitch * DEG, yaw + Math.PI, -roll * DEG, 'YXZ'))
  const rot = toThree(new T.Quaternion(), cam.pitch, cam.yaw, 0)   // the camera transform's rotation
  const originOffset = new T.Vector3(0, data.defaultYOffset, 0)   // UpdateOriginOffset's lerped pivot offset
  let smoothFOV = current.fov, smoothCollider = 1, velFOV = 0, parallelFOV = 0, phoneOffset = 0
  let optionFOVLerp = 0              // the player's FOV option (no options menu in the lab → stays 0)
  let ignoreColliders = false
  let dontRotateFlag = false
  let colliding = false
  let profileName = 'Movement'
  let lookHeld = false
  // the state the frame was last run with
  const ctx0 = {}
  // the Swing profile as UpdateSwingAngle drives it (offset.y and fov follow the Swing float)
  const swingProfile = { ...data.profiles.Swing, offset: { ...data.profiles.Swing.offset } }

  const fwd = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3(0, 1, 0)
  const readRot = () => { fwd.set(0, 0, -1).applyQuaternion(rot); right.set(1, 0, 0).applyQuaternion(rot) }

  // ---- CamControl::OrbitPosition (verbatim) ----
  // pivot = fuser.position + originOffset; the camera sits offset.z behind the
  // pivot along the transform's forward (widened by DynamicFOV × 0.025), offset.y
  // above it (narrowed by the same), shifted right by the phone offset; the
  // collision result is blended in by _smoothCollider.
  function orbitPosition(dt, root) {
    phoneOffset = lerp01(phoneOffset, 0.8, dt * 5)           // the statics: 0.8 in play, 0 with the pause menu
    readRot()
    const dyn = dynFov.value
    const dist = current.offset.z + dyn * 0.025
    const phone = Math.min(current.offset.x, phoneOffset)
    const pos = root.clone().add(originOffset)
      .addScaledVector(fwd, -dist).addScaledVector(right, -phone).addScaledVector(up, current.offset.y - dyn * 0.025)
    // AdvCamCollision.CameraCollision(out hit, collision, fuser.pos + up × originOffset.y, pos, cam)
    const from = root.clone().addScaledVector(up, originOffset.y)
    if (raycast) pos.copy(cameraCollision(from, pos))
    return pos
  }

  // ---- AdvCamCollision::CameraCollision (method 3, the serialized setting) ----
  // raycast(origin, dir, far) → { distance, point, normal } | null
  //   1. SphereCast(from, radius = factorPI 0.1, dir, dist, mask, Collide): a hit within dist
  //      pulls `to` to from + dir × hit.distance (the sphere's centre when it touches —
  //      radius short of the surface head-on). The lab's raycast has no radius, so the
  //      pull is hit.distance − factorPI: exact head-on, RECREATION on oblique surfaces.
  //   2. near-plane corners: A = nearClip × tan(fieldOfView / factorPI), B = A / aspect;
  //      FrustumPoints(p) = p ± right × A ± up × B − forward × nearClip, at `to` and at
  //      `from`; each pair is Linecast and the nearest hit under the centre distance pulls
  //      `to` in. (As serialized, fov / 0.1 is ~600 rad and tan of it ~−0.04, so A, B are
  //      1–2 cm: the corner lines are the centre line shifted nearClip forward. The
  //      Mathf.Min(nearClip, A, B) the function computes is never read.)
  //   3. a final Linecast(from, to): on a hit, to = hit.point − up × (B × dot(up, n)) −
  //      right × (A × dot(right, n)) — the statics slot +0x18 is Vector3.upVector;
  //      `colliding` (+0x15) is this last cast's result.
  const _rc = new T.Raycaster(), _dir = new T.Vector3(), _n = new T.Vector3(), _p = new T.Vector3(), _c = new T.Vector3()
  function cast(o, d, far) { return raycast(o, d, far) }
  function cameraCollision(from, to) {
    const col = data.collision || {}
    readRot()
    _dir.subVectors(to, from); let dist = _dir.length()
    if (dist < 1e-5) return to
    _dir.divideScalar(dist)
    const factor = col.factorPI ?? 0.1
    // 1. the sphere cast (radius factorPI)
    let h = cast(from, _dir, dist)
    if (h && h.distance <= dist) { dist = Math.max(0, h.distance - factor); to = from.clone().addScaledVector(_dir, dist) }
    // 2. the near-plane corners
    const near = camera.near || 0.3
    const A = near * Math.tan(camera.fov / factor), B = A / (camera.aspect || 1)   // verbatim: Unity's fieldOfView is in degrees, fed to tan as radians
    const corner = (p, sx, sy) => p.clone().addScaledVector(right, sx * A).addScaledVector(up, sy * B).addScaledVector(fwd, -near)
    let best = null
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      const a = corner(from, sx, sy), b = corner(to, sx, sy)
      const dd = _c.subVectors(b, a), len = dd.length()
      const hit = cast(a, dd.divideScalar(len), len)
      if (hit && hit.distance < dist && (!best || hit.distance < best.distance)) best = hit
    }
    if (best) { dist = best.distance; to = from.clone().addScaledVector(_dir, dist) }
    // 3. the final centre line and the push-out
    const fin = cast(from, _dir, dist)
    if (fin) {
      _n.copy(fin.normal)
      const ku = B * up.dot(_n), kr = A * right.dot(_n)
      to = fin.point.clone().addScaledVector(up, -ku).addScaledVector(right, -kr)
    }
    colliding = !!fin
    return to
  }

  // ---- FuserController::Velocity (verbatim): the FOV's speed term ----
  // Swinging: clamp01(animator "Swing") × 7 + 3; otherwise the character
  // controller's speed, capped at movement+0x14 = FuserMovement.SprintSpeed
  // (the lab passes its finite-difference speed in ctx.speed)
  function velocity(ctx) {
    if (ctx.state === S.Swinging) return clamp01(ctx.swing ?? 0) * 7 + 3
    return Math.min(ctx.speed, data.sprintSpeed ?? 9)
  }
  // ---- CamControl::UpdateFOV (verbatim) ----
  function updateFOV(dt, ctx) {
    velFOV = lerp01(velFOV, velocity(ctx), dt * 7)
    let fov = current.fov + velFOV * current.fovVelocityMultiplier
    // isJumpHold: fov += animator.GetFloat(<unresolved parameter>) × −3 — the
    // parameter is inferred to be "Hold" (the charge-jump parameter)
    if (ctx.isJumpHold) fov += (ctx.hold ?? 0) * -3
    return fov + parallelFOV
  }

  // ---- CamControl::AutoCenter(axis, strength, extra) (verbatim) ----
  // yaw axis (0): dot(cam.right, dir(rootYaw + extra)) × strength × −10
  // pitch axis (1): dot(cam.up, normalize(cam.up + extra × rootForward)) × strength × −20
  // dir(x) = Quaternion.Euler(0, x, 0) × Vector3.forward — the static slot the
  // decompile reads is unresolved; forward is the only horizontal candidate.
  function autoCenter(axis, strength, extra, rootYaw, rootForward) {
    readRot()
    if (axis === 0) {
      const a = (rootYaw + extra) * DEG
      const dir = new T.Vector3(Math.sin(a), 0, Math.cos(a))
      return -right.dot(dir) * strength * -10      // three's right is −Unity's
    }
    const dir = up.clone().addScaledVector(rootForward, clamp(extra, -1, 1)).normalize()
    return up.dot(dir) * strength * -20
  }

  // ---- CamControl::PitchLock(state) (verbatim) ----
  function pitchLock(state, inWater) {
    let lo, hi
    if (state === S.Gliding) { lo = -75; hi = 89 }
    else if (state === S.WallCrawling) { lo = -65; hi = 65 }
    else { lo = data.pitchClamp.x; hi = data.pitchClamp.y }
    let p = Math.min(cam.pitch, hi)
    const lower = inWater ? 0 : lo
    if (cam.pitch < lower) p = lower
    return p
  }

  // ---- CamControl::UpdateSwingAngle(t) (verbatim) ----
  // the Swing profile's offset.y eases between additionalValues[0..1] and its
  // fov between [2..3] with clamp01(t) (t = the animator's Swing float); pitch
  // eases to 15 at dt × 4; swingPitch eases at dt × 8 toward
  // clamp01(t) × wrap180(fuser.eulerAngles.x − 35 − 30) + 30
  function updateSwingAngle(t, dt, rigPitchDeg) {
    const p = data.profiles.Swing
    const a = p.additionalValues || [], k = clamp01(t)
    swingProfile.offset.x = p.offset.x; swingProfile.offset.z = p.offset.z
    swingProfile.offset.y = a.length >= 2 ? lerp(a[0], a[1], k) : p.offset.y
    swingProfile.fov = a.length >= 4 ? lerp(a[2], a[3], k) : p.fov
    swingProfile.fovVelocityMultiplier = p.fovVelocityMultiplier
    cam.pitch = lerp01(cam.pitch, 15, dt * 4)
    const d = angleDiff(0, ((rigPitchDeg ?? 0) - 35 - 30) * DEG) / DEG   // wrap180
    cam.swingPitch = lerp01(cam.swingPitch, (k * d + 30) * DEG, dt * 8)
  }

  // ---- CamControl::UpdateOriginOffset(state) (verbatim where resolved) ----
  // target = up × 1.8 (× 2 in water); falling in Air without the swing-end
  // flag: up × 2.3 + the camera-forward term (× 1.5, the SIMD half is
  // unresolved — only the y term is ported), eased at 3/s; default 2/s.
  function updateOriginOffset(dt, state, ctx) {
    const target = new T.Vector3(0, data.defaultYOffset, 0)
    let rate = 2
    if (ctx.inWater) target.y += data.defaultYOffset
    if (state === S.Air && ctx.isFalling && !ctx.isSwingEnd) {
      target.set(0, 2.3, 0)
      readRot()
      target.y += fwd.y * 1.5
      rate = 3
    }
    originOffset.lerp(target, clamp01(rate * dt))
  }

  // ---- CamControl::LerpProperties(dt, current, target, offsetRate, fovRate) ----
  function lerpProperties(dt, p, offsetRate, fovRate) {
    const ko = clamp01(dt * offsetRate), kf = clamp01(dt * fovRate)
    current.offset.x = lerp(current.offset.x, p.offset.x, ko)
    current.offset.y = lerp(current.offset.y, p.offset.y, ko)
    current.offset.z = lerp(current.offset.z, p.offset.z, ko)
    current.fov = lerp(current.fov, p.fov, kf)
    current.fovVelocityMultiplier = lerp(current.fovVelocityMultiplier, p.fovVelocityMultiplier, kf)
  }

  // ---- CamControl::UpdateCameraProperties(state) — the state rules ----
  // Head (verbatim): zap-top and Crawl_Top pull the pitch; water surfing pulls
  // the yaw. States: Air (falling without the swing-end flag and pitch ≥ 20 →
  // the Fall profile and the pitch drifts down at 45°/s), Swinging (the swing
  // curve, a 0.1 yaw auto-center, the roll follows the character's), ZipToPoint
  // (pitch → 3, yaw → the character's − 5, both at dt × 6 while the camera is
  // clear of geometry), Crouch/corner idle (the Cit profile at 1/s).
  // The Combat, Interaction and Gliding branches are not ported (the lab has
  // none of them). The trailing camAnimation pitch term is omitted (none).
  function updateCameraProperties(dt, ctx) {
    const state = ctx.state
    // the default profile is Movement, or Swim while in water (the head's isInWater rule)
    let target = ctx.inWater ? data.profiles.Swim : data.profiles.Movement, offsetRate = 0.4, fovRate = 2.0
    profileName = ctx.inWater ? 'Swim' : 'Movement'
    let yawPull = 0, rollTarget = 0, dontRotate = false
    // head rules
    if (ctx.isZapTop) cam.pitch += autoCenter(1, 0.2, 0.4, 0, ctx.rootForward)
    if (ctx.isCrawlTop) cam.pitch += autoCenter(1, 0.2, 0.3, 0, ctx.rootForward)
    if (ctx.inWater && ctx.surf) yawPull = autoCenter(0, 0.1, 0, ctx.rootYaw, ctx.rootForward)
    if (state === S.Air) {
      target = data.profiles.Air; profileName = 'Air'
      if (ctx.isFalling && !ctx.isSwingEnd && !(cam.pitch < 20)) {
        target = data.profiles.Fall; profileName = 'Fall'
        cam.pitch += dt * 45
      }
    } else if (state === S.Swinging) {
      updateSwingAngle(ctx.swing ?? 0, dt, ctx.rigPitch)
      target = swingProfile; profileName = 'Swing'
      cam.yaw -= autoCenter(0, 0.1, 0, ctx.rootYaw, ctx.rootForward)
      rollTarget = clamp((ctx.rigRoll ?? 0) / 3, -20, 20)
      offsetRate = 3; fovRate = 6
    } else if (state === S.ZipToPoint) {
      const k = clamp01(1 - smoothCollider)
      const p = data.profiles.ZipToPoint
      const a = p.additionalValues || []
      p.fov = a.length >= 2 ? (k <= 0.05 ? a[0] : a[1]) : p.fov
      target = p; profileName = 'ZipToPoint'
      if (k <= 0.05) {
        cam.pitch = lerp01(cam.pitch, 3, dt * 6)
        cam.yaw += clamp01(dt * 6) * angleDiff(cam.yaw, (ctx.rigYaw ?? 0) + -5 * DEG)
      } else {
        // the camera is against geometry: follow the character's orientation
        cam.pitch = lerp01(cam.pitch, ctx.rigPitch ?? cam.pitch, k)
        cam.yaw += k * angleDiff(cam.yaw, ctx.rigYaw ?? 0)
      }
      offsetRate = 4; fovRate = 4
    } else if (state === S.WallCrawling) {
      // WallCrawling (4): the profile's offset.y follows the pitch (0.6 → 1.7 as the pitch
      // rises to −75); a slow crawl (Speed < 0.75) that is not leaning (|Lean| < 0.3) drifts the
      // pitch up at 45°/s within [−60, 55]; while wallCrawl.crawlOnce: offset.y 1.2, pitch
      // −60°/s with the floor clamp01(grappleSearch.maxSearchLength / 10) × −75 + 15, and a
      // full-strength yaw auto-center; a slow crawl (Speed < 0.6) adds Speed × 0.2; rates 3/3
      const p = data.profiles['Wall Crawling']
      p.offset.y = 0.6 + clamp01(cam.pitch / -75) * 1.1
      const speed = ctx.speedParam ?? 0, lean = ctx.lean ?? 0
      if (speed < 0.75 && lean > -0.3 && lean < 0.3) cam.pitch = clamp(cam.pitch + dt * -45, -60, 55)
      if (ctx.crawlOnce) {
        p.offset.y = 1.2
        cam.pitch += dt * -60
        cam.yaw -= autoCenter(0, 1, 0, ctx.rootYaw, ctx.rootForward)
        cam.pitch = Math.max(cam.pitch, clamp01((ctx.maxSearchLength ?? 75) / 10) * -75 + 15)
      }
      const slow = ctx.speedParam ?? 0
      if (slow < 0.6) cam.yaw -= autoCenter(0, slow * 0.2, 0, ctx.rootYaw, ctx.rootForward)
      target = p; offsetRate = 3; fovRate = 3; profileName = 'Wall Crawling'
    } else if (state === S.Combat) {
      // Combat (0x20): the Combat profile's offset.z / fov / offset.y come from its
      // additionalValues by isPerfomingFinisher (7, 45, −0.5 → 5, 35, −0.7; the array is
      // [z, z_finisher, fov, fov_finisher, y, y_finisher] — the compact decompile's register
      // names for the three writes are ambiguous, the value ranges fix the mapping); rates 4/4.
      // Not finishing: with an enemy (combat.attackingNPC) while isFighting the view turns to
      // it — yaw toward the direction's yaw at dt × 3, pitch toward its pitch + 15 at dt × 1.5
      // (the direction → angles helper FUN_00b3b29c is not in the exported set; yaw/pitch of
      // the normalized direction are used). Finishing: yaw += dt × _finisherDrive.x,
      // pitch = min(0, pitch + dt × _finisherDrive.y), and the look input is ignored.
      const p = data.profiles.Combat, a = p.additionalValues || [], fin = !!ctx.isFinisher
      p.offset.z = fin ? a[1] : a[0]; p.fov = fin ? a[3] : a[2]; p.offset.y = fin ? a[5] : a[4]
      offsetRate = 4; fovRate = 4
      if (!fin) {
        if (ctx.combatTarget && ctx.isFighting) {
          const d = ctx.combatTarget.clone().sub(ctx.root); if (d.lengthSq() > 1e-8) d.normalize()
          const dirYaw = Math.atan2(d.x, d.z) / DEG, dirPitch = -Math.asin(clamp(d.y, -1, 1)) / DEG
          cam.yaw += clamp01(dt * 3) * wrap180(dirYaw - cam.yaw / DEG) * DEG
          cam.pitch += clamp01(dt * 1.5) * wrap180(dirPitch + 15 - cam.pitch)
        }
      } else {
        const drive = data.finisherDrive || { x: 0, y: 0 }
        cam.yaw += dt * drive.x
        cam.pitch = Math.min(0, cam.pitch + dt * drive.y)
        dontRotate = true
      }
      target = p; profileName = 'Combat'
    } else if (state === S.Gliding) {
      // Gliding (0x80): the Glide profile's fov = Lerp(50, 70, glide.X_OFFSET); the pitch
      // follows fuser.eulerAngles.x + 18 at dt × 1.5 and the yaw auto-centers at 0.05 —
      // while "Glide_Start" is playing on layer 2 and "Glide" is not, + 35, 0.1 and fov + 15;
      // SpeedLines.Weight = glide.X_OFFSET; rates 0.4 / 2
      const p = data.profiles.Glide, a = p.additionalValues || [], g = clamp01(ctx.glideX ?? 0)
      p.fov = lerp(a[0], a[1], g)
      let pitchTarget, yawRate
      if (ctx.glideStarting) { p.fov += 15; pitchTarget = (ctx.rigPitch ?? 0) + 35; yawRate = 0.1 }
      else { pitchTarget = (ctx.rigPitch ?? 0) + 18; yawRate = 0.05 }
      cam.pitch += clamp01(dt * 1.5) * wrap180(pitchTarget - cam.pitch)
      cam.yaw -= autoCenter(0, yawRate, 0, ctx.rootYaw, ctx.rootForward)
      if (ctx.speedLines) ctx.speedLines(g)
      target = p; profileName = 'Glide'
    } else if (state === S.Crouch) {
      target = data.profiles.Cit
      offsetRate = 1; fovRate = 1; profileName = 'Cit'
    } else if (state === S.Interaction && ctx.isSlingHold) {
      // Interaction (0x100) while isSlingHold (the slingshot charge): the Slingshot profile's
      // fov = Lerp(35, 55, k) and offset.z = Lerp(3.7, 2.5, k) with k = ReverseLerp(0.5, 1.5,
      // animator "Hold") clamped; yaw −= AutoCenter(0, 0.2, 15); pitch → −5 at dt × 1.5; rates 4/4
      const p = data.profiles.Slingshot, a = p.additionalValues || []
      const k = clamp01(((ctx.hold ?? 0) - 0.5) / 1.0)
      p.fov = lerp(a[0], a[1], k); p.offset.z = lerp(a[2], a[3], k)
      cam.yaw -= autoCenter(0, 0.2, 15, ctx.rootYaw, ctx.rootForward)
      cam.pitch += clamp01(dt * 1.5) * wrap180(-5 - cam.pitch)
      target = p; offsetRate = 4; fovRate = 4; profileName = 'Slingshot'
    } else if (ctx.interior) {
      target = data.profiles.Room; profileName = 'Room'
    }
    // tail
    cam.yaw -= autoCenter(0, yawPull, 0, ctx.rootYaw, ctx.rootForward)
    cam.roll = lerp01(cam.roll, rollTarget * DEG, dt * 7)
    lerpProperties(dt, target, offsetRate, fovRate)
    dontRotateFlag = dontRotate
    if (state !== S.Swinging) cam.swingPitch = lerp01(cam.swingPitch, 0, dt * 1.5)
    if (target !== swingProfile) profileName = Object.keys(data.profiles).find((k) => data.profiles[k] === target) || '?'
  }

  const api = {
    cam,
    get profile() { return profileName },
    get fov() { return camera.fov },
    get state() { return { smoothFOV, smoothCollider, velFOV, originOffset: originOffset.toArray(), dynFov: dynFov.value, colliding } },
    // the look input — CamControl reads RStick per frame: pitch += stick.y ×
    // sensitive × optionSensitivity; yaw += stick.x × the same (optionSensitivity 1)
    look(dx, dy) {
      lookHeld = true
      if (dontRotateFlag) return     // LateUpdate skips the look input while _dontRotate
      const s = STICK_PER_PIXEL * data.sensitivity
      cam.pitch += dy * s
      cam.yaw += dx * s
    },
    lookReleased() { lookHeld = false },
    get lookHeld() { return lookHeld },
    // CamControl::ResetYaw(_extra, abs) — verbatim: yaw = fuser.transform.eulerAngles.y + _extra
    resetYaw(headingYaw, extraDeg = 0) { cam.yaw = headingYaw + extraDeg * DEG },
    // CamControl::ResetPitch(_extra) — verbatim
    resetPitch(v) { cam.pitch = v },
    // hooks the gameplay uses
    setIgnoreColliders(v) { ignoreColliders = !!v },
    // AddInOutEvent(amplitude, duration, name, outTime)
    pulseFov(amplitude, duration, outTime) { dynFov.add(amplitude, duration, outTime) },
    clearFovPulses() { dynFov.clearAll() },
    autoCenter,
    pitchLock,
    // CamControl::LateUpdate
    // ctx: root, state, speed, swing (the animator's Swing float), isJumpHold,
    // hold, isFalling, isSwingEnd, inWater, surf, isZapTop, isCrawlTop,
    // rootYaw (degrees), rigYaw (radians), rigPitch (radians), rigRoll
    // (degrees), rootForward
    update(dt, c) {
      const ctx = Object.assign(ctx0, c)
      dynFov.update(dt)
      if (!(dt > 0)) return camera.position
      // ParallelTarget is null in the lab: _parallelFOV eases to 0 at dt × 3
      parallelFOV = lerp01(parallelFOV, 0, dt * 3)
      // rotation = Slerp(rotation, Euler(pitch + swingPitch, yaw, roll), dt × 10)
      const target = toThree(new T.Quaternion(), cam.pitch + cam.swingPitch, cam.yaw, cam.roll)
      rot.slerp(target, clamp01(dt * 10))
      camera.quaternion.copy(rot)
      camera.position.copy(orbitPosition(dt, ctx.root))
      smoothFOV = lerp01(smoothFOV, updateFOV(dt, ctx), dt * 8)
      smoothCollider = lerp01(smoothCollider, ignoreColliders ? 0 : 1, dt * 4)
      // _optionFOVLerp eases toward the player's FOV option at unscaledDt × 8
      // (no options menu in the lab: it stays 0)
      optionFOVLerp = lerp01(optionFOVLerp, 0, dt * 8)
      const fov = optionFOVLerp + smoothFOV + dynFov.value
      if (Math.abs(camera.fov - fov) > 1e-4) { camera.fov = fov; camera.updateProjectionMatrix() }
      updateCameraProperties(dt, ctx)
      updateOriginOffset(dt, ctx.state, ctx)
      cam.pitch = pitchLock(ctx.state, ctx.inWater)
      return camera.position
    },
  }
  return api
}
