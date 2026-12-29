// The SMU roster loading glue (fv-08) — FuserVerse layer.
//
// Turns a roster entry (assets/smu.json) into a playable figure: the package's
// DAE through the page's ColladaLoader with the v35 texture repair wired as a
// LoadingManager URL modifier, every texture image settled BEFORE the sanity
// pass inspects them (the viewer's proven ordering), then the rest capture and
// the measured height the retarget engine needs. Figures live in the fv-07
// rig cache: the byte cost is the caller's measurement, eviction is LRU among
// unpinned figures, and the disposer frees exactly what it frees.
import * as THREE from 'three'
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js'
import { captureRest, bboxSmart } from './smu-retarget.js'
import { smuTexResolver, smuTexSanity } from './smu-textures.js'
import { createRigCache } from './smu-cache.js'

// the manifest (name/dir/dae/files per package)
export async function loadRoster(url = 'assets/smu.json') {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return res.json()
}

// one figure: scene + rest map + height + texture stats. All the viewer's
// load ordering, none of its DOM.
export async function loadModel(entry) {
  const manager = new THREE.LoadingManager().setURLModifier(smuTexResolver(entry))
  const texDone = new Promise((res) => { manager.onLoad = () => res() })
  const col = await new ColladaLoader(manager).loadAsync(encodeURI(entry.dir + entry.dae))
  await texDone
  const root = col.scene
  root.updateMatrixWorld(true)
  const rest = captureRest(root)
  const bb = bboxSmart(root)
  const height = Math.max(bb.max.y - bb.min.y, 1e-6)
  const texStats = smuTexSanity(root)
  return { scene: root, rest, height, texStats, label: entry.name }
}

// the roster's figure cache: figures enter pinned, release unpins, LRU-unpinned
// eviction frees under the byte/rig budgets. The disposer walks the scene and
// returns what it freed (geometries + material textures), counted honestly.
export function createRosterCache({ maxRigs = 3, maxBytes = 320 * 1048576 } = {}) {
  return createRigCache({
    maxRigs, maxBytes,
    dispose: (figure) => {
      let freed = 0
      figure.scene.traverse((o) => {
        if (o.geometry) { o.geometry.dispose(); freed++ }
        const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : [])
        for (const m of mats) {
          for (const slot of Object.keys(m)) {
            const v = m[slot]
            if (v && v.isTexture) { v.dispose(); freed++ }
          }
          m.dispose(); freed++
        }
      })
      return freed
    },
  })
}
