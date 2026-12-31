import type { Span } from './music'

export type Curve = { step: number; values: (number | null)[] }

// Apply only the register or key change of the corresponding anchor to the measured pitch.
export function adaptCurve(
  pitch: (number | null)[],
  step: number,
  source: Span[],
  adapted: Span[],
): Curve {
  let index = 0
  const values = pitch.map((value, i) => {
    if (value == null) return null
    while (index < source.length && i >= Math.round(source[index].e / step)) index++
    const anchor = source[index]
    if (!anchor || i < Math.round(anchor.s / step)) return null
    return value + (adapted[index].n - anchor.n)
  })
  return { step, values }
}

export function pitchAt(curve: Curve, t: number) {
  const pos = t / curve.step
  const i = Math.floor(pos + 1e-8)
  const a = curve.values[i],
    b = curve.values[i + 1]
  if (a == null) return null
  if (b == null || Math.abs(a - b) > 4) return a
  return a + (b - a) * Math.max(0, pos - i)
}

// Track 0 contains backing + vocal, track 1 is the isolated vocal.
export const mixGains = (vocals: number, backing: number) => [backing, vocals - backing] as const
