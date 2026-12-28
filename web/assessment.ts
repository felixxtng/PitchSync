import { clamp, type Profile } from './music'

export const duration = 60
export const humTime = 6
export const preview = 1.8
export const follow = 2.25
export const singTime = 6
export const blockTime = 9

// Each path occupies the same horizontal space for the example and the singer's turn.
export type Segment = { from: number; to: number; a: number; b: number }
export function plan(center: number): Segment[][] {
  const pitch = (offset: number) => clamp(center + offset, 33, 84)
  const slide = (...offsets: number[]) =>
    offsets.slice(1).map((v, i) => ({
      from: i / (offsets.length - 1),
      to: (i + 1) / (offsets.length - 1),
      a: pitch(offsets[i]),
      b: pitch(v),
    }))
  const steps = (...offsets: number[]) =>
    offsets.map((v, i) => ({
      from: i / offsets.length,
      to: (i + 1) / offsets.length,
      a: pitch(v),
      b: pitch(v),
    }))
  return [
    slide(0, 5, -5, 0),
    steps(-4, -2, 0, 2, 4),
    slide(0, -10, 0),
    steps(-2, -4, -6, -8, -10),
    slide(0, 14, 0),
    steps(3, 6, 9, 12, 14),
  ]
}

export function phase(t: number) {
  if (t < humTime) return { kind: 'hum', index: -1, x: Math.max(0, t / humTime) } as const
  const index = Math.floor((t - humTime) / blockTime)
  const local = t - humTime - index * blockTime
  if (t >= duration) return { kind: 'done', index, x: 1 } as const
  if (local < preview) return { kind: 'listen', index, x: local / preview } as const
  if (local < follow) return { kind: 'ready', index, x: 0 } as const
  if (local < follow + singTime) return { kind: 'sing', index, x: (local - follow) / singTime } as const
  return { kind: 'rest', index, x: 1 } as const
}

export function target(path: Segment[], x: number) {
  const seg = path.find((s) => x < s.to) ?? path[path.length - 1]
  return seg.a + ((seg.b - seg.a) * (x - seg.from)) / (seg.to - seg.from)
}

export type History = Record<number, { count: number; close: number }>
export function observe(map: History, goal: number, pitch: number) {
  const key = Math.round(goal)
  const item = (map[key] ??= { count: 0, close: 0 })
  item.count++
  if (Math.abs(goal - pitch) <= 0.5) item.close++
}

// Song scoring accepts other octaves. Attribute the result to the octave actually sung.
export function learn(map: History, pitch: number, differenceCents: number) {
  observe(map, pitch - differenceCents / 100, pitch)
}

export function mergePractice(p: Profile, recent: History): Profile {
  const accuracy = { ...p.accuracy }
  for (const [note, entry] of Object.entries(recent)) {
    const old = accuracy[+note]
    if (!old) {
      accuracy[+note] = { ...entry }
      continue
    }
    // Limit historical weight to about six seconds per note. Unvisited notes stay intact.
    const weight = Math.min(1, 240 / old.count)
    accuracy[+note] = {
      count: old.count * weight + entry.count,
      close: old.close * weight + entry.close,
    }
  }
  return { ...p, accuracy }
}

export function regions(map: History) {
  const notes = Object.keys(map).map(Number)
  const bottom = Math.min(...notes),
    width = Math.max(...notes) - bottom + 1
  const groups = ['Low', 'Middle', 'High'].map((label) => ({ label, count: 0, close: 0 }))
  for (const n of notes) {
    const group = groups[width < 3 ? 1 : Math.floor((3 * (n - bottom)) / width)]
    group.count += map[n].count
    group.close += map[n].close
  }
  return groups.map(({ label, count, close }) => ({
    label,
    percent: count < 20 ? null : Math.round((100 * close) / count),
  }))
}

function quantile(values: number[], fraction: number) {
  const sorted = values.slice().sort((a, b) => a - b)
  return clamp(Math.round(sorted[Math.floor(fraction * (sorted.length - 1))]), 33, 84)
}

export class Assessment {
  hum: number[] = []
  heard: number[] = []
  accuracy: History = {}
  paths: Segment[][] = []
  constructor(private previous: Profile) {}
  prepare() {
    if (!this.paths.length)
      this.paths = plan(
        this.hum.length >= 8
          ? quantile(this.hum, 0.5)
          : Math.round((this.previous.lo + this.previous.hi) / 2),
      )
  }
  sample(t: number, pitch: number | null) {
    if (t < 0 || pitch === null || !Number.isFinite(pitch)) return
    const { kind, index, x } = phase(t)
    if (kind === 'hum') {
      this.hum.push(pitch)
      return
    }
    if (kind !== 'sing') return
    this.prepare()
    this.heard.push(pitch)
    observe(this.accuracy, target(this.paths[index], x), pitch)
  }
  result() {
    // Silence, a short sound or one repeated note cannot establish two endpoints.
    if (this.heard.length < 80) return null
    const lo = quantile(this.heard, 0.03),
      hi = quantile(this.heard, 0.97)
    const measured = hi - lo >= 3
    const profile: Profile = { ...this.previous, accuracy: this.accuracy }
    if (measured) Object.assign(profile, { lo, hi, name: 'Custom' })
    return { profile, measured }
  }
}
