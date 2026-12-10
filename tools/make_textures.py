"""Generates public/textures/sky.jpg (8192 x 4096 equirectangular sky) and the main-menu text images
public/ui/title.png, public/ui/press.png.  Run:  python tools/make_textures.py

Sky: everything is computed from the 3D direction of each pixel on the sphere, never from (u, v), so the
left and right edges meet without a seam and nothing pinches at the poles.
  - nebula: fractal value noise in 3D, coloured blue / purple / yellow by two more noise fields
  - a Milky-Way-like band along one great circle, with dark dust lanes
  - stars: many faint ones (denser in the band), a few thousand bright ones with a soft halo
  - distant galaxies: small spiral / elliptical sprites, yellow cores and blue arms
A star or galaxy at latitude phi is stretched by 1 / cos(phi) horizontally, because the equirectangular
map squeezes the sphere there; on the sky sphere it is round again.

Menu text: drawn with the Vipnagorgialla font from fonts/ (not shipped with the game: its desktop licence
does not allow embedding it in a website or game, but does allow fixed artwork made with it).
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 8192, 4096
rng = np.random.default_rng(405)

# ---- 3D value noise -------------------------------------------------------------------------------
PERM = np.tile(rng.permutation(256), 2)
VALS = rng.random(256).astype(np.float32)


def vnoise(x, y, z):
    xi, yi, zi = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64), np.floor(z).astype(np.int64)
    xf, yf, zf = x - xi, y - yi, z - zi
    u, v, w = (t * t * (3 - 2 * t) for t in (xf, yf, zf))
    h = lambda i, j, k: VALS[PERM[PERM[PERM[i & 255] + (j & 255)] + (k & 255)]]
    lerp = lambda a, b, t: a + (b - a) * t
    x0 = lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), u), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v)
    x1 = lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v)
    return lerp(x0, x1, w)


def fbm(d, freq, octaves, seed):
    off = np.random.default_rng(seed).random((octaves, 3)) * 100
    total, amp, norm = 0, 1.0, 0
    for o in range(octaves):
        p = d * freq * 2 ** o + off[o]
        total = total + amp * vnoise(p[..., 0], p[..., 1], p[..., 2])
        norm += amp
        amp *= 0.5
    return total / norm                                          # ≈ 0.5 mean, rarely outside 0.2 … 0.8


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def directions(w, h):
    lon = (np.arange(w) + 0.5) / w * 2 * np.pi
    lat = np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi
    lon, lat = np.meshgrid(lon, lat)
    return np.stack([np.cos(lat) * np.cos(lon), np.sin(lat), np.cos(lat) * np.sin(lon)], -1).astype(np.float32)


BAND_N = np.array([0.35, 0.85, -0.4]); BAND_N /= np.linalg.norm(BAND_N)   # normal of the band's great circle


def band(d):
    return np.exp(-((d @ BAND_N) / 0.2) ** 2)


# ---- nebula + band: smooth, so computed at 1/4 resolution and scaled up ----------------------------
def background():
    w, h, pad = W // 4, H // 4, 8
    d = directions(w, h)
    density = smoothstep(0.42, 0.78, fbm(d, 1.6, 7, 1)) ** 1.6
    wisps = smoothstep(0.5, 0.75, fbm(d, 5.0, 5, 2))             # finer filaments inside the clouds
    hue1, hue2 = smoothstep(0.35, 0.65, fbm(d, 0.9, 4, 3)), smoothstep(0.55, 0.72, fbm(d, 1.3, 4, 4))
    blue, purple, yellow = np.array([0.10, 0.20, 0.55]), np.array([0.38, 0.12, 0.52]), np.array([0.60, 0.45, 0.16])
    col = blue + (purple - blue) * hue1[..., None]
    col = col + (yellow - col) * hue2[..., None]
    neb = col * (density * (0.55 + 0.45 * wisps))[..., None] * 0.55

    b = band(d)
    ridges = 1 - np.abs(2 * fbm(d, 3.5, 6, 5) - 1)               # ridged noise: thin, branching dust lanes
    dust = 1 - 0.8 * smoothstep(0.82, 0.97, ridges) * b
    glow = b * (0.5 + 0.5 * fbm(d, 3.0, 5, 6)) * 0.8
    bandcol = np.array([0.14, 0.16, 0.32]) + (np.array([0.34, 0.28, 0.18]) - np.array([0.14, 0.16, 0.32])) * (b ** 3)[..., None]
    img = (neb + glow[..., None] * bandcol) * dust[..., None] + np.array([0.006, 0.008, 0.016])

    img = np.concatenate([img[:, -pad:], img, img[:, :pad]], 1)  # wrap before scaling: no seam at u = 0 / 1
    out = np.stack([np.asarray(Image.fromarray(img[..., c].astype(np.float32), 'F')
                               .resize(((w + 2 * pad) * 4, H), Image.BICUBIC)) for c in range(3)], -1)
    return out[:, pad * 4: pad * 4 + W].copy()


# ---- stars ------------------------------------------------------------------------------------------
STAR_COLS = np.array([[0.70, 0.80, 1.0], [0.85, 0.90, 1.0], [1.0, 1.0, 1.0], [1.0, 0.92, 0.75], [1.0, 0.78, 0.55]])


def random_dirs(n):
    z = rng.uniform(-1, 1, n); a = rng.uniform(0, 2 * np.pi, n); r = np.sqrt(1 - z * z)
    return np.stack([r * np.cos(a), z, r * np.sin(a)], -1)


def to_pixel(d):
    lon = np.mod(np.arctan2(d[:, 2], d[:, 0]), 2 * np.pi)
    lat = np.arcsin(np.clip(d[:, 1], -1, 1))
    return lon / (2 * np.pi) * W - 0.5, (np.pi / 2 - lat) / np.pi * H - 0.5, lat


def faint_stars(img):
    d = random_dirs(900_000)
    d = d[rng.random(len(d)) < 0.3 + 0.7 * band(d)]              # denser along the band
    x, y, _ = to_pixel(d)
    bright = (0.04 + 0.5 * rng.random(len(d)) ** 7)[:, None] * STAR_COLS[rng.integers(0, 5, len(d))]
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    flat = img.reshape(-1, 3)
    for dx, dy, wgt in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)), (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
        idx = np.clip(y0 + dy, 0, H - 1) * W + np.mod(x0 + dx, W)   # bilinear splat, wraps horizontally
        np.add.at(flat, idx, bright * wgt)


def stamp(img, sprite, cx, cy, lat):
    """Adds an (h, w, 3) sprite centred at pixel (cx, cy), stretched by 1 / cos(lat) across."""
    sh, sw = sprite.shape[:2]
    nw = max(1, int(round(sw / max(np.cos(lat), 0.12))))
    if nw != sw:
        sprite = np.stack([np.asarray(Image.fromarray(sprite[..., c], 'F').resize((nw, sh), Image.BILINEAR))
                           for c in range(3)], -1)
    ys = np.arange(sh) + int(round(cy - sh / 2)); xs = np.mod(np.arange(nw) + int(round(cx - nw / 2)), W)
    ok = (ys >= 0) & (ys < H)
    img[np.ix_(ys[ok], xs)] += sprite[ok]


def bright_stars(img):
    d = random_dirs(4000)
    x, y, lat = to_pixel(d)
    for i in range(len(d)):
        size = 0.8 + 2.5 * rng.random() ** 4                     # core sigma in pixels
        r = int(size * 7) + 2
        g = np.arange(-r, r + 1, dtype=np.float32)
        rr = g[None, :] ** 2 + g[:, None] ** 2
        prof = 0.9 * np.exp(-rr / (2 * size ** 2)) + 0.06 * np.exp(-np.sqrt(rr) / (size * 2.2))
        stamp(img, (prof[..., None] * STAR_COLS[rng.integers(0, 5)]).astype(np.float32), x[i], y[i], lat[i])


def galaxy(size):
    g = np.linspace(-1, 1, size, dtype=np.float32)
    X, Y = np.meshgrid(g, g)
    a, tilt = rng.uniform(0, np.pi), rng.uniform(0.25, 1.0)      # orientation and how face-on it is
    xr, yr = X * np.cos(a) + Y * np.sin(a), (-X * np.sin(a) + Y * np.cos(a)) / tilt
    r, th = np.hypot(xr, yr), np.arctan2(yr, xr)
    clumps = np.asarray(Image.fromarray(rng.random((12, 12)).astype(np.float32), 'F').resize((size, size), Image.BICUBIC))
    if rng.random() < 0.7:                                       # spiral: two logarithmic arms
        arms = (0.5 + 0.5 * np.cos(2 * (th - 3.2 * np.log(r + 0.05)))) ** 3 * (0.6 + 0.8 * clumps)
        disk = np.exp(-r / 0.22) * (0.25 + 0.75 * arms)
    else:                                                        # elliptical: smooth falloff
        disk = np.exp(-(r / 0.3) ** 1.2) * 0.8
    core = np.exp(-(r / 0.06) ** 2)
    warm = np.clip(1 - r / 0.35, 0, 1)[..., None]
    col = np.array([0.55, 0.70, 1.0]) * (1 - warm) + np.array([1.0, 0.85, 0.55]) * warm
    out = (disk + 1.2 * core)[..., None] * col * smoothstep(1.0, 0.8, np.hypot(X, Y))[..., None]
    return (out * rng.uniform(0.7, 1.3)).astype(np.float32)


def galaxies(img):
    for _ in range(18):
        lat = np.arcsin(rng.uniform(-0.8, 0.8)); lon = rng.uniform(0, 2 * np.pi)
        size = int(rng.choice([80, 120, 180, 260, 380], p=[0.3, 0.3, 0.2, 0.12, 0.08]))
        stamp(img, galaxy(size), lon / (2 * np.pi) * W, (np.pi / 2 - lat) / np.pi * H, lat)


def make_sky():
    img = background().astype(np.float32)
    faint_stars(img); bright_stars(img); galaxies(img)
    img = img / (1 + img * 0.35)                                 # soft shoulder: bright cores don't clip hard
    out = ROOT / 'public/textures/sky.jpg'
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)).save(out, quality=90, subsampling=0)
    print(out, out.stat().st_size // 1024, 'KiB')


# ---- menu text --------------------------------------------------------------------------------------
def text_image(text, font_file, px, tracking, name):
    font = ImageFont.truetype(str(ROOT / 'fonts/vipnagorgialla' / font_file), px)
    widths = [font.getlength(ch) for ch in text]
    w = int(sum(widths) + tracking * px * (len(text) - 1)) + 2 * px   # room for the italic overhang
    im = Image.new('RGBA', (w, int(px * 1.6)), (0, 0, 0, 0))
    draw, x = ImageDraw.Draw(im), px
    for ch, cw in zip(text, widths):
        draw.text((x, px * 0.3), ch, font=font, fill=(255, 255, 255, 255))
        x += cw + tracking * px
    im = im.crop(im.getbbox())
    (ROOT / 'public/ui').mkdir(exist_ok=True)
    im.save(ROOT / 'public/ui' / name)
    print(name, im.size)


if __name__ == '__main__':
    text_image('SPACE RACER', 'Vipnagorgialla Bd It.otf', 220, 0.06, 'title.png')
    text_image('PRESS ANYTHING TO LAUNCH', 'Vipnagorgialla Rg.otf', 64, 0.12, 'press.png')
    make_sky()
