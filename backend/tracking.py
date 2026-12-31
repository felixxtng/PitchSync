"""Continuous vocal pitch and accompaniment features. Input is 44.1 kHz mono."""

import numpy as np
from scipy import fft, signal, ndimage

SR = 44100
STEP = 0.01
CHORD_STEP = 0.04


def windows(y, length, hop):
    # Frame i is centred on i * hop even across processing blocks.
    padded = np.pad(y, (length // 2, length // 2 - 1))
    return np.lib.stride_tricks.sliding_window_view(padded, length)[::hop]


def fundamental(block):
    """Normalized autocorrelation with a sub-sample peak estimate, as in the live tuner."""
    block = block - block.mean(1, keepdims=True)
    # Zero padding keeps the correlation linear at every candidate period.
    spectrum = fft.rfft(block, n=1024, axis=1)
    corr = fft.irfft(np.abs(spectrum) ** 2, axis=1)[:, :223]
    power = np.cumsum(block**2, axis=1)
    denom = power[:, -1:] + power[:, -2:-224:-1] - power[:, :222]
    nsdf = 2 * corr[:, 1:] / np.maximum(denom, 1e-10)
    a, b, c = nsdf[:, 8:-2], nsdf[:, 9:-1], nsdf[:, 10:]
    # Ignore the initial positive lobe. Prefer the shortest near-best period.
    peaks = (b >= a) & (b > c) & (np.minimum.accumulate(nsdf, axis=1)[:, 9:-1] < 0)
    quality = np.where(peaks, b, 0)
    k = (quality >= np.maximum(0.76, 0.92 * quality.max(1, keepdims=True))).argmax(1)
    ix = (np.arange(len(block)), k)
    offset = (a[ix] - c[ix]) * 0.5 / np.minimum(-1e-8, a[ix] - 2 * b[ix] + c[ix])
    hz = 12000 / (10 + k + np.clip(offset, -0.5, 0.5))
    reliable = (quality[ix] >= 0.76) & (hz >= 54.5) & (hz <= 1110)
    return np.where(reliable, 69 + 12 * np.log2(hz / 440), np.nan)


def vocal_curve(samples, backing=None):
    """Return MIDI pitch every 10 ms. None means no usable voice, never a note at zero."""

    def down(y):
        return signal.resample_poly(y.astype(np.float32, copy=False), 40, 147)

    y = down(samples)
    y = signal.sosfilt(
        signal.butter(2, 48, "highpass", fs=12000, output="sos"), y
    ).astype("float32")
    frames = windows(y, 768, 120)
    level = np.sqrt(np.maximum(0, np.einsum("ij,ij->i", frames, frames) / 768))
    good = level > max(0.0007, np.percentile(level, 90) * 0.024)
    if backing is not None:
        ref = windows(down(backing), 768, 120)
        # Quiet residual notes leaking from the accompaniment during vocal rests.
        good &= level > 0.035 * np.sqrt(np.einsum("ij,ij->i", ref, ref) / 768)
    raw = np.full(len(frames), np.nan)
    indices = np.flatnonzero(good)
    for start in range(0, len(indices), 512):
        ix = indices[start : start + 512]
        raw[ix] = fundamental(frames[ix])
    # Bridge brief dropouts only if both ends agree. Preserve breaths and register changes.
    valid = np.flatnonzero(np.isfinite(raw))
    for i, j in zip(valid[:-1], valid[1:]):
        if 1 < j - i <= 6 and abs(raw[i] - raw[j]) < 1.5:
            raw[i + 1 : j] = np.linspace(raw[i], raw[j], j - i + 1)[1:-1]
    for start, end in runs(np.isfinite(raw)):
        if end - start < 5:
            raw[start:end] = np.nan
            continue
        part = ndimage.median_filter(raw[start:end], size=3, mode="nearest")
        # Never smear a large discontinuity into a slide.
        edges = np.r_[0, np.where(np.abs(np.diff(part)) > 4)[0] + 1, len(part)]
        for a, b in zip(edges[:-1], edges[1:]):
            raw[start + a : start + b] = (
                ndimage.gaussian_filter1d(part[a:b], 0.8, mode="nearest")
                if b - a >= 3
                else np.nan
            )
    return [round(float(v), 3) if np.isfinite(v) else None for v in raw]


def runs(mask):
    bounds = np.flatnonzero(np.diff(np.r_[False, mask, False].astype(int)))
    return zip(bounds[::2], bounds[1::2])


def note_anchors(curve, duration):
    """Stable integer anchors for range adaptation only. Never flatten the measured line."""
    notes = []
    for start, end in runs(np.isfinite(np.asarray(curve, dtype=float))):
        i = int(start)
        while i < end:
            note = round(curve[i])
            j = i + 1
            while j < end:
                # Hysteresis prevents vibrato from flipping octave assignments.
                if abs(curve[j] - note) > 0.68 and (
                    j + 1 == end or abs(curve[j + 1] - note) > 0.58
                ):
                    break
                j += 1
            notes.append(
                dict(s=round(i * STEP, 3), e=min(duration, round(j * STEP, 3)), n=note)
            )
            i = j
    return notes


def harmonic_chroma(samples):
    """Discard percussive energy and project interpolated spectral peaks onto pitch classes."""
    y = signal.resample_poly(samples.astype(np.float32, copy=False), 1, 4)
    frames = windows(y, 3072, 441)
    taper = np.hanning(3072).astype("float32")
    out = np.zeros((12, len(frames)))
    # Overlap batches for the temporal median. Keep memory bounded for long songs.
    for start in range(0, len(frames), 256):
        left = max(0, start - 4)
        block = frames[left : start + 260] * taper
        mag = np.abs(fft.rfft(block, n=4096, axis=1)[:, :560])
        steady = ndimage.median_filter(mag, size=(9, 1))
        transient = ndimage.median_filter(mag, size=(1, 11))
        mag *= steady**2 / (steady**2 + transient**2 + 1e-10)
        mag = mag[start - left : start - left + 256]
        a, b, c = mag[:, :-2], mag[:, 1:-1], mag[:, 2:]
        r, k = np.where(
            (b > a) & (b >= c) & (b > 0.055 * mag.max(1, keepdims=True)) & (b > 0.04)
        )
        offset = (
            0.5
            * (a[r, k] - c[r, k])
            / np.minimum(-1e-8, a[r, k] - 2 * b[r, k] + c[r, k])
        )
        hz = (k + 1 + offset) * 11025 / 4096
        midi = 69 + 12 * np.log2(hz / 440)
        weight = b[r, k] ** 0.65 * np.clip(500 / hz, 0.25, 1) * (hz >= 55)
        # Soften energy halfway between adjacent pitch classes.
        weight *= 1 - 0.7 * (midi - np.rint(midi)) ** 2
        np.add.at(out, (np.rint(midi).astype(int) % 12, r + start), weight)
    return ndimage.gaussian_filter1d(out, 1.35, axis=1)


def chord_events(chroma, duration):
    """Require a root, third and fifth plus a clear lead over the next candidate."""
    triads = np.array(
        [[(r + i) % 12 for i in (0, t, 7)] for t in (4, 3) for r in range(12)]
    )
    strengths = chroma[triads]
    scores = strengths.sum(1) / (np.linalg.norm(chroma, axis=0) * np.sqrt(3) + 1e-9)
    best = scores.argmax(0)
    frames = np.arange(len(best))
    confident = (scores.max(0) > 0.72) & (
        scores.max(0) - np.partition(scores, -2, axis=0)[-2] > 0.035
    )
    confident &= strengths.min(1)[best, frames] > 0.13 * chroma.max(0)
    confident &= chroma.sum(0) > 0.025 * chroma.sum(0).max()
    ids = np.where(confident, best, -1)
    # Suppress one-frame guesses. Bridge only short ambiguous frames within a chord.
    for a, b in runs(ids < 0):
        if a and b < len(ids) and b - a <= 3 and ids[a - 1] == ids[b]:
            ids[a:b] = ids[b]
    events = []
    bounds = np.r_[0, np.flatnonzero(np.diff(ids)) + 1, len(ids)]
    for i, j in zip(bounds[:-1], bounds[1:]):
        if ids[i] >= 0 and j - i >= 4:
            events.append(
                dict(
                    s=round(i * CHORD_STEP, 3),
                    e=min(duration, round(j * CHORD_STEP, 3)),
                    n=int(ids[i]),
                )
            )
    return events
