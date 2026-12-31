"""Local analysis. The practice file stores the mix and vocal in a single clock domain."""

import gc
import json
import subprocess
from pathlib import Path

import librosa
import numpy as np
import soundfile as sf
from .tracking import STEP, vocal_curve, note_anchors, harmonic_chroma, chord_events

# Restrict inputs to self-contained audio and video containers.
FORMATS = {
    "mp3": "mp3",
    "wav": "wav",
    "mp4": "mov",
    "m4a": "mov",
    "mov": "mov",
    "webm": "matroska",
    "flac": "flac",
}
SR = 44100
MAX_SECONDS = 600


def ffmpeg(*args):
    proc = subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-y", *map(str, args)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        timeout=600,
    )
    if proc.returncode:
        raise ValueError(
            "Audio conversion failed. " + proc.stderr.decode(errors="replace")[-300:]
        )


def separate(mix):
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    model = get_model("htdemucs").cpu().eval()
    audio = torch.from_numpy(mix.T.copy())
    mono = audio.mean(0)
    mean, std = mono.mean(), mono.std().clamp_min(1e-6)
    with torch.inference_mode():
        stems = apply_model(
            model,
            ((audio - mean) / std)[None],
            device="cpu",
            shifts=1,
            split=True,
            overlap=0.25,
            progress=False,
        )
        voice = stems[0, model.sources.index("vocals")].mean(0) * std + mean
        tonal = (
            sum(
                stems[0, model.sources.index(source)].mean(0)
                for source in ("bass", "other")
            )
            * std
        )
    return voice.numpy().copy(), tonal.numpy().copy()


def lyrics(voice):
    import whisper

    audio = librosa.resample(voice, orig_sr=SR, target_sr=16000)
    result = whisper.load_model("base", device="cpu").transcribe(
        audio,
        fp16=False,
        word_timestamps=True,
        condition_on_previous_text=False,
        verbose=None,
    )
    lines = []
    for seg in result["segments"]:
        if seg.get("no_speech_prob", 0) > 0.8 or not seg["text"].strip():
            continue
        words = [
            {"s": float(w["start"]), "e": float(w["end"]), "text": w["word"]}
            for w in seg.get("words", [])
            if w["word"].strip()
        ]
        if not words:
            lines.append(
                dict(
                    s=float(seg["start"]),
                    e=float(seg["end"]),
                    text=seg["text"].strip(),
                    words=[],
                )
            )
            continue
        # Give users useful retry points even on very long transcription segments.
        group = []
        for w in words:
            if group and (
                w["s"] - group[-1]["e"] > 0.55
                or len(group) >= 9
                or (
                    len(group) >= 4 and group[-1]["text"].endswith((",", ".", "?", "!"))
                )
            ):
                lines.append(
                    dict(
                        s=group[0]["s"],
                        e=group[-1]["e"],
                        text="".join(x["text"] for x in group).strip(),
                        words=group,
                    )
                )
                group = []
            group.append(w)
        if group:
            lines.append(
                dict(
                    s=group[0]["s"],
                    e=group[-1]["e"],
                    text="".join(x["text"] for x in group).strip(),
                    words=group,
                )
            )
    return lines


def melody(samples):
    return note_anchors(vocal_curve(samples), len(samples) / SR)


def harmony(samples):
    """Profile-based key estimate and local triads. Abstain on quiet or ambiguous intervals."""
    chroma = harmonic_chroma(samples)
    if not np.any(chroma):
        return None, []
    profile = np.sqrt(chroma.mean(1))
    templates = np.array(
        [
            np.roll(base, i)
            for base in [
                [
                    6.35,
                    2.23,
                    3.48,
                    2.33,
                    4.38,
                    4.09,
                    2.52,
                    5.19,
                    2.39,
                    3.66,
                    2.29,
                    2.88,
                ],
                [
                    6.33,
                    2.68,
                    3.52,
                    5.38,
                    2.60,
                    3.53,
                    2.54,
                    4.75,
                    3.98,
                    2.69,
                    3.34,
                    3.17,
                ],
            ]
            for i in range(12)
        ]
    )
    centered = templates - templates.mean(1, keepdims=True)
    corr = (
        centered
        @ (profile - profile.mean())
        / (
            np.linalg.norm(centered, axis=1) * np.linalg.norm(profile - profile.mean())
            + 1e-9
        )
    )
    key = (
        int(corr.argmax())
        if corr.max() > 0.35 and (profile > profile.max() * 0.43).sum() >= 3
        else None
    )
    return key, chord_events(chroma, len(samples) / SR)


def guide(mono, voice, full, tonal=None, progress=lambda stage: None):
    progress("Tracking vocal pitch" if full else "Tracking mixed audio")
    backing = mono - voice if full else mono
    curve = vocal_curve(voice, backing) if full else vocal_curve(mono)
    notes = note_anchors(curve, len(mono) / SR)
    progress("Finding chords in the accompaniment" if full else "Estimating chords")
    key, chords = harmony(tonal if tonal is not None else backing)
    return dict(
        guideVersion=2, pitch=curve, pitchStep=STEP, notes=notes, key=key, chords=chords
    )


def saved_audio(folder):
    audio, rate = sf.read(folder / "pair.wav", dtype="float32", always_2d=True)
    if rate != SR or audio.shape[1] != 2:
        raise ValueError("Missing practice audio")
    return audio


def isolate_saved_mix(folder, output):
    """Quick imports store the mono mix only. Preserve it exactly for playback."""
    mono = saved_audio(folder)[:, 0].copy()
    voice, tonal = separate(np.column_stack((mono, mono)))
    targets = guide(mono, voice, True, tonal)
    if not targets["notes"]:
        raise ValueError("No usable singing found")
    sf.write(output, np.column_stack((mono, voice)), SR, subtype="FLOAT")
    return dict(**targets, full=True)


def refresh_guide(folder):
    """Re-use the saved stem pair. Never discard custom lyrics, audio or practice history."""
    audio = saved_audio(folder)
    metadata = folder / "analysis.json"
    full = json.loads(metadata.read_text())["full"]
    return guide(audio[:, 0], audio[:, 1], full)


def analyse(folder: Path, mode, progress):
    extension = mode.rsplit("-", 1)[-1]
    progress(
        "Extracting audio" if extension in ("mov", "mp4", "webm") else "Decoding audio"
    )
    source = folder / "source"
    wav = folder / "decoded.wav"
    ffmpeg(
        "-protocol_whitelist",
        "file,pipe",
        "-f",
        FORMATS[extension],
        "-i",
        source,
        "-map",
        "0:a:0",
        "-vn",
        "-t",
        MAX_SECONDS + 1,
        "-ac",
        2,
        "-ar",
        SR,
        "-c:a",
        "pcm_f32le",
        wav,
    )
    mix, _ = sf.read(wav, dtype="float32", always_2d=True)
    wav.unlink()
    if not SR <= len(mix) <= SR * MAX_SECONDS or not np.isfinite(mix).all():
        raise ValueError("Choose a file with 1 second to 10 minutes of audio.")
    mono = mix.mean(1)
    full = mode.startswith("full")
    lines = []
    warnings = []
    tonal = None
    if full:
        progress("Separating vocals with Demucs")
        voice, tonal = separate(mix)
        gc.collect()
        progress("Aligning lyrics with Whisper")
        try:
            lines = lyrics(voice)
        except Exception as exc:
            warnings.append(
                "Whisper could not align lyrics. Import an LRC file or retry. "
                + str(exc)[:150]
            )
        gc.collect()
    else:
        voice = np.zeros_like(mono)
        warnings.append(
            "Quick analysis follows the strongest pitch in the mix. Instruments may appear as vocal notes."
        )
    del mix
    targets = guide(mono, voice, full, tonal, progress)
    if not targets["notes"]:
        warnings.append(
            "No clear vocal pitch detected. Try a clearer recording or use the tuner."
        )
    wave = np.array([np.max(np.abs(a)) for a in np.array_split(mono, 660)])
    sf.write(folder / "pair.wav", np.column_stack((mono, voice)), SR, subtype="FLOAT")
    data = dict(
        duration=len(mono) / SR,
        full=full,
        **targets,
        lines=lines,
        wave=(wave / (wave.max() + 1e-8)).round(3).tolist(),
        warnings=warnings,
    )
    (folder / "analysis.json").write_text(json.dumps(data, allow_nan=False))
    source.unlink()


def render(folder, out, shift, speed):
    # Both channels travel through the same time-stretch to keep the residual aligned.
    ratio = 2 ** (shift / 12)
    chain = [f"asetrate={round(SR * ratio)}", f"aresample={SR}"]
    tempo = speed / ratio
    while tempo < 0.5:
        chain.append("atempo=0.5")
        tempo *= 2
    while tempo > 2:
        chain.append("atempo=2")
        tempo /= 2
    chain.append(f"atempo={tempo:.8f}")
    ffmpeg("-i", folder / "pair.wav", "-af", ",".join(chain), "-c:a", "pcm_f32le", out)
