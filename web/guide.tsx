import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Headphones, Pause, Play, RotateCcw } from 'lucide-react'
import type { Engine } from './audio'
import type { MicProps } from './components'
import { Profile, name } from './music'
import { Cue, exercises, Hold, MapNotes, Rating } from './exercises'

// Educational reference: brief simultaneous triad followed by the individual target.
// The input gate stays closed until the reference and its echo tail have finished.
function example(ctx: AudioContext, cue: Cue) {
  const bus = ctx.createGain()
  bus.connect(ctx.destination)
  const now = ctx.currentTime + 0.04
  const chord = cue.group.length === 3
  function tone(midi: number, start: number, level: number, duration: number) {
    const osc = ctx.createOscillator(),
      envelope = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.value = 440 * 2 ** ((midi - 69) / 12)
    envelope.gain.setValueAtTime(0, start)
    envelope.gain.linearRampToValueAtTime(level, start + 0.025)
    envelope.gain.exponentialRampToValueAtTime(0.001, start + duration)
    osc.connect(envelope).connect(bus)
    osc.start(start)
    osc.stop(start + duration + 0.01)
  }
  if (chord) cue.group.forEach((n) => tone(n, now, 0.072, 0.66))
  const focus = now + (chord ? 0.75 : 0)
  tone(cue.target, focus, 0.22, 0.85)
  return { focus, listen: focus + 1.1, stop: () => bus.disconnect() }
}

type Props = {
  engine: Engine
  a: MicProps
  profile: Profile
  back: (map: MapNotes) => void
  save: (p: Profile) => void
}
export function Guide({ engine, a, profile, back, save }: Props) {
  const sequence = useMemo(() => exercises(profile.lo, profile.hi), [profile.lo, profile.hi])
  const [map, rate] = useState<MapNotes>(profile.ratings ?? {})
  const [index, go] = useState(() => {
    const first = sequence.findIndex((c) => !map[c.target])
    return first < 0 ? sequence.length : first
  })
  const [running, run] = useState(false)
  const [round, replay] = useState(0)
  const [phase, show] = useState('Ready')
  const [progress, fill] = useState(0)
  const [problem, alert] = useState('')
  const [pending, wait] = useState(false)
  const cue = sequence[index]
  const done = !cue
  const targets = sequence.map((c) => c.target).sort((a, b) => a - b)
  const count = (status: Rating) => targets.filter((n) => map[n] === status).length
  function next(status: Rating) {
    rate((old) => ({ ...old, [cue.target]: status }))
    const upcoming = sequence.findIndex((c, i) => i > index && !map[c.target])
    const missed = sequence.findIndex((c, i) => i < index && !map[c.target])
    const nextIndex = upcoming >= 0 ? upcoming : missed
    go(nextIndex < 0 ? sequence.length : nextIndex)
    fill(0)
    if (nextIndex < 0) run(false)
  }
  async function start() {
    alert('')
    wait(true)
    try {
      await engine.ctx.resume()
      await engine.listen()
      run(true)
      replay((n) => n + 1)
    } catch {
      alert('Allow microphone access and try again.')
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    fill(0)
    if (!running || !cue) {
      show('Ready')
      return
    }
    const sample = example(engine.ctx, cue)
    const hold = new Hold()
    let complete = false
    show(cue.group.length === 3 ? 'Hear the chord' : 'Hear the note')
    engine.calibration = (pitch, at) => {
      if (complete) return
      if (at < sample.focus) return
      if (at < sample.listen) {
        show('Hear the note')
        return
      }
      show('Your turn')
      const fraction = hold.sample(at, pitch, cue.target, profile.threshold)
      fill(fraction)
      if (fraction === 1) {
        complete = true
        rate((old) => ({ ...old, [cue.target]: 'matched' }))
        show('Matched')
        timer = window.setTimeout(() => next('matched'), 550)
      }
    }
    let timer: number | undefined
    return () => {
      window.clearTimeout(timer)
      engine.calibration = undefined
      sample.stop()
    }
  }, [index, running, round])
  useEffect(() => {
    if (running && !engine.listening) run(false)
  }, [running, a.mic])
  const delta = cue && a.pitch != null ? Math.round(100 * (a.pitch - cue.target)) : null
  const prompt =
    delta == null
      ? 'Sing “ah” on the highlighted note'
      : Math.abs(delta) <= profile.threshold
        ? 'Hold steady'
        : delta < 0
          ? 'Sing higher'
          : 'Sing lower'
  return (
    <>
      <button className="textlink switcher" onClick={() => back(map)}>
        <ArrowLeft size={15} />
        Voice settings
      </button>
      <div className="row spread">
        <h2>{done ? 'Your note map' : 'Guided calibration'}</h2>
        <small>
          {targets.filter((n) => map[n]).length} / {sequence.length} reviewed
        </small>
      </div>
      {!done && (
        <>
          <p className="guideIntro">
            <Headphones size={15} /> Use headphones. After the cue, hold the highlighted note for 0.45
            seconds. Skip if it feels strained.
          </p>
          <div className="guideCard">
            <div className="row spread">
              <strong>{cue.label}</strong>
              <span className="accent" aria-live="polite">
                {phase}
              </span>
            </div>
            <div className="cueNotes">
              {cue.group.map((n) => (
                <b key={n} className={n === cue.target ? 'target' : ''}>
                  {name(n)}
                </b>
              ))}
            </div>
            <div className="holdTrack">
              <div style={{ width: progress * 100 + '%' }} />
            </div>
            <div className="response">
              {phase === 'Your turn' ? (
                <>
                  {a.pitch != null && (
                    <b>
                      {name(a.pitch)} · {delta! > 0 ? '+' : ''}
                      {delta}¢ ·{' '}
                    </b>
                  )}
                  {prompt}
                </>
              ) : phase === 'Matched' ? (
                'Good match'
              ) : running ? (
                'Listen first, then sing'
              ) : (
                'Match the same octave · ±' + profile.threshold + ' cents'
              )}
            </div>
          </div>
          {problem && <p className="error">{problem}</p>}
          <div className="row guideActions">
            <button
              className="primary fill"
              disabled={pending}
              onClick={running ? () => run(false) : start}
            >
              {running ? <Pause size={16} /> : <Play size={16} />}
              {running ? 'Pause' : pending ? 'Connecting…' : index ? 'Continue' : 'Start exercise'}
            </button>
            <button className="secondary" disabled={pending} onClick={start}>
              <RotateCcw size={15} />
              Replay
            </button>
          </div>
          <div className="row spread">
            <button className="textlink gold" disabled={pending} onClick={() => next('difficult')}>
              Mark difficult
            </button>
            <button className="textlink" disabled={pending} onClick={() => next('skipped')}>
              Skip note →
            </button>
          </div>
        </>
      )}
      <div className="noteReview">
        <div className="row spread">
          <small className="accent">{count('matched')} matched</small>
          <small className="gold">{count('difficult')} difficult</small>
          <small>{count('skipped')} skipped</small>
        </div>
        <div className="noteTiles">
          {targets.map((n) => (
            <button
              key={n}
              disabled={pending}
              aria-label={'Test ' + name(n)}
              title={map[n] || 'Untested'}
              className={(map[n] || '') + (n === cue?.target ? ' current' : '')}
              onClick={() => {
                go(sequence.findIndex((c) => c.target === n))
                void start()
              }}
            >
              {name(n)}
            </button>
          ))}
        </div>
        <small>Tap a note to retest. Smart Range avoids difficult notes when another octave fits.</small>
      </div>
      <button
        className="secondary fill guideSave"
        disabled={pending}
        onClick={() => save({ ...profile, ratings: map })}
      >
        <Check size={16} />
        Save voice settings
      </button>
    </>
  )
}
