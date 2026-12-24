#!/usr/bin/env python3
"""Packs the game's sounds into one sprite: public/sound/sprite.flac and src/client/audio/sprite.json.

Usage: build-sounds.py LILA_DIR VSCO_DIR   (needs ffmpeg and numpy)
LILA_DIR is a checkout of lichess-org/lila, for the "sfx" set by Enigmahack (AGPL-3.0-or-later).
VSCO_DIR is a checkout of sgossner/VSCO-2-CE, for the marimba (CC0).
"""
import json, pathlib, subprocess, sys
import numpy as np

RATE = 44100
SFX, MARIMBA = 'public/sound/sfx/{}.ogg', 'Percussion/Marimba/Marimba_hit_Outrigger_{}_loud_01.wav'
# Each sample: its file, and the longest it may last in seconds. The marimba's files are named an octave below what they play.
SOUNDS = {
    'knock': (SFX.format('Move'), .25),
    'take': (SFX.format('Capture'), .4),
    **{note: (MARIMBA.format(file), length) for note, file, length in [
        ('B3', 'B2', 1.6), ('C5', 'C4', 1.2), ('G5', 'G4', 1), ('B5', 'B4', .9), ('F6', 'F5', .7)]},
}

def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

def tidy(x, longest):
    """Starts on the attack, stops once the tail is inaudible, and matches the loudest 50 ms across samples."""
    peak = np.abs(x).max()
    start = max(0, int(np.argmax(np.abs(x) > peak * .06)) - 20)
    end = len(x) - int(np.argmax(np.abs(x[::-1]) > peak * .0025))
    x = x[start:min(end, start + int(RATE * longest))].copy()
    n = min(len(x), int(RATE * .05))
    loud = np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'valid').max())
    x *= min(.2 / loud, .92 / np.abs(x).max())
    fade = len(x) // 3
    x[-fade:] *= np.linspace(1, 0, fade) ** 2
    return x

roots, here = [pathlib.Path(a) for a in sys.argv[1:3]], pathlib.Path(__file__).resolve().parent.parent
gap, parts, index, at = np.zeros(int(RATE * .03)), [], {}, 0
for name, (file, longest) in SOUNDS.items():
    x = tidy(read(next(root / file for root in roots if (root / file).exists())), longest)
    index[name] = [round(at / RATE, 5), round(len(x) / RATE, 5)]
    parts += [x, gap]
    at += len(x) + len(gap)
data = (np.clip(np.concatenate(parts), -1, 1) * 32767).astype('<i2').tobytes()
out = here / 'public/sound/sprite.flac'
out.parent.mkdir(parents=True, exist_ok=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-compression_level', '12', str(out)], input=data, check=True)
(here / 'src/client/audio/sprite.json').write_text(json.dumps(index) + '\n')
print(f'{at / RATE:.1f} s, {out.stat().st_size // 1024} KB')
