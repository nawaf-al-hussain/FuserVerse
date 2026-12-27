# End-to-end roadmap

The full plan from "repo exists" to "Spider Fuser mechanics 1:1 with the SMU
roster, multiplayer, on Cloudflare". Phases stack; each has entry criteria,
tasks (`fv-NN` ids live in [`TASKS.md`](TASKS.md)) and exit criteria. A phase
may start only when the previous phase's exit criteria hold.

```text
P0 asset foundation ──▶ P1 clips on the native rig ──▶ P2 SMU roster in-game
        ──▶ P3 mechanics 1:1 ──▶ P4 Cloudflare deploy ──▶ P5 multiplayer
                                                  └─────▶ P6 polish & parity (ongoing)
```

## Phase 0 — Asset foundation ✅ (done at bootstrap, 2026-12-28)

Repo created; foundation code (Swingverse) + SpideyReverseEng assets + viewer +
all planning docs pushed to `main`.

- Assets in-tree: GLB `a1407780` (357 clips), `data.json`, `smu.json`,
  100 SMU model packages (185 MB), Spider Fuser world props (45 MB).
- Viewer adapted (asset paths remapped for `viewer/` layout, texture-repair
  resolver included).
- Exit criteria: repo builds (`npm run build` after `npm run pack`), viewer
  loads a model + clip from this repo's layout, all docs present.

## Phase 1 — The 357 clips drive the native player (S1)

**Goal:** the foundation's spider player (`src/player/spider/`) plays the
FuserVerse GLB instead of (or alongside) the 23-clip TASM2 pack, without
regressing the foundation.

Key facts to respect (from the reverse-engineering work, all recorded in
`data.json` and `viewer/index.html`):

- 237 RootT clips carry root motion (RootT × avatar humanScale = body centre of
  mass); 48 in-place clips; 43 clips carry *constant* RootT (body motion lives
  in movement code — Fall/Glide/Fly/SitLoop/poses…); 10 partial-axis clips.
- Root orientation is withheld (applying RootQ misrotates 32–42° — measured).
- Loop wraps snap the root back; only starting X/Z is removed.

Tasks: serve/strip the GLB for game budgets (draco/meshopt if needed);
`clips.js` table for 357 clips (families, loops, paces, crossfades, fallbacks);
state-machine mapping per [`GAMEPLAY-SPEC.md`](GAMEPLAY-SPEC.md); stride pacing
by ground speed; viewer-harness comparisons in-game vs. viewer ground truth.

Exit criteria: playable build where every state the controller uses resolves to
an authentic clip; browser test green; foundation tests green; viewer ground
truth unchanged.

## Phase 2 — SMU roster in-game (S2)

**Goal:** any of the 100 SMU models is selectable and animated in-world through
the retarget path, at game frame budgets.

Tasks: port the retarget to game runtime (from `viewer/utils/smu-retarget.js`
reference; precompute per-rig rest-pose data offline where possible); rig cache
and LOD/budget policy (foundation's `src/crowd/budget.js` pattern); roster UI
(foundation wardrobe/person pattern); texture pipeline (the resolver logic from
the viewer, applied at load; suit-shader finishing so characters read native).

Exit criteria: 100/100 rigs load and animate the state machine's core set
(idle/locomotion/jump/land/swing/glide) in a browser test; device-budget test
green with a default SMU rig active.

## Phase 3 — Mechanics 1:1 (S3)

**Goal:** the playable mechanics match Spider Fuser's vocabulary and tuning.

The mapping table lives in [`GAMEPLAY-SPEC.md`](GAMEPLAY-SPEC.md) (mechanic →
clip families → controller states). Work order: locomotion pacing → jump/land
vocabulary → glide family → swing arc + release/takeoff on upswing → wall/zip
operations → combat idles/attacks → emotes/tricks.

Tasks: motor-mode ↔ clip-state table with hysteresis (foundation pattern);
RootT path driving position where the game authored it (and movement-code-driven
travel for the constant-root family, exactly as the game did); tuning numbers
measured from clip data (durations, native paces); capture comparisons.

Exit criteria: a reviewer can play run/jump/glide/swing/wall/combat-idle and
match the game's behavior per `GAMEPLAY-SPEC.md` checks; captures archived.

## Phase 4 — Cloudflare deployment (S6)

**Goal:** the game is playable on the owner's Cloudflare account from `main`.

Tasks: owner provides Cloudflare API token; `npx wrangler d1 create
fuserverse-play` + apply `worker/*.sql`; uncomment the D1 block in
`wrangler.jsonc` with the new id; asset caching check (~230 MB static set,
`worker/files.js` headers); `npm run deploy`; record deploy in
`docs/build/DEPLOYMENTS.md` + registry `lastDeploy`; verify live (boot check,
menu, one SMU rig animating).

Exit criteria: public URL serves the game; deploy ledger updated; rollback path
recorded (tag + prior bundle hash).

## Phase 5 — Multiplayer (S7)

**Goal:** players see each other performing the 1:1 mechanics.

Tasks: extend the wire (`src/crowd/wire.js` contract change — owner approval +
version negotiation) for glide/swing-phase/trick/combat states; trace/controller
path for remote SMU rigs (foundation's `trace.js` rebuilds the action shape, the
same controller drives both); room capacity/latency testing (`tools/crowd/`);
D1-backed names once the database exists.

Exit criteria: two browsers in one room see each other run/glide/swing/trick
with the full animation set; latency acceptable at 20 Hz relay; suite green.

## Phase 6 — Polish & parity (ongoing)

- Remaining clip families (non-character NPC clips, sit/pose emotes, pizza/
  newspaper gimmicks) as gameplay hooks where they make sense in the world.
- Graphics parity: characters under all foundation quality tiers and times of
  day; Noir/print mode compatibility.
- Performance: mobile-tier budgets with SMU rigs active.
- Docs stay truthful: `ARCHITECTURE.md` updated when layers change; deploy
  ledger on every deploy.

## Risk register

| Risk | Mitigation |
| --- | --- |
| 230 MB assets vs. first-load time | cache headers + staged loading (foundation trickle pattern); gameplay-critical subset first |
| Retarget cost in-game (100 rigs) | precompute rest-pose alignment offline; cache; per-figure budgeting like the crowd system |
| GLB clip explosion (357) in memory | load families on demand; `data.json` classification drives what a state needs |
| Foundation regressions while bridging | two-layer rule + full suite before landing; foundation tests are the tripwire |
| Cloudflare free-tier limits (DO/D1) | keep room caps; measure; the foundation already documents "a busy site" pattern |
| Secret/credential leaks | `GITHUB_TOKEN` env-only; Cloudflare token stored by owner, never in repo; registry rule 7 |

## Milestone demos

- **M1 (after P1):** native player runs the glide + swing + combat-idle
  vocabulary in-world.
- **M2 (after P2):** pick any of 100 SMU models from the roster and play.
- **M3 (after P3):** the 1:1 mechanics demo — the owner plays and signs off
  against `GAMEPLAY-SPEC.md`.
- **M4 (after P4):** public Cloudflare URL.
- **M5 (after P5):** two players, one city, full mechanics visible.
