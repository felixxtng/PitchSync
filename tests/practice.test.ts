import test from 'node:test'
import assert from 'node:assert/strict'
import { contour, mixGains } from '../web/exercises'
import { adapt, Profile, recommend } from '../web/music'

import {
  Assessment,
  phase,
  plan,
  target,
  observe,
  learn,
  mergePractice,
  regions,
  type History,
} from '../web/assessment'

const user: Profile = { name: 'Custom', lo: 39, hi: 63, threshold: 25, latency: 60 }
test('60 seconds progress without voice, skipped notes or retries', () => {
  const test = new Assessment(user)
  for (let i = 0; i < 2400; i++) test.sample(i / 40, null)
  assert.equal(test.result(), null)
  assert.equal(phase(0).kind, 'hum')
  assert.equal(phase(59.99).kind, 'rest')
  assert.equal(phase(60).kind, 'done')
  for (let i = 0; i < 6; i++) {
    const t = 6 + i * 9
    assert.equal(phase(t).kind, 'listen')
    assert.equal(phase(t + 2).kind, 'ready')
    assert.equal(phase(t + 2.3).kind, 'sing')
    assert.equal(phase(t + 8.5).kind, 'rest')
  }
})
test('natural hum centres glides and steps even outside the preset', () => {
  const test = new Assessment(user)
  for (let i = 0; i < 200; i++) test.sample(i / 40, i % 10 ? 66 : 45)
  test.prepare()
  assert.equal(target(test.paths[0], 0), 66)
  assert.equal(target(test.paths[0], 1 / 3), 71)
  assert.equal(target(test.paths[0], 2 / 3), 61)
  assert.equal(target(test.paths[1], 0.5), 66)
  for (let n = 33; n <= 84; n++)
    for (const piece of plan(n).flat())
      assert.ok(piece.a >= 33 && piece.a <= 84 && piece.b >= 33 && piece.b <= 84)
})
test('measured endpoints use sung pitch, reject brief outliers and ignore playback, silence and rests', () => {
  const test = new Assessment(user)
  for (let i = 0; i < 2400; i++) {
    const t = i / 40
    test.sample(
      t,
      phase(t).kind !== 'sing' ? 80 : i % 100 === 0 ? 33 : i % 3 === 0 ? null : i % 2 ? 45 : 61,
    )
  }
  const out = test.result()!
  assert.ok(out.measured)
  assert.deepEqual([out.profile.lo, out.profile.hi], [45, 61])
  assert.equal(
    Object.values(test.accuracy).reduce((a, b) => a + b.count, 0),
    test.heard.length,
  )
})
test('singing one pitch off target gives evidence and preserves previous range', () => {
  const test = new Assessment(user)
  for (let i = 0; i < 2400; i++) test.sample(i / 40, 48)
  const out = test.result()!
  assert.equal(out.measured, false)
  assert.equal(out.profile.lo, user.lo)
  assert.ok(regions(test.accuracy).some((v) => v.percent === 0))
})
test('pitch map recognises a weak middle and learns from later practice in the sung octave', () => {
  const map: History = {},
    recent: History = {}
  for (let i = 0; i < 40; i++) {
    observe(map, 45, 45.45)
    observe(map, 52, 51)
    observe(map, 59, 59)
    learn(recent, 52.1, 10)
  }
  assert.deepEqual(
    regions(map).map((v) => v.percent),
    [100, 0, 100],
  )
  const updated = mergePractice({ ...user, accuracy: map }, recent)
  assert.deepEqual(
    regions(updated.accuracy!).map((v) => v.percent),
    [100, 50, 100],
  )
  assert.equal(map[52].close, 0)
  assert.deepEqual(
    regions({ 46: { count: 1, close: 0 } }).map((v) => v.percent),
    [null, null, null],
  )
})
test('neither weak results nor old flags remove a note from training', () => {
  const p = {
    ...user,
    lo: 43,
    hi: 62,
    ratings: { 55: 'difficult' },
    accuracy: { 55: { count: 80, close: 0 } },
  }
  const notes = [{ s: 0, e: 1, n: 55 }]
  assert.equal(adapt(notes, p, 'Smart', 0)[0].n, 55)
  assert.equal(recommend(notes, p), recommend(notes, { ...user, lo: 43, hi: 62 }))
})
test('mix, vocal solo, backing solo, silence and intermediate blends', () => {
  for (const [v, b] of [
    [1, 1],
    [1, 0],
    [0, 1],
    [0, 0],
    [0.25, 0.75],
  ]) {
    const [x, y] = mixGains(v, b)
    assert.equal(x, b)
    assert.equal(x + y, v)
  }
})
test('guide joins nearby notes and preserves quiet gaps and note centres', () => {
  const notes = [
    { s: 0, e: 0.12, n: 45 },
    { s: 0.12, e: 0.25, n: 46 },
    { s: 0.45, e: 0.65, n: 47 },
    { s: 1.5, e: 2, n: 48 },
  ]
  const line = contour(notes)
  assert.deepEqual(
    line.map((l) => l.join),
    [false, true, true, false],
  )
  line.forEach((v, i) => {
    const mid = (notes[i].s + notes[i].e) / 2
    assert.ok(v.from < mid && v.to > mid)
  })
  assert.equal(line[2].to, 0.65)
  assert.equal(line[3].from, 1.5)
})

test('accurate assessment scores all three regions even with breaks', () => {
  const test = new Assessment(user)
  const example = plan(51)
  for (let i = 0; i < 2400; i++) {
    const t = i / 40
    const { kind, x, index } = phase(t)
    test.sample(
      t,
      kind === 'hum' ? 51 : kind === 'sing' && i % 4 !== 0 ? target(example[index], x) : null,
    )
  }
  assert.deepEqual(
    regions(test.result()!.profile.accuracy!).map((v) => v.percent),
    [100, 100, 100],
  )
})
test('a voice heard only during examples cannot replace a profile', () => {
  const test = new Assessment(user)
  for (let i = 0; i < 2400; i++) test.sample(i / 40, phase(i / 40).kind === 'listen' ? 52 : null)
  assert.equal(test.result(), null)
  assert.deepEqual(test.accuracy, {})
})
