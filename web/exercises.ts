import { name, names, mod, Span } from './music'

export type Rating = 'matched' | 'difficult' | 'skipped'
export type MapNotes = Record<number, Rating>
export type Cue = { target: number; group: number[]; label: string }

// Start near the middle. Group untested notes into major and minor triads,
// then cover every remaining semitone with a single pitch.
export function exercises(lo: number, hi: number): Cue[] {
  const center = (lo + hi) / 2
  const remaining = new Set(Array.from({ length: hi - lo + 1 }, (_, i) => i + lo))
  const result: Cue[] = []
  const roots = [...remaining].sort((a, b) => Math.abs(a + 3.5 - center) - Math.abs(b + 3.5 - center))
  for (const r of roots) {
    for (const third of [4, 3]) {
      const group = [r, r + third, r + 7]
      if (!group.every((n) => remaining.has(n))) continue
      for (const target of group) {
        remaining.delete(target)
        result.push({
          target,
          group,
          label: names[mod(r)] + (third === 4 ? ' major' : ' minor'),
        })
      }
    }
  }
  for (const target of [...remaining].sort((a, b) => Math.abs(a - center) - Math.abs(b - center))) {
    result.push({ target, group: [target], label: 'Single note · ' + name(target) })
  }
  return result
}

// Audio clock timestamps prevent background tabs or stalled frames from passing a hold.
export class Hold {
  start: number | null = null
  last = -1
  sample(at: number, pitch: number | null, target: number, tolerance: number) {
    if (this.last >= at || at - this.last > 0.12) this.start = null
    this.last = at
    if (pitch == null || Math.abs(pitch - target) * 100 > tolerance + 0.0001) {
      this.start = null
      return 0
    }
    this.start ??= at
    return Math.min(1, (at - this.start) / 0.45)
  }
}

// Short transitions only. Preserve the centre of each scored note and leave rests blank.
export function contour(notes: Span[]) {
  const bend = (a?: Span, b?: Span) =>
    a && b && b.s - a.e <= 0.32 ? Math.min(0.085, (a.e - a.s) * 0.32, (b.e - b.s) * 0.32) : 0
  return notes.map((v, i) => {
    const left = bend(notes[i - 1], v),
      right = bend(v, notes[i + 1])
    return { from: v.s + left, to: v.e - right, n: v.n, join: left > 0 }
  })
}

// Track 0 contains backing + vocal, track 1 is the isolated vocal.
export const mixGains = (vocals: number, backing: number) => [backing, vocals - backing] as const
