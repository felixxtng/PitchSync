import type { Span } from './music'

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
