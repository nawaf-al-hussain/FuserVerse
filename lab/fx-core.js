// SpeedLines and WaterParticle — the game's traversal effects, ported from the
// decompile (SpideyReverseEng code/ghidra_project/decompiled/SpeedLines and
// …/WaterParticle). The frame rules are the game's; the looks are recreations:
// the particle prefabs, the speed-line shader and the vignette sprite are not
// extracted, so the lab draws its own streaks / spray / edge shading with the
// game's numbers driving how much of them shows.
import * as T from 'three'

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp01 = (a, b, t) => a + (b - a) * clamp01(t)
const round = (v) => Math.round(v)   // Mathf.Round (banker's rounding at .5 is irrelevant here)

// ---- SpeedLines::Update (verbatim) ----
//   _currentWeight = Lerp(_currentWeight, Weight, dt × 7)
//   Weight = Lerp(Weight, 0, dt × 1.25)            (gameplay pushes Weight up)
//   vignette.alpha = _currentWeight; emission.rateOverTime = Round(_currentWeight × 200)
//   particleSystem.transform.Rotate(_rotationAxis × 10, dt)
// Gameplay hooks write Weight (zip start → 1, zip arrival → 0, the zip spin → 0.5).
export function createSpeedLines({ camera, stage, count = 160 }) {
  const st = { weight: 0, current: 0 }
  // the streaks: line segments in camera space, radiating from the view center
  // two passes so the streaks read on any background: half additive white,
  // half solid dark (the game's shader is not extracted)
  const pos = new Float32Array(count * 6)
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3))
  const geoDark = new T.BufferGeometry(); geoDark.setAttribute('position', new T.BufferAttribute(pos, 3))
  const mat = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: T.AdditiveBlending })
  const matDark = new T.LineBasicMaterial({ color: 0x0b0b12, transparent: true, opacity: 0, depthTest: false, depthWrite: false })
  const lines = new T.LineSegments(geo, mat); lines.frustumCulled = false; lines.renderOrder = 10
  const linesDark = new T.LineSegments(geoDark, matDark); linesDark.frustumCulled = false; linesDark.renderOrder = 11
  const group = new T.Group(); group.add(lines); group.add(linesDark); camera.add(group)
  const wI = [], dI = []
  for (let j = 0; j < count; j += 2) { wI.push(2 * j, 2 * j + 1); if (j + 1 < count) dI.push(2 * (j + 1), 2 * (j + 1) + 1) }
  const whiteIdx = new T.BufferAttribute(new Uint16Array(wI), 1), darkIdx = new T.BufferAttribute(new Uint16Array(dI), 1)
  geo.setIndex(whiteIdx); geoDark.setIndex(darkIdx)
  const seeds = Array.from({ length: count }, (_, i) => ({ a: Math.random() * Math.PI * 2, r: Math.random(), speed: 0.9 + Math.random() * 0.6, len: 0.08 + Math.random() * 0.14 }))
  // the vignette: a CanvasGroup in the game; a DOM overlay here
  const vig = document.createElement('div')
  vig.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, rgba(0,0,0,0.75) 100%)'
  if (stage && stage.appendChild) { stage.style.position = stage.style.position || 'relative'; stage.appendChild(vig) }
  let spin = 0
  return {
    st,
    setWeight(v) { st.weight = v },
    addWeight(v) { st.weight += v },
    // SpeedLines::Update
    update(dt) {
      st.current = lerp01(st.current, st.weight, dt * 7)
      st.weight = lerp01(st.weight, 0, dt * 1.25)
      const rate = round(st.current * 200)
      const visible = Math.min(count, Math.floor(count * rate / 200))
      // camera-space placement at unit depth
      const hh = Math.tan((camera.fov * Math.PI / 180) / 2), hw = hh * (camera.aspect || 1)
      const rot = spin * 0.0   // RECREATION: the game's axis is unresolved; the lab keeps the streaks fixed
      for (let i = 0; i < count; i++) {
        const s = seeds[i], k = i * 6
        if (i >= visible) { pos[k] = pos[k + 1] = pos[k + 2] = pos[k + 3] = pos[k + 4] = pos[k + 5] = 0; continue }
        s.r += dt * s.speed * (0.4 + st.current)
        if (s.r > 1.15) { s.r = 0.12 + Math.random() * 0.1; s.a = Math.random() * Math.PI * 2 }
        const ca = Math.cos(s.a + rot), sa = Math.sin(s.a + rot)
        const r0 = s.r, r1 = s.r + s.len * (0.3 + st.current)
        pos[k] = ca * r0 * hw; pos[k + 1] = sa * r0 * hh; pos[k + 2] = -1
        pos[k + 3] = ca * r1 * hw; pos[k + 4] = sa * r1 * hh; pos[k + 5] = -1
      }
      geo.attributes.position.needsUpdate = true; geoDark.attributes.position.needsUpdate = true
      mat.opacity = Math.min(1, st.current * 1.2); matDark.opacity = Math.min(0.7, st.current * 0.7)
      lines.visible = linesDark.visible = visible > 0
      vig.style.opacity = st.current.toFixed(3)
    },
    // the lab's per-frame falling hook (|gravity| × 0.03 while falling) is a floor, not an add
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

// ---- WaterParticle (ported; the particle looks are RECREATION) ----
//   SetParticle(true):  Foam.Clear + Play; audioSource.pitch = Random(0.9, 1.1); audioSource.Play()
//   SetParticle(false): Foam.Stop
//   SetJetParticle(true):  JetFoam.Clear + Play; audioSource.volume = _initalSprayVolume; Play
//   SetJetParticle(false): JetFoam.Stop; _sprayFade = true → FixedUpdate fades the
//   volume to 0, then stops the source
//   UpdatePosition(p): the whole effect sits at p (WaterManager: feet + particleOffset 0.15)
// Which clip sits in which AudioSource is not in the dump (built-in components
// are not exported); the lab infers it from the clip names: Waterlapping = the
// foam loop while in water, WaterSpray = the jet-foam loop while surfing,
// WaterDive = the entry splash (the _WaterSplash event).
export function createWaterFX({ scene, sfx, clipUrls, particleOffset = 0.15, sprayVolume = 0.6 }) {
  const st = { inWater: false, jet: false, sprayFade: false, volume: 0 }
  const mk = (n, size, color) => {
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3))
    const m = new T.PointsMaterial({ color, size, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true })
    const p = new T.Points(g, m); p.frustumCulled = false; p.visible = false; scene.add(p)
    return { p, n, life: new Float32Array(n), vel: Array.from({ length: n }, () => new T.Vector3()), head: 0 }
  }
  // tinted so the spray reads against the white water and the grey facades (the game's particles are textured sprites)
  const foam = mk(320, 0.55, 0x8fd0ff), jet = mk(320, 0.42, 0xbfe6ff)
  let foamSrc = null, jetSrc = null
  const emit = (sys, origin, dir, spread, speed) => {
    const i = sys.head; sys.head = (sys.head + 1) % sys.n
    const a = sys.p.geometry.attributes.position.array
    a[i * 3] = origin.x; a[i * 3 + 1] = origin.y; a[i * 3 + 2] = origin.z
    sys.life[i] = 0.6 + Math.random() * 0.5
    sys.vel[i].set(dir.x + (Math.random() - 0.5) * spread, dir.y + Math.random() * spread, dir.z + (Math.random() - 0.5) * spread).multiplyScalar(speed * (0.6 + Math.random() * 0.8))
  }
  const step = (sys, dt) => {
    const a = sys.p.geometry.attributes.position.array
    for (let i = 0; i < sys.n; i++) {
      if (sys.life[i] <= 0) { a[i * 3 + 1] = -1e4; continue }
      sys.life[i] -= dt; sys.vel[i].y -= 9.8 * dt * 0.6
      a[i * 3] += sys.vel[i].x * dt; a[i * 3 + 1] += sys.vel[i].y * dt; a[i * 3 + 2] += sys.vel[i].z * dt
    }
    sys.p.geometry.attributes.position.needsUpdate = true
  }
  const pos = new T.Vector3(), vel = new T.Vector3()
  let acc = 0, accJet = 0
  return {
    st,
    updatePosition(p, v) { pos.copy(p); if (v) vel.copy(v) },
    setParticle(on) {
      if (on === st.inWater) return
      st.inWater = on
      if (on) {
        foam.life.fill(0); foam.p.visible = true
        // the entry splash (the _WaterSplash event's sound is inferred)
        if (sfx) { sfx.oneshot('WaterDive', { volume: 0.9 }); foamSrc = sfx.loop('Waterlapping', { volume: 0.8, pitch: 0.9 + Math.random() * 0.2 }) }
      } else {
        foam.p.visible = false
        if (foamSrc) { foamSrc.stop(); foamSrc = null }
        if (jetSrc) { jetSrc.stop(); jetSrc = null }
        st.jet = false; st.sprayFade = false
      }
    },
    setJetParticle(on) {
      if (on === st.jet) return
      st.jet = on
      if (on) {
        jet.life.fill(0); jet.p.visible = true
        st.volume = sprayVolume; st.sprayFade = false
        if (sfx && !jetSrc) jetSrc = sfx.loop('WaterSpray', { volume: st.volume })
        if (jetSrc) jetSrc.g.gain.value = st.volume
      } else {
        jet.p.visible = false
        st.sprayFade = true
      }
    },
    // FixedUpdate: the spray volume fades out after the jet stops
    fixedUpdate(fdt) {
      if (!st.sprayFade) return
      st.volume = Math.max(0, st.volume - fdt * 0.5)   // RECREATION of the fade rate (the jumptable was not recovered)
      if (jetSrc) jetSrc.g.gain.value = st.volume
      if (st.volume <= 0) { if (jetSrc) { jetSrc.stop(); jetSrc = null } st.sprayFade = false }
    },
    // RECREATION of the looks: a ring of foam at the water line while in water
    // (more at speed), a spray thrown back and up while surfing
    update(dt, speed = 0) {
      if (foam.p.visible) {
        acc += dt * (90 + Math.min(90, speed * 6))
        while (acc > 1) { acc -= 1; const a = Math.random() * Math.PI * 2; emit(foam, pos, new T.Vector3(Math.cos(a), 0.9, Math.sin(a)), 0.4, 1.2 + speed * 0.05) }
        step(foam, dt)
      }
      if (jet.p.visible) {
        accJet += dt * (120 + Math.min(100, speed * 8))
        while (accJet > 1) { accJet -= 1; emit(jet, pos, new T.Vector3(-vel.x * 0.1, 1.2, -vel.z * 0.1).normalize(), 0.5, 2.0 + speed * 0.08) }
        step(jet, dt)
      }
    },
  }
}
