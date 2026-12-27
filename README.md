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
| `assets/spiderman-animations.glb` | The Spider Fuser animation library — 357 clips (237 RootT root-motion, 48 in-place, 72 non-character), GLB `a1407780` |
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
