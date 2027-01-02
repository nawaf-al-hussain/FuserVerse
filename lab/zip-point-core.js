// FuserZipToPoint — the zip-to-point move, ported from the decompile
// (code/ghidra_project/decompiled/FuserZipToPoint/*.c and the <ZipHand>d__25
// coroutine). The game's scene holds FuserZipPoints components (Vector3[] points on
// roof corners) that a camera SphereCast finds; the loaded city block (level1) has
// none — every one of the game's 2,853 sits in level2 — so the lab derives its
// points from the block's heightfield (RECREATION, labeled below).
//
// Frame order in FuserController::Update: UpdateZipPoint(input) → UpdateMechanism.
//
// FuserZipMove (the component beside the FuserZipPoints): MovePath[] with local
// A, B, WebAttach, UI points; Initialize() transforms them to world space
// relative to the zip point and sets Dir = normalize(B − A); PossiblePath(dir)
// picks the path whose Dir dots best with dir (above 0.5). When the aimed zip
// point has such a path in the camera's direction, UpdateZipPoint stores the
// path (B as _lastSavedPointB) and the arrival runs <ZipSpin>d__26 instead of
// the perch: the character spins to face the path while travelling from the
// point to B (t += dt × 0.9, rotation Lerp(ra, rb, t × 10)), then launches with
// force = forward × 15. The loaded city block has no FuserZipMove objects (all
// 55 are in level2), so the lab gives every derived point the 4-way pattern
// 50 of the game's 55 components use (lab-assets/zipmove.json; RECREATION of
// placement, the game's geometry). The ZipSpin state plays the ZipTank clip at
// 1.5× (the controller's motion).
import * as THREE from 'three'

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

// Fuser.state values this module drives
export const ZIP_STATE = { ZipPoint: 8, CornerIdle: 0x10 }

export function createZipToPoint({ data }) {
  // serialized on the controller's FuserZipToPoint (FuserController/37858.json)
  const ctor = {
    radius: data.radius, maxDistance: data.maxDistance, pointJumpForce: data.pointJumpForce,
    cornerIdleCooldown: data.cornerIdleCooldown, layerMask: data.layerMask,
  }
  // RECREATION: the game's FuserZipPoints colliders are designer-sized trigger
  // volumes around each corner; the lab gives every derived point this radius
  const TRIGGER_RADIUS = 4.0

  const st = {
    target: null,                 // the aimed point (Vector3) or null
    savedPos: V3(), savedPoint: V3(), savedYaw: 0,
    mover: 0, moverSpeed: 1, zipMove: false, pointLaunch: false,
    cornerTimer: 0, cooldownUntil: 0,
    hand: { active: false, step: 0, t: 0 },   // the ZipHand coroutine
    points: [],                   // the derived zip points
    movePath: null, pointB: V3(),  // CurrentActiveMovePath / _lastSavedPointB
    spin: { active: false, t: 0, ra: null, rb: null, wait: 0 },   // <ZipSpin>d__26
  }
  // the game's 4-way pattern (FuserZipMove level2): A→B 7.5 m along ±x / ±z, 5.5 m below the point
  const PATHS = (data.zipmove && data.zipmove.pattern) || [
    { A: [-3.5, -5.5, 0], B: [4, -5.5, 0], WebAttach: [-1.7, -5.35, 0], UI: [-1.7, -4.45, 0] },
    { A: [3.5, -5.5, 0], B: [-4, -5.5, 0], WebAttach: [1.7, -5.35, 0], UI: [1.7, -4.45, 0] },
    { A: [0, -5.5, 3.5], B: [0, -5.5, -4], WebAttach: [0, -5.35, 1.7], UI: [0, -4.45, 1.7] },
    { A: [0, -5.5, -3.5], B: [0, -5.5, 4], WebAttach: [0, -5.35, -1.7], UI: [0, -4.45, -1.7] },
  ]
  // FuserZipMove::PossiblePath(dir) — the path whose Dir dots best with dir, above 0.5
  function possiblePath(point, dir) {
    let best = null, bestDot = 0.5
    // the game's paths are placed by hand so B lies in open air past the corner;
    // the lab keeps only the directions that lead away from the point's building
    // (RECREATION of placement)
    const outward = point.center ? [(point.x - point.center[0]), (point.z - point.center[1])] : null
    const ol = outward ? Math.hypot(outward[0], outward[1]) || 1 : 1
    const candidates = PATHS.filter((p) => {
      // the game's paths end in open air past the corner; a path whose B would be inside
      // the lab's heightfield is not offered
      if (groundY && groundY(point.x + p.B[0], point.z + p.B[2]) + 0.6 > point.y + p.B[1]) return false
      if (!outward) return true
      const dx = p.B[0] - p.A[0], dz = p.B[2] - p.A[2], l = Math.hypot(dx, dz) || 1
      return (dx / l) * (outward[0] / ol) + (dz / l) * (outward[1] / ol) > 0.3
    })
    for (const p of (candidates.length ? candidates : PATHS)) {
      const d = V3(p.B[0] - p.A[0], p.B[1] - p.A[1], p.B[2] - p.A[2]).normalize()
      const dot = d.x * dir.x + d.y * dir.y + d.z * dir.z
      if (dot > bestDot) { bestDot = dot; best = p }
    }
    if (!best) return null
    return { A: V3(point.x + best.A[0], point.y + best.A[1], point.z + best.A[2]), B: V3(point.x + best.B[0], point.y + best.B[1], point.z + best.B[2]),
      WebAttach: V3(point.x + best.WebAttach[0], point.y + best.WebAttach[1], point.z + best.WebAttach[2]), UI: V3(point.x + best.UI[0], point.y + best.UI[1], point.z + best.UI[2]) }
  }

  // ---- Fuser.get_ZipPointAnimation ----
  function zipPointAnimation(F) {
    if (F.isFalling) return F.isFallingBack || F.State === 0x80 ? 'ZipFallBack' : 'ZipFall'
    return F.isGrounded ? 'ZipStand' : 'ZipAir'
  }

  // ---- FuserZipToPoint::StartZipPoint(point) ----
  function startZipPoint(ctx, point) {
    const F = ctx.fuser
    ctx.stopGlide()
    st.savedPos.copy(ctx.root)
    st.savedPoint.copy(point)
    // LookRotation(point - position) → euler (positive) → the yaw only
    const d = V3(point.x - ctx.root.x, 0, point.z - ctx.root.z)
    st.savedYaw = d.lengthSq() > 1e-8 ? Math.atan2(d.x, d.z) : ctx.yaw()
    const dist = V3(point.x - ctx.root.x, point.y - ctx.root.y, point.z - ctx.root.z).length()
    st.moverSpeed = Math.min(1.6, dist / 20.0)
    st.mover = 0
    st.zipMove = false
    st.pointLaunch = false
    st.cornerTimer = 0
    F.isFallingBack = false
    F.State = ZIP_STATE.ZipPoint
    ctx.resetZipTries()
    // StartCoroutine(ZipHand(ZipPointAnimation))
    st.hand.active = true; st.hand.step = 0; st.hand.t = 0
    st.hand.anim = zipPointAnimation(F)
    // the move path found for this point by UpdateZipPoint (recomputed here so a direct start works)
    st.movePath = possiblePath(point, ctx.camera().fwd)
    if (st.movePath) st.pointB.copy(st.movePath.B)
    st.spin.active = false; st.spin.wait = 0
  }

  // ---- <ZipHand>d__25::MoveNext: 0.1 s → web line; 0.3 s → the move starts ----
  function updateZipHand(ctx, dt) {
    const h = st.hand
    if (!h.active) return
    h.t += dt
    if (h.step === 0 && h.t >= 0.1) {
      h.step = 1; h.t = 0
      const local = ctx.localX(st.savedPoint)
      ctx.startGrapple(st.savedPoint, local > 0 ? 'right' : 'left')   // InverseTransformPoint(point).x decides the hand
      ctx.animator.setBool('SwingMirror', local > 0)
    } else if (h.step === 1 && h.t >= 0.3) {
      h.active = false
      ctx.stopWeb()
      st.zipMove = true
      ctx.speedLines(1)
      st.savedPos.copy(ctx.root)          // the move starts from where the character is now
      ctx.zeroForce()
      ctx.pulse('Zip Point')
    }
  }

  // ---- FuserZipToPoint::UpdateMechanism(dirX, dirZ, stickMag, jump) ----
  function updateMechanism(ctx, dirX, dirZ, stickMag, jump, dt) {
    const F = ctx.fuser
    if (F.State === ZIP_STATE.ZipPoint) {
      // rotation = Lerp(rotation, _lastSavedRotation, dt × 15)
      ctx.rotateTowards(st.savedYaw, dt * 15)
      if (!st.zipMove) return
      st.mover += (dt / st.moverSpeed) * 1.5
      if (st.mover <= 1.0) {
        const t = clamp01(st.mover)
        ctx.setPosition(
          st.savedPos.x + t * (st.savedPoint.x - st.savedPos.x),
          st.savedPos.y + t * (st.savedPoint.y - st.savedPos.y),
          st.savedPos.z + t * (st.savedPoint.z - st.savedPos.z))
        ctx.animator.set('Swing', st.mover)
        // _pointLaunch mirrors Fuser.isJumpingAnim past the half-way point; the game's
        // Jump sets that flag on the press, so the lab latches the press (the lab's
        // movement does not raise isJumpingAnim for a press in this state)
        if (st.mover > 0.5 && (F.isJumpingAnim || jump)) st.pointLaunch = true
        return
      }
      // arrived (the game's isZipSpin guard: once the spin owns the arrival, this
      // branch returns before anything else)
      if (st.spin.active || st.spin.wait > 0) return
      ctx.animator.set('Swing', 1)
      ctx.stopWeb()
      if (st.movePath) { startZipSpin(ctx); return }   // CurrentActiveMovePath → the zip spin
      ctx.speedLines(0)
      if (st.pointLaunch) {
        // the point launch: Air, _gravity = _pointJumpForce, force = forward × _pointJumpForce
        F.State = ctx.STATE.Air
        F.isPointLaunch = true
        ctx.animator.play('PointLaunch')
        ctx.setGravity(ctor.pointJumpForce)
        const f = ctx.forward()
        ctx.setForce(f.x * ctor.pointJumpForce, 0, f.z * ctor.pointJumpForce)
        ctx.forceLandRoll()
        ctx.pulse('Point Jump')
      } else {
        ctx.setPosition(st.savedPoint.x, st.savedPoint.y, st.savedPoint.z)
        ctx.animator.crossFade('CornerSit', 0.1, { layer: 1 })
        st.cornerTimer = 0
        F.State = ZIP_STATE.CornerIdle
        ctx.pulse('Zip To Crouch')
      }
      return
    }
    if (F.State === ZIP_STATE.CornerIdle) {
      // _CornerIdleTimer: counts while the stick is still, resets when it moves
      if (stickMag < 0.1) st.cornerTimer += dt
      else st.cornerTimer = 0
      if (st.cornerTimer >= ctor.cornerIdleCooldown && !ctx.animator.isInTransition(1)
          && !ctx.animator.isStatePlaying('CornerSitLoop', 1)) {
        ctx.animator.crossFade('CornerSitLoop', 0.4, { layer: 1 })
      }
      // the perch faces the camera's yaw
      ctx.rotateTowards(ctx.camYaw(), dt * 15)
      if (jump) {
        // CancleCrouch + the corner jump (RECREATION: the CornerJump launch
        // values live in a method outside the exported set; the point launch's
        // serialized force is used)
        ctx.animator.crossFade('CornerJump', 0.1, { layer: 1 })
        F.State = ctx.STATE.Air
        F.isPointLaunch = true
        ctx.setGravity(ctor.pointJumpForce)
        const f = ctx.forward()
        ctx.setForce(f.x * ctor.pointJumpForce, 0, f.z * ctor.pointJumpForce)
        ctx.forceLandRoll()
        return
      }
      if (stickMag >= 0.1) {
        // CancleCrouch: the player walks off the perch
        ctx.animator.crossFade('Null_Air', 0.1, { layer: 1 })
        F.State = ctx.STATE.Normal
      }
    }
  }

  // ---- <ZipSpin>d__26::MoveNext ----
  // start: _t = 0; ra = hips.rotation; rb = the yaw facing (B − point); the
  // camera ignores colliders; SpeedLines.Weight = 0.5; DynamicFOV.ClearAll.
  // each frame while _t < 1 and the spin animation is playing: hips.position =
  // Lerp(point, B, _t), hips.rotation = Lerp(ra, rb, clamp01(_t × 10)), _t += dt × 0.9.
  // end: State = Air; colliders count again; force = hips.forward × 15; wait 1 s.
  // (the game ends the spin when the ZipSpin state stops playing on layer 1)
  function startZipSpin(ctx) {
    const F = ctx.fuser
    const sp = st.spin
    sp.t = 0
    sp.ra = ctx.hipsQuaternion()
    const d = V3(st.pointB.x - st.savedPoint.x, 0, st.pointB.z - st.savedPoint.z)
    sp.rb = ctx.yawQuaternion(Math.atan2(d.x, d.z))
    sp.active = true
    F.isZipSpin = true
    ctx.beginZipSpin()
    ctx.setIgnoreColliders(true)
    ctx.speedLines(0.5)
    ctx.clearFovPulses()
    ctx.animator.crossFade('ZipSpin', 0.1, { layer: 1 })   // CrossFadeInFixedTime("ZipSpin", 0.1)
  }
  function updateZipSpin(ctx, dt) {
    const sp = st.spin
    if (!sp.active) return
    const F = ctx.fuser
    if (sp.wait > 0) { sp.wait -= dt; if (sp.wait <= 0) sp.active = false; return }
    if (sp.t >= 1.0 || !F.isZipSpin) {
      F.State = ctx.STATE.Air
      ctx.setIgnoreColliders(false)
      const f = ctx.hipsForward()
      ctx.setForce(f.x * 15, f.y * 15, f.z * 15)
      ctx.endZipSpin()
      sp.wait = 1.0
      ctx.pulse('Zip Spin Launch')
      return
    }
    const k = clamp01(sp.t)
    ctx.setPosition(
      st.savedPoint.x + (st.pointB.x - st.savedPoint.x) * k,
      st.savedPoint.y + (st.pointB.y - st.savedPoint.y) * k,
      st.savedPoint.z + (st.pointB.z - st.savedPoint.z) * k)
    ctx.slerpHips(sp.ra, sp.rb, clamp01(sp.t * 10))
    sp.t += dt * 0.9
  }

  // ---- FuserZipToPoint::UpdateZipPoint(input): the aim and the start ----
  // The game casts a sphere (Radius 1, MaxDistance 70, layerMask) from the camera,
  // reads FuserZipPoints off the hit, checks the line of sight (HitCapsule.
  // ForceCheck) and shows a crosshair; the input starts the zip. The lab aims with
  // the same geometry against its derived trigger volumes (RECREATION).
  function updateZipPoint(ctx, input) {
    const F = ctx.fuser
    if (F.State === ZIP_STATE.ZipPoint || F.State === ZIP_STATE.CornerIdle || F.State === ctx.STATE.WallCrawling) return
    const cam = ctx.camera()
    let best = null, bestD = Infinity
    for (const p of st.points) {
      const dx = p.x - cam.pos.x, dy = p.y - cam.pos.y, dz = p.z - cam.pos.z
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (dist > ctor.maxDistance) continue
      // distance from the camera ray
      const along = dx * cam.fwd.x + dy * cam.fwd.y + dz * cam.fwd.z
      if (along <= 0) continue
      const off = Math.sqrt(Math.max(0, dist * dist - along * along))
      if (off > TRIGGER_RADIUS) continue
      if (!ctx.lineOfSight(cam.pos, p)) continue
      if (along < bestD) { bestD = along; best = p }
    }
    st.target = best
    // GetComponent<FuserZipMove>().PossiblePath(camera.forward): a path in the camera's direction
    st.movePath = best ? possiblePath(best, cam.fwd) : null
    if (st.movePath) st.pointB.copy(st.movePath.B)
    ctx.setCrosshair(st.movePath ? st.movePath.UI : best)
    if (input && best && ctx.now() >= st.cooldownUntil) {
      st.cooldownUntil = ctx.now() + 0.5
      startZipPoint(ctx, best)
    }
  }

  // ---- the derived points (RECREATION) ----
  // Every roof corner of the block: cells of the heightfield that rise above the
  // street, grouped into buildings; the four corners of each building's top.
  function derivePoints(groundYAt, city, streetY) {
    const pts = []
    const nx = Math.floor(city.w / city.cell), nz = Math.floor(city.d / city.cell)
    const h = new Float32Array(nx * nz)
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) h[i * nz + j] = groundYAt(city.x0 + (i + 0.5) * city.cell, city.z0 + (j + 0.5) * city.cell)
    const seen = new Uint8Array(nx * nz)
    const isRoof = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && h[i * nz + j] > streetY + 5
    for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < nz; j0++) {
      const k0 = i0 * nz + j0
      if (seen[k0] || !isRoof(i0, j0)) continue
      // flood fill one building
      const stack = [[i0, j0]]; seen[k0] = 1
      let iMin = i0, iMax = i0, jMin = j0, jMax = j0, top = -Infinity
      const cells = []
      while (stack.length) {
        const [i, j] = stack.pop(); cells.push([i, j])
        iMin = Math.min(iMin, i); iMax = Math.max(iMax, i); jMin = Math.min(jMin, j); jMax = Math.max(jMax, j)
        top = Math.max(top, h[i * nz + j])
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const a = i + di, b = j + dj
          if (!isRoof(a, b) || seen[a * nz + b]) continue
          seen[a * nz + b] = 1; stack.push([a, b])
        }
      }
      if (cells.length < 4) continue
      // the corners of the top: the roof cells at the building's bounding extremes
      const at = (i, j) => ({ x: city.x0 + (i + 0.5) * city.cell, y: h[i * nz + j] + 0.9, z: city.z0 + (j + 0.5) * city.cell })
      const topCells = cells.filter(([i, j]) => h[i * nz + j] >= top - 0.01)
      if (!topCells.length) continue
      const ti = topCells.map((c) => c[0]), tj = topCells.map((c) => c[1])
      const a = Math.min(...ti), b = Math.max(...ti), c = Math.min(...tj), d = Math.max(...tj)
      const corners = [[a, c], [b, c], [a, d], [b, d]]
      const center = [(at(a, c).x + at(b, d).x) / 2, (at(a, c).z + at(b, d).z) / 2]
      for (const [i, j] of corners) {
        // snap to the nearest top cell when the bounding corner is a lower tier
        let best = null, bd = Infinity
        for (const [ci, cj] of topCells) { const dd = Math.abs(ci - i) + Math.abs(cj - j); if (dd < bd) { bd = dd; best = [ci, cj] } }
        const pt = V3(at(best[0], best[1]).x, at(best[0], best[1]).y, at(best[0], best[1]).z)
        pt.center = center
        pts.push(pt)
      }
    }
    return pts
  }

  function setPoints(points, groundYAt) { st.points = points; groundY = groundYAt || null }
  let groundY = null

  return { st, ctor, TRIGGER_RADIUS, PATHS, possiblePath, zipPointAnimation, startZipPoint, updateZipHand, updateMechanism, updateZipSpin, updateZipPoint, derivePoints, setPoints }
}
