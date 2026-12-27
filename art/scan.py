"""
Cuts single crayon strokes out of scanned scribbles and straightens them: `python3 art/scan.py folder`.

The folder needs chalk-scribble-1.png to -4.png from https://www.onlygfx.com/chalk-scribble-texture-png-transparent/. They are free to use
in a drawing but not to pass on by themselves, so neither they nor art/strokes.npz, which this writes and art/crayon.py reads, are in the repository.
"""
import pathlib
import sys

import cv2
import numpy as np

WIDTH, HEIGHT = 1527, 789
"""The picture that the places below are measured on. Each scan stands in the middle of it, as high as it is."""

STROKES = [
    (4, (512, 765), (810, 741), (1122, 758), 42), (4, (515, 714), (820, 694), (1128, 700), 32), (3, (400, 748), (760, 718), (1165, 740), 46),
    (3, (405, 702), (760, 681), (1135, 692), 32), (2, (560, 694), (790, 412), (1080, 204), 36), (3, (350, 176), (650, 85), (1092, 52), 40),
]
"""The scan a stroke is on, where it starts, a point on its way, where it ends and how wide it is."""


def scan(folder, number):
    """How much of the paper is covered, from 0 to 1."""
    cover = cv2.imread(str(folder / f'chalk-scribble-{number}.png'), cv2.IMREAD_UNCHANGED)[..., 3].astype(np.float32) / 255
    cover = cv2.resize(cover, (round(cover.shape[1] * HEIGHT / cover.shape[0]), HEIGHT), interpolation=cv2.INTER_AREA)
    left = (WIDTH - cover.shape[1]) // 2
    return np.pad(cover, ((0, 0), (left, WIDTH - left - cover.shape[1])))


def straighten(cover, start, via, end, width):
    start, via, end = (np.array(p, float) for p in (start, via, end))
    bend, t = 2 * via - (start + end) / 2, np.linspace(0, 1, int(np.linalg.norm(end - start) * 2.06))[:, None]
    points = (1 - t) ** 2 * start + 2 * t * (1 - t) * bend + t * t * end
    ahead = np.gradient(points, axis=0)
    ahead /= np.linalg.norm(ahead, axis=1)[:, None]
    at = (points[None] + np.linspace(-width / 2, width / 2, width * 2)[:, None, None] * np.stack([-ahead[:, 1], ahead[:, 0]], 1)[None]).astype(np.float32)
    return (np.clip(cv2.remap(cover, at[..., 0], at[..., 1], cv2.INTER_CUBIC), 0, 1) * 255).astype(np.uint8)


if __name__ == '__main__':
    folder = pathlib.Path(sys.argv[1])
    scans = {number: scan(folder, number) for number in {stroke[0] for stroke in STROKES}}
    np.savez_compressed(pathlib.Path(__file__).parent / 'strokes.npz', *[straighten(scans[number], *rest) for number, *rest in STROKES])
