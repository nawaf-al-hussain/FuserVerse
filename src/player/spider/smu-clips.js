// The canonical clip source for the SMU roster (fv-08) — FuserVerse layer.
//
// The SMU figures play the AUTHENTIC library through the viewer-proven
// retarget engine (smu-retarget.js): the engine consumes raw CANONICAL clips
// (the Fuser rig's own tracks — the "raw strategy" the loader cataloged) and
// retargets them onto the figure's rest. This module serves those raw clips:
//   - browser: the page's own GLTFLoader fetches the canonical GLB once
//     (49 MB, measured 183 ms parse in fv-50 §7) and indexes its animations;
//   - node (tests): the same GLTFLoader on a texture-stripped read
//     (gltf-transform strips materials; GLTFLoader must not fetch images).
// Eligibility comes from the same catalog+census cross-check the bank loader
// uses (FuserClipLoader._index): an unknown or ineligible name refuses
// loudly — the roster can never play a camera-path or non-baked clip.
import { FuserClipLoader } from './fuser-clips.js'

export class CanonicalClipSource {
  constructor({ loader, clips }) {
    this.loader = loader        // the eligibility authority (catalog+census)
    this.clips = clips          // Map(name → THREE.AnimationClip), raw canonical
  }

  // browser: url → fetch + parse once, eligibility from data.json + census
  static async fromUrl({ url = 'assets/spiderman-animations.glb', catalogUrl = 'assets/data.json', censusUrl = 'assets/verify/fv47_census.json' } = {}) {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const catalog = await (await fetch(catalogUrl)).json()
    const census = await (await fetch(censusUrl)).json()
    const loader = new FuserClipLoader({ rawPath: url, catalog, census })
    const res = await new GLTFLoader().loadAsync(url)
    const clips = new Map(res.animations.map((c) => [c.name, c]))
    return new CanonicalClipSource({ loader, clips })
  }

  // node: the committed files, textures stripped for the parse
  static async fromDisk({ canonicalPath = 'assets/spiderman-animations.glb', catalogPath = 'assets/data.json', censusPath = 'assets/verify/fv47_census.json' } = {}) {
    // opaque specifiers — see fuser-clips.js's node(): @gltf-transform/core's
    // dist imports node:fs/node:path, so a bundler-visible reference drags a
    // __vite-browser-external stub into the browser build
    const gltfCore = '@gltf-transform' + '/core'
    const { NodeIO } = await import(/* @vite-ignore */ gltfCore)
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    // same stub-avoidance as fuser-clips.js's node(): the specifier is built
    // at runtime so the browser bundler never sees a 'node:' literal
    const nodeFs = 'node:' + 'fs'
    const fs = await import(/* @vite-ignore */ nodeFs)
    const loader = new FuserClipLoader({ rawPath: canonicalPath, catalog: JSON.parse(fs.readFileSync(catalogPath, 'utf8')), census: JSON.parse(fs.readFileSync(censusPath, 'utf8')) })
    const io = new NodeIO()
    const doc = await io.read(canonicalPath)
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) p.setMaterial(null)
    for (const mat of doc.getRoot().listMaterials()) mat.dispose()
    for (const tex of doc.getRoot().listTextures()) tex.dispose()
    const stripped = Buffer.from(await io.writeBinary(doc))
    const gltf = await new GLTFLoader().parseAsync(
      stripped.buffer.slice(stripped.byteOffset, stripped.byteOffset + stripped.byteLength), '')
    const clips = new Map(gltf.animations.map((c) => [c.name, c]))
    return new CanonicalClipSource({ loader, clips })
  }

  // eligibility for one clip — the same authority the bank loader applies
  eligibility(name) {
    return this.loader.eligibility(name)
  }

  // the raw canonical clip, eligibility enforced
  clip(name) {
    const elig = this.loader.eligibility(name)
    if (!elig.eligible) throw new Error(`clip "${name}" is not roster-eligible: ${elig.reason}`)
    const c = this.clips.get(name)
    if (!c) throw new Error(`the canonical GLB has no animation "${name}"`)
    return c
  }

  get size() { return this.clips.size }
}
