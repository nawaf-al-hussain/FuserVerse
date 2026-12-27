# Gameplay spec — Spider Fuser mechanics, 1:1

How Spider Fuser's (*Spider-Man Unlimited*) gameplay maps onto FuserVerse.
Every mapping below is grounded in the reverse-engineered data cataloged in
`assets/data.json` and demonstrated in the viewer
([SpideyReverseEng](https://github.com/nawaf-al-hussain/SpideyReverseEng));
anything not recoverable from data is marked **recreation** with its evidence
basis. This spec is the acceptance target for Roadmap Phase 3.

## What the game's own Animator tells us (authentic data)

The extracted Animator controller has these layers (clip counts from the 357-clip
library):

| Layer | Clips | Meaning |
| --- | --- | --- |
| Locomotion | 6 | Ground movement (Blend Tree + variants) |
| Air | 14 | Jump_Front, Fall_Loop, Fall_Wind, land states |
| Glide | 2 (+2 additive GlideAdd) | Arms-out glide pose + additive layer |
| Water | 3 | Swim |
| WallCrawl | 5 | Wall crawl locomotion on walls |
| Wind | 1 | High-speed wind additive |
| Additive | 7 | LocomotionAdd, LandAdd — layered corrections |
| Other | 319 | One-shots: combat, web actions, emotes, base life, cinematics |

Clip-vocabulary census (name prefixes): Glide×9, Fall×(Loop/Wind/back-front-BL-BR-L-R),
Jump×(Front/High/ChargeJump_Loop…), Crawl×5, WebShoot×4, DashAttack×6, BaseCombo,
Baton×5 (baton combat set), Hit×7 (damage reactions), Combat (CombatRun,
CombatIdle), Swim×3, Crouch×2, Swing family (Swing6/10/SwingEnd2…), Zip
(Front_Zip_FallBack…), plus NPC/base/cinematic sets (Zombie×12, Thug×5,
Bed×3, SuitUp×3, Catapull, CarLift, Seq3/Seq4…).

## Root-motion rules (these decide how travel works)

Measured and cataloged per clip in `data.json` (`rootMotion`, `rootCurve`,
`rootSource`) — the controller must obey them exactly:

1. **237 clips are RootT**: authored root translation curves move the body.
   In-game: RootT × avatar humanScale treated as the body's centre of mass; hips
   placed so the posed body lands there; height stays absolute; only starting
   X/Z removed. Loop wraps snap the root back.
2. **48 clips are in-place** (no authored travel): movement code drives them.
3. **43 clips carry constant RootT** (Fall_Back/Front/BL/BR/L/R, Glide*, Fly*,
   SitLoop, Laying, Walk1/2, poses…): the game's movement code drives travel;
   the constant baked track reproduces the formula within 1.7–11 mm. The
   controller must not treat them as travelling clips.
4. **10 partial-axis clips** (Thug_Walk_Bwd/Fwd/Lft/Rht, PauseFlip, Zombie_Walk,
   Zombie_Walk_2, Front_Zip_FallBack, SwingFailMid): absent RootT axes are held
   constant by the bake — per-axis handling required.
5. **Root orientation is withheld**: applying RootQ as a root rotation misrotates
   the body 32–42° (measured). Facing is the motor's job. **recreation** (data
   evidence: misrotation measurement).

## Mechanic → animation mapping

The in-game controller (foundation `src/player/spider/controller.js` pattern:
modes ground/air/swing/wall/vault/jump/land) maps to Spider Fuser vocabulary as
follows. "In-game state" columns are the foundation's; "authentic clips" are the
library's; checks are how Phase 3 accepts each row.

| Mechanic | In-game state | Authentic clips (families) | Acceptance check |
| --- | --- | --- | --- |
| Idle / combat idle | ground, no move | Idle, CombatIdle, Baton_Idle (loop) | foot plants within the viewer's measured band (Idle −4…+2 mm) |
| Walk / jog / run / sprint | ground, move | Locomotion Blend Tree + variants; stride paced by ground speed | stride pacing matches native paces from `data.json` |
| Jump | jump | Jump_Front, Jump_High, ChargeJump_Loop | takeoff/landing weight picks (foundation by-speed picks pattern) |
| Fall / dive | air | Fall_Loop, Fall_Wind, Fall_Back/Front/BL/BR/L/R | constant-RootT rule: motor drives travel |
| Glide | air, glide | Glide_New_fast + glide family, GlideAdd | arms-out pose additive; travel motor-driven |
| Web swing | swing | Swing family (Swing6, Swing10, SwingEnd2, SwingFailMid…) | RootT-authored swing arcs play as authored; release on upswing per foundation rope logic |
| Zip / web pull | vault/zip | WebShoot_L/Loop/R/Start, Front_Zip_FallBack | RootT per-axis rule on FallBack |
| Wall crawl | wall | WallCrawl layer (5 clips) | wall yaw in state; layer locomotion |
| Swim | swim | Water layer (3 clips) | water entry/exit transitions |
| Land | land | LandAdd, land states | landing dip within measured band (Land −9 mm dip) |
| Combat run | ground combat | CombatRun | locomotion-paced combat variant |
| Melee combo | combat one-shots | BaseCombo, DashAttack×6, Baton×5 | combo chaining **recreation** (chain order not in data; inferred from state names + gameplay capture) |
| Damage | hit reactions | Hit×7 | interrupt precedence **recreation** |
| Emotes / poses | emote | SitLoop, Bed×3, poses family | constant-RootT rule |

Rows marked **recreation** need capture comparison against recorded gameplay of
the original game before acceptance (owner provides or approves reference
captures).

## Combat depth note

The extracted set contains a full melee vocabulary (BaseCombo, DashAttack set,
Baton set, Hit reactions) but the game's combo logic is code, not data. The 1:1
target: chain order, input windows and cancellation rules reconstructed from
gameplay observation, implemented in the FuserVerse layer, labeled recreation,
and validated against reference captures. Do not invent chain data silently —
spec it here first (owner sign-off), then implement.

## Cross-cutting invariants

1. **Animation never moves the character directly** — the foundation's rule
   stands: `play.js` owns position and yaw; RootT paths feed the motor, they do
   not teleport the rig.
2. **Every SMU rig plays the same state machine** through the retarget; rig
   swap must not change tuning (retarget is exact: 0.00° skeleton error census).
3. **The viewer is ground truth.** Any in-game pose discrepancy on a clip is a
   game bug until proven otherwise (viewer harness is the reference).
4. **Honesty in UI**: per-rig/per-clip approximations surface the same
   disclosures the viewer shows (never-animated fingers rest, arm-twist bones
   rest, root orientation withheld).

## Open questions (owner decisions required)

1. Combat chain spec for the recreation rows (needs reference captures).
2. Whether the pizza/newspaper/bed "base life" gimmicks become gameplay in the
   Swingverse city, and how.
3. Mobile controls mapping (Spider Fuser was touch-first; the foundation is
   keyboard/gamepad-first).
