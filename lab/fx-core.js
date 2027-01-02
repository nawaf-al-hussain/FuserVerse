// SpeedLines and WaterParticle — the game's traversal effects, ported from the
// decompile (SpideyReverseEng code/ghidra_project/decompiled/SpeedLines and
// …/WaterParticle, WaterManager) and driven by the game's own particle systems
// (lab-assets/particles.json + the textures beside it, exported by
// SpideyReverseEng scripts/export_particles.py from the WaterParticle prefab
// and the SpeedLines object in level2). The frame rules are the game's; the
// particle look uses the game's modules (sizes, lifetimes, emission, color /
// size curves, textures and the stock shaders they reference: Legacy
// Particles/Additive and Additive (Soft)). What is recreation: the renderer —
// three.js point sprites and flat quads stand in for Unity's billboard,
// stretched-billboard and horizontal-billboard renderers; the stretched speed
// lines are drawn as line segments; the jet cone's pointing (the prefab's own
// rotation is not in the dump) and the splash burst counts (not resolved).
// The shaders are the game's compiled programs (SpideyReverseEng
// assets/particles/shaders/*.programs.txt, the GLES3 segment of each blob):
//   Legacy Particles/Additive (Soft) — Foam, Splash (the jet): rgb = tex.rgb × vcol.rgb
//     × (tex.a × vcol.a), Blend One OneMinusSrcColor, ColorMask RGB (premultiplied
//     soft additive; the lab: premultipliedAlpha + CustomBlending One / OneMinusSrcColor)
//   Legacy Particles/Additive — SplashMaterial: rgb = (2 × vcol) × _TintColor × tex,
//     Blend SrcAlpha One, ColorMask RGB (_TintColor is white on the material)
import * as T from 'three'

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp01 = (a, b, t) => a + (b - a) * clamp01(t)
const lerp = (a, b, t) => a + (b - a) * t
const round = (v) => Math.round(v)   // Mathf.Round
const rnd = (a, b) => a + Math.random() * (b - a)

// Unity MinMaxCurve / MinMaxGradient evaluation for the exported modules
export function evalKeys(keys, t) {
  if (!keys || !keys.length) return 1
  if (t <= keys[0].time) return keys[0].value
  const last = keys[keys.length - 1]
  if (t >= last.time) return last.value
  for (let i = 1; i < keys.length; i++) {
    const k1 = keys[i]
    if (t <= k1.time) {
      const k0 = keys[i - 1], dt = k1.time - k0.time, u = (t - k0.time) / dt
      const u2 = u * u, u3 = u2 * u, m0 = (k0.outSlope || 0) * dt, m1 = (k1.inSlope || 0) * dt
      return (2 * u3 - 3 * u2 + 1) * k0.value + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * k1.value + (u3 - u2) * m1
    }
  }
  return last.value
}
// state 0 = scalar, 1 = curve × scalar, 3 = random between minScalar and scalar
function minMax(c) {
  if (!c) return 1
  if (c.state === 3) return rnd(c.minScalar ?? 0, c.scalar)
  if (c.state === 1) return (c.scalar ?? 1) * evalKeys(c.maxCurve, 0)
  return c.scalar ?? 1
}
const minMaxAt = (c, t) => (c.state === 1 ? (c.scalar ?? 1) * evalKeys(c.maxCurve, clamp01(t)) : c.state === 0 ? c.scalar : (c.minScalar + c.scalar) / 2)
function gradientAt(g, t) {
  if (!g || !g.maxGradient) return [1, 1, 1, 1]
  const gr = g.maxGradient
  const pick = (keys, f) => {
    if (!keys || !keys.length) return 1
    if (t <= keys[0].time) return f(keys[0])
    const last = keys[keys.length - 1]
    if (t >= last.time) return f(last)
    for (let i = 1; i < keys.length; i++) if (t <= keys[i].time) { const a = keys[i - 1], b = keys[i]; const u = (t - a.time) / (b.time - a.time); return lerp(f(a), f(b), u) }
    return f(last)
  }
  const col = pick(gr.colors, (k) => k.color)
  return [col[0], col[1], col[2], pick(gr.alphas, (k) => k.alpha)]
}

// ---- SpeedLines::Update (verbatim) ----
//   _currentWeight = Lerp(_currentWeight, Weight, dt × 7)
//   Weight = Lerp(Weight, 0, dt × 1.25)            (gameplay pushes Weight up)
//   vignette.alpha = _currentWeight; emission.rateOverTime = Round(_currentWeight × 200)
// The serialized system: 100 particles max, lifetime 0.2 s, speed 700 canvas
// units/s along a 35° cone, size 50, stretched × 12 (no material: Unity's
// default soft particle sprite), white, alpha 0 → 1 → 0 over the lifetime; the
// vignette is the 'Vignette' sprite (a white edge glow). The lab draws the
// streaks as line segments radiating from the view centre, alive count =
// min(100, round(w × 200 × 0.2)).
export function createSpeedLines({ camera, scene, stage, count = 160, vignetteUrl = null, data = null }) {
  const st = { weight: 0, current: 0 }
  const ps = data && data.systems && data.systems.speedlines
  const maxAlive = ps ? ps.maxParticles : 100, rate = ps ? ps.emission.rateOverTime.scalar : 200, life = ps ? ps.startLifetime.scalar : 0.2
  const pos = new Float32Array(count * 6)
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  const geoDark = new T.BufferGeometry(); geoDark.setAttribute('position', new T.BufferAttribute(pos, 3))
  const mat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: T.AdditiveBlending })
  const matDark = new T.LineBasicMaterial({ color: 0x0b0b12, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
  const lines = new T.LineSegments(geo, mat); lines.frustumCulled = false; lines.renderOrder = 10
  const linesDark = new T.LineSegments(geoDark, matDark); linesDark.frustumCulled = false; linesDark.renderOrder = 11
  const group = new T.Group(); group.add(lines); group.add(linesDark); camera.add(group)
  if (!camera.parent && scene) scene.add(camera)   // children of a camera only render when the camera is in the scene graph
  const wI = [], dI = []
  for (let j = 0; j < count; j += 2) { wI.push(2 * j, 2 * j + 1); if (j + 1 < count) dI.push(2 * (j + 1), 2 * (j + 1) + 1) }
  geo.setIndex(new T.BufferAttribute(new Uint16Array(wI), 1)); geoDark.setIndex(new T.BufferAttribute(new Uint16Array(dI), 1))
  const seeds = Array.from({ length: count }, () => ({ a: Math.random() * Math.PI * 2, r: Math.random(), speed: 0.9 + Math.random() * 0.6, len: 0.08 + Math.random() * 0.14 }))
  // the vignette: a CanvasGroup on the 'Vignette' image in the game; the same sprite as a DOM overlay here
  const vig = document.createElement('div')
  vig.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;background-repeat:no-repeat;background-position:center;background-size:100% 100%' + (vignetteUrl ? `;background-image:url(${vignetteUrl})` : ';background:radial-gradient(ellipse at center, rgba(255,255,255,0) 42%, rgba(255,255,255,0.8) 100%)')
  if (stage && stage.appendChild) { stage.style.position = stage.style.position || 'relative'; stage.appendChild(vig) }
  return {
    st,
    setWeight(v) { st.weight = v },
    addWeight(v) { st.weight += v },
    update(dt) {
      st.current = lerp01(st.current, st.weight, dt * 7)
      st.weight = lerp01(st.weight, 0, dt * 1.25)
      const emission = round(st.current * rate)
      const alive = Math.min(maxAlive, Math.round(emission * life))
      const visible = Math.min(count, Math.round(count * alive / maxAlive))
      const hh = Math.tan((camera.fov * Math.PI / 180) / 2), hw = hh * (camera.aspect || 1)
      for (let i = 0; i < count; i++) {
        const s = seeds[i], k = i * 6
        if (i >= visible) { pos[k] = pos[k + 1] = pos[k + 2] = pos[k + 3] = pos[k + 4] = pos[k + 5] = 0; continue }
        s.r += dt * s.speed * (0.4 + st.current)
        if (s.r > 1.15) { s.r = 0.12 + Math.random() * 0.1; s.a = Math.random() * Math.PI * 2 }
        const ca = Math.cos(s.a), sa = Math.sin(s.a)
        const r0 = s.r, r1 = s.r + s.len * (0.3 + st.current)
        pos[k] = ca * r0 * hw; pos[k + 1] = sa * r0 * hh; pos[k + 2] = -1
        pos[k + 3] = ca * r1 * hw; pos[k + 4] = sa * r1 * hh; pos[k + 5] = -1
      }
      geo.attributes.position.needsUpdate = true; geoDark.attributes.position.needsUpdate = true
      mat.opacity = Math.min(1, st.current * 1.2); matDark.opacity = Math.min(0.7, st.current * 0.7)
      lines.visible = linesDark.visible = visible > 0
      vig.style.opacity = st.current.toFixed(3)
    },
    floorWeight(v) { if (v > st.weight) st.weight = v },
    dispose() { camera.remove(group); geo.dispose(); geoDark.dispose(); mat.dispose(); matDark.dispose(); vig.remove() },
  }
}

// ---- audio (WebAudio; the clips are the game's, SpideyReverseEng assets/audio) ----
export async function createSfx(urls) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)()
  const buffers = {}
  await Promise.all(Object.entries(urls).map(async ([k, u]) => {
    try { const b = await (await fetch(u)).arrayBuffer(); buffers[k] = await ctx.decodeAudioData(b) }
    catch (e) { console.warn('sfx clip failed', k, e) }
  }))
  function loop(name, { volume = 1, pitch = 1 } = {}) {
    const src = ctx.createBufferSource(); const g = ctx.createGain()
    src.buffer = buffers[name]; src.loop = true; src.playbackRate.value = pitch; g.gain.value = volume
    src.connect(g).connect(ctx.destination); src.start()
    return { src, g, stop() { try { src.stop() } catch (e) { /* already stopped */ } } }
  }
  function oneshot(name, { volume = 1, pitch = 1 } = {}) {
    if (!buffers[name]) return
    const s = loop(name, { volume, pitch }); s.src.loop = false; s.src.onended = () => s.g.disconnect()
  }
  return { ctx, buffers, loop, oneshot, resume() { if (ctx.state === 'suspended') ctx.resume() } }
}

// ---- a point-sprite pool standing in for one Unity ParticleSystem ----
// Per-point colour is vec4 (rgb × the shader's colour term, alpha for the blend).
// soft = Additive (Soft): rgb × alpha premultiplied, Blend One OneMinusSrcColor;
// otherwise Additive: Blend SrcAlpha One with the shader's 2 × colour term
const SOFT = { premultipliedAlpha: true, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcColorFactor }
function createPointPool(scene, { texture, max, soft = false, colorScale = 1 }) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(max * 3), 3))
  g.setAttribute('color', new T.BufferAttribute(new Float32Array(max * 4), 4))
  const m = new T.PointsMaterial({ map: texture || null, size: 1, sizeAttenuation: true, transparent: true, depthWrite: false, vertexColors: true, color: 0xffffff, ...(soft ? SOFT : { blending: T.AdditiveBlending }) })
  const p = new T.Points(g, m); p.frustumCulled = false; p.visible = false; scene.add(p)
  return { p, g, m, max, scale: colorScale, age: new Float32Array(max).fill(-1), life: new Float32Array(max), size: new Float32Array(max), vel: Array.from({ length: max }, () => new T.Vector3()), head: 0, base: new Float32Array(max) }
}
function stepPool(pool, dt, sys, emitterDelta) {
  const a = pool.g.attributes.position.array, c = pool.g.attributes.color.array
  const sizeCurve = sys.sizeOverLifetime && sys.sizeOverLifetime.enabled ? sys.sizeOverLifetime.curve : null
  const grad = sys.colorOverLifetime && sys.colorOverLifetime.enabled ? sys.colorOverLifetime.gradient : null
  const sc = sys.startColor.maxColor || [1, 1, 1, 1]
  let any = false, n = 0, s = 0
  for (let i = 0; i < pool.max; i++) {
    if (pool.age[i] < 0) { a[i * 3 + 1] = -1e4; c[i * 4 + 3] = 0; continue }
    any = true
    pool.age[i] += dt
    const u = pool.age[i] / pool.life[i]
    if (u >= 1) { pool.age[i] = -1; a[i * 3 + 1] = -1e4; c[i * 4 + 3] = 0; continue }
    const v = pool.vel[i]
    v.y -= 9.81 * (sys.gravity.scalar || 0) * dt
    a[i * 3] += v.x * dt + (emitterDelta ? emitterDelta.x : 0)
    a[i * 3 + 1] += v.y * dt + (emitterDelta ? emitterDelta.y : 0)
    a[i * 3 + 2] += v.z * dt + (emitterDelta ? emitterDelta.z : 0)
    const col = grad ? gradientAt(grad, u) : [1, 1, 1, 1]
    // four components: rgb (× the shader's colour term) and the alpha the blend multiplies by
    c[i * 4] = sc[0] * col[0] * pool.scale; c[i * 4 + 1] = sc[1] * col[1] * pool.scale; c[i * 4 + 2] = sc[2] * col[2] * pool.scale; c[i * 4 + 3] = sc[3] * col[3]
    pool.size[i] = pool.base[i] * (sizeCurve ? minMaxAt(sizeCurve, u) : 1)
    n++; s += pool.size[i]
  }
  pool.g.attributes.position.needsUpdate = true; pool.g.attributes.color.needsUpdate = true
  // PointsMaterial has one size for all points: the mean of the living sizes
  pool.m.size = n ? s / n : 1
  pool.p.visible = any
  return any
}
function emitPoint(pool, sys, pos, dir, spreadDeg) {
  const i = pool.head; pool.head = (pool.head + 1) % pool.max
  const a = pool.g.attributes.position.array
  a[i * 3] = pos.x; a[i * 3 + 1] = pos.y; a[i * 3 + 2] = pos.z
  pool.age[i] = 0; pool.life[i] = minMax(sys.startLifetime); pool.base[i] = minMax(sys.startSize)
  const sp = minMax(sys.startSpeed), ang = Math.random() * Math.PI * 2, cone = (spreadDeg * Math.PI / 180) * Math.sqrt(Math.random())
  const d = dir.clone().normalize(), up = Math.abs(d.y) < 0.99 ? new T.Vector3(0, 1, 0) : new T.Vector3(1, 0, 0)
  const t1 = new T.Vector3().crossVectors(d, up).normalize(), t2 = new T.Vector3().crossVectors(d, t1)
  pool.vel[i].copy(d).multiplyScalar(Math.cos(cone)).addScaledVector(t1, Math.sin(cone) * Math.cos(ang)).addScaledVector(t2, Math.sin(cone) * Math.sin(ang)).multiplyScalar(sp)
}

// ---- WaterParticle (ported on the prefab's systems) ----
//   SetParticle(true):  _Foam.Clear + Play; audioSource.pitch = Random(0.9, 1.1); audioSource.Play()
//   SetParticle(false): _Foam.Stop()
//   SetJetParticle(true):  _JetFoam.Clear + Play; audioSource.volume = _initalSprayVolume; Play()
//   SetJetParticle(false): _JetFoam.Stop; _sprayFade = true — FixedUpdate fades the volume to 0
//   The splash is the _WaterSplash event's system (3 bursts, non-looping).
//   Which clip sits in which AudioSource is inferred from the clip names (AudioSource
//   components are not in the dump): Waterlapping = the foam loop while in water,
//   WaterSpray = the jet loop while surfing, WaterDive = the entry splash.
export function createWaterFX({ scene, sfx, data, textures = {}, particleOffset = 0.15, sprayVolume = 0.6 }) {
  const st = { inWater: false, jet: false, sprayFade: false, volume: 0 }
  // the audio handle may be absent or not ready yet (the lab creates it on the first user gesture)
  const audio = () => (sfx && (sfx.sfxReady === undefined || sfx.sfxReady)) ? sfx : null
  const sys = data.systems
  const foamSys = sys['water-foam'], jetSys = sys['water-jet'], splashSys = sys['water-splash']
  // foam: horizontal billboards (render mode 2) — flat quads lying on the water, one material each
  const foamGeo = new T.PlaneGeometry(1, 1)
  const foam = Array.from({ length: Math.min(foamSys.maxParticles, 32) }, () => {
    const m = new T.MeshBasicMaterial({ map: textures.foam || null, transparent: true, opacity: 0, depthWrite: false, premultipliedAlpha: true, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, color: 0xffffff })
    const mesh = new T.Mesh(foamGeo, m); mesh.rotation.x = -Math.PI / 2; mesh.visible = false; scene.add(mesh)
    return { mesh, m, age: -1, life: 1, size: 1, yaw: 0 }
  })
  const jet = createPointPool(scene, { texture: textures.jet, max: jetSys.maxParticles, soft: true })
  const splash = createPointPool(scene, { texture: textures.splash, max: splashSys.maxParticles, colorScale: 2 })
  let foamSrc = null, jetSrc = null
  const pos = new T.Vector3(), vel = new T.Vector3(), lastPos = new T.Vector3()
  let acc = 0, accJet = 0, foamHead = 0
  const sizeCurve = foamSys.sizeOverLifetime.enabled ? foamSys.sizeOverLifetime.curve : null
  const foamAlpha = (foamSys.startColor.maxColor || [1, 1, 1, 1])[3]
  const emitFoam = (p) => {
    const f = foam[foamHead]; foamHead = (foamHead + 1) % foam.length
    f.age = 0; f.life = minMax(foamSys.startLifetime); f.size = minMax(foamSys.startSize); f.yaw = minMax(foamSys.startRotation)
    f.mesh.position.set(p.x, p.y, p.z); f.mesh.rotation.z = f.yaw; f.mesh.visible = true
  }
  const runSplash = (p) => {
    // bursts at 0 / 0.05 / 0.1 s (counts unresolved; 15 particles in all, the system's maximum)
    splash.age.fill(-1); splash.head = 0
    for (let i = 0; i < 15; i++) emitPoint(splash, splashSys, p, new T.Vector3(0, 1, 0), splashSys.shape.angle)
    splash.p.visible = true
  }
  return {
    st,
    updatePosition(p, v) { pos.copy(p); if (v) vel.copy(v) },
    debug() { const alive = (pool) => pool.age.filter((a) => a >= 0).length; return { foam: foam.filter((f) => f.age >= 0).length, jet: alive(jet), splash: alive(splash) } },
    setParticle(on) {
      if (on === st.inWater) return
      st.inWater = on
      if (on) {
        for (const f of foam) { f.age = -1; f.mesh.visible = false }
        runSplash(pos)   // the _WaterSplash event fires on entry
        const a = audio(); if (a) { a.oneshot('WaterDive', { volume: 0.9 }); foamSrc = a.loop('Waterlapping', { volume: 0.8, pitch: 0.9 + Math.random() * 0.2 }) }
      } else {
        if (foamSrc) { foamSrc.stop(); foamSrc = null }
        if (jetSrc) { jetSrc.stop(); jetSrc = null }
        st.jet = false; st.sprayFade = false
      }
    },
    setJetParticle(on) {
      if (on === st.jet) return
      st.jet = on
      if (on) {
        jet.age.fill(-1); jet.p.visible = true
        st.volume = sprayVolume; st.sprayFade = false
        const a = audio(); if (a && !jetSrc) jetSrc = a.loop('WaterSpray', { volume: st.volume })
        if (jetSrc) jetSrc.g.gain.value = st.volume
      } else {
        st.sprayFade = true
      }
    },
    fixedUpdate(fdt) {
      if (!st.sprayFade) return
      st.volume = Math.max(0, st.volume - fdt * 0.5)   // RECREATION of the fade rate (the jumptable was not recovered)
      if (jetSrc) jetSrc.g.gain.value = st.volume
      if (st.volume <= 0) { if (jetSrc) { jetSrc.stop(); jetSrc = null } st.sprayFade = false }
    },
    update(dt, speed = 0) {
      const moved = lastPos.lengthSq() > 0 ? pos.distanceTo(lastPos) : 0
      const delta = new T.Vector3().subVectors(pos, lastPos)
      lastPos.copy(pos)
      if (st.inWater) {
        // emission: rateOverTime 2/s + rateOverDistance 1/m, world space
        acc += dt * foamSys.emission.rateOverTime.scalar + moved * foamSys.emission.rateOverDistance.scalar
        while (acc >= 1) { acc -= 1; emitFoam(pos) }
        for (const f of foam) {
          if (f.age < 0) continue
          f.age += dt
          const u = f.age / f.life
          if (u >= 1) { f.age = -1; f.mesh.visible = false; continue }
          const s = f.size * (sizeCurve ? minMaxAt(sizeCurve, u) : 1)
          f.mesh.scale.set(s, s, 1)
          f.m.opacity = foamAlpha * gradientAt(foamSys.colorOverLifetime.gradient, u)[3]
        }
      }
      if (st.jet) {
        // emission 20/s in a 10° cone; the spray is thrown back and up (RECREATION of the prefab's orientation)
        accJet += dt * jetSys.emission.rateOverTime.scalar
        const back = new T.Vector3(-vel.x, 1.2, -vel.z)
        while (accJet >= 1) { accJet -= 1; emitPoint(jet, jetSys, pos, back, jetSys.shape.angle) }
      }
      stepPool(jet, dt, jetSys, st.jet ? delta : null)   // local space: the living spray rides the emitter
      stepPool(splash, dt, splashSys, null)
    },
  }
}
