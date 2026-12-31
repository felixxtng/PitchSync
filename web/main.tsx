import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  LibraryBig,
  ChartNoAxesCombined,
  Search,
  LoaderCircle,
  Music2,
  X,
  Trash2,
  ChevronRight,
  ArrowRight,
} from 'lucide-react'
import { MicButton, Home, VoiceSetup, Importer } from './components'
import { Song, Library, Profile, Attempt, stamp } from './music'
import { Engine, api } from './audio'
import { Guide } from './guide'
import { mergePractice } from './assessment'
import Studio from './studio'
import './style.css'

const engine = new Engine()
const defaultVoice: Profile = { name: 'Baritone', lo: 43, hi: 62, threshold: 25, latency: 60 }
const pages = ['Studio', 'Library', 'Progress']
function App() {
  const [data, update] = useState<Library>({ songs: [], attempts: [], ai: false })
  const [p, profile] = useState<Profile>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('profile') || 'null')
      if (saved) delete saved.ratings
      return saved ?? defaultVoice
    } catch {
      return defaultVoice
    }
  })
  function storeProfile(v: Profile) {
    profile(v)
    try {
      localStorage.setItem('profile', JSON.stringify(v))
    } catch {
      warn('Browser storage is unavailable. Voice changes will only last until you reload.')
    }
  }
  const [take, repeat] = useState<Attempt>()
  const [page, navigate] = useState('Studio'),
    [modal, show] = useState(''),
    [song, select] = useState<Song | null>(null)
  const [file, pick] = useState<File>(),
    [error, warn] = useState(''),
    [loading, load] = useState(''),
    [pending, wait] = useState(false)
  const [input, hear] = useState<{ pitch: number | null; level: number; mic: boolean }>({
    pitch: null,
    level: 0,
    mic: false,
  })
  const [upgrading, setUpgrading] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const active = data.songs.filter((t) => t.status === 'busy')
  const fail = (e: unknown) => warn(e instanceof Error ? e.message : String(e))
  const refresh = () => api('library').then(update).catch(fail)
  useEffect(() => {
    void refresh()
    window.addEventListener('pagehide', () => engine.mute())
  }, [])
  useEffect(() => {
    if (!active.length) return
    const timer = setInterval(refresh, 1600)
    return () => clearInterval(timer)
  }, [active.length])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])
  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => warn(''), 8500)
      return () => clearTimeout(timer)
    }
  }, [error])
  engine.observe = (pitch, level) => hear({ pitch, level, mic: true })
  engine.onLost = () => {
    hear({ pitch: null, level: 0, mic: false })
    warn('The microphone disconnected. Reconnect it and enable the mic again.')
  }
  async function toggle() {
    if (pending) return
    wait(true)
    try {
      if (engine.listening) engine.mute()
      else await engine.listen()
      hear({ pitch: null, level: 0, mic: engine.listening })
    } catch (e) {
      warn(
        'Microphone unavailable. Allow access for this site in your browser and in System Settings → Privacy & Security → Microphone.',
      )
    } finally {
      wait(false)
    }
  }
  function go(tab: string) {
    if (tab !== 'Studio') select(null)
    navigate(tab)
  }
  function importSong(f?: File) {
    pick(f)
    show('import')
  }
  async function start(f: File, full: boolean, title: string) {
    const form = new FormData()
    form.append('file', f)
    form.append('title', title)
    try {
      await api('import?mode=' + (full ? 'full' : 'quick'), { method: 'POST', body: form })
      show('')
      go('Library')
      await refresh()
    } catch (e) {
      fail(e)
    }
  }
  async function open(id: string, attempt?: Attempt) {
    load(id)
    try {
      let s: Song = await api('song/' + id)
      if (s.guideVersion !== 2) {
        setUpgrading(true)
        s = await api('song/' + id + '/guide', { method: 'POST' })
      }
      repeat(attempt)
      select(s)
      navigate('Studio')
    } catch (e) {
      fail(e)
    } finally {
      setUpgrading(false)
      load('')
    }
  }
  async function remove(id: string) {
    if (!confirm('Remove this song, its local audio, lyrics and practice history?')) return
    try {
      await api('song/' + id, { method: 'DELETE' })
      await refresh()
    } catch (e) {
      fail(e)
    }
  }
  async function save(v: Attempt) {
    try {
      await api('song/' + v.song + '/attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(v),
      })
      await refresh()
    } catch (e) {
      fail(e)
    }
  }
  const a = { ...input, toggle }
  const list = data.attempts
  const title = (id: string) => data.songs.find((t) => t.id === id)?.title ?? 'Untitled'
  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!modal && !song && e.dataTransfer.files[0]) importSong(e.dataTransfer.files[0])
      }}
    >
      <header>
        <div className="shell bar">
          <button
            className="brand"
            onClick={() => {
              select(null)
              go('Studio')
            }}
          >
            <img src="/mark.svg" alt="" />
            PitchSync
          </button>
          <nav>
            {pages.map((tab, i) => {
              const Icon = [AudioLines, LibraryBig, ChartNoAxesCombined][i]
              return (
                <button key={tab} className={page === tab ? 'here' : ''} onClick={() => go(tab)}>
                  <Icon size={17} />
                  {tab}
                  {i === 1 && !!active.length && <i className="dot active" />}
                </button>
              )
            })}
          </nav>
          <div className="row topRight">
            <MicButton {...a} />
            <button className="user" title="Voice settings" onClick={() => show('voice')}>
              {p.name.slice(0, 1)}
            </button>
          </div>
        </div>
      </header>
      <main className={'shell ' + (song ? 'session' : '')}>
        {page === 'Studio' &&
          (song ? (
            <Studio
              initial={take}
              key={song.id + String(song.full)}
              isolated={(updated) => select((current) => (current === song ? updated : current))}
              s={song}
              p={p}
              a={a}
              engine={engine}
              save={save}
              learn={(recent) => storeProfile(mergePractice(p, recent))}
              fail={fail}
              back={() => go('Library')}
              report={() => go('Progress')}
            />
          ) : (
            <Home
              p={p}
              a={a}
              voice={() => show('voice')}
              assess={() => show('assess')}
              open={() => importSong()}
              library={() => go('Library')}
            />
          ))}
        {page === 'Library' && (
          <>
            <div className="row spread title">
              <div>
                <h1>Song library</h1>
                <p>
                  {data.songs.length} {data.songs.length === 1 ? 'song' : 'songs'} on this laptop
                </p>
              </div>
              <button className="primary" onClick={() => importSong()}>
                <Search size={17} /> Find a song
              </button>
            </div>
            {!data.songs.length ? (
              <section className="panel blank">
                <LibraryBig />
                <h2>Your library is empty</h2>
                <p>Drop a song here to start practising.</p>
              </section>
            ) : (
              <section className="panel list">
                {data.songs.map((item) => (
                  <div key={item.id} className="entry">
                    <button
                      className="open"
                      disabled={item.status !== 'ready' || !!loading}
                      onClick={() => open(item.id)}
                    >
                      <span className="cover">
                        {item.status === 'busy' || loading === item.id ? (
                          <LoaderCircle className="spin" />
                        ) : (
                          <Music2 />
                        )}
                      </span>
                      <div className="truncate">
                        <b>{item.title}</b>
                        <span className={item.status === 'error' ? 'error' : ''}>
                          {item.status === 'ready' ? 'Ready to practise' : item.stage}
                        </span>
                      </div>
                      {item.status === 'ready' && <ChevronRight size={18} />}
                    </button>
                    <button
                      className="icon"
                      disabled={item.status === 'busy'}
                      title="Remove song"
                      onClick={() => remove(item.id)}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                ))}
              </section>
            )}
            <div className="foot">
              {data.ai
                ? 'Local AI enabled · Demucs + Whisper'
                : 'Quick analysis only · Run bash setup.sh --ai for vocal separation and lyrics.'}
            </div>
          </>
        )}
        {page === 'Progress' && (
          <>
            <div className="row spread title">
              <div>
                <h1>Practice progress</h1>
                <p>
                  {list.length} saved {list.length === 1 ? 'attempt' : 'attempts'} · Select one to repeat
                  that section
                </p>
              </div>
              <button className="secondary" onClick={() => go('Library')}>
                Library <ArrowRight size={17} />
              </button>
            </div>
            {!list.length ? (
              <section className="panel blank">
                <ChartNoAxesCombined />
                <h2>No attempts yet</h2>
                <p>Enable your mic, sing along and pause to save an attempt.</p>
              </section>
            ) : (
              <>
                <section className="panel report">
                  <div>
                    <small>Latest attempt</small>
                    <h2>{title(list[0].song)}</h2>
                    <p>
                      {Math.abs(list[0].bias) <= list[0].threshold
                        ? 'Your median pitch landed inside your tolerance.'
                        : 'Your median pitch was ' +
                          Math.abs(list[0].bias) +
                          ' cents ' +
                          (list[0].bias > 0
                            ? 'sharp. Try singing a little lower.'
                            : 'flat. Try singing a little higher.')}
                    </p>
                  </div>
                  <div>
                    <small>In tune</small>
                    <b className="accent">{list[0].score}%</b>
                  </div>
                  <div>
                    <small>Coverage</small>
                    <b>{list[0].coverage}%</b>
                  </div>
                </section>
                <section className="panel list">
                  {list.map((r) => (
                    <div key={r.id} className="entry">
                      <button
                        className="open"
                        title="Repeat this section"
                        onClick={() => open(r.song, r)}
                      >
                        <div className="truncate">
                          <b>
                            {title(r.song)} · {stamp(r.start)} – {stamp(r.end)}
                          </b>
                          <span>
                            {new Date(r.created! * 1000).toLocaleString()} · {r.mode} ±{r.threshold}¢ ·{' '}
                            {r.adaptation} {r.shift ? r.shift + ' st' : ''} · {r.speed}×
                          </span>
                        </div>
                        <span>{r.coverage}% coverage</span>
                        <strong className="accent">{r.score}%</strong>
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  ))}
                </section>
                <p className="foot">
                  In tune measures detected singing within tolerance. Coverage shows how much of the
                  target time had a detectable voice.
                </p>
              </>
            )}
          </>
        )}
      </main>
      {upgrading && (
        <div className="toast" role="status">
          <LoaderCircle className="spin" size={17} /> Updating the pitch line and chords on this laptop…
        </div>
      )}
      {modal && (
        <dialog
          className={modal === 'import' ? 'finder' : modal === 'assess' ? 'assess' : ''}
          ref={dialog}
          onCancel={() => show('')}
          onClick={(e) => {
            if (e.target === dialog.current) show('')
          }}
        >
          <div className="dialog">
            <button title="Close" className="icon close" onClick={() => show('')}>
              <X size={19} />
            </button>
            {modal === 'assess' ? (
              <Guide
                engine={engine}
                p={p}
                save={storeProfile}
                close={() => show('')}
                resetMic={() => hear({ pitch: null, level: 0, mic: false })}
              />
            ) : modal === 'voice' ? (
              <VoiceSetup
                assess={() => show('assess')}
                p={p}
                a={a}
                save={(v) => {
                  storeProfile(v)
                  show('')
                }}
              />
            ) : (
              <Importer
                ai={data.ai}
                file={file}
                start={start}
                youtube={!!data.youtube}
                tracks={data.songs}
                practice={(id) => {
                  show('')
                  void open(id)
                }}
              />
            )}
            {error && <p className="error">{error}</p>}
          </div>
        </dialog>
      )}
      {error && !modal && (
        <button className="toast" role="alert" onClick={() => warn('')}>
          {error}
          <X size={18} />
        </button>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
