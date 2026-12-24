#!/usr/bin/env python3
"""Packs the interface sounds into one sprite: public/sound/sprite.flac and src/client/audio/sprite.json.

Usage: build-sounds.py KENNEY_DIR   (searched recursively for the file names below; needs ffmpeg and numpy)
Sources are Kenney's CC0 packs: Impact Sounds, Casino Audio, Interface Sounds and Sci-fi Sounds.
"""
import json, pathlib, subprocess, sys
import numpy as np

RATE = 44100
SOUNDS = {
    'woodLight': [f'impactWood_light_00{i}' for i in range(5)],
    'woodMedium': [f'impactWood_medium_00{i}' for i in range(5)],
    'woodHeavy': [f'impactWood_heavy_00{i}' for i in range(5)],
    'soft': [f'impactSoft_medium_00{i}' for i in range(3)],
    'softHeavy': ['impactSoft_heavy_000', 'impactSoft_heavy_001'],
    'chip': ['chip-lay-1', 'chip-lay-2', 'chips-collide-1', 'chips-stack-2'],
    'chips': ['chips-stack-3', 'chips-collide-2'],
    'glass': [f'impactGlass_medium_00{i}' for i in range(4)],
    'glassLight': [f'impactGlass_light_00{i}' for i in range(3)],
    'bell': ['impactBell_heavy_000', 'impactBell_heavy_001'],
    'click': ['click_002', 'click_003'],
    'tap': ['select_001'],
    'drop': ['drop_002', 'drop_003'],
    'pluck': ['pluck_001'],
    'confirm': ['confirmation_002'],
    'shimmer': ['glass_004'],
    'refuse': ['error_008'],
    'boom': ['lowFrequency_explosion_000'],
}

def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

def tidy(x):
    """Starts on the attack, stops once the tail is inaudible, and matches the loudest 50 ms across samples."""
    peak = np.abs(x).max()
    start = max(0, int(np.argmax(np.abs(x) > peak * .06)) - 20)
    end = len(x) - int(np.argmax(np.abs(x[::-1]) > peak * .0025))
    x = x[start:end].copy()
    n = min(len(x), int(RATE * .05))
    loud = np.sqrt(np.convolve(x ** 2, np.ones(n) / n, 'valid').max())
    x *= min(.2 / loud, .92 / np.abs(x).max())
    fade = min(len(x), int(RATE * .012))
    x[-fade:] *= np.linspace(1, 0, fade)
    return x

root, here = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).resolve().parent.parent
files = {p.stem: p for p in root.rglob('*') if p.suffix in ('.ogg', '.wav')}
gap, parts, index, at = np.zeros(int(RATE * .03)), [], {}, 0
for name, sources in SOUNDS.items():
    index[name] = []
    for source in sources:
        x = tidy(read(files[source]))
        index[name].append([round(at / RATE, 5), round(len(x) / RATE, 5)])
        parts += [x, gap]
        at += len(x) + len(gap)
data = (np.clip(np.concatenate(parts), -1, 1) * 32767).astype('<i2').tobytes()
out = here / 'public/sound/sprite.flac'
out.parent.mkdir(parents=True, exist_ok=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-compression_level', '12', str(out)], input=data, check=True)
(here / 'src/client/audio/sprite.json').write_text(json.dumps(index) + '\n')
print(f'{at / RATE:.1f} s, {out.stat().st_size // 1024} KB')
