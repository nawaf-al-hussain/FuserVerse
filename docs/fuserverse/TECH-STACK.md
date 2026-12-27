# Tech stack

The complete, verified technology stack of FuserVerse. Everything listed here is
actually used by the code in this repo (the foundation ships it; FuserVerse
inherits it) or is a deliberate FuserVerse addition marked **[FV]**. Versions are
pinned in `package.json` / `wrangler.jsonc` — change them deliberately, never
casually.

## Runtime (browser)

| Piece | Choice | Version | Role |
| --- | --- | --- | --- |
| Rendering engine | **three.js** | `0.180.0` (exact pin) | All rendering, animation mixing, scene graph |
| Bundler | **Vite** | `^7.2.2` | Dev/build bundling; `vite.config.js` refuses to build without the packed scene (`out/pack.bin`) |
| Mesh compression | **meshoptimizer** | `^1.3.0` | Packed/compressed geometry for the city |
| Fonts | **@fontsource/barlow**, **barlow-condensed** | `5.2.6` | UI typography (the game's look) |
| Language | JavaScript (ES modules) | Node `>=24` engines | No TypeScript in the foundation; keep it that way unless the owner decides otherwise |
| Test runner (unit) | **node:test** | built-in | `test/*.test.mjs` via `npm run test:activity` |
| Test runner (browser) | **playwright-core** | `^1.56.1` | Boots the real game headless; `test/browser.mjs`, capture modes, screenshots |
| Image tooling | **sharp** | `^0.35.6` | Texture atlasing/processing in build scripts |

## Animation / asset pipeline

| Piece | Choice | Version | Role |
| --- | --- | --- | --- |
| glTF processing | **@gltf-transform/core / extensions / functions** | `^4.5.1` | The SpideyReverseEng pipeline's GLB assembly; used by foundation native-model scripts too |
| Animation library format | glTF 2.0 GLB (`assets/spiderman-animations.glb`, sha256[:8] `a1407780`) | — | 357 clips; the single animation data source **[FV]** |
| Character source format | COLLADA (.dae) + PNG textures | — | SMU roster under `assets/smu_models/`, loaded with the foundation's DAE path for native models **[FV]** |
| Retarget reference | `viewer/utils/smu-retarget.js` (SpideyReverseEng, ~565 lines) | — | Proven 100/100: frame conjugation + full-frame per-bone alignment; the spec any in-game retarget must match **[FV]** |
| Asset QA viewer | `viewer/` — standalone three.js + ColladaLoader/GLTFLoader/TGALoader (vendored copies) | — | Every clip on every rig; texture-repair resolver included; the acceptance harness for character work **[FV]** |

## Backend (Cloudflare)

| Piece | Choice | Version | Role |
| --- | --- | --- | --- |
| Compute | **Cloudflare Workers** | `wrangler` pinned `4.173.1` in the deploy chain | Serves the game + APIs (`worker/index.js`) |
| Static assets | Workers **Assets** binding (`out/edge/`) | — | Build output with cache headers written by `worker/files.js`; Worker-first routes for `/`, `/scene/*`, APIs |
| Relational data | **Cloudflare D1** (SQLite) | — | Play counts, race leaderboard, vitals, attempts, history (`worker/*.sql`). FuserVerse creates its **own** database — never reuse another deployment's id |
| Realtime | **Durable Objects** — `CrowdRoom` (SQLite class) | — | Multiplayer rooms: WebSocket join, 20 Hz state relay (`RATE`), near/far broadcast, capacity `CAP=60`, rooms filled in order |
| Object storage (optional) | **R2** | — | 60-day+ record archival (`worker/history.js`) |
| Cron (optional) | Workers Cron | — | Leaderboard recounts (`*/10`) |
| Rate limiting (optional) | Workers Rate limiting binding | — | Leaderboard write caps |

### Multiplayer wire (foundation contract)

- One player state = **21 bytes** (29 with rope anchor/move): clock, i24
  position (1/64 m), i8 velocity, u8 yaw, pose/look/act bitfields, ages,
  fall/touchdown, rope anchor offset, moveAge, wall yaw — `src/crowd/wire.js`.
- Messages: `UP_STATE`, `UP_NAME`, `UP_CHAT`, `WELCOME`, `FRAME`, `NAMES`,
  `CHATS`. Close code 4000 = crowd off; 1013 = room full.
- Room logic is pure (`src/crowd/room.js`) and runs verbatim in the DO
  (`worker/crowd.js`) and the local dev server (`tools/crowd/server.mjs`).
- FuserVerse extends (never breaks) this: mechanic states ride the bitfields or
  an appended extension segment negotiated by version bump (Phase 5).

## Data

| Piece | Format | Role |
| --- | --- | --- |
| City | `data/island/t*.bin` tiles → `scripts/pack.mjs` → `out/pack.bin` | The world's geometry/look data; generated, never hand-edited |
| Clip catalog **[FV]** | `assets/data.json` | 357 clips: names, families, durations, root-motion class (`rootCurve`/`rootSource`/`rootNote`) |
| Roster catalog **[FV]** | `assets/smu.json` | 100 models: name, category, dir, dae, texture file lists |
| World props **[FV]** | `assets/models/*.glb` | Spider Fuser props (highrises, trains, subway, piers, misc) — reference/integration material |

## Agent tooling (this repo's development stack)

| Piece | Role |
| --- | --- |
| `scripts/agent-preflight.mjs` | Mechanical session gate: stale clone, dirty tree, wrong branch, scope overlap, identity |
| `scripts/agent-context.mjs` | Generates the current-repo context for a fresh agent session |
| `docs/agents/REGISTRY.md` | Live ledger + machine block (exclusive scope claims) |
| `npm run agent:fresh-session` | The documented fresh-session bootstrap |
| `viewer/` harness **[FV]** | The character-work acceptance harness (see `ASSET-PIPELINE.md`) |

## Deliberate non-choices

- **No React/Vue/UI framework** — the foundation renders UI directly; keep it.
- **No physics engine** — the motor is bespoke (`src/game/motor.js` modes:
  ground/air/swing/wall/vault/swim/jump/land). Spider Fuser mechanics extend the
  motor, not a new physics layer.
- **No TypeScript**, no lint config beyond the foundation's conventions, no
  monorepo tooling. One app, one Worker.
- **No third-party multiplayer service** (no PartyKit/Colyseus/liveblocks): the
  foundation's DO rooms are the multiplayer stack; Phase 5 extends them.
- **Not GitHub Pages** — this game deploys on Cloudflare. (The sibling
  SpideyReverseEng viewer stays on GitHub Pages; unrelated to this repo.)

## Version discipline

- `three` is pinned exact (`0.180.0`) because animation/render behavior is
  byte-sensitive across versions. Bump only with the full suite + viewer harness
  green and a recorded deploy.
- `wrangler` is pinned in `package.json`'s deploy script; bump deliberately.
- Node `>=24` is required by the build scripts.
