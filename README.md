# FuserVerse

**Spider Fuser gameplay mechanics, played by the full Spider-Man Unlimited roster, inside the Swingverse city — in the browser.**

FuserVerse fuses three threads of reverse-engineering work into one open-world web game:

1. **Swingverse** (this repo's foundation, from [`nawaf-al-hussain/earthtojake`](https://github.com/nawaf-al-hussain/earthtojake)) supplies the world: the painterly Brooklyn-at-dusk city, the graphics stack, the swing/locomotion motor, and the multiplayer infrastructure (Cloudflare Worker + Durable Objects + D1).
2. **Spider Fuser** (reverse-engineered assets from [`nawaf-al-hussain/SpideyReverseEng`](https://github.com/nawaf-al-hussain/SpideyReverseEng)) supplies the gameplay target: the authentic animation library (357 clips in one GLB) that FuserVerse must drive with 1:1 mechanics.
3. **Spider-Man Unlimited** supplies the cast: 100 character models (`assets/smu_models/`) that all play the same animation set through the proven retarget pipeline.

Status, scope and the full plan live in [`docs/fuserverse/`](docs/fuserverse/). Start with [`docs/fuserverse/PROJECT-GOAL.md`](docs/fuserverse/PROJECT-GOAL.md), then [`docs/fuserverse/ROADMAP.md`](docs/fuserverse/ROADMAP.md).

## The one-line mission

> The complete 1:1 gameplay mechanics of Spider Fuser, with SMU models, in the Swingverse world, at Swingverse quality, running in the browser, deployed on Cloudflare, multiplayer-ready.

## What is in this repo today

| Path | What it is |
| --- | --- |
| `src/`, `worker/`, `tools/`, `scripts/`, `test/`, `data/` | The Swingverse foundation — game source, Cloudflare Worker backend, island build tools, agent tooling and the test suite (see [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)) |
| `assets/spiderman-animations.glb` | The Spider Fuser animation library — 357 catalog clips; data.json labels: 237 RootT / 48 in-place / 72 unlabeled; measured census (fv-47): 242 animated RootT / 42 constant-root / 5 trackless character / 55 camera / 13 non-baked, 344 baked in the GLB, 289 player-eligible (`assets/verify/fv47_reconciliation.json` reconciles every clip), GLB `a1407780` |
| `assets/data.json` | Clip catalog: names, families, root-motion classification, durations, per-clip notes |
| `assets/smu.json` | The SMU roster manifest — 100 models with categories, DAE + texture file lists |
| `assets/smu_models/` | The 100 SMU characters (Collada + textures, ~185 MB) |
| `assets/models/` | Spider Fuser world props (highrises, trains, subway, piers, props, `Spider_Fuser.glb`…) recovered from the game |
| `viewer/` | The asset-inspection viewer (adapted copy of the SpideyReverseEng showcase): plays every clip on every SMU rig; the QA tool for all character work |
| `docs/fuserverse/` | Scope, project goal, tech stack, roadmap, gameplay spec, asset pipeline, agent tasks, and the companion context document for ChatGPT |
| `docs/agents/` | The live coordination ledger (`REGISTRY.md`), workflow and testing rules for parallel agents |

## Quick start (development)

```bash
npm install          # Node >= 24
npm run build        # vite build (needs the packed scene: npm run pack first)
npm run pack         # rebuild out/pack.bin from data/island tiles
npm run preview      # serve the built game locally
npm test             # node test suite + browser test
```

The character/asset QA viewer runs standalone: `python3 -m http.server 8123` at the repo root, then open `http://127.0.0.1:8123/viewer/`.

## Deployment

FuserVerse deploys to **Cloudflare** (`wrangler.jsonc` → Worker + static assets), not GitHub Pages. Until the owner's Cloudflare API token is provided, deployment is prepared but not configured: create the D1 database per the commented block in `wrangler.jsonc`, then `npm run deploy`.

## Rules for every agent (human or AI)

Read [`AGENTS.md`](AGENTS.md) before touching anything. Check in at [`docs/agents/REGISTRY.md`](docs/agents/REGISTRY.md). One mainline (`main`), one task branch per session, exclusive scope claims, tests before landing. The foundation's behavior is a protected contract — never regress the city, the motor or the multiplayer wire.

## Provenance and licensing

- Swingverse foundation: MIT, © the EarthToJake/swingverse authors (see `LICENSE` and [`docs/FOUNDATION-README.md`](docs/FOUNDATION-README.md)).
- Spider Fuser assets and SMU assets are reverse-engineered game content: research/recreation use only, never redistributed as a standalone product, never sold. Commit messages never mention takedown matters.

## The foundation game surface (preserved, unchanged)

This repo's foundation is a complete game of its own. The bootstrap rewrite of this README dropped its city vocabulary and keyboard surface, which the foundation's own doc tests read. Restored verbatim from [`docs/FOUNDATION-README.md`](docs/FOUNDATION-README.md) — the city, its race and its controls are foundation contracts this repo must not regress.

The race starts on the summit where you arrive, facing the river, and the clock starts the moment you leave the roof, however you leave it. Hit each checkpoint of light in turn: down the avenue to the water, out over the river where the air tram's cable and the mooring masts give you something to swing from, back to the waterfront, round the city with a block to set up each hard turn, then onto the bridge: beside it, under its deck twice, over it, and down its length to finish on the far bank. A checkpoint counts from any side the moment you touch it, with a bell that climbs a note each time. Miss one and the game says so at once: turn back for it. The checkpoint to reach is bright, keeps its true size and shows through buildings as a faint outline; the one after it is a small faint preview; a map in the corner shows the streets and turns with you (click or tap it, or press **N**, for a big map of the whole city, north up, with its districts and landmarks named and the course drawn on it, to drag and zoom while the game waits; click or tap a spot on it and **Go here** takes you there, standing on the nearest roof or street, in free roam; during a run, a player's course's too, the button reads **End run & go here**, and the run ends there, with no time and nothing on the board), and an arrow at the edge of the screen gives the way and the distance when the checkpoint is out of view. Press **T**, or tap the arrow, and the view turns to face that checkpoint: the view only, so the flight stays yours. **Restart** (**R**, or Restart in the pause menu) takes you back to the summit, and during a run it retries. Out of a run, where the clock shows in one, the corner says **Free roam**, with **R** to start the course, or **Ready** on the summit while the clock waits. Your best run's splits are saved in the browser. If the site has a leaderboard (see [Race leaderboard](#race-leaderboard)), every finished run goes on it at once, under your name: the first time, one the game picks for you, which it keeps. The results card gives your time, your rank with the players just above and below you, and your name, which **Change** edits in place. **Retry** (**R**) starts again from the summit; **Free roam** (**Esc**) keeps playing where you finished, with no course: the checkpoints come back only when you restart.

Keyboard shortcuts:

| Key | Action |
| --- | --- |
| R | Restart on the summit; during a race or on its results card, a clean retry (V works too) |
| Tab | Leaderboard (Tab again to close; Shift+Tab moves between buttons) |
| F | Face the next checkpoint in a race (T works too) |
| N | Big map (N again, Esc or a click outside it to close) |
| P or Esc | Pause |
| M | Music on or off, the radio or the soundtrack (also the switch in its tuner) |
| U | The radio's tuner (U again or Esc closes it) |
