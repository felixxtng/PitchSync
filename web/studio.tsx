import React, { useEffect, useRef, useState, useMemo } from 'react'
import {
  ArrowLeft,
  Play,
  Pause,
  Repeat2,
  RotateCcw,
  RotateCw,
  Timer,
  LoaderCircle,
  Volume2,
  Info,
  ChartNoAxesCombined,
} from 'lucide-react'
import { learn as recordPitch, type History } from './assessment'
import { adaptCurve, pitchAt } from './exercises'
import { Engine, api } from './audio'
import {
  Profile,
  Song,
  Adapt,
  Mode,
  Attempt,
  Score,
  cents,
  allowed,
  adapt,
  active,
  recommend,
  name,
  label,
  stamp,
  clamp,
} from './music'
import { Lyrics, MicProps } from './components'
import { Point, Graph } from './visuals'

type Props = {
  isolated: (s: Song) => void
  initial?: Attempt
  s: Song
  p: Profile
  engine: Engine
  a: MicProps
  back: () => void
  learn: (map: History) => void
  save: (a: Attempt) => void
  fail: (e: unknown) => void
  report: () => void
}
export default function Studio({
  isolated,
  initial,
  s,
  p,
  engine,
  a,
  back,
  save,
  learn,
  fail,
  report,
}: Props) {
  const [song, change] = useState(s),
    [mode, scoring] = useState<Mode>(initial?.mode ?? 'Melody'),
    [adaptation, fit] = useState<Adapt>(initial?.adaptation ?? 'Smart')
  const [shift, transpose] = useState(initial?.shift ?? 0),
    [speed, tempo] = useState(initial?.speed ?? 1),
    [volume, gain] = useState(100),
    [backing, setBacking] = useState(100),
    [solo, setSolo] = useState(false),
    [zoom, setZoom] = useState(5)
  useEffect(
    () => engine.setMix(solo ? 1 : volume / 100, solo ? 0 : backing / 100),
    [volume, backing, solo],
  )
  const [t, setTime] = useState(0),
    [playing, setPlay] = useState(false),
    [status, setStatus] = useState('loading'),
    [reload, retry] = useState(0)
  const [loop, setLoop] = useState(false),
    [bounds, setBounds] = useState([0, Math.min(10, s.duration)])
  const [countdown, count] = useState(false),
    [delay, setDelay] = useState(0),
    [result, setResult] = useState<Attempt | null>(null)
  const [separating, separate] = useState(false)
  async function isolate() {
    pause()
    separate(true)
    try {
      const updated = await api('song/' + s.id + '/guide?isolate=true', { method: 'POST' })
      isolated(updated)
    } catch (error) {
      fail(error)
    } finally {
      separate(false)
    }
  }
  const [notice, explain] = useState(false)
  const recent = useRef<History>({})
  const stats = useRef(new Score()),
    trace = useRef<Point[]>([]),
    start = useRef(0),
    last = useRef(0)
  const notes = useMemo(() => adapt(s.notes, p, adaptation, shift), [s, p, adaptation, shift])
  const curve = useMemo(() => adaptCurve(s.pitch, s.pitchStep, s.notes, notes), [s, notes])
  const suggested = useMemo(() => recommend(s.notes, p), [s, p])
  const targets = (time: number) => {
    const melody = pitchAt(curve, time)
    const chord = active(song.chords, time)
    const options =
      mode === 'Melody' ? (melody !== null ? [melody] : []) : allowed(chord?.n, song.key, shift)
    return { melody, chord, options }
  }
  // Compare a mic reading at the same compensated instant used for the saved score.
  const micTime = playing && a.mic && !delay ? last.current : t
  const now = targets(micTime)
  const d = a.pitch == null ? null : cents(a.pitch, now.options)
  const correct = d != null && Math.abs(d) <= p.threshold
  const guidance = !a.mic
    ? 'Mic off'
    : a.pitch == null
      ? 'Listening'
      : d == null
        ? 'Free pitch'
        : correct
          ? 'In tune'
          : d < 0
            ? 'Sing higher'
            : 'Sing lower'
  function reset(at: number) {
    recent.current = {}
    stats.current = new Score()
    trace.current = []
    last.current = start.current = at
  }
  function finish(at = engine.at()) {
    const summary = stats.current.result()
    if (summary && at > start.current) {
      const attempt = {
        ...summary,
        song: s.id,
        mode,
        adaptation,
        start: start.current,
        end: at,
        shift,
        speed,
        threshold: p.threshold,
      }
      setResult(attempt)
      if (mode === 'Melody') learn(recent.current)
      save(attempt)
    }
    reset(at)
  }
  useEffect(() => {
    if (document.querySelector('dialog[open]') && engine.playing) pause()
  })
  function pause() {
    if (!engine.playing) return
    engine.pause()
    finish()
    setTime(engine.at())
    setPlay(false)
    setDelay(0)
  }
  function play() {
    if (engine.playing) return pause()
    if (!engine.ready) return
    engine.play(countdown ? 3 : 0)
    reset(engine.at())
    setPlay(true)
  }
  function seek(pos: number) {
    const n = clamp(pos, 0, s.duration)
    const keep = loop && n >= bounds[0] && n < bounds[1]
    if (!keep) setLoop(false)
    engine.seek(n, keep ? bounds : null)
    reset(n)
    setTime(n)
  }
  function range(lo: number, hi: number) {
    const left = clamp(lo, 0, s.duration - 0.25),
      right = clamp(hi, left + 0.25, s.duration)
    setBounds([left, right])
    setLoop(true)
    engine.seek(left, [left, right])
    reset(left)
    setTime(left)
  }
  function toggleLoop() {
    if (loop) {
      engine.seek(t, null)
      setLoop(false)
      reset(t)
    } else if (t < bounds[0] || t >= bounds[1])
      range(Math.min(t, s.duration - 1), Math.min(s.duration, t + 10))
    else range(bounds[0], bounds[1])
  }
  useEffect(() => {
    let live = true
    setStatus('loading')
    engine
      .load(s.id, s.duration, shift, speed)
      .then(() => {
        if (live) setStatus('ready')
      })
      .catch((e) => {
        if (live) {
          fail(e)
          setStatus('error')
        }
      })
    return () => {
      live = false
    }
  }, [speed, shift, reload])
  useEffect(() => {
    if (initial) range(initial.start, initial.end)
    return () => engine.clear()
  }, [])
  useEffect(() => {
    let frame = 0
    const tick = () => {
      if (engine.playing) {
        const time = engine.at()
        setTime(time)
        setDelay(Math.ceil(engine.remaining))
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    engine.onEnd = () => {
      finish(s.duration)
      setPlay(false)
      setTime(s.duration)
    }
    engine.onFrame = (n, level, at) => {
      if (!engine.playing || engine.remaining > 0) return
      const time = engine.at(at - p.latency / 1000)
      // Skip the initial capture window before sound has reached the singer.
      if (time === start.current && last.current === time) return
      if (time < last.current - 0.05 && loop) {
        finish(bounds[1])
        reset(bounds[0])
      }
      last.current = time
      const { options } = targets(time)
      const delta = n == null ? null : cents(n, options)
      if (mode === 'Melody' && n != null && delta != null) recordPitch(recent.current, n, delta)
      stats.current.push(options.length > 0, delta, p.threshold)
      if (n != null) {
        const pts = trace.current
        pts.push({ t: time, n, d: delta })
        if (pts.length > 320) pts.shift()
      }
    }
    const keyboard = (e: KeyboardEvent) => {
      if (
        document.querySelector('dialog') ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)
      )
        return
      if ((e.target as HTMLElement).tagName === 'BUTTON' && e.code === 'Space') return
      if (e.code === 'Space') {
        e.preventDefault()
        play()
      }
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        e.preventDefault()
        seek(t + (e.code === 'ArrowLeft' ? -5 : 5))
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => {
      engine.onFrame = () => {}
      engine.onEnd = () => {}
      window.removeEventListener('keydown', keyboard)
    }
  })
  const sign = (n: number) => (n > 0 ? '+' : '') + n
  const outside = notes.some((n) => n.n < p.lo || n.n > p.hi)
  const bars = useMemo(
    () => (
      <svg viewBox="0 0 1320 80" preserveAspectRatio="none">
        {s.wave.map((v, i) => (
          <rect
            key={i}
            x={i * 2}
            y={38 - 35 * v}
            width="1.4"
            height={4 + 70 * v}
            rx=".8"
            fill="currentColor"
          />
        ))}
      </svg>
    ),
    [s.wave],
  )
  const fraction = (n: number) => (100 * n) / s.duration + '%'
  const ready = status === 'ready'
  return (
    <>
      <div className="songHead row spread">
        <div className="row truncate">
          <button
            className="icon"
            title="Back to library"
            onClick={() => {
              pause()
              back()
            }}
          >
            <ArrowLeft />
          </button>
          <div className="truncate">
            <h1>{s.title}</h1>
            <div className="row meta">
              {label(s.key, shift, true)} · {s.full ? 'Isolated vocal' : 'Full mix estimate'} · Pitch
              detail · {Math.round(1000 * curve.step)} ms
              <button
                className="icon"
                title="Analysis and scoring details"
                onClick={() => explain(!notice)}
              >
                <Info size={15} />
              </button>
            </div>
          </div>
        </div>
        <div className="row settings">
          <select
            aria-label="Vocal adaptation"
            value={adaptation}
            onChange={(e) => {
              pause()
              fit(e.target.value as Adapt)
              transpose(e.target.value === 'Transpose' ? suggested : 0)
            }}
          >
            <option value="Smart">Smart range</option>
            <option value="Octave">Octave flexible</option>
            <option value="Transpose">Transpose</option>
          </select>
          {adaptation === 'Transpose' && (
            <select
              aria-label="Key shift"
              value={shift}
              onChange={(e) => {
                pause()
                transpose(+e.target.value)
              }}
            >
              {Array.from({ length: 25 }, (_, i) => (
                <option key={i} value={i - 12}>
                  {sign(i - 12)} st {i - 12 === suggested ? '· best fit' : ''}
                </option>
              ))}
            </select>
          )}
          <div className="segment">
            {(['Melody', 'Harmony'] as Mode[]).map((m) => (
              <button
                key={m}
                className={mode === m ? 'chosen' : ''}
                onClick={() => {
                  pause()
                  scoring(m)
                }}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>
      {(!s.full || notice || song.warnings.length > 0 || outside) && (
        <div className="notice">
          {song.warnings.join(' ')}{' '}
          {!s.full && (
            <button className="textlink" disabled={separating} onClick={isolate}>
              {separating ? (
                <>
                  <LoaderCircle className="spin" size={15} />
                  Separating on this laptop…
                </>
              ) : (
                'Separate vocals'
              )}
            </button>
          )}
          {outside &&
            'Some notes fall outside your range. ' +
              (suggested !== shift
                ? 'Try transposing ' + sign(suggested) + ' semitones.'
                : 'Octave matches still count.')}
          {notice && (
            <p>
              Melody follows the singer’s pitch, including small bends and vibrato. Any octave counts.
              Harmony accepts chord tones, falling back to the estimated key. The graph always shows the
              melody and moves your trace to the nearest matching octave. Pausing, finishing or repeating
              saves an attempt if enough singing was detected. Use wired headphones to prevent speaker
              bleed.
            </p>
          )}
        </div>
      )}
      <div className="practice">
        <section className="panel pitch">
          <div className="metrics">
            <div>
              <small>{mode === 'Melody' ? 'Target' : 'Accepted'}</small>
              <b className="lavender">
                {mode === 'Melody'
                  ? now.melody != null
                    ? name(now.melody)
                    : '—'
                  : now.options.length > 3
                    ? label(s.key, shift, true)
                    : now.options.map((n) => label(n)).join(' ') || '—'}
              </b>
            </div>
            <div>
              <small>Your voice</small>
              <b className="accent">{a.pitch == null ? '—' : name(a.pitch)}</b>
            </div>
            <div>
              <small>Chord</small>
              <b>{label(now.chord?.n ?? null, shift)}</b>
            </div>
            <div>
              <small>{d == null ? 'Feedback' : sign(d) + ' cents'}</small>
              <b className={correct ? 'accent' : d == null ? 'muted' : 'gold'}>{guidance}</b>
            </div>
          </div>
          <div className="plot">
            <Graph
              seconds={zoom}
              curve={curve}
              chords={song.chords}
              shift={shift}
              micTime={micTime}
              melodyMode={mode === 'Melody'}
              t={t}
              center={(p.lo + p.hi) / 2}
              pitch={a.pitch}
              threshold={p.threshold}
              history={trace.current}
            />
            {delay > 0 && <div className="count">{delay}</div>}
          </div>
          <div className="legend row">
            <span>
              <i />
              {s.full ? 'Vocal line' : 'Mix estimate'}
            </span>
            <span>
              <i />
              Your voice
            </span>
            <button className="textlink" onClick={() => setZoom(zoom === 5 ? 8 : 5)}>
              {zoom === 5 ? 'Show 8s' : 'Show 5s'}
            </button>
            <span>±{p.threshold} cents</span>
          </div>
        </section>
        <Lyrics
          song={song}
          t={t}
          seek={seek}
          range={range}
          change={(lines) => change({ ...song, lines })}
          fail={fail}
        />
      </div>
      <section className="panel transport">
        <div className="waveform">
          <div className="bars">{bars}</div>
          <div
            className="bars accent"
            style={{ clipPath: 'inset(0 ' + fraction(s.duration - t) + ' 0 0)' }}
          >
            {bars}
          </div>
          <input
            className="scrub"
            aria-label="Song position"
            type="range"
            step=".01"
            min={0}
            max={s.duration}
            value={t}
            onChange={(e) => seek(+e.target.value)}
          />
          <div className="cursor" style={{ left: fraction(t) }} />
          {loop && (
            <>
              <div
                className="interval"
                style={{ left: fraction(bounds[0]), width: fraction(bounds[1] - bounds[0]) }}
              />
              {bounds.map((n, i) => (
                <input
                  key={i}
                  aria-label={i ? 'Loop end' : 'Loop start'}
                  className="handle"
                  type="range"
                  min="0"
                  max={s.duration}
                  step=".01"
                  value={n}
                  onChange={(e) => {
                    const val = +e.target.value
                    range(i ? bounds[0] : Math.min(val, bounds[1] - 0.25), i ? val : bounds[1])
                  }}
                />
              ))}
            </>
          )}
        </div>
        <div className="row spread times">
          <span>{stamp(t)}</span>
          <span>
            {loop
              ? 'Loop  ' +
                bounds.map((x) => stamp(x) + '.' + Math.floor((x % 1) * 10)).join(' – ') +
                '  ·  Drag green ends to adjust'
              : 'Drag to seek'}
          </span>
          <span>{stamp(s.duration)}</span>
        </div>
        <div className="controls">
          <div className="row">
            <button
              title="Toggle repeat section"
              className={'control ' + (loop ? 'enabled' : '')}
              onClick={toggleLoop}
            >
              <Repeat2 size={18} />
              Loop
            </button>
            <button
              title="Three second count-in"
              className={'control ' + (countdown ? 'enabled' : '')}
              onClick={() => count(!countdown)}
            >
              <Timer size={17} />
              3s
            </button>
            <select
              value={speed}
              aria-label="Speed"
              onChange={(e) => {
                pause()
                tempo(+e.target.value)
              }}
            >
              {[0.5, 0.75, 0.9, 1, 1.25].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </div>
          <div className="row playback">
            <button className="icon" title="Back 5 seconds" onClick={() => seek(t - 5)}>
              <RotateCcw size={20} />
            </button>
            <button
              className="play"
              aria-label={playing ? 'Pause' : 'Play'}
              onClick={play}
              disabled={!ready}
            >
              {!ready ? (
                <LoaderCircle className="spin" />
              ) : playing ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              )}
            </button>
            <button className="icon" title="Forward 5 seconds" onClick={() => seek(t + 5)}>
              <RotateCw size={20} />
            </button>
          </div>
          {s.full ? (
            <div className="stemMix row">
              <button
                className={'control ' + (solo ? 'enabled' : '')}
                aria-pressed={solo}
                onClick={() => setSolo(!solo)}
                title="Isolate the singer. Press again to restore both levels."
              >
                <Volume2 size={15} />
                Vocals only
              </button>
              <div>
                {['Vocals', 'Backing'].map((key, i) => {
                  const current = solo ? (i ? 0 : 100) : i ? backing : volume
                  return (
                    <label key={key} className="row fader">
                      {key}
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={current}
                        aria-label={key + ' level'}
                        onChange={(e) => {
                          const next = +e.target.value
                          if (solo) {
                            gain(100)
                            setBacking(0)
                            setSolo(false)
                          }
                          if (i) setBacking(next)
                          else gain(next)
                        }}
                      />
                      <b>{current}%</b>
                    </label>
                  )
                })}
              </div>
            </div>
          ) : (
            <span className="row fader" title="Import with vocal separation to adjust individual levels">
              <Volume2 size={18} />
              Original mix
            </span>
          )}
        </div>
      </section>
      <div className="foot">
        {status === 'error' ? (
          <button className="textlink" onClick={() => retry(reload + 1)}>
            Retry audio
          </button>
        ) : !ready ? (
          'Preparing playback…'
        ) : result ? (
          <button
            className="textlink"
            onClick={() => {
              pause()
              report()
            }}
          >
            <ChartNoAxesCombined size={16} /> Last attempt · {result.score}% in tune · {result.coverage}%
            coverage · View progress
          </button>
        ) : (
          'Wear headphones for accurate mic feedback. Pause to save an attempt.'
        )}
      </div>
    </>
  )
}
