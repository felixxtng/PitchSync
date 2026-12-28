import { Guide } from './guide'
import type { Engine } from './audio'
import React, { useRef, useState, useEffect } from 'react'
import {
  Mic,
  MicOff,
  ChevronRight,
  AudioLines,
  SlidersHorizontal,
  Search,
  KeyboardMusic,
  Check,
  Repeat2,
  FileMusic,
  LockKeyhole,
} from 'lucide-react'
import { Profile, name, clamp, presets, Line, parseLrc, Song } from './music'
import { Artwork, Piano } from './visuals'
import { api } from './audio'

export type MicProps = { pitch: number | null; level: number; mic: boolean; toggle: () => void }
export function MicButton({ mic, toggle, level }: MicProps) {
  return (
    <button className={'mic ' + (mic ? 'on' : '')} onClick={toggle}>
      {mic ? <Mic size={17} /> : <MicOff size={17} />} {mic ? 'Mic on' : 'Enable mic'}
      {mic && (
        <span className="meter">
          {[0.005, 0.014, 0.03, 0.06, 0.12].map((v, i) => (
            <i
              key={i}
              style={{ height: 4 + i * 2, background: level > v ? 'var(--green)' : '#515554' }}
            />
          ))}
        </span>
      )}
    </button>
  )
}
export function Home({
  p,
  a,
  open,
  voice,
  library,
}: {
  p: Profile
  a: MicProps
  open: () => void
  voice: () => void
  library: () => void
}) {
  const { pitch, mic } = a
  const d = pitch == null ? 0 : Math.round((pitch - Math.round(pitch)) * 100)
  return (
    <>
      <section className="hero">
        <Artwork />
        <div className="intro">
          <div className="eyebrow">
            <span className="shine" />
            VOCAL PRACTICE
          </div>
          <h1>Sing in your range.</h1>
          <p>
            Bring a song, follow the melody and see your
            <br className="wide" /> pitch in real time.
          </p>
          <div className="row">
            <button className="primary big" onClick={open}>
              <Search size={18} />
              Find a song
            </button>
            <button className="quiet" onClick={library}>
              Open library <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </section>
      <div className="cards">
        <section className="panel tuner">
          <div className="row spread">
            <h2>
              <AudioLines /> Live tuner
            </h2>
            <span className="tag">
              <i className={mic ? 'dot active' : 'dot'} />
              {mic ? 'Listening' : 'Mic off'}
            </span>
          </div>
          <div className="reading">
            <b>{pitch == null ? '—' : name(pitch)}</b>
            <span>
              {pitch == null
                ? mic
                  ? 'Sing a steady note'
                  : 'Enable your mic to see your pitch'
                : (440 * 2 ** ((pitch - 69) / 12)).toFixed(1) +
                  ' Hz  ·  ' +
                  (d > 0 ? '+' : '') +
                  d +
                  ' cents' +
                  (Math.abs(d) <= p.threshold
                    ? '  ·  In tune'
                    : d < 0
                      ? '  ·  Sing higher'
                      : '  ·  Sing lower')}
            </span>
          </div>
          <div className="gauge">
            {Array.from({ length: 51 }, (_, i) => (
              <i
                key={i}
                style={{
                  height: i === 25 ? 34 : i % 5 === 0 ? 22 : 11,
                  background:
                    i === 25
                      ? 'var(--green)'
                      : pitch != null && Math.abs(i - 25) * 2 <= p.threshold
                        ? '#609e68'
                        : '',
                }}
              />
            ))}
            {pitch != null && <div className="needle" style={{ left: clamp(d + 50, 0, 100) + '%' }} />}
          </div>
          <div className="ruler">
            <span>−50</span>
            <span>−25</span>
            <span>0</span>
            <span>+25</span>
            <span>+50</span>
          </div>
        </section>
        <section className="panel range">
          <div className="row spread">
            <h2>
              <KeyboardMusic /> Vocal range
            </h2>
            <button className="icon" title="Edit voice settings" onClick={voice}>
              <SlidersHorizontal size={18} />
            </button>
          </div>
          <div className="row spread rangeLine">
            <strong>{p.name}</strong>
            <span>
              {name(p.lo)} – {name(p.hi)}
            </span>
          </div>
          <Piano lo={p.lo} hi={p.hi} pitch={pitch} />
          <button className="secondary fill" onClick={voice}>
            <Mic size={16} />
            Calibrate range
          </button>
        </section>
      </div>
      <div className="foot">
        <LockKeyhole size={14} /> Audio stays on this laptop. Your microphone is never recorded.
      </div>
    </>
  )
}
export function VoiceSetup({
  engine,
  p,
  a,
  save,
}: {
  engine: Engine
  p: Profile
  a: MicProps
  save: (p: Profile) => void
}) {
  const [v, set] = useState(p),
    [stage, step] = useState(''),
    [progress, prog] = useState(0)
  const readings = useRef<number[]>([])
  const [guided, guide] = useState(false)
  useEffect(() => {
    if (!stage || !a.mic) return
    if (a.pitch == null) {
      readings.current = []
      prog(0)
      return
    }
    const list = readings.current
    if (list.length && Math.abs(a.pitch - list[0]) > 0.85) list.length = 0
    list.push(a.pitch)
    prog(list.length)
    if (list.length >= 12) {
      const n = clamp(Math.round(list.reduce((a, b) => a + b) / list.length), 33, 84)
      set((prev) => ({ ...prev, ratings: undefined, [stage]: n, name: 'Custom' }))
      step('')
      prog(0)
      list.length = 0
    }
  }, [a])
  if (guided)
    return (
      <Guide
        engine={engine}
        a={a}
        profile={v}
        save={save}
        back={(ratings) => {
          set({ ...v, ratings })
          guide(false)
        }}
      />
    )
  return (
    <>
      <h2>Voice settings</h2>
      <button className="choice selected" disabled={!!stage || v.hi <= v.lo} onClick={() => guide(true)}>
        <b>Guided calibration →</b>
        <span>
          Hear chords and sing back one note at a time. {Object.keys(v.ratings ?? {}).length} of{' '}
          {Math.max(0, v.hi - v.lo + 1)} notes reviewed.
        </span>
      </button>
      <small>Set comfortable limits below. Changing them resets the note map.</small>
      <label>
        Voice preset
        <select
          value={v.name}
          onChange={(e) => {
            const name = e.target.value
            const [lo, hi] = presets[name] ?? [v.lo, v.hi]
            set({ ...v, ratings: undefined, name, lo, hi })
          }}
        >
          {[...Object.keys(presets), 'Custom'].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <Piano lo={v.lo} hi={v.hi} pitch={a.pitch} />
      <div className="duo">
        {(['lo', 'hi'] as const).map((k) => (
          <div key={k}>
            <label>
              {k === 'lo' ? 'Low' : 'High'} note
              <select
                value={v[k]}
                onChange={(e) => set({ ...v, ratings: undefined, [k]: +e.target.value, name: 'Custom' })}
              >
                {Array.from({ length: 52 }, (_, i) => (
                  <option key={i} value={i + 33}>
                    {name(i + 33)}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="secondary fill"
              onClick={() => {
                if (!a.mic) a.toggle()
                readings.current = []
                prog(0)
                step(stage === k ? '' : k)
              }}
            >
              <Mic size={15} />
              {stage === k ? 'Cancel' : 'Measure ' + (k === 'lo' ? 'low' : 'high')}
            </button>
          </div>
        ))}
      </div>
      {stage && (
        <p className="accent">
          Hold your {stage === 'lo' ? 'lowest' : 'highest'} comfortable note ·{' '}
          {a.pitch == null ? 'Listening…' : name(a.pitch)} · {Math.round((progress / 12) * 100)}%
        </p>
      )}
      <label>
        In-tune tolerance <b>±{v.threshold} cents</b>
        <input
          type="range"
          min={10}
          max={50}
          step={5}
          value={v.threshold}
          onChange={(e) => set({ ...v, threshold: +e.target.value })}
        />
      </label>
      <label>
        Mic delay compensation <b>{v.latency} ms</b>
        <input
          type="range"
          min="0"
          max="500"
          step="10"
          value={v.latency}
          onChange={(e) => set({ ...v, latency: +e.target.value })}
        />
      </label>
      {v.hi <= v.lo && <p className="error">Select a high note above your low note.</p>}
      <button className="primary fill" disabled={v.hi <= v.lo || !!stage} onClick={() => save(v)}>
        <Check size={17} />
        Save voice settings
      </button>
    </>
  )
}
export { Importer } from './finder'

export function Lyrics({
  song,
  t,
  seek,
  range,
  change,
  fail,
}: {
  song: Song
  t: number
  seek: (n: number) => void
  range: (a: number, b: number) => void
  change: (lines: Line[]) => void
  fail: (x: unknown) => void
}) {
  const { lines, duration } = song
  const [anchor, mark] = useState<number | null>(null)
  const last = lines.findIndex((v) => v.s <= t && v.e > t)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (last < 0 || !box.current || anchor != null) return
    const el = box.current.children[last] as HTMLElement
    if (el)
      box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight * 0.32, behavior: 'smooth' })
  }, [last, anchor])
  return (
    <section className="panel lyrics">
      <div className="row spread">
        <h2>Lyrics</h2>
        <label className="textlink" title="Import or replace with your timed lyrics">
          Import LRC
          <input
            hidden
            type="file"
            accept=".lrc,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f || (lines.length && !confirm('Replace existing lyrics with this LRC file?'))) return
              try {
                const parsed = parseLrc(await f.text(), duration)
                change(
                  await api('song/' + song.id + '/lyrics', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(parsed),
                  }),
                )
              } catch (e) {
                fail(e)
              }
            }}
          />
        </label>
      </div>
      {!lines.length ? (
        <div className="emptySmall">
          <FileMusic />
          <b>No timed lyrics</b>
          <span>Import an LRC file to jump between lines.</span>
        </div>
      ) : (
        <>
          <div className="scroll" ref={box}>
            {lines.map((l, i) => (
              <div
                key={i}
                className={'line ' + (i === last ? 'current ' : '') + (anchor === i ? 'marked' : '')}
              >
                <button
                  onClick={(e) => {
                    if (anchor === -1) {
                      mark(i)
                      return
                    }
                    if (anchor != null || (e.shiftKey && last >= 0)) {
                      const start = anchor ?? last
                      range(lines[Math.min(i, start)].s, lines[Math.max(i, start)].e)
                      mark(null)
                    } else seek(l.s)
                  }}
                >
                  {l.words.length
                    ? l.words.map((w, j) => (
                        <span className={w.s <= t && t < w.e ? 'accent' : ''} key={j}>
                          {w.text}
                        </span>
                      ))
                    : l.text}
                </button>
                <button
                  title="Loop this line"
                  onClick={() => {
                    range(l.s, l.e)
                    mark(null)
                  }}
                >
                  <Repeat2 size={15} />
                </button>
              </div>
            ))}
          </div>
          <button className="textlink" onClick={() => mark(anchor == null ? -1 : null)}>
            {anchor == null
              ? 'Select lines to loop'
              : anchor === -1
                ? 'Choose first line · Cancel'
                : 'Choose last line · Cancel'}
          </button>
        </>
      )}
    </section>
  )
}
