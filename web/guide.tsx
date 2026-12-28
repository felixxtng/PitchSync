import React, { useEffect, useRef, useState } from 'react'
import { AudioLines, Headphones, Mic, Check } from 'lucide-react'
import {
  Assessment,
  blockTime,
  duration,
  follow,
  humTime,
  phase,
  preview,
  regions,
  singTime,
  target,
  type History,
  type Segment,
} from './assessment'
import { name, stamp, type Profile } from './music'
import type { Engine } from './audio'

// Schedule both passes on the microphone clock. Linear pitch slides are exponential in Hz.
function playExamples(ctx: AudioContext, start: number, paths: Segment[][]) {
  const bus = ctx.createGain()
  bus.connect(ctx.destination)
  const sources: OscillatorNode[] = []
  const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)
  paths.forEach((path, i) => {
    for (const [delay, length, volume] of [
      [0, preview, 0.13],
      [follow, singTime, 0.032],
    ]) {
      const offset = start + humTime + i * blockTime + delay
      const oscillator = ctx.createOscillator(),
        envelope = ctx.createGain()
      oscillator.connect(envelope).connect(bus)
      for (const { from, to, a, b } of path) {
        const begin = offset + from * length,
          end = offset + to * length
        oscillator.frequency.setValueAtTime(hz(a), begin)
        if (a !== b) oscillator.frequency.exponentialRampToValueAtTime(hz(b), end)
        envelope.gain.setValueAtTime(0, begin)
        envelope.gain.linearRampToValueAtTime(volume, begin + 0.025)
        envelope.gain.setValueAtTime(volume, end - 0.04)
        envelope.gain.linearRampToValueAtTime(0, end)
      }
      oscillator.start(offset)
      oscillator.stop(offset + length)
      sources.push(oscillator)
    }
  })
  return () => {
    bus.disconnect()
    sources.forEach((s) => s.stop())
  }
}

export function VoiceMap({ map }: { map: History }) {
  const scores = regions(map)
  const observed = scores.filter((v) => v.percent !== null)
  const worst = observed.sort((a, b) => a.percent! - b.percent!)[0]
  return (
    <div className="voiceMap">
      {scores.map(({ label, percent }) => (
        <div key={label}>
          <span>{label} notes</span>
          <strong>{percent === null ? '—' : percent + '%'}</strong>
          <div className="voiceMeter">
            <i style={{ width: (percent ?? 0) + '%' }} />
          </div>
        </div>
      ))}
      <small>
        {!worst
          ? 'More singing will fill in the gaps.'
          : observed.length > 1 && worst.percent! + 5 < observed.at(-1)!.percent!
            ? worst.label + ' notes were hardest to match. Keep practising them at your own pace.'
            : 'Keep singing to refine your pitch profile.'}
      </small>
    </div>
  )
}

type Sample = { t: number; n: number | null }
function Trace({ time, run, samples }: { time: number; run: Assessment; samples: Sample[] }) {
  const { index, x, kind } = phase(time)
  const path = run.paths[index] ?? []
  const hum = kind === 'hum'
  const start = hum ? 0 : humTime + index * blockTime + follow
  const points = samples.filter((s) => s.t >= start && s.t < start + singTime && s.n !== null)
  const pitches = [...path.flatMap((s) => [s.a, s.b]), ...points.map((s) => s.n!)]
  const low = pitches.length ? Math.min(...pitches) : 48
  const high = pitches.length ? Math.max(...pitches) : 60
  const middle = (low + high) / 2
  const y = (n: number) => 200 - ((n - middle) * 320) / Math.max(12, high - low)
  const xpos = (t: number) => (1000 * (t - start)) / (hum ? humTime : singTime)
  const last = points.at(-1)
  const live = last && samples.at(-1)!.t - last.t < 0.14 && time - last.t < 0.75 ? last : null
  const guide = path
    .map(({ from, to, a, b }, i) => {
      const left = from * 1000,
        right = to * 1000
      const previous = path[i - 1]
      let join = i === 0 ? `M0 ${y(a)}` : ''
      if (previous && previous.b !== a) {
        join = `C${left} ${y(previous.b)} ${left} ${y(a)} ${left + 13} ${y(a)}`
      }
      const bend = path[i + 1] && path[i + 1].a !== b ? 13 : 0
      return `${join} L${right - bend} ${y(b)}`
    })
    .join(' ')
  const trace = points
    .map(({ t, n }, i) => (!i || t - points[i - 1].t > 0.085 ? 'M' : 'L') + xpos(t) + ' ' + y(n!))
    .join(' ')
  const gap = live && kind === 'sing' ? live.n! - target(path, xpos(live.t) / 1000) : null
  return (
    <>
      <div className="traceBox">
        <svg
          viewBox="0 0 1000 400"
          preserveAspectRatio="none"
          aria-label="Live pitch comparison"
          role="img"
        >
          <rect width={1000 * x} height={400} fill="#a2f697" opacity=".025" />
          {Array.from({ length: 9 }, (_, i) => (
            <path key={i} d={'M0 ' + (40 + i * 40) + ' h1000'} stroke="#ffffff0e" />
          ))}
          <path d={guide} stroke="var(--lav)" strokeWidth={6} opacity=".92" />
          <path d={trace} stroke="var(--green)" strokeWidth={4} />
          <path d={'M' + x * 1000 + ' 0 v400'} stroke="#ffffff80" strokeWidth={1.5} />
        </svg>
        {live && <i style={{ left: xpos(live.t) / 10 + '%', top: y(live.n!) / 4 + '%' }} />}
      </div>
      <div className="traceFoot">
        <span>Guide</span>
        <span>Your voice</span>
        <b>
          {gap === null
            ? hum && live
              ? 'Hearing you'
              : ''
            : Math.abs(gap) <= 0.5
              ? 'Close match'
              : (Math.abs(gap) > 2 ? 'Try going ' : 'A little ') + (gap < 0 ? 'higher' : 'lower')}
        </b>
      </div>
    </>
  )
}

type Props = {
  engine: Engine
  p: Profile
  save: (p: Profile) => void
  close: () => void
  resetMic: () => void
}
export function Guide({ engine, p, save, close, resetMic }: Props) {
  const [time, setTime] = useState(-1)
  const [pending, wait] = useState(false)
  const [error, warn] = useState('')
  const run = useRef(new Assessment(p))
  const samples = useRef<Sample[]>([])
  const stop = useRef(() => {})
  const [result, show] = useState<ReturnType<Assessment['result']>>(null)
  useEffect(() => () => stop.current(), [])
  async function begin() {
    const ownsMic = !engine.listening
    let cancelled = false,
      frame = 0,
      silence = () => {}
    stop.current = () => {
      if (cancelled) return
      cancelled = true
      cancelAnimationFrame(frame)
      engine.calibration = undefined
      silence()
      if (ownsMic && engine.listening) {
        engine.mute()
        resetMic()
      }
    }
    wait(true)
    warn('')
    try {
      await engine.ctx.resume()
      if (cancelled) return
      await engine.listen()
      if (cancelled) {
        if (ownsMic) {
          engine.mute()
          resetMic()
        }
        return
      }
      wait(false)
      const test = (run.current = new Assessment(p))
      samples.current = []
      const ctx = engine.ctx,
        start = ctx.currentTime
      engine.calibration = (n, at) => {
        const t = at - start - p.latency / 1000
        test.sample(t, n)
        samples.current.push({ n, t })
      }
      let scheduled = false
      function tick() {
        const t = ctx.currentTime - start
        if (!engine.listening) {
          stop.current()
          warn('Your mic disconnected. Reconnect it to start again.')
          setTime(-1)
          return
        }
        if (!scheduled && t >= humTime - 0.25) {
          scheduled = true
          test.prepare()
          silence = playExamples(ctx, start, test.paths)
        }
        if (t >= duration) {
          stop.current()
          const final = test.result()
          if (final) save(final.profile)
          show(final)
          setTime(duration)
          return
        }
        setTime(t)
        frame = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      if (cancelled) return
      stop.current()
      wait(false)
      warn('Allow microphone access in your browser and system settings, then try again.')
    }
  }
  if (time < 0)
    return (
      <section className="voiceStart">
        <AudioLines size={44} />
        <small>VOICE CHECK · 60 SECONDS</small>
        <h2>Find your range</h2>
        <p>
          Start with an easy hum. Listen to each example, then sing along as it plays again more softly.
        </p>
        <p>
          Follow the purple line as far as feels comfortable. Breathe whenever you need to. Every part
          moves on by itself.
        </p>
        <button className="primary big" disabled={pending} onClick={begin}>
          <Mic size={18} />
          {pending ? 'Waiting for mic…' : 'Start voice check'}
        </button>
        <span>
          <Headphones size={16} /> Use headphones so the guide stays out of your mic.
        </span>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    )
  if (time >= duration)
    return (
      <section className="voiceStart">
        <Check size={42} />
        <small>VOICE CHECK COMPLETE</small>
        <h2>{result?.measured ? 'Your range today' : 'Your voice check'}</h2>
        {result ? (
          <>
            {result.measured ? (
              <strong>
                {name(result.profile.lo)} – {name(result.profile.hi)}
              </strong>
            ) : (
              <p>
                We heard too little pitch variation to change your range. Your previous limits are
                unchanged.
              </p>
            )}
            <p>Pitch accuracy shows how often your voice was close to the guide. Breaths don’t count.</p>
            <VoiceMap map={result.profile.accuracy!} />
            <span>Saved on this laptop · Updates as you practise melodies</span>
          </>
        ) : (
          <p>
            We didn’t hear enough singing to estimate your range. Your previous settings are unchanged.
          </p>
        )}
        <button className="primary big" onClick={close}>
          Done
        </button>
      </section>
    )
  const { kind, index } = phase(time)
  const instruction =
    kind === 'hum'
      ? 'Hum at a comfortable pitch'
      : kind === 'listen'
        ? 'Listen to the example'
        : kind === 'ready'
          ? 'Your turn'
          : kind === 'rest'
            ? 'Take a breath'
            : index % 2
              ? 'Sing each step'
              : 'Slide with the line'
  return (
    <section className="voiceRun">
      <div className="row spread">
        <small>VOICE CHECK</small>
        <b>{stamp(Math.ceil(duration - time))} left</b>
      </div>
      <div className="voiceMeter">
        <i style={{ width: (time / duration) * 100 + '%' }} />
      </div>
      <h2 aria-live="polite">{instruction}</h2>
      <p>
        {kind === 'hum'
          ? 'Start anywhere that feels easy.'
          : kind === 'listen'
            ? 'You’ll hear it again more softly when it’s your turn.'
            : 'Follow what you can. It’s fine to miss a note.'}
      </p>
      <Trace run={run.current} time={time} samples={samples.current} />
    </section>
  )
}
