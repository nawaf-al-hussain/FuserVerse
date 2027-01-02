
# CONTEXT-CHATGPT — complete context for the ChatGPT companion

This document gives the owner's ChatGPT session everything it needs to review
FuserVerse work and issue orders. It was written 2026-12-28 at repo bootstrap.
When material facts change (deploys, milestones, new lessons), update this file
in the same session — ChatGPT reads this, not chat history.

---

## 1. The project in one paragraph

**FuserVerse** (this repo, `nawaf-al-hussain/FuserVerse`) is a browser game that
fuses three reverse-engineering threads: the **Swingverse** game foundation
(from `nawaf-al-hussain/earthtojake`, itself a downstream of the upstream
`earthtojake/swingverse` — painterly open-world Brooklyn, Three.js, Cloudflare
Workers multiplayer), the **Spider Fuser** animation library (357 clips reverse-
engineered from *Spider-Man Unlimited* by `nawaf-al-hussain/SpideyReverseEng`),
and the **100-model Spider-Man Unlimited roster**. Goal: the complete 1:1 Spider
Fuser gameplay mechanics, played by SMU models, in the Swingverse world at
Swingverse quality, in the browser, deployed on Cloudflare, multiplayer-ready.

## 2. The three repos and their state (as of 2026-12-28)

| Repo | What it holds | State |
| --- | --- | --- |
| `nawaf-al-hussain/SpideyReverseEng` | The reverse-engineering project: asset pipeline, asset viewer site on GitHub Pages | LIVE and protected. gh-pages serving **v35** (SMU texture repair, deployed 2026-12-28). GLB `a1407780` byte-stable across deploys. **Do not break.** |
| `nawaf-al-hussain/earthtojake` | The Swingverse downstream (EarthToJake): its own identity, roadmap, multiplayer; 33+ recorded deploys on Cloudflare | LIVE, actively developed by its own agent crews. FuserVerse bootstrapped from its tip (`e4bbe48`, the noir task cut, 2026-12-27) — read-only reference from FuserVerse's side. |
| `nawaf-al-hussain/FuserVerse` | The fusion game (this repo) | On `main` @ `fc57083` + corrective-session commits: foundation + assets + viewer + docs, with the bookkeeping repaired (registry `lastDeploy: null`; the swing snapshot kept as `foundationReferenceBaseline`, reference-only — see the correction record in `docs/build/DEPLOYMENTS.md`). **Never deployed** — no FuserVerse worker exists; the first deploy is blocked on licensed pack inputs (fv-22). Chat-exposed tokens are burned and rotation-due (registry rule 7). |

## 3. Asset inventory (all verified at bootstrap)

- `assets/spiderman-animations.glb` — 51.8 MB, 344 baked clips of the 357-catalog
  library. data.json labels: 237 RootT root-motion / 48 in-place / 72 unlabeled;
  the measured fv-47 census classifies 242 animated RootT / 42 constant-root /
  5 trackless character / 55 camera / 13 non-baked, 289 player-eligible. The
  per-clip reconciliation (`assets/verify/fv47_reconciliation.json`) resolves the
  two views clip by clip — the old "72 non-character" shorthand mixed 55 camera
  clips, 13 never-baked clips and 4 character clips without root tracks. sha256[:8]
  `a1407780`.
- `assets/data.json` — clip catalog: name, duration, quality, loop, layer/state,
  rootMotion class + rootCurve/rootSource/rootNote per clip.
- `assets/smu.json` — 100 SMU models (categories; dir/dae/tex/files[] per model).
- `assets/smu_models/` — 100 packages (Collada + textures, ~185 MB, 124 texture
  files).
- `assets/models/` — Spider Fuser world props (~45 MB GLBs: highrises, trains,
  subway, piers, props, `Spider_Fuser.glb`, `Mr.Fuser.glb`, …).
- `viewer/` — the QA viewer (adapted paths; plays every clip on every rig; v35
  texture-repair layer included).
- `src/player/spider/fuser-*.js` — the P1 native-player animation stack
  (2026-12-29): `fuser-clips.js` (the isomorphic 357-clip loader — family
  subsets, eligibility, explicit failures), `fuser-states.js` (the 21-state
  authentic mapping + the action→state derivation), `fuser-layer.js` (the
  runtime layer inside `makeSpiderPlayer` — lazy family loading, clip
  activation, crossfades, the RootT-ownership strip: XZ travel never applied,
  body height rides Y), `fuser-bank-web.js` (the browser bank source through
  the page's own GLTFLoader). Wired through the production player lifecycle
  and proven in a real browser by `test/fv50-fixture.html` +
  `test/fv50-browser.mjs` on the generated rig-layout fixture
  (`scripts/fv50_fixture_pack.mjs` → out/fv50_fixture.glb). RootT→motor
  displacement stays behind its owner-approval gate; travelConsumed is false
  by construction.

## 4. What was already achieved before FuserVerse existed

The sibling project SpideyReverseEng went through versions v27→v35:

- **v27**: animation GLB final (root-motion classification via restored-bundle
  curve census; RootT ordering re-derived; 17 catalog clips relabeled; foot
  validation within millimeters of a Unity export).
- **v29–v32**: the SMU integration — all 100 models import and every animation
  family retargets onto them (frame conjugation + full-frame per-bone
  alignment). Verified in production: 8 models × 8 animation families, zero
  errors, 100-rig skeleton census 0.00° error.
- **v34**: cinematic additions (deployed).
- **v35** (deployed 2026-12-28): fixed "some SMU models render black" — broken
  DAE texture references (absolute Windows paths, id-style names, 3ds Max
  suffixes) 404'd → incomplete textures → black. Fix: per-package texture
  resolver (basename matching against `smu.json.files[]`) + post-decode sanity
  pass. Live verification: 124/124 texture files 200 on production, browser
  harness clean, Homecoming renders + animates.

Full process document: `docs/SMU-INTEGRATION-FULL-PROCESS-V29-V32.md` on the
sibling tree (147 lines: root causes, fixes, 7 lessons, 5 key findings).

## 5. Lessons learned (carry these into every review)

1. **Verify in the world frame, not local space** — the v30 "angle validation"
   passed while bones were actually rotated 73–148°; bone world-frame measurement
   exposed it. Review claims of "aligned" by asking *in which frame measured*.
2. **Sampling can phase-lock** — a "stuck at 0.316" report was a sampling
   artifact (0.400 s glide cycle sampled at exact multiples). Irregular
   three-phase sampling fixed the false negative. Review "it's stuck" claims by
   asking for the sampling interval.
3. **Publish gates catch sandbox rollbacks** — the sibling's fetch-list diff
   gate twice caught a sandbox rewinding deployed files. FuserVerse's equivalent:
   preflight + deploy ledger (`lastDeploy` in the registry).
4. **Backups before every deploy-tree change** — versioned
   `ghpages-backup-vNN-*` + `BACKUP_SHA.txt` (prod head, GLB hash, date). Keep
   this discipline here for any production change.
5. **Never trust "the tool passed it"** — rerun the harness in the session that
   claims success.
6. **Deploy scripts can rot silently** — the v35 deploy was staged and verified
   in-session but never executed, and a later edit had broken the script's shell
   quoting (caught only when finally run). Verify the deploy path executes, not
   just that it exists.
7. **Report what was NOT verified** — every report must list the unverified
   surface. ChatGPT should treat missing "not verified" sections as a report
   defect.
8. **Registry fields mean exactly what the schema says** — `lastDeploy`
   briefly held another repo's baseline so a staleness check could pass; a
   FuserVerse record that breaks whenever a sibling project ships is not a
   FuserVerse record. The fix was honest (null + a labelled reference field),
   not another paper-over.
9. **Attribute-only reference scans miss importmaps** — the v35 incident's
   blind spot: importmap module specifiers live in a JSON blob with no
   `href=`/`src=` attributes, so the publish gate never saw them. A gate must
   resolve every specifier on disk AND keep an explicit presence list
   (`three.core.js` is referenced by nothing but `three.module.js` — only the
   presence list catches it).
10. **Force-pushed deploy branches destroy audit history** — the sibling's
    gh-pages holds exactly one commit by design, so an incident audit has no
    prior state to compare against. Keep the in-repo deploy ledger
    (`DEPLOYMENTS.md`) complete, or stop force-pushing (owner call).
11. **Chat-exposed credentials are burned material** — never use, verify,
    transmit or store them (transmitting a possibly-live token to any service
    is prohibited handling of compromised material). The only compliant
    handling is owner-side rotation; sessions operate credential-free
    (registry rule 7), and pushes happen owner-side or from a properly
    provisioned session.

## 6. Hard constraints (unchallengeable)

1. **npm pipeline is the sole data source** for animation/asset data; no manual
   weight or clip edits; approximations labeled "recreation" with measurements.
2. **Foundation contracts are protected**: wire protocol, motor modes, game
   loop, Worker API, D1 schema (see `AGENTS.md` two-layer rule).
3. **Multiple agents work simultaneously**: registry claims exclusive; preflight
   enforced; one mainline; task branches `task/<topic>` only.
4. **Secrets never in repo/chat/issues**; GitHub ops via `GITHUB_TOKEN` env only;
   a leaked credential is revoked immediately.
5. **Commit messages never mention takedown matters.**
6. **SpideyReverseEng stays live and unbroken**; FuserVerse never pushes there.
7. **The browser is the platform**; static assets + Worker only.

## 7. Current status & next actions (bootstrap day)

Done at bootstrap (2026-12-28):
- Repo created; foundation + assets + viewer pushed to `main` (two commits:
  code+docs, then assets).
- Docs complete: PROJECT-GOAL, SCOPE, TECH-STACK, ROADMAP, GAMEPLAY-SPEC,
  ASSET-PIPELINE, TASKS, this file; AGENTS.md; registry reset for FuserVerse.
- v35 texture fix deployed and live-verified on SpideyReverseEng (the reported
  black-model defect).

Pending (in roadmap order):
- **P1** (`fv-01…`): 357 clips driving the native player state machine in-game.
- **P2**: SMU roster playable in-world (retarget at game budgets + roster UI).
- **P3**: mechanics 1:1 per `GAMEPLAY-SPEC.md` (owner decisions needed on the
  three open questions listed there — combat chains, base-life gimmicks, mobile
  controls).
- **P4**: Cloudflare deploy — **blocked on licensed pack inputs** (fv-22:
  `out/scans/Carla.glb` and the SU character drop are not available in this
  environment): run the gated chain where the character sources exist, or
  supply the pack inputs. D1 `fuserverse-play` remains an owner call
  (`wrangler.jsonc` prepared with a commented block; never reuse the sibling's
  database id). Tokens pasted in chat are burned and due for rotation —
  credentials never travel through chat (registry rule 7).
- **P5**: multiplayer extension of the wire for mechanic states.

## 7a. Corrective session (2026-12-28)

The owner's corrective work order (P0 audit → P3 report) ran on an anonymous
clone of `main` @ `fc57083` — **no credentials used, requested, transmitted or
stored** (registry rule 7); nothing deployed; sibling repos untouched; no
force pushes; no gameplay implementation.

- **P0 — audit:** the v35 incident's mechanism is now documented from records
  (importmap specifiers invisible to an attribute-only `href=`/`src=` scan;
  the revised publish gate demonstrably rejects a tree missing the three.js
  runtime trio — 13 problems, exit 1 — and passes the restored tree). Process
  finding recorded: the gh-pages force-push design orphans deploy history;
  keep DEPLOYMENTS.md as the persisted ledger (done) or stop force-pushing
  (owner call). Secret scan over the repo's full history: zero token material.
- **P1 — bookkeeping (fv-43):** the registry conflation is repaired (see the
  correction record in `DEPLOYMENTS.md`); `deploy:check` now exits 2
  (intended) until the first real deploy. Preflight schema drift filed as
  fv-45 (foundation layer — owner approval required, not changed).
- **P2 — revalidation @ `fc57083`:** GLB `a1407780` (51,182,712 B); `data.json`
  357 clips / modelsTotal 325 / 93 shipped, all 93 files on disk; `smu.json`
  100 models / 100 DAEs / 124 textures with every `files[]` entry present;
  world props 93 GLBs (46,402,867 B). Node suite **1334/1334** after fv-46
  (two README-reading tests failed at base — a bootstrap regression, not
  environment). Build/pack chain blocked on licensed inputs (fv-22);
  everything upstream of `pack` green. Viewer playback re-verified (Agent
  Venom tex `{fixed:1, broken:0}` bind 41/41; Homecoming 31/41 known-partial
  rig; 0 errors / 0 404s).
- **P3 — architecture report:**
  `docs/fuserverse/ANIMATION-ARCHITECTURE-REPORT.md` (analysis only — no P1
  code). One flagged decision requires owner review before any
  implementation: bridge-driven clip data vs engine-layout clips.
- **fv-44 / fv-46:** viewer SMU dir remap fixed on this tree; the README's
  foundation game-surface section restored verbatim (fixes the two doc
  tests).

Honest limit: the corrective session's commits lived only in the sandbox and
were lost to a session recycle before push; they are re-landed from the
persisted session report (`download/FUSERVERSE-CORRECTIVE-SESSION-REPORT.md`)
— same content and intent, new commit SHAs. Landing happens owner-side (from
the push bundle) or from a properly provisioned session; credentials never
re-enter chat.

## 8. How ChatGPT should review (suggested protocol)

1. Read the agent's task report against [`TASKS.md`](TASKS.md) rows and the
   `AGENTS.md` "definition of done" — evidence (files, commits, commands,
   pass/fail) must be specific; "should work" is a fail.
2. Check the two-layer rule: did the change touch foundation contracts? If yes,
   was notice given in the registry and docs updated?
3. Check honesty markers: approximations labeled, disclosures present, "not
   verified" listed.
4. Check the numbers: any claim of "verified" must name the harness and the
   result counts (e.g., "tex.broken === 0 across 100 rigs").
5. Issue orders as task assignments with scope claims (registry-shaped), or as
   policy edits (docs), never as direct pushes.
6. Escalate to the owner anything requiring secrets, production settings, scope
   changes, or cross-repo touches.

## 9. Glossary

- **RootT / RootQ**: the game's authored root translation/rotation curves.
  RootT drives travel (× humanScale); RootQ is withheld (misrotates 32–42°).
- **RM badge**: per-clip root-motion classification (a clip is RM exactly when
  the game authored moving RootT curves).
- **Retarget**: the SMU-rig → native-skeleton animation transfer (frame
  conjugation + per-bone alignment; reference `viewer/utils/smu-retarget.js`).
- **Crowd**: the foundation's multiplayer system (Durable Object rooms, 20 Hz
  states, 21-byte wire).
- **Preflight**: `npm run agent:preflight` — the mechanical session gate.
- **Foundation**: the Swingverse codebase this repo starts from.
- **FuserVerse layer**: the fusion work on top (assets/, viewer/, spider
  extensions, docs/fuserverse/).

## 10. Runtime stack facts (2026-12-30 session, fv-51/52 + fv-05/06/07)

What the game actually loads and plays now, all committed on
`task/runtime-assets` (merged to `main` at close-out):

- **The production bank set** (`assets/banks/<family>.glb`, fv-51): 289/289
  player-eligible clips baked onto the game's own rig layout — hip rotation
  included (the fv-50 fixture writer dropped it), hip position
  rest-referenced, authored rig-path keys pinned in the bake grid plus
  chord refinement to 0.1 mm, adaptive cap 240 Hz. Per-family so a runtime
  fetches only what a state needs (fv-49's winning strategy) and each file
  stays servable — except `misc.glb` (45 MB) and `cinematic.glb` (20 MB),
  which need the foundation's block-splitting at deploy (fv-21). The bake
  lives in `scripts/fv51_bank_pack.mjs` (deterministic; re-runnable from
  committed sources only); the fv-48 harness re-certified green on the six
  reference clips with improved tolerances.
- **The activation switch** (`?fuser`, fv-52): no flag — the player is
  byte-for-byte the previous machine; `?fuser` — the bank set loads per
  family through the same fuser layer the fixture proved. Explicit
  `look.fuser` always wins. `whenReady` now reports truthfully (the fv-50
  init swallowed its own errors — found by the new test, fixed).
- **The SMU roster runtime** (fv-05/06/07): the viewer's v31 retarget engine
  verbatim in `src/player/spider/smu-retarget.js` (drift tripwire vs the
  viewer source in the test), the offline rest-pose precompute
  (`assets/verify/smu_restposes.json` — 100/100 rigs, full core role set on
  every rig), the v35 texture repair (`smu-textures.js`), and the rig cache
  (`smu-cache.js`: LRU-unpinned eviction, caller-measured byte costs,
  pin protection, explicit freed counts). The node leg of the 100-rig smoke
  is green: mean 40.5 tracks bound per rig, weakest 31 (Spider-Gwen — the
  viewer's own number).
- **What this unblocks next**: fv-08 (roster UI — the selection point passes
  a per-figure bank/clip path through the retarget) and the in-game browser
  legs (fv-09's rendered leg, the RootT→motor consumption gate, deployment).
  The mixer still strips RootT XZ travel — that owner gate is untouched.

## 11. Session #2 facts (2026-12-30, fv-53 + fv-08)

- **The travel gate, delivered half-way on purpose**: the fuser layer now has
  `consumeTravel(fn)` — the authored hip-path delta per frame, with the
  measured class attached, from the bank-faithful track; the mixer's XZ strip
  is untouched (differential-proven). Two data findings matter for the motor
  wiring: Walk (and every cycle-local loop) carries net-zero per-loop travel —
  the movement code owns forward travel at the pace; the constant-RootT family
  produces EXACTLY zero deltas (structurally silent). The play.js/motor wiring
  is one call but stays unwritten until the packed game boots (fv-22): a
  contract file cannot be changed blind.
- **The roster runtime is real**: a real Spider-Man Unlimited figure (Agent
  Venom) plays the authentic state machine in Chromium through the whole
  pipeline — v35 texture repair, the viewer's retarget engine per clip, the
  foundation's crossfades and pace, 467 travel payloads — zero page errors.
  What remains for the roster in the game is the wardrobe/person hook
  (foundation UI) and the in-game boot (fv-22).
- **Known environment quirk**: `test/free.test.mjs`'s heap-release assertion
  fails in THIS recycled sandbox identically on clean `main` — allocator
  behavior, not a regression (fails the same with the session's changes
  stashed). It passed in the previous sandbox at 1453/1453.

## 12. The pivot (2026-12-31, owner-directed)

The owner played the deployed ?fuser activation and the verdict: the
animations feel wrong *by construction* — authentic clips over the foreign
Swingverse motor, with every feel-critical system (root-motion-driven
movement, the decompiled swing, blend trees) still behind its gate. The
pivot, owner-directed: **the mechanics lab first, Swingverse integration
second**. The lab (lab/) runs the game's own rig and clips with the movement
driven by the game's own systems, calibrated against side-by-side reference
gameplay (YouTube embeds in the lab page), desktop-keyboard first. Only a
lab-signed-off movement model gets ported into Swingverse as a documented
contract change.

Track-format findings the lab surfaced (new, measured):
- The shipped FuserRig.position tracks interleave THREE key streams: the
  avatar-motion path (metres — the fv-16 formula's output), the rig's
  constant world bind placement (~297.8, 40.5, -773), and exact-zero rest
  keys — mixed with duplicate times. Playback must filter to the motion
  stream (the lab's sanitizeRootTrack).
- The locomotion clips (Walk/Sprint/CombatRun/Idle/Crouch) are muscle-hips
  IN-PLACE: the body's local cycle motion only — the game's movement code
  owned the travel. The game's run speeds therefore live in the movement
  code (the decompile), not the clips; the lab calibrates them against the
  reference video and records the values as movement constants.
- The canonical GLB's bind: the FuserRig placement is pure placement (the
  hierarchy is already metres); frustum culling must be off (the geometry's
  bounding sphere sits at the bind offset).

## 13. The rendering parity finding (2026-12-31)

The owner's "wrong bones move" report resolved by comparing the lab against
the proven viewer side-by-side: the canonical GLB ships THREE meshes (the
Spider Fuser suit + the PizzaBag prop + the WebWings glider — the props ride
the pizza/glide mechanics), the rig's bind placement is pure placement (the
hierarchy is metres), and the lab must port the viewer's display
normalization verbatim (the bones-trust bbox → the 1.7-unit scale → the
feet re-centered). After the fix the lab renders IDENTICALLY to
nawaf-al-hussain.github.io/SpideyReverseEng — the same Pizza-Delivery suit
variant the extraction shipped (the game swaps whole meshes per suit; the
classic red/blue is a suit-swap asset in the roster's own suit system). The
lab's animation parity with the proven viewer is the new baseline: any
future divergence is a lab bug, not an asset question.

## 14. The movement model lands (2027-01-01, fv-67)

The blocker was never the reverse engineering — it was that the decompile of
`FuserMovement` had never been exported. The RE repo's first batch (772
methods) covered FuserController/FuserSwing/FuserGlide/FuserWallCrawl but not
the class that holds the ground/air movement. Full Ghidra auto-analysis of the
46 MB `libil2cpp.so` does not complete on a small machine (it timed out on the
owner's machine after an hour and stalls outright in a 2-CPU sandbox), so the
second batch was produced without it: `-noanalysis` import (~10 s), import the
135,941-method symbol map as labels, create functions only at the targets and
their direct callees, decompile, then annotate float literals / metadata slots
/ field names from the Il2CppDumper tables. 230 methods across 34 classes
landed on SpideyReverseEng `main` (68d34a15) with the pipeline scripts
(`CreateCalleeFunctions.java`, `annotate_decomp.py`, `ghidra_inputs.py`) and
the README's Route A. A follow-up batch added InputManager, GroundCheck,
FuserSkills and CamControl resets.

Facts every future session must know (the readable reconstruction is
`docs/spiderfuser-decompile/FuserMovement.md`):

- **Ground speed is not the traversal speed.** The body moves along its
  facing: `forward × speed × clamp01(Animator "Speed")` with speed =
  JogSpeed 2.0 (grounded, no Run), SprintSpeed 9.0 (Run held, or airborne),
  SwimSpeed 7.0 (water). The Speed parameter walks toward `run ? 2·mag : mag`
  at 4/s. The earlier lab (fv-64/65) moved the body at the traversal speed
  (1…10) — that is why it never felt like the game.
- The facing turns toward the input at 300°/s grounded, 200°/s airborne,
  100°/s in water.
- `_gravity` is the vertical velocity. Airborne: `+= −15 ×
  GravitySpeedFallOff(traversal) × dt`; the curve is the serialized Hermite
  1.0 → 1.65 over the traversal normalization.
- The jump is **charge-on-hold, launch-on-release** (`Jump_State` 1/2/3):
  `_gravity = 10.5 + hold × 14.5` (JumpHeight 7 × 1.5 … 25). A tap is 10.5 m/s,
  a full 2 s hold is 25 m/s. The hold pose (`Jump_Hold`) fades in after 0.2 s.
- Impulses live in `force`, moved and dumped exponentially: 15/s grounded,
  1.5/s falling, 0.75/s otherwise. The swing release writes `force` and
  `_gravity` (FuserSwing::FinalForce / UpdateSwing).
- Landing clip: Speed < 0.3 → `Land`, else `LandAdd`; `rollLand`/`forceRoll` →
  `Roll_Land`; `FallBack` < 0.4 → `Roll_Land_Back`; and `Land_Impact` (air
  layer off, camera shake, ground impact) unless a pending roll landing has
  counted 0.55 s of passive fall.
- `UpdateTraversalSpeed` corrected: falling +0.5/s, grounded −10/s, ground
  decay −0.1/s (−1.0/s right after a swing end), swing-end −0.75/s. It feeds
  only the gravity falloff and the swing's speed curve now.
- Input: `Run` is a held button; `Zip` is a **double-tap of Jump within 0.5 s**.
- This library build lacks `Jump_Front`, `Jump_Hold`, `Land_Impact`,
  `Roll_Land`, `Fall_Loop` and `Run`; the lab maps each to the same-role clip
  it has (`CLIP_FALLBACK` in lab/lab.js). The locomotion blend-tree
  thresholds are not in the exported tables — the lab blends by matching
  measured gait speeds to the real ground speed (labeled recreation).

The lab's controls are the game's semantics on a keyboard: WASD move, Shift
run, Space jump (hold = charge), E / right-click web. The lab page's reference
embed now points at actual Spider Fuser gameplay (it had been the Marvel
Spider-Man Unlimited trailer — the wrong game).

Still open from the decompile: Point Launch from a roll (needs the roll
state), the wall-crash landing, water, the hero-landing effects, the interior
pads, and the zip-to-point (FuserZipToPoint is now decompiled, 24 methods).

## 15. The game's animator, camera and city (2027-01-02, fv-68)

- The six "missing clips" of fv-67 were Animator **state** names, not clips: the FuserController asset (11 layers, 218 states) is now exported whole (`lab-assets/controller.json`) and executed by `lab/animator-core.js`, so the lab picks clips exactly as the game does — including the walk/run thresholds the owner asked about (Idle 0 · Walk 1 · Sprint 2 on the Speed parameter; they were in the data all along).
- Probing the animator exposed three defects worth remembering: a blend-tree state's length is the **weight-blended** duration of its clips (not the longest clip), paused clip times must wrap at the clip's end, and Unity's additive layers must be applied as deltas, never as scaled overrides.
- `FuserMovement::UpdateFallTimer` was re-read: the `Fall` bool comes from a near-ground timer (within 15 m, 0.4 s → a roll landing), `FallBack` is a float, `isFalling` mirrors the `Air` tag, `GroundCheck.height` is the distance down to the ground. With these right, a long fall ends in `Roll_Land` and a jump pressed during the roll is the Point Launch (16 m/s up, force 60).
- Starfall City's look lives in compiled shaders; the lab recreates the facades from the materials' serialized parameters and uses the game's own sky cubemap, reflection map, room interiors, material slots and light. Everything recreated is labeled.
- The software renderer used for checks needs seconds per frame at full resolution; probes run at a reduced pixel ratio and the frame function can be stepped by hand (`window.__dbg.step`) for deterministic gait and landing tests.

## 16. The game's swing, crash, zips and water (2027-01-02, fv-69)

- The lab's swing is now `FuserSwing` itself: the serialized constructor values, the three designer curves and the style table are exported from the game data (`lab-assets/swing.json`) and `StartSwingMechanism` / `SwingMechanism` / `UpdateSwing` / `SwingEnd` run the decompile's formulas. Only the swing-assist blend target is a labeled recreation.
- The wall crash taught a lesson about Ghidra's nested `if`s: a first port crashed on every plain fall because the gates were read inverted. The game checks the crash only while quick-zipping, in a swing end without run, after a point launch or in the SwingEnd state — i.e. swinging or zipping into a facade. The landing out of a crash is a roll (`Fuser::CheckCrashFall` releases the air layer and sets the roll flags).
- The air zip (jump double-tap) and the zip-to-point (aimed roof corners) are two different systems: `FuserSwing::UpdateAirZip` + the `<ZipForce>d__59` coroutine, and `FuserZipToPoint` + its `<ZipHand>d__25` coroutine. Both are ported with their beats (0.1 s → web line, 0.3 s → the move; 0.2 s → web, 0.2 s → the launch).
- The loaded city block has no `FuserZipPoints` (all 2,853 sit in scene level2) and no water; the lab derives roof-corner points from its heightfield and carves a basin west of the spawn — both labeled recreations, so the game's code can be exercised against something.
- Probes now step a full presented frame (`window.__dbg.frame`) with a simulation clock, so camera, web line, HUD and cooldowns behave under hand-stepping exactly as they do live.

## 17. The game's camera, the zip spin, water and speed lines (2027-01-02, fv-70)

- `CamControl::LateUpdate` was decompiled and ported step for step (`lab/camera-core.js`): the rotation slerps at dt×10 toward Euler(pitch + swingPitch, yaw, roll), the FOV eases at dt×8 toward `properties.fov + Velocity × multiplier` (`Velocity` is clamp01(Swing)×7+3 while swinging, the character's speed otherwise; `_velFOV` eases at dt×7), the collision result blends in at dt×4, `PitchLock` clamps −75/75 (0x80 → −75/89, WallCrawling → −65/65) with a 0 lower bound in water, and `AutoCenter` is a dot-product pull (×strength × −10 yaw / −20 pitch) that the game applies while swinging (0.1), water-surfing (0.1) and at the zip-top / crawl-top poses — **there is no auto-center on the ground**; the lab's own ground auto-center was removed. A Unity→three.js mapping detail: the game's positive pitch looks down and its right vector is left-handed, so the lab builds its camera rotation as Euler(−pitch, yaw + 180°, −roll) and negates `right` in the dot products; the first port looked upward and the probe frames showed it.
- `UpdateCameraProperties` (≈900 compact lines) was read for the states the lab has: Air falling without the swing-end flag switches to the Fall profile and drifts the pitch down at 45°/s; Swinging drives `UpdateSwingAngle` (the Swing profile's offset.y −0.2→−0.8 and fov 50→70 by the Swing float, pitch → 15 at dt×4, swingPitch → t × (bodyPitch − 65) + 30 at dt×8), a 0.1 yaw pull and a roll of bodyRoll/3 (±20); ZipToPoint frames the character (pitch → 3, yaw → the character's − 5, at dt×6 while the camera is clear of geometry; fov 45 or 30 by the same test); Crouch/corner idle uses the Cit profile. `UpdateOriginOffset` lifts the pivot 1.8 (×2 in water; 2.3 + a camera-forward term while falling) at 2/s. The Combat / Gliding / Interaction / WallCrawling branches are not ported.
- `FuserZipMove` is a scene component beside the `FuserZipPoints`: `MovePath[]` with A/B/WebAttach/UI points, 5.5 m below the zip point; `PossiblePath` picks the path facing the camera (dot > 0.5) and the zip's arrival then runs `<ZipSpin>d__26` instead of the perch: the character spins to face the path while travelling to B (t += dt×0.9, rotation Lerp t×10), the camera ignores colliders, SpeedLines.Weight = 0.5, and the end launches forward × 15. 50 of the 55 components share one 4-way pattern (7.5 m along ±x/±z); the loaded block has none, so the lab attaches that pattern to its derived roof points and only offers a path whose end is in open air (RECREATION of placement). The ZipSpin state plays the extracted ZipTank clip at 1.5×; `isZipSpin` reads the state's name on layer 1, current or incoming (the state carries no tag and the coroutine starts it with a crossfade); the coroutine ends early when the clip stops.
- `WaterParticle`: foam on entering water (audio pitch 0.9–1.1), jet foam while surfing (volume = `_initalSprayVolume`, fading after the jet stops). The game's audio had already been extracted (254 wavs in SpideyReverseEng/assets/audio); `Waterlapping`, `WaterSpray` and `WaterDive` are encoded to mp3 under `lab-assets/audio/` and served by a new Worker rule. The AudioSource components are built-in types and absent from the dump, so which clip sits on which source is inferred from the names (labeled). The particle looks are RECREATION.
- `SpeedLines::Update` is verbatim (Weight decays at 1.25/s, the current weight eases at 7/s, the vignette alpha follows it, the emission rate is round(w×200)); the streak field (half additive white, half dark) stands in for the unextracted prefab and shader. *(Corrected in fv-71, §18: the segments were parented to the camera, which was not in the scene graph, so they were never drawn — the fv-70 speed-line frame showed no streaks and the claim that they were verified was wrong.)* Gameplay hooks: zip start/arrival 1/0, the zip spin 0.5, the falling value `|gravity| × 0.03` as a floor.
- Animation fixes in this pass: `AnimLayerControl` mirrors and layer weights on the game's rates (the static 0.0 and 0.03 read from the binary), the swing hand IK on each style's `HandIK` curve (Unity's weighted Bezier evaluation, the weight clamped to 1), and the swing root rotation applied in full — the lab had kept only its yaw, so the body never pitched or rolled along the arc.
- Tooling lessons: `/tmp` can be wiped mid-session (the APK and Ghidra vanished during this pass; the JDK stayed) — anything needed later belongs under the workspace, and the extracted audio / MonoBehaviour dumps in the RE repo should be checked before re-downloading. Every new lab asset path needs a `worker/files.js` rule or the build fails its "served as the Worker would" check; the local server must be restarted after editing it. Probes must run through the background runner.

## 18. The remaining camera branches, the collision, the FOV pulse and the particle prefabs (2027-01-02, fv-71)

- The lab's state table is now the game's `Fuser.state` enum (Locomotion 1, Air 2, WallCrawling 4, ZipToPoint 8, Crouch 0x10, Combat 0x20, Swinging 0x40, Gliding 0x80, Interaction 0x100). Two earlier readings were corrected by it: the swing end is **not** a state (`UpdateSwing`'s full end sets Air, stops the web line and plays the SwingEnd clip on layer 1; `isSwingEnd` mirrors the clip, and the Air camera skips its fall drift while it plays), and 0x80 is the glider (the `Mode` 2 / `WindAdd` 1 / `UpdateMovement` early-out all belong to gliding). The lab had `SwingEnd = 0x80`.
- `UpdateCameraProperties`' remaining branches are ported and measured with `window.__camOverride` (the lab has no wall-crawl, combat, glider or slingshot mechanics, so the inputs are forced): WallCrawling (profile 3, offset.y follows the pitch, the pitch drifts up at 45°/s to −60 while crawling slowly, `crawlOnce` at 60°/s with the yaw pulled to the body), Combat (profile 8; `additionalValues` are [z, z finisher, fov 45, fov finisher 35, y, y finisher]; the view turns to the target at dt×3 / dt×1.5 while fighting, and the finisher locks the stick — `_dontRotate`), Gliding (profile 11, fov 50 → 70 by `X_OFFSET`, +15 while `Glide_Start` plays, pitch to the body + 18 or + 35, `SpeedLines.Weight = X_OFFSET`) and Interaction (the Slingshot profile [35, 55, 3.7, 2.5] by the hold time, pitch → −5, a 0.2 yaw pull with +15°). `FuserController::Velocity` caps the FOV's speed term at `SprintSpeed` (9) outside the swing; the lab had fed its raw swing speed (110 m/s → a 180° FOV at the swing end).
- `AdvCamCollision::CameraCollision` (the serialized method 3) is verbatim: a sphere cast (radius `factorPI` 0.1) pulls the camera to the first hit, four near-plane corner line casts pull it further, and a final centre line cast pushes the result off the surface along `up × (B × dot(up, n)) + right × (A × dot(right, n))`. Two things the decompile hid until this pass: the statics slot in the push-out is `Vector3.upVector` (Vector3's laid-out statics run zero, one, up, down, left, right, forward — which also resolves `AutoCenter`'s unresolved slot as `forwardVector`), and the corner half-sizes are `near × tan(fov / 0.1)` — with Unity's fieldOfView in degrees that is `tan(~600 rad)`, a 1–2 cm value, so the corner pass is practically a no-op and the `Mathf.Min(near, A, B)` the function computes is never read. The lab's raycast has no radius, so the sphere cast is emulated as `hit.distance − 0.1` (exact head-on; RECREATION on oblique surfaces). Measured: with the character 1.2 m from a facade and the camera wanting to sit behind it, the camera stops 0.10 m in front of the wall (2.1 m from the character instead of 4.4 m); `colliding` stays false, as in the game after a sphere-cast pull.
- `PulseEvent::Update` is verbatim (`value = amplitude × curve(clamp01(1 − timeLeft / duration))`), the curves are `AddInOutEvent`'s `EaseInOut` keys, and `ValuePulseModifier` lerps the sum at its 15/s: the Point Launch pulse (20.5, 1.2 s, out 0.15) measures 6.2 at 0.10 s, 16.0 at 0.18 s, 20.5 at 0.85 s, 15.4 at 1.2 s, 0 at 1.68 s. The earlier linear in/out ramp is gone.
- The particle prefabs are exported (`SpideyReverseEng/scripts/export_particles.py` → `lab-assets/particles.json` + textures): the WaterParticle prefab's `_Foam` (horizontal billboards, `Liquid02`, life 1 s, size 5–10, 2/s + 1/m), `_JetFoam` (stretched billboards, `Liquid01_tiled`, life 0.2 s, 20/s), `_WaterSplash` (15 particles in three bursts) and the SpeedLines `SpeedParticles` (100, life 0.2 s, 200/s) plus the `Vignette` sprite. `lab/fx-core.js` drives them from that data. The shaders: UnityPy cannot export the two stock shaders whole, so the per-pass render state was read from the parsed form (`scripts/inspect_particle_shaders.py`) and the compiled GLES3 programs from the blob (`scripts/extract_shader_programs.py`): `Particles/Additive (Soft)` is a premultiplied soft additive (`rgb = tex × vcol × (tex.a × vcol.a)`, `Blend One OneMinusSrcColor`) and `Particles/Additive` is `2 × vcol × tint × tex` with `Blend SrcAlpha One`; the lab's materials now use the same arithmetic. The stretched/billboard renderers themselves remain line segments and point sprites (labeled).
- Two bugs the frames exposed: the speed-line segments were children of the camera, which was not in the scene graph, so they were never drawn (every earlier "speed lines" frame was showing nothing); and the water effect crashed on entering water before the first user gesture created the audio handle. Both fixed. Tooling: the local `serve.mjs` must be restarted after a `worker/files.js` rule is added or the new assets 404 in probes while the build itself is fine; the particle textures only appeared in frames after that restart.

