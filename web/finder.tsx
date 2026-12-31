import React, { useRef, useState } from 'react'
import {
  ArrowUpFromLine,
  Search,
  LoaderCircle,
  Music2,
  ExternalLink,
  FileMusic,
  Play,
  Youtube,
  ChevronRight,
} from 'lucide-react'
import { api } from './audio'
import { Track, stamp } from './music'

type Props = {
  ai: boolean
  file?: File
  youtube: boolean
  tracks: Track[]
  start: (f: File, full: boolean, title: string) => Promise<void>
  practice: (id: string) => void
}
type Hit = { id: string; title: string; artist: string; seconds?: number; album?: string }
const youtubeSearch = (s: string) =>
  'https://www.youtube.com/results?search_query=' + encodeURIComponent(s.trim())
const titleOf = (f?: File) => f?.name.replace(/\.[^.]+$/, '').slice(0, 150) ?? ''

export function Importer({ ai, file, youtube, tracks, start, practice }: Props) {
  const [upload, setUpload] = useState(!!file)
  const [song, choose] = useState(file)
  const [full, select] = useState(ai)
  const [busy, wait] = useState(false)
  const [q, query] = useState('')
  const [source, setSource] = useState<'songs' | 'youtube'>(youtube ? 'youtube' : 'songs')
  const [title, rename] = useState(titleOf(file))
  const [matched, setMatched] = useState(false)
  const [hits, show] = useState<Hit[] | null>(null)
  const [loading, spin] = useState(false)
  const [error, fail] = useState('')
  const pending = useRef<AbortController | null>(null)
  const words = q.trim().toLowerCase().split(/\s+/)
  const local = q.trim()
    ? tracks
        .filter((t) => t.status === 'ready' && words.every((w) => t.title.toLowerCase().includes(w)))
        .slice(0, 3)
    : []
  function reset() {
    pending.current?.abort()
    spin(false)
    show(null)
    fail('')
  }
  function attach(f: File) {
    choose(f)
    if (!matched) rename(titleOf(f))
    setUpload(true)
  }
  async function search(e: React.FormEvent) {
    e.preventDefault()
    if (!q.trim() || loading) return
    if (source === 'youtube' && !youtube) {
      window.open(youtubeSearch(q), '_blank', 'noopener,noreferrer')
      return
    }
    reset()
    const controller = new AbortController()
    pending.current = controller
    spin(true)
    try {
      const data = await api('search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, query: q.trim() }),
        signal: controller.signal,
      })
      if (!controller.signal.aborted) show(data)
    } catch (err) {
      if (!controller.signal.aborted) fail((err as Error).message)
    } finally {
      if (!controller.signal.aborted) spin(false)
    }
  }
  const external = source === 'youtube' && !youtube
  const video = song && /\.(mov|mp4|webm)$/i.test(song.name)
  return (
    <>
      <h2>{upload ? 'Import a recording' : 'Find a song'}</h2>
      {upload ? (
        <>
          <button className="textlink switcher" onClick={() => setUpload(false)}>
            ← Back to search
          </button>
          <p>
            Choose a local recording you own or have permission to process. PitchSync extracts the audio
            automatically.
          </p>
          <label
            className="drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (e.dataTransfer.files[0]) attach(e.dataTransfer.files[0])
            }}
          >
            <FileMusic size={27} />
            <strong>{song?.name || 'Drop a file here or browse'}</strong>
            <span>
              MP3, WAV, M4A, FLAC, MP4, MOV or WebM
              <br />
              Up to 10 minutes · 500 MB
            </span>
            <input
              type="file"
              accept=".mp3,.wav,.m4a,.flac,.mp4,.mov,.webm"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) attach(f)
              }}
            />
          </label>
          <label>
            Library title
            <input
              className="field"
              maxLength={150}
              placeholder="Use filename"
              value={title}
              onChange={(e) => {
                rename(e.target.value)
                setMatched(!!e.target.value)
              }}
            />
          </label>
          <button
            className={'choice ' + (full ? 'selected' : '')}
            disabled={!ai}
            onClick={() => select(true)}
          >
            <b>Vocal separation + lyrics</b>
            <span>
              {ai
                ? 'Track the isolated singer and backing chords separately. Local processing may take several minutes.'
                : 'Run bash setup.sh --ai to install the local models.'}
            </span>
          </button>
          <button className={'choice ' + (!full ? 'selected' : '')} onClick={() => select(false)}>
            <b>Quick analysis</b>
            <span>Estimate pitch from the mix without separated vocals or automatic lyrics.</span>
          </button>
          <button
            className="primary fill"
            disabled={!song || busy}
            onClick={async () => {
              wait(true)
              try {
                await start(song!, full, title.trim())
              } finally {
                wait(false)
              }
            }}
          >
            {busy ? <LoaderCircle className="spin" /> : <ArrowUpFromLine size={17} />}
            {video ? 'Extract audio & analyse' : 'Import & analyse'}
          </button>
        </>
      ) : (
        <>
          <div className="segment providers">
            {(['songs', 'youtube'] as const).map((s) => (
              <button
                key={s}
                aria-pressed={source === s}
                className={source === s ? 'chosen' : ''}
                onClick={() => {
                  if (s !== source) {
                    reset()
                    setSource(s)
                  }
                }}
              >
                {s === 'songs' ? <Music2 size={17} /> : <Youtube size={18} />}
                {s === 'songs' ? 'Songs' : 'YouTube'}
              </button>
            ))}
          </div>
          <form className="searchForm row" onSubmit={search}>
            <input
              type="search"
              autoFocus
              className="field"
              aria-label="Song or artist"
              value={q}
              maxLength={160}
              onChange={(e) => {
                reset()
                query(e.target.value)
              }}
              placeholder="Song title or artist"
            />
            <button className="primary" disabled={!q.trim() || loading}>
              {loading ? (
                <LoaderCircle size={17} className="spin" />
              ) : external ? (
                <ExternalLink size={16} />
              ) : (
                <Search size={16} />
              )}
              {external ? 'Open YouTube' : 'Search'}
            </button>
          </form>
          <p className="hint">
            {external
              ? 'Search opens on YouTube in a new tab. To see results here, configure YOUTUBE_API_KEY as described in the README.'
              : (source === 'youtube' ? 'YouTube' : 'Apple’s iTunes catalogue') +
                ' receives your search text. Your recordings stay on this laptop.'}
          </p>
          {local.length > 0 && (
            <div className="localMatch">
              <small>In your library</small>
              {local.map((t) => (
                <button key={t.id} onClick={() => practice(t.id)}>
                  <Play size={14} />
                  <span className="truncate">{t.title}</span>
                </button>
              ))}
            </div>
          )}
          <div className="results" aria-live="polite">
            {loading && <p>Searching…</p>}
            {error && <p className="error">{error}</p>}
            {source === 'youtube' && youtube && (error || hits?.length === 0) && (
              <a className="textlink" target="_blank" rel="noreferrer" href={youtubeSearch(q)}>
                Open YouTube search <ExternalLink size={14} />
              </a>
            )}
            {hits?.length === 0 && <p>No matches. Try another spelling or upload your file below.</p>}
            {hits?.map((item) => {
              const yt = source === 'youtube'
              const label = yt ? item.title : item.title + ' — ' + item.artist
              const url = yt
                ? 'https://www.youtube.com/watch?v=' + item.id
                : youtubeSearch(item.title + ' ' + item.artist)
              return (
                <div className="hit" key={item.id}>
                  <div className="hitText">
                    <strong title={label}>{item.title}</strong>
                    <span>
                      {[item.artist, item.album, item.seconds ? stamp(item.seconds) : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={'Open YouTube for ' + item.title}
                    title="Open YouTube"
                  >
                    <Youtube size={19} />
                    <ExternalLink size={11} />
                  </a>
                  <button
                    className="secondary"
                    onClick={() => {
                      rename(label.slice(0, 150))
                      setMatched(true)
                      setUpload(true)
                    }}
                  >
                    Use title
                  </button>
                </div>
              )
            })}
          </div>
          {hits && hits.length > 0 && (
            <p className="hint">
              Use a title to label your own file. Search results don’t include audio.
            </p>
          )}
          <button
            className="manual"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              if (e.dataTransfer.files[0]) attach(e.dataTransfer.files[0])
            }}
            onClick={() => {
              setMatched(false)
              rename(titleOf(song))
              setUpload(true)
            }}
          >
            <ArrowUpFromLine size={21} />
            <div>
              <b>Upload audio or video</b>
              <span>{song?.name || 'Choose a file or drop it here to start practising.'}</span>
            </div>
            <ChevronRight size={17} />
          </button>
        </>
      )}
    </>
  )
}
