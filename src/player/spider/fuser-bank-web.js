// The browser bank source for the FuserVerse loader (P1 runtime integration).
//
// Fetches a retarget bank GLB (the fv-48/fv-50 build artifacts) and parses it
// with the page's own THREE.GLTFLoader — the same loader the game decodes its
// packs with, so the bank's node graph, skin semantics and animation tracks
// are decoded exactly as the production pipeline decodes them. The parsed
// clips are converted into the FuserClipLoader's channel-map shape
// ({ banks: Map(name → {channels, duration}), joints }), so every validation
// the loader runs on a Node-read bank (hip world path presence, monotonic
// times, float-count checks, the CUBICSPLINE refusal) runs on a browser-read
// bank too — nothing is looser because the bytes came over the network.
//
// GLTFLoader decode specifics this relies on (checked against three r180):
//   - animation track names are '<bone>.quaternion' / '<bone>.position' —
//     the same names the loader builds tracks under;
//   - LINEAR samplers decode to flat [x,y,z(w)] keyframe values — exactly
//     what bankTrack() validates;
//   - CUBICSPLINE samplers keep the raw glTF [in-tangent, value, out-tangent]
//     layout and are marked with the GLTFCubicSpline interpolant factory flag
//     — the reader labels them CUBICSPLINE so the loader refuses them loudly
//     (banks ship adaptive-rate LINEAR tracks by construction).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

function trackInterp(track) {
  if (track.createInterpolant?.isInterpolantFactoryMethodGLTFCubicSpline) return 'CUBICSPLINE'
  return 'LINEAR'
}

// parse one GLB (ArrayBuffer or a typed-array view over one) into the loader's
// bank shape. A Node Buffer is a pooled VIEW — its byteOffset into its
// ArrayBuffer is not zero, so GLTFLoader's magic read would scan the wrong
// bytes ("Unsupported asset") — the view is copied to a true ArrayBuffer first.
export function parseBank(buffer) {
  const bytes = buffer instanceof ArrayBuffer ? buffer
    : ArrayBuffer.isView(buffer)
      ? buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
      : null
  if (!bytes) throw new Error('bank bytes must be an ArrayBuffer or a typed-array view')
  const loader = new GLTFLoader()
  return loader.parseAsync(bytes, '').then((gltf) => {
    const banks = new Map()
    for (const clip of gltf.animations ?? []) {
      const ch = {}
      let duration = 0
      for (const track of clip.tracks) {
        const dot = track.name.lastIndexOf('.')
        if (dot < 0) throw new Error(`bank track "${track.name}" is not a <bone>.<property> track`)
        const bone = track.name.slice(0, dot)
        const prop = track.name.slice(dot + 1)
        if (prop !== 'quaternion' && prop !== 'position') continue // skins/morphs ride their bones
        ch[bone] ??= {}
        ch[bone][prop === 'quaternion' ? 'rotation' : 'translation'] = {
          times: track.times,
          values: track.values,
          interp: trackInterp(track),
        }
        const last = track.times[track.times.length - 1]
        if (last > duration) duration = last
      }
      banks.set(clip.name, { channels: ch, duration })
    }
    // the bank's joint names + rest locals, from the parsed skin (the same
    // authority the page's own packs use). The hip's rest local is the
    // anchor the player layer rebases the body-height track with.
    let joints = []
    let nodeRests = null
    gltf.scene?.traverse((o) => {
      if (!o.isSkinnedMesh || joints.length) return
      joints = o.skeleton.bones.map((b) => b.name)
      nodeRests = Object.fromEntries(o.skeleton.bones.map((b) => [b.name, { x: b.position.x, y: b.position.y, z: b.position.z }]))
    })
    return { banks, joints, nodeRests }
  })
}

// async bankPath → parsed bank (the FuserClipLoader bankReader contract)
export function bankReaderFor(fetchImpl = (u) => fetch(u)) {
  return async (bankPath) => {
    const res = await fetchImpl(bankPath)
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${bankPath}`)
    const buffer = await res.arrayBuffer()
    if (buffer.byteLength < 12) throw new Error(`bank "${bankPath}" is empty (${buffer.byteLength} bytes)`)
    return parseBank(buffer)
  }
}
