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
// What is recreation: the look input (the game reads the right stick per frame;
// the lab maps pointer drag to stick units — STICK_PER_PIXEL), the camera
// collision (the game's AdvCamCollision with method 3 / factorPI 0.1 is not in
// the exported set; the lab pulls the camera in front of the first wall), the
// DynamicFOV pulse shape (ValuePulseModifier.PulseEvent is not in the exported
// set), and the camAnimation pitch term (a CamAnimation component in the
// gameplay scene; the lab has none). Each is marked below.
import * as T from 'three'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const clamp01 = (v) => clamp(v, 0, 1)
const DEG = Math.PI / 180
const lerp = (a, b, t) => a + (b - a) * t
// the game's `Mathf.Lerp(a, b, clamp01(t))`: t is clamped, never extrapolated
const lerp01 = (a, b, t) => lerp(a, b, clamp01(t))
const angleDiff = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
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
const S = { Locomotion: 1, Air: 2, WallCrawling: 4, ZipToPoint: 8, Crouch: 0x10, Combat: 0x20, Swinging: 0x40, Gliding: 0x80 }

// ValuePulseModifier — the DynamicFOV component: the pulse events add up and
// the value eases toward their sum at lerpSpeed (cam.json fovLerpSpeed = 15).
// PulseEvent::Update is not in the exported set; the lab's event is a
// RECREATION of AddInOutEvent(value, in, name, out): a linear ramp up over
// `in` seconds and down over `out` seconds.
function createValuePulse(lerpSpeed) {
  const events = []
  return {
    _v: 0,
    update(dt) {
      let sum = 0
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i]; e.t += dt
        if (e.t >= e.dur) { events.splice(i, 1); continue }
        sum += e.value * (e.t < e.fin ? e.t / e.fin : 1 - (e.t - e.fin) / e.fout)
      }
      this._v = lerpSpeed >= 30 ? sum : lerp01(this._v, sum, lerpSpeed * dt)
    },
    add(value, fin, fout) { events.push({ value, fin, fout, dur: fin + fout, t: 0 }) },
    clearAll() { events.length = 0 },
    get value() { return this._v },
  }
}

// collide(from, to) → the farthest allowed distance along from→to (or Infinity)
export function createCamControl({ camera, data, collide = null }) {
  const STICK_PER_PIXEL = 0.0032    // RECREATION: pointer drag (px) → the game's RStick units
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
    // AdvCamCollision.CameraCollision(collision, out hit, fuser.pos + up × originOffset.y, pos, cam)
    // RECREATION: the lab's collide() gives the farthest allowed distance
    const from = root.clone().addScaledVector(up, originOffset.y)
    if (collide) {
      const reach = pos.clone().sub(from), len = reach.length()
      const allowed = collide(from, pos)
      const hit = allowed < len ? from.clone().addScaledVector(reach.normalize(), Math.max(0, allowed)) : pos
      pos.lerp(hit, clamp01(smoothCollider))
    }
    return pos
  }

  // ---- FuserController::Velocity (verbatim): the FOV's speed term ----
  // Swinging: clamp01(animator "Swing") × 7 + 3; otherwise the character
  // controller's speed, capped at movement's limit (the lab passes its speed).
  function velocity(ctx) {
    if (ctx.state === S.Swinging) return clamp01(ctx.swing ?? 0) * 7 + 3
    return ctx.speed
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
    let yawPull = 0, rollTarget = 0
    // head rules
    if (ctx.isZapTop) cam.pitch += autoCenter(1, 0.2, 0.4, 0, ctx.rootForward)
    if (ctx.isCrawlTop) cam.pitch += autoCenter(1, 0.2, 0.3, 0, ctx.rootForward)
    if (ctx.inWater && ctx.surf) yawPull = autoCenter(0, 0.1, 0, ctx.rootYaw, ctx.rootForward)
    if (state === S.Air) {
      target = data.profiles.Air
      if (ctx.isFalling && !ctx.isSwingEnd && !(cam.pitch < 20)) {
        target = data.profiles.Fall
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
      target = p
      if (k <= 0.05) {
        cam.pitch = lerp01(cam.pitch, 3, dt * 6)
        cam.yaw += clamp01(dt * 6) * angleDiff(cam.yaw, (ctx.rigYaw ?? 0) + -5 * DEG)
      } else {
        // the camera is against geometry: follow the character's orientation
        cam.pitch = lerp01(cam.pitch, ctx.rigPitch ?? cam.pitch, k)
        cam.yaw += k * angleDiff(cam.yaw, ctx.rigYaw ?? 0)
      }
      offsetRate = 4; fovRate = 4
    } else if (state === S.Crouch) {
      target = data.profiles.Cit
      offsetRate = 1; fovRate = 1
    } else if (ctx.interior) {
      target = data.profiles.Room
    }
    // tail
    cam.yaw -= autoCenter(0, yawPull, 0, ctx.rootYaw, ctx.rootForward)
    cam.roll = lerp01(cam.roll, rollTarget * DEG, dt * 7)
    lerpProperties(dt, target, offsetRate, fovRate)
    if (state !== S.Swinging) cam.swingPitch = lerp01(cam.swingPitch, 0, dt * 1.5)
    if (target !== swingProfile) profileName = Object.keys(data.profiles).find((k) => data.profiles[k] === target) || '?'
  }

  const api = {
    cam,
    get profile() { return profileName },
    get fov() { return camera.fov },
    get state() { return { smoothFOV, smoothCollider, velFOV, originOffset: originOffset.toArray(), dynFov: dynFov.value } },
    // the look input — CamControl reads RStick per frame: pitch += stick.y ×
    // sensitive × optionSensitivity; yaw += stick.x × the same (optionSensitivity 1)
    look(dx, dy) {
      lookHeld = true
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
    pulseFov(value, dur) { dynFov.add(value, dur) },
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
