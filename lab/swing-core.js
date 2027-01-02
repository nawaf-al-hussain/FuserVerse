// FuserSwing — the game's swing mechanic, ported from the Ghidra decompile of
// Spider Fuser 2.05 (StartSwingMechanism / SwingMechanism / Parabola3D /
// SwingEnd / FinalForce / PickRandomStyle) and run on the game's own data
// (lab-assets/swing.json: FuserSwing's constructor values, its three
// AnimationCurves and the SwingAnimationData style table, exported from the
// FuserController component and the bundle by SpideyReverseEng's
// scripts/export_swing.py).
//
// fv-68 replaced everything this file used to stage: the path / animation /
// speed curves are the serialized Hermite keys (a Hermite evaluator replaces
// the linear guess and the speed-curve "calibration" that tuned a made-up
// curve to the clip length), the constructor values are the real ones
// (maxSwingAngle 75 not 45, swingSpeed 1 not 5, swingAssist 0.75, zip force
// 65 not 45), the search length is GrappleSearch's 75 m, the styles are the
// fourteen SwingAnimationData assets with their real hand-swap windows and
// SwingEnds tables, and the parabola's floor is the real ground height.
//
// Recreations (marked): the web-attach search itself (GrappleSearch is not in
// the exported set — the lab ray-casts the city in a fan and applies the
// serialized 10…75 m length limits), and the swing-assist blend's target
// vector (the decompile reads a cached vector off the sub-tether at +0x24
// that the export cannot name; the lab takes world up, as the earlier port
// did).
import * as THREE from 'three'

const V3 = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z)
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v))
const clamp01 = v=>clamp(v,0,1)
function normalize(v, fallback){ const l=v.length(); if (l<=1e-5) return fallback?fallback.clone():V3(); return v.clone().multiplyScalar(1/l) }
function projectOnPlane(v, n){ const dn=n.dot(n); if (dn<=1e-12) return v.clone(); return v.clone().addScaledVector(n, -v.dot(n)/dn) }
function lookRotation(fwd, up){
  const z = normalize(fwd); if (z.lengthSq()<1e-12) return new THREE.Quaternion()
  const x = normalize(projectOnPlane(up, z), V3(0,1,0).cross(z).lengthSq()>1e-12?V3(0,1,0).cross(z):V3(1,0,0))
  const y = z.clone().cross(x)
  const m = new THREE.Matrix4().makeBasis(x, y, z)
  return new THREE.Quaternion().setFromRotationMatrix(m)
}
function fromEulerRad(x, y, z){ // Unity order: q = qY * qX * qZ
  const qy=new THREE.Quaternion().setFromAxisAngle(V3(0,1,0), y)
  const qx=new THREE.Quaternion().setFromAxisAngle(V3(1,0,0), x)
  const qz=new THREE.Quaternion().setFromAxisAngle(V3(0,0,1), z)
  return qy.multiply(qx).multiply(qz)
}
function quatToEulerYXZdeg(q){
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ')
  return { x: THREE.MathUtils.radToDeg(e.x), y: THREE.MathUtils.radToDeg(e.y), z: THREE.MathUtils.radToDeg(e.z) }
}
// Unity AnimationCurve.Evaluate for the exported keys (cubic Hermite with
// the authored slopes; clamped outside the key range)
// Unity's AnimationCurve.Evaluate: each segment is a cubic Bezier whose inner control
// points sit along the key tangents at a distance of dt × weight (1/3 when the key is
// unweighted, the serialized in/out weights otherwise); x(u) is solved for t
function evalUnityCurve(keys, t) {
  if (t <= keys[0].time) return keys[0].value
  const last = keys[keys.length - 1]
  if (t >= last.time) return last.value
  let i = 1
  while (i < keys.length - 1 && t > keys[i].time) i++
  const k0 = keys[i - 1], k1 = keys[i], dt = k1.time - k0.time
  const w0 = (k0.weightedMode & 2) ? k0.outWeight : 1 / 3, w1 = (k1.weightedMode & 1) ? k1.inWeight : 1 / 3
  const x0 = k0.time, x1 = k0.time + dt * w0, x2 = k1.time - dt * w1, x3 = k1.time
  const y0 = k0.value, y1 = k0.value + k0.outSlope * dt * w0, y2 = k1.value - k1.inSlope * dt * w1, y3 = k1.value
  const bez = (a, b, c, d, u) => { const v = 1 - u; return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d }
  const bezd = (a, b, c, d, u) => { const v = 1 - u; return 3 * v * v * (b - a) + 6 * v * u * (c - b) + 3 * u * u * (d - c) }
  let u = (t - x0) / dt
  for (let k = 0; k < 8; k++) { const dx = bezd(x0, x1, x2, x3, u); if (Math.abs(dx) < 1e-9) break; u -= (bez(x0, x1, x2, x3, u) - t) / dx }
  u = Math.max(0, Math.min(1, u))
  return bez(y0, y1, y2, y3, u)
}
function evalHermite(keys, t){
  if (t <= keys[0].time) return keys[0].value
  const last = keys[keys.length-1]
  if (t >= last.time) return last.value
  for (let i=1;i<keys.length;i++){
    const k1 = keys[i]
    if (t <= k1.time){
      const k0 = keys[i-1], dt = k1.time - k0.time, u = (t - k0.time) / dt
      const u2 = u*u, u3 = u2*u, m0 = k0.outSlope * dt, m1 = k1.inSlope * dt
      return (2*u3 - 3*u2 + 1) * k0.value + (u3 - 2*u2 + u) * m0 + (-2*u3 + 3*u2) * k1.value + (u3 - u2) * m1
    }
  }
  return last.value
}

// the decompile's literal constants (read from libil2cpp.so's pool)
const K = {
  rateBase: 1.25, rateK: -0.45,            // SwingMechanism: 1.25 − 0.45 × min(1, len / maxSearchLength)
  tDelta: 0.02,                            // the look-ahead sample for the facing
  eps: 1e-5, deadzoneSq: 1e-10,
  steerYawK: Math.PI/180,
  turnK: 0.1,                              // steering: dot × 0.1 × 4 × stick
  rollK: 45,                               // steering roll in degrees
  speedBase: 0.9, speedK: 0.6,             // swingSpeedMultiplier = 0.9 + TraversalSpeedNormalized × 0.6
  searchInc: 0.2,                          // GrappleSearch progress per frame
  assistEnd: 0.2,                          // grounded with swingAssist ≤ 0.2 ends the swing
  fxThresh: 0.1,                           // the hand-swap / speed-lines window opens past this
  skillBase: 0.85, skillK: -0.05,          // full-swing end: 0.85 + TraversalSpeed/3 × −0.05
  graceCooldown: 0.4,
  arcK: 0.35,                              // groundSafeCastHeight = 0.35 × tetherLength
  endDot: -0.35, endPhase: 0.35,           // SwingEnd: the camera/player facing dot and the "Swing" float
  endCdUp: 1.3, endCdAny: 0.7,             // swingCooldown after a swing end
  ffMaxSpeed: 45, ffPhaseB: 0.1, ffVelK: 0.3,
  groundMargin: 1.0, softBlend: 5.0,      // Parabola3D: lift by (floor − y) × clamp01((floor − y) / 5)
  groundOffset: 2.0,                       // the floor is the ground hit point + 2
  attachClear: 8.0,                        // the tether shortens by (8 − ground.height) near the ground
  animMultMin: 1, animMultMax: 2,          // swingAnimMultiplier = clamp(2 × tetherLength, 1, 2)
  reverseA: 0.55,
}

export function createSwingMechanic({ hasClip, data }){
  // data — lab-assets/swing.json (required): the serialized curves, values and styles
  if (!data) throw new Error('createSwingMechanic needs the swing data (lab-assets/swing.json)')
  const ctor = data.swing
  const maxSearchLength = data.grappleSearch.maxSearchLength
  const swingPathCurve = t => evalUnityCurve(data.swingPathCurve, clamp01(t))
  const swingAnimationCurve = t => evalUnityCurve(data.swingAnimationCurve, clamp01(t))
  const swingSpeedCurve = t => evalUnityCurve(data.swingSpeedCurve, clamp01(t))
  const STYLE_DATA = data.styles.map(s => ({
    clip: s.swingAnimation, st: s.startTransition, fb: s.fallBack ? 1 : 0, playHand: s.playHandStart ? 1 : 0, swap: s.swapHand ? 1 : 0,
    win: s.swapTime, handIK: s.handIK, ends: s.swingEnds.map(e => [e.name, e.fallBack ? 1 : 0, e.woosh]),
  }))
  const BACK_DATA = data.backStyles.map(s => ({ clip: s.swingAnimation, st: s.startTransition, fb: 1, playHand: s.playHandStart ? 1 : 0, swap: s.swapHand ? 1 : 0, win: s.swapTime, ends: s.swingEnds.map(e => [e.name, e.fallBack ? 1 : 0, e.woosh]) }))
  const mech = {
    on:false, phase:0, tetherLen:0, castHeight:0, tetherPos:V3(), tetherFwd:V3(), tetherUp:V3(),
    subPos:V3(), subFwd:V3(), bankYaw:0, bankMin:0, bankMax:0, swingLerp:0, ikLerp:0,
    speedMult:0.9, swingFloat:0, rev:0, startNormal:-2, speed:0, prevHand:V3(), rot:new THREE.Quaternion(),
    grip:'right', assist:ctor.swingAssist, animMultiplier:1, phase0:0, graceEnd:0, fullEnd:0, cooldownUntil:0, anchored:false,
  }
  // StartSwingMechanism(this, player, anchor)
  function startSwingMechanism(handPos, webPoint, mirror, camYawDeg = 0, groundHeight = 0){
    mech.tetherPos.copy(webPoint)
    const toTether = V3().subVectors(webPoint, handPos)
    const dir = normalize(toTether, V3(0,1,0))
    // the swing plane: the anchor direction projected against the camera's yaw
    const camQ = fromEulerRad(0, camYawDeg * K.steerYawK, 0)
    const dirProj = normalize(projectOnPlane(dir, V3(0,1,0).applyQuaternion(camQ)))
    const q = lookRotation(dirProj, dir)
    const eul = quatToEulerYXZdeg(q)
    mech.tetherFwd.copy(dirProj)
    mech.tetherUp.copy(V3(0,1,0).applyQuaternion(fromEulerRad(0, eul.y*Math.PI/180, eul.z*Math.PI/180)))
    const yaw0 = eul.y
    mech.bankYaw = yaw0
    mech.bankMax = yaw0 + ctor.maxSwingAngle
    mech.bankMin = yaw0 - ctor.maxSwingAngle
    mech.tetherLen = toTether.length()
    mech.castHeight = mech.tetherLen * K.arcK
    // swing assist: the sub-tether sits beside the main one, off the player's
    // lateral offset in the yaw-only tether frame, and the tether length eases
    // toward the distance from it
    if (mech.assist > 0){
      const yawOnly = fromEulerRad(0, yaw0*K.steerYawK, 0)
      const local = handPos.clone().sub(mech.tetherPos).applyQuaternion(yawOnly.clone().invert())
      const right = V3(1,0,0).applyQuaternion(yawOnly)
      mech.subPos.copy(mech.tetherPos).addScaledVector(right, local.x)
      mech.subFwd.copy(mech.tetherFwd)
      const k = clamp01(mech.assist)
      const dSub = V3().subVectors(mech.subPos, handPos).length()
      mech.tetherLen = mech.tetherLen + (dSub - mech.tetherLen) * k
    }
    // near the ground the tether shortens so the arc clears it
    if (groundHeight < K.attachClear) mech.tetherLen -= (K.attachClear - groundHeight)
    mech.tetherNorm = mech.tetherLen / maxSearchLength
    mech.animMultiplier = clamp(2 * mech.tetherLen, K.animMultMin, K.animMultMax)
    // the starting point on the arc: where the player hangs relative to the tether
    mech.phase = clamp(mech.tetherFwd.dot(normalize(V3().subVectors(mech.tetherPos, handPos))), -1, 1)
    mech.phase0 = mech.phase
    mech.startNormal = -2
    mech.swingLerp = 0; mech.ikLerp = 0; mech.swingFloat = 0; mech.rev = 0
    mech.speed = 0; mech.fullEnd = 0; mech.graceEnd = 0
    mech.prevHand.copy(handPos)
    mech.grip = mirror ? 'right' : 'left'
    mech.on = true
  }
  // SwingMechanism(this, player, hand, stick dir, stick mag) → the frame's move delta
  function swingMechanism(handPos, rootVy, dt, inputDir, inputMag, groundHitY = 0){
    const lenN = clamp01(mech.tetherLen / maxSearchLength)
    const rate = K.rateBase + lenN * K.rateK
    // the speed curve reads the animator's "Swing" float as it stands at the
    // start of the frame (the previous frame's animation-curve value)
    const acc = rate * swingSpeedCurve(mech.swingFloat) * ctor.swingSpeed * dt * mech.speedMult
    mech.phase = clamp(mech.phase - acc, -1, 1)
    const t = clamp(mech.phase, -1, 1)
    const start = V3().copy(mech.tetherPos).addScaledVector(mech.tetherFwd, mech.tetherLen)
    let end = V3().copy(start).addScaledVector(mech.tetherFwd, -2*mech.tetherLen)
    let down
    if (mech.assist > 0){
      const k = clamp01(mech.assist)
      const s2 = V3().copy(mech.subPos).addScaledVector(mech.subFwd, mech.tetherLen)
      const e2 = V3().copy(s2).addScaledVector(mech.subFwd, -2*mech.tetherLen)
      start.lerp(s2, k); end = end.lerp(e2, k)
      // RECREATION: the decompile blends −tether.up toward a vector it reads off an
      // unnamed cached slot (sub_tether + 0x24). The arc has to open downward — a
      // pendulum valley under the anchor — so the blend target is world down; an
      // earlier guess of world up turned the valley into a hill and threw the
      // character above the anchor
      down = V3().copy(mech.tetherUp).multiplyScalar(-1).lerp(V3(0,-1,0), k)
    } else {
      down = V3().copy(mech.tetherUp).multiplyScalar(-1)
    }
    const groundRoad = groundHitY + K.groundOffset
    const p1 = parabola3D(start, end, down, mech.tetherLen, t, groundRoad, null)
    const p2 = parabola3D(start, end, down, mech.tetherLen, t + K.tDelta, groundRoad, V3())
    mech.dbgP = p1.clone(); mech.dbgHand = handPos.clone(); mech.dbgDown = down.clone()
    const dx = (p1.x - handPos.x) * mech.swingLerp
    const dz = (p1.z - handPos.z) * mech.swingLerp
    const dy = rootVy * dt + ((p1.y - handPos.y) - rootVy * dt) * mech.swingLerp   // rootVy = movement._gravity
    const back = normalize(V3().subVectors(p1, p2), V3(0,0,-1))
    const upToAnchor = normalize(V3().subVectors(mech.tetherPos, handPos), V3(0,1,0))
    const proj = normalize(projectOnPlane(back, upToAnchor), V3(0,0,-1))
    let q = lookRotation(proj, upToAnchor)
    if (inputMag*inputMag > K.deadzoneSq){
      const idn = normalize(inputDir, V3(0,0,1))
      const yawQ = fromEulerRad(0, mech.bankYaw*K.steerYawK, 0)
      const dirYaw = normalize(V3(0,0,1).applyQuaternion(yawQ), V3(0,0,1))
      const turn = dirYaw.dot(idn) * K.turnK * 4.0 * inputMag
      mech.bankYaw = clamp(mech.bankYaw + turn*0.5, mech.bankMin, mech.bankMax)
      const roll = turn * K.rollK * K.steerYawK
      q = fromEulerRad(0,0,roll).multiply(q)
    }
    mech.rot.copy(q)
    const raw = 1 - 2*t
    const half = raw * 0.5
    if (mech.startNormal < -1) mech.startNormal = half
    const denom = (K.reverseA - mech.startNormal)
    mech.rev = denom === 0 ? 1 : clamp01((half - mech.startNormal)/denom)
    mech.swingFloat = swingAnimationCurve(mech.rev)
    mech.swingLerp += (1 - mech.swingLerp) * clamp01(dt*0.25)
    mech.ikLerp += (1 - mech.ikLerp) * clamp01(dt*5)
    return { dx, dy, dz, pos: p1, t, back }
  }
  /* Parabola3D — the path from start to end plus the curve's lift along the
     tether normal, lifted out of the ground: y += (floor − y) × clamp01((floor − y) / 5) */
  function parabola3D(start, end, lift, height, tIn, roadHeight, out){
    const t = clamp01(tIn)
    const k = swingPathCurve(t)
    const d = normalize(lift, V3())
    out = out || V3()
    out.copy(start).lerp(end, t).addScaledVector(d, k*height)
    const floor = roadHeight + K.groundMargin
    if (out.y < floor){
      const liftBy = floor - out.y
      out.y += liftBy * clamp01(liftBy/K.softBlend)
    }
    return out
  }
  function finalForce(camFwd, rootFwd, swingDir, speed){
    let vx = swingDir.x, vy = swingDir.y, vz = swingDir.z
    const horiz = Math.sqrt(vx*vx + vz*vz)
    const cf = normalize(projectOnPlane(camFwd, V3(0,1,0)), V3(0,0,1))
    const dh = normalize(V3(vx,0,vz), V3(0,0,1))
    if (dh.dot(cf) >= 0){ vx = horiz*cf.x; vz = horiz*cf.z }
    vx *= speed; vz *= speed
    const vy0 = Math.abs(vy) * speed
    let vyAbs = vy0
    let mag = Math.sqrt(vx*vx + vz*vz + vyAbs*vyAbs)
    if (mag < 10){ vx = rootFwd.x*20; vz = rootFwd.z*20; vyAbs = rootFwd.y*20 + 25; mag = Math.sqrt(vx*vx+vz*vz+vyAbs*vyAbs) }
    if (mag > K.ffMaxSpeed){ const s = K.ffMaxSpeed/mag; vx*=s; vz*=s; vyAbs*=s }
    vy = vyAbs * K.ffVelK
    const s = (mech.swingFloat + K.ffPhaseB) * mech.speedMult * 3.0
    let out = V3(vx*s, vy*s, vz*s)
    const outMag = out.length()
    if (outMag > K.ffMaxSpeed) out.multiplyScalar(K.ffMaxSpeed/outMag)
    return out
  }
  // SwingEnd(fullEnd): the release animation by the facing and the "Swing" float
  function swingEndNatural(camFwd, rootFwd, mirror, camUp = V3(0,1,0), camF = camFwd){
    const dot = normalize(projectOnPlane(camFwd, V3(0,1,0)), V3(0,0,1))
              .dot(normalize(projectOnPlane(rootFwd, V3(0,1,0)), V3(0,0,1)))
    const ph = mech.swingFloat
    if (dot >= K.endDot){
      if (ph < K.endPhase) return mirror ? 'SwingCutL' : 'SwingCutR'
      if (ph < 0.75) return 'SwingFail'
      return 'SwingFailMid'
    }
    // looking back along the swing: a back-fall unless the camera is tilted past −0.5
    return camUp.dot(normalize(camF, V3(0,0,1))) < -0.5 ? 'SwingFailMid' : 'SwingFailBack'
  }
  let backPool = []
  // PickRandomStyle(falling, isFallingBack, current): a style whose
  // StartTransition fits the fall, never the current one; the back styles when falling backward
  function pickRandomStyle(falling, isFallingBack, curName){
    if (isFallingBack){
      if (!backPool.length) backPool = BACK_DATA.map(e=>e.clip).filter(c=>hasClip(c))
      if (backPool.length){
        const i = Math.floor(Math.random()*backPool.length)
        return { entry: BACK_DATA.find(e=>e.clip===backPool[i]), name: backPool[i], suffixMode:'back' }
      }
    }
    const wantTier = falling ? [1,2] : [0,2]
    const pool = STYLE_DATA.filter(e => wantTier.includes(e.st) && e.clip !== curName)
    for (let tries=0; tries<32; tries++){
      const e = pool[Math.floor(Math.random()*pool.length)] || STYLE_DATA.find(e=>wantTier.includes(e.st))
      if (!e) break
      if (hasClip(e.clip)) return { entry: e, name: e.clip, suffixMode: falling?'fall':'air' }
    }
    const e = STYLE_DATA.find(x=>hasClip(x.clip))
    return { entry: e, name: e.clip, suffixMode: 'fallback' }
  }
  // SwingEnd's full-swing table: the style's own SwingEnds (a fall-back end toggles the mirror)
  function pickSwingEnd(styleName){
    const e = STYLE_DATA.find(x => x.clip === styleName) || BACK_DATA.find(x => x.clip === styleName) || STYLE_DATA[0]
    const ends = e.ends.filter(x => hasClip(x[0]))
    const pick = ends.length ? ends[Math.floor(Math.random()*ends.length)] : ['SwingEnd1', 0, 0]
    return { name: pick[0], fallBack: !!pick[1], woosh: pick[2] }
  }
  // ---- FuserSwing::UpdateWallCrash(run) ----
  // A 1 m ray from 1 m up along the facing, while airborne in a swing or a
  // fall: a hit plays WallCrash (→ WallCrashFall → WallCrashFalling in the
  // controller), faces the character away from the wall and zeroes the force
  // and the vertical velocity.
  function updateWallCrash(run, ctx) {
    const F = ctx.fuser
    // the decompile's nesting: the crash is checked only while quick-zipping (the
    // air-zip states play), in a swing end without run, after a point launch, or
    // in the SwingEnd state — swinging or zipping into a facade, never a plain fall
    if (!(F.isQuickZip || (F.isSwingEnd && !run) || F.isPointLaunch || F.State === ctx.STATE.SwingEnd)) return false
    if (F.isWallCrash) return false
    if (ctx.animator.isInTransition(1)) return false
    if (ctx.now() < ctx.cooldownUntil()) return false
    const origin = ctx.root.clone().add(V3(0, 1, 0))
    const hit = ctx.raycast(origin, ctx.forward(), 1.0)
    if (!hit) return false
    ctx.animator.play('WallCrash', { layer: 1 })
    ctx.faceAwayFrom(hit.normal)
    ctx.mv.force.x = 0; ctx.mv.force.y = 0; ctx.mv.force.z = 0
    ctx.mv._gravity = 0
    F.TraversalSpeed = 0
    F.isWallCrash = true
    F.isFallingBack = false
    ctx.setCooldown(1.0)
    ctx.impact()
    return true
  }
  // ---- Fuser.get_AirZipAnimation ----
  function airZipAnimation(F) {
    if (F.isFalling) return F.isFallingBack ? 'Front_Zip_FallBack' : 'Front_Zip_Fall'
    return F.State === 0x80 ? 'Front_Zip_Fall' : 'Front_Zip'
  }
  // ---- FuserSwing::UpdateAirZip + the ZipForce coroutine ----
  // A zip (InputManager.Zip: the jump button double-tapped) in the air finds a
  // web point ahead, cross-fades to the Front_Zip family, then after two 0.2 s
  // beats launches the character: force = (TraversalSpeedNormalized × 0.5 + 1)
  // × (forward × airZipForce × m + up × airZipHeight) × ZipVelocity, with
  // _gravity = airZipJumpForce while a zip jump is still allowed (one per
  // airtime at skill level 1, two at level 2).
  const zip = { active: false, step: 0, t: 0, zipJump: true, mirror: false, point: V3(), tries: 0, webT: 0 }
  function updateAirZip(ctx, zipPressed) {
    const F = ctx.fuser
    if (!(zipPressed && ctx.skills.zipLevel > 0 && F.State === ctx.STATE.Air && !F.isPointLaunch)) return false
    if (!(F.State === ctx.STATE.Air && ctx.groundHeight() > ctor.airZipHeight && !F.isQuickZip)) return false
    const point = ctx.webAttachPoint()
    if (!point) return false
    mech.tetherPos.copy(point)
    zip.mirror = ctx.localX(point) > 0          // SwingMirror = InverseTransformPoint(point).x > 0
    ctx.animator.setBool('SwingMirror', zip.mirror)
    ctx.stopGlide()
    ctx.animator.crossFade(airZipAnimation(F), 0.2, { layer: 1 })
    zip.active = true; zip.step = 0; zip.t = 0
    zip.zipJump = !(ctx.skills.zipLevel === 1 && zip.tries > 0) && !(ctx.skills.zipLevel === 2 && zip.tries > 1)
    zip.point.copy(point)
    return true
  }
  // the ZipForce coroutine's beats (<ZipForce>d__59::MoveNext): 0.2 s → the web line
  // and the roll flags; 0.2 s → the launch (+2.5 traversal speed, speed lines); then
  // WaitUntil the active web line's progress reaches 0.98 → CrossFade(?, 0.1),
  // web off, speed lines off; then WaitUntil(!IsInTransition(1)) → web off,
  // fallTimer = 0. The crossfade's string slot did not resolve in the export; the
  // state has to release the zip pose on the air layer, so Null_Air is used
  // (RECREATION, inferred). The web line extends at WebLineProperties._speed (2.0
  // per second, serialized) from the moment it starts.
  const WEB_SPEED = 2.0
  function updateZipForce(ctx, dt) {
    if (!zip.active) return
    zip.t += dt
    if (zip.step >= 1) zip.webT += WEB_SPEED * dt
    if (zip.step === 0 && zip.t >= 0.2) {
      zip.step = 1; zip.t = 0; zip.webT = 0
      ctx.startGrapple(zip.point, !zip.mirror)
      ctx.mv.landTrigger = true
      ctx.fuser.forceRoll = true
      zip.tries++
    } else if (zip.step === 1 && zip.t >= 0.2) {
      zip.step = 2; zip.t = 0
      const F = ctx.fuser
      F.isFallingBack = false
      if (!F.isGrounded && F.isWallCrash) { ctx.stopWeb(); zip.active = false; return }
      if (F.State !== ctx.STATE.Air) { zip.active = false; return }
      const m = zip.zipJump ? 1.0 : 0.75
      const k = (F.TraversalSpeedNormalized * 0.5 + 1.0)
      const f = ctx.forward()
      const v = ctx.zipVelocity()
      ctx.mv.force.x = k * (f.x * ctor.airZipForce * m) * v
      ctx.mv.force.y = k * (ctor.airZipHeight) * v
      ctx.mv.force.z = k * (f.z * ctor.airZipForce * m) * v
      if (zip.zipJump) ctx.mv._gravity = ctor.airZipJumpForce
      F.TraversalSpeed += 2.5
      ctx.speedLines(1)
      ctx.pulse('Air Zip')
    } else if (zip.step === 2 && zip.webT >= 0.98) {
      zip.step = 3
      ctx.animator.crossFade('Null_Air', 0.1, { layer: 1 })
      ctx.stopWeb()
      ctx.speedLines(0)
    } else if (zip.step === 3 && !ctx.animator.isInTransition(1)) {
      ctx.stopWeb()
      ctx.fuser.fallTimer = 0
      zip.active = false
    }
  }
  function resetZipTries() { zip.tries = 0 }
  // FuserIK.swingIk (serialized on the controller): the hand-IK weight over
  // FuserSwing.swingIKLerp, and the component's settings (smooth 3, head ratios)
  const swingIkCurve = t => evalUnityCurve(data.swingIkCurve, clamp01(t))
  // FuserIK.swingIk is the style's HandIK curve once a swing has attached (FuserSwing
  // assigns it from the SwingAnimationData); Unity clamps an IK weight to [0, 1]
  const ikWeight = (mech, t) => Math.max(0, Math.min(1, evalUnityCurve(mech.swingIk || data.swingIkCurve, clamp01(t))))
  const ik = data.ik
  return { mech, K, evalHermite, evalUnityCurve, swingIkCurve, ik, startSwingMechanism, swingMechanism, finalForce, updateWallCrash, updateAirZip, updateZipForce, resetZipTries, zip,
           swingEndNatural, pickRandomStyle, pickSwingEnd, ikWeight, STYLE_DATA, BACK_DATA, ctor, maxSearchLength,
           swingPathCurve, swingAnimationCurve, swingSpeedCurve, parabola3D }
}
