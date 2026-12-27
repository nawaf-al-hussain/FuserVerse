# Project goal

**FuserVerse** has one goal, stated by the owner:

> The complete 1:1 gameplay mechanics of Spider Fuser, along with the
> Spider-Man Unlimited models, in the Swingverse world. With the Swingverse
> graphics, the Swingverse city, in the browser. It will eventually handle
> multiplayer as well.

## Unpacking that sentence

1. **1:1 Spider Fuser gameplay mechanics.** The movement, traversal and combat
   feel of the mobile game *Spider-Man Unlimited* ("Spider Fuser" is the
   community name for its Spider-Man side), reconstructed from the game's own
   data: the 357-clip animation library reverse-engineered in
   [SpideyReverseEng](https://github.com/nawaf-al-hussain/SpideyReverseEng)
   drives the state machine. 1:1 means the mechanic set, the animation vocabulary
   and the tuning — not a lookalike. Where the game's internal logic cannot be
   recovered from data, the behavior is reconstructed and labeled "recreation"
   with its evidence.
2. **SMU models.** All 100 Spider-Man Unlimited character models
   (`assets/smu_models/`) are playable in-world, animated through the same
   retarget pipeline already proven 100/100 in the viewer (skeleton pose error
   0.00° against the frame-conjugated source on the v31 census).
3. **Swingverse world.** The city, the island data, the trains, the sky, the
   post-processing — the Swingverse foundation in this repo — supply the world.
   It stays Swingverse: no city replacement, no downgrading its graphics.
4. **Swingverse graphics.** The painterly renderer, lighting, film pass and
   quality tiers keep governing the look; imported characters must be lit and
   finished to look native in that world (the foundation already does this for
   its first SMU-derived characters).
5. **In the browser.** Web-first: desktop and mobile browsers, no install, no
   native shell. Performance budget follows the foundation's device tiers.
6. **Multiplayer eventually.** The foundation already runs players through a
   Cloudflare Durable Object room system at 20 Hz. FuserVerse's end state is the
   Spider Fuser mechanics fully visible to that system (remote players swing,
   trick and combat exactly like local ones).

## Success criteria

| # | Criterion | Evidence required |
| --- | --- | --- |
| S1 | The 357-clip library plays on the native rig in-world with the foundation's animation controller | browser test: state machine drives the GLB clips; no pose regressions vs. viewer ground truth |
| S2 | Every SMU model plays the in-world animation set through the retarget path | all 100 rigs × state-machine smoke; viewer harness green |
| S3 | Core Spider Fuser mechanics playable: run/jump/swing glide/wall operations/combat idles per `GAMEPLAY-SPEC.md` mapping | playable build + capture comparisons against the game's clip families |
| S4 | Swingverse look unchanged | foundation graphics tests green; side-by-side screenshots |
| S5 | Runs in browser at foundation performance budgets | `npm test` browser test; device-budget test green |
| S6 | Deployed on Cloudflare under the owner's account | `npm run deploy` from `main`, deploy recorded |
| S7 | Multiplayer shows the mechanics | two peers see each other performing the mechanics (wire carries the states) |

Criteria S1–S5 define the playable 1:1 milestone; S6–S7 define the shipped,
shared one.

## Non-goals

- Recreating Gameloft servers, online features, or any content requiring their
  backend.
- Remodeling, re-rigging or "improving" the extracted assets by hand — the
  pipeline is the only source (see [`AGENTS.md`](../AGENTS.md)).
- Replacing the Swingverse city with the actual SMU city. (SMU's own world
  geometry may be studied later; the target world is Swingverse's.)
- Anything that endangers the sibling live project
  [SpideyReverseEng](https://github.com/nawaf-al-hussain/SpideyReverseEng) — it
  is a separate deployment with its own protection rules.

## The date line

Started 2026-12-28. The owner drives milestones through
[`ROADMAP.md`](ROADMAP.md) and the ChatGPT companion; agents execute tasks from
[`TASKS.md`](TASKS.md).
