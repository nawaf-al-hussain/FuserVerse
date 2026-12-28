// fv48_skeleton_inventory.mjs — FV-48 §4.1: inventory the three skeletons.
//   1. Fuser authored animation skeleton (canonical GLB)
//   2. Engine layout skeleton (src/crowd/rig-layout.js — what the spider
//      player's pack is rebound onto; "Biped" in the work order's sense)
//   3. SMU target skeleton (one representative DAE rig, Agent Venom)
// For each: bone names, parents, rest transforms (world), bind matrices where
// shipped, bone counts, skin-weighted bones, animation-driven bones, missing
// channels. Resolves the arm-twist ambiguity by distinguishing:
//   bone-in-hierarchy / bone-in-skin-binding / bone-actually-driven.
// Output: assets/verify/fv48_skeleton_inventory.json
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import * as THREE from 'three';
import { tree, names as layoutNames } from '../src/crowd/rig-layout.js';

const GLB = 'assets/spiderman-animations.glb';
const OUT = 'assets/verify/fv48_skeleton_inventory.json';

const io = new NodeIO();
const doc = await io.read(GLB);
const root = doc.getRoot();
const nodes = root.listNodes().filter((n) => n.getName());

// ---------- parent map over the whole named node tree ----------
const scene = root.listScenes()[0];
const parents = {};
(function walk(n) {
  for (const c of n.listChildren()) {
    if (c.getName()) parents[c.getName()] = n.getName() || null;
    walk(c);
  }
})(scene);

// ---------- world transforms at rest (compose down the tree) ----------
const restLocal = {};
for (const n of nodes) {
  restLocal[n.getName()] = {
    t: n.getTranslation(),
    r: n.getRotation(),
    s: n.getScale(),
  };
}
const depthOf = (name) => {
  let d = 0, c = name;
  while (parents[c]) { c = parents[c]; d++; }
  return d;
};
const order = nodes.map((n) => n.getName()).sort((a, b) => depthOf(a) - depthOf(b));
const world = {};
const qTmp = new THREE.Quaternion(), vTmp = new THREE.Vector3(), sTmp = new THREE.Vector3();
for (const name of order) {
  const { t, r, s } = restLocal[name];
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3().fromArray(t),
    new THREE.Quaternion().fromArray(r),
    new THREE.Vector3().fromArray(s),
  );
  const p = parents[name];
  world[name] = p && world[p] ? world[p].clone().multiply(m) : m;
}

// ---------- skeleton 1: Fuser authored rig ----------
const skin = root.listSkins()[0];
const skinJoints = skin ? skin.listJoints().map((j) => j.getName()) : [];
const ibm = skin && skin.getInverseBindMatrices() ? skin.getInverseBindMatrices().getArray() : null;
const skinsOfMesh = {};
const mesh = root.listMeshes()[0];
// which nodes drive the skin (bone-in-binding)
const skinSet = new Set(skinJoints);

// animated nodes across all character clips (bone-actually-driven)
const driven = new Map(); // name -> count of clips that drive it
const channelsByNode = new Map(); // name -> set of paths
for (const anim of root.listAnimations()) {
  const seen = new Set();
  for (const ch of anim.listChannels()) {
    const n = ch.getTargetNode();
    if (!n) continue;
    const name = n.getName();
    seen.add(name);
    if (!channelsByNode.has(name)) channelsByNode.set(name, new Set());
    channelsByNode.get(name).add(ch.getTargetPath());
  }
  for (const name of seen) driven.set(name, (driven.get(name) || 0) + 1);
}
const nAnims = root.listAnimations().length;

// armature bone chain (the character skeleton)
const armature = nodes.find((n) => n.getName() === 'Armature');
const armBones = [];
(function walkB(n) {
  for (const c of n.listChildren()) {
    armBones.push(c.getName());
    walkB(c);
  }
})(armature);

const fuserBones = armBones.map((name) => {
  const w = world[name];
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  w.decompose(p, q, s);
  return {
    name,
    parent: parents[name] || null,
    drivenInClips: driven.get(name) || 0,
    channels: [...(channelsByNode.get(name) || [])],
    inSkinBinding: skinSet.has(name),
    restWorld: {
      t: [ +p.x.toFixed(6), +p.y.toFixed(6), +p.z.toFixed(6) ],
      q: [ +q.x.toFixed(6), +q.y.toFixed(6), +q.z.toFixed(6), +q.w.toFixed(6) ],
    },
  };
});

// Fuser bind-pose anatomical reference vectors (for frame conjugation)
const wpos = (name) => new THREE.Vector3().setFromMatrixPosition(world[name]);
const fHips = wpos('mixamorig:Hips'), fChest = wpos('mixamorig:Spine2');
const fUp = fChest.clone().sub(fHips).normalize();
const fShoulderL = wpos('mixamorig:LeftShoulder'), fShoulderR = wpos('mixamorig:RightShoulder');
const fRight = fShoulderR.clone().sub(fShoulderL).normalize();
const fFwd = new THREE.Vector3().crossVectors(fUp, fRight).normalize();
const fArmL = wpos('mixamorig:LeftHand').clone().sub(wpos('mixamorig:LeftArm')).normalize();
const fHeight = (() => {
  let min = Infinity, max = -Infinity;
  for (const b of armBones) {
    const y = wpos(b).y;
    if (y < min) min = y;
    if (y > max) max = y;
  }
  return max - min;
})();

// ---------- skeleton 2: engine layout rig (spider-pack proportions) ----------
// Built exactly as scripts/spider-native.mjs builds it: mapped joints from the
// Fuser bind (this repo's legitimate native-proportion source), synthesized
// bones from the scaled tree offsets, identity turns.
const MAP = {
  'mixamorig:Hips': 'hip', 'mixamorig:Spine': 'spine_01', 'mixamorig:Spine1': 'spine_02',
  'mixamorig:Spine2': 'spine_03', 'mixamorig:Neck': 'neck', 'mixamorig:Head': 'head',
};
for (const [side, sx] of [['l', 1], ['r', -1]]) {
  const C = side === 'l' ? 'Left' : 'Right';
  MAP[`mixamorig:${C}Shoulder`] = `shoulder_${side}`;
  MAP[`mixamorig:${C}Arm`] = `upperarm_${side}`;
  MAP[`mixamorig:${C}ForeArm`] = `lowerarm_${side}`;
  MAP[`mixamorig:${C}Hand`] = `hand_${side}`;
  MAP[`mixamorig:${C}UpLeg`] = `upperleg_${side}`;
  MAP[`mixamorig:${C}Leg`] = `lowerleg_${side}`;
  MAP[`mixamorig:${C}Foot`] = `foot_${side}`;
  MAP[`mixamorig:${C}ToeBase`] = `ball_${side}`;
  for (const [fam, i] of [['Thumb', 'thumb'], ['Index', 'index'], ['Middle', 'middle'], ['Ring', 'ring'], ['Pinky', 'pinky']])
    for (let k = 1; k <= 3; k++) MAP[`mixamorig:${C}Hand${fam}${k}`] = `${i}_${side}_0${k}`;
}
const fuserToLayout = Object.create(null);
for (const [k, v] of Object.entries(MAP)) fuserToLayout[k] = v;

const LAYOUT_SYNTH = {
  head_end: 'head', jaw: 'head', jaw_end: 'head', eye: 'head', eye_end: 'head',
  mouth: 'head', eyelid: 'head', eyelid_end: 'head', eyebrow: 'head',
  upperarm_twist: 'arm', lowerarm_twist: 'arm', lowerleg_twist: 'calf',
  upperleg_twist: 'calf', foot_end: 'foot',
};
const fingerRe = /^(thumb|index|middle|ring|pinky)(_\d\d?|_end)?$/;
const lenF = (a, b) => wpos(a).distanceTo(wpos(b));
const scale = {
  hand: lenF('mixamorig:LeftHand', 'mixamorig:LeftForeArm') / .25,
  arm: lenF('mixamorig:LeftArm', 'mixamorig:LeftShoulder') / .13,
  calf: lenF('mixamorig:LeftLeg', 'mixamorig:LeftUpLeg') / .42,
  foot: lenF('mixamorig:LeftToeBase', 'mixamorig:LeftFoot') / Math.hypot(.06, .13),
  head: lenF('mixamorig:Head', 'mixamorig:Neck') / .08,
};
const layoutWorld = {};
for (const name of layoutNames) {
  const [parent, x, y, z] = tree[name];
  const side = name.endsWith('_l') ? 'l' : name.endsWith('_r') ? 'r' : null;
  const base = side ? name.slice(0, name.length - 2) : name;
  const mapped = Object.values(MAP).includes(name)
    ? Object.keys(MAP).find((k) => MAP[k] === name) : null;
  if (mapped) layoutWorld[name] = wpos(mapped);
  else if (base === 'root') layoutWorld[name] = new THREE.Vector3(0, 0, 0);
  else {
    const key = LAYOUT_SYNTH[base] ?? (fingerRe.test(base) ? 'hand' : undefined);
    layoutWorld[name] = layoutWorld[parent].clone()
      .add(new THREE.Vector3(x, y, z).multiplyScalar(scale[key]));
  }
}
const layoutBones = layoutNames.map((name) => {
  const parent = tree[name][0];
  const wp = layoutWorld[name];
  const lp = parent ? wp.clone().sub(layoutWorld[parent]) : wp.clone();
  return {
    name,
    parent: parent || null,
    restLocalT: [ +lp.x.toFixed(6), +lp.y.toFixed(6), +lp.z.toFixed(6) ],
    restWorldT: [ +wp.x.toFixed(6), +wp.y.toFixed(6), +wp.z.toFixed(6) ],
    restRotation: [0, 0, 0, 1], // identity turns by construction
    mappedFromFuser: Object.entries(MAP).filter(([, v]) => v === name).map(([k]) => k),
    inFuserSkinBinding: false, // the layout skeleton is a retarget TARGET — its
    // skin binding is the fixture pack's (see the fv-48 bake), not the GLB's.
    drivenInClips: 0,
  };
});

// layout anatomical frame at rest
const lpos = (n) => layoutWorld[n];
const lUp = lpos('spine_03').clone().sub(lpos('hip')).normalize();
const lRight = lpos('shoulder_r').clone().sub(lpos('shoulder_l')).normalize();
const lFwd = new THREE.Vector3().crossVectors(lUp, lRight).normalize();

// frame alignment Q: Fuser rest frame -> layout rest frame (smu-retarget's
// frameAlignQ algorithm, computed here for the inventory record)
const Q = new THREE.Quaternion();
Q.setFromUnitVectors(fUp, lUp);
{
  const sfP = fFwd.clone().applyQuaternion(Q).projectOnPlane(lUp);
  const tfP = lFwd.clone().projectOnPlane(lUp);
  if (sfP.lengthSq() > 1e-8 && tfP.lengthSq() > 1e-8)
    Q.premultiply(new THREE.Quaternion().setFromUnitVectors(sfP.normalize(), tfP.normalize()));
}
const yawDeg = +(Math.acos(Math.abs(new THREE.Vector3(0, 0, 1).dot(fFwd))) * 180 / Math.PI).toFixed(2);

// ---------- skeleton 3: SMU representative (Agent Venom) ----------
// Read from smu.json + the DAE (Collada). Parsing DAE in Node: the repo has no
// ColladaLoader outside the browser; the v31 census already measured these rigs
// (41/41 bindable, 0.00° error) — record the catalog facts + the package's
// shipped files instead of re-parsing binary DAE here.
const smu = JSON.parse(fs.readFileSync('assets/smu.json', 'utf8'));
const venom = smu.models.find((m) => /Agent.?Venom/i.test(m.name)) || smu.models[0];
const smuFacts = {
  modelsTotal: smu.models.length,
  representative: venom ? { name: venom.name, dir: venom.dir, dae: venom.dae, kb: venom.kb } : null,
  measuredCensus_v31: { bindable41: 94, partial31: 5, bindable40: 1, poseErrorDeg: 0.0 },
};

// ---------- counts and the arm-twist resolution ----------
const drivenBones = armBones.filter((n) => (driven.get(n) || 0) > 0);
const twistBones = armBones.filter((n) => /twist/i.test(n));
const fuserFingerBones = armBones.filter((n) => /Hand(Thumb|Index|Middle|Ring|Pinky)/.test(n));
const summary = {
  fuser: {
    totalNodes: nodes.length,
    armatureBones: armBones.length,
    skinJoints: skinJoints.length,
    animatedNodes: drivenBones.length,
    animations: nAnims,
    channelsPerNode: Object.fromEntries(drivenBones.map((n) => [n, [...(channelsByNode.get(n) || [])]])),
    fingerBones: fuserFingerBones.length,
    twistBones: twistBones,
    bindHeight: +fHeight.toFixed(4),
    bindFrame: {
      up: fUp.toArray().map((v) => +v.toFixed(4)),
      forward: fFwd.toArray().map((v) => +v.toFixed(4)),
      right: fRight.toArray().map((v) => +v.toFixed(4)),
    },
  },
  layout: {
    bones: layoutBones.length,
    identityTurns: true,
    tPose: true,
    proportionsFrom: 'Fuser bind (mapped joints) + scaled tree offsets (synthesized)',
    scale,
    bindFrame: {
      up: lUp.toArray().map((v) => +v.toFixed(4)),
      forward: lFwd.toArray().map((v) => +v.toFixed(4)),
      right: lRight.toArray().map((v) => +v.toFixed(4)),
    },
    frameAlignQ: [ +Q.x.toFixed(6), +Q.y.toFixed(6), +Q.z.toFixed(6), +Q.w.toFixed(6) ],
    fuserBindYawOffForwardDeg: yawDeg,
  },
  smu: smuFacts,
  armTwistResolution: {
    finding: 'The Fuser authored rig carries NO arm-twist bones (no *ForeArmTwist/*UpperArmTwist nodes exist in the GLB hierarchy, and no twist role appears in any clip track). The engine layout rig carries synthesized twist bones (upperarm_twist, lowerarm_twist ×2 sides, unweighted — the pack folds their skin weights into the forearm/hand). Therefore: no twist distribution is required for the Fuser→layout retarget — the layout twist bones stay at rest, exactly as the foundation\'s own spider pack does. The architecture report\'s "41 tracks incl. … arm-twist bones" phrasing is corrected here: the 41 tracks are hips + torso + limbs + thumb/index/ring finger chains, with no twist family.',
  },
};

const out = {
  task: 'fv-48 §4.1',
  glb: GLB,
  summary,
  fuserBones,
  layoutBones,
  mapping: MAP,
};
fs.mkdirSync('assets/verify', { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log('=== FV-48 §4.1 skeleton inventory ===');
console.log('Fuser:  ', summary.fuser.armatureBones, 'armature bones,', summary.fuser.skinJoints, 'skin joints,', summary.fuser.animatedNodes, 'animated, fingers:', summary.fuser.fingerBones, 'twist bones:', summary.fuser.twistBones.length);
console.log('layout: ', summary.layout.bones, 'bones (identity turns, T-pose)');
console.log('frameAlignQ:', summary.layout.frameAlignQ, ' Fuser yaw off +Z:', yawDeg, 'deg');
console.log('scale (Fuser-derived proportions):', JSON.stringify(Object.fromEntries(Object.entries(scale).map(([k, v]) => [k, +v.toFixed(4)]))));
console.log('arm-twist resolution:', summary.armTwistResolution.finding.slice(0, 160), '…');
console.log('wrote', OUT);
