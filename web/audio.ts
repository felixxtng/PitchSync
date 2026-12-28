import { mixGains } from './exercises'
import { clamp, midi } from './music'

export async function api(path: string, options: RequestInit = {}) {
  const r = await fetch('/api/' + path, {
    ...options,
    headers: { 'X-PitchSync': 'local', ...options.headers },
  })
  if (!r.ok) {
    const detail = (await r.json().catch(() => ({}))).detail
    throw Error(typeof detail === 'string' ? detail : 'Local request failed (' + r.status + ').')
  }
  return r.json()
}

export class Engine {
  private context?: AudioContext
  private stream?: MediaStream
  private micNode?: AudioWorkletNode
  private input?: MediaStreamAudioSourceNode
  private installed = false
  private buffer?: AudioBuffer
  private source?: AudioBufferSourceNode
  private split?: ChannelSplitterNode
  private vocal?: GainNode
  private mix?: GainNode
  private master?: GainNode
  private loading = 0
  private abort?: AbortController
  private anchor = 0
  private offset = 0
  private speed = 1
  volume = 1
  backing = 1
  calibration?: (pitch: number | null, at: number) => void
  duration = 0
  loop: number[] | null = null
  onFrame = (_n: number | null, _level: number, _time: number) => {}
  observe = (_pitch: number | null, _level: number) => {}
  onEnd = () => {}
  onLost = () => {}
  get ctx() {
    return (this.context ??= new AudioContext({ latencyHint: 'interactive' }))
  }
  get playing() {
    return !!this.source
  }
  get ready() {
    return !!this.buffer
  }
  get listening() {
    return !!this.stream
  }
  get remaining() {
    return this.playing ? Math.max(0, this.anchor - this.ctx.currentTime) : 0
  }
  async listen() {
    if (this.stream) return
    await this.ctx.resume()
    if (!this.installed) {
      await this.ctx.audioWorklet.addModule('/pitch.js')
      this.installed = true
    }
    const s = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
        channelCount: 1,
      },
    })
    this.stream = s
    try {
      this.input = this.ctx.createMediaStreamSource(s)
      this.micNode = new AudioWorkletNode(this.ctx, 'pitch-tap')
      this.input.connect(this.micNode)
      this.micNode.connect(this.ctx.destination) // worklet output is silence
      this.micNode.port.onmessage = ({ data }) => {
        const pitch = data.hz ? midi(data.hz) : null
        this.observe(pitch, data.level)
        this.calibration?.(pitch, data.at)
        this.onFrame(pitch, data.level, data.at)
      }
      s.getAudioTracks()[0].onended = () => {
        this.mute()
        this.onLost()
      }
    } catch (e) {
      this.mute()
      throw e
    }
  }
  mute() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.input?.disconnect()
    this.micNode?.disconnect()
    this.micNode?.port.close()
    this.stream = undefined
  }
  async load(id: string, duration: number, shift: number, speed: number) {
    const token = ++this.loading
    this.pause()
    this.buffer = undefined
    this.abort?.abort()
    this.abort = new AbortController()
    this.duration = duration
    this.speed = speed
    const resp = await fetch('/api/song/' + id + '/audio?shift=' + shift + '&speed=' + speed, {
      signal: this.abort.signal,
    })
    if (!resp.ok) throw Error('Could not prepare this audio. Check FFmpeg and try again.')
    const buf = await this.ctx.decodeAudioData(await resp.arrayBuffer())
    if (token !== this.loading) return
    if (buf.numberOfChannels !== 2) throw Error('Unexpected audio format')
    this.buffer = buf
  }
  clear() {
    this.pause()
    ++this.loading
    this.abort?.abort()
    this.buffer = undefined
    this.offset = 0
    this.loop = null
    this.duration = 0
  }
  at(when?: number) {
    if (!this.source) return this.offset
    let t = this.offset + Math.max(0, (when ?? this.ctx.currentTime) - this.anchor) * this.speed
    if (this.loop && t >= this.loop[1]) {
      const [a, b] = this.loop
      t = a + ((t - a) % (b - a))
    }
    return clamp(t, 0, this.duration)
  }
  setMix(n: number, backing: number) {
    this.volume = n
    this.backing = backing
    const [mix, vocal] = mixGains(n, backing)
    if (this.playing) {
      const at = this.ctx.currentTime
      this.mix!.gain.setTargetAtTime(mix, at, 0.01)
      this.vocal!.gain.setTargetAtTime(vocal, at, 0.01)
    }
  }
  play(delay = 0) {
    if (!this.buffer || this.playing) return
    const c = this.ctx
    void c.resume()
    if (this.offset >= this.duration - 0.01) this.offset = 0
    if (this.loop && (this.offset < this.loop[0] || this.offset >= this.loop[1]))
      this.offset = this.loop[0]
    const node = (this.source = c.createBufferSource())
    node.buffer = this.buffer
    const split = (this.split = c.createChannelSplitter(2))
    const v = (this.vocal = c.createGain()),
      master = (this.master = c.createGain())
    master.gain.value = 0.88
    const mix = (this.mix = c.createGain())
    const [mixGain, vocalGain] = mixGains(this.volume, this.backing)
    mix.gain.value = mixGain
    v.gain.value = vocalGain
    node.connect(split)
    split.connect(mix, 0)
    mix.connect(master)
    split.connect(v, 1)
    v.connect(master)
    master.connect(c.destination)
    if (this.loop) {
      node.loop = true
      node.loopStart = this.loop[0] / this.speed
      node.loopEnd = Math.min(this.buffer.duration, this.loop[1] / this.speed)
    }
    node.onended = () => {
      if (this.source !== node) return
      this.disconnect()
      this.offset = this.duration
      this.onEnd()
    }
    this.anchor = c.currentTime + delay
    node.start(this.anchor, this.offset / this.speed)
  }
  private disconnect() {
    this.source?.disconnect()
    this.split?.disconnect()
    this.vocal?.disconnect()
    this.mix?.disconnect()
    this.master?.disconnect()
    this.source = undefined
  }
  pause() {
    if (!this.source) return
    this.offset = this.at()
    this.source.onended = null
    this.source.stop()
    this.disconnect()
  }
  seek(time: number, loop: number[] | null = this.loop) {
    const playing = this.playing
    this.pause()
    this.loop = loop
    this.offset = clamp(time, 0, this.duration)
    if (playing) this.play()
  }
}
