"""
Draws all of the site's art and prints it in ink. Run it from the top of the repository: `python3 art/make.py`, or with the names of the steps to run.

It writes the sheet of parts that characters and emotes are put together from, the blocks behind buttons and cards and the small icons
(src/client/art/), the heading font and the app icon.
It needs numpy, scipy, opencv, pillow, cairosvg and fonttools.
"""
import io
import json
import re
import math
import pathlib
import sys

import cairosvg
import cv2
import numpy as np
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image

from draw import EYES, MOUTHS, NOSES, PIECES, UNIT, brush, curve, fill, loop
from ink import ink, smooth_noise

ROOT = pathlib.Path(__file__).parent.parent
ART, PUBLIC = ROOT / 'src/client/art', ROOT / 'public'
BLACK, PAPER, RED = '#17140f', '#fffdf6', '#e23b2a'
BOX = (-2, -3, 45, 43)

rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255


def sheet(shape): return np.zeros((*shape, 4), np.float32)


def lay(on, color, alpha):
    """Lays a colour over a picture."""
    a = np.clip(alpha, 0, 1)[..., None]
    under = on[..., 3:].copy()
    total = a + under * (1 - a)
    on[..., :3] = np.where(total > 0, (rgb(color) * a + on[..., :3] * under * (1 - a)) / np.maximum(total, 1e-6), 0)
    on[..., 3:] = total
    return on


def grain(shape, shade, seed, many, small=.7, large=2.0):
    """Dots, more of them where `shade` is higher."""
    rng, dots = np.random.default_rng(seed), np.zeros(shape, np.uint8)
    for _ in range(many):
        x, y = rng.uniform(0, shape[1]), rng.uniform(0, shape[0])
        if rng.random() < shade[int(y), int(x)]: cv2.circle(dots, (int(x * 16), int(y * 16)), int(rng.uniform(small, large) * 16), 255, -1, cv2.LINE_AA, 4)
    return dots.astype(np.float32) / 255


def picture(array): return Image.fromarray((np.clip(array, 0, 1) * 255 + .5).astype(np.uint8))


def crayon(shape, seed, gaps=1.0):
    """How much of the paper wax crayon covers when it is rubbed to and fro at a slant."""
    h, w = shape
    side = int(math.hypot(h, w)) + 60
    streaks = np.random.default_rng(seed).standard_normal((side, side)).astype(np.float32)
    streaks = cv2.GaussianBlur(streaks, (0, 0), sigmaX=22, sigmaY=1.4)
    streaks = cv2.warpAffine(streaks / streaks.std(), cv2.getRotationMatrix2D((side / 2, side / 2), 36, 1), (side, side), borderMode=cv2.BORDER_REFLECT)
    streaks = streaks[(side - h) // 2:(side - h) // 2 + h, (side - w) // 2:(side - w) // 2 + w]
    return np.clip(1 + gaps * (.55 + .75 * streaks + .5 * smooth_noise(shape, .35, np.random.default_rng(seed + 1))), 0, 1)


# The pieces

def areas(piece): return piece['areas'] + piece['rings']


def outline(piece, seed, weight=1.25, unit=UNIT):
    lines = np.maximum(brush(piece['lines'], weight, BOX, unit, seed, .6), brush(piece['rings'], weight * .9, BOX, unit, seed + 1))
    return ink(lines, seed, 1.3, unit / UNIT)


FINE = 24
"""Pixels to a unit in what becomes a path."""


def path(solid, near=.03, box=BOX, unit=FINE, least=.02):
    """The edges of an area, as a path for the areas and one for the holes in them. Holes go round the other way, so that both together leave them empty."""
    if solid.max() <= 0: return '', ''
    large = cv2.resize(solid, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    edges, order = cv2.findContours((large > .5).astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out, scale = ['', ''], unit * 2
    short = lambda n: re.sub(r'^(-?)0(?=.)', r'\1', f'{n / 100:.2f}'.rstrip('0').rstrip('.')) if n else '0'
    for edge, (*_, parent) in zip(edges, order[0]):
        if cv2.contourArea(edge) < least * scale ** 2: continue
        points = np.round((cv2.approxPolyDP(edge, near * scale, True)[:, 0] / scale + np.array(box[:2])) * 100).astype(int)
        if len(points) < 3: continue
        steps = ''.join(f'{x}{y if y[0] == "-" else " " + y}' if x[0] == '-' or i == 0 else f' {x}{y if y[0] == "-" else " " + y}' for i, (x, y) in enumerate((short(a), short(b)) for a, b in np.diff(points, axis=0)))
        out[int(parent >= 0)] += f'M{short(points[0][0])} {short(points[0][1])}l{steps}z'
    return tuple(out)


def halves(piece, unit):
    """The two sides of a piece, which meet along the middle of its face. One goes on a little under the other, so that no paper shows between them."""
    x, y, k = piece['face']
    points = [(x + 1.5 * k, -6), (x - .5 * k, y - 7 * k), (x + .3 * k, y - 2 * k), (x + 3.4 * k, y + 2.4 * k), (x + k, y + 6 * k), (x + 2 * k, 34), (x - 3, 46), (60, 46), (60, -6)]
    return fill([[(-20, -6)] + [(a + 1.5, b) for a, b in points[:-2]] + [(-20, 46)]], BOX, unit), fill([points], BOX, unit)


SLANT, APART, WIDTH = math.radians(-36), 1.42, 1.95
"""How crayon strokes lean, how far apart they are and how wide."""


def scribble(solid, seed, unit):
    """Colours an area in with a crayon, to and fro. Most strokes stop near the edge, some go over it and some stop short."""
    rng, (h, w), over = np.random.default_rng(seed), solid.shape, 2
    out, inside = np.zeros((h * over, w * over), np.uint8), solid > .5
    along, across = np.array([math.cos(SLANT), math.sin(SLANT)]), np.array([-math.sin(SLANT), math.cos(SLANT)])
    middle, reach = np.array([w / 2, h / 2]), int(math.hypot(w, h) / 2)
    far, slip = -reach, [0, 0]
    while far < reach:
        far += APART * unit * rng.uniform(.78, 1.2)
        lean = rng.normal(0, .035)
        points = middle + across * far + np.outer(np.arange(-reach, reach), along + across * lean)
        cells = points.astype(int)
        good = (cells[:, 0] >= 0) & (cells[:, 0] < w) & (cells[:, 1] >= 0) & (cells[:, 1] < h)
        on = np.zeros(len(points), bool)
        on[good] = inside[cells[good, 1], cells[good, 0]]
        turns = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
        for a, b in zip(turns[::2], turns[1::2]):
            size = WIDTH * rng.uniform(.8, 1.12)
            # Strokes next to each other go wrong together.
            slip = [min(1.3, .72 * past + rng.normal(0, .42)) for past in slip]
            a, b = (at - sign * (past - .25) * unit for at, sign, past in zip((a, b), (1, -1), slip))
            if b - a < 2: a, b = (a + b) / 2 - 1, (a + b) / 2 + 1
            bend, steps, hairs = rng.normal(0, .35) * unit, 12, 5
            # The blunt end of a crayon leaves several thin lines, which stop at different places.
            for hair in range(hairs):
                off = (hair / (hairs - 1) - .5) * (size - .5) * unit
                start, stop = a + rng.normal(0, .4) * unit, b + rng.normal(0, .4) * unit
                line = [middle + across * (far + off + bend * math.sin(math.pi * k / steps)) + (along + across * lean) * (start + (stop - start) * k / steps - reach) for k in range(steps + 1)]
                cv2.polylines(out, [(np.array(line) * over * 16).astype(np.int32)], False, 255, max(1, round(rng.uniform(.4, .62) * unit * over)), cv2.LINE_AA, 4)
    return cv2.resize(out, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def coloured(piece, seed, unit=UNIT):
    """Both sides of a piece coloured in."""
    whole = fill(areas(piece), BOX, unit)
    return [scribble(whole * half, seed + i, unit) for i, half in enumerate(halves(piece, unit))]


TIMES = 2
"""How many ways there are to colour a piece in."""


# The sheet of parts

parts: dict[str, tuple[np.ndarray, tuple[float, float, float, float]]] = {}
paths: dict[str, str] = {}
"""What is drawn in one colour is a path, so that it is sharp at any size."""


def add(name, array, box): parts[name] = (array, box)


def lines(name, strokes, size, box, color=BLACK, seed=1, unit=12, taper=.8, warp=.5):
    drawn = ink(brush(strokes, size, box, unit, seed, taper), seed, warp)
    add(name, lay(sheet(drawn.shape), color, drawn), box)


def blot(name, areas, box, color, seed=1, unit=12, dots=None):
    solid = ink(fill(areas, box, unit), seed)
    art = lay(sheet(solid.shape), color, solid)
    if dots:
        ramp = np.linspace(.05, .5, solid.shape[0], dtype=np.float32)[:, None] * np.ones_like(solid)
        lay(art, dots, grain(solid.shape, ramp, seed, solid.size // 90, .8, 2.2) * solid * .8)
    add(name, art, box)
    return art


def features():
    """The parts of a face."""
    def draw(name, strokes, box, seed, warp, spots=()):
        drawn = np.maximum(brush(strokes, 1.2, box, FINE, seed, .7), fill([loop(*spot) for spot in spots], box, FINE))
        paths[name] = ''.join(path(ink(drawn, seed, warp, FINE / 12), box=box))
    for i, (name, nose) in enumerate(NOSES.items()): draw(f'nose-{name}', nose, (-10, -9.5, 10, 5), 60 + i, .8)
    for i, (name, mouth) in enumerate(MOUTHS.items()): draw(f'mouth-{name}', mouth, (-7.5, -4.5, 7.5, 5), 80 + i, .8)
    for i, (name, (strokes, spots)) in enumerate(EYES.items()): draw(f'eye-{name}', strokes, (-5.5, -6.5, 5.5, 5.5), 90 + i, .8, spots)


def draw_parts():
    for i, (letter, piece) in enumerate(PIECES.items()):
        inside = fill(areas(piece), BOX, 16)
        add(f'{letter}-wax', lay(sheet(inside.shape), PAPER, inside * (1 - crayon(inside.shape, 40 + i, .8))), BOX)
        paths[f'{letter}-line'] = ''.join(path(outline(piece, 10 + i, unit=FINE)))
    features()
    tear = curve([(0, -3), (1.8, .4), (1.6, 2.6), (0, 3.5), (-1.6, 2.6), (-1.8, .4), (0, -3)])
    drop = blot('tear', [tear], (-3, -4, 3, 5), PAPER, 14)
    lay(drop, BLACK, ink(brush([[tuple(p) for p in tear]], .8, (-3, -4, 3, 5), 12, 14, .9), 15, .4))

    lines('flames', [[(x, 6), (x + lean, 3), (x + lean * 1.6, 0)] for x, lean in ((-15, 1.6), (-7.6, 1), (0, -.3), (7.6, -1), (15, -1.6))], 3, (-19, -3, 19, 9), RED, 33)
    lens = lambda x: curve([(x - 5, -2.6), (x, -3), (x + 5, -2.4), (x + 4.2, 1.8), (x + .3, 3.4), (x - 4, 2), (x - 5, -2.6)])
    art = blot('shades', [lens(-5.3), lens(5.2), [(-11.5, -3), (11.5, -2.5), (11.5, -1.3), (-11.5, -1.6)]], (-13, -5, 13, 6), BLACK, 37)
    lay(art, PAPER, ink(brush([[(x - 2.2, -1), (x - .6, 1.3)] for x in (-5.3, 5.2)], .9, (-13, -5, 13, 6), 12), 38, .4))
    pot = [curve([(-15.6, 3), (-15.4, 9), (-12.5, 16), (-7.5, 18.6), (7.5, 18.6), (12.5, 16), (15.4, 9), (15.6, 3)]), curve([(-18.6, .4), (-18.8, 3.2), (0, 3.9), (18.8, 3.2), (18.6, .4), (0, -.3), (-18.6, .4)])]
    art = blot('pot', pot, (-21, -3, 21, 21), '#1f1c17', 39)
    lay(art, '#7b7872', ink(brush([[(-12, 6.2), (-11.4, 10.5), (-9.5, 14)], [(-17, 1.7), (-6, 1.9)]], 1.1, (-21, -3, 21, 21), 12, 41, .3), 40))
    # A brick house with a window, for whoever looks out.
    room, box = [(0, 0), (50, 0), (50, 50), (0, 50)], (0, 0, 50, 50)
    frame = [(10.6, 13), (39.6, 12.4), (39, 39), (11, 39.4)]
    bricks = [[(0, y), (50, y + .3)] for y in (6.5, 13, 19.5, 26, 32.5, 39, 45.5)] + [[(x + 5 * (row % 2), 6.5 * row), (x + 5 * (row % 2), 6.5 * row + 6.5)] for row in range(8) for x in range(-2, 52, 10)]
    outside = 1 - fill([frame], box, 11)
    art = lay(sheet(outside.shape), RED, fill([room], box, 11) * outside)
    lay(art, '#b8261a', ink(brush(bricks, .8, box, 11, 48, .9), 48, .4) * outside * .8)
    lay(art, BLACK, ink(brush([['!', *frame, frame[0]], ['!', (7.6, 40.6), (42.6, 40.2)]], 1.8, box, 11, 49), 49))
    add('window', art, box)
    def solid(name, fills, strokes, size, box, seed):
        art = sheet((round((box[3] - box[1]) * 12), round((box[2] - box[0]) * 12)))
        for area, color in fills: lay(art, color, fill([area], box, 12))
        add(name, lay(art, BLACK, ink(brush([[tuple(p) if not isinstance(p, str) else p for p in s] for s in strokes], size, box, 12, seed, .85), seed, .5)), box)
    palm = curve([(-9, -4.6), (-6.4, -5.4), (-3.4, -1), (2.6, -.8), (5, -5.4), (7.8, -5), (7.6, .6), (3.6, 4.6), (-3, 4.8), (-7.6, 1.4), (-9, -4.6)])
    solid('palm', [(palm, PAPER)], [palm, [(-7.4, -1.8), (-5, .6)]], 1.5, (-11, -8, 10, 10), 50)
    crown = [(-8, 1), (-9.4, -8), (-4, -4), (0, -11), (4.4, -4), (9.6, -8.4), (8, .6)]
    solid('crown', [(crown + [crown[0]], '#f5a50c')], [['!', *crown, crown[0]], [(-7.6, -1.6), (7.8, -2)]], 1.6, (-12, -14, 12, 4), 51)
    mouth = [(-6.6, -3.4), (6.8, -3.8), *curve([(6.8, -3.8), (5.6, 2.8), (.2, 6.4), (-5.2, 3), (-6.6, -3.4)])]
    solid('laugh', [(mouth, BLACK), (loop(.2, 3.6, 3.4, 2.1), RED), ([(-5.6, -3), (5.8, -3.3), (5.2, -1.2), (-5, -1)], PAPER)], [mouth], 1.2, (-9, -6, 9, 9), 52)
    solid('headphones', [(loop(-12.4, 1.4, 2.8, 4.6), RED), (loop(12.6, 1, 2.8, 4.6), RED)], [[(-12.6, -3), (-9.6, -10), (0, -13.4), (9.6, -10.4), (12.8, -3.4)], loop(-12.4, 1.4, 2.8, 4.6), loop(12.6, 1, 2.8, 4.6)], 1.7, (-17, -16, 17, 8), 54)
    lines('puffy', [[(-3.1, 2.2), (0, 3.6), (3, 2.1)]], 1.2, (-5, 0, 5, 6), RED, 55)
    lines('marks', [['!', (3.2, 0), (1.7, 12.5)], [(1.1, 17.6), (1.2, 17.7)], ['!', (10.6, -.3), (8.6, 12.4)], [(8, 17.5), (8.1, 17.6)]], 3.3, (-2, -3, 14, 21), RED, 47, 14, .75, .8)


def draw_modes():
    """The icons of the speeds: a bullet, a bolt and a stopwatch, on squares of 40 units."""
    box = (0, 0, 40, 40)
    tip = curve([(23.4, 9.4), (29, 6.4), (36, 5), (34.6, 12), (31.2, 17.4)]) + [(23.4, 9.4)]
    case = [(23, 9.8), (30.6, 17.2), (19, 29), (11.4, 21.4)]
    trails = [[(9, 26.6), (3.4, 32.4)], [(12.6, 30), (6, 36.8)], [(16.2, 33.4), (12.2, 37.4)]]
    bolt = [(23.6, 3), (8, 23), (18, 22.6), (14.6, 37.4), (32, 15.8), (21.6, 16.4), (23.6, 3)]
    dial, center = loop(20, 23, 13.4, 13.2, -1.4, 6.35), (20, 23)
    modes = {
        'bullet': ([(tip, RED), (case, PAPER)], [tip, ['!', *case, case[0]], *trails]),
        'blitz': ([(bolt, RED)], [['!', *bolt]]),
        'rapid': ([(dial, PAPER), ([center, *curve([(20, 11.4), (28.6, 14.6), (31.6, 23)]), center], RED)], [dial, ['!', center, (20, 13.4)], [center, (25.6, 23.2)], [(16, 3.4), (24.2, 3.2)], [(20, 4), (20, 9)], [(31, 9.4), (33.8, 12)]]),
    }
    for i, (name, (fills, strokes)) in enumerate(modes.items()): draw_icon(f'mode-{name}', fills, strokes, box, 80 + i)


def draw_icon(name, fills, strokes, box, seed, red=()):
    """One small icon. `red` are strokes in red, on top of the black ones."""
    art = sheet((480, 480))
    for area, color in fills: lay(art, color, fill([area], box, 12))
    lay(art, BLACK, ink(brush(strokes, 2.1, box, 12, seed, .85), seed, .5))
    if red: lay(art, RED, ink(brush(red, 3.4, box, 12, seed + 1, .85), seed + 1, .5))
    add(name, art, box)


def draw_variants():
    """The icons of the variants, on squares of 40 units."""
    box = (0, 0, 40, 40)
    head = loop(20, 12, 7, 6.8, -1.6, 6.35)
    body = [(16.4, 18), *curve([(16.4, 18), (14.6, 26), (9, 34.6)]), (31.4, 34.2), *curve([(31.4, 34.2), (25.6, 26), (23.8, 17.8)])]
    die = lambda x, y, r, tilt: [(x + r * math.cos(tilt + math.pi * (.25 + k / 2)) * 1.41, y + r * math.sin(tilt + math.pi * (.25 + k / 2)) * 1.41) for k in (0, 1, 2, 3, 0)]
    pips = lambda x, y, r, tilt, spots: [loop(x + (a * math.cos(tilt) - b * math.sin(tilt)) * r, y + (a * math.sin(tilt) + b * math.cos(tilt)) * r, r * .17) for a, b in spots]
    five, two = [(-.5, -.5), (.5, -.5), (0, 0), (-.5, .5), (.5, .5)], [(-.42, -.42), (.42, .42)]
    one, white, other = die(20, 20.4, 13, .14), die(14.4, 25, 9.4, -.2), die(27, 13.4, 8.6, .32)
    rook = [(8.6, 6), (13.6, 5.4), (14, 9.4), (17.6, 9.2), (17.8, 5.2), (22.6, 5.2), (22.8, 9.2), (26.6, 9.2), (26.8, 5.4), (31.6, 5.8), (30.4, 14.6), (27, 16.4), (28.2, 29), (32.6, 34.8), (7.8, 35), (12.2, 29.2), (13.2, 16.6), (9.8, 14.6), (8.6, 6)]
    hill = [(2.4, 34.8), *curve([(2.4, 34.8), (9.4, 31), (14.4, 22.6), (20, 19.4), (25.8, 22.8), (30.8, 31), (37.8, 34.6)])]
    flag = [(20.2, 4), *curve([(20.2, 4), (25, 6), (32.4, 5.2)]), (29.4, 9), (32, 13.2), *curve([(32, 13.2), (25.4, 13.6), (20.4, 12)]), (20.2, 4)]
    plus = lambda x, y: [[(x - 4.6, y + .3), (x + 4.8, y - .3)], [(x - .2, y - 4.8), (x + .3, y + 4.7)]]
    icons = {
        'standard': ([(body, PAPER), (head, PAPER)], [['!', *body, body[0]], head], []),
        'chess960': ([(one, PAPER)] + [(p, RED) for p in pips(20, 20.4, 13, .14, five)], [['!', *one]], []),
        'double960': ([(other, RED), (white, PAPER)] + [(p, PAPER) for p in pips(27, 13.4, 8.6, .32, two)] + [(p, RED) for p in pips(14.4, 25, 9.4, -.2, two)], [['!', *other], ['!', *white]], []),
        'nocastle': ([(rook, PAPER)], [['!', *rook]], [[(7, 8), (33.4, 33)], [(33, 7.4), (6.8, 33.4)]]),
        'hill': ([(hill + [(2.4, 34.8)], PAPER), (flag, RED)], [hill, [(2, 35), (38, 34.8)], [(20, 19.6), (20.2, 3.6)], flag], []),
        'checks': ([], [], plus(11, 11.4) + plus(28.6, 13.6) + plus(18.8, 29)),
    }
    for i, (name, (fills, strokes, red)) in enumerate(icons.items()): draw_icon(f'variant-{name}', fills, strokes, box, 120 + i * 2, red)


def pack(width=1600):
    """Puts the parts on one sheet, the tallest first."""
    for name, (art, box) in parts.items(): parts[name] = (cv2.resize(art, None, fx=.76, fy=.76, interpolation=cv2.INTER_AREA), box)
    places, x, y, row = {}, 0, 0, 0
    order = sorted(parts, key=lambda n: -parts[n][0].shape[0])
    for name in order:
        h, w = parts[name][0].shape[:2]
        if x + w > width: x, y, row = 0, y + row + 4, 0
        places[name] = (x, y, w, h)
        x, row = x + w + 4, max(row, h)
    out = np.zeros((y + row, width, 4), np.float32)
    for name, (x, y, w, h) in places.items(): out[y:y + h, x:x + w] = parts[name][0]
    ART.mkdir(exist_ok=True)
    picture(out).save(ART / 'parts.webp', quality=82, method=6, alpha_quality=60)
    data = {
        'size': [out.shape[1], out.shape[0]],
        'parts': {name: [*places[name], *(round(v, 2) for v in parts[name][1])] for name in sorted(parts)},
        'paths': paths,
        'pieces': [{'shape': path(fill(areas(p), BOX, FINE))[0], 'colour': [[path(side, .05, least=.06) for side in coloured(p, 200 + 20 * i + 2 * k, FINE)] for k in range(TIMES)], 'face': p['face']} for i, p in enumerate(PIECES[letter] for letter in 'PRBQKN')],
    }
    (ART / 'parts.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    print('parts', out.shape, (ART / 'parts.webp').stat().st_size // 1024, 'KB')


# Buttons, cards and icons

def draw_blocks():
    """What is behind buttons, cards and fields: a flat colour with one ink line around it. Each is drawn three times, so that it can move."""
    n, near, far, turn = 288, 13, 275, 40
    for take in range(3):
        jitter = np.random.default_rng(60 + take)
        def at(x, y): dx, dy = jitter.uniform(-2.6, 2.6, 2); return f'{x + dx:.1f} {y + dy:.1f}'
        d = (f'M{at(near + turn, near)}L{at(144, near)}L{at(far - turn, near)}Q{at(far, near)} {at(far, near + turn)}L{at(far, 144)}L{at(far, far - turn)}'
             f'Q{at(far, far)} {at(far - turn, far)}L{at(144, far)}L{at(near + turn, far)}Q{at(near, far)} {at(near, far - turn)}L{at(near, 144)}L{at(near, near + turn)}Q{at(near, near)}')
        d += ' ' + d[1:d.index('L')] + 'z'
        def draw(style): return raster(f'<svg xmlns="http://www.w3.org/2000/svg" width="{n}" height="{n}"><path d="{d}" stroke-linejoin="round" {style}/></svg>')
        inside, line = draw(''), ink(draw('fill="none" stroke="#000" stroke-width="6.9"'), 52 + take, .9)
        for name, color in (('paper', PAPER), ('yellow', '#ffcb2e'), ('red', RED), ('black', '#25211b')):
            art = lay(lay(sheet((n, n)), color, inside), BLACK, line)
            picture(art).save(ART / f'{name}-{take + 1}.webp', quality=88, method=6)


def draw_lessons():
    """The pictures in the rules. Each has the boards of one team next to each other on the table, as it plays from below, with a hand under each.
    There is table on every side, so that no arrow is cut off and the edges of the boards are clear."""
    cell, gap, hand, side, apart, pad, scale = 22, 16, 27, 88, 2, 8, 4
    left = [i * (side + gap) for i in range(3)]
    def piece(name, x, y, faint=1):
        inner = (ROOT / f'public/piece/cburnett/{name}.svg').read_text()
        inner = inner[inner.index('<svg'):]
        return f'<g opacity="{faint}" transform="translate({x} {y}) scale({cell / 45})">{inner[inner.index(">") + 1:inner.rindex("</svg>")]}</g>'
    def on(board, name, file, rank): return piece(name, left[board] + file * cell, rank * cell)
    def held(board, name, at=0, faint=1): return piece(name, left[board] + 2 + at * cell, side + apart + 2.5, faint)
    kings = [on(i, a, 3, 0) + on(i, b, 3, 3) for i, (a, b) in enumerate([('bK', 'wK'), ('wK', 'bK'), ('bK', 'wK')])]
    taken = lambda x: [[(x, 68), (x + .6, 58), (x, 47)], ['!', (x - 5, 53), (x, 45.6), (x + 5.6, 53)]]
    lessons = {
        # What you take goes to your partner.
        'pair-1': (2, on(0, 'wR', 1, 3) + on(0, 'bN', 1, 1) + on(0, 'bP', 2, 0) + on(0, 'wP', 2, 2) + on(1, 'wP', 2, 0) + on(1, 'wP', 0, 1) + on(1, 'bP', 0, 2) + kings[0] + on(1, 'wK', 1, 0) + on(1, 'bK', 3, 3) + held(1, 'bN'),
                   [*taken(33), [(46, 33), (84, 38), (97, 66), (111, 90)], ['!', (101, 86), (112, 92), (114.6, 80)]]),
        # Your partner drops it.
        'pair-2': (2, on(0, 'wR', 1, 1) + on(0, 'bP', 2, 0) + on(0, 'wP', 2, 2) + on(1, 'wP', 2, 0) + on(1, 'wP', 0, 1) + on(1, 'bP', 0, 2) + kings[0] + on(1, 'wK', 1, 0) + on(1, 'bK', 3, 3) + on(1, 'bN', 2, 2) + held(1, 'bN', 0, .35),
                   [[(127, 95), (140, 88), (149, 70)], ['!', (139, 74), (150, 68), (153.6, 79)]]),
        # With three boards, what the outer ones take goes to the middle.
        'team-1': (3, on(0, 'wR', 1, 3) + on(0, 'bN', 1, 1) + on(0, 'bP', 2, 0) + on(0, 'wP', 2, 2) + on(1, 'bP', 1, 2) + on(1, 'wP', 2, 1) + on(2, 'wR', 1, 3) + on(2, 'bP', 1, 1) + on(2, 'wP', 2, 2) + on(2, 'bP', 2, 0) + ''.join(kings) + held(1, 'bN') + held(1, 'bP', 1),
                    [*taken(33), *taken(241), [(46, 33), (84, 38), (97, 66), (111, 90)], ['!', (101, 86), (112, 92), (114.6, 80)], [(228, 34), (207, 42), (199, 84), (180, 104), (154, 107)], ['!', (161, 99), (152, 107), (162, 113)]]),
        # What the middle takes goes to both outer hands.
        'team-2': (3, on(0, 'wP', 1, 2) + on(0, 'bP', 2, 1) + on(1, 'bQ', 1, 3) + on(1, 'wB', 1, 1) + on(1, 'wP', 2, 0) + on(1, 'bP', 2, 2) + on(2, 'wP', 1, 2) + on(2, 'bP', 2, 1) + ''.join(kings) + held(0, 'wB') + held(2, 'wB'),
                    [*taken(137), [(124, 32), (103, 41), (95, 84), (72, 103), (28, 107)], ['!', (35, 98.6), (26, 107), (36.4, 113)], [(150, 32), (188, 38), (201, 66), (215, 91)], ['!', (205, 87), (216, 93), (218.6, 81)]]),
        # One of them drops it, and it leaves the other's hand too.
        'team-3': (3, on(0, 'wP', 1, 2) + on(0, 'bP', 2, 1) + on(1, 'bQ', 1, 1) + on(1, 'wP', 2, 0) + on(1, 'bP', 2, 2) + on(2, 'wP', 1, 2) + on(2, 'bP', 2, 1) + on(2, 'wB', 0, 1) + ''.join(kings) + held(0, 'wB', 0, .35) + held(2, 'wB', 0, .35),
                    [[(213, 95), (208, 74), (216, 48)], ['!', (209, 53), (217, 45), (222.4, 55)], [(5, 96), (14, 106), (23, 116)], [(23, 96), (14, 106), (5, 116)]]),
    }
    for n, (name, (boards, pieces, strokes)) in enumerate(lessons.items()):
        width, height = side * boards + gap * (boards - 1), side + apart + hand
        box = (-pad, -pad, width + pad, height + pad)
        table = f'<rect x="{-pad}" y="{-pad}" width="{width + 2 * pad}" height="{height + 2 * pad}" rx="5" fill="#ffcb2e"/>'
        squares = ''.join(f'<rect x="{x}" width="{side}" height="{side}" fill="#fffdf6"/>' + ''.join(f'<rect x="{x + f * cell}" y="{r * cell}" width="{cell}" height="{cell}" fill="#f5a50c"/>' for f in range(4) for r in range(4) if (f + r) % 2) for x in left[:boards])
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{(width + 2 * pad) * scale}" height="{(height + 2 * pad) * scale}" viewBox="{-pad} {-pad} {width + 2 * pad} {height + 2 * pad}">{table}{squares}{pieces}</svg>'
        base = np.asarray(Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode()))).convert('RGBA'), np.float32) / 255
        drawn = ink(brush(strokes, 3, box, scale, 91 + n, .8), 91 + n, .5)
        picture(lay(base, RED, drawn)).save(PUBLIC / f'{name}.webp', quality=88, method=6)
        print(name, (width + 2 * pad) * scale, (height + 2 * pad) * scale)


def raster(svg):
    png = cairosvg.svg2png(bytestring=svg.encode())
    return np.asarray(Image.open(io.BytesIO(png)).convert('RGBA'), np.float32)[..., 3] / 255


def draw_icons():
    icons = list(json.loads((ROOT / 'art/icons.json').read_text()).items())
    cell, across = 96, 8
    out = np.zeros((cell * math.ceil(len(icons) / across), cell * across), np.float32)
    for i, (name, d) in enumerate(icons):
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{cell}" height="{cell}" viewBox="-1 -1 26 26"><path d="{d}" fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        row, column = divmod(i, across)
        out[row * cell:(row + 1) * cell, column * cell:(column + 1) * cell] = ink(np.pad(raster(svg), 200), 70 + i, 1)[200:-200, 200:-200]
    picture(lay(sheet(out.shape), '#000000', out)).save(ART / 'icons.webp', quality=80, method=6)


# The heading font: Archivo, printed. Its spacing and kerning stay as they are.

def make_font():
    font = TTFont(ROOT / 'node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2')
    font = instantiateVariableFont(font, {'wght': 860, 'wdth': 100})
    glyphs, table = font.getGlyphSet(), font['glyf']
    em = font['head'].unitsPerEm
    scale = .34 * 1000 / em
    names = font.getBestCmap()
    # The letters in headings. Any other keeps the shape it has in Archivo.
    for i, name in enumerate(dict.fromkeys(names[c] for c in [*range(0x21, 0x7f), 0x2019, 0x2013, 0xbd] if c in names)):
        pen = DecomposingRecordingPen(glyphs)
        glyphs[name].draw(pen)
        if not pen.value: continue
        d = ''
        for command, points in pen.value:
            flat = [f'{x:.1f} {y:.1f}' for x, y in points if (x, y) is not None]
            if command == 'moveTo': d += 'M' + flat[0]
            elif command == 'lineTo': d += 'L' + flat[0]
            elif command == 'qCurveTo':
                for k in range(len(points) - 1):
                    end = points[-1] if k == len(points) - 2 else ((points[k][0] + points[k + 1][0]) / 2, (points[k][1] + points[k + 1][1]) / 2)
                    d += f'Q{points[k][0]} {points[k][1]} {end[0]} {end[1]}'
            elif command == 'curveTo': d += 'C' + ' '.join(flat)
            else: d += 'z'
        width, height, base = 1400 * em / 1000, 1500 * em / 1000, 1080 * em / 1000
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="{width * scale:.0f}" height="{height * scale:.0f}"><path transform="scale({scale}) translate(100 {base}) scale(1 -1)" d="{d}"/></svg>'
        solid = ink(raster(svg), 200 + i, .55)
        big = cv2.resize(solid, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)
        found, _ = cv2.findContours((big > .5).astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        out = TTGlyphPen(None)
        for contour in found:
            if cv2.contourArea(contour) < 60: continue
            contour = cv2.approxPolyDP(contour, 1.05, True)[:, 0, :] / 3 / scale
            points = [(round(x - 100), round(base - y)) for x, y in contour]
            if len(points) < 3: continue
            out.moveTo(points[0])
            for p in points[1:]: out.lineTo(p)
            out.closePath()
        table[name] = out.glyph()
        advance, _ = font['hmtx'][name]
        table[name].recalcBounds(table)
        font['hmtx'][name] = (advance, getattr(table[name], 'xMin', 0))
    for record in font['name'].names:
        if record.nameID in (1, 3, 4, 6, 16): record.string = 'BughausInk' if record.nameID == 6 else 'Bughaus Ink'
    for tag in ('gasp', 'prep', 'fpgm', 'cvt ', 'STAT', 'HVAR', 'MVAR'):
        if tag in font: del font[tag]
    font.flavor = 'woff2'
    font.save(ART / 'ink.woff2')
    print('font', (ART / 'ink.woff2').stat().st_size // 1024, 'KB')


def draw_marks():
    """The outlines of the two exclamation marks in the logo, in ink like the letters. They are paths, because the effects draw the same marks stroke by stroke."""
    source = (ROOT / 'src/client/logo.ts').read_text()
    at = lambda key: re.search(rf"{key}: (\[.*?\](?=[,}} ]+(?:dots|ink|\}})))", source).group(1)
    bars, dots = json.loads(at('bars').replace("'", '"')), json.loads(at('dots'))
    weight, radius = (float(re.search(rf'{key}: ([\d.]+)', source).group(1)) for key in ('weight', 'dot'))
    pad, scale = 12, 2.4
    def trace(shape, seed):
        solid = ink(raster(f'<svg xmlns="http://www.w3.org/2000/svg" width="{round((62 + 2 * pad) * scale)}" height="{round((94 + 2 * pad) * scale)}" viewBox="{-pad} {-pad} {62 + 2 * pad} {94 + 2 * pad}">{shape}</svg>'), seed, 1.1)
        solid = cv2.resize(solid, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)
        found, _ = cv2.findContours((solid > .5).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        contour = cv2.approxPolyDP(max(found, key=cv2.contourArea), 1.4, True)[:, 0, :] / 3 / scale - pad
        return 'M' + 'L'.join(f'{x:.1f} {y:.1f}' for x, y in contour) + 'Z'
    drawn = [trace(f'<path d="{bar}" fill="none" stroke="#000" stroke-width="{weight}" stroke-linecap="round"/>', 301 + i) for i, bar in enumerate(bars)], [trace(f'<circle cx="{x}" cy="{y}" r="{radius}"/>', 311 + i) for i, (x, y) in enumerate(dots)]
    text = source[:source.index('/** The same shapes')] if '/** The same shapes' in source else source.rstrip() + '\n\n'
    (ROOT / 'src/client/logo.ts').write_text(text + "/** The same shapes as they are drawn with the pen. art/make.py makes these. */\nexport const INKED = " + '{ ' + ', '.join(f'{key}: [' + ', '.join(f"'{path}'" for path in paths) + ']' for key, paths in zip(('bars', 'dots'), drawn)) + ' }\n')


def draw_app_icon():
    """The knight, red and white, on a yellow tile."""
    piece = PIECES['N']
    x, y, k = piece['face']
    inside = fill(areas(piece), BOX)
    art = lay(sheet(inside.shape), PAPER, inside)
    lay(art, RED, coloured(piece, 300)[1] * crayon(inside.shape, 42))
    lay(art, BLACK, outline(piece, 11, 1.7))
    at = lambda strokes, dx, dy, z: [['!'] * (s[0] == '!') + [(x + (dx + a * z) * k, y + (dy + b * z) * k) for a, b in (s[1:] if s[0] == '!' else s)] for s in strokes]
    lay(art, BLACK, ink(brush(at(EYES['ring'][0], 0, -2, 1.7) + at(MOUTHS['smile'], -9.5, 10.5, 1), 1.5, BOX, seed=3), 5, .6))
    lay(art, BLACK, ink(fill([loop(x + (dx + .6) * k, y + (dy + .5) * k, 1.3) for dx, dy in ((0, -2),)], BOX), 6, .4))
    horse, side = picture(art), 512
    tile = Image.new('RGBA', (side, side), '#ffcb2e')
    tile.alpha_composite(horse.resize((506, 495), Image.LANCZOS), (4, 6))
    for size in (64, 180, 512):
        out = tile.copy()
        if size == 64: out.putalpha(Image.fromarray((raster(f'<svg xmlns="http://www.w3.org/2000/svg" width="{side}" height="{side}"><rect width="{side}" height="{side}" rx="112"/></svg>') * 255).astype(np.uint8)))
        out.resize((size, size), Image.LANCZOS).save(PUBLIC / f'icon-{size}.png', optimize=True)


if __name__ == '__main__':
    steps = {'parts': lambda: (draw_parts(), draw_modes(), draw_variants(), pack()), 'blocks': draw_blocks, 'lessons': draw_lessons, 'icons': draw_icons, 'marks': draw_marks, 'font': make_font, 'app': draw_app_icon}
    for step in sys.argv[1:] or steps: steps[step]()
