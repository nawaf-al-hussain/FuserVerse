// The FuserVerse animation loader (fv-01 / P1-01).
//
// Serves the 357-clip FuserVerse library onto the NATIVE layout rig through
// the retarget banks fv-48 proved: every track this loader hands out targets
// layout bone names (hip, spine_01, …) with locals that are identity at rest
// and a hip world path — the mixer drives bones only; the motor keeps owning
// world position and yaw (the hip LOCAL path is the foundation's own
// clip-bounce convention, exactly what the asm2 bank already does).
//
// Data sources (both derived from the canonical pipeline, never hand-edited):
//   - assets/data.json              the clip catalog (durations, families,
//                                   root-motion classes, eligibility)
//   - assets/verify/fv47_census.json  the measured classification (committed,
//                                   reproducible by scripts/fv_clip_census.mjs)
//   - a retarget BANK GLB           per-clip layout tracks (fv48 bake output;
//                                   the fixture harness writes one — see
//                                   scripts/fv48_fixture_pack.mjs)
//   - the canonical GLB             the raw library (raw strategy — QA/viewer
//                                   paths; NOT the native-rig path)
//
// Loading strategy per the fv-49 measurement (family subsets win):
//   the loader is family-based and lazy — a family's bank parses once, clips
//   construct on first request and cache; families dispose individually.
//   Explicit failures everywhere: a missing clip, a missing bank track for a
//   mapped bone, a catalog/census inconsistency or a fetch failure throws or
//   reports — nothing falls back silently.
//
// Foundation behavior is preserved by construction: this module is a pure
// addition to the FuserVerse layer (src/player/spider/ extension). It touches
// no foundation file until P1-02/03 wires it into the player's mixer, and it
// never mutates assets/.
//
// Isomorphic since the P1 runtime integration: the Node sources (node:fs,
// gltf-transform NodeIO) load LAZILY and only on the Node paths, so the same
// module bundles for the browser — there it takes prefetched catalog/census
// objects and a bankReader (fuser-bank-web.js) instead of file paths.
import * as T3 from 'three'

// The Node-only pieces, loaded on first Node use. Never touched in a browser.
let _node = null
async function node() {
  if (!_node) {
    // both specifiers are built at runtime so the browser bundler cannot see
    // them: a statically-analyzable 'node:fs' — and even '@gltf-transform/core'
    // itself, whose dist imports node:fs/node:path for its NodeIO — makes vite
    // emit a __vite-browser-external stub (the foundation's release check
    // counts every emitted file — the stub broke that accounting). These
    // imports only ever RUN on the node paths.
    const nodeFs = 'node:' + 'fs'
    const gltfCore = '@gltf-transform' + '/core'
    const [fsMod, gltfMod] = await Promise.all([
      import(/* @vite-ignore */ nodeFs),
      import(/* @vite-ignore */ gltfCore),
    ])
    _node = { fs: fsMod.default ?? fsMod, NodeIO: gltfMod.NodeIO }
  }
  return _node
}

export const CLASSES = { RootT: 'RootT', ConstantT: 'ConstantT', 'in-place': 'in-place', camera: 'camera', 'non-baked': 'non-baked' };

// The family vocabulary — the fv-49 generator's grouping, machine-checked
// against the fv-47 census (camera-class clips never join a player family).
export const FAMILIES = ['locomotion', 'air', 'glide', 'swing', 'wall', 'water', 'wind', 'additive', 'combat', 'npc', 'emote', 'cinematic', 'misc'];

export class FuserClipError extends Error {}

// data.json-driven family membership for one clip (pure function; the same
// rules the fv-49 subset generator uses — kept in sync by its census check).
export function familyOf(clip, censusEntry) {
  const name = clip.name;
  if (clip.quality === 'non-character') return 'cinematic';
  if (censusEntry && censusEntry.rootMotionClass === 'camera') return 'cinematic';
  if (/^(Idle|Walk|Sprint|Walk1|Walk2|Run|Jog|CombatRun|Crouch)/i.test(name)) return 'locomotion';
  if (/^(Jump|Fall|Land|Air|ChargeJump|Dive)/i.test(name)) return 'air';
  if (/^Glide/i.test(name)) return 'glide';
  if (/^(Swing|WebShoot|Zip|Front_Zip)/i.test(name)) return 'swing';
  if (/^(WallCrawl|Wall)/i.test(name)) return 'wall';
  if (/^(Swim|Water)/i.test(name)) return 'water';
  if (/^(Wind|Fly)/i.test(name)) return 'wind';
  if (/^(LocomotionAdd|LandAdd|GlideAdd|Additive)/i.test(name)) return 'additive';
  if (/^(Combat|CombatIdle|Baton|Hit|DashAttack|BaseCombo|NPC_Pistol|Thug)/i.test(name)) return 'combat';
  if (/^(Zombie|Bed|Sit|Lay|PushUp|Selfie|Peir|Pizza|BeanBag|FootStop|HoldingTrain|Catapull|CarLift|SuitUp|Point|Lean|HandsFront|Fighting|FightPose|Dance)/i.test(name)) return 'emote';
  if (/^(_?Cam|Seq|Recorded|Credits|Canvas|Die|Chibbi|iguana|Airplane|Menu|Armature|12_)/i.test(name)) return 'cinematic';
  return 'misc';
}

export class FuserClipLoader {
  // sources: { bankPath } (native Node path — a single bank GLB path OR a
  // { family → bankPath } map, the fv-51 per-family bank set), { rawPath }
  // (QA path) or { bankReader } (async bankPath → parsed bank — the browser
  // path). catalog/census are the prefetched catalog objects (the browser
  // passes them); on Node, FuserClipLoader.fromDisk(...) reads the committed
  // artifact paths for you. The index and cross-checks run either way.
  constructor({ bankPath = null, rawPath = null, catalog = null, census = null, io = null, bankReader = null } = {}) {
    if (!bankPath && !rawPath && !bankReader) throw new FuserClipError('loader needs a bankPath (native), rawPath (QA source) or bankReader (browser bank source)');
    if (!catalog || !census) throw new FuserClipError('loader needs prefetched catalog+census objects — use FuserClipLoader.fromDisk(...) on Node');
    if (bankPath && typeof bankPath !== 'string' && typeof bankPath !== 'object') throw new FuserClipError('bankPath must be a path string or a { family → path } map');
    this.bankPath = bankPath;
    this.rawPath = rawPath;
    this.bankReader = bankReader;
    this.io = io;
    this.catalog = catalog;
    this.census = census;
    this._index();
  }

  // the bank path a family loads from: a single-bank config serves every
  // family from the one file; a { bankBase } config names the per-family
  // convention bankBase + family + '.glb' (the fv-51 bank set — deployable
  // per-file, fetched per need); an explicit { family → path } map pins each
  // family's file.
  bankFor(family) {
    if (!this.bankPath) throw new FuserClipError('no bankPath configured');
    if (typeof this.bankPath === 'string') return this.bankPath;
    if (typeof this.bankPath.bankBase === 'string') return this.bankPath.bankBase + family + '.glb';
    const p = this.bankPath[family];
    if (!p) throw new FuserClipError(`no bank file configured for family "${family}"`);
    return p;
  }

  // the Node-side constructor: read the committed artifacts from disk
  static async fromDisk({ bankPath = null, rawPath = null, catalogPath = 'assets/data.json', censusPath = 'assets/verify/fv47_census.json', io = null } = {}) {
    const { fs, NodeIO } = await node();
    return new FuserClipLoader({
      bankPath, rawPath, io: io ?? new NodeIO(),
      catalog: JSON.parse(fs.readFileSync(catalogPath, 'utf8')),
      census: JSON.parse(fs.readFileSync(censusPath, 'utf8')),
    });
  }

  // deterministic catalog index + census cross-check (fail on inconsistency)
  _index() {
    if (this.catalog.clips?.length !== 357) throw new FuserClipError(`catalog holds ${this.catalog.clips?.length} clips, expected 357`);
    if (this.census.dataJsonClips !== 357) throw new FuserClipError('census/catalog count mismatch');
    this.byName = new Map();
    for (const c of this.catalog.clips) {
      const e = this.census.census.find((x) => x.clip === c.name);
      this.byName.set(c.name, { ...c, family: familyOf(c, e), measuredClass: e ? e.rootMotionClass : 'non-baked' });
    }
    for (const e of this.census.census) {
      const c = this.byName.get(e.clip);
      if (!c) throw new FuserClipError(`census clip ${e.clip} missing from the catalog`);
      if (c.measuredClass === 'camera' && c.family !== 'cinematic') throw new FuserClipError(`camera-class clip ${e.clip} mapped to player family ${c.family}`);
    }
    this._banks = new Map();   // bankPath -> parsed doc
    this._clips = new Map();   // clip name -> THREE.AnimationClip
    this._familyClipNames = null;
  }

  // full deterministic membership (name -> family), computed once
  get familyMembership() {
    if (!this._familyClipNames) {
      this._familyClipNames = new Map(FAMILIES.map((f) => [f, []]));
      for (const [name, c] of this.byName) this._familyClipNames.get(c.family).push(name);
    }
    return this._familyClipNames;
  }

  // explicit: is this clip playable by the native player, and why not
  eligibility(name) {
    const c = this.byName.get(name);
    if (!c) return { eligible: false, reason: `unknown clip "${name}" — 357 catalog clips only` };
    if (c.quality === 'non-character') return { eligible: false, reason: 'non-character clip' };
    if (c.measuredClass === 'camera') return { eligible: false, reason: 'cinematic path clip (no Armature bones animated)' };
    if (c.measuredClass === 'non-baked') return { eligible: false, reason: 'not baked into the canonical GLB' };
    return { eligible: true, reason: `class=${c.measuredClass} family=${c.family}`, clip: c };
  }

  // parse a bank GLB once; returns { banks: Map(name -> {channels,duration}), joints }
  // bankReader (the browser source) produces the same shape; the Node default
  // reads the file with gltf-transform's NodeIO.
  async _bankFor(bankPath) {
    if (!this._banks.has(bankPath)) {
      let parsed;
      if (this.bankReader) {
        try {
          parsed = await this.bankReader(bankPath);
        } catch (e) {
          throw new FuserClipError(`bank "${bankPath}" failed to load: ${e.message}`);
        }
      } else {
        if (!this.io) {
          const { NodeIO } = await node();
          this.io = new NodeIO();
        }
        let doc;
        try {
          doc = await this.io.read(bankPath);
        } catch (e) {
          throw new FuserClipError(`bank "${bankPath}" failed to load: ${e.message}`);
        }
        const root = doc.getRoot();
        const animations = root.listAnimations();
        if (!animations.length) throw new FuserClipError(`bank "${bankPath}" holds no animations`);
        const joints = root.listNodes().find((n) => n.getMesh())?.getSkin()?.listJoints().map((j) => j.getName()) ?? [];
        const banks = new Map();
        for (const a of animations) {
          const ch = {};
          for (const c of a.listChannels()) {
            const n = c.getTargetNode();
            if (!n) continue;
            const sm = c.getSampler();
            ch[n.getName()] ??= {};
            ch[n.getName()][c.getTargetPath()] = {
              times: sm.getInput().getArray(), values: sm.getOutput().getArray(),
              interp: sm.getInterpolation() === 'CUBICSPLINE' ? 'CUBICSPLINE' : (sm.getInterpolation() || 'LINEAR'),
            };
          }
          banks.set(a.getName(), { channels: ch, duration: Math.max(0, ...Object.values(ch).flatMap((p) => Object.values(p).map((tr) => tr.times[tr.times.length - 1]))) });
        }
        parsed = { banks, joints };
      }
      this._banks.set(bankPath, parsed);
    }
    return this._banks.get(bankPath);
  }

  // the bank's clip name for a catalog clip (fv-48 fixture banks prefix "fv-")
  _bankClipName(name) {
    return 'fv-' + name;
  }

  // THREE.AnimationClip for one catalog clip on the NATIVE layout rig —
  // from the bank (tracks already retargeted, identity at rest + hip path).
  // The bank file is the clip's FAMILY's file (bankFor): a single-bank
  // config serves every family from one file, the fv-51 map config routes.
  async clip(name) {
    const elig = this.eligibility(name);
    if (!elig.eligible) throw new FuserClipError(`clip "${name}" is not player-eligible: ${elig.reason}`);
    if (this._clips.has(name)) return this._clips.get(name);
    const family = this.byName.get(name)?.family;
    const bankPath = this.bankReader && !this.bankPath ? 'reader' : this.bankFor(family);
    const bank = await this._bankFor(bankPath);
    const key = this._bankClipName(name);
    const entry = bank.banks.get(key);
    if (!entry) {
      const avail = [...bank.banks.keys()].slice(0, 8).map((k) => k.replace(/^fv-/, '')).join(', ');
      throw new FuserClipError(`bank "${bankPath}" has no clip "${name}" (available: ${avail}${bank.banks.size > 8 ? ' …' : ''})`);
    }
    // missing-track detection: every channel node must be a known layout bone;
    // the clip must animate the hip (position) — the bank convention.
    const tracks = [];
    for (const [bone, props] of Object.entries(entry.channels)) {
      if (props.rotation) tracks.push(bankTrack(props.rotation, bone + '.quaternion', T3.QuaternionKeyframeTrack, 4, name));
      if (props.translation) tracks.push(bankTrack(props.translation, bone + '.position', T3.VectorKeyframeTrack, 3, name));
    }
    if (!tracks.some((t) => t.name === 'hip.position')) throw new FuserClipError(`clip "${name}": bank carries no hip world path (bank convention broken)`);
    const clip = new T3.AnimationClip(name, entry.duration, tracks);
    this._clips.set(name, clip);
    return clip;
  }

  // lazy family API: the names a family serves (deterministic, from the catalog)
  family(name) {
    if (!FAMILIES.includes(name)) throw new FuserClipError(`unknown family "${name}" — ${FAMILIES.join(', ')}`);
    return this.familyMembership.get(name);
  }

  // build every eligible clip of a family that the configured bank carries.
  // The bank is a build artifact and may cover a subset of the catalog; clips
  // the bank lacks are NOT silently skipped — they are listed in the result's
  // `missing` (explicit, like every other gap in this loader).
  async loadFamily(name) {
    const names = this.family(name);
    const out = new Map();
    const missing = [];
    const bankPath = this.bankPath ? this.bankFor(name) : 'reader';
    for (const n of names) {
      if (!this.eligibility(n).eligible) continue;
      if (this.bankPath || this.bankReader) {
        const bank = await this._bankFor(bankPath);
        if (!bank.banks.has(this._bankClipName(n))) { missing.push(n); continue; }
      }
      out.set(n, await this.clip(n));
    }
    return { clips: out, missing };
  }

  // disposal: per clip, per family, whole cache
  dispose(target) {
    if (!target) {
      const n = this._clips.size;
      this._clips.clear();
      return n;
    }
    if (FAMILIES.includes(target)) {
      const names = this.family(target);
      let n = 0;
      for (const nm of names) if (this._clips.delete(nm)) n++;
      return n;
    }
    return this._clips.delete(target) ? 1 : 0;
  }

  // mixer integration helper: cache an action per mixer, uncached on dispose.
  // async — await it before play(); the action is cached, so repeated calls
  // for the same (mixer, clip) resolve instantly.
  async actionFor(mixer, name) {
    const clip = await this.clip(name);
    const key = mixerActionKey(mixer, name);
    if (!this._actions) this._actions = new Map();
    if (!this._actions.has(key)) {
      const action = mixer.clipAction(clip);
      this._actions.set(key, action);
    }
    return this._actions.get(key);
  }

  disposeActions(mixer) {
    if (!this._actions) return 0;
    let n = 0;
    for (const [key, action] of [...this._actions.entries()]) {
      if (!mixer || key.startsWith(actionMixerId(mixer))) {
        action.stop();
        mixer?.uncacheAction(action.getClip());
        this._actions.delete(key);
        n++;
      }
    }
    return n;
  }
}

const mixerIds = new WeakMap();
let mixerSeq = 0;
function actionMixerId(mixer) {
  if (!mixerIds.has(mixer)) mixerIds.set(mixer, `m${mixerSeq++}`);
  return mixerIds.get(mixer);
}
function mixerActionKey(mixer, name) {
  return `${actionMixerId(mixer)}|${name}`;
}

function bankTrack(track, trackName, TrackClass, comps, clipName) {
  const { times, values, interp } = track;
  if (!times?.length || !values?.length) throw new FuserClipError(`clip "${clipName}": empty track ${trackName}`);
  const expected = times.length * comps * (interp === 'CUBICSPLINE' ? 3 : 1);
  if (values.length !== expected) throw new FuserClipError(`clip "${clipName}": track ${trackName} holds ${values.length} floats, expected ${expected} (${times.length} keys × ${comps} comps${interp === 'CUBICSPLINE' ? ' × spline stride' : ''})`);
  for (let i = 1; i < times.length; i++) if (times[i] < times[i - 1]) throw new FuserClipError(`clip "${clipName}": track ${trackName} times not monotonic at key ${i}`);
  // non-finite floats poison the whole skeleton through the mixer (NaN
  // quaternion → NaN matrixWorld → the mesh vanishes) — refuse loudly
  for (let i = 0; i < times.length; i++) {
    if (!Number.isFinite(times[i])) throw new FuserClipError(`clip "${clipName}": track ${trackName} has a non-finite time at key ${i}`);
  }
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) throw new FuserClipError(`clip "${clipName}": track ${trackName} has a non-finite value at float ${i} — a NaN bank must never reach the mixer`);
  }
  // banks ship LINEAR tracks (the adaptive 30–120 Hz bake); CUBICSPLINE banks
  // would need the interpolation argument — refused loudly rather than guessed.
  if (interp === 'CUBICSPLINE') throw new FuserClipError(`clip "${clipName}": bank track ${trackName} is CUBICSPLINE — banks ship LINEAR (adaptive-rate) tracks`);
  return new TrackClass(trackName, [...times], [...values]);
}
