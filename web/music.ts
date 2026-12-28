import type { MapNotes } from './exercises'
export type Span = { s: number; e: number; n: number }
export type Word = { s: number; e: number; text: string }
export type Line = Word & { words: Word[] }
export type Track = { id: string; title: string; status: string; stage: string }
export type Song = Track & {
  duration: number
  full: boolean
  key: number | null
  notes: Span[]
  chords: Span[]
  lines: Line[]
  wave: number[]
  warnings: string[]
}
export type Mode = 'Melody' | 'Harmony'
export type Adapt = 'Octave' | 'Transpose' | 'Smart'
export type Attempt = {
  id?: number
  song: string
  created?: number
  start: number
  end: number
  score: number
  coverage: number
  bias: number
  shift: number
  speed: number
  mode: Mode
  adaptation: Adapt
  threshold: number
}
export type Library = { songs: Track[]; attempts: Attempt[]; ai: boolean; youtube?: boolean }
export type Profile = {
  lo: number
  hi: number
  name: string
  threshold: number
  latency: number
  ratings?: MapNotes
}
export const presets: Record<string, number[]> = {
  Bass: [40, 60],
  Baritone: [43, 62],
  Tenor: [48, 69],
  Alto: [53, 74],
  'Mezzo-soprano': [57, 77],
  Soprano: [60, 81],
}
export const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b))
export const mod = (n: number) => ((n % 12) + 12) % 12
export const name = (n: number) => names[mod(Math.round(n))] + (Math.floor(Math.round(n) / 12) - 1)
export const label = (n: number | null, shift = 0, key = false) =>
  n == null ? '—' : names[mod(n + shift)] + (key ? (n < 12 ? ' major' : ' minor') : n < 12 ? '' : 'm')
export const midi = (hz: number) => 69 + 12 * Math.log2(hz / 440)
export const stamp = (n: number) =>
  Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')
export function active(list: Span[], t: number) {
  let l = 0,
    r = list.length
  while (l < r) {
    const i = (l + r) >> 1
    if (list[i].s <= t) l = i + 1
    else r = i
  }
  const item = list[l - 1]
  return item && item.e > t ? item : undefined
}
export function recommend(notes: Span[], p: Profile) {
  const cost = (d: number) =>
    notes.reduce(
      (a, { n, s, e }) =>
        a +
        (e - s) *
          (Math.max(0, p.lo - n - d, n + d - p.hi) ** 2 +
            (p.ratings?.[n + d] === 'difficult' ? 4 : 0) +
            0.002 * (n + d - (p.lo + p.hi) / 2) ** 2),
      0,
    ) +
    Math.abs(d) * 0.01
  let best = 0,
    score = cost(0)
  for (let d = -12; d <= 12; d++) {
    const x = cost(d)
    if (x < score) {
      best = d
      score = x
    }
  }
  return best
}
// Find a consistent register for a phrase. Penalise octave flips between neighbouring notes.
export function adapt(notes: Span[], p: Profile, mode: Adapt, shift: number) {
  if (!notes.length) return []
  if (mode !== 'Smart') {
    const fits = (d: number) =>
      notes.reduce((a, b) => a + (b.e - b.s) * Math.max(0, p.lo - b.n - d, b.n + d - p.hi) ** 2, 0)
    const d =
      mode === 'Transpose' ? shift : [0, -12, 12, -24, 24, -36, 36].sort((a, b) => fits(a) - fits(b))[0]
    return notes.map((v) => ({ ...v, n: v.n + d }))
  }
  const layers: { n: number; cost: number; prev: number }[][] = []
  for (const [i, v] of notes.entries()) {
    let candidates: number[] = []
    for (let n = p.lo + mod(v.n - p.lo); n <= p.hi; n += 12) candidates.push(n)
    const preferred = candidates.filter((n) => p.ratings?.[n] !== 'difficult')
    if (preferred.length) candidates = preferred
    if (!candidates.length) candidates.push(v.n + 12 * Math.round(((p.hi + p.lo) / 2 - v.n) / 12))
    const before = layers[i - 1]
    layers.push(
      candidates.map((n) => {
        let cost = before ? Infinity : 0,
          prev = 0
        before?.forEach((last, j) => {
          const jump = n - last.n,
            change = jump - (v.n - notes[i - 1].n)
          const x =
            last.cost + (v.s - notes[i - 1].e > 0.7 ? 0 : jump * jump * 0.08 + Math.abs(change) * 0.55)
          if (x < cost) {
            cost = x
            prev = j
          }
        })
        return { n, cost: cost + 0.025 * (n - (p.lo + p.hi) / 2) ** 2, prev }
      }),
    )
  }
  const last = layers.at(-1)!
  let k = last.reduce((a, b, i) => (b.cost < last[a].cost ? i : a), 0)
  const out = notes.slice()
  for (let i = out.length - 1; i >= 0; i--) {
    const v = layers[i][k]
    out[i] = { ...notes[i], n: v.n }
    k = v.prev
  }
  return out
}
export function allowed(chord: number | undefined, key: number | null, shift: number) {
  const root = chord ?? key
  if (root == null) return []
  const intervals =
    chord != null
      ? [0, chord < 12 ? 4 : 3, 7]
      : root < 12
        ? [0, 2, 4, 5, 7, 9, 11]
        : [0, 2, 3, 5, 7, 8, 10]
  return intervals.map((n) => mod(root + n + shift))
}
export function cents(pitch: number, targets: number[]) {
  if (!targets.length) return null
  const offsets = targets.map((n) => (6 - mod(n - pitch + 6)) * 100)
  return Math.round(offsets.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a))) || 0
}
export function parseLrc(raw: string, duration: number): Line[] {
  const result: Word[] = []
  for (const line of raw.split(/\r?\n/)) {
    const text = line.replace(/\[[^\]]*\]/g, '').trim()
    for (const match of line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) {
      const s = Number(match[1]) * 60 + Number(match[2])
      if (text && s < duration) result.push({ s, e: duration, text })
    }
  }
  const sorted = result.sort((a, b) => a.s - b.s).filter((v, i, l) => !i || v.s > l[i - 1].s)
  if (!sorted.length) throw Error('Use time tags like [00:12.50] followed by each line.')
  return sorted.map((v, i) => ({ ...v, e: sorted[i + 1]?.s ?? duration, words: [] }))
}
export class Score {
  voiced = 0
  eligible = 0
  hits = 0
  offsets: number[] = []
  push(eligible: boolean, delta: number | null, threshold: number) {
    if (!eligible) return
    this.eligible++
    if (delta == null) return
    this.voiced++
    if (Math.abs(delta) <= threshold) this.hits++
    this.offsets.push(delta)
  }
  result() {
    if (this.voiced < 8) return null
    const sorted = this.offsets.slice().sort((a, b) => a - b)
    return {
      score: Math.round((100 * this.hits) / this.voiced),
      coverage: Math.round((100 * this.voiced) / this.eligible),
      bias: sorted[sorted.length >> 1],
    }
  }
}
