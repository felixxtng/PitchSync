// Normalised square difference (McLeod-style) on downsampled microphone windows.
export function detect(x, rate) {
  const N = x.length
  let avg = 0
  for (let i = 0; i < N; i++) avg += x[i]
  avg /= N
  let energy = 0
  for (let i = 0; i < N; i++) {
    x[i] -= avg
    energy += x[i] * x[i]
  }
  const level = Math.sqrt(energy / N)
  if (level < 0.005) return { hz: 0, level }
  const max = Math.min(Math.floor(N * 0.48), Math.ceil(rate / 55) + 1)
  const nsdf = new Float32Array(max + 1)
  let denom = energy * 2
  nsdf[0] = 1
  for (let lag = 1; lag <= max; lag++) {
    denom -= x[lag - 1] ** 2 + x[N - lag] ** 2
    let sum = 0
    for (let i = 0; i < N - lag; i++) sum += x[i] * x[i + lag]
    nsdf[lag] = (2 * sum) / (denom + 1e-10)
  }
  const peaks = []
  let neg = false,
    best = 0.79
  for (let k = 1; k < max; k++) {
    if (nsdf[k] < 0) neg = true
    if (neg && k >= Math.floor(rate / 1120) && nsdf[k] >= nsdf[k - 1] && nsdf[k] > nsdf[k + 1]) {
      best = Math.max(best, nsdf[k])
      peaks.push(k)
    }
  }
  const k = peaks.find((i) => nsdf[i] >= Math.max(0.76, 0.92 * best))
  if (!k) return { hz: 0, level }
  const a = nsdf[k - 1],
    b = nsdf[k],
    c = nsdf[k + 1]
  const hz = rate / (k + (0.5 * (a - c)) / (a - 2 * b + c || 1))
  return { hz: hz >= 54.5 && hz <= 1110 ? hz : 0, level }
}
if (typeof AudioWorkletProcessor !== 'undefined') {
  class PitchTap extends AudioWorkletProcessor {
    constructor() {
      super()
      this.factor = Math.max(1, Math.round(sampleRate / 11025))
      this.rate = sampleRate / this.factor
      this.ring = new Float32Array(Math.ceil(this.rate * 0.059))
      this.frame = new Float32Array(this.ring.length)
      this.pos = this.step = this.total = this.count = 0
    }
    process(inputs) {
      const data = inputs[0]?.[0]
      if (!data) return true
      for (let i = 0; i < data.length; i++) {
        this.total += data[i]
        if (++this.count < this.factor) continue
        this.ring[this.pos] = this.total / this.factor
        this.total = this.count = 0
        this.pos = (this.pos + 1) % this.ring.length
        if (++this.step >= this.rate * 0.025) {
          this.step = 0
          this.frame.set(this.ring.subarray(this.pos))
          this.frame.set(this.ring.subarray(0, this.pos), this.ring.length - this.pos)
          this.port.postMessage({ ...detect(this.frame, this.rate), at: currentTime - 0.0295 })
        }
      }
      return true
    }
  }
  registerProcessor('pitch-tap', PitchTap)
}
