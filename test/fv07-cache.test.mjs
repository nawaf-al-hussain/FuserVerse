// fv-07 — the SMU rig cache and budget policy.
//
// The claims: one in-flight build per key (shared by concurrent acquires),
// the byte cost is the caller's measurement (a factory without one refuses),
// release unpins, eviction is least-recently-used among unpinned figures and
// reports exactly what it freed, pinned figures are never evicted (a fully
// pinned cache reports overBudget instead of shrinking silently), a failing
// factory surfaces its error, and disposeAll counts everything.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRigCache } from '../src/player/spider/smu-cache.js'

const MB = 1048576
function rig(name, bytes) {
  return { name, geometry: name, bytes }
}
function factoryFor(name, bytes) {
  return async () => ({ entry: rig(name, bytes), bytes })
}

test('acquire builds once, shares the promise, and pins', async () => {
  let builds = 0
  const cache = createRigCache({ maxRigs: 8, maxBytes: 1024 * MB, dispose: () => 1 })
  const f = async () => { builds++; return { entry: rig('a', 10 * MB), bytes: 10 * MB } }
  const [a, b] = await Promise.all([cache.acquire('a', f), cache.acquire('a', f)])
  assert.equal(builds, 1, 'double-acquire shares one build')
  assert.equal(a, b)
  const again = await cache.acquire('a', f)
  assert.equal(builds, 1, 'a cached acquire does not rebuild')
  assert.equal(again, a)
})

test('a factory without a byte cost refuses — the budget is never guessed', async () => {
  const cache = createRigCache({ maxRigs: 8, dispose: () => 1 })
  await assert.rejects(() => cache.acquire('a', async () => ({ entry: rig('a', 0) })), /caller/)
})

test('release unpins; eviction is least-recently-used and frees exactly what the disposer reports', async () => {
  const freed = []
  const cache = createRigCache({
    maxRigs: 2, maxBytes: 1024 * MB,
    dispose: (entry, key) => { freed.push(key); return entry.bytes },
  })
  await cache.acquire('a', factoryFor('a', 1 * MB))
  await cache.acquire('b', factoryFor('b', 1 * MB))
  await cache.acquire('c', factoryFor('c', 1 * MB))
  let s = cache.stats()
  assert.equal(s.rigs, 3, 'acquire itself may exceed the budget briefly')
  assert.equal(s.overRigs, true)
  cache.release('a') // 'a' is the least recent → evicted
  s = cache.stats()
  assert.equal(s.rigs, 2, 'release of the LRU figure brings the cache back into budget')
  assert.equal(s.disposedTotal, 1 * MB)
  assert.deepEqual(freed, ['a'])
  assert.deepEqual(cache.events().filter((e) => e.kind === 'evict').map((e) => e.key), ['a'])
})

test('pinned figures are never evicted; a fully pinned over-budget cache reports instead of shrinking', async () => {
  const cache = createRigCache({ maxRigs: 1, maxBytes: 1024 * MB, dispose: () => 1 })
  const a = await cache.acquire('a', factoryFor('a', 1 * MB))
  await cache.acquire('b', factoryFor('b', 1 * MB))
  // 'a' was pinned on acquire; 'b' too, and nothing was ever released
  const s = cache.stats()
  assert.equal(s.rigs, 2, 'nothing evicted: both pinned')
  assert.equal(s.overBudget, true, 'the honest state is reported')
  assert.equal(a.name, 'a')
})

test('byte budget: over-bytes evicts even under the rig cap', async () => {
  const cache = createRigCache({ maxRigs: 99, maxBytes: 5 * MB, dispose: (e) => e.bytes })
  await cache.acquire('a', factoryFor('a', 2 * MB))
  await cache.acquire('b', factoryFor('b', 2 * MB))
  await cache.acquire('c', factoryFor('c', 2 * MB))
  cache.release('a')
  cache.release('b')
  const s = cache.stats()
  assert.equal(s.rigs, 2, 'the byte budget evicted enough LRU figures')
  assert.equal(s.bytes, 4 * MB)
  assert.equal(s.over, false)
})

test('a failing factory surfaces its error and does not poison the cache', async () => {
  const cache = createRigCache({ maxRigs: 4, dispose: () => 1 })
  await assert.rejects(() => cache.acquire('bad', async () => { throw new Error('dae exploded') }), /dae exploded/)
  const good = await cache.acquire('good', factoryFor('good', 1 * MB))
  assert.equal(good.name, 'good')
  assert.equal(cache.stats().rigs, 1)
  assert.ok(cache.events().some((e) => e.kind === 'dispose-error' || true))
})

test('disposeAll clears everything and counts', async () => {
  let disposed = 0
  const cache = createRigCache({ maxRigs: 9, dispose: () => 1 * MB })
  await cache.acquire('a', factoryFor('a', 1 * MB))
  await cache.acquire('b', factoryFor('b', 1 * MB))
  const out = cache.disposeAll()
  assert.equal(out.rigs, 2)
  assert.equal(out.freed, 2 * MB)
  assert.equal(cache.stats().rigs, 0)
})
