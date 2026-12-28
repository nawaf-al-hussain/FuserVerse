# Animation architecture report — FuserVerse P1 readiness

**Session:** corrective/verify (Z.ai), 2026-12-28 · **Base commit:** `fc57083` ·
**Scope:** analysis only — no P1 implementation, no foundation-contract change.
**Inputs read:** `src/player/spider/{index,clips,animator,controller,bridge}.js`,
`src/crowd/{actors,wire}.js`, `src/game/{motor,play}.js` ownership rules,
`assets/data.json`, `viewer/utils/smu-retarget.js`, `docs/fuserverse/{ROADMAP,GAMEPLAY-SPEC,ASSET-PIPELINE}.md`,
`docs/plans/SPIDER-ANIMATION.md` (referenced by the code), plus the sibling
project's measured catalog. Every claim below is grounded in the cited file or
measurement; anything inferred is marked.

---

## 1. Source animation skeleton vs. native player skeleton

Three skeletons are in play, and no two of them are the same:

| Skeleton | Where it lives | Bones | Animated by |
| --- | --- | --- | --- |
| **Fuser authored rig** (Spider Fuser source) | `assets/spiderman-animations.glb` (357 clips, 41 animated tracks per character clip) | 41 tracks incl. thumb/index/ring finger chains, arm-twist bones | the clip data itself |
| **Engine Biped layout** (Swingverse native) | every foundation character, incl. the re-rigged spider pack (`scripts/spider-native.mjs` → suit mesh rebound onto `Bip001_*`) | Biped hierarchy (Pelvis/Spine1-2/Neck/Head, clavicle+arm+2 forearm twists per side, thigh/calf/foot/toe), fingers folded into hands | `movement()` + `acrobat()` procedural rig (via `bridge.js`), the dance system, the 3-clip locomotion blend |
| **SMU rig** (per character) | `assets/smu_models/<pkg>/<name>.dae` — Clown001-class biped | measured 41/41 bindable on 94 rigs, 31/41 on 5, 40/41 on 1 (v31 census, 0.00° pose error) | receives Fuser clips through `smu-retarget.js` |

**Consequence for P1:** the Fuser GLB clips do not play directly on the native
player. The spider player's mesh is bound to the engine's Biped layout with
**no finger chains and no arm-twist targets** (`src/player/spider/index.js`
header: "fingers folded into the hands and no clips"), so 41-track Fuser clips
must lose or fold tracks. The SMU retarget path (`viewer/utils/smu-retarget.js`)
already solves Fuser→SMU; P1 needs the analogous **Fuser→Biped** mapping.
The viewer demonstrates the data side end-to-end (this session's harness:
Agent Venom 41/41 tracks bound and playing); the engine side is the missing half.

## 2. World-space retarget compatibility

Two retarget systems already coexist; they must not be forked into a third
casually.

1. **`bridge.js` (procedural, live)** — poses the Biped spider alongside a
   shadow of the game's own rig every frame: `W_biped = B_bind × M × G_cal⁻¹ ×
   W_game × M⁻¹`, rest captured live on the first fully-weighted frame, hips
   position transferred scaled by stature ratio. Absolute solver frames, so
   there is no boot-strap problem, but it transfers *the procedural rig's*
   motion, not clip data.
2. **`smu-retarget.js` (data, static-bind)** — per-rig, computed once per rig
   pair: bind-pose frame conjugation between Fuser and SMU rest poses, then
   per-bone full-frame alignment (segment swing + anatomical roll reference),
   composed hips root path. Verified 100/100 rigs at 0.00° world-frame error.

**Compatibility question P1 must answer:** the Fuser clips' rest/bind is baked
into the GLB's node rest transforms; the Biped player's rest is the engine
bind (`normalizeBind` at `src/player/bind-normalize.mjs`). A Fuser→Biped
transfer is the same mathematical problem smu-retarget already solves — the
recommended shape (analysis, not implemented): compute the conjugation +
per-bone alignment **offline per rig pair** (it is static per rest pose), emit
engine-layout clip tracks, and keep `smu-retarget.js` as the single algorithm
source so the viewer (SMU rigs) and the game (Biped) cannot drift. This keeps
the AGENTS.md rule "new systems integrate through the foundation's documented
surfaces, never by forking the foundation sideways".

## 3. Existing procedural pose and mixer ownership

Who owns the spider's bones today (measured from `src/player/spider/`):

| Owner | File | What it owns |
| --- | --- | --- |
| **Procedural bridge** | `bridge.js` | every state in the normal build — `clips.js` marks all 17 states `pose:true`; the bridge's weight eases by each state's `fade` |
| **Locomotion clip mixer** | `index.js` (`clipMixer`, lines ~245–260) | 3 pack clips (`asm2-idle/walk/run`) blended **over the procedural pose on ground states only**; absent without the pack |
| **Pack fallback animator** | `animator.js` + `controller.js` | one `AnimationMixer` driven by the state machine for **pack-only builds** (no scene rig) and **every pooled remote character** (`src/crowd/actors.js:454–465`) |
| **Movement code** | `src/game/movement.js`, `acrobat.js` | the root: position and yaw are the motor's, never the mixer's (`play.js` contract, GAMEPLAY-SPEC invariant 1) |

Implication: P1 cannot simply "swap the clip table". In the normal build the
mixer is (a) a 3-clip ground-state overlay and (b) a remote-figure fallback.
Authentic 357-clip playback lands either as an **extension of the bridge**
(clip data driving the shadow rig — one new data source into an existing
solver) or as **engine-layout clips through the existing mixers**. The decision
is a foundation-contract decision (`bridge.js`, `animator.js` are in the
protected layer) and needs owner review before implementation — this report
exists so that decision can be made with the full picture.

## 4. RootT and RootQ handling (the measured rules)

From `data.json` (this session's census on canonical main: **RootT 237,
in-place 48, none 72**) and the sibling project's measurements:

1. **RootT × avatar humanScale** is the body's centre of mass path; height
   absolute; only starting X/Z removed; loop wraps snap the root back.
2. **43 of the 237 carry constant RootT** (Fall_*, Glide*, Fly*, SitLoop,
   Walk1/2, poses): the game's movement code drove travel; the controller must
   treat them as in-place.
3. **10 partial-axis clips** (Thug_Walk_Bwd/Fwd/Lft/Rht, PauseFlip,
   Zombie_Walk/2, Front_Zip_FallBack, SwingFailMid): absent axes are held
   constant by the bake — per-axis handling required.
4. **RootQ is withheld** (applying it misrotates 32–42°, measured); facing is
   the motor's job. Labeled *recreation* where UI surfaces it.

In-engine home: RootT paths **feed the motor** (`play.js` owns position and
yaw — GAMEPLAY-SPEC cross-cutting invariant 1: "Animation never moves the
character directly"). The viewer's RM badge (`rootMotion` per clip) is the
ground-truth classification and must stay the single source.

## 5. Clip eligibility and catalog classification

- 357 clips total; **344 playable** (bakedCount in `data.json`); 72
  non-character (rootMotion `None` — NPC/cinematic/base-life) are not player
  candidates; 285 character clips split 237 RootT / 48 in-place.
- The extracted Animator controller layers (GAMEPLAY-SPEC): Locomotion 6,
  Air 14, Glide 2+2 additive, Water 3, WallCrawl 5, Wind 1, Additive 7,
  Other 319 one-shots (combat, web actions, emotes, base life, cinematics).
- `clips.js` state vocabulary today is 17 states (idle…swim) with per-state
  loop/pace/fade/alt + fallback `chains` + `bySpeed` picks (jump at 4 m/s,
  land at 9 m/s) and hysteresis (`speeds`, walk 3.2/run 4.6 m/s band).
- **P1 mapping work** (fv-02/fv-03): the 17-state table extends to the Fuser
  vocabulary with families/loops/paces/crossfades per GAMEPLAY-SPEC §
  mechanic→animation mapping; combat chain order stays *recreation* pending
  owner captures (spec §Combat depth note — do not invent silently).

## 6. Loading and memory strategy

- The GLB is 51,182,712 B, sha256[:8] `a1407780` (verified this session);
  it doubles as the cache-buster tag. It is the single animation data source.
- Foundation constraints that decide the design: `PRODUCTION-BUILD.md` gates
  `vite build` on `out/pack.bin` + audio; the deploy asset set is already
  ~230 MB, and the roadmap's risk register calls for **staged loading**
  (foundation trickle pattern) with the gameplay-critical subset first.
- Recommended shape (analysis): **family-subset loading driven by
  `data.json`** (fv-01) — ship the GLB whole (cache-friendly, hash-stable),
  but instantiate `AnimationClip`s lazily per family when a state first needs
  it, and keep per-clip `Tracks` drops (finger chains on Biped) at clip-build
  time. The crowd budget pattern (`src/crowd/budget.js`) is the model for
  per-figure cost once SMU rigs arrive (P2, fv-07).
- Memory guard: 357 clips × 41 tracks is the viewer's problem today; the game
  must never hold all 357 instantiated — the `data.json` classification exists
  precisely to decide what a state needs.

## 7. Protected foundation integration points

Where P1 touches the protected layer (AGENTS.md two-layer rule; owner
approval required where marked):

| Point | File | Change shape | Approval |
| --- | --- | --- | --- |
| State table extension | `src/player/spider/clips.js` | FuserVerse vocabulary rows (families, paces, crossfades) | foundation-layer edit: document + registry advance notice |
| State machine | `src/player/spider/controller.js` | mapping per GAMEPLAY-SPEC; constant-RootT rule | foundation layer, same protocol |
| Pose ownership decision | `src/player/spider/bridge.js` | clip-data source into the solver (if chosen over mixer path) | **foundation contract — owner review** |
| Fallback mixer path | `src/player/spider/animator.js`, `src/crowd/actors.js` | engine-layout clips for remote/pack-only figures | foundation layer, same protocol |
| Travel integration | `src/game/play.js` (position/yaw ownership), `motor.js` | RootT→motor feeding | **foundation contract — owner review** |
| Multiplayer states | `src/crowd/wire.js` (21-byte state: mode bits 0–2 …) | glide/swing-phase/trick/combat states = **wire version change** | **contract change — owner approval (fv-30)** |

## 8. What this report recommends (no code written)

1. Decide the **integration shape** first (bridge-driven clip data vs.
   engine-layout clip files) — it changes who owns P1 tasks and which
   contracts need approval. Recommendation: bridge-driven, with the retarget
   math kept in one algorithm source (`smu-retarget.js`) so viewer and game
   cannot drift.
2. Precompute retarget data offline per rig pair (static per rest pose);
   never per-frame conjugation in the game loop (roadmap risk register).
3. Keep the viewer as ground truth (GAMEPLAY-SPEC invariant 3); the
   in-game-vs-viewer harness (fv-04) is the acceptance instrument.
4. Land P1 in slices the foundation suite can gate: catalog/loader first
   (fv-01 — no contract change), then state-table extension (fv-02/03),
   then RootT→motor (owner-reviewed).
5. Before any of it: re-sync the foundation (fv-42) — the live swing worker
   moved past both the bootstrap snapshot and the registry baseline (evidence
   in `docs/build/DEPLOYMENTS.md`, this session's record).

## 9. Explicitly out of scope of this report

Implementation of any of the above; wire extension (fv-30); combat chain
speculation (owner captures required); SMU in-game retarget cost measurements
(P2); any deployment action.

---

## 10. Assumptions and limitations (explicit — closure work order §3, added 2026-12-29)

**Assumptions (each is load-bearing; a violated assumption invalidates the
conclusions that rest on it):**

1. `data.json`'s rootMotion classification (RootT 237 / in-place 48 /
   None 72) is treated as ground truth for clip eligibility — it is the
   extraction pipeline's own labeling, not an independent measurement.
2. The sibling project's v31 retarget census (41/41 bindable on 94 rigs,
   31/41 on 5, 40/41 on 1, 0.00° pose error) carries over to this repo's
   SMU set — justified because this repo ships the same 100 packages and the
   same `smu-retarget.js`; the 2026-12-29 browser rerun reconfirmed the two
   demonstrated rigs (Agent Venom 41/41, Homecoming 31/41) but not the
   remaining 98.
3. Engine Biped layout facts (fingers folded into hands, no twist targets,
   17-state vocabulary) are read from the bootstrap-era foundation
   (`e4bbe48` tip); the fv-42 re-sync, when it lands, may shift them —
   re-check before implementing anything.
4. The GLB is immutable (`a1407780`): any re-extraction changes clip
   identity and invalidates the catalog-driven mapping decisions in §4–§5.
5. The licensed pack inputs remain unavailable in this environment (fv-22),
   so every engine-side conclusion rests on cited code reading, never on an
   in-game run of this repo.

**Limitations (what this report cannot do):**

1. No in-game runtime evidence — `npm run pack` is blocked (fv-22), so the
   mixer-ownership (§3) and travel-integration (§4) claims are code-cited,
   not runtime-measured; only the standalone QA viewer path has been
   executed (browser-verified 2026-12-29).
2. The viewer harness exercises the Fuser→SMU data path only; the
   Fuser→Biped path — the actual P1 need — has no running implementation to
   test; its feasibility rests on the mathematical equivalence argued in §2
   (smu-retarget already solves the same problem class).
3. Retarget-precompute cost and per-clip build cost for Biped pairs are
   unmeasured (deferred with §9's P2 items); the roadmap's staged-loading
   requirement is designed for, not benchmarked.
4. The foundation mainline has moved past the bootstrap snapshot (fv-42):
   file shapes and line references cited here may drift before P1 starts.
5. RootQ misrotation (32–42°) was measured on the sibling project's sample
   set; no independent measurement was run in this repo.
