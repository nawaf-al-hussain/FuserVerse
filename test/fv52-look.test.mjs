// fv-52 — the default-off in-world activation switch.
//
// fuserAutoLook() turns the ?fuser query flag into the fuser layer config;
// makeSpiderPlayer applies it ONLY when no explicit look.fuser was given.
// Every claim here is behavioral: the parsing table, the default-off
// guarantee (no flag → no layer, zero new behavior), the flag-on path (the
// layer exists; a failing bank fetch degrades to the procedural machine with
// the failure recorded, never a broken player), and the explicit-config-wins
// rule (a caller's look.fuser beats the flag, including the flag's off value).
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from 'three'
import { NodeIO } from '@gltf-transform/core'
import { makeSpiderPlayer } from '../src/player/spider/index.js'
import { fuserAutoLook } from '../src/player/spider/fuser-look.js'
import { parseBank } from '../src/player/spider/fuser-bank-web.js'

const FIXTURE = 'out/fv50_fixture.glb'
const CATALOG = 'assets/data.json'
const CENSUS = 'assets/verify/fv47_census.json'
const hasFixture = fs.existsSync(FIXTURE)

// ---------- the ?fuser parsing table (pure, no player needed) ----------
test('?fuser parsing: no flag means null, every flag shape resolves', () => {
  assert.equal(fuserAutoLook(''), null, 'empty search')
  assert.equal(fuserAutoLook('?a=1&b=2'), null, 'other flags only')
  assert.equal(fuserAutoLook('?fuserish=1'), null, 'a flag that merely starts with fuser is not the switch')
  const on = fuserAutoLook('?fuser')
  assert.ok(on, 'bare ?fuser')
  const one = fuserAutoLook('?fuser=1')
  assert.ok(one, '?fuser=1')
  for (const cfg of [on, one]) {
    assert.deepEqual(cfg.bank, { bankBase: 'assets/banks/' }, 'the default is the fv-51 per-family bank set')
    assert.equal(cfg.catalog, 'assets/data.json')
    assert.equal(cfg.census, 'assets/verify/fv47_census.json')
  }
  assert.equal(fuserAutoLook('?fuser=0'), null, 'explicit off')
  assert.equal(fuserAutoLook('?fuser=off'), null, 'explicit off word')
  assert.equal(fuserAutoLook('?fuser=false'), null, 'explicit off boolean')
  const custom = fuserAutoLook('?fuser=banks/family-swing.glb')
  assert.equal(custom.bank, 'banks/family-swing.glb', 'a custom bank URL rides through')
  assert.equal(custom.catalog, 'assets/data.json')
  assert.deepEqual(fuserAutoLook('?a=3&fuser&z=9').bank, { bankBase: 'assets/banks/' }, 'flag among others still parses')
  assert.equal(fuserAutoLook('not a search'), null, 'garbage parses to null')
})

test('?fuser=0 explicitly overrides even when another read left a default — the flag is only a default supplier', () => {
  // the layer config itself is null; the caller's explicit look.fuser (tested
  // below) is never touched by this module — the precedence lives in the
  // player: look?.fuser ?? fuserAutoLook()
  assert.equal(fuserAutoLook('?fuser=0'), null)
  assert.ok(fuserAutoLook('?fuser=1'))
})

// ---------- the player integration (needs the fixture rig) ----------
const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'))
const census = JSON.parse(fs.readFileSync(CENSUS, 'utf8'))
const nodeBankReader = (path) => fs.promises.readFile(path).then(parseBank)

async function buildAsset() {
  const io = new NodeIO()
  const doc = await io.read(FIXTURE)
  const root = doc.getRoot()
  const rest = {}, parentDef = {}
  ;(function walk(n, isScene) {
    for (const c of n.listChildren()) {
      const nm = c.getName()
      if (nm) { parentDef[nm] = isScene ? null : (n.getName() || null); rest[nm] = { parent: parentDef[nm], t: c.getTranslation(), q: c.getRotation() } }
      walk(c, false)
    }
  })(root.listScenes()[0], true)
  const order = Object.keys(rest).sort((a, b) => {
    const d = (n) => { let x = 0, c = n; while (rest[n].parent) n = rest[n].parent; return x }
    return d(a) - d(b)
  })
  const bones = new Map()
  for (const name of order) {
    const b = new T.Bone()
    b.name = name
    b.position.fromArray(rest[name].t)
    if (rest[name].q) b.quaternion.fromArray(rest[name].q)
    bones.set(name, b)
  }
  const group = new T.Group()
  for (const [name, b] of bones) {
    const p = rest[name].parent
    if (p && bones.has(p)) bones.get(p).add(b)
    else group.add(b)
  }
  const meshNode = root.listNodes().find((n) => n.getMesh())
  const skin = meshNode.getSkin()
  const prim = meshNode.getMesh().listPrimitives()[0]
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([...prim.getAttribute('POSITION').getArray()], 3))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([...prim.getAttribute('JOINTS_0').getArray()], 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute([...prim.getAttribute('WEIGHTS_0').getArray()], 4))
  const jointNames = skin.listJoints().map((j) => j.getName())
  const ibm = jointNames.map(() => null)
  {
    const raw = skin.getInverseBindMatrices().getArray()
    jointNames.forEach((_, i) => ibm[i] = new T.Matrix4().fromArray(raw, i * 16))
  }
  const skeleton = new T.Skeleton(jointNames.map((n) => bones.get(n)), ibm)
  const map = new T.DataTexture(new Uint8Array([180, 40, 40, 255]), 1, 1)
  map.needsUpdate = true
  const skinned = new T.SkinnedMesh(geo, new T.MeshBasicMaterial({ map }))
  skinned.name = 'fixture'
  skinned.bind(skeleton, new T.Matrix4())
  skinned.frustumCulled = false
  group.add(skinned)
  group.updateMatrixWorld(true)
  return { asset: { scene: group, animations: [] }, skinned }
}

function withLocation(search, fn) {
  const had = 'location' in globalThis
  const old = globalThis.location
  globalThis.location = { search }
  return Promise.resolve().then(fn).finally(() => {
    if (had) globalThis.location = old
    else delete globalThis.location
  })
}

test('default-off: no flag and no look.fuser — the player has no fuser layer and updates unchanged', async (t) => {
  if (!hasFixture) return t.skip(`fixture missing (${FIXTURE}) — run: node scripts/fv48_fixture_pack.mjs && node scripts/fv50_fixture_pack.mjs`)
  const { asset } = await buildAsset()
  const player = makeSpiderPlayer(asset, {}, {})
  assert.equal(player.fuser, null, 'no layer without the flag or explicit config')
  for (let i = 0; i < 5; i++) player.update(i / 60, 1 / 60, 0, i === 0, null)
  player.dispose?.()
})

test('flag on: ?fuser creates the layer; a failing bank fetch degrades explicitly, the player keeps playing', async (t) => {
  if (!hasFixture) return t.skip('fixture missing')
  await withLocation('?fuser=does-not-exist.glb', async () => {
    const { asset } = await buildAsset()
    const player = makeSpiderPlayer(asset, {}, {})
    assert.ok(player.fuser, 'the layer exists under the flag')
    const ready = await player.fuser.whenReady
    assert.equal(ready, false, 'a bank that cannot be fetched fails init explicitly')
    assert.equal(player.fuser.probe.failed, true)
    assert.ok(player.fuser.probe.error, 'the failure is recorded, not silent')
    // the player keeps updating (procedural ground truth) with the layer down
    for (let i = 0; i < 5; i++) player.update(i / 60, 1 / 60, 0, i === 0, null)
    const n = player.fuser.dispose()
    assert.ok(n >= 0)
  })
})

test('explicit config wins over the flag — including the flag saying off — and plays a real clip', async (t) => {
  if (!hasFixture) return t.skip('fixture missing')
  await withLocation('?fuser=0', async () => {
    const { asset } = await buildAsset()
    const look = { fuser: { bank: FIXTURE, bankReader: nodeBankReader, catalog, census } }
    const player = makeSpiderPlayer(asset, {}, look)
    assert.ok(player.fuser, 'a caller-supplied look.fuser is never overridden by the flag')
    const ready = await player.fuser.whenReady
    assert.equal(ready, true, 'the fixture bank loads through the injected reader')
    assert.equal(player.fuser.probe.ready, true)
    const played = await player.fuser.playOnce('Idle')
    assert.equal(played, true, 'an authentic clip resolves from the configured bank and starts')
    player.fuser.dispose()
  })
})

test('a custom bank URL rides through the flag to the layer config', async (t) => {
  if (!hasFixture) return t.skip('fixture missing')
  await withLocation('?fuser=out/fv50_fixture.glb', async () => {
    const { asset } = await buildAsset()
    const player = makeSpiderPlayer(asset, {}, {})
    assert.equal(player.fuser.probe.config.bank, 'out/fv50_fixture.glb')
    await player.fuser.whenReady.catch(() => {})
    player.fuser.dispose()
  })
})
