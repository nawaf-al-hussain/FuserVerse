// fv48_compare_eval.mjs — compare fv-48's own track evaluation + composition
// against three's GLTFLoader runtime (the ground truth) at identical times.
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as T3 from 'three';
import { NodeIO } from '@gltf-transform/core';
import { evalVec3, evalQuat, composeWorlds } from './fv48_layout_rig.mjs';

// ---------- my pipeline (mirror of the bake's data structures) ----------
const io = new NodeIO();
const doc = await io.read('assets/spiderman-animations.glb');
const root = doc.getRoot();
const scene0 = root.listScenes()[0];
const restOf = {};
const fparent = {};
(function walk(n) {
  for (const c of n.listChildren()) {
    const nm = c.getName();
    if (nm) { fparent[nm] = n.getName() || null; restOf[nm] = { parent: fparent[nm], restT: c.getTranslation(), restQ: c.getRotation(), restS: c.getScale() }; }
    walk(c);
  }
})(scene0);
const depthOf = (n) => { let d = 0, c = n; while (fparent[c]) { c = fparent[c]; d++; } return d; };
const order = Object.keys(restOf).sort((a, b) => depthOf(a) - depthOf(b));
const anim = root.listAnimations().find((a) => a.getName() === 'Idle');
const ch = {};
for (const c of anim.listChannels()) {
  const n = c.getTargetNode(); if (!n) continue;
  const sm = c.getSampler();
  ch[n.getName()] ??= {};
  ch[n.getName()][c.getTargetPath()] = { times: sm.getInput().getArray(), values: sm.getOutput().getArray(), interp: sm.getInterpolation() || 'LINEAR' };
}
function myWorldsAt(t) {
  const locals = new Map();
  for (const [nm, props] of Object.entries(ch)) {
    const l = {};
    if (props.translation) l.t = evalVec3(props.translation.times, props.translation.values, props.translation.interp, t);
    if (props.rotation) l.q = evalQuat(props.rotation.times, props.rotation.values, props.rotation.interp, t);
    if (Object.keys(l).length) locals.set(nm, l);
  }
  return composeWorlds(restOf, order, locals);
}

// ---------- the loader ground truth ----------
const bytes = readFileSync('/tmp/fv48_ground_truth.glb');
const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const loader = new GLTFLoader();
const gltf = await new Promise((res, rej) => loader.parse(ab, '', res, rej));
const scene = gltf.scene;
const bones = {};
scene.traverse((o) => {
  if (o.isBone || o.name === 'FuserRig' || o.name === 'Armature') {
    bones[o.name] = o;
    bones[o.name.replaceAll('mixamorig', 'mixamorig:')] = o;
  }
});
const mixer = new T3.AnimationMixer(scene);
const action = mixer.clipAction(gltf.animations.find((a) => a.name === 'Idle'));
action.play();

const probeNames = ['FuserRig', 'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand', 'mixamorig:LeftHandIndex1', 'mixamorig:LeftHandIndex3', 'mixamorig:RightHandIndex3', 'mixamorig:LeftUpLeg', 'mixamorig:LeftFoot'];
const vT = new T3.Vector3(), qT = new T3.Quaternion(), sT = new T3.Vector3();
let worst = 0, worstAt = '';
for (const t of [0, 0.0333333, 0.457, 1.0, 1.2345, 2.6789, 3.99]) {
  mixer.setTime(t);
  scene.updateMatrixWorld(true);
  const mine = myWorldsAt(t);
  for (const name of probeNames) {
    const b = bones[name];
    b.matrixWorld.decompose(vT, qT, sT);
    const m = mine[name];
    if (!m) { console.log('MISSING mine for', name); continue; }
    const pD = vT.distanceTo(new T3.Vector3().fromArray ? vT.distanceTo(new T3.Vector3(m.elements[12], m.elements[13], m.elements[14])) : 0);
    const qM = new T3.Quaternion().setFromRotationMatrix(m);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(qT.dot(qM)))) * 180 / Math.PI;
    const pD2 = vT.distanceTo(new T3.Vector3(m.elements[12], m.elements[13], m.elements[14]));
    if (ang > worst) { worst = ang; worstAt = `${name}@${t}`; }
    if (ang > 0.5 || pD2 > 0.005)
      console.log(`t=${t} ${name}: angle=${ang.toFixed(3)}° posDiff=${pD2.toFixed(5)} loaderQ=[${[qT.x,qT.y,qT.z,qT.w].map(v=>+v.toFixed(4))}] mineQ=[${[qM.x,qM.y,qM.z,qM.w].map(v=>+v.toFixed(4))}]`);
  }
}
console.log('worst angle vs loader:', worst.toFixed(4), '° at', worstAt);
