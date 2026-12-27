"""Draws with real crayon strokes: art/scan.py cuts them out of scans, and here they are cut to length, turned and laid next to each other."""
import functools
import math
import pathlib

import cv2
import numpy as np
from scipy.ndimage import map_coordinates
from scipy.spatial import cKDTree

from draw import curve

SLANT, APART, WIDTH = math.radians(-36), 1.25, 2.7
"""How the strokes lean that colour something in, how far apart they are and how wide."""


@functools.cache
def scans():
    """The scanned strokes without the empty paper before and after them. The outer ones are the darkest."""
    with np.load(pathlib.Path(__file__).parent / 'strokes.npz') as file: strokes = [file[name].astype(np.float32) / 255 for name in file.files]
    ends = [np.flatnonzero(stroke.mean(0) > .12) for stroke in strokes]
    return [stroke[:, max(0, end[0] - 6):end[-1] + 6] for stroke, end in zip(strokes, ends)]


def join(left, right, over):
    """One piece of a stroke after another. They fade into each other over so many pixels."""
    fade = np.linspace(0, 1, over)[None]
    return np.concatenate([left[:, :-over], left[:, -over:] * (1 - fade) + right[:, :over] * fade, right[:, over:]], 1)


def stroke(length, width, rng):
    """A scanned stroke at this length and width, in px. Its two ends are real, with more or less of the middle between them."""
    all_ = scans()
    drawn = all_[rng.integers(len(all_))]
    if rng.random() < .5: drawn = drawn[:, ::-1]
    if rng.random() < .5: drawn = drawn[::-1]
    size = width / drawn.shape[0]
    need, has = int(length / size) + 12, drawn.shape[1]
    if need < has:
        half = need // 2
        over = max(2, min(40, half))
        drawn = join(drawn[:, :half + over // 2], drawn[:, has - (need - half) - (over - over // 2):], over)
    while drawn.shape[1] < need:
        middle = drawn[:, 120:min(has - 120, 120 + need - drawn.shape[1] + 80)]
        drawn = join(join(drawn[:, :has // 2], middle, 40), drawn[:, has // 2:], 40)
    # The strokes next to it on the scan are not part of it.
    off = np.abs(np.linspace(-1, 1, drawn.shape[0]))[:, None]
    drawn = np.clip(drawn - np.clip((off - .62) / .38, 0, 1) ** 1.6, 0, 1)
    return cv2.resize(drawn, (max(4, int(drawn.shape[1] * size)), max(3, int(drawn.shape[0] * size))), interpolation=cv2.INTER_AREA)


def colour(area, seed, unit):
    """How much crayon there is where an area was coloured in, to and fro. Most strokes stop near the edge, some go over it and some stop short."""
    rng, (h, w) = np.random.default_rng(seed), area.shape
    out, inside = np.zeros((h, w), np.float32), area > .5
    along, across = np.array([math.cos(SLANT), math.sin(SLANT)]), np.array([-math.sin(SLANT), math.cos(SLANT)])
    middle, reach = np.array([w / 2, h / 2]), int(math.hypot(w, h) / 2)
    far, slip = -reach, [0, 0]
    while far < reach:
        far += APART * unit * rng.uniform(.75, 1.25)
        # Strokes next to each other go wrong together.
        slip = [min(.9, .6 * past + rng.normal(.05, .36)) for past in slip]
        ahead = along + across * rng.normal(0, .045)
        points = middle + across * far + np.outer(np.arange(-reach, reach), ahead)
        cells = points.astype(int)
        good = (cells[:, 0] >= 0) & (cells[:, 0] < w) & (cells[:, 1] >= 0) & (cells[:, 1] < h)
        on = np.zeros(len(points), bool)
        on[good] = inside[cells[good, 1], cells[good, 0]]
        turns = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
        for a, b in zip(turns[::2], turns[1::2]):
            a, b = a - slip[0] * unit, b + slip[1] * unit
            if b - a < unit * .5: continue
            drawn, at = stroke(b - a, WIDTH * 1.25 * unit * rng.uniform(.85, 1.15), rng), points[int(np.clip((a + b) / 2, 0, len(points) - 1))]
            turn = cv2.getRotationMatrix2D((drawn.shape[1] / 2, drawn.shape[0] / 2), -math.degrees(math.atan2(ahead[1], ahead[0])), 1)
            turn[:, 2] += at - np.array(drawn.shape[::-1]) / 2
            out = 1 - (1 - out) * (1 - np.clip(cv2.warpAffine(drawn, turn, (w, h)) * rng.uniform(1, 1.3), 0, 1))
    return out


def lines(strokes, width, box, seed, unit):
    """How much crayon there is where lines were drawn, pressing hard. The strokes are those of draw.py."""
    rng, (left, top, right, bottom) = np.random.default_rng(seed), box
    h, w = round((bottom - top) * unit), round((right - left) * unit)
    x, y = np.meshgrid((np.arange(w) + .5) / unit + left, (np.arange(h) + .5) / unit + top)
    cells, out = np.stack([x.ravel(), y.ravel()], 1), np.zeros((h, w), np.float32)
    for given in strokes:
        straight, points = (True, given[1:]) if isinstance(given[0], str) else (False, given)
        points = np.array(curve(points, straight), float)
        run = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
        n = int(run[-1] * unit)
        if n < 4: continue
        at = np.stack([np.interp(np.linspace(0, run[-1], n), run, points[:, i]) for i in (0, 1)], 1)
        ahead = np.gradient(at, axis=0)
        # The hand presses harder in some places than in others.
        press = cv2.GaussianBlur(rng.standard_normal((n, 1)).astype(np.float32), (1, 2 * int(1.4 * unit) + 1), 0)[:, 0]
        size = width * (1 + .1 * press / (press.std() + 1e-6))
        drawn = stroke(n, width * unit * 1.9, rng)
        away, near = cKDTree(at).query(cells, distance_upper_bound=width)
        close = np.flatnonzero(np.isfinite(away))
        near, away = near[close], away[close]
        side = np.sign(ahead[near, 0] * (cells[close, 1] - at[near, 1]) - ahead[near, 1] * (cells[close, 0] - at[near, 0]))
        off = away / size[near]
        row, column = (.5 + side * np.minimum(off, .6) * .5) * (drawn.shape[0] - 1), near * (drawn.shape[1] - 1) / (n - 1)
        rough = map_coordinates(drawn, [row, column], order=1)
        # The middle of a line is nearly solid. Towards its edges more and more of the paper shows.
        cover = np.clip(rough * 2.6 + 2.6 - 7.4 * off, 0, 1) * np.clip((.68 - off) * width * unit, 0, 1)
        # Past its ends a line is round.
        cover *= np.where((near == 0) | (near == n - 1), np.clip((.48 - off) * width * unit, 0, 1), 1)
        out.ravel()[close] = np.maximum(out.ravel()[close], cover)
    return out
