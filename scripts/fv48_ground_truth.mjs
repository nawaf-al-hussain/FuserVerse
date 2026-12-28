// fv48_ground_truth.mjs — load the canonical (stripped) GLB with three's real
// GLTFLoader in Node and dump ground-truth skinning numbers: bone matrixWorld
// at animated times, applyBoneTransform outputs, the loader's skeleton binds.
// This is the reference every other number in fv-48 is checked against.
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const bytes = readFileSync('/tmp/fv48_ground_truth.glb');
const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

const loader = new GLTFLoader();
const gltf = await new Promise((res, rej) => loader.parse(arrayBuffer, '', res, rej));
const scene = gltf.scene;
scene.updateMatrixWorld(true);

const bones = {};
scene.traverse((o) => {
  if (o.isBone || o.name === 'FuserRig' || o.name === 'Armature') {
    // GLTFLoader sanitizes node names (colons dropped) for animation binding
    bones[o.name] = o;
    bones[o.name.replaceAll('mixamorig', 'mixamorig:')] = o;
  }
});
console.log('bones loaded:', Object.keys(bones).length);
const mesh = scene.getObjectByProperty('isSkinnedMesh', true);
console.log('skinned mesh:', mesh.name, 'bindMatrix identity?', mesh.bindMatrix.equals(new (mesh.bindMatrix.constructor)()));
console.log('skeleton bones:', mesh.skeleton.bones.length, 'boneInverses:', mesh.skeleton.boneInverses.length);

// clip 'Idle' at t=0.457: drive via AnimationMixer exactly like the viewer
const mixer = new (mesh.animationMixer?.constructor ?? (await import('three')).AnimationMixer)(scene);
const clip = gltf.animations.find((a) => a.name === 'Idle');
const action = mixer.clipAction(clip);
action.play();
mixer.setTime(0.457);
scene.updateMatrixWorld(true);

const T3 = await import('three');
const read = (name) => {
  const b = bones[name];
  const p = new T3.Vector3(), q = new T3.Quaternion(), s = new T3.Vector3();
  b.matrixWorld.decompose(p, q, s);
  return { p: p.toArray().map((v) => +v.toFixed(5)), q: [q.x, q.y, q.z, q.w].map((v) => +v.toFixed(6)), s: s.toArray().map((v) => +v.toFixed(4)) };
};
for (const name of ['FuserRig', 'mixamorig:Hips', 'mixamorig:LeftShoulder', 'mixamorig:LeftArm', 'mixamorig:LeftHand', 'mixamorig:LeftHandIndex1', 'mixamorig:RightHandIndex3']) {
  if (!bones[name]) { console.log('MISSING', name); continue; }
  console.log(name.padEnd(26), JSON.stringify(read(name)));
}

// skin one vertex through the loader-built skeleton (the oracle path)
const posAttr = mesh.geometry.attributes.position;
const v0 = new T3.Vector3().fromBufferAttribute(posAttr, 0);
const skinIndex = mesh.geometry.attributes.skinIndex;
const skinWeight = mesh.geometry.attributes.skinWeight;
console.log('v0 geom:', v0.toArray().map((x) => +x.toFixed(5)), 'joints:', Array.from(skinIndex.array.slice(0, 4)), 'weights:', Array.from(skinWeight.array.slice(0, 4)).map((x) => +x.toFixed(3)));
const out = mesh.applyBoneTransform(0, new T3.Vector3().copy(v0));
console.log('applyBoneTransform(0) LOCAL:', out.toArray().map((x) => +x.toFixed(6)));
const world = out.clone().applyMatrix4(mesh.matrixWorld);
console.log('net WORLD:', world.toArray().map((x) => +x.toFixed(6)));
// a mid-limb vertex (find one weighted to LeftArm = joint idx 7)
let vi = -1;
for (let i = 0; i < skinIndex.count; i++) if (skinIndex.array[i * 4] === 7 && skinWeight.array[i * 4] > 0.9) { vi = i; break; }
if (vi >= 0) {
  const vv = new T3.Vector3().fromBufferAttribute(posAttr, vi);
  const o2 = mesh.applyBoneTransform(vi, new T3.Vector3().copy(vv));
  console.log(`vertex ${vi} (LeftArm-weighted) LOCAL:`, o2.toArray().map((x) => +x.toFixed(6)), 'WORLD:', o2.clone().applyMatrix4(mesh.matrixWorld).toArray().map((x) => +x.toFixed(6)));
}
