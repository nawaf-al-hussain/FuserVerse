# FV-42 — Swingverse foundation baseline audit (per-file change matrix)

**Agent:** FV-42 (analysis only; read-only on `/home/z/my-project/work/fuserverse`)
**Date:** 2026-12-29. **Method:** anonymous git clones into `/tmp/fv42/` (no credentials used, offered, requested, or stored), `diff -rq`/`diff -u` per file, byte-exact SHA-256 spot checks.

## 0. Which upstream is the real one (mission premise corrected by measurement)

- **EarthToJake/swingverse** (the mission's first guess): cloned to `/tmp/fv42/swingverse`. HEAD `3760bcda05e98f475e29cfc59ce270ed858d2ac5` (2026-12-22, "Tell players once of Jelly Games… (#147)"), 136 commits, branches `gantry-bay`, `rift`, 100+ PR refs. **`e4bbe48` does NOT exist anywhere in this repo** (`git log --all`, `cat-file` both miss). This is the grand-upstream, not the bootstrap source.
- **nawaf-al-hussain/earthtojake** — the actual bootstrap source, per FV's own docs (`CONTEXT-CHATGPT.md` §2: "FuserVerse bootstrapped from its tip (`e4bbe48`, the noir task cut, 2026-12-27)"; `REGISTRY.md:113`). Cloned to `/tmp/fv42/earthtojake` (502 commits, 10 task branches). **`e4bbe48b5a82ae62d2894ed248ef757b0dc2ea3b` exists** (2026-12-27T19:24:53Z, "registry — the noir line checks in…"). All comparisons below are against this repo.

## 1. Bootstrap-commit identification — VERIFIED BY CONTENT, not just docs

Whole-tree `diff -rq --exclude=.git,node_modules` of `/home/z/my-project/work/fuserverse` vs the `e4bbe48` worktree (`/tmp/fv42/up-bootstrap`):

- **Zero differing files under `src/`** (the entire src tree, including `src/player/spider/`, is byte-identical to upstream at `e4bbe48`).
- Exactly **7 foundation files differ** (all docs/config, rewritten by the bootstrap session): `AGENTS.md`, `README.md`, `docs/START-HERE.md`, `docs/agents/REGISTRY.md`, `docs/build/DEPLOYMENTS.md`, `package.json`, `wrangler.jsonc`.
- **0 upstream files missing** in FV; 15 FV-only entries (see §3d).
- SHA-256 spot checks: `src/crowd/wire.js` `0b600126…`, `src/crowd/rig-layout.js` `e294e8c6…` — identical in FV and at `e4bbe48`.

Conclusion: the bootstrap snapshot **is** `e4bbe48`'s tree with .git stripped, plus the asset set/viewer/docs layer. (Nuance: the registry's `foundationReferenceBaseline` bundle `index-_GSJzEkw.js` corresponds to tip `2b4bb97` — an **ancestor** of `e4bbe48` by 5 src files / ~155 lines; the snapshot content is the newer `e4bbe48`.)

## 2. Upstream drift: e4bbe48 → current main HEAD

HEAD = `9b9fbb3300afeca04baac6fc07bf9557a7ad1aa9`, 2026-12-28T18:07:00Z ("registry — the anim line checks out: task/anim-dive-signature landed… thirty-ninth deploy stages"). **47 commits** between bootstrap and HEAD. Upstream task lines that landed: `task/ground-momentum`, `task/run-vault`, `task/run-carriage`, `task/trick-cadence`, `task/anim-dive-signature`, `task/anim-swing-fall`, `task/anim-viewer-pins`, `task/su-digits`, `task/su-twist-pelvis`, `task/fx-noir`, `task/suit-grades`, `task/sky-weather`.

Drift map (`diff -rq` bootstrap vs HEAD): **28 files changed, 16 added, 0 deleted.** Deploy-bundle cross-check: upstream's own `docs/build/DEPLOYMENTS.md` at HEAD records `index-DcBErDpJ.js` (worker `b63d2e24…`, the e4bbe48-era deploy), `index-BJr9uxeO.js` (worker `ea8fcb3c…`) and `index-B1jCZp6d.js` (worker `08e1cdaf…`) — exactly the sequence FV's divergence records cite, so the fv-42 divergence findings line up with upstream's own ledger.

## 3. Per-file change matrix

Conventions: `L` = lines, `B` = bytes. "drift-+N −M" = added/removed lines vs the FV tree (FV content == bootstrap byte-exact, so drift vs FV == drift vs bootstrap). Class tags: [SEC] security/stability, [FIX] bug fix, [ANIM] animation-related, [CT] contract change, [FEAT] unrelated feature, [RISK] incompatible/risky.

### 3a. Upstream-drifted files (FV has the bootstrap version; 0 FV local edits — clean file-swap adoption possible for every one)

| File | Bootstrap version | Current upstream version | Difference | FuserVerse impact | Required action |
|---|---|---|---|---|---|
| `src/game/motor.js` (shared contract) | 58,341 B / 1385 L | 1403 L | drift-+22 −4 [CT][ANIM] | New ground momentum model (`motion/momentum.js`), **PHYSICS_VERSION '2.9'→'3.2'**, sprint "rushing" wall-catch (`walls.low`), facing-now-travel rule. fv-03 state machine + fv-10 pacing will tune against whatever motor ships; leaderboard rows record the physics version | owner-approval contract change if adopted — smallest: one commit with motor.js + `momentum.js` + the two routes `'3.2'` one-liners + 3 updated tests (all clean swaps); or record a decision to stay on 2.9 |
| `src/game/motion/momentum.js` | absent (upstream-only change — new file, 32 L) | 32 L | upstream-only change [CT] | The movement model itself: sprint push ×~3, brake 30–80, turn rate 3.6–11 rad/s, hard-corner pace cost | adopt together with motor.js (same commit) |
| `src/game/play.js` (shared contract) | 11,211 B / 260 L | 272 L | drift-+14 −2 [FEAT] | "Hour" mode rides `twilight` via `hourWave(t)` **only when `look.gain.hour>.001`**; off = byte-identical old ramp; loop structure unchanged | none |
| `src/game/hour.js` | absent (upstream-only change — new file, 45 L) | 45 L | upstream-only change [FEAT] | Pure dusk→night→dawn round (240/60/120/120 s); consumed only when the Print Hour mode is on | none |
| `src/game/routes/course.js` | 98 L | 98 L | drift-+1 −1 [CT] | `physics = '2.9'→'3.2'` — leaderboard/board key versioning; must move with the motor change, never alone | adapt only with the motor adoption |
| `src/game/routes/manhattan.js` | 116 L | 116 L | drift-+1 −1 [CT] | same as course.js | adapt only with the motor adoption |
| `src/game/motion/parkour.js` | 756 L | 761 L | drift-+7 −2 [ANIM] | New "rushing" vault (run square into ≤1.2 m obstacle, speed>3, no plant), sets **`action.rushed`** (new motor-action field), exposes `walls.low()`. `controller.js` does not read `rushed`; `trace.js`/wire do not carry it — same remote-rendering gap upstream itself has, cosmetic | none (note for fv-03/fv-14: rushed vault is still `vault` mode) |
| `src/game/input/print.js` | 137 L | 165 L | drift-+34 −7 [FEAT] | 7 Print **modes** added (noir, bars, venom, neon, symbiote, hour, rain), all default-off, no preset holds them | none |
| `src/player/movement.js` | 69,314 B / 1447 L | 1453 L | drift-+7 −1 [ANIM] | **`rig.pelvis = table.pelvisY`** (measured ground→hip from `spider/index.js`; `.923` fallback for tables without the measure — crowd wire rigs stay .923) + slide gains `.72*heft.plant` (new plant channel). fv-48-baked/FV-built tables carry no `pelvisY` → safe fallback, measured-height improvement missed | adapt (optional, smallest: when fv-05 builds tables in-game, emit the one `pelvisY` field) |
| `src/player/acrobat.js` | 97,277 B / 2136 L | 2192 L | drift-+68 −13 [ANIM] | Dive **commit** envelope (diveAge .02–.10 in / .20–.34 out; lead arm to 138°, aimY, jolt), twist "snap" timing, speed-vault pose branch (reads `action.rushed`), `?shape=N` capture/test pin (production never reads URL), release-turn thresholds lowered (flip 22→18 rise, 18→14 speed; front 30→24; barrel 27→22) | adapt when P1 dive/glide mechanics start (fv-12/13): clean file swap; tune clip picks against the commit envelope + lowered thresholds |
| `src/player/dance.js` | 504 L | 509 L | drift-+6 −1 [ANIM] | Dance center rides `rig.pelvis ?? .923` (same measured-height convention) | none for fv-16 unless measured height wanted (then the same one `pelvisY` field) |
| `src/player/descent.js` | 174 L | 197 L | drift-+28 −5 [ANIM] | Descent arc now "earned": passive falls past 31 m/s chase the free-fall clock ×1.42 (cap 6.4), eased `steepEase` | none (relevant to fv-12 glide/dive pose timing if adopted) |
| `src/player/locomotion.js` | 33 L | 36 L | drift-+4 −1 [ANIM] | New `plant` accent channel (brace step when stopping/reversing out of a run) — feeds `heft.plant` consumed by movement.js | none (adopt with movement.js) |
| `src/player/performance.js` | 440 L | 452 L | drift-+14 −2 [ANIM] | Dive draw row retune (round 17: `[1.4,.8,1,1,.9,1.2,.7,1.3,.9,.4,.4,.4,1.2,1.2]`), swing emphasis row rebalance (round 15) | none |
| `src/player/swingstyle.js` | 43 L | 50 L | drift-+13 −6 [ANIM] | Accent families 11→14 entries + new `OPEN_SHARE`; styles 11–13 new. Not carried on the wire (style is local) — no multiplayer impact | none |
| `src/render/index.js` (shared contract) | 190 L | 196 L | drift-+7 −1 [FEAT][CT] | New `weather` Vector4 uniform (zero-default; streets/picture unchanged when off) | none |
| `src/render/look.js` | 223 L | 300 L | drift-+83 −6 [FEAT] | noir/suit/weather uniform clocks, modes map (`modes[name] ?? levels[level][name]`), reduced-motion holds seed/fall | none |
| `src/render/finish.frag` | 285 L | 453 L | drift-+169 −1 [FEAT] | noirCurve/noirFilm, venom/neon/symbiote grades, rain strokes — every term early-outs at zero | none |
| `src/render/wash.frag` | 318 L | 322 L | drift-+4 −0 [FEAT] | `uniform vec4 weather` declared | none |
| `src/render/gesture.frag` | 95 L | 100 L | drift-+6 −1 [FEAT] | Echo trails take greys under noir | none |
| `src/world/street/rain.js` | 117 L | 139 L | drift-+23 −1 [FEAT] | roadGlaze slick/chop/window terms on `weather.x/.y` | none |
| `scripts/su-native.mjs` | 578 L | 635 L | drift-+59 −2 [FIX][ANIM] | **Bug fix in the pack builder**: SU rips' 15 weighted digit joints per hand and 4 weighted twist bones were folded into limbs → layout finger/twist chains shipped weightless ("the procedural idle curl moved empty bones"); now mapped via `lib/su-digits.mjs`/`lib/su-twist.mjs` + bind-audit fixed (audit uses the working `map`, not `MAP`). `npm run native` builds better packs | adapt if FV rebuilds native packs (fv-08 roster path): take HEAD file + the two new libs — clean swap; otherwise none |
| `scripts/lib/su-digits.mjs` | absent (upstream-only change — new file, 57 L) | 57 L | upstream-only change [FIX] | finger-chain mapping ordered by bind positions (exporter numbering not trusted) | with su-native.mjs |
| `scripts/lib/su-twist.mjs` | absent (upstream-only change — new file, 38 L) | 38 L | upstream-only change [FIX] | weighted-presence twist mapping | with su-native.mjs |
| `scripts/print_drive.mjs` | absent (upstream-only change — new file, 54 L) | 54 L | upstream-only change [FEAT] | Print-page drive probe | none |
| `scripts/su-twist-probe.mjs` / `su-digits-probe.mjs` / `su-twist-ab.mjs` | absent (upstream-only change — new files, 138/160/136 L) | 138/160/136 L | upstream-only change [FIX] | measurement probes behind the digit/twist fix | none |
| `test/follow.test.mjs` | 254 L | 254 L | drift-+3 −3 [FIX] | golden trace values updated by the momentum model (±1e-4) | with motor adoption |
| `test/island-course.test.mjs` | 106 L | 106 L | drift-+1 −1 [CT] | physics string '2.9'→'3.2' | with routes adoption |
| `test/locomotion.test.mjs` | 38 L | 45 L | drift-+6 −0 [ANIM] | plant channel asserts | with locomotion adoption |
| `test/print.test.mjs` | 172 L | 341 L | drift-+171 −6 [FEAT] | 7 modes' persistence/defaults tests | with print adoption |
| `test/swingstyle.test.mjs` | 33 L | 46 L | drift-+14 −2 [ANIM] | share tables | with swingstyle adoption |
| `test/{momentum,momentum-edge,running-vault,dive-takes,dance-pelvis,hour,su-digits,su-twist}.test.mjs` | absent (upstream-only change — 8 new test files) | present | upstream-only change [FIX][ANIM] | the regression net for every drift above (upstream suite 1370/1370 at HEAD) | adopt with their sources |
| `docs/NATIVE-MODELS.md` | 945 L | 1090 L | drift-+129 −0 [FEAT] | documents the digit/twist mapping (§12) — reference reading for fv-05/fv-48 skinning | none |
| `docs/agents/REGISTRY.md` | 171 L | 193 L | drift-+33 −13 (upstream's own ledger) | FV keeps a separate registry — never merge | none |
| `docs/build/DEPLOYMENTS.md` | 2744 L | 3068 L | drift-+300 −0 (upstream's own ledger; confirms `_GSJzEkw`/`DcBErDpJ`/`BJr9uxeO`/`B1jCZp6d` sequence) | confirms fv-42's divergence records | none |

### 3b. Foundation files FuserVerse modified at bootstrap (FV ≠ e4bbe48; also stable vs current HEAD for the parts upstream doesn't own)

| File | Bootstrap version | Current upstream version | Difference | FuserVerse impact | Required action |
|---|---|---|---|---|---|
| `package.json` | e4bbe48 content (`swingverse`) | e4bbe48 content | FuserVerse modification (of an upstream file): name→`fuserverse`, description (2 lines); scripts/deps untouched | `npm run native` script identical to upstream's | none |
| `wrangler.jsonc` | `name: "swing"`, live D1 `swing-play` `40f76603-…` | unchanged upstream | FuserVerse modification (of an upstream file): name→`fuserverse`, D1 block commented with a "never point at another deployment's database id" guard | fv-20/fv-21 territory | none |
| `AGENTS.md`, `README.md`, `docs/START-HERE.md` | upstream content | upstream content | FuserVerse modification (of an upstream file): rewritten for FV (fv-46 restored the README game-surface section) | none — FV docs layer | none |
| `docs/agents/REGISTRY.md` | upstream ledger | upstream moved +33 −13 | FuserVerse modification (of an upstream file) **and** upstream drift | two independent ledgers by design | none (never sync) |
| `docs/build/DEPLOYMENTS.md` | upstream ledger | upstream moved +300 −0 | FuserVerse modification (of an upstream file) **and** upstream drift | same | none |

### 3c. Foundation files byte-identical FV == e4bbe48 == current HEAD (the foundation contracts — untouched upstream)

| File | Bootstrap version | Current upstream version | Difference | FuserVerse impact | Required action |
|---|---|---|---|---|---|
| `src/crowd/rig-layout.js` | 1561 B / 25 L | same | identical | **fv-48's target-skeleton source — assumption NOT stale** | none |
| `src/crowd/wire.js` | 18,644 B / 432 L | same | identical | 21/29-byte state layout, RATE=20, OFF=4000 unchanged → multiplayer compat intact; fv-30 extension base unchanged | none |
| `src/crowd/room.js` | 13,203 B / 337 L | same | identical | CAP=60, 503→1013, tidy — unchanged | none |
| `src/crowd/trace.js` | 10,468 B / 241 L | same | identical | 10×26 ring, Hermite+pull, G-fall — unchanged (does not reconstruct `action.rushed`; cosmetic gap upstream shares) | none |
| `src/crowd/actors.js` | 28,943 B / 657 L | same | identical | unchanged | none |
| `src/crowd/budget.js` | 6,495 B / 138 L | same | identical | unchanged | none |
| `src/player/phases.js` | 4,940 B / 103 L | same | identical | unchanged | none |
| `src/player/bind-normalize.mjs` | 5,877 B / 112 L | same | identical | bind convention intact — no retarget-rest-frame break | none |
| `src/player/spider/{animator 73, bridge 412, clips 113, controller 207, hands 74, index 404, stances 7}.js` (1290 L total) | same | same | identical | **`src/player/spider/` is foundation, NOT a FV addition** (mission premise corrected): present at `e4bbe48` byte-identical. clips.js table + controller.js — the fv-02/fv-03 base — unchanged | none |
| `scripts/spider.mjs`, `scripts/spider-native.mjs` | present | same | identical | TASM2 spider pack pipeline unchanged upstream; the SU-roster builder that DID change is `su-native.mjs` (see 3a) | none |
| `scripts/pack.mjs`, `vite.config.js` (316 L), `worker/index.js` (173 L), `worker/*.sql` (8 files), `tools/crowd/`, `index.html` | present | same | identical | packaging, Worker API, D1 schema assumptions all intact | none |
| all other foundation files (src, test, tools, scripts not listed above) | present | same | identical | — | none |

### 3d. Pure FuserVerse additions (absent upstream at e4bbe48 AND at HEAD)

| File | Bootstrap version | Current upstream version | Difference | FuserVerse impact | Required action |
|---|---|---|---|---|---|
| `assets/` (283 MB: `spiderman-animations.glb` 51.8 MB/357 clips, `data.json`, `smu.json`, `smu_models/` 185 MB, `models/`) | FV addition | absent upstream | FuserVerse addition | the fusion asset base | not applicable |
| `viewer/` (2.6 MB, incl. fv-44 one-line smu-dir fix) | FV addition | absent upstream | FuserVerse addition | QA ground truth | not applicable |
| `docs/fuserverse/` (92 KB), `docs/FOUNDATION-README.md` | FV addition | absent upstream | FuserVerse addition | docs layer | not applicable |
| `scripts/fv47_census_lib.mjs`, `fv_clip_census.mjs`, `fv48_{skeleton_inventory,layout_rig,retarget_bake,skinning,compare_eval,ground_truth}.mjs` + `test/fv47-census.test.mjs`, `test/fv48-{retarget,skinning}.test.mjs` (fv-47/fv-48, FV main @ `e8635e0`) | FV addition | absent upstream | FuserVerse addition | fv48 scripts import `tree, names` from `src/crowd/rig-layout.js` — import still valid, upstream unchanged | not applicable |

**Upstream deleted files: none.**

## 4. Conclusions

**(a) Upstream HEAD compared against:** `nawaf-al-hussain/earthtojake` @ `9b9fbb3300afeca04baac6fc07bf9557a7ad1aa9`, dated **2026-12-28T18:07:00Z** ("registry — the anim line checks out…"), 47 commits after the bootstrap point. (Grand-upstream `EarthToJake/swingverse` HEAD `3760bcda…` 2026-12-22 also cloned/checked; not the bootstrap line.)

**(b) Bootstrap commit identifiable?** **Yes — `e4bbe48b5a82ae62d2894ed248ef757b0dc2ea3b` (2026-12-27T19:24:53Z), verified by content**: the entire FV `src/` tree is byte-identical to that commit; the only 7 whole-tree differences are the bootstrap session's own docs/config rewrites. (The registry's recorded baseline bundle `index-_GSJzEkw.js` corresponds to tip `2b4bb97`, an ancestor of `e4bbe48` by 5 src files/~155 lines — the snapshot content is `e4bbe48`.)

**(c) Most important findings, ranked:**

1. **All five foundation contracts are untouched upstream** — `rig-layout.js` (25 L), `wire.js` (432 L), `room.js`, `trace.js`, spider `clips.js`/`controller.js`, `bind-normalize.mjs`, `pack.mjs`, `worker/` + 8 SQL files, `vite.config.js` are byte-identical FV == e4bbe48 == HEAD. Multiplayer compat (fv-30) and the fv-48 target skeleton are **not** invalidated by upstream.
2. **The 47-commit drift is all gameplay/animation/render/build-line work**, and FV holds **zero local edits under `src/`** — every drifted file can be adopted as a clean whole-file swap with no merge conflict.
3. **motor.js is the only shared-contract file upstream changed** (+22 −4): new ground momentum model + `PHYSICS_VERSION '2.9'→'3.2'` + rushing wall-catch + facing rule. This is upstream's own compat-managed contract change (boards carry over via the version field); FV adopting it is a contract-changing act per `WORKFLOW.md` → owner approval, one commit (motor + `momentum.js` + two routes one-liners + tests).
4. **`su-native.mjs` carries a real build bug fix** (+59 −2 + two new libs): weighted digit and twist chains now map onto the layout (previously weightless bones moved by the procedural idle); the bind audit was also fixed to check the working map. Required only if FV rebuilds native packs (`npm run native`, fv-08 roster path) — currently blocked in-sandbox anyway (fv-22).
5. **Measured-height convention (`pelvisY`) now flows through movement.js and dance.js** (rig.pelvis from `spider/index.js`'s ground→hip measure, `.923` fallback). FV's fv-48 bake writes no `pelvisY`; behavior stays safe but FV-built in-game tables (fv-05) should emit the one field to match upstream's measured-height read.
6. **`action.rushed` is a new motor-action field not carried on the wire** (wire unchanged, controller.js doesn't read it) — remote players won't render speed-vault poses; the gap exists upstream too; cosmetic, no action.
7. **Upstream's 16 new files are a closed feature set** (momentum, hour, digits/twist libs+probes, print_drive, 8 tests) with all render features default-off and zero-cost ("off and settled, all zeros") — no security fixes, no incompatible/risky changes found anywhere in the drift.
8. **Internal-records nuance**: the registry's `foundationReferenceBaseline` bundle (`index-_GSJzEkw.js` @ `2b4bb97`) is an ancestor of the snapshot's true content (`e4bbe48`) by 5 src files/~155 lines — the fv-43 record is accurate about its own state but the baseline bundle understates the snapshot's content by one anim commit.

**(d) Upstream changes required for FuserVerse P1:** **None are hard-required** — nothing FV P1 reads (wire, rig-layout, clips table, controller, D1 schema, packaging) changed incompatibly. Ranked recommendations, smallest-change, none implemented by this audit:
- **Adopt (recommended, P1-blocking-quality):** `su-native.mjs` + `scripts/lib/su-digits.mjs` + `scripts/lib/su-twist.mjs` — clean swap; needed the day FV rebuilds the native/roster packs.
- **Adopt (recommended, before fv-10 tuning):** the momentum package (`motor.js` + `motion/momentum.js` + `routes/{course,manhattan}.js` `'3.2'` + `test/{follow,island-course,locomotion,momentum,momentum-edge}.test.mjs`) — one contract-changing commit with owner approval; adopting later than fv-10 means retuning pacing twice.
- **Adopt (as-needed per mechanic task):** acrobat/descent/movement/locomotion/dance/performance/swingstyle pose conventions — clean swaps, best taken just before fv-12/13/16 tune clips against them.
- **Do not adopt:** print/render mode features and `hour.js` unless FV wants Print-page parity (default-off upstream; zero behavior change without them).

**(e) What makes the fv-48 retarget assumptions stale:** **Nothing from the upstream side.** `rig-layout.js` (the target skeleton fv-48 builds from) is byte-identical at HEAD; `bind-normalize.mjs` unchanged; `spider/index.js`'s table shape unchanged. Three freshness notes for the owner: (1) upstream's new solvers consume conventions fv-48 doesn't yet emit (`pelvisY` in tables, `action.rushed` in motor actions) — safe fallbacks exist, but fv-04's in-game ground-truth harness will compare against HEAD conventions only if those files are adopted; (2) upstream's `su-native.mjs` bind-audit fix is the same weight-mapping bug class fv-48's `fv48-skinning` tests already cover — worth a cross-check read of `docs/NATIVE-MODELS.md` (+129 L); (3) upstream's own validation suite grew to 1370/1370 — FV's 1334-test suite predates it.

**Unverifiable items (explicit):** the live `swing.ghostcity-mp.workers.dev` bundle bytes were not fetched (live production not probed from this sandbox); the deploy ordinal↔bundle mapping beyond what both DEPLOYMENTS ledgers record; whether the FV registry's recorded baseline bundle `_GSJzEkw` was ever the snapshot's content (it was not, by content diff — see finding 8).
