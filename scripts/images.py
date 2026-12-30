#!/usr/bin/env python3
"""Full Duplex image pipeline (needs Pillow: pip install pillow).

Approved by Sam on 9 Nov 2026. Sources live in src/img/ (originals from the approved previews).
  python3 scripts/images.py          -> responsive WebP/JPEG in assets/img/ and PNG icons in assets/
build.py calls og_card() for the per-page 1200x630 share cards in assets/og/ when Pillow is installed.
Outputs are only rewritten when their bytes change, so rebuilding does not create noisy diffs.
"""
import io, math, pathlib, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'src' / 'img'
IMG = ROOT / 'assets' / 'img'
FONTS = ROOT / 'assets' / 'fonts'
CYAN, WHITE, BG = (94, 200, 255), (255, 255, 255), (7, 11, 20)

def save(im, path, fmt, **kw):
    buf = io.BytesIO(); im.save(buf, fmt, **kw); data = buf.getvalue()
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data); return True
    return False

def fit(im, w, h, cy=.5, cx=.5):
    """Scale to cover w x h, then crop around (cx, cy) as fractions."""
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x = round((im.width - w) * cx); y = round((im.height - h) * cy)
    return im.crop((x, y, x + w, y + h))

# ------------------------------------------------------------------ logo mark (same geometry as assets/favicon.svg)
def draw_mark(size, bg=True, rounded=True, pad=0.0):
    k = 8; S = size * k; im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    u = S / 64
    if bg:
        if rounded: d.rounded_rectangle((0, 0, S - 1, S - 1), radius=14 * u, fill=BG + (255,))
        else: d.rectangle((0, 0, S, S), fill=BG + (255,))
    sc = 1 - pad * 2; off = pad * S
    P = lambda x, y: (off + x * u * sc, off + y * u * sc)
    cx, cy = P(32, 32); r = 19 * u * sc; w = 7.5 * u * sc
    for a0, a1, col in ((165.3, 310.6, CYAN), (345.3, 490.6, WHITE)):
        R = r + w / 2; d.arc((cx - R, cy - R, cx + R, cy + R), a0, a1, fill=col + (255,), width=round(w))
        for a in (a0, a1):  # round caps (stroke centre on radius r)
            rr = r; x = cx + rr * math.cos(math.radians(a)); y = cy + rr * math.sin(math.radians(a))
            d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=col + (255,))
    dr = 5.5 * u * sc; d.ellipse((cx - dr, cy - dr, cx + dr, cy + dr), fill=CYAN + (255,))
    return im.resize((size, size), Image.LANCZOS)

# ------------------------------------------------------------------ OG cards
# Landing-page share cards (approved by Sam, 30 Dec 2026). 1200x630, logo A and the page title and
# key facts on the left, the landing page 3D scene on the right. The scene is a pre-rendered still
# (src/img/og-landing-scene.jpg), so builds and GitHub Actions only need Pillow.
# New cards are written to assets/og/v2/ and share/<slug>/card-v2.jpg; the old files stay in place.
OG_DESIGN = 'landing-v2'
OG_V2_DIR = 'v2'
SHARE_CARD = 'card-v2.jpg'
W, H, S = 1200, 630, 2
TEXT, MUTED = (232, 238, 247), (159, 176, 195)
_scene = None
REPORT = {}  # file name -> layout details, for checking cards after a build

def font(name, size, scale=S): return ImageFont.truetype(str(FONTS / name), round(size * scale))
def hexrgb(h): h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def scene():
    global _scene
    if _scene is None:
        _scene = Image.open(SRC / 'og-landing-scene.jpg').convert('RGB').resize((W * S, H * S), Image.LANCZOS)
    return _scene.copy()

KEEP = [('ordinary', 'phone'), ('United', 'Kingdom'), ('United', 'States'), ('New', 'Zealand'), ('Costa', 'Rica'), ('Saudi', 'Arabia'),
        ('DR', 'Congo'), ('Sri', 'Lanka'), ('South', 'Africa'), ('South', 'Korea')]
WEAK_END = {'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'vs', 'your', 'around', 'my', 'our',
            'is', 'are', 'as', 'into', 'via', 'its', 'their', 'our', '&', '+', '·', 'how', 'what', 'why', 'when', 'who'}
WEAK_ANY = WEAK_END | {'it', 'that', 'this', 'be', 'can', 'will', 'not', 'you', 'we'}

def _clean(w): return w.strip('\u201c\u201d"\'()[]').lower()

def wrap_lines(d, text, f, widths):
    """Split text into exactly len(widths) lines, each within widths[i], choosing natural phrase breaks.
    Returns (lines, cost) or (None, inf)."""
    words = text.split(); n = len(words); count = len(widths)
    inf = float('inf')
    if n < count: return None, inf
    dp = [[inf] * (n + 1) for _ in range(count + 1)]
    prev = [[0] * (n + 1) for _ in range(count + 1)]
    dp[0][0] = 0
    L = lambda i, j: d.textlength(' '.join(words[i:j]), font=f) / S
    for k in range(1, count + 1):
        width = widths[k - 1]
        for j in range(k, n - (count - k) + 1):
            for i in range(k - 1, j):
                if dp[k - 1][i] == inf: continue
                lw = L(i, j)
                if lw > width: continue
                cost = .6 * ((width - lw) / width) ** 2
                seg = [_clean(w) for w in words[i:j]]
                if count > 1 and all(w in WEAK_ANY for w in seg): cost += 3
                if count > 1 and len(seg) == 1 and len(seg[0]) <= 8: cost += 2.2
                if j < n:
                    last, nxt = words[j - 1], words[j]
                    lc = _clean(last)
                    if lc in WEAK_END: cost += 1.4
                    if _clean(nxt) in ('and', 'or', '&'): cost += .5
                    if any(last.strip(':,') == a and nxt.strip(':,') == b for a, b in KEEP): cost += 25
                    if last.endswith((':', '?', '!', ',')): cost -= .7
                total = dp[k - 1][i] + cost
                if total < dp[k][j]:
                    dp[k][j] = total; prev[k][j] = i
    if dp[count][n] == inf: return None, inf
    out = []; j = n
    for k in range(count, 0, -1):
        i = prev[k][j]; out.append(' '.join(words[i:j])); j = i
    return list(reversed(out)), dp[count][n]

def bad_breaks(lines):
    """Lines that end on a small joining word, or split a name such as 'United Kingdom'."""
    bad = []
    for a, b in zip(lines, lines[1:]):
        la = a.split()[-1]
        if _clean(la) in WEAK_END: bad.append(a)
        if any(la.strip(':,') == x and b.split()[0].strip(':,') == y for x, y in KEEP): bad.append(a + ' | ' + b)
    if len(lines) > 1:
        for ln in lines:
            ws = ln.split()
            if all(_clean(w) in WEAK_ANY for w in ws): bad.append(ln)
            elif len(ws) == 1 and len(_clean(ws[0]).rstrip(':,.')) <= 8: bad.append(ln)
    return bad

def _title_width(line_bottom, narrow):
    # Above the round base, titles can use more of the width beside the globe.
    if narrow: return 500
    if line_bottom <= 278: return 570
    if line_bottom <= 305: return 520
    return 496


def fit_sub(d, sub, maxw):
    """Wrap a subtitle so no line starts with a separator or ends on a joining word."""
    for size in (28, 26, 24, 22):
        f = font('InterTight-600.woff2', size)
        if d.textlength(sub, font=f) / S <= maxw:
            return [sub], size
        best = None
        for count in (2, 3):
            lines, cost = wrap_lines(d, sub, f, [maxw] * count)
            if not lines: continue
            bad = 0
            for i, ln in enumerate(lines):
                if ln[:1] in ('·', '=', '-', '–'): bad += 3
                if i < len(lines) - 1 and _clean(ln.split()[-1]) in WEAK_END: bad += 2
                if len(ln.split()) == 1 and ln[:1] in '·=': bad += 3
                if i < len(lines) - 1 and ln.split()[-1].rstrip(',').isdigit(): bad += 1
            score = (bad, count, cost)
            if best is None or score < best[0]: best = (score, lines)
        if best and best[0][0] == 0:
            return best[1], size
    if best: return best[1], size
    return [sub], 22

def fit_kicker(d, kicker, maxw):
    """Keep the kicker clear of the artwork: shrink it, then wrap it onto two lines."""
    text = kicker.upper()
    for size in range(23, 15, -1):
        f = font('JetBrainsMono-500.woff2', size)
        if d.textlength(text, font=f) / S <= maxw:
            return [text], size
    f = font('JetBrainsMono-500.woff2', 18)
    words = text.split()
    best = None
    for i in range(1, len(words)):
        a, b = ' '.join(words[:i]), ' '.join(words[i:])
        wa, wb = d.textlength(a, font=f) / S, d.textlength(b, font=f) / S
        if wa <= maxw and wb <= maxw:
            score = abs(wa - wb) + (40 if _clean(words[i - 1]) in WEAK_END or words[i - 1] in ('·',) else 0)
            if best is None or score < best[0]: best = (score, [a, b])
    return (best[1] if best else [text]), 18

def layout_text(d, kicker, title, chips=None, narrow=False, sub=None):
    """Pick the title size and line breaks. Returns a dict describing the layout."""
    chips = [(t, hexrgb(c) if isinstance(c, str) else c) for t, c in (chips or [])]
    ff_size = 30
    maxw = 500 if narrow else 504
    rows, row, used = [], [], 0
    fs = ff_size
    while True:
        ff = font('InterTight-600.woff2', fs)
        rows, row, used = [], [], 0
        too_wide = False
        for t, c in chips:
            w = d.textlength(t, font=ff) / S + 22
            if w > maxw: too_wide = True; break
            extra = (26 if row else 0) + w
            if row and used + extra > maxw:
                rows.append(row); row = []; used = 0; extra = w
            row.append((t, c)); used += extra
        if row: rows.append(row)
        if not too_wide and len(rows) <= 3: break
        fs -= 2
        if fs < 20: break
    kicker_lines, kicker_size = fit_kicker(d, kicker, 520 if narrow else 640)
    top, bottom = 162, 558
    if len(kicker_lines) > 1: top += 30
    sub_lines = []
    sub_size = 28
    if sub:
        sub_lines, sub_size = fit_sub(d, sub, maxw)
    fact_h = (48 + len(rows) * 42 - 8) if rows else 0
    sub_h = (len(sub_lines) * round(sub_size * 1.36) + 8) if sub_lines else 0
    available = bottom - top - 43 - fact_h - sub_h
    best = None
    fallback = None
    words = len(title.split())
    for size in range(80, 31, -2):
        ft = font('InterTight-600.woff2', size)
        step = round(size * 1.04)
        options = []
        for count in range(1, min(6, words) + 1):
            height = round(size * .78) + (count - 1) * step + round(size * .16)
            if height > available: break
            widths = [_title_width(top + 43 + i * step + size * .92, narrow) for i in range(count)]
            lines, cost = wrap_lines(d, title, ft, widths)
            if not lines: continue
            cand = dict(size=size, lines=lines, height=height, step=step, cost=cost, bad=bad_breaks(lines))
            if fallback is None or (len(cand['bad']), -size) < (len(fallback['bad']), -fallback['size']): fallback = cand
            if not cand['bad']: options.append(cand)
        if options:
            best = max(options, key=lambda c: c['size'] - 2 * c['cost'] - 2 * len(c['lines']))
            # a slightly smaller size is not worth it; stop once sizes drop well below the best
            break
        if best: break
    if best is None:
        # nothing without a bad break: try smaller sizes for a clean break before giving up
        for size in range(fallback['size'] - 2 if fallback else 44, 27, -2):
            ft = font('InterTight-600.woff2', size)
            step = round(size * 1.04)
            for count in range(1, min(7, words) + 1):
                height = round(size * .78) + (count - 1) * step + round(size * .16)
                if height > available: break
                widths = [_title_width(top + 43 + i * step + size * .92, narrow) for i in range(count)]
                lines, cost = wrap_lines(d, title, ft, widths)
                if lines and not bad_breaks(lines):
                    best = dict(size=size, lines=lines, height=height, step=step, cost=cost, bad=[]); break
            if best: break
    if best is None:
        if fallback is None: raise ValueError('Share card title does not fit: ' + title)
        best = fallback
    best.update(rows=rows, fact_size=fs, sub_lines=sub_lines, sub_size=sub_size, top=top, kicker=kicker, kicker_lines=kicker_lines, kicker_size=kicker_size, fact_h=fact_h)
    return best

def draw_text_block(im, lay, foot='fullduplexhq.com', narrow=False):
    d = ImageDraw.Draw(im)
    bounds = []
    def text(x, y, t, f, fill, anchor='lt'):
        d.text((round(x * S), round(y * S)), t, font=f, fill=fill, anchor=anchor)
        b = d.textbbox((round(x * S), round(y * S)), t, font=f, anchor=anchor)
        bounds.append({'text': t, 'box': [round(v / S, 1) for v in b]})
    x = 68
    logo = Image.open(SRC / 'logo-a-512.png').convert('RGBA')
    logo = logo.crop(logo.getbbox()).resize((58 * S, 58 * S), Image.LANCZOS)
    im.paste(logo, (x * S, 56 * S), logo)
    bounds.append({'text': 'Logo A', 'box': [x, 56, x + 58, 114]})
    fh = font('InterTight-600.woff2', 37)
    text(x + 72, 72, 'Full', fh, WHITE)
    text(x + 72 + d.textlength('Full', font=fh) / S, 72, 'Duplex', fh, CYAN)
    y = lay['top']
    fk = font('JetBrainsMono-500.woff2', lay.get('kicker_size', 23))
    for i, kl in enumerate(lay.get('kicker_lines') or [lay['kicker'].upper()]):
        text(x, y + i * 28, kl, fk, CYAN)
    y += 43
    size = lay['size']; ft = font('InterTight-600.woff2', size)
    for i, line in enumerate(lay['lines']):
        yy = y + i * lay['step'] + round(size * .76)
        text(x, yy, line, ft, WHITE, 'ls')
    y += lay['height']
    if lay['sub_lines']:
        y += 8
        ssize = lay.get('sub_size', 28)
        fsub = font('InterTight-600.woff2', ssize)
        for ln in lay['sub_lines']:
            text(x, y, ln, fsub, TEXT); y += round(ssize * 1.36)
    if lay['rows']:
        y += 22
        right = x + (500 if narrow else 496)
        d.line((x * S, round(y * S), right * S, round(y * S)), fill=tuple(round(t * .14 + b * .86) for t, b in zip(WHITE, BG)), width=2 * S)
        y += 26
        ff = font('InterTight-600.woff2', lay['fact_size'])
        for row in lay['rows']:
            xx = x
            for t, c in row:
                cy = y + 12
                d.ellipse((xx * S, (cy - 5) * S, (xx + 10) * S, (cy + 5) * S), fill=c)
                text(xx + 22, y, t, ff, TEXT)
                xx += 22 + d.textlength(t, font=ff) / S + 26
            y += 42
    fd = font('JetBrainsMono-500.woff2', 23)
    text(1132 - d.textlength(foot, font=fd) / S, 548, foot, fd, MUTED)
    return bounds

def _check_text(*parts):
    if '\u2014' in ' '.join(p for p in parts if isinstance(p, str)):
        raise ValueError('Em-dash in share card text')

def _save_card(im, out):
    final = im.resize((W, H), Image.LANCZOS)
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    final.save(buf, 'JPEG', quality=90, subsampling=0, optimize=True, progressive=True)
    data = buf.getvalue()
    if not out.exists() or out.read_bytes() != data: out.write_bytes(data)
    return data

def og_card(out, kicker, title, foot='fullduplexhq.com', chips=None):
    _check_text(kicker, title, foot, *[c[0] for c in chips or []])
    im = scene(); d = ImageDraw.Draw(im)
    lay = layout_text(d, kicker, title, chips)
    bounds = draw_text_block(im, lay, foot)
    REPORT[str(out)] = {'title': title, 'size': lay['size'], 'lines': lay['lines'], 'bad': lay['bad'], 'bounds': bounds,
                        'facts': [t for r in lay['rows'] for t, _ in r]}
    return _save_card(im, out)

def place_art(im, art, box, radius=18):
    """Draw artwork (a path or a PIL image) fitted inside box, in a rounded frame."""
    d = ImageDraw.Draw(im)
    g = (Image.open(art) if isinstance(art, (str, pathlib.Path)) else art).convert('RGB')
    x0, y0, x1, y1 = [v * S for v in box]
    bw, bh = x1 - x0, y1 - y0
    s = min(bw / g.width, bh / g.height)
    gg = g.resize((max(1, round(g.width * s)), max(1, round(g.height * s))), Image.LANCZOS)
    px, py = round(x0 + (bw - gg.width) / 2), round(y0 + (bh - gg.height) / 2)
    m = Image.new('L', gg.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, gg.width - 1, gg.height - 1), radius=radius * S, fill=255)
    sh = Image.new('L', im.size, 0)
    ImageDraw.Draw(sh).rounded_rectangle((px - 2 * S, py + 6 * S, px + gg.width + 2 * S, py + gg.height + 10 * S), radius=(radius + 2) * S, fill=170)
    im.paste(Image.new('RGB', im.size, (0, 0, 0)), (0, 0), sh.filter(ImageFilter.GaussianBlur(14 * S)))
    im.paste(gg, (px, py), m)
    ImageDraw.Draw(im).rounded_rectangle((px, py, px + gg.width - 1, py + gg.height - 1), radius=radius * S, outline=(40, 64, 96), width=2 * S)
    return [round(px / S, 1), round(py / S, 1), round((px + gg.width) / S, 1), round((py + gg.height) / S, 1)]

def art_card(out, kicker, title, art, sub=None, chips=None, foot='fullduplexhq.com'):
    """Landing-page card with a page-specific graphic on the right instead of the scene."""
    _check_text(kicker, title, sub, foot, *[c[0] for c in chips or []])
    im = scene()
    # Fade the scene out on the right so the graphic reads clearly, keeping the landing page background.
    fade = Image.new('L', im.size, 0)
    fd = ImageDraw.Draw(fade)
    for xx in range(im.width):
        t = min(1, max(0, (xx / S - 470) / 150))
        fd.line((xx, 0, xx, im.height), fill=round(255 * t))
    im = Image.composite(scene_backdrop(), im, fade)
    d = ImageDraw.Draw(im)
    lay = layout_text(d, kicker, title, chips, narrow=True, sub=sub)
    bounds = draw_text_block(im, lay, foot, narrow=True)
    abox = place_art(im, art, (612, 64, 1152, 528))
    REPORT[str(out)] = {'title': title, 'size': lay['size'], 'lines': lay['lines'], 'bad': lay['bad'], 'bounds': bounds,
                        'facts': [t for r in lay['rows'] for t, _ in r], 'art': abox}
    return _save_card(im, out)

_backdrop = None
def scene_backdrop():
    """The landing page background without the globe: the scene's own left side, mirrored."""
    global _backdrop
    if _backdrop is None:
        sc = scene()
        left = sc.crop((0, 0, 560 * S, H * S))
        bg = Image.new('RGB', sc.size)
        x = 0; k = 0
        while x < sc.width:
            bg.paste(left if k % 2 == 0 else left.transpose(Image.FLIP_LEFT_RIGHT), (x, 0)); x += left.width; k += 1
        _backdrop = bg
    return _backdrop.copy()

def og_card_art(out, kicker, title, art, sub=None, foot='fullduplexhq.com'):
    return art_card(out, kicker, title, art, sub=sub, foot=foot)

# ------------------------------------------------------------------ responsive assets + icons
def build():
    ch = []
    hero = Image.open(SRC / 'home-hero.jpg').convert('RGB')
    for w in (960, 1600): ch.append(save(hero.resize((w, round(w * hero.height / hero.width)), Image.LANCZOS), IMG / f'home-hero-{w}.webp', 'WEBP', quality=62, method=6))
    plate = fit(Image.open(SRC / 'article-plate.jpg').convert('RGB'), 1280, 512, cy=.55)
    for w in (640, 960, 1280): ch.append(save(plate.resize((w, w * 2 // 5), Image.LANCZOS), IMG / f'article-plate-{w}.webp', 'WEBP', quality=66, method=6))
    tr = Image.open(SRC / 'tracker-map.jpg').convert('RGB')
    for w in (640, 1280): ch.append(save(tr.resize((w, w * 9 // 16), Image.LANCZOS), IMG / f'tracker-map-{w}.webp', 'WEBP', quality=48, method=6))
    sp = Image.open(SRC / 'sponsor-plate.jpg').convert('RGB')
    ch.append(save(sp.resize((960, 540), Image.LANCZOS), IMG / 'sponsor-plate-960.webp', 'WEBP', quality=60, method=6))
    A = ROOT / 'assets'
    ch.append(save(draw_mark(32), A / 'favicon-32.png', 'PNG', optimize=True))
    ch.append(save(draw_mark(180, rounded=False, pad=.1).convert('RGB'), A / 'apple-touch-icon.png', 'PNG', optimize=True))
    for s in (192, 512): ch.append(save(draw_mark(s, rounded=False, pad=.1).convert('RGB'), A / f'icon-{s}.png', 'PNG', optimize=True))
    return sum(ch)

if __name__ == '__main__':
    print('changed', build(), 'files')
