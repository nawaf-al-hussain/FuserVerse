# Asset pipeline — how game data flows into FuserVerse

FuserVerse consumes two asset streams, both produced by the sibling reverse-
engineering project [SpideyReverseEng](https://github.com/nawaf-al-hussain/SpideyReverseEng)
(pipeline docs: its repo and `docs/SMU-INTEGRATION-FULL-PROCESS-V29-V32.md` on
its gh-pages tree). This repo is a **consumer**: it never re-extracts, never
hand-edits, and always copies byte-exact.

## Stream 1 — The animation library (native rig)

```text
Spider Fuser decrypted bundles (upstream pipeline, npm-based)
  └─▶ gltf-transform assembly ─▶ spiderman-animations.glb   (357 clips, a1407780)
                                 ▶ data.json                (per-clip catalog: duration, quality,
                                                             loop, layer/state, rootMotion class,
                                                             rootCurve/rootSource/rootNote)
```

- The GLB is the **single animation data source**. Its sha256[:8] (`a1407780`)
  doubles as the cache-buster tag.
- `data.json` numbers (357 clips, 344 playable, 325 extracted meshes / 93
  shipped) are checked by the sibling project's publish gate; FuserVerse treats
  them as read-only truth.

## Stream 2 — The SMU roster (100 characters)

```text
Spider-Man Unlimited model rips (The Models Resource packages)
  └─▶ stage_smu_models.py            ─▶ assets/smu_models/<Dir>/{<Name>.dae, textures…}
  └─▶ gen_smu_files_map.py           ─▶ smu.json (100 entries: name, category, dir,
                                                      dae, tex, kb, files[] = every image)
```

- Each package is a directory: one Collada DAE + one or more texture PNGs
  (124 texture files across 100 packages).
- `smu.json.files[]` lists every image in the package — this powers the runtime
  texture resolver (see below).

## The retarget (SMU rig → native clip skeleton)

Reference implementation: `viewer/utils/smu-retarget.js` (~565 lines, verified
100/100 rigs — skeleton pose error 0.00° on the v31 census; full-track binding
41/41 on 94 rigs, 31/41 on 5, 40/41 on 1). Algorithm summary:

1. **Frame conjugation** — the two rigs' rest poses face different world
   directions; compute each bone's rest frame delta and conjugate the source
   into the target's anatomical frame (fixes a measured 145.9° bind-pose
   orientation difference).
2. **Full-frame per-bone alignment** — per bone, swing the rest segment
   direction onto the conjugated source's segment direction, with an anatomical
   roll reference (torso chains, leg axis, shoulder line, finger lines) so the
   mesh follows source deformation without twist.
3. **Composed hips root-motion path** — RootT × humanScale drives the body.

In-game (Phase 2): the same algorithm runs at load/rest-pose-precompute time,
never hand-tuned per rig.

## Runtime texture repair (the black-model lesson)

Models-Resource rips contain broken DAE image references: absolute Windows
paths (`/C:/Users/.../textures/*.png`), id-style names without a real extension
(`lizard_D_png`), 3ds Max duplicate suffixes (`..._png_001`). A broken reference
404s → three.js incomplete texture → **the whole model renders black**. The fix
(v35, live on the sibling site since 2026-12-28):

- `smu.json.files[]` gives the candidate set per package.
- A `LoadingManager.setURLModifier` resolver matches any requested texture
  basename against the candidates (case/extension/id-style/duplicate-suffix
  tolerant) and rewrites broken URLs to the real files.
- A post-decode sanity pass (`smuTexSanity`) clears any map that still failed to
  decode and lifts pure-black diffuse to neutral gray, and the HUD/`__smu()`
  diagnostics expose `tex: {fixed, broken}`.

FuserVerse's in-game loader (Phase 2) must implement the same two protections.
`viewer/` already carries the repaired implementation.

## Copying protocol (upstream → FuserVerse)

1. Copy from the sibling project's verified tree (`work/ghpages` equivalent) or
   its live deployment — never from a scratch directory.
2. Verify bytes: GLB sha256 must be `a1407780…`; `data.json` clip count 357;
   `smu.json` 100 entries; `smu_models/` 100 DAEs + 124 textures, all files
   present (HEAD-check on the live tree when copying from there).
3. Record the copy in the task report (source tree, date, hashes, counts).
4. The viewer copy lives in `viewer/` with asset paths remapped (`./assets/` →
   `../assets/`, and the `smu.json` `dir` prefix `assets/` → `../` at load).
   This is the only sanctioned viewer modification; keep it documented here.

## QA harnesses

- **Static:** every referenced asset exists; catalogs parse; counts hold.
- **Browser (viewer):** load a model → textures decode (`tex.broken === 0`) →
  play a clip → animation time advances. The v35 harness pattern
  (`smu_tex_shots_v35.mjs` in the sibling project's scripts) is the template.
- **In-game (Phase 2+):** the foundation's browser test boots the real game;
  character work additionally runs the viewer harness for the touched rigs.

## What must never happen

- Hand-editing a DAE/GLB/texture to "fix" it in this repo.
- Re-exporting or re-saving assets through other tools (no Blender round-trips).
- Committing assets sourced from anywhere but the verified pipeline.
- Letting a "quick shader tweak" change the meaning of `data.json` fields.
