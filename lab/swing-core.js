// The decompile-faithful Spider Fuser swing mechanic (fv-62) — VERBATIM lift
// from viewer/swing.html (the statement-for-statement port of the Ghidra
// decompile of Spider Fuser 2.05: StartSwingMechanism / per-frame
// SwingMechanism / Parabola3D / FinalForce / SwingEnd / PickRandomStyle /
// calibrateSpeedCurve). The provenance and every constant live in
// viewer/swing.html's own documentation; nothing here is re-derived.
// Exported as a factory so multiple mechanic instances can exist; the
// functions keep their decompile shape and take the shared state explicitly.
import * as THREE from 'three'

const V3 = (x=0,y=0,z=0)=>new THREE.Vector3(x,y,z)
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v))
const clamp01 = v=>clamp(v,0,1)
function normalize(v, fallback){ const l=v.length(); if (l<=K.eps) return fallback?fallback.clone():V3(); return v.clone().multiplyScalar(1/l) }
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
function quatToEulerYXZdeg(q){ // Unity ZXY-deg euler extraction (only yaw used here)
  const e = new THREE.Euler().setFromQuaternion(q, 'YXZ')
  return { x: THREE.MathUtils.radToDeg(e.x), y: THREE.MathUtils.radToDeg(e.y), z: THREE.MathUtils.radToDeg(e.z) }
}

const K = {
  rateBase: 1.25, rateK: -0.45,
  tDelta: 0.02,
  eps: 1e-5, deadzoneSq: 1e-10,
  steerYawK: Math.PI/180,
  turnK: 0.1,
  rollK: 45,
  speedBase: 0.9, speedK: 0.6,
  searchInc: 0.2,
  minDistSq: 1e-10,
  assistEnd: 0.2,
  fxThresh: 0.1,
  skillBase: 0.85, skillK: -0.05,
  graceCooldown: 0.4,
  arcK: 0.35,
  endDot: -0.35, endPhase: 0.35,
  endCdUp: 1.3, endCdAny: 0.7,
  ffMaxSpeed: 45, ffPhaseB: 0.1, ffVelK: 0.3,
  groundMargin: 5.0, softBlend: 1.0,
  groundOffset: 2.0,
  attachClear: 8.0,
  fallG: -15.0,
  reverseA: 0.55,
  ctor: { tetherLength: 5.0, maxSwingAngle: 45.0, swingSpeed: 5.0, swingGroundSafe: 2.0,
          groundSafeCastHeight: 4.0, airZipForce: 45.0, airZipHeight: 4.0, airZipJumpForce: 6.0 },
}
const STAGED = {
  maxSearchLength: 12.0,
  groundHitY: 0.0,
  fallCurve: [[0,1],[1,1]],
  pathCurve: [[0,0.15],[0.5,1],[1,0.15]],
  animCurve: [[0,0.05],[0.5,0.2],[1,0.35]],
}
function evalCurve(keys, t){
  if (t <= keys[0][0]) return keys[0][1]
  const last = keys[keys.length-1]
  if (t >= last[0]) return last[1]
  for (let i=1;i<keys.length;i++){
    if (t <= keys[i][0]){
      const [t0,v0]=keys[i-1], [t1,v1]=keys[i]
      return v0 + (v1-v0)*((t-t0)/(t1-t0))
    }
  }
  return last[1]
}
const swingPathCurve = t => evalCurve(STAGED.pathCurve, t)
const swingAnimationCurve = t => evalCurve(STAGED.animCurve, t)

/* Parabola3D — decompile-faithful */
function parabola3D(start, end, downIn, height, tIn, roadHeight, groundMargin, softBlend, out, pathCurveFn){
  const t = clamp01(tIn)
  const k = pathCurveFn(t)
  const d = normalize(downIn, V3())
  out = out || V3()
  out.copy(start).lerp(end, t).addScaledVector(d, k*height)
  const floor = roadHeight + groundMargin
  if (out.y < floor){
    const lift = floor - out.y
    out.y += lift * clamp01(lift/softBlend)
  }
  return out
}

/* PickRandomStyle — decompile port */
const STYLE_DATA = [
  {clip:'Swing1',  st:2, fb:0, playHand:1, swap:0, win:[0.4,1], ends:[['SwingEnd1',0,0],['SwingEnd3',0,0],['SwingEnd4',1,0],['SwingEnd5',1,0],['SwingEnd7',2,0],['SwingEnd8',2,0],['SwingEnd9',2,0],['SwingEnd10',2,0]]},
  {clip:'Swing2',  st:2, fb:0, playHand:1, swap:0, win:[0.4,1], ends:[['SwingEnd2',0,0],['SwingEnd3',0,0],['SwingEnd4',1,0],['SwingEnd6',0,0],['SwingEnd8',2,0],['SwingEnd9',2,0],['SwingEnd10',2,0],['SwingEnd11',0,0]]},
  {clip:'Swing3',  st:1, fb:0, playHand:1, swap:0, win:[0.4,1], ends:[['SwingEnd3',0,0],['SwingEnd4',1,0],['SwingEnd5',1,0],['SwingEnd6',0,0],['SwingEnd8',2,0],['SwingEnd9',2,0],['SwingEnd10',2,0],['SwingEnd11',0,0]]},
  {clip:'Swing4',  st:2, fb:0, playHand:1, swap:0, win:[0.4,1], ends:[['SwingEnd3',0,0],['SwingEnd5',1,0],['SwingEnd6',0,0],['SwingEnd8',2,0],['SwingEnd10',2,0],['SwingEnd11',0,0]]},
  {clip:'Swing5',  st:2, fb:0, playHand:1, swap:1, win:[0.65,1], ends:[['SwingEnd1',0,0],['SwingEnd4',1,0],['SwingEnd5',1,0],['SwingEnd7',2,0],['SwingEnd8',2,0],['SwingEnd9',2,0],['SwingEnd10',2,0]]},
  {clip:'Swing6',  st:1, fb:0, playHand:1, swap:0, win:[0,1], ends:[['SwingEnd5',1,0],['SwingEnd6',0,0],['SwingEnd7',2,0],['SwingEnd8',2,0],['SwingEnd9',2,0],['SwingEnd10',2,0],['SwingEnd11',0,0]]},
  {clip:'Swing7',  st:1, fb:0, playHand:1, swap:0, win:[0,1], ends:[['SwingEnd1',0,0],['SwingEnd3',0,0],['SwingEnd5',1,0],['SwingEnd6',0,0],['SwingEnd8',2,0],['SwingEnd9',2,1],['SwingEnd10',2,0]]},
  {clip:'Swing8',  st:1, fb:0, playHand:1, swap:0, win:[0,1], ends:[['SwingEnd4',0,0],['SwingEnd5',0,0],['SwingEnd9',2,0]]},
  {clip:'Swing9',  st:0, fb:0, playHand:0, swap:0, win:[0,1], ends:[['SwingEnd3',0,1],['SwingEnd4',1,0],['SwingEnd5',1,1],['SwingEnd8',2,1],['SwingEnd9',2,0],['SwingEnd10',2,1]]},
  {clip:'Swing10', st:0, fb:0, playHand:1, swap:0, win:[0,1], ends:[['SwingEnd1',0,0],['SwingEnd2',0,1],['SwingEnd3',0,1],['SwingEnd4',1,0],['SwingEnd5',1,1],['SwingEnd7',2,1],['SwingEnd8',2,1],['SwingEnd9',2,1],['SwingEnd10',2,1]]},
  {clip:'Swing11', st:1, fb:1, playHand:1, swap:0, win:[0,1], ends:[['SwingEnd2',0,1],['SwingEnd3',0,1],['SwingEnd4',1,0],['SwingEnd5',1,0],['SwingEnd6',0,0],['SwingEnd8',2,0],['SwingEnd9',2,1],['SwingEnd10',2,0],['SwingEnd11',0,1]]},
  {clip:'Swing12', st:2, fb:0, playHand:0, swap:0, win:[0,1], ends:[['SwingEnd1',0,0],['SwingEnd3',0,0],['SwingEnd4',1,0],['SwingEnd5',1,0],['SwingEnd8',2,0],['SwingEnd10',2,0],['SwingEnd11',0,0]]},
  {clip:'Swing13', st:1, fb:0, playHand:0, swap:0, win:[0,1], ends:[['SwingEnd2',0,1],['SwingEnd5',1,0],['SwingEnd9',2,0],['SwingEnd11',0,0]]},
  {clip:'Swing14', st:0, fb:0, playHand:1, swap:1, win:[0.33,1], ends:[['SwingEnd2',0,1],['SwingEnd3',0,1],['SwingEnd6',0,1],['SwingEnd7',2,0],['SwingEnd8',2,1],['SwingEnd10',2,0],['SwingEnd11',0,1]]},
  {clip:'Swing16', st:0, fb:0, playHand:1, swap:1, win:[0.4,1], ends:[['SwingEnd1',0,0],['SwingEnd3',0,0],['SwingEnd5',1,1],['SwingEnd6',0,1],['SwingEnd8',2,0],['SwingEnd9',2,1],['SwingEnd10',2,0]]},
]

export function createSwingMechanic({ hasClip }){
  // hasClip(name) → whether the served set plays the clip (the bank coverage)
  let speedCurveScale = 0.14
  const swingSpeedCurve = t => speedCurveScale * evalCurve([[0,1],[0.5,1.6],[1,0.8]], Math.max(0,Math.min(1,t)))
  const mech = {
    on:false, phase:0, tetherLen:0, castHeight:0, tetherPos:V3(), tetherFwd:V3(), tetherUp:V3(),
    subPos:V3(), subFwd:V3(), bankYaw:0, bankMin:0, bankMax:0, swingLerp:0, ikLerp:0,
    speedMult:0.9, swingFloat:0, rev:0, startNormal:2, speed:0, prevHand:V3(), rot:new THREE.Quaternion(),
    grip:'right', assist:0, phase0:0, graceEnd:0, fullEnd:0, cooldownUntil:0, anchored:false,
  }
  function startSwingMechanism(handPos, webPoint, mirror){
    mech.tetherPos.copy(webPoint)
    const toTether = V3().subVectors(webPoint, handPos)
    mech.tetherLen = toTether.length()
    const groundClear = Math.max(0, handPos.y)
    if (groundClear < K.attachClear) mech.tetherLen -= (K.attachClear - groundClear)
    const dir = normalize(toTether, V3(0,1,0))
    const dirProj = normalize(projectOnPlane(dir, V3(0,1,0)), V3(0,0,1))
    const q = lookRotation(dirProj, dir)
    const eul = quatToEulerYXZdeg(q)
    mech.tetherFwd.copy(dirProj)
    mech.tetherUp.copy(V3(0,1,0).applyQuaternion(fromEulerRad(0, eul.y*Math.PI/180, eul.z*Math.PI/180)))
    const yaw0 = eul.y
    mech.bankYaw = yaw0
    mech.bankMax = yaw0 + K.ctor.maxSwingAngle
    mech.bankMin = yaw0 - K.ctor.maxSwingAngle
    mech.castHeight = mech.tetherLen * K.arcK
    if (mech.assist > 0){
      const right = V3(1,0,0).applyQuaternion(q)
      const lateral = projectOnPlane(V3().subVectors(handPos, webPoint), V3(0,1,0)).dot(right)
      mech.subPos.copy(webPoint).addScaledVector(right, lateral)
      mech.subFwd.copy(mech.tetherFwd)
    }
    mech.phase = clamp(dir.dot(mech.tetherFwd), -1, 1)
    mech.phase0 = mech.phase
    mech.startNormal = -2
    mech.swingLerp = 0; mech.ikLerp = 0; mech.swingFloat = 0; mech.rev = 0
    mech.speed = 0; mech.fullEnd = 0; mech.graceEnd = 0
    mech.prevHand.copy(handPos)
    mech.grip = mirror ? 'right' : 'left'
    mech.on = true
  }
  function swingMechanism(handPos, rootVy, dt, inputDir, inputMag){
    const rate = K.rateBase + clamp01(mech.tetherLen / STAGED.maxSearchLength) * K.rateK
    const acc = rate * swingSpeedCurve(mech.swingFloat) * K.ctor.swingSpeed * dt * mech.speedMult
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
      down = V3().copy(mech.tetherUp).multiplyScalar(-1).lerp(V3(0,1,0), k)
    } else {
      down = V3().copy(mech.tetherUp).multiplyScalar(-1)
    }
    const groundRoad = STAGED.groundHitY + K.groundOffset
    const p1 = parabola3D(start, end, down, mech.tetherLen, t, groundRoad, K.groundMargin, K.softBlend, null, swingPathCurve)
    const p2 = parabola3D(start, end, down, mech.tetherLen, t + K.tDelta, groundRoad, K.groundMargin, K.softBlend, V3(), swingPathCurve)
    const dx = (p1.x - handPos.x) * mech.swingLerp
    const dz = (p1.z - handPos.z) * mech.swingLerp
    const dy = rootVy * dt + ((p1.y - handPos.y) - rootVy * dt) * mech.swingLerp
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
  function swingEndNatural(camFwd, rootFwd, mirror){
    const dot = normalize(projectOnPlane(camFwd, V3(0,1,0)), V3(0,0,1))
              .dot(normalize(projectOnPlane(rootFwd, V3(0,1,0)), V3(0,0,1)))
    const ph = mech.swingFloat
    if (dot >= K.endDot){
      if (ph < K.endPhase) return mirror ? 'SwingCutL' : 'SwingCutR'
      if (ph < 0.75) return 'SwingFail'
      return 'SwingFailMid'
    }
    return ph < 0 ? 'SwingFailBack' : 'SwingFailMid'
  }
  let backPool = []
  function pickRandomStyle(falling, isFallingBack, curName){
    const playable = e => !!hasClip(e[0])
    if (isFallingBack){
      if (!backPool.length) backPool = STYLE_DATA.map(e=>e.clip).filter(c=>hasClip(c))
      if (backPool.length){
        const i = Math.floor(Math.random()*backPool.length)
        return { entry: STYLE_DATA.find(e=>e.clip===backPool[i]), name: backPool[i], suffixMode:'back' }
      }
    }
    const wantTier = falling ? [1,2] : [0,2]
    const suffix = falling ? '_Fall' : ''
    const pool = STYLE_DATA.filter(e => wantTier.includes(e.st) && e.clip !== curName)
    for (let tries=0; tries<32; tries++){
      const e = pool[Math.floor(Math.random()*pool.length)] || STYLE_DATA.find(e=>wantTier.includes(e.st))
      if (!e) break
      const name = (e.st === 2 ? e.clip + suffix : e.clip)
      if (hasClip(name)) return { entry: e, name, suffixMode: falling?'fall':'air' }
    }
    const e = STYLE_DATA.find(x=>hasClip(x.clip))
    return { entry: e, name: e.clip, suffixMode: 'fallback' }
  }
  /* speed-curve calibration: solve the scale so the decompile's auto-release
     threshold fires at the clip's authored duration (verbatim algorithm) */
  function calibrateSpeedCurve(entry, phase0, dur){
    const target = (K.skillBase + K.skillK*0)
    const tEnd = 0.5 - (0.85*(K.reverseA - (1-phase0)) + (1-phase0))
    const dPhase = Math.max(0.05, phase0 - Math.max(0, tEnd))
    void dPhase
    let scale = 0.14
    for(let iter=0; iter<40; iter++){
      speedCurveScale = scale
      let phase = phase0, t = 1 - 2*clamp(phase,-1,1), half = t*0.5
      const startN = half
      const denom = (K.reverseA - startN)
      const dt = 1/240
      let time = 0
      for(let i=0; i<Math.ceil(dur/dt)*3; i++){
        const rev = denom===0?1:clamp01((half - startN)/denom)
        if (rev >= target) break
        const sf = swingAnimationCurve(rev)
        const rate = K.rateBase + clamp01(3.0 / STAGED.maxSearchLength) * K.rateK
        phase = clamp(phase - rate * swingSpeedCurve(sf) * K.ctor.swingSpeed * dt * 0.9, -1, 1)
        const tt = 1 - 2*clamp(phase,-1,1)
        half = tt*0.5
        time += dt
        if (time > 12) break
      }
      const err = time - dur
      if (Math.abs(err) < 0.02) break
      scale *= clamp(1 + err/dur*0.5, 0.5, 2.0)
      if (scale < 0.005 || scale > 2.0) break
    }
    speedCurveScale = scale
    return scale
  }
  return { mech, K, STAGED, evalCurve, startSwingMechanism, swingMechanism, finalForce,
           swingEndNatural, pickRandomStyle, calibrateSpeedCurve, STYLE_DATA,
           get speedCurveScale(){ return speedCurveScale }, set speedCurveScale(v){ speedCurveScale = v },
           swingSpeedCurve, parabola3D }
}
