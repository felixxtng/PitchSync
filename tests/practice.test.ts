import test from 'node:test'
import assert from 'node:assert/strict'
import { exercises, Hold, contour, mixGains } from '../web/exercises'
import { adapt, Profile, recommend } from '../web/music'

test('each range includes every pitch exactly once with in-range triads or single examples', () => {
  for (let lo = 33; lo < 84; lo++)
    for (let hi = lo + 1; hi <= 84; hi++) {
      const cues = exercises(lo, hi)
      assert.deepEqual(
        cues.map((v) => v.target).sort((a, b) => a - b),
        Array.from({ length: hi - lo + 1 }, (_, i) => i + lo),
      )
      for (const { target, group } of cues) {
        assert.ok(group.includes(target) && group.every((n) => n >= lo && n <= hi))
        if (group.length > 1)
          assert.ok(group[2] - group[0] === 7 && [3, 4].includes(group[1] - group[0]))
      }
    }
})
test('only a steady exact-register match advances the guide', () => {
  const h = new Hold()
  for (let i = 0; i < 30; i++) assert.equal(h.sample(i * 0.025, 69, 57, 25), 0)
  assert.equal(h.sample(1, 57, 57, 25), 0)
  assert.ok(h.sample(1.08, 57, 57, 25) > 0)
  assert.equal(h.sample(1.1, null, 57, 25), 0)
  assert.equal(h.sample(1.12, 57.3, 57, 25), 0)
  for (let i = 0; i < 19; i++) h.sample(2 + i * 0.025, 57.2, 57, 25)
  assert.equal(h.sample(2.5, 57, 57, 25), 1)
  assert.equal(h.sample(3, 57, 57, 25), 0)
})
test('avoid a difficult pitch when a same-key alternative fits', () => {
  const profile: Profile = {
    lo: 43,
    hi: 62,
    name: 'Custom',
    latency: 0,
    threshold: 25,
    ratings: { 55: 'difficult' },
  }
  const single = [{ n: 55, s: 0, e: 1 }]
  assert.equal(adapt(single, profile, 'Smart', 0)[0].n, 43)
  assert.notEqual(recommend(single, profile), 0)
  assert.equal(adapt(single, { ...profile, lo: 51 }, 'Smart', 0)[0].n, 55)
  assert.equal(adapt(single, profile, 'Transpose', 0)[0].n, 55)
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
