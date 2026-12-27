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
| `nawaf-al-hussain/FuserVerse` | The fusion game (this repo) | Bootstrap commit on `main`: foundation + assets + viewer + full docs. No Cloudflare deployment yet (owner token pending). |

## 3. Asset inventory (all verified at bootstrap)

- `assets/spiderman-animations.glb` — 51.8 MB, 357 clips (237 RootT root-motion
  / 48 in-place / 72 non-character; 344 playable). sha256[:8] `a1407780`.
- `assets/data.json` — clip catalog: name, duration, quality, loop, layer/state,
  rootMotion class + rootCurve/rootSource/rootNote per clip.
- `assets/smu.json` — 100 SMU models (categories; dir/dae/tex/files[] per model).
- `assets/smu_models/` — 100 packages (Collada + textures, ~185 MB, 124 texture
  files).
- `assets/models/` — Spider Fuser world props (~45 MB GLBs: highrises, trains,
  subway, piers, props, `Spider_Fuser.glb`, `Mr.Fuser.glb`, …).
- `viewer/` — the QA viewer (adapted paths; plays every clip on every rig; v35
  texture-repair layer included).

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
- **P4**: Cloudflare deploy — **blocked on owner's Cloudflare API token**; D1
  database `fuserverse-play` to be created then (`wrangler.jsonc` prepared with
  commented block; never reuse the sibling's database id).
- **P5**: multiplayer extension of the wire for mechanic states.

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
