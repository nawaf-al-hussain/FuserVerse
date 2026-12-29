// fv-06 — the SMU texture pipeline: the v35 resolver and sanity pass.
//
// The matching table is pinned from the viewer's proven behavior: absolute
// Windows paths, id-style names without extension or with '.' → '_', and
// 3ds Max duplicate suffixes all resolve against the package's actual files,
// case/punctuation-insensitively; anything unmatched passes through.
// The sanity pass drops maps that failed to decode and lifts a pure-black
// diffuse to neutral gray — counted, never silent.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T3 from 'three'
import { smuTexResolver, smuTexSanity } from '../src/player/spider/smu-textures.js'

const entry = {
  dir: 'assets/smu_models/Agent_Nine/',
  files: ['Adriana_Soria_D.png', 'Adriana_Soria_S.png', 'Torso_N.png', 'suit_albedo.png'],
}

const resolve = smuTexResolver(entry)

test('the resolver matches the documented broken-reference families', () => {
  // absolute Windows path (Spider-Man Homecoming family)
  assert.equal(resolve('file:///C:/Users/rip/textures/Adriana_Soria_D.png'), 'assets/smu_models/Agent_Nine/Adriana_Soria_D.png')
  // id-style name without extension
  assert.equal(resolve('Adriana_Soria_D'), 'assets/smu_models/Agent_Nine/Adriana_Soria_D.png')
  // '.' → '_' spelling drift
  assert.equal(resolve('Adriana.Soria.D'), 'assets/smu_models/Agent_Nine/Adriana_Soria_D.png')
  // 3ds Max duplicate suffix
  assert.equal(resolve('Adriana_Soria_D.png_001'), 'assets/smu_models/Agent_Nine/Adriana_Soria_D.png')
  // case-insensitive
  assert.equal(resolve('TORSO_N.png'), 'assets/smu_models/Agent_Nine/Torso_N.png')
  // URL-encoded
  assert.equal(resolve('suit%20albedo.png'), 'assets/smu_models/Agent_Nine/suit_albedo.png')
  // backslash paths
  assert.equal(resolve('C:\\rip\\suit_albedo.png'), 'assets/smu_models/Agent_Nine/suit_albedo.png')
})

test('the resolver passes through what it cannot match — and never throws', () => {
  assert.equal(resolve('totally_other.png'), 'totally_other.png')
  assert.equal(resolve('https://cdn.example.com/tex/Torso_N.png'), 'assets/smu_models/Agent_Nine/Torso_N.png',
    'a remote URL whose basename matches still rewrites to the package file — offline-first, per the viewer\u2019s proven resolver')
  assert.equal(resolve(''), '')
  assert.equal(resolve('%zz'), '%zz', 'an undecodable URL passes through')
})

test('the sanity pass drops undecoded maps and lifts pure-black diffuses, counted', () => {
  const good = new T3.MeshBasicMaterial({ map: new T3.Texture({ width: 2, height: 2 }) })
  const broken = new T3.MeshBasicMaterial({ map: new T3.Texture(undefined) }) // no image: failed decode
  const black = new T3.MeshBasicMaterial({ color: new T3.Color(0, 0, 0) })
  black.map = new T3.Texture(undefined)
  const plain = new T3.MeshBasicMaterial()
  const mesh1 = new T3.Mesh(new T3.BufferGeometry(), [good, broken])
  const mesh2 = new T3.Mesh(new T3.BufferGeometry(), black)
  const mesh3 = new T3.Mesh(new T3.BufferGeometry(), plain)
  const root = new T3.Group()
  root.add(mesh1, mesh2, mesh3)
  const stats = smuTexSanity(root)
  assert.equal(stats.fixed, 1, 'one healthy map kept')
  assert.equal(stats.broken, 2, 'two broken maps dropped')
  assert.equal(mesh1.material[1].map, null)
  assert.equal(mesh2.material.map, null)
  assert.equal(mesh2.material.color.getHex(), 0x777777, 'the pure-black diffuse lifted to neutral gray')
  assert.equal(mesh3.material.map, null, 'mapless materials untouched (THREE defaults map to null)')
  assert.equal(mesh3.material.color.getHex(), 0xffffff)
})
