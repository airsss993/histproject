"""Карты плотности для предметов из точек (src/pages/public/particles.ts): public/atlas/relic-*.webp.

    python3 scripts/relics.py ПАПКА_С_PNG

В папке - <имя>.png: предмет в серых тонах на чёрном фоне. Карта России строится из russia-regions.geojson.
В каждом webp три кадра рядом: плотность для тёмной темы (свет), для светлой (тень) и глубина.
Нужны numpy, scipy, pillow.
"""
import json, math, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

PUBLIC = Path(__file__).resolve().parent.parent / 'public'
SIDE = 512


def save(name, dark, light, depth):
    sheet = np.concatenate([dark, light, depth], axis=1)
    out = PUBLIC / 'atlas' / f'relic-{name}.webp'
    Image.fromarray((np.clip(sheet, 0, 1) * 255).astype('uint8')).save(out, quality=78, method=6)
    print(out.name, sheet.shape, out.stat().st_size // 1024, 'KB')


def volume(mask):
    """Глубина от силуэта: в середине предмет толще, к краю сходит на нет."""
    d = nd.distance_transform_edt(np.pad(mask, 1))[1:-1, 1:-1]
    d = np.minimum(d / (0.16 * SIDE), 1)
    return nd.gaussian_filter(np.sqrt(1 - (1 - d) ** 2), 4) * mask


def relic(path):
    im = Image.open(path).convert('L')
    lum = np.asarray(im, float) / 255
    ys, xs = np.where(nd.binary_opening(lum > 0.08, iterations=2))
    im = im.crop((max(xs.min() - 6, 0), max(ys.min() - 6, 0), min(xs.max() + 6, im.width), min(ys.max() + 6, im.height)))
    im.thumbnail((SIDE, SIDE), Image.LANCZOS)
    lum = np.asarray(im, float) / 255
    mask = nd.binary_fill_holes(nd.binary_closing(np.pad(lum > 0.05, 8), iterations=2))[8:-8, 8:-8]
    # Местный контраст: гравировка и швы видны и на светлых, и на тёмных местах.
    mean = nd.gaussian_filter(lum, 10)
    detail = np.clip((lum - mean) * 2.2, -0.4, 0.6)
    dark = np.clip(lum * 1.15 + detail, 0, 1) ** 1.35 * (lum > 0.05)
    edge = mask & ~nd.binary_erosion(mask, iterations=2)
    light = (np.clip(0.74 - lum * 1.05 - detail, 0.02, 1) ** 1.25 + 0.55 * edge) * mask
    save(path.stem, dark, light, np.clip(volume(mask) * 0.86 + lum * 0.14 * mask, 0, 1))


# Равновеликая коническая проекция; те же числа в particles.ts (project).
P1, P2, LAT0, LNG0 = (math.radians(v) for v in (52, 64, 60, 100))
N = (math.sin(P1) + math.sin(P2)) / 2
C = math.cos(P1) ** 2 + 2 * N * math.sin(P1)
RHO0 = math.sqrt(C - 2 * N * math.sin(LAT0)) / N


def project(lng, lat):
    rho = math.sqrt(C - 2 * N * math.sin(math.radians(lat))) / N
    t = N * (math.radians(lng + 360 if lng < -30 else lng) - LNG0)
    return rho * math.sin(t), RHO0 - rho * math.cos(t)


def russia():
    fc = json.loads((PUBLIC / 'russia-regions.geojson').read_text())
    polys = [p for f in fc['features'] for p in ([f['geometry']['coordinates']] if f['geometry']['type'] == 'Polygon' else f['geometry']['coordinates'])]
    polys = [[[project(*c[:2]) for c in ring] for ring in p] for p in polys]
    pts = np.array([c for p in polys for c in p[0]])
    x0, y0, x1, y1 = *pts.min(0), *pts.max(0)
    k, big = SIDE * 1.5 / (x1 - x0), 3
    print(f'MAP = {{ x0: {x0:.5f}, x1: {x1:.5f}, y0: {y0:.5f}, y1: {y1:.5f} }}')
    size = (round((x1 - x0) * k), round((y1 - y0) * k))
    fill, line = (Image.new('L', (size[0] * big, size[1] * big)) for _ in range(2))
    for p in polys:
        rings = [[((x - x0) * k * big, (y1 - y) * k * big) for x, y in r] for r in p]
        ImageDraw.Draw(fill).polygon(rings[0], fill=255)
        ImageDraw.Draw(line).line(rings[0], fill=255, width=3)
    mask = nd.binary_closing(np.pad(np.asarray(fill) > 0, 9), iterations=5)[9:-9, 9:-9]
    border = mask & ~nd.binary_erosion(mask, iterations=5)
    down = lambda a: np.asarray(Image.fromarray((a * 255).astype('uint8')).resize(size, Image.BOX), float) / 255
    tone = np.clip(down(mask * 1.0) * 0.1 + down(np.asarray(line) / 255) * 0.35 + down(border * 1.0) * 1.1, 0, 1)
    save('russia', tone, tone, down(mask * 1.0) * 0.5)


for png in sorted(Path(sys.argv[1]).glob('*.png')):
    relic(png)
russia()
