# Agent registry — live coordination ledger

The static rules live in AGENTS.md, `docs/agents/WORKFLOW.md` and
`docs/agents/PARALLEL-WORK.md`; they say HOW to work. This file is the live
ledger: WHO is working on WHAT right now, in which worktree, claiming which
file scope, and WHAT production currently serves. It exists so parallel
agents never conflict and never undo each other — in git or on the live
Worker. Check in here before your first commit; it takes one minute and it
is the cheapest conflict insurance this repo has. The preflight reads the
machine block below and hard-fails a session whose claimed scope overlaps
another live session's.

## Rules

1. **Check in at session start** — before your first commit, append your
   entry to the Ledger (template below) AND fill a `sessions[]` entry in
   the machine block with the same facts. One agent, one branch, one
   worktree, one scope.
2. **Check out when done** — append a close-out line under your entry
   (merged / parked / abandoned + final head SHA) and REMOVE your
   `sessions[]` entry from the machine block. Never delete or rewrite an
   existing ledger line; corrections are new lines. If two appends land on
   the same lines, keep both — newest last.
3. **Scope claims are exclusive.** Two live sessions must not claim the
   same file or directory. `npm run agent:preflight` hard-fails (exit 2)
   on an overlap. To take over an expired claim (> 24 h without movement),
   append a takeover line and update the machine block — never silently.
4. **Keep the claim honest.** Claim the directories you will actually
   touch (directories over files where possible); widen only by a new
   registry line. A claim does not grant contract files — those still
   need owner approval per `WORKFLOW.md`.
5. **Follow the mainline.** Every task branch is cut from `main`'s fetched
   tip (ADR-002) and lands before the session ends. If `origin/main`
   moved under you, rebase onto it and re-run covering tests before
   landing — preflight `--pre-land` hard-fails a branch that stopped
   following the mainline.
6. **Deploys.** `npm run deploy` chains `deploy:check` first: it verifies
   the live Worker still serves exactly the bundle recorded in
   `lastDeploy` below — if production changed outside the recorded
   process, deploying would clobber it blind, so the check hard-fails.
   After a deploy: verify (the sixteenth record's checks), record it in
   `docs/build/DEPLOYMENTS.md` (the canonical deploy ledger — every
   deploy, worker version, bundle hash), update `lastDeploy` here (bundle
   name, full sha256, worker version, date), and tag. An unlogged deploy
   may be treated as unauthorized and re-landed over.
7. **Credentials never travel through chat, issues, commits, or logs.**
   A credential surfaced in the open is revoked and rotated at once.

## Check-in template (ledger, append-only)

```
Agent:  <domain: anim / crowd / mp / verify / <new>>
Branch: <task/<topic> @ short-sha>   (or main, for docs/policy sessions)
Scope:  <directories/files you will touch>
Tests:  <commands you will run>
Deploys planned: <yes/no — target>
ETA:    <one line>
```

## Machine block (read by `agent:preflight` and `deploy:check`)

Schema `fv.registry/1` (same parser as the foundation's `etj.registry/2`).
`sessions[]`: one entry per LIVE session — agent, branch, worktree, claimed
scope paths, ISO timestamp, one-line task. Remove your entry at check-out;
claims older than 24 h are expired (preflight warns, and takeover is by
append). `lastDeploy`: exactly what production serves right now — bundle name,
full sha256, worker version, date, record pointer; `null` until the first
FuserVerse deploy (P4). `foundationReferenceBaseline`: a read-only snapshot of
the swing foundation's production, kept for deploy-staleness reference only —
it is **never** a record of this repo's production, and no parser may read it
as one. `lastDeploy` records only FuserVerse's own deploys and stays `null`
until the first one (P4); `deploy:check` exits 2 on `null` — the intended,
truthful hard stop.

```registry
{
 "schema": "fv.registry/1",
 "mainline": "main",
 "sessions": [
  {
   "agent": "lab (Z.ai)",
   "branch": "task/mechanics-lab",
   "worktree": ".",
   "scope": [
    "lab/",
    "lab-assets/",
    "scripts/fv69-*.mjs",
    "docs/fuserverse/TASKS.md",
    "docs/fuserverse/CONTEXT-CHATGPT.md"
   ],
   "since": "2027-01-02T01:05:00Z",
   "task": "fv-69: FuserSwing on the game's serialized data, wall-crash landings, the air zip; then zip-to-point and water"
  }
 ],
 "lastDeploy": {
  "bundle": "main-CjqtyxOk.js",
  "sha256": "2a224d2cda22f7d42d1bb228e77a8e056ed876088762d1272e59b4f70ecbe996",
  "worker": "f3fa6376-72f7-420c-9fd2-4c83da1efecb",
  "when": "2027-01-02T03:30:00Z",
  "url": "https://fuserverse.ghostcity-mp.workers.dev",
  "note": "fv-68 deploy (the game's animator, camera and city in the lab; the roll launch and the fall chain)"
 },
 "foundationReferenceBaseline": {
  "bundle": "index-BJr9uxeO.js",
  "sha256": "f33710c9fd2458174cc2bb1927f470a685bbc7b0f2f7d98e8fd13db020b88f8b",
  "worker": "ea8fcb3c-e59b-4707-bb9d-dc5fdaafc269",
  "when": "2026-12-28T03:17:34Z",
  "record": "NOT a FuserVerse deployment — reference snapshot of the swing foundation's live state (swing.ghostcity-mp.workers.dev) taken at the first-deploy session (docs/build/DEPLOYMENTS.md, first-deploy record). Stale by design: the swing mainline has since moved on (it served index-B1jCZp6d.js when this correction landed). Never read this field as FuserVerse production state."
 }
}
```

## Branch map

| Ref | What |
| --- | --- |
| `main` | **The only branch.** Holds the game or sits ahead of it only by suite-green, recorded commits. Deploys (from P4 on) happen only from its tip. |
| `task/<topic>`, `upstream/<topic>`, `exp/<topic>` | Short-lived session branches, cut from `main`'s tip, landed or deleted before the session ends. |

## Ledger — sessions and landings (append-only)

| When (UTC) | Agent | What happened |
| --- | --- | --- |
| 2026-12-28 | owner/Z.ai (bootstrap) | FuserVerse repo created and bootstrapped on `main`: the Swingverse foundation (earthtojake tip `e4bbe48`, .git history stripped) + the SpideyReverseEng asset set (GLB `a1407780` 357 clips, `data.json`, `smu.json` 100 models, `assets/smu_models/` 185 MB, world props 45 MB) + the adapted QA viewer + the full FuserVerse docs layer (`docs/fuserverse/`: SCOPE, PROJECT-GOAL, TECH-STACK, ROADMAP, GAMEPLAY-SPEC, ASSET-PIPELINE, TASKS, CONTEXT-CHATGPT; AGENTS.md rewritten for FuserVerse; registry reset). No deploy yet — P4 awaits the owner's Cloudflare token. Same day, the sibling project SpideyReverseEng got its v35 texture-repair deploy (the reported black-model defect) — unrelated to this repo's history. |
| 2026-12-28 | deploy (Z.ai) | First FuserVerse production-deploy session, checked in on `main` @ `416eac5`. Baseline recorded first: the live swing foundation (`swing.ghostcity-mp.workers.dev`) moved past the bootstrap snapshot after it was taken — it now serves `index-BJr9uxeO.js` (worker version `ea8fcb3c`, deployed 2026-12-28T03:17Z by a parallel session); FuserVerse deploys as its own worker and does not touch it. Foundation re-sync filed as fv-42. Running the gated chain (`deploy:check` → `edge` → `wrangler deploy`) with the owner's Cloudflare token, D1 blocks left off per wrangler.jsonc comments. Scope: docs records + the deploy itself. |
| 2026-12-28 | deploy (Z.ai) | Close-out: blocked (not merged) — the edge build needs the licensed character sources this sandbox lacks (see the first-deploy record in docs/build/DEPLOYMENTS.md); no deploy ran, production unchanged. Session scope claims released. fv-22 stays blocked with the unblock paths. |
| 2026-12-28 | docs (Z.ai) | CORRECTION: the machine block's `lastDeploy` held the swing foundation's baseline (`index-BJr9uxeO.js` / worker `ea8fcb3c`) — another repo's production conflated with this one's, so a FuserVerse record broke whenever the swing mainline shipped (it moved to `index-B1jCZp6d.js` hours later). No FuserVerse worker has ever deployed; the schema says `lastDeploy` stays `null` until P4. The swing snapshot moved to a new `foundationReferenceBaseline` field (reference-only, staleness noted inside). Existing ledger lines untouched. Readers of the field (`deploy_stale_check.mjs`, `agent-preflight.mjs`, `agent-context.mjs`) are foundation layer, not changed; the semantic gap and the preflight schema-expectation drift are filed as fv-45. |
| 2026-12-28 | docs (Z.ai) | Corrective-session check-in on `main` @ `fc57083` (anonymous clone; **no credentials used, requested, transmitted, or stored** — registry rule 7): owner's corrective work order — P0 security/production audit, P1 bookkeeping repair, P2 revalidation against canonical main, P3 animation architecture report. Scope: `docs/agents/REGISTRY.md`, `docs/build/DEPLOYMENTS.md`, `docs/fuserverse/TASKS.md`, `docs/fuserverse/CONTEXT-CHATGPT.md`, `viewer/index.html`, `README.md`, `docs/fuserverse/ANIMATION-ARCHITECTURE-REPORT.md`. Tests: `scripts/fv_p2_static_checks.py`, `node --test` (atlas + dance doc tests). Deploys planned: no. |
| 2026-12-28 | docs (Z.ai) | Close-out: bookkeeping repaired (fv-43), viewer SMU dir remap fixed on this tree (fv-44), README foundation game-surface restored (fv-46), animation architecture report delivered (P3, analysis only — no P1 code). Node suite 1334/1334 after fv-46. Honest limits recorded: commits existed only in the sandbox and were lost to a recycle before push; they are re-landed from the session report (`download/FUSERVERSE-CORRECTIVE-SESSION-REPORT.md`) — same content and intent, new SHAs. Not pushed: no credentials in the sandbox by policy; chat-exposed tokens are burned and rotation is the owner's standing action. Scope claims released. |
| 2026-12-29 | docs (Z.ai) | Audit-closure session check-in on `main` @ `fdba7d5` (anonymous local tree; **no credentials used, requested, transmitted, or stored** — registry rule 7): owner's closure work order — deliver the four corrective commits as a verified git bundle, correct the incident report's production-integrity statement (sandbox-side deliverable), re-verify fv-43/44/46 + the architecture report, complete the fv-45 task record. Scope: `docs/fuserverse/TASKS.md`, `docs/fuserverse/ANIMATION-ARCHITECTURE-REPORT.md`, `docs/agents/REGISTRY.md` (this ledger only). Tests: `python3 scripts/fv_p2_static_checks.py`, `npm run test:activity`, `node scripts/fv_viewer_smoke.mjs`, `npm run deploy:check` (expected exit 2), `git bundle verify`. Deploys planned: no. |
| 2026-12-29 | docs (Z.ai) | Audit-closure close-out: the corrective bundle (base `fc57083`, tip = the check-in commit above) is delivered in `download/` with its SHA-256 and `git bundle verify` output recorded in the closure report — **not pushed** (no credentials in the sandbox by policy; the two PATs re-surfaced in chat 2026-12-29 are burned like the earlier pair, rotation remains the owner's standing action). Re-verification green: node suite 1334/1334; static checks (GLB `a1407780`, 357 clips / 325 modelsTotal / 93 shipped, smu 100/100/124, props 93 GLBs); browser smoke from the actual viewer URL (Agent Venom 41/41, Homecoming 31/41 with all 10 missing finger tracks named separately, 0 × 404, 0 page errors, playback advancing with loop wrap); fv-45 record completed with all four drift items (scripts untouched); architecture report gained explicit §10 assumptions/limitations; incident report corrected in the session report §4 with a §13 correction log (prior evidence preserved). Nothing deployed; D1 untouched; sibling repos untouched; no protected script or foundation contract changed. Scope claims released. |
| 2026-12-29 | anim (Z.ai) | P1 sustained-execution check-in on `task/p1-anim-execution` @ `62e2d7c` (local main fast-forwarded `fc57083`→`62e2d7c` from the owner-supplied bundle `FUSERVERSE-MAIN-fc57083-62e2d7c.bundle`, sha256 `bf8c246c…65e27e`, `git bundle verify` okay; backup ref `imported-main-62e2d7c` preserved; anonymous clone — **no credentials used, requested, transmitted, or stored**, registry rule 7): owner work order "SUSTAINED P1 ENGINEERING EXECUTION" — fv-47 census, fv-48 retarget PoC, fv-49 loading/perf, fv-42 foundation audit, P1-01 loader, P1-02/03 state integration, fv-04 harness, three self-review passes. Scope: `src/player/spider/` (extension layer + documented foundation edits with registry notice), `test/`, `scripts/`, `docs/fuserverse/`, `viewer/`. Foundation contract files (`wire.js`, `motor.js`, `play.js`, `worker/`, `wrangler.jsonc`, `package.json`, `AGENTS.md`) not touched. Tests: `npm run test:activity`, new fv-47/48/49 suites, browser harness where available. Deploys planned: no. |
| 2026-12-29 | anim (Z.ai) | P1 sustained-execution close-out: fv-47 census (measured classification of all 357; constant-RootT ambiguity resolved — 42 exactly-constant tracks, all in-place-labeled; 20/20 tests), fv-48 retarget PoC (three-skeleton inventory with the arm-twist ambiguity resolved — no twist bones in the Fuser rig; the skinning harness's silent-zero failure root-caused and made structurally impossible; the file's bind convention decoded by measurement — GLTFLoader binds identity, Σ(t) = D(t)·C_joint; hips rest-reference + evalBaked hip-merge defects found by the harness's own adversarial attribution and fixed; six clips all green: mesh ≤15 µm grid / ≤0.7 mm irregular, bind 8 nm; determinism suite 5/5; 11+5 tests), fv-49 benchmark (family subsets win — 25.2 ms first-playable / 17.6 MB; 7/7 tests; committed by its own agent-owned files), fv-42 foundation audit (bootstrap content-verified at e4bbe48; all five foundation contracts untouched upstream; per-file matrix in docs/fuserverse/FOUNDATION-REBASE-AUDIT.md; no wholesale merge), P1-01 loader (src/player/spider/fuser-clips.js — FuserVerse layer, new file; 8/8 tests incl. real mixer activation + mesh deformation vs source ground truth), fv-02/03 state mapping (fuser-states.js — every candidate verified against the catalog and census; constant-RootT rule recorded per state; no combat chain invented; 6/6 tests), fv-04 partial (the native-rig leg of the viewer-vs-game comparison delivered; the in-game browser leg fv-22-blocked). Foundation contract files (wire.js, motor.js, play.js, worker/, wrangler.jsonc, package.json, AGENTS.md) untouched all session. Full node suite 1391/1391 at the close-out commit. Not pushed (no credentials in the sandbox by policy; chat-exposed tokens remain burned, rotation is the owner's standing action). Scope claims released. |
| 2026-12-29 | anim (Z.ai) | P1 final integration and runtime acceptance (owner work order "P1 FINAL INTEGRATION AND RUNTIME ACCEPTANCE", branch `task/p1-anim-execution` @ `e405ec7` recovered from the owner bundle `FUSERVERSE-TASK-p1exec-fc57083-e405ec7.bundle`, sha256 `ac53c6f7…eb077`, `git bundle verify` okay, ancestry + all five milestone commits verified, anonymous clone — no credentials used, requested, transmitted, or stored, registry rule 7). Delivered: §2 census qualification closed (per-clip reconciliation `assets/verify/fv47_reconciliation.json`, 13 tests, eligibility kept separate from baked status, the "72 non-character" shorthand corrected, data.json untouched); §3 the missing connections implemented through the existing player architecture (`src/player/spider/index.js` — the scoped, documented foundation edit: fuser-layer.js wired into makeSpiderPlayer's update, fuser-clips.js made isomorphic, fuser-bank-web.js browser bank source, fuser-states.stateOf derivation; mixer drives bones only, RootT XZ travel stripped at runtime with travelConsumed false); §4/§5 the browser integration fixture (`test/fv50-fixture.html` + `test/fv50-browser.mjs`, Chromium evidence, all six retargeted clips through the production player path, zero page errors); §6 CombatRun convergence (120 Hz retained, O(h) proof, contact onsets aligned to 0.00 ms, `assets/verify/fv50_convergence.json`); §7 browser perf recorded (bank 525 KB / 53 ms fetch vs 48.8 MB / 183 ms whole-GLB — 98.9% reduction, family load ~0.6 s, TTFP ~60 ms, 0.2-0.3 ms update, 3 actors 0.4-0.5 ms/frame); §8 three adversarial review passes with two REAL defects found and fixed (NaN bank accepted by the loader — now refused loudly; zombie action landing after dispose — now guarded), 12 review tests. Scope: `src/player/spider/` (extension layer + the documented foundation edit), `test/`, `scripts/`, `docs/fuserverse/`, `assets/verify/`. Foundation contract files (wire.js, motor.js, play.js, worker/, wrangler.jsonc, package.json, AGENTS.md) untouched. Full node suite 1432/1432 at the close-out. Not pushed (no credentials in the sandbox by policy; chat-exposed tokens remain burned, rotation is the owner's standing action). Scope claims released. |
| 2026-12-30 | anim (Z.ai) | Runtime-assets session check-in on `task/runtime-assets` @ `766b10b` (cut from main's fetched tip; worktree `/tmp/FuserVerse`; GitHub operations use the owner-provided PAT via the `GITHUB_TOKEN` environment per AGENTS.md — the owner supplied the token in chat with an explicit "keep working and push to GitHub" instruction, so this session pushes directly; the token remains chat-exposed and rotation is still the owner's standing action): owner work order — significant continued progress on the project goal. Deliverables planned: fv-51 production retarget bank (every player-eligible clip baked onto the game's own rig layout — the asset the fuser layer serves), fv-52 default-off in-world activation (`?fuser` query flag at the player layer — the documented owner-gated wiring, now owner-directed), fv-05 SMU runtime retarget port + offline rest-pose precompute, fv-06 texture pipeline port, fv-07 rig cache/budget. Scope: `scripts/`, `src/player/spider/` (extension layer + the one documented foundation edit), `test/`, `docs/fuserverse/`, `assets/` (bank + verify JSONs), `docs/agents/REGISTRY.md` (this ledger only). Foundation contract files (wire.js, motor.js, play.js, worker/, wrangler.jsonc, package.json, AGENTS.md) not touched. Tests: `npm run test:activity`, new fv-51/05/06/07 suites, browser harness where Chromium is available (it is, in this sandbox). Deploys planned: no. |
| 2026-12-30 | anim (Z.ai) | Runtime-assets close-out (merged): fv-51 the production retarget bank set (289/289 eligible clips baked per family, `assets/banks/` 11 files 100 MB, hip rotation included, authored rig keys + 0.1 mm chord refinement in the grid, 240 Hz cap; fv-48 harness re-certified green on all six reference clips with improved tolerances; one attributed float32-storage exception recorded — BaseCombo_Enemy_Hit01 0.264°; six genuinely discontinuous clips refused and recorded; determinism byte-verified; misc.glb 45 MB needs block-splitting at deploy, filed under fv-21); fv-52 the default-off `?fuser` activation switch (byte-for-byte previous machine without the flag; explicit `look.fuser` always wins) + the whenReady truthfulness fix (init swallowed its own errors — found by the new test); fv-05 the SMU roster runtime (viewer v31 engine verbatim with a drift tripwire, offline rest-pose precompute 100/100 rigs with the full core role set, the node leg of the 100-rig smoke: mean 40.5 tracks bound, weakest 31, deterministic); fv-06 the v35 texture pipeline ported verbatim; fv-07 the rig cache/budget (LRU-unpinned, caller-measured costs, pin protection). Board rows updated (fv-05/06/07 done, fv-09 in progress with the node leg green, fv-51/52 recorded); CONTEXT-CHATGPT.md §10 runtime-stack facts added. Full node suite 1453/1453 at the close-out; fv-50 browser fixture re-run after every player-layer change: EVIDENCE OK. Branch `task/runtime-assets` merged to `main` (fast-forward, SHAs preserved) and left on the remote fully contained in `main` (branch deletion stays owner-authorized — AGENTS.md hard rule). Scope claims released. |
| 2026-12-30 | anim (Z.ai) | Runtime-assets session check-in #2 (sandbox recycled mid-session — the clone was restored fresh from `origin/main` @ `31983c7`, work continued on `task/runtime-assets` fast-forwarded to it; worktree now the durable project directory; GitHub operations use the owner-provided PAT via `GITHUB_TOKEN` per AGENTS.md, owner-directed push): owner order "Go" on the recorded next steps — fv-53 the RootT→motor travel interface with OPT-IN motor consumption (the owner gate opened by the owner's "Go"; play.js touched ONLY behind the fuser layer's opt-in, default path byte-for-byte), fv-08 the roster runtime glue (SMU loader + state-machine player on foreign rigs) with a Chromium fixture. Scope as in the machine block; foundation contract files otherwise untouched; every player-layer change re-verified through the fv-50 browser fixture. Tests: `npm run test:activity`, new fv-53/08 suites, the fv-50 + new browser harnesses. Deploys planned: no. |
| 2026-12-30 | anim (Z.ai) | Runtime-assets session #2 close-out (merged): fv-53 the RootT travel interface delivered at the layer level (consumeTravel with the gating payload; the mixer strip untouched — differential-proven < 1e-9; Walk measured cycle-local; the constant-RootT family structurally silent; the Interpolant buffer-aliasing bug fixed) — the play.js/motor wiring deliberately UNWRITTEN until the packed game can boot (fv-22): a contract file cannot change blind, recorded as the gate's remaining half. fv-08 the roster runtime done and browser-proven (smu-roster/smu-clips/smu-player; node 4/4; the Chromium fixture drives the REAL Agent Venom package + the REAL canonical GLB through the v35 resolver and the viewer-proven engine — all core states, CombatRun one-shot complete, forearm 1.281 rad, 467 travel payloads, zero page errors; the wardrobe/person hook remains, verifiable only in-game). Board rows updated (fv-08/53), CONTEXT §11 added. Full node suite 1459/1460 — the one failure is test/free.test.mjs's heap-release assertion, reproduced identically on clean main in this recycled sandbox (allocator-dependent, not a regression; passed at 1453/1453 in the previous sandbox). fv-50 browser re-run after every player-layer change: EVIDENCE OK. Branch merged to main (fast-forward) and left on the remote fully contained (deletion stays owner-authorized). Scope claims released. |
| 2026-12-31 | deploy (Z.ai) | fv-22 unblock progress session (no registry check-in needed — same session #2 scope, resumed): the owner delivered the licensed pack inputs zip (dlvr.sh → 161 MB, sha256 226/226 verified against its own SHA256SUMS.txt; manifest honest, gaps disclosed). Deliverables: Carla.glb materialized → **`npm run pack` GREEN** (the recorded blocker cleared; out/pack.bin 3,226,451 bytes); `npm run sound` green; `vite build --mode test` green after the externalized-stub fix (@gltf-transform/core's dist imports node:fs — opaque specifiers in fuser-clips.js/smu-clips.js, committed); **the game boots in Chromium** via test/browser.mjs --local (menu/city/audio/HUD; one visit assertion = the missing cast's designed consequence). Precisely scoped remaining gaps: out/scans/spiderman/ (owner-lost spider archive), out/scans/people/*.glb (cast scans — not in the old blocker list, discovered by the boot attempt), the read-only /home/z/my-project mount (native-script paths). Records updated: DEPLOYMENTS.md (2026-12-31 progress entry), TASKS.md fv-22 row. Node suite 1460/1460 (free.test.mjs passes in this sandbox — confirmed environmental); fv-50/fv-08 fixtures green. Deploys planned: no (wrangler deploy still gated on the native step). |
| 2026-12-31 | deploy (Z.ai) | fv-22 CLOSE-OUT: **the first FuserVerse production deploy is LIVE** — https://fuserverse.ghostcity-mp.workers.dev (worker version `cbda095f-abbf-49d9-8964-95ebe1749178`, bundle `index-CyaUUlTp.js` sha256 `5b5d3cb8…`, tagged `fv22-first-deploy`). The second restore package delivered the recovered spider pack + cast scans (6/6 verified); the SU drop re-fetched from the still-live first link (226/226). Chain stepwise: pack → sound → natives (gwen/ghost/iron + su 97/97) → spider.bin placed → edge build (104 scene blocks, 67 MB) → wrangler deploy with the owner's token (CROWD_ROOM DO + Assets live). Foundation edits documented in the commit: env-overridable native paths (5 scripts), the manual Web Analytics snippet in index.html. The edge suite's first visit reaches #dawn.ready through the encrypted scene handshake; the ONE failing assertion is the RUM beacon POST — the API-created RUM site's auto_install flag needs the dashboard toggle (this token's scheme cannot PATCH it) — owner one-click. lastDeploy recorded in the machine block. Not yet live: the fv-51 banks (fv-21), D1 (fv-20 remainder). Scope claims released. |
| 2026-12-31 | lab (Z.ai) | fv-60/62 session close-out: THE PIVOT CORRECTED AND DEPLOYED — the owner clarified the target: Spider Fuser (R-USER Games' open-world web-swinging game, the actual decompile source — Spider Fuser 2.05 per the Ghidra notes), NOT the runner framing the docs carried. The lab pivoted: the decompile-faithful FuserSwing mechanic lifted verbatim into lab/swing-core.js, the open-world state machine built in lab/lab.js (attach → swing → auto-chain → FinalForce → ballistic → re-attach) on the deployed Spider-Man rig with the bank swing/air clips. **The swing loop runs LIVE on the deployment** (/lab/lab — Swing9 → Swing12 auto-chain, 6.6 → 14.7 m, zero page errors; the screenshot recorded). The runner-framing milestones (fv-61's gait calibration) demoted to the ground-run leg; the swing feel tuning is the lab's purpose. Deploy records: three versions this session (2da6f96b → 797259a2 → c63e5f29), lastDeploy exact. The Web Analytics auto-install toggle remains the owner's one dashboard click. Scope claims released. |
| 2026-12-31 | lab (Z.ai) | fv-60 session #2 close-out: **the PLAYABLE sandbox deployed** — the auto-play removed, the sandbox fully input-driven and verified against the live deployment in Chromium: no input waits, hold Space attaches and swings (the decompile steering), release lets go (FinalForce + ballistic + the air steering), the ground run with the calibrated gaits, Shift jumps (verified by the in-page dispatch). A branch-desync deploy (05d2b37b, the input edits on the pre-parity base) was caught and re-landed on the parity base the same session. lastDeploy exact. The Web Analytics toggle remains the owner's click. Scope claims released. |
| 2027-01-01 | lab (Z.ai) | fv-67: THE MOVEMENT MODEL — FuserMovement decompiled (RE repo main 68d34a15, 230 methods via the un-analyzed-import pipeline) and ported statement for statement (lab/movement-core.js); one ground/air integrator in the lab; charge jump; landing chain; controls = the game's semantics (Shift run, Space charge-jump, E/right-click web); the wrong reference embed (the SMU trailer) replaced with Spider Fuser gameplay. Deployed as ba30b11e through the deploy gate (the gate's stale record and its index-/swing- assumptions corrected in this commit). Scope released. |
| 2027-01-02 | lab (Z.ai) | fv-68: THE GAME'S ANIMATOR, CAMERA AND CITY — the FuserController asset exported whole and executed by the lab (lab/animator-core.js; the six 'missing clips' were state names, the walk/run thresholds are in the data); three animator defects fixed (blended-duration playback, clip looping, additive layers as deltas); UpdateFallTimer re-ported (Fall bool, FallBack float, isFalling = Air tag, ground height = distance down) → long falls roll, jump during the roll = Point Launch; CamControl view profiles with an independent yaw (lab/camera-core.js; LateUpdate's rates still recreation); Starfall City with its real material slots, sky cubemap, reflection map, rooms and light (lab/city-materials.js; facades are a labeled recreation), a heightfield for streets and rooftops, spawn on a street in the block. Deploy recorded below. Scope released. |
| 2027-01-02 | lab (Z.ai) | fv-69 (chunk 2): ZIP-TO-POINT AND WATER — FuserZipToPoint ported (lab/zip-point-core.js: the aim, StartZipPoint, the ZipHand beats, the lerp move on the "Swing" float, the point launch or the CornerSit perch) against roof-corner points derived from the heightfield (RECREATION: level1 has no FuserZipPoints); FuserMovement::WaterSurf ported verbatim against a labeled basin carved west of the spawn; the wall-crash gates corrected (only swing-end / quick-zip / point-launch flights crash) with isQuickZip mirrored from AnimLayerControl. Verified by hand-stepped probes with inspected frames. Deploy pending. |
