import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf

from backend.analysis import SR, analyse, harmony, melody, render


class AudioTests(unittest.TestCase):
    def test_quiet(self):
        quiet = np.zeros(2 * SR, dtype=np.float32)
        self.assertEqual(melody(quiet), [])
        self.assertEqual(harmony(quiet), (None, []))

    def test_major_chord(self):
        t = np.arange(2 * SR) / SR
        y = sum(0.12 * np.sin(2 * np.pi * f * t) for f in [261.626, 329.628, 391.995])
        _, events = harmony(y)
        self.assertTrue(any(e["n"] == 0 for e in events), events)

    def test_local_pipeline_and_render(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            t = np.arange(3 * SR) / SR
            sf.write(
                root / "source", 0.3 * np.sin(2 * np.pi * 220 * t), SR, format="WAV"
            )
            analyse(root, "quick-wav", lambda _: None)
            data = json.loads((root / "analysis.json").read_text())
            self.assertEqual(data["notes"][0]["n"], 57)
            self.assertIsNone(data["key"])
            self.assertAlmostEqual(data["duration"], 3)
            self.assertFalse((root / "source").exists())
            render(root, root / "test.wav", -2, 0.75)
            out, sr = sf.read(root / "test.wav")
            self.assertAlmostEqual(len(out) / sr, 4, delta=0.085)
            peak = np.argmax(abs(np.fft.rfft(out[:, 0]))) * sr / len(out)
            self.assertAlmostEqual(peak, 220 * 2 ** (-2 / 12), delta=0.8)
            self.assertLess(abs(out[:, 1]).max(), 1e-5)

    def test_video_import(self):
        from backend.analysis import ffmpeg

        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            ffmpeg(
                "-f",
                "lavfi",
                "-i",
                "color=black:s=96x96:r=5:d=2",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=220:duration=2",
                "-c:v",
                "mpeg4",
                "-c:a",
                "aac",
                "-f",
                "mp4",
                root / "source",
            )
            analyse(root, "quick-mp4", lambda _: None)
            data = json.loads((root / "analysis.json").read_text())
            self.assertEqual(data["notes"][0]["n"], 57)
            self.assertAlmostEqual(data["duration"], 2, delta=0.05)
            self.assertFalse((root / "source").exists())
