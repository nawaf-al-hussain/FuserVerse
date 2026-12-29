// The SMU texture pipeline (fv-06) — FuserVerse layer.
//
// VERBATIM PORT of the viewer's v35 texture repair (viewer/index.html:
// smuTexResolver + smuTexSanity), proven in the v35 deploy of the sibling
// SpideyReverseEng viewer. The game's SMU loading path uses the same two
// stages at load:
//   1. resolve — a LoadingManager.setURLModifier built from the roster
//      entry: Models Resource rips ship broken DAE image references
//      (absolute Windows paths, id-style names without extension or with
//      '.' → '_', 3ds Max duplicate suffixes); the resolver matches any
//      requested texture basename against the package's actual image files
//      (from smu.json files[]), case/punctuation-insensitive; unmatched
//      URLs pass through untouched.
//   2. sanity — after all images settle, a material whose map failed to
//      decode would render black: drop the broken map and lift a pure-black
//      diffuse to neutral gray, and count both.
// test/fv06-textures.test.mjs pins the matching table and the sanity pass.
const EXT = /\.(png|jpg|jpeg|tga|dds)$/;

function flatKey(s) {
  return s.replace(EXT, '').replace(/[^a-z0-9]/g, '');
}

export function smuTexResolver(entry) {
  const dir = entry.dir;
  const cands = (entry.files || []).map((f) => ({
    f,
    low: f.toLowerCase(),
    key: f.toLowerCase().replace(EXT, ''),
    flat: flatKey(f.toLowerCase()),
  }));
  return (u) => {
    try {
      const q = decodeURIComponent(u).replace(/\\/g, '/').split('/').pop().toLowerCase();
      const qn = q.replace(/_\d+$/, '');
      for (const c of cands) {
        if (c.low === q || c.low === qn || c.key === q || c.key === qn || c.flat === flatKey(q) || c.flat === flatKey(qn))
          return dir + encodeURI(c.f);
      }
    } catch (e) { /* a URL that cannot decode passes through untouched */ }
    return u;
  };
}

export function smuTexSanity(root) {
  let fixed = 0, broken = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.map && !m.map.image) {
        broken++; m.map = null; m.needsUpdate = true;
        if (m.color && m.color.r === 0 && m.color.g === 0 && m.color.b === 0) m.color.setHex(0x777777);
      } else if (m.map) fixed++;
    }
  });
  return { fixed, broken };
}
