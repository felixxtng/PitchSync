import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf

from backend.analysis import (
    SR,
    guide,
    harmony,
    analyse,
    refresh_guide,
    isolate_saved_mix,
)
from backend.tracking import vocal_curve


def tone(midi):
    f = 440 * 2 ** ((midi - 69) / 12)
    phase = np.cumsum(2 * np.pi * f / SR)
    return 0.18 * np.sin(phase) + 0.05 * np.sin(phase * 2) + 0.02 * np.sin(phase * 3)


def chord(t, root, third):
    return sum(
        0.08 * np.sin(2 * np.pi * t * root * 2 ** (i / 12)) for i in (0, third, 7)
    )


class TrackingTests(unittest.TestCase):
    def test_vibrato_beyond_one_block(self):
        t = np.arange(SR * 7) / SR
        target = 57 + 0.35 * np.sin(2 * np.pi * 5 * t)
        pitches = np.asarray(vocal_curve(tone(target)), float)
        self.assertEqual(len(pitches), 700)
        errors = np.abs(pitches - target[::441])
        self.assertTrue(np.all(errors[10:-10] < 0.09))
        self.assertGreater(np.ptp(pitches[10:-10]), 0.53)

    def test_slide_across_registers_and_low_notes(self):
        t = np.arange(SR * 4) / SR
        target = 39 + 6 * t
        values = np.asarray(vocal_curve(tone(target)), float)
        self.assertTrue(np.all(np.abs(values - target[::441])[10:-10] < 0.08))

    def test_residual_and_breath_not_turned_into_notes(self):
        t = np.arange(SR * 3) / SR
        backing = tone(np.full_like(t, 65))
        voice = tone(np.full_like(t, 52))
        voice[SR : SR * 2] = 0
        curve = vocal_curve(voice + backing * 0.02, backing)
        self.assertTrue(all(v is None for v in curve[110:190]))
        self.assertAlmostEqual(curve[60], 52, delta=0.08)
        self.assertAlmostEqual(curve[230], 52, delta=0.08)

    def test_major_minor_and_percussion(self):
        t = np.arange(2 * SR) / SR
        drums = (
            np.random.default_rng(1).normal(size=len(t))
            * 0.16
            * np.exp(-35 * (t % 0.4))
        )
        for third, expected in [(4, 0), (3, 12)]:
            with self.subTest(third=third):
                _, events = harmony(chord(t, 261.626, third) + drums)
                self.assertEqual([e["n"] for e in events], [expected])
                self.assertGreater(events[0]["e"] - events[0]["s"], 1.8)
        self.assertEqual(harmony(drums)[1], [])
        self.assertEqual(harmony(0.1 * np.sin(2 * np.pi * 220 * t))[1], [])

    def test_import_uses_correct_stems_and_upgrades_old_pair(self):
        t = np.arange(3 * SR) / SR
        voice = tone(np.full_like(t, 57.26))
        backing = chord(t, 261.626, 4)
        mix = voice + backing
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            sf.write(
                folder / "source",
                np.column_stack((mix, mix)),
                SR,
                format="WAV",
                subtype="FLOAT",
            )
            with patch(
                "backend.analysis.separate", return_value=(voice, backing)
            ), patch("backend.analysis.lyrics", return_value=[]):
                analyse(folder, "full-wav", lambda _: None)
            data = json.loads((folder / "analysis.json").read_text())
            for result in (data, refresh_guide(folder)):
                self.assertEqual(result["guideVersion"], 2)
                self.assertEqual(result["pitchStep"], 0.01)
                self.assertAlmostEqual(result["pitch"][100], 57.26, delta=0.04)
                self.assertEqual(result["chords"][0]["n"], 0)
            no_instruments = guide(mix, voice, True, np.zeros_like(mix))
            self.assertEqual(no_instruments["chords"], [])
            self.assertIsNone(no_instruments["key"])

    def test_all_major_and_minor_roots(self):
        t = np.arange(SR) / SR
        for root in range(12):
            for third, offset in ((4, 0), (3, 12)):
                with self.subTest(root=root, third=third):
                    _, events = harmony(chord(t, 130.8128 * 2 ** (root / 12), third))
                    self.assertEqual([e["n"] for e in events], [root + offset])

    def test_quick_separation_keeps_mix_and_rejects_missing_vocals(self):
        t = np.arange(2 * SR) / SR
        voice = tone(np.full_like(t, 48.2))
        backing = chord(t, 220, 3)
        mix = voice + backing
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            pair = folder / "pair.wav"
            output = folder / "separating.wav"
            sf.write(
                pair, np.column_stack((mix, np.zeros_like(mix))), SR, subtype="FLOAT"
            )
            before = pair.read_bytes()
            with patch(
                "backend.analysis.separate",
                return_value=(np.zeros_like(voice), backing),
            ):
                with self.assertRaises(ValueError):
                    isolate_saved_mix(folder, output)
            self.assertFalse(output.exists())
            with patch("backend.analysis.separate", return_value=(voice, backing)):
                data = isolate_saved_mix(folder, output)
            self.assertTrue(data["full"])
            self.assertEqual(data["chords"][0]["n"], 21)
            result, _ = sf.read(output)
            np.testing.assert_allclose(result[:, 0], mix, atol=1e-6)
            np.testing.assert_allclose(result[:, 1], voice, atol=1e-6)
            self.assertEqual(before, pair.read_bytes())
