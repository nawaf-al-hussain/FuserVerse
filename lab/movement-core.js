// The decompile-faithful FuserMovement (fv-67) — VERBATIM port of the game's
// ground / air movement model, statement for statement from the Ghidra
// decompile in SpideyReverseEng:
//   code/ghidra_project/decompiled/FuserMovement/  (UpdateMovement, Jump,
//   UpdateForce, UpdateOverall, UpdateAir, UpdateFallTimer, SetGravity)
//   code/ghidra_project/decompiled/FuserController/UpdateTraversalSpeed__bdd788.c
//   code/ghidra_project/decompiled/InputManager/  (Run, Jump_State)
// Every constant is the serialized value (assets/monobehaviours/FuserController/
// 37858.json) or a literal from the decompile; nothing here is tuned by feel.
// The Unity surfaces the decompile touches (Transform, CharacterController,
// Animator parameters) are injected as small facades so the lab's three.js
// carrier and clip blender stand in for them.
//
// THE MODEL, in the decompile's own terms:
//   - the body always moves along its FACING: the input rotates the facing
//     (300°/s grounded, 200°/s airborne, 100°/s in water), and
//     velocity = forward * speed * clamp01(Animator "Speed")
//   - speed = SwimSpeed in water, else SprintSpeed when run / airborne /
//     state 0x20, else JogSpeed (2.0)
//   - the Animator "Speed" parameter walks toward (run ? 2*mag : mag) at 4/s
//   - _gravity IS the vertical velocity: Move(0, _gravity*dt, 0) every frame;
//     airborne it integrates -15 * GravitySpeedFallOff(traversal) * dt
//   - the jump is CHARGE-ON-HOLD, LAUNCH-ON-RELEASE (Jump_State 1/2/3):
//     _gravity = 1.5*JumpHeight.x + hold*(JumpHeight.y - 1.5*JumpHeight.x)
//   - impulses live in `force` (point launch, zip, swing release): Move(force*dt)
//     with an exponential dump — 15/s grounded, 1.5/s falling, 0.75/s otherwise
//   - landing picks the clip from the Speed parameter: < 0.3 → "Land",
//     else "LandAdd"; rollLand / forceRoll → "Roll_Land"

export const MOVEMENT_DEFAULTS = {
  JogSpeed: 2.0, SprintSpeed: 9.0, CrouchSpeed: 4.0, SwimSpeed: 7.0,
  JumpHeight: { x: 7.0, y: 25.0 },
  PointLaunchHeight: 16.0, PointLaunchForce: 60.0,
  JumpHoldTime: 2.0, JumpHoldStart: 0.2,
  // GravitySpeedFallOff — the serialized AnimationCurve keys (Hermite)
  FallOffKeys: [
    { time: 0.0, value: 1.0, inSlope: 0.9018878936767578, outSlope: 0.9018878936767578 },
    { time: 1.0, value: 1.649999976158142, inSlope: 2.299309015274048, outSlope: 2.299309015274048 },
  ],
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const clamp01 = (v) => clamp(v, 0, 1)
// Unity Mathf.MoveTowards
export const moveTowards = (cur, target, maxDelta) =>
  Math.abs(target - cur) <= maxDelta ? target : cur + Math.sign(target - cur) * maxDelta
// Unity AnimationCurve (cubic Hermite between keys; slopes given per key)
export function evalHermite(keys, t) {
  if (t <= keys[0].time) return keys[0].value
  const last = keys[keys.length - 1]
  if (t >= last.time) return last.value
  for (let i = 1; i < keys.length; i++) {
    const k1 = keys[i]
    if (t <= k1.time) {
      const k0 = keys[i - 1]
      const dt = k1.time - k0.time
      const u = (t - k0.time) / dt
      const u2 = u * u, u3 = u2 * u
      const m0 = k0.outSlope * dt, m1 = k1.inSlope * dt
      return (2 * u3 - 3 * u2 + 1) * k0.value + (u3 - 2 * u2 + u) * m0
           + (-2 * u3 + 3 * u2) * k1.value + (u3 - u2) * m1
    }
  }
  return last.value
}

// Fuser.state (the il2cpp enum): Locomotion 1, Air 2, WallCrawling 4, ZipToPoint 8, Crouch 0x10,
// Combat 0x20, Swinging 0x40, Gliding 0x80, Interaction 0x100. The swing end is NOT a state of
// its own: FuserSwing::UpdateSwing sets Air and plays the SwingEnd clip (Fuser.isSwingEnd mirrors
// the clip); 0x80 is the glider.
export const STATE = { Normal: 1, Air: 2, WallCrawling: 4, ZipToPoint: 8, Crouch: 0x10, Combat: 0x20, Swinging: 0x40, Gliding: 0x80, Interaction: 0x100 }

// InputManager::Jump_State — 1 press, 2 held, 3 release, 0 otherwise
export function createJumpState() {
  return { held: false, last: 0, update(down) {
    let s = 0
    if (down && !this.held) s = 1
    else if (down) s = 2
    else if (!down && this.held) s = 3
    this.held = down
    this.last = s
    return s
  } }
}

/**
 * createFuserMovement({ fuser, anim, body, ground, skills })
 *   fuser  — the Fuser state holder (flags + State + TraversalSpeed); mutated in place
 *   anim   — { getFloat(name), setFloat(name, v), play(name), crossFade(name, t),
 *              getBool(name), setBool(name, v), stateNormalizedTime(layer) }
 *   body   — { forward:{x,z}, rotateTowards(yaw, maxDegrees), move(dx,dy,dz),
 *              inverseTransformDirection(v)->{x,y,z} }  (Transform + CharacterController)
 *   ground — { height }  (GroundCheck.height: how far the ground is below the feet)
 *   skills — { jumpMultiplier, jumpHoldLevel, powerJumpLevel }
 */
export function createFuserMovement({ fuser, anim, body, ground, skills }) {
  const m = {
    ...MOVEMENT_DEFAULTS,
    force: { x: 0, y: 0, z: 0 },           // 0x38
    moveDir: { x: 0, y: 0, z: 0 },         // 0x48
    _jumpCooldown: 0,                      // 0x54
    _gravity: 0,                           // 0x58 — THE vertical velocity
    landTrigger: false, rollLand: false,   // 0x5c / 0x5d
    surf: false, _waterOnce: false, _waterSurfForce: 0,
    _heroLandTimer: 0,                     // 0x64
    _jumpHoldOnce: false,                  // 0x68
    skills: skills || { jumpMultiplier: 1.0, jumpHoldLevel: 1, powerJumpLevel: 0 },
    fallOff: (t) => evalHermite(MOVEMENT_DEFAULTS.FallOffKeys, clamp01(t)),
    landed: null,                           // the lab reads the landing clip here
    launched: null,                          // ... and the launch clip here
  }

  // ---- FuserController::UpdateTraversalSpeed (verbatim) ----
  m.updateTraversalSpeed = function (dt) {
    let s = fuser.TraversalSpeed
    if (fuser.State === STATE.Swinging) {
      s += dt * (clamp01(anim.getFloat('Swing')) - 0.5)
    } else if (fuser.State === STATE.Gliding) {
      s += dt * -0.75            // the glide-term half of this branch (glide.a - glide.b)*dt*0.1 is 0 without the glide leg
    } else {
      if (!fuser.isFalling) s -= dt * (fuser.isSwingEnd ? 1.0 : 0.1)
      else s += dt * 0.5
      if (fuser.isGrounded) s += dt * -10.0
    }
    s = clamp(s, 1, 10)
    fuser.TraversalSpeed = s
    fuser.TraversalSpeedNormalized = clamp01((s - 1) / 9)
  }

  // ---- FuserMovement::SetGravity ----
  m.setGravity = (v) => { m._gravity = v }

  // ---- FuserMovement::Jump(int input) (verbatim; input = Jump_State) ----
  m.jump = function (input, dt) {
    m.launched = null
    if (fuser.dontMove) { m._jumpHoldOnce = false; fuser.isJumpHold = false; return }
    if (fuser.isJumpHold) {
      if (fuser.isGrounded && fuser.State === STATE.Normal && !fuser.isHurting) m.jumpReset(false, true)
      // a fresh press during the first half of a roll (with the launch skill) → Point Launch
      if (fuser.isGrounded && !fuser.isJumping && !fuser.isHurting && fuser.State === STATE.Normal
          && !fuser.interiorMode && input === 1 && fuser.isRolling && m.skills.powerJumpLevel > 1) {
        if (anim.stateNormalizedTime(0) < 0.5) {
          anim.play('PointLaunch')
          m._gravity = m.PointLaunchHeight
          m.forceLandRoll()
          const f = body.forward
          m.force.x = f.x * m.PointLaunchForce; m.force.y = 0; m.force.z = f.z * m.PointLaunchForce
          m.launched = 'PointLaunch'
          // the launch consumes the hold (the game's controller resets the hold
          // state around JumpHoldReset; its call site is outside the exported set)
          fuser.isJumpHold = false
          return true
        }
      }
      if (!fuser.isPointLaunch) {
        if (input === 1) { m._jumpCooldown = 0; m._jumpHoldOnce = true; fuser.isJumpHold = true; return }
        if (fuser.isJumpHold) {
          const mult = m.skills.jumpMultiplier
          let hold = clamp01((m._jumpCooldown - m.JumpHoldStart) / m.JumpHoldTime)
          let m1 = mult
          if (hold > 0) m1 = mult * hold
          const mm = clamp01(m1)
          anim.setFloat('Hold', 0.2 + mm * 1.3)
          if (input === 2) {
            if (m.skills.jumpHoldLevel > 0 && !fuser.isInWater) {
              m._jumpCooldown += dt
              if (m._jumpHoldOnce && m._jumpCooldown >= m.JumpHoldStart) {
                m._jumpHoldOnce = false
                anim.crossFade('Jump_Hold', 0.1)
              }
              return false       // still charging — the launch happens on release
            }
          }
          // release (or no hold skill): THE LAUNCH
          const base = m.JumpHeight.x * 1.5
          m._gravity = base + hold * (m.JumpHeight.y - base)
          const clip = (mult * (hold > 0 ? hold : 1)) >= 1.0 ? 'Jump_Front' : 'Jump_Charge'
          anim.play(clip)
          m.launched = clip
          m._jumpHoldOnce = false
          fuser.isJumpHold = false
          fuser.isJumping = true
          m.holdAtLaunch = hold
          return true
        }
      }
    }
    return false
  }

  // ---- FuserMovement::JumpReset(resetGravity, playAir) ----
  m.jumpReset = function (resetGravity, playAir) {
    if (resetGravity) m._gravity = 0
    if (playAir) { /* the air layer's Null_Air state — the lab's clip flow handles it */ }
  }
  // ---- FuserMovement::ForceLandRoll ----
  m.forceLandRoll = () => { m.rollLand = true; fuser.forceRoll = true }
  // ---- FuserMovement::ForceFall / ForceNoFall ----
  m.forceFall = () => { anim.setBool('Fall', true); fuser.isFalling = true }
  m.forceNoFall = () => { anim.setBool('Fall', false); fuser.fallTimer = 0.5; fuser.isFallingBack = false }
  m.forceNoLand = () => { fuser.isJumping = false }

  // ---- FuserMovement::UpdateFallTimer (verbatim; re-read fv-68) ----
  // uVar11 ("roll") is: airborne WITHOUT the Fall bool and within 15 m of the
  // ground → the timer runs down and 0.4 s of that makes it a roll landing;
  // otherwise (grounded, or airborne with Fall) → a roll when airborne + Fall.
  // The Fall bool is then written from it (Fall = roll || isFallingBack), the
  // FallBack FLOAT eases toward 1 (falling backward) or 0 at 6/s
  // (fRam00bd9b68 = 0.0), and Fall while airborne arms the landing trigger.
  m.updateFallTimer = function (dt) {
    if (fuser.State === STATE.Normal || fuser.State === STATE.Air) {
      const fallBool = anim.getBool('Fall')
      const grounded = fuser.isGrounded
      let roll = false
      if (!grounded && !fallBool) {
        if (ground.height < 15.0) {
          fuser.fallTimer -= dt
          if (fuser.fallTimer < -0.4) roll = true          // fRam00bd9b64 = -0.4
        }
      } else roll = !grounded && fallBool
      if (!grounded) m.rollLand = roll
      if (!fuser.isFalling || m._gravity >= 0) {
        if (grounded) { if (fuser.fallTimer !== 0) { fuser.fallTimer = 0; fuser.isFallingBack = false } }
        else fuser.fallTimer += dt
      }
      anim.setBool('Fall', roll || fuser.isFallingBack)
      anim.setFloat('FallBack', moveTowards(anim.getFloat('FallBack'), fuser.isFallingBack ? 1.0 : 0.0, 6 * dt))
      if (anim.getBool('Fall') && !m.landTrigger && !grounded) m.landTrigger = true
    }
  }

  // ---- FuserMovement::WaterSurf(isInWater) (verbatim) ----
  // The surf force builds from the entry speed (|force| / 2.5, capped at 10; a
  // swing-end entry counts 5) when the WaterSurf skill is unlocked, and decays at
  // 4/s; past 3 the character is surfing (the 'Surf' bool drives the water layer,
  // WindAdd = 0.35 + force / 15, speed lines = min(1, force / 15) × 0.5).
  m.waterSurf = function (isInWater, dt) {
    const dec = dt * 4.0
    const d = 0 - m._waterSurfForce
    m._waterSurfForce = Math.abs(d) <= dec ? 0 : m._waterSurfForce + Math.sign(d) * dec
    const anim2 = anim
    if (!isInWater) {
      if (m._waterOnce) {
        m._waterOnce = false
        anim2.setBool('Surf', false)      // the water particles switch off here in the game
      }
      if (m._waterSurfForce > 0 && fuser.isGrounded) m._waterSurfForce = 0
      return
    }
    if (!m._waterOnce) m._waterOnce = true
    const fm = Math.sqrt(m.force.x * m.force.x + m.force.y * m.force.y + m.force.z * m.force.z) / 2.5
    let f = fm < 10 ? fm : 10
    if (fuser.State === STATE.Gliding) f = 5.0
    if (f >= 0.5) {
      if (m.skills.waterSurf > 0) { m._waterSurfForce = f * 5.0; m.surf = true }
      // WaterParticle.SetParticle(true)
    }
    if (m._waterSurfForce < 3 && m.surf) m.surf = false
    const v = m._waterSurfForce / 15
    let w = v + 0.35
    if (w > 1.5) w = 1.5
    if (w < 0) w = 0
    anim2.setFloat('WindAdd', w)
    anim2.setBool('Surf', m.surf)
    if (m.surf) m.speedLines = Math.min(1, v) * 0.5
  }
  // ---- FuserMovement::UpdateForce (verbatim) ----
  m.updateForce = function (dt) {
    if (m._waterSurfForce > 0.1) {
      const f = body.forward
      body.move(f.x * m._waterSurfForce * dt, 0, f.z * m._waterSurfForce * dt)
    }
    const mag = Math.sqrt(m.force.x * m.force.x + m.force.y * m.force.y + m.force.z * m.force.z)
    if (mag > 0.2) {
      body.move(m.force.x * dt, m.force.y * dt, m.force.z * dt)
      let rate = fuser.isFalling ? 1.5 : 0.75
      if (fuser.isQuickZip) rate = 2.0 - clamp01(fuser.TraversalSpeedNormalized)
      let r = rate
      if (fuser.State === STATE.Normal) r = fuser.isGrounded ? 15.0 : rate
      const k = fuser.isDiving ? 1.5 : r
      const t = clamp01(k * dt)
      m.force.x += (0 - m.force.x) * t
      m.force.y += (0 - m.force.y) * t
      m.force.z += (0 - m.force.z) * t
    }
  }

  // ---- FuserMovement::UpdateAir (verbatim; the Normal ↔ Air switch + AirTime) ----
  m.updateAir = function (dt) {
    if (!fuser.isGrounded && fuser.State !== STATE.Air && fuser.State === STATE.Normal) fuser.State = STATE.Air
    if (fuser.isGrounded && fuser.State === STATE.Air) fuser.State = STATE.Normal
    if (fuser.State !== STATE.Air) fuser.fallTimer = 0
    const target = clamp01(clamp01(1 - ground.height / 3) + fuser.fallTimer * 0.5)
    const cur = anim.getFloat('AirTime')
    anim.setFloat('AirTime', cur + (target - cur) * clamp01(6 * dt))
  }

  // ---- FuserMovement::UpdateOverall (verbatim) ----
  m.updateOverall = function (dt) {
    m.updateFallTimer(dt)
    m.updateForce(dt)
    m.updateAir(dt)
  }

  // ---- FuserMovement::UpdateMovement (verbatim) ----
  // directionInput: {x,y,z} camera-relative · l_stick: {x,y} · run · jump: Jump_State · water
  m.updateMovement = function (directionInput, l_stick, run, jump, water, dt) {
    const F = fuser
    if (F.State < 0x11 && ((1 << F.State) & 0x10110) !== 0) return
    if (F.State === STATE.Swinging || F.State === STATE.Gliding) return   // the game: State == 0x40 || State == 0x80
    const isGrounded = F.isGrounded
    let blockMove, lockAnim
    // blockMove (bVar14): the decompile's chain — true while a jump hold has
    // begun (isJumpHold && !_jumpHoldOnce), in state 0x100, quick-zip, fighting
    // or dodging; otherwise it is isHurting
    blockMove = (F.isJumpHold && !m._jumpHoldOnce) || F.State === 0x100 || F.isQuickZip
             || F.isFighting || F.isDodging || F.isHurting
    // lockAnim (bVar9): the catapult tag, or any of these flags, or isZapTop
    lockAnim = anim.isTagPlayingAbs('Catapul') || F.isDodging || F.isWallCrash || F.isPointLaunch
             || F.isFighting || F.isHurting || F.isZapTop
    m.moveDir.x = directionInput.x
    m.moveDir.z = directionInput.z
    const mag = clamp01(Math.sqrt(l_stick.x * l_stick.x + l_stick.y * l_stick.y))
    let speedTarget = mag
    if (blockMove) speedTarget = 0
    // rotation: face the move direction, unless blocked / zero / locked
    const d2 = m.moveDir.x * m.moveDir.x + m.moveDir.y * m.moveDir.y + m.moveDir.z * m.moveDir.z
    if (!(blockMove || d2 < 1e-10 || lockAnim)) {
      let turnSpeed = isGrounded ? 300.0 : 200.0
      if (water) turnSpeed = 100.0
      const targetYaw = Math.atan2(m.moveDir.x, m.moveDir.z)
      body.rotateTowards(targetYaw, turnSpeed * dt)
    }
    // speed selection
    let off = isGrounded ? 0x10 : 0x14
    if (run) off = 0x14
    if (F.State === STATE.WallCrawling) off = 0x14
    if (water) off = 0x1c
    let speed = off === 0x10 ? m.JogSpeed : off === 0x14 ? m.SprintSpeed : m.SwimSpeed
    if (blockMove) speed = 0
    // the Lean parameter target: the lateral component of the move in body space
    const local = body.inverseTransformDirection(m.moveDir)
    let leanTarget = local.x
    if (blockMove) leanTarget = 0
    if (lockAnim) leanTarget = 0
    // the horizontal velocity along the facing
    const fwd = body.forward
    const fwdZ = fwd.z, fwdX = fwd.x
    const animSpeed = clamp01(anim.getFloat('Speed'))
    let vx, vz
    if (!F.isRolling && !F.isZapTop) { vz = speed * fwdZ * animSpeed; vx = speed * fwdX * animSpeed }
    else { vz = fwdZ * 5.0; vx = fwdX * 5.0 }
    // interiorMode: the ground pad lerp (FUN_00be5620) — not needed in the open world
    // THE MOVE
    body.move(vx * dt, (0 + m._gravity) * dt, vz * dt)
    // the Animator "Speed" parameter: MoveTowards(run ? 2*mag : mag, 4*dt)
    let target = speedTarget
    if (run) target = target + target
    const cur = anim.getFloat('Speed')
    anim.setFloat('Speed', moveTowards(cur, target, 4 * dt))
    // the Animator "Lean" parameter: Lerp(leanTarget, clamp01(4*dt))
    const lean = anim.getFloat('Lean')
    anim.setFloat('Lean', lean + (leanTarget - lean) * clamp01(4 * dt))
    // Jump(jump)
    m.jump(jump, dt)
    // gravity
    const g = m._gravity
    if (!isGrounded) {
      m._gravity = g + dt * -15.0 * m.fallOff(F.TraversalSpeedNormalized)
      if (F.isWallCrash) m._gravity = 0
    } else if (g <= 0) {
      m._gravity = ground.height * -4.0
      // Fuser::CheckCrashFall — landing out of a wall-crash fall: the air layer
      // is released and the landing becomes a roll (landTrigger and rollLand)
      if (anim.checkCrashFall && anim.checkCrashFall()) {
        anim.crossFade('Null_Air', 0.1)
        m.landTrigger = true; m.rollLand = true
      }
      if (F.isJumping || m.landTrigger) {
        m.landTrigger = false
        F.isJumping = false
        const speedParam = anim.getFloat('Speed')
        let landName = speedParam < 0.3 ? 'Land' : 'LandAdd'
        // the decompile's nesting: a pending roll wins outright; the back-roll
        // and the impact landing are chosen only when no roll is pending
        if (m.rollLand || F.forceRoll) { landName = 'Roll_Land'; F.forceRoll = false }
        else {
          if (anim.getFloat('FallBack') < 0.4) landName = 'Roll_Land_Back'
          if (!water && m._heroLandTimer < 0.55) {
            // the impact landing: the air layer off, camera shake, ground impact
            landName = 'Land_Impact'
            anim.setLayerWeight(1, 0)
            m.impact = true            // the lab's camera-shake / ground-impact hook
          }
        }
        if (!water) { m.landed = landName; anim.play(landName) }
        anim.crossFade('Null_Air', 0.2)
        F.isFallingBack = false
      }
      m.rollLand = false
    }
    // the hero-land timer: while a roll landing is pending (rollLand or
    // forceRoll) and falling with a small force and no stick input — once it
    // passes 0.55 s the landing skips the impact
    if (m.rollLand || F.forceRoll) {
      const fm = Math.sqrt(m.force.x * m.force.x + m.force.y * m.force.y + m.force.z * m.force.z)
      if (F.isFalling && fm < 5.0 && directionInput.x * directionInput.x + directionInput.z * directionInput.z < 1e-10 && !water) {
        m._heroLandTimer += dt
        return
      }
    }
    m._heroLandTimer = 0
  }
  return m
}
