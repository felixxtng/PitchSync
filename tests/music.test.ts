import test from 'node:test'
import assert from 'node:assert/strict'
import { detect } from '../web/public/pitch.js'
import { cents, allowed, adapt, name, Score, active, recommend, parseLrc, presets } from '../web/music'
const p = { lo: 43, hi: 62, threshold: 25, latency: 60, name: 'Baritone' }
test('baritone preset uses the intended register', () => {
  assert.deepEqual(presets.Baritone.map(name), ['G2', 'D4'])
})
test('silence is gated', () => {
  assert.equal(detect(new Float32Array(660), 11025).hz, 0)
})
for (const hz of [55, 82.41, 110, 196, 220, 329.63, 440, 659.25, 880, 1046.5]) {
  test('microphone detector at ' + hz + ' Hz', () => {
    for (const rate of [11025, 12000]) {
      const x = Float32Array.from({ length: Math.ceil(rate * 0.059) }, (_, i) => {
        const t = (i * 2 * Math.PI * hz) / rate
        return 0.2 * Math.sin(t) + 0.08 * Math.sin(2 * t) + 0.04 * Math.cos(3 * t)
      })
      assert.ok(Math.abs(1200 * Math.log2(detect(x, rate).hz / hz)) < 8)
    }
  })
}
test('melody tolerates octaves, with correct feedback direction', () => {
  assert.equal(cents(48, [72]), 0)
  assert.equal(cents(59.8, [72]), -20)
  assert.equal(cents(72.17, [60]), 17)
  assert.equal(cents(67, [60]), -500)
  assert.equal(cents(60, []), null)
})
test('use chord tones first, fall back to key', () => {
  assert.deepEqual(allowed(0, null, 0), [0, 4, 7])
  assert.deepEqual(allowed(21, 0, -2), [7, 10, 2])
  assert.deepEqual(allowed(undefined, 0, 0), [0, 2, 4, 5, 7, 9, 11])
  assert.deepEqual(allowed(undefined, null, 0), [])
})
test('range tools preserve pitch class or transpose uniformly', () => {
  const single = [{ n: 67, s: 0, e: 1 }]
  const spans = [
    { n: 43, s: 0, e: 1 },
    { n: 67, s: 1, e: 2 },
  ]
  assert.equal(adapt(single, p, 'Octave', 0)[0].n, 55)
  assert.equal(adapt(single, p, 'Transpose', -5)[0].n, 62)
  assert.equal(
    adapt(spans, p, 'Smart', 0).every((v) => v.n % 12 === 7 && v.n >= 43 && v.n <= 62),
    true,
  )
  assert.equal(active(spans, 1)?.n, 67)
  assert.ok(recommend(single, p) < 0)
  assert.equal(active(spans, 2), undefined)
})
test('score and coverage distinguish missed time from off-pitch time', () => {
  const s = new Score()
  assert.equal(s.result(), null)
  for (let i = 0; i < 20; i++) s.push(true, i < 8 ? 15 : i < 10 ? 100 : null, 25)
  s.push(false, 100, 25)
  assert.deepEqual(s.result(), { score: 80, coverage: 50, bias: 15 })
})
test('timed text lines are sorted, repeatable and bounded', () => {
  const lines = parseLrc('[00:03.0] three\n[00:00.50][00:02] sound check', 6)
  assert.deepEqual(
    lines.map((l) => [l.s, l.e]),
    [
      [0.5, 2],
      [2, 3],
      [3, 6],
    ],
  )
  assert.throws(() => parseLrc('plain', 6))
})
