# Scope

What FuserVerse builds, in what order, and what it explicitly does not build.
The mission statement lives in [`PROJECT-GOAL.md`](PROJECT-GOAL.md); this file
turns it into a boundary that tasks can be judged against.

## In scope

### A. Asset foundation (Phase 0 — done at repo bootstrap)

- The Spider Fuser animation library: 357 clips in one GLB (`a1407780`),
  byte-exact from the SpideyReverseEng pipeline.
- The catalogs: `data.json` (clips, root-motion classification, durations),
  `smu.json` (100-model roster with file lists).
- The SMU roster: 100 characters (Collada + textures) under `assets/smu_models/`.
- Spider Fuser world props under `assets/models/` (highrises, trains, subway,
  piers, street props, player/fuser models) — reference material for later
  integration decisions.
- The asset QA viewer under `viewer/` (adapted SpideyReverseEng showcase: every
  clip on every SMU rig, texture repair included).

### B. Mechanics 1:1 (Phases 1–3)

- Bridge layer: serve the GLB's 357 clips through the foundation's
  `src/player/spider/` controller (today: 23 clips / 20 states from the TASM2
  pack) — extending the state machine to the Spider Fuser vocabulary with the
  foundation's contract intact.
- Retarget bridge: run every SMU rig through the proven retarget
  (frame conjugation + full-frame per-bone alignment) inside the game loop, at
  game budgets — the viewer's `smu-retarget.js` is the reference
  implementation.
- Movement-mechanic mapping per [`GAMEPLAY-SPEC.md`](GAMEPLAY-SPEC.md):
  locomotion (walk/jog/run/sprint variants), jumps and landings, the glide
  family, web swings (RootT-authored swing arcs), wall/zip operations, combat
  idles and attacks, emotes/poses.
- Tuning pass: stride pacing, crossfades, release/takeoff logic measured against
  the game's own clip semantics (RootT ordering, RM badges, per-clip notes).

### C. World integration (Phase 3–4)

- SMU characters as the player roster (selection UI following the foundation's
  wardrobe/person pattern).
- Spider Fuser props admitted into the city where they serve gameplay targets
  (collectibles, race markers) — governed by foundation island data rules.
- Lighting/finishing pass so imported characters read as native (suit shader
  approach of the foundation's spider player, extended to SMU texture sets).

### D. Deployment (Phase 4)

- Cloudflare Worker + static assets under the owner's account (`npm run deploy`).
- New D1 database for FuserVerse (names/leaderboards), never the sibling
  deployment's.
- Asset hosting sized for the ~230 MB asset set (cache headers from the
  foundation's `worker/files.js` pattern).

### E. Multiplayer (Phase 5)

- Extend the crowd wire protocol to carry the mechanic states (glide, swing
  phase, tricks, combat) so remote players display 1:1 mechanics.
- Rooms, presence and capacity remain the foundation's (Durable Objects).

## Out of scope

- Gameloft backend/server behavior, account systems, or anything requiring
  their services.
- Hand-edited assets of any kind (weights, clip data, textures edited in place).
- Replacing or re-theming the Swingverse city.
- Native/mobile-app shells, offline packaging, app stores.
- New original characters or suits (only game-extracted or game-authentic
  content).
- Making the SMU city/world geometry playable (studied only as reference).
- Changes to the sibling SpideyReverseEng deployment from this repo.

## Explicit constraints (inherited, non-negotiable)

1. **npm pipeline is the sole data source** for animation/asset data; no manual
   fixes to weights or clips.
2. **Approximations are labeled "recreation"** with measurement evidence.
3. **Foundation behavior is a protected contract** (`AGENTS.md` two-layer rule).
4. **Multiple agents work simultaneously** — registry claims are exclusive and
   mechanically enforced.
5. **Commit messages never mention takedown matters.**
6. **The browser is the platform**: everything ships as static assets + Worker;
   no server-rendered game state.

## Boundary arbitration

When a task seems in- or out-of-scope: the owner decides, advised by the ChatGPT
companion. Record the decision as a new line in [`TASKS.md`](TASKS.md) (or a new
doc under `docs/fuserverse/` when it is policy). Scope changes are never made
silently inside a task branch.
