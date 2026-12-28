# Tasks — the live board

Agents claim tasks here (and in the registry). Statuses: `open` → `claimed` →
`in-review` → `done` (with evidence) or `blocked` (with reason). Append claim
lines; never rewrite history rows. Task ids are stable and referenced in commit
messages.

## Phase 0 — asset foundation

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-00 | Bootstrap repo: foundation + assets + viewer + all docs | **done** | owner/Z.ai | 2026-12-28 bootstrap commits on `main`; GLB `a1407780`, 357 clips, 100 rigs, viewer patched |

## Phase 1 — 357 clips on the native rig

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-01 | Game-budget loading of the 357-clip GLB (subset loading by family, `data.json`-driven) | open | — | |
| fv-02 | Extend `src/player/spider/clips.js` table to the FuserVerse vocabulary (families, loops, paces, crossfades, fallbacks) | open | — | |
| fv-03 | State-machine mapping per `GAMEPLAY-SPEC.md` (mechanic → clip rows), with constant-RootT handling | open | — | |
| fv-04 | In-game vs. viewer ground-truth harness (pose + foot-plant comparisons) | open | — | |

## Phase 2 — SMU roster in-game

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-05 | Retarget at game runtime (port from `viewer/utils/smu-retarget.js`; offline rest-pose precompute) | open | — | |
| fv-06 | Texture pipeline in-game: resolver + sanity pass (v35 pattern) at load | open | — | |
| fv-07 | Rig cache + LOD/budget policy for SMU figures | open | — | |
| fv-08 | Roster UI: select any of 100 SMU models (foundation wardrobe/person pattern) | open | — | |
| fv-09 | 100-rig × core-state in-game smoke test (browser) | open | — | |

## Phase 3 — mechanics 1:1

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-10 | Locomotion pacing + blend tree on authentic paces | open | — | |
| fv-11 | Jump/land vocabulary + by-speed takeoff/landing picks | open | — | |
| fv-12 | Glide family + additive pose; travel driven by motor (constant-RootT rule) | open | — | |
| fv-13 | Swing arcs from RootT-authored clips; release/takeoff on upswing | open | — | |
| fv-14 | Wall crawl + zip operations (per-axis RootT rule) | open | — | |
| fv-15 | Combat idles/runs; combo chain spec (needs owner captures — see GAMEPLAY-SPEC open questions) | open | — | |
| fv-16 | Emotes/poses set | open | — | |

## Phase 4 — Cloudflare deployment

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-20 | Owner provides Cloudflare API token; create D1 `fuserverse-play`; apply `worker/*.sql` | **in progress** | owner + Z.ai | Token supplied 2026-12-28 (verified active, Workers deploy permission confirmed). First deploy runs WITHOUT D1 (the `wrangler.jsonc` comment block stays off — `/play` answers 404 and the race keeps best times on device until it is enabled). D1 create + SQL apply pending owner call. |
| fv-21 | Uncomment `wrangler.jsonc` D1 block with new id; asset cache-header check (~230 MB) | open | — | |
| fv-22 | First `npm run deploy` from `main`; record in DEPLOYMENTS.md + registry | **blocked** (missing licensed pack inputs) | Z.ai (deploy) | 2026-12-28 attempt: token verified (active, Workers deploy permission), `deploy:check` green against the recorded baseline, edge chain blocked at `npm run pack` — `out/scans/Carla.glb` (licensed Renderpeople rig) is not available in this environment (DEVELOPMENT.md records the same limitation). Unblock: run `npm run deploy` where the character sources exist, or upload the built pack inputs. |

## Phase 5 — multiplayer

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-30 | Wire extension for mechanic states (glide/swing phase/tricks/combat) — contract change, owner approval required | open | — | |
| fv-31 | Remote-rig path: trace → controller for SMU rigs | open | — | |
| fv-32 | Two-peer end-to-end test (foundation `tools/crowd/` + e2e scripts) | open | — | |

## Policy / documentation

| Id | Task | Status | Owner | Evidence |
| --- | --- | --- | --- | --- |
| fv-40 | Keep `CONTEXT-CHATGPT.md` current with every material change | ongoing | all agents | |
| fv-41 | Update `ARCHITECTURE.md` when layers change | ongoing | all agents | |
| fv-42 | Foundation re-sync: the swing mainline moved past the 2026-12-27 bootstrap snapshot (live `index-BJr9uxeO.js` vs the snapshot's recorded `index-_GSJzEkw.js`); integrate upstream swing changes into the foundation layer at the next integration window | open | — | divergence found + recorded 2026-12-28 (first-deploy record); grew 2026-12-28: swing now serves `index-B1jCZp6d.js` (`deploy:check` exit 1 at the corrective session's start). The registry baseline is since separated as `foundationReferenceBaseline`, reference-only (fv-43) |
| fv-43 | Registry bookkeeping repair: separate this repo's deploy state from the swing foundation's baseline | **done** | Z.ai (docs) | 2026-12-28: REGISTRY.md machine block `lastDeploy` → `null` (schema-correct pre-P4 state), swing snapshot moved to `foundationReferenceBaseline` (labelled reference-only, staleness noted inside); append-only ledger correction; DEPLOYMENTS.md correction record documents that `deploy:check` exits 2 until the first real FuserVerse deploy — an intended, truthful hard stop. Re-landed after a recycle lost the original commits (see DEPLOYMENTS.md provenance note) |
| fv-44 | QA viewer fix on this tree: SMU dir remap `assets/` → `../assets/` (the bootstrap remap to `../` dropped the `assets/` segment) | **done** | Z.ai (docs) | 2026-12-28: one line in viewer/index.html (the smu.json `dir` rewrite feeding the rig loader). FuserVerse layer, not a foundation contract |
| fv-45 | Foundation-layer drift found by the corrective session, needs owner approval to change — four items (consolidated 2026-12-29 per the owner's closure work order §4): (1) `deploy_stale_check.mjs` defaults its check target to **another repo's production** (`BASE = process.env.BASE \|\| 'https://swing.ghostcity-mp.workers.dev'`, line 30) — the swing foundation's URL as this repo's default deploy-check target, the same conflation class fv-43 repaired in the records; (2) `deploy_stale_check.mjs` treats missing/null `lastDeploy` as die(2) while the schema documents null as the valid pre-P4 state; (3) `agent-preflight.mjs` expects schema `etj.registry/2` while the registry declares `fv.registry/1` (spurious warning on every preflight run); (4) `agent-context.mjs` prints only `lastDeploy` as "last deploy" and never displays `foundationReferenceBaseline` — with `lastDeploy: null` agents see no deploy state and no reference baseline at all | open (owner approval — foundation layer) | — | found + recorded 2026-12-28; all four items consolidated in the task record 2026-12-29; scripts untouched throughout (items 1 and 4 read from script source: `deploy_stale_check.mjs:30`, `agent-context.mjs` registry block; item 2 reproduced 2026-12-29 — `npm run deploy:check` exits 2 on null, die message captured). Proposal: accept `fv.registry/1` in the schema check; treat null `lastDeploy` as "no deploy yet" (exit 0) instead of a stale-production failure; default the check target to this repo's own worker (or refuse pre-first-deploy); print `foundationReferenceBaseline` labelled reference-only |
| fv-46 | README: restore the foundation game-surface section the bootstrap rewrite dropped (atlas and dance doc tests read it and failed at base) | **done** | Z.ai (docs) | 2026-12-28: city-vocabulary paragraph + Keyboard shortcuts table restored verbatim from `docs/FOUNDATION-README.md` under "The foundation game surface (preserved, unchanged)"; the two README-reading tests pass again (node suite 1334/1334 after the repair) |
