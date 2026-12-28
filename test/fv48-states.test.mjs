// P1-02/03 — the state→authentic-clip mapping: every candidate exists in the
// catalog with the claimed measured class; the resolution is deterministic,
// availability-aware, and never invents a combat chain; the constant-RootT
// rule is recorded per state; the RootT→motor interface stays explicit.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { states, bySpeed, resolve } from '../src/player/spider/fuser-states.js'

const catalog = JSON.parse(fs.readFileSync('assets/data.json', 'utf8'))
const byName = new Map(catalog.clips.map((c) => [c.name, c]))

test('every mapping candidate exists in the catalog with the claimed measured class', () => {
  const census = JSON.parse(fs.readFileSync('assets/verify/fv47_census.json', 'utf8'))
  const measured = new Map(census.census.map((c) => [c.clip, c.rootMotionClass]))
  for (const [state, entry] of Object.entries(states)) {
    assert.ok(entry.clips.length >= 1, `${state} has candidates`)
    for (const cand of entry.clips) {
      const c = byName.get(cand.name)
      assert.ok(c, `${state}: candidate ${cand.name} must exist in data.json`)
      const m = measured.get(cand.name)
      assert.equal(m, cand.cls, `${state}: ${cand.name} measured class ${m} must equal the claimed ${cand.cls}`)
    }
  }
})

test('the constant-RootT rule is recorded: fall/land/walk-hold states carry motor-owned travel', () => {
  for (const cand of states.fall.clips) {
    if (cand.name.startsWith('Fall_Back') || cand.name.startsWith('Fall_Front') || /^Fall[LR]$/.test(cand.name)) {
      assert.equal(cand.travel, 'motor', `${cand.name} is the constant-RootT family — travel must be motor-owned`)
    }
  }
  assert.equal(states.land.clips.find((c) => c.name === 'Land_F').travel, 'motor')
  assert.equal(states.walk.clips.find((c) => c.name === 'Walk1').travel, 'motor')
})

test('resolution is deterministic and by-speed picks match the foundation thresholds', () => {
  const all = (n) => true
  assert.equal(resolve('idle', 0, all).clip, 'Idle')
  assert.equal(resolve('jump', 2, all).clip, bySpeed.jump.under)
  assert.equal(resolve('jump', 6, all).clip, bySpeed.jump.over)
  assert.equal(resolve('land', 3, all).clip, bySpeed.land.under)
  assert.equal(resolve('land', 12, all).clip, bySpeed.land.over)
  assert.equal(resolve('swing', 0, all).clip, 'Swing6')
  const r1 = resolve('run', 7, all)
  assert.equal(r1.clip, 'Sprint')
  assert.equal(r1.loop, true)
  assert.equal(r1.travel, 'clip')
})

test('unavailable candidates fall back within the state, then explicitly to null', () => {
  const noIdle = (n) => n !== 'Idle'
  assert.equal(resolve('idle', 0, noIdle).clip, 'CombatIdle')
  const none = () => false
  assert.equal(resolve('idle', 0, none), null, 'no authentic candidate → explicit null (the caller falls back to the foundation chains, never silently)')
  const onlyHigh = (n) => n === 'Jump_High'
  assert.equal(resolve('jump', 2, onlyHigh).clip, 'Jump_High', 'by-speed picks fall back across the speed split')
})

test('no combat chain is invented: combat states resolve only to idles/runs', () => {
  // the mapping has no 'attack'/'combo' state at all
  assert.equal(states.attack, undefined)
  assert.equal(states.combat, undefined)
  // the combat-family clips referenced anywhere are idles/runs only
  for (const entry of Object.values(states)) {
    for (const cand of entry.clips) {
      assert.ok(!/DashAttack|BaseCombo|Baton_/.test(cand.name), `${cand.name} is combo/chain content — recreation pending owner captures, never mapped silently`)
    }
  }
})

test('unknown states resolve to null (the controller owns the vocabulary)', () => {
  assert.equal(resolve('not-a-state', 0, () => true), null)
})
