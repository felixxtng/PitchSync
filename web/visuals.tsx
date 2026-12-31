import { type Curve, pitchAt } from './exercises'
import React, { useEffect, useRef } from 'react'
import { Span, mod, name, clamp, label } from './music'

export const Artwork = React.memo(function Artwork() {
  const lines = Array.from({ length: 86 }, (_, i) => {
    const v = i / 85
    let path = ''
    for (let x = 0; x <= 760; x += 4) {
      const peak = (p: number, w: number) => Math.exp(-(((x - p) / w) ** 2))
      const y =
        164 +
        v * 67 -
        peak(186 + v * 78, 80) * 47 +
        peak(333 - v * 40, 94) * 63 -
        peak(475 + v * 124, 98 + v * 11) * (127 + v * 14) +
        peak(635 + v * 95, 85) * 57 -
        peak(780 + v * 96, 62) * 83 +
        Math.sin(x * 0.018 + v * 5.2) * 14
      path += (x ? 'L' : 'M') + x + ' ' + y.toFixed(1)
    }
    return <path key={i} d={path} opacity={0.88 - v * 0.6} />
  })
  return (
    <svg className="art" viewBox="0 0 760 325" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="wave">
          <stop stopColor="#78ffcb" stopOpacity="0" />
          <stop offset=".3" stopColor="#48ddab" />
          <stop offset=".62" stopColor="#c6ff77" />
          <stop offset=".91" stopColor="#59eeaf" />
          <stop offset="1" stopColor="#36ccbe" />
        </linearGradient>
        <filter id="blur">
          <feGaussianBlur stdDeviation="17" />
        </filter>
        <filter id="grain">
          <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <g id="lines" fill="none" stroke="url(#wave)" strokeWidth=".95">
          {lines}
        </g>
      </defs>
      <use href="#lines" filter="url(#blur)" opacity=".62" />
      <use href="#lines" />
      <rect
        width="100%"
        height="100%"
        filter="url(#grain)"
        opacity=".1"
        style={{ mixBlendMode: 'screen' }}
      />
    </svg>
  )
})

export function Piano({ lo, hi, pitch }: { lo: number; hi: number; pitch: number | null }) {
  const start = Math.max(12, Math.floor(lo / 12) * 12 - 12)
  const first = lo - start >= 19 ? start + 12 : start
  const end = Math.ceil((hi + 3) / 12) * 12
  const all = Array.from({ length: end - first + 1 }, (_, i) => i + first)
  const white = (n: number) => ![1, 3, 6, 8, 10].includes(mod(n))
  const w = 360 / all.filter(white).length
  const key = (n: number) => {
    const base = all.filter((t) => t < n && white(t)).length * w
    const light = white(n),
      inRange = n >= lo && n <= hi,
      lit = pitch != null && Math.round(pitch) === n
    return (
      <rect
        key={n}
        x={light ? base : base - w * 0.33}
        width={light ? w - 1.7 : w * 0.61}
        height={light ? 66 : 40}
        rx="2.2"
        stroke="#17191a"
        strokeWidth={light ? 0 : 1.4}
        fill={lit ? '#fff' : light ? (inRange ? '#a8efa2' : '#4b5051') : inRange ? '#22583c' : '#151718'}
      />
    )
  }
  return (
    <svg className="piano" viewBox="0 0 360 66" preserveAspectRatio="none">
      {all.filter(white).map(key)}
      {all.filter((n) => !white(n)).map(key)}
    </svg>
  )
}

export type Point = { t: number; n: number; d: number | null }
export function Graph({
  seconds,
  curve,
  chords,
  shift,
  micTime,
  melodyMode,
  history,
  t,
  threshold,
  pitch,
  center,
}: {
  seconds: number
  curve: Curve
  chords: Span[]
  shift: number
  micTime: number
  melodyMode: boolean
  history: Point[]
  t: number
  threshold: number
  pitch: number | null
  center: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const mid = useRef(center)
  useEffect(() => {
    const el = ref.current!,
      ctx = el.getContext('2d')!,
      w = el.clientWidth,
      h = el.clientHeight
    if (!w || !h) return
    const dpr = window.devicePixelRatio || 1
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr)
      el.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const left = 51,
      cursor = left + (w - left) * 0.34,
      dx = (w - left) / seconds
    const top = 34
    const begin = Math.max(0, Math.floor((t - seconds * 0.34) / curve.step) - 1)
    const end = Math.min(curve.values.length, Math.ceil((t + seconds * 0.66) / curve.step) + 1)
    const values = curve.values.slice(begin, end).filter((v): v is number => v !== null)
    const lo = values.length ? Math.min(...values) : center,
      hi = values.length ? Math.max(...values) : center
    const desired = (hi + lo) / 2
    mid.current +=
      Math.abs(mid.current - desired) > 1 ? desired - mid.current : (desired - mid.current) * 0.15
    const scale = Math.min(46, (h - top - 20) / Math.max(5, hi - lo + 2.5))
    const x = (time: number) => cursor + (time - t) * dx
    const y = (n: number) => (h + top) / 2 - (n - mid.current) * scale
    ctx.font = '11px Inter, sans-serif'
    ctx.textBaseline = 'middle'
    for (let n = 16; n <= 98; n++) {
      if (y(n) < top + 10 || y(n) > h - 10) continue
      ctx.fillStyle = '#ffffff0b'
      ctx.fillRect(left, y(n), w - left, 1)
      if (
        scale > 25 ||
        (![1, 3, 6, 8, 10].includes(mod(n)) && scale > 12) ||
        (scale <= 12 && [0, 4, 7].includes(mod(n)))
      ) {
        ctx.fillStyle = '#9a9fa2'
        ctx.fillText(name(n), 10, y(n))
      }
    }
    ctx.fillStyle = '#a2a6aa'
    ctx.fillText('Chord', 5, 13)
    // Chords share the pitch timeline and follow any key change.
    for (const chord of chords) {
      const start = Math.max(left, x(chord.s)),
        finish = Math.min(w, x(chord.e))
      if (finish <= start) continue
      const current = chord.s <= t && chord.e > t
      ctx.fillStyle = current ? '#373244' : '#25272a'
      ctx.fillRect(start, 0, Math.max(0, finish - start - 2), 26)
      const text = label(chord.n, shift)
      ctx.font = '600 13px Inter, sans-serif'
      const size = ctx.measureText(text).width
      if (finish - start > size + 5) {
        ctx.fillStyle = current ? '#e2d9ff' : '#c3c6ca'
        ctx.fillText(text, start + Math.min(10, (finish - start - size) / 2), 13)
      }
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(left, top, w - left, h - top)
    ctx.clip()
    for (let sec = Math.floor(t) - 3; sec < t + 6; sec++) {
      ctx.fillStyle = '#ffffff0b'
      ctx.fillRect(x(sec), top, 1, h - top)
    }
    ctx.fillStyle = 'rgba(160,250,149,.035)'
    ctx.fillRect(left, top, cursor - left, h - top)
    // The same fractional pitches drive drawing, live feedback and scoring.
    ctx.beginPath()
    let previous: number | null = null
    for (let i = begin; i < end; i++) {
      const n = curve.values[i]
      if (n !== null) {
        const at = x(i * curve.step)
        if (previous == null || Math.abs(n - previous) > 4) ctx.moveTo(at, y(n))
        else ctx.lineTo(at, y(n))
        const next = curve.values[i + 1]
        if (next == null || Math.abs(next - n) > 4) ctx.lineTo(x((i + 1) * curve.step), y(n))
      }
      previous = n
    }
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    if (melodyMode) {
      ctx.strokeStyle = 'rgba(193,172,255,.15)'
      ctx.lineWidth = (2 * scale * threshold) / 100
      ctx.stroke()
    }
    const purple = ctx.createLinearGradient(cursor - 8, 0, cursor + 2, 0)
    purple.addColorStop(0, '#9382b9')
    purple.addColorStop(1, '#c9b9ff')
    ctx.strokeStyle = purple
    ctx.lineWidth = 3
    ctx.stroke()
    ctx.lineWidth = 3.3
    ctx.lineCap = 'round'
    let prev: Point | undefined
    for (const pt of history) {
      if (pt.t < t - 3 || pt.t > t) continue
      const nearest = pitchAt(curve, pt.t) ?? mid.current
      const n = pt.n + 12 * Math.round((nearest - pt.n) / 12)
      ctx.strokeStyle =
        pt.d == null
          ? '#9ba3af'
          : Math.abs(pt.d) <= threshold
            ? '#99fc94'
            : Math.abs(pt.d) < 51
              ? '#ffd76b'
              : '#ff887c'
      ctx.beginPath()
      if (prev && pt.t - prev.t < 0.088 && Math.abs(n - prev.n) < 5) ctx.moveTo(x(prev.t), y(prev.n))
      else ctx.moveTo(x(pt.t) - 0.5, y(n))
      ctx.lineTo(x(pt.t), y(n))
      ctx.stroke()
      prev = { ...pt, n }
    }
    ctx.fillStyle = '#f4f6f9a1'
    ctx.fillRect(cursor, top, 1.5, h - top)
    const currentPitch = pitchAt(curve, t)
    if (currentPitch !== null) {
      ctx.fillStyle = '#c9b9ff'
      ctx.beginPath()
      ctx.arc(cursor, y(currentPitch), 4, 0, Math.PI * 2)
      ctx.fill()
    }
    if (pitch != null) {
      const goal = pitchAt(curve, micTime) ?? mid.current
      const n = pitch + 12 * Math.round((goal - pitch) / 12)
      const micX = x(micTime)
      if (melodyMode && pitchAt(curve, micTime) !== null) {
        ctx.strokeStyle = '#ffffff99'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(micX, y(goal))
        ctx.lineTo(micX, y(n))
        ctx.stroke()
      }
      ctx.fillStyle = '#a2f697'
      ctx.beginPath()
      ctx.arc(micX, clamp(y(n), top + 5, h - 5), 4.5, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  })
  return (
    <canvas
      className="graph"
      ref={ref}
      aria-label="Scrolling chord timeline, vocal pitch and octave-aligned microphone trace"
    />
  )
}
