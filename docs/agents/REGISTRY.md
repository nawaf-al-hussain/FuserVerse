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
FuserVerse deploy (P4).

```registry


{
  "schema": "fv.registry/1",
  "mainline": "main",
  "sessions": [],
  "lastDeploy": {
    "bundle": "index-BJr9uxeO.js",
    "sha256": "f33710c9fd2458174cc2bb1927f470a685bbc7b0f2f7d98e8fd13db020b88f8b",
    "worker": "ea8fcb3c-e59b-4707-bb9d-dc5fdaafc269",
    "when": "2026-12-28T03:17:34Z",
    "record": "baseline snapshot: live swing-foundation state at first-deploy time (docs/build/DEPLOYMENTS.md, first-deploy record)"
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
