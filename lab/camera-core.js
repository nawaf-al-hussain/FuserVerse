// CamControl — the game's third-person camera, rebuilt on its own structure
// (fv-68).
//
// What is the game's: the method set and fields (CamControl in dump.cs: yaw /
// pitch / roll / swingPitch, OrbitPosition, PitchLock, UpdateCameraProperties,
// UpdateOriginOffset, UpdateFOV, AutoCenter(y, strength = 0.1, extra),
// UpdateSwingAngle(t), ResetYaw / ResetPitch / ResetFOV), the 14 per-state view
// profiles with their offsets, FOVs and FOV-velocity multipliers, the swing
// curve, the pitch clamp, the FOV lerp speed and the default target height
// (const default_y_offset = 1.8) — all serialized in
// SpideyReverseEng/assets/monobehaviours/CamControl/37687.json and exported to
// lab-assets/camera.json. ResetYaw / ResetPitch are ported verbatim from their
// decompiled bodies.
//
// What is recreation (CamControl::LateUpdate was not in the exported decompile
// set when this was written): the look rate, how strongly and when AutoCenter
// pulls the yaw behind the heading, the offset lerp rate, the swing-angle
// magnitude and the speed → FOV term. Each is marked below. The lab's previous
// camera locked its yaw to the character's heading while the input was
// camera-relative — a feedback loop that spun the view whenever the character
// turned; the yaw is now independent and only eased toward the heading.
import * as T from 'three'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const clamp01 = (v) => clamp(v, 0, 1)
const DEG = Math.PI / 180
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
const angleDiff = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
// a per-frame strength made frame-rate independent (RECREATION of the frame scaling)
const perFrame = (strength, dt) => 1 - Math.pow(1 - clamp01(strength), dt * 60)

// collide(from, to) → the farthest allowed distance along from→to (or Infinity)
export function createCamControl({ camera, data, collide = null }) {
  const LOOK_RATE = 0.0032          // RECREATION: radians per pixel of drag (× sensitivity)
  const OFFSET_RATE = 5.0           // RECREATION: LerpProperties' offset rate (per second)
  const SWING_PITCH = 28            // RECREATION: degrees the swing curve adds at full swing
  const FOV_SPEED_GAIN = 18         // RECREATION: FOV degrees at top speed before the profile's multiplier
  const TOP_SPEED = 40              // m/s that counts as top speed for the FOV term
  const cam = { yaw: 0, pitch: 16, roll: 0, swingPitch: 0 }
  const current = { offset: { ...data.profiles.Movement.offset }, fov: data.profiles.Movement.fov, fovVelocityMultiplier: 1 }
  const smoothTarget = new T.Vector3()
  let fovNow = current.fov
  let profileName = 'Movement'
  let lookHeld = false

  const api = {
    cam,
    get profile() { return profileName },
    // the look input (right stick / mouse drag), in pixels or stick units
    look(dx, dy, dt) {
      lookHeld = true
      const s = LOOK_RATE * data.sensitivity
      cam.yaw -= dx * s
      cam.pitch = clamp(cam.pitch + dy * s, data.pitchClamp.x, data.pitchClamp.y)
      void dt
    },
    lookReleased() { lookHeld = false },
    // CamControl::ResetYaw(_extra, abs) — verbatim: yaw = fuser.transform.eulerAngles.y + _extra
    resetYaw(headingYaw, extraDeg = 0) { cam.yaw = headingYaw + extraDeg * DEG },
    // CamControl::ResetPitch(_extra) — verbatim
    resetPitch(v) { cam.pitch = v },
    // CamControl::UpdateSwingAngle(t): the swing pitch follows the serialized curve
    updateSwingAngle(t) { cam.swingPitch = evalHermite(data.swingCurve, clamp01(t)) * SWING_PITCH * DEG },
    // CamControl::AutoCenter(y = true, strength = 0.1, extra = 0)
    autoCenter(targetYaw, strength = 0.1, extra = 0) { cam.yaw += angleDiff(cam.yaw, targetYaw + extra * DEG) * strength },
    // the frame update — LateUpdate's structure
    update(dt, { root, headingYaw, speed, state, swingT = null, moving }) {
      // UpdateCameraProperties(state) → LerpProperties toward the state's profile
      const p = data.profiles[state] || data.profiles.Movement
      profileName = data.profiles[state] ? state : 'Movement'
      const k = 1 - Math.exp(-dt * OFFSET_RATE)
      current.offset.x += (p.offset.x - current.offset.x) * k
      current.offset.y += (p.offset.y - current.offset.y) * k
      current.offset.z += (p.offset.z - current.offset.z) * k
      current.fov += (p.fov - current.fov) * k
      current.fovVelocityMultiplier += (p.fovVelocityMultiplier - current.fovVelocityMultiplier) * k
      // UpdateSwingAngle while swinging; otherwise the swing pitch relaxes to 0
      if (swingT != null) api.updateSwingAngle(swingT)
      else cam.swingPitch += (0 - cam.swingPitch) * (1 - Math.exp(-dt * 4))
      // AutoCenter (RECREATION of when): moving with the look input idle eases
      // the yaw behind the heading; strongest on the ground, gentler in the air
      if (moving && !lookHeld) api.autoCenter(headingYaw, perFrame(state === 'Movement' ? 0.02 : 0.012, dt))
      // the target follows the character with a little smoothing (RECREATION)
      const target = new T.Vector3(root.x, root.y + data.defaultYOffset + current.offset.y, root.z)
      if (smoothTarget.lengthSq() === 0) smoothTarget.copy(target)
      smoothTarget.lerp(target, 1 - Math.exp(-dt * 9))
      // OrbitPosition(): behind the target at the profile's distance, raised by the pitch
      const pitch = (cam.pitch * DEG) + cam.swingPitch
      const fwd = new T.Vector3(Math.sin(cam.yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(cam.yaw) * Math.cos(pitch))
      const right = new T.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw))
      const pos = smoothTarget.clone().addScaledVector(fwd, -current.offset.z).addScaledVector(right, current.offset.x)
      // RECREATION: the city is solid — pull the camera in front of whatever
      // stands between it and the character (the game's CamControl hides
      // geometry between the two instead; that is not in the exported set)
      if (collide) {
        const reach = pos.clone().sub(smoothTarget)
        const allowed = collide(smoothTarget, pos)
        if (allowed < reach.length()) pos.copy(smoothTarget).addScaledVector(reach.normalize(), Math.max(0.5, allowed - 0.3))
      }
      camera.position.copy(pos)
      camera.lookAt(smoothTarget)
      // UpdateFOV(): the profile's FOV widened by speed × the profile's multiplier,
      // eased at DynamicFOV.lerpSpeed
      const fovTarget = current.fov + clamp01(speed / TOP_SPEED) * FOV_SPEED_GAIN * current.fovVelocityMultiplier
      fovNow += (fovTarget - fovNow) * (1 - Math.exp(-dt * data.fovLerpSpeed))
      if (Math.abs(camera.fov - fovNow) > 1e-3) { camera.fov = fovNow; camera.updateProjectionMatrix() }
      return pos
    },
  }
  return api
}
