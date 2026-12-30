#!/usr/bin/env python3
"""Full Duplex static site build (Python 3 standard library only).

Sources: src/ (page bodies with a JSON <!--meta ... --> header), src/site.json, data/tracker.json.
Run from anywhere:  python3 scripts/build.py   then commit the output.
GitHub Pages serves the committed files from main; there is no CI step.

Generates: every HTML page, articles/index.html, tracker/index.html, tracker/<country>/index.html,
tracker/changes/index.html, search/, 404.html, data/tracker.csv, data/tracker-changes.json,
search-index.json, sitemap.xml, robots.txt, feed.xml, launches/index.html (+ launches/cal/*.ics)
from data/launches.json (scripts/fetch_launches.py) and data/constellations.json.

The tracker change log is rebuilt from the git history of data/tracker.json when git is
available, and otherwise read back from data/tracker-changes.json.

IMAGES (approved by Sam, 9 Nov 2026): logo A (assets/logo.svg, inlined as LOGO_MARK), favicon A, home hero, article header plate,
tracker backdrop, sponsor plate and per-page OG share cards. Responsive files come from scripts/images.py (Pillow);
OG cards (assets/og/*.jpg) are generated here at build time when Pillow is installed, and kept as committed otherwise.
New artwork still needs Sam's approval of a preview before it goes on the site.
"""
import csv, html, io, json, math, pathlib, re, subprocess, sys, urllib.parse
from datetime import date, timedelta
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import satviz  # satellite illustrations + payload-card animations (preview, needs Sam's approval)
try:
    import images as IMGS  # needs Pillow; optional
except ImportError:
    IMGS = None

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
SITE = json.loads((SRC / 'site.json').read_text())
BASE = SITE['base_url']
from urllib.parse import urlsplit as _urlsplit
BASE_PATH = _urlsplit(BASE).path or '/'  # '/' on the custom domain
# GitHub Pages custom domain: keep CNAME in step with base_url (the Deploy Pages workflow ships it).
if not _urlsplit(BASE).hostname.endswith('github.io'):
    (ROOT / 'CNAME').write_text(_urlsplit(BASE).hostname + '\n')
X = SITE['x_handle']
SUB = SITE['subscribe_url']
FORM = SITE['beehiiv_form']
SIGNUP_EP = SITE.get('signup_endpoint', '')
TS_KEY = SITE.get('turnstile_sitekey', '')
MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
MONL = 'January February March April May June July August September October November December'.split()

def esc(t): return html.escape(str(t), quote=True)
def strip_tags(s): return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', re.sub(r'<(style|script)\b.*?</\1>', ' ', s, flags=re.S)))).strip()
def human(iso, long=True):
    y, m, d = map(int, iso.split('-')); return f"{d} {(MONL if long else MON)[m-1]} {y}"
def parse_human(t):
    d, m, y = t.split(); m = m[:3]; return f"{y}-{MON.index(m)+1:02d}-{int(d):02d}"
def rfc822(iso, hour=8):
    y, m, d = map(int, iso.split('-')); return date(y, m, d).strftime('%a, ') + f"{d:02d} {MON[m-1]} {y} {hour:02d}:00:00 +0000"
def slugify(t): return re.sub(r'[^a-z0-9]+', '-', t.lower()).strip('-')

def read_src(path):
    t = path.read_text()
    m = re.match(r'<!--meta\n(.*?)\n-->\n', t, re.S)
    meta = json.loads(m.group(1)); body = t[m.end():]
    scripts = ''
    if '<!--SCRIPTS-->' in body: body, scripts = body.split('<!--SCRIPTS-->', 1)
    return meta, body.strip(), scripts.strip()

def sub_url(surface, source='fullduplex-site', content=None):
    q = {'utm_source': source, 'utm_medium': surface, 'utm_campaign': 'signal'}
    if content: q['utm_content'] = content
    return SUB + '?' + urllib.parse.urlencode(q)

def git_lastmod(*rels):
    """YYYY-MM-DD of the latest commit touching any of these repo-relative paths.
    Uncommitted or untracked changes count as today, so a preview build stays honest."""
    paths = []
    for r in rels:
        if not r: continue
        pth = pathlib.Path(r)
        pth = pth if pth.is_absolute() else (ROOT / r)
        if not pth.exists(): continue
        try: paths.append(str(pth.resolve().relative_to(ROOT)))
        except ValueError: continue
    if not paths: return None
    dates = []
    try:
        out = subprocess.check_output(['git', 'log', '-1', '--format=%cs', '--'] + paths, cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()
        if out: dates.append(out)
    except (subprocess.CalledProcessError, FileNotFoundError):
        pass
    try:
        st = subprocess.check_output(['git', 'status', '--porcelain', '-uall', '--'] + paths, cwd=ROOT, text=True, stderr=subprocess.DEVNULL)
        if st.strip(): dates.append(date.today().isoformat())
    except (subprocess.CalledProcessError, FileNotFoundError):
        pass
    return max(dates) if dates else None

def inferred_sources(path):
    """Source files that usually feed a built page, used to date the sitemap."""
    rels = []
    def add(cand):
        if cand.exists() and str(cand.relative_to(ROOT)) not in rels: rels.append(str(cand.relative_to(ROOT)))
    if path.endswith('/index.html'):
        slug = path[:-len('/index.html')]
        add(SRC / 'pages' / f'{slug}.html'); add(SRC / f'{slug}.json')
        if slug.startswith('articles/'): add(SRC / 'articles' / f'{slug.split("/", 1)[1]}.html')
        if slug.startswith('play/'): add(SRC / 'pages' / f'{slug.split("/", 1)[1]}.html')
    elif path.endswith('.html'):
        add(SRC / 'pages' / path)
    return rels

def merge_lastmod(explicit, sources):
    dates = []
    if explicit: dates.append(str(explicit)[:10])
    g = git_lastmod(*(sources or []))
    if g: dates.append(g)
    return max(dates) if dates else None
def share_url(text, url):
    return 'https://x.com/intent/post?' + urllib.parse.urlencode({'text': text, 'url': url, 'via': X})
def share_btn(text, url, label='Share on X'):
    return f'<a class="btn ghost" href="{esc(share_url(text, url))}" target=_blank rel=noopener>{label}</a>'
def follow_btn(cls='btn ghost'):
    return f'<a class="{cls}" href="https://x.com/{X}" target=_blank rel="noopener me">Follow @{X}</a>'

# ---------------------------------------------------------------- Signal blocks
ISSUES_SHOWN = 5  # newest first; to add a new issue, put it at the top of "issues" in src/site.json and rebuild
def issues_list():
    li = ''.join(f'<li><a href="{esc(i["url"])}"><span class=ino>#{i["no"]}</span><span>{esc(i["title"])}</span></a></li>' for i in SITE['issues'][:ISSUES_SHOWN])
    return f'<ul class=issues aria-label="Recent issues of Signal">{li}</ul>'

_SU_N = [0]
SU_FINE = 'Free, one email a week. Your email goes straight to beehiiv, our newsletter provider, only to send Signal; a Cloudflare check keeps out spam. Unsubscribe any time.'
def signup_form(placement, root='', cls='', button='Get Signal free', arrow=True, fine=True, label='Your email'):
    """On-site sign-up (Nov 2026). The form posts, via assets/site.js, to our Cloudflare Worker (src/site.json "signup_endpoint"),
    which adds the subscriber through beehiiv's API server-side: no beehiiv script, iframe or cookie loads on our pages.
    Cloudflare Turnstile (spam check) loads only when someone focuses the email box. Without JavaScript the form
    falls back to a plain GET to beehiiv's own sign-up page, with the same placement tags."""
    if not SIGNUP_EP:
        return f'<a class="btn signal-btn" href="{esc(sub_url(placement))}">{esc(button)}</a>'
    _SU_N[0] += 1; i = f'su-{_SU_N[0]}'
    hid = ''.join(f'<input type=hidden name={k} value="{esc(v)}">' for k, v in (('utm_source', 'site'), ('utm_medium', placement), ('utm_campaign', 'onsite-signup')))
    ar = ' <span aria-hidden=true>→</span>' if arrow else ''
    fine_h = f'<p class=fine>{SU_FINE} <a href="{root}privacy/">Privacy notice</a>.</p>' if fine else ''
    return (f'<form class="su {cls}" action="{esc(SUB)}" method=get data-su="{esc(placement)}" data-ep="{esc(SIGNUP_EP)}" data-sk="{esc(TS_KEY)}">{hid}'
            f'<label class=su-l for={i}>{esc(label)}</label>'
            f'<div class=su-row><input id={i} class=su-in type=email name=email autocomplete=email inputmode=email required placeholder="you@example.com" aria-describedby="{i}-m">'
            f'<button class="btn signal-btn su-go" type=submit>{esc(button)}{ar}</button></div>'
            f'<div class=su-ts></div><p class=su-msg id="{i}-m" role=status aria-live=polite></p>{fine_h}</form>')

def signal_block(root, surface, variant='full', heading_level=2, heading=None, intro=None, content='', source='fullduplex-site', label=None):
    """One on-brand call to action: our own sign-up form (see signup_form). Until Nov 2026 this was a link to beehiiv's hosted page;
    an embedded beehiiv iframe was removed in the 14 Nov 2026 UAT because it loaded third-party cookies and scripts before anyone chose to subscribe."""
    h = f'h{heading_level}'
    form = signup_form(surface, root)
    aria = f' aria-label="{esc(label or "Subscribe to Signal")}"'
    intro_h = f'<p>{intro}</p>' if intro else ''
    if variant == 'mid':
        return (f'<aside class="signal mid"{aria}><p class=kicker>Signal · free weekly briefing</p>'
                f'<{h} class=signal-h>{heading or "Signal: the weekly direct-to-cell briefing from a mobile network insider with over 13 years in GSM"}</{h}>'
                f'{intro_h}{form}</aside>')
    return (f'<section class=signal{aria}><div class=signal-copy><p class=kicker>Signal · free weekly briefing</p>'
            f'<{h} class=signal-h>{heading or "Get Signal: what changed in satellite-to-phone this week"}</{h}>'
            f'<p>{intro or "One email a week on direct-to-cell, mobile networks and what it means for you, from a mobile network insider with over 13 years in GSM."}</p>{form}</div>'
            f'<div class=signal-form><p class=issues-h>Recent issues</p>{issues_list()}<p class=signal-cta>'
            f'<a class=more href="{esc(SITE["archive_url"])}">Read past issues</a></p></div></section>')

# ---------------------------------------------------------------- chrome
# Tracker menu item opens /compare/ first (Sam, 21 Dec 2026); /tracker/ itself stays at its URL.
NAV = [('index.html', 'Home'), ('compare/index.html', 'Tracker'), ('check/index.html', 'Check my phone'), ('launches/index.html', 'Launches'), ('satellites/index.html', 'Satellites'), ('articles/index.html', 'Articles'), ('lab/index.html', 'Lab'), ('inner-signal/index.html', 'Inner Signal'), ('resources/index.html', 'Resources'), ('search/index.html', 'Search'), ('about/index.html', 'About')]

LOGO_MARK = ('<svg class=mark viewBox="254 250 516 516" width="44" height="44" aria-hidden="true" focusable="false">'
             '<g fill="none" stroke-width="32" stroke-linecap="round"><path d="M279 505A233 233 0 0 1 644.3 313.2" stroke="#00cfff"/><path d="M744.9 511.9A233 233 0 0 1 383.7 699.5" stroke="#fff"/></g><circle cx="423" cy="432" r="10" fill="#00cfff"/><path transform="translate(426 517.5) rotate(-15)" fill="#00cfff" fill-rule="evenodd" d="M-23.5 -57.5h47a5 5 0 0 1 5 5v105a5 5 0 0 1 -5 5h-47a5 5 0 0 1 -5 -5v-105a5 5 0 0 1 5 -5zM-8.5 -48h17.0a5.5 5.5 0 0 1 5.5 5.5v0.0a5.5 5.5 0 0 1 -5.5 5.5h-17.0a5.5 5.5 0 0 1 -5.5 -5.5v-0.0a5.5 5.5 0 0 1 5.5 -5.5z"/><g fill="#fff"><path d="M583 488h21l33 32-22 22-32-32z"/><path d="M620 492l20-21 15 14-21 22z"/><path d="M567 545l21-21 14 14-20 20z"/><circle cx="635" cy="541" r="8"/></g>' + '</svg>')  # logo A, approved by Sam 9 Nov 2026 (same as assets/logo.svg)

# Full Duplex HQ icon family (v8: Home, Tracker, Launches tidied for the larger 32px desktop size): 24px grid, 2px round strokes, favicon A arcs (R8.5 about 12,12) and dot as the signature.
# Dots are zero-length round-cap paths (stroke 3). One sprite per page, <use> at each link; standalone copies go to assets/icons/.
NAV_PATHS = {
    'home': '<path d="M5 14.6 12 9.6l7 5"/><path d="M6.6 13.6V21.2h10.8V13.6"/><path d="M10.2 16.4h.01" stroke-width="1.8"/><path d="M13.8 16.4h.01" stroke-width="1.8"/><path d="M10.2 19.1h.01" stroke-width="1.8"/><path d="M13.8 19.1h.01" stroke-width="1.8"/><path d="M3.51 17.9A9.8 6.6 0 0 1 6.52 9.13"/><path d="M17.48 9.13A9.8 6.6 0 0 1 20.49 17.9"/><path d="M2.35 13.45h.01" stroke-width="3.2"/><path d="M21.7 13.68h.01" stroke-width="3.2"/><path d="M12 4.3h.01" stroke-width="3"/><path d="M8.9 5.3 10.4 6.8"/><path d="M13.6 1.8 15.1 3.3"/>',
    'tracker': '<circle cx="12" cy="12" r="6.9"/><path d="M21.24 7.69A10.2 3.5 -25 1 1 2.76 16.31A10.2 3.5 -25 1 1 21.24 7.69Z"/><path d="M21.24 7.69h.01" stroke-width="3.2"/><path d="M2.76 16.31h.01" stroke-width="3.2"/>',
    'check': '<rect x="4" y="2.5" width="16" height="19" rx="3.2"/><path d="M10.9 5.3h2.2"/><path d="M10.9 19h2.2"/><path d="M7.2 14.9l2.3 2.3 3.9-4.1"/><path d="M12.8 10.6V9.2M15.2 10.6V7.4M17.6 10.6V5.6" stroke-width="1.6"/>',
    'launches': '<path d="M17.12 3.88C17.4 7.42 15.06 10.04 11.46 13.22L7.78 9.54C10.96 5.94 13.58 3.6 17.12 3.88Z"/><path d="M9.9 7.14L5.31 8.76L7.64 9.68"/><path d="M13.86 11.1L12.24 15.69L11.32 13.36"/><path d="M7.92 13.08L6.93 14.07"/><path d="M13.86 7.14h.01" stroke-width="2.3"/><path d="M4.2 15.2Q4.2 21.2 10.4 21.2" stroke-dasharray="0 3.7" stroke-width="1.9"/><path d="M18.6 18h.01" stroke-width="4.8"/>',
    'articles': '<path d="M7 3h7.5L19 7.5V19a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14.5 3v4.5H19"/><path d="M8.5 9h4.5"/><path d="M8.5 11.7h2.5"/><path d="M12.8 16.4h.01" stroke-width="3"/><path d="M9.12 16.97L12.23 20.08"/><path d="M13.37 12.72L16.48 15.83"/>',
    'explainers': '<path d="M12 2.8a6 6 0 0 0-3.5 10.9c.7.6 1 1.3 1 2.1V17h5v-1.2c0-.8.3-1.5 1-2.1A6 6 0 0 0 12 2.8z"/><path d="M9.5 20.5h5"/><path d="M9.7 9.3a2.9 2.9 0 0 1 2-2.6"/>',
    'signal': '<path d="M8.52 12.56A4.25 4.25 0 0 1 15.48 12.56"/><path d="M6.16 10.91A7.125 7.125 0 0 1 17.84 10.91"/><path d="M12 15h.01" stroke-width="4.125"/>',
    'satellites': '<path d="M11.5 9.53L14.47 12.5L11.5 15.47L8.53 12.5Z"/><path d="M8.32 3.52L11.85 7.06L6.06 12.85L2.52 9.32Z"/><path d="M10.02 11.02L8.95 9.95"/><path d="M16.94 12.15L20.48 15.68L14.68 21.48L11.15 17.94Z"/><path d="M12.98 13.98L14.05 15.05"/><path d="M14.5 2.7A9.6 9.6 0 0 1 21.3 9.5"/>',
    'resources': '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><circle cx="17" cy="17" r="3.5"/>',
    'search': '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/><path d="M7.8 10.2a2.9 2.9 0 0 1 2.2-2.4"/>',
    'about': '<circle cx="12" cy="7.8" r="3.8"/><path d="M4.8 20.5c.8-3.9 3.6-6 7.2-6s6.4 2.1 7.2 6"/>',
    'more-ico': '<path d="M4 7h16M4 12h16M4 17h16"/>',
    'mail': '<rect x="3.5" y="12.8" width="17" height="8.4" rx="2.2"/><path d="m4.4 14.6 7.6 4.2 7.6-4.2"/><path d="M9.55 6.84A3.2 3.2 0 0 1 14.45 6.84"/><path d="M7.33 4.98A6.1 6.1 0 0 1 16.67 4.98"/><path d="M12 8.9h.01" stroke-width="2.6"/>',
}
def write_icon_files():
    """Standalone brand-gradient copies of the nav icons (assets/icons/fd-<name>.svg), generated from NAV_PATHS."""
    d = ROOT / 'assets' / 'icons'
    d.mkdir(parents=True, exist_ok=True)
    for name, inner in NAV_PATHS.items():
        if name == 'more-ico':
            continue
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
               f'<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="21" y2="21"><stop offset="0" stop-color="#9b7bff"/><stop offset="1" stop-color="#5ec8ff"/></linearGradient></defs>'
               f'<g stroke="url(#g)">{inner}</g></svg>\n')
        f = d / f'fd-{name}.svg'
        if not f.exists() or f.read_text() != svg:
            f.write_text(svg)
write_icon_files()
def nav_sprite():
    syms = ''.join(
        f'<symbol id=nav-{name} viewBox="0 0 24 24">{inner}</symbol>'
        for name, inner in NAV_PATHS.items()
    )
    grad = (
        '<svg class=nav-grad xmlns="http://www.w3.org/2000/svg" width=0 height=0 aria-hidden=true focusable=false>'
        '<defs><linearGradient id="nav-brand" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="21" y2="21">'
        '<stop offset="0" stop-color="#9b7bff"></stop><stop offset="1" stop-color="#5ec8ff"></stop></linearGradient></defs>'
        '</svg>'
    )
    return (f'<svg class=nav-sprite xmlns="http://www.w3.org/2000/svg" width=0 height=0 aria-hidden=true focusable=false fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round>{syms}</svg>{grad}')
def nav_ico(name, size=20):
    return (f'<svg class=nav-ico width={size} height={size} aria-hidden=true focusable=false><use href="#nav-{name}"/></svg>')
def nav_ico_branded(name, size=24):
    """Desktop side-nav only: paths inlined so the shared violet-to-cyan gradient (#nav-brand, userSpaceOnUse) can stroke them."""
    return (
        f'<svg class=nav-ico width={size} height={size} viewBox="0 0 24 24" aria-hidden=true focusable=false fill=none stroke-width=2 stroke-linecap=round stroke-linejoin=round>'
        f'<g stroke="url(#nav-brand)">{NAV_PATHS[name]}</g>'
        f'</svg>'
    )
_NAV_MORE = ''
NAV_ICO = {
    'index.html': 'home', 'compare/index.html': 'tracker', 'check/index.html': 'check',
    'launches/index.html': 'launches', 'articles/index.html': 'articles',
    'lab/index.html': 'explainers', 'inner-signal/index.html': 'signal',
    'satellites/index.html': 'satellites', 'resources/index.html': 'resources',
    'search/index.html': 'search', 'about/index.html': 'about',
}
# Five most-used destinations on the phone tab bar; everything else (plus Get Signal) lives in More.
NAV_TABS = ['index.html', 'compare/index.html', 'check/index.html', 'launches/index.html', 'satellites/index.html']
NAV_TAB_LABEL = {'check/index.html': 'Check'}
def nav_href(root, h):
    """Folder-style href for a page path: 'check/index.html' -> '<root>check/', home -> the site root."""
    h = h[:-len('index.html')] if h.endswith('index.html') else h
    return root + h or './'

def header(root, current):
    def link(h, t, label=None, branded=False):
        # The Tracker menu item (now /compare/) stays highlighted on /compare/, /tracker/ and /tracker/<country>/.
        active = h == current or (h == 'compare/index.html' and current == 'tracker/index.html') or (h == 'lab/index.html' and current.startswith('lab/'))  # Lab stays highlighted on /lab/ and /lab/doppler/
        cur = ' aria-current=page' if active else ''
        lab = label or t
        al = f' aria-label="{esc(t)}"' if label and label != t else ''
        ico = nav_ico_branded(NAV_ICO[h]) if branded else nav_ico(NAV_ICO[h])
        ttl = '' if branded else f' title="{esc(t)}"'  # side nav shows its own label or tooltip; a native title would double it
        return f'<a href="{nav_href(root, h)}"{cur}{al}{ttl}>{ico}<span>{esc(lab)}</span></a>'
    items = ''.join(f'<li>{link(h, t, branded=True)}</li>' for h, t in NAV)
    tabs = ''.join(f'{link(h, t, NAV_TAB_LABEL.get(h))}' for h, t in NAV if h in NAV_TABS)
    more_pages = [(h, t) for h, t in NAV if h not in NAV_TABS]
    more_cur = ' aria-current=true' if current in {h for h, _ in more_pages} else ''
    more_links = ''.join(f'<li>{link(h, t)}</li>' for h, t in more_pages)
    signal = esc(sub_url('nav-signal'))
    global _NAV_MORE
    _NAV_MORE = (
        f'<div id=nav-more class=nav-more hidden>'
        f'<div class=nav-more-panel role=dialog aria-modal=true aria-labelledby=nav-more-h tabindex=-1>'
        f'<div class=nav-more-head><h2 id=nav-more-h>More</h2><button type=button class=nav-more-x aria-label=Close>×</button></div>'
        f'<ul>{more_links}</ul>'
        f'<a class="btn pill nav-signal" href="{signal}" data-su-toggle=su-more aria-controls=su-more>{nav_ico("mail")}<span>Get Signal</span></a>'
        f'<div id=su-more class=nav-su hidden>{signup_form("nav-more", root, "su-compact", "Subscribe", False)}</div>'
        f'</div></div>'
    )
    return (
        f'<a class=skip href="#main">Skip to content</a>{nav_sprite()}'
        f'<header class=site>'
        f'<a class=logo href="{root or './'}">{LOGO_MARK}<span class=logo-t>Full<span>Duplex</span></span></a>'
        f'<button type=button class=nav-tg aria-expanded=true aria-controls=side-nav aria-label="Side menu" data-tip="Collapse menu"><svg viewBox="0 0 24 24" width=16 height=16 aria-hidden=true focusable=false fill=none stroke=currentColor stroke-width=2.4 stroke-linecap=round stroke-linejoin=round><path d="M14.5 6 8.5 12l6 6"/></svg></button>'
        f'<nav class=side-nav id=side-nav aria-label="Main"><ul>{items}</ul></nav>'
        f'<div class=nav-foot><div id=su-side class="nav-su nav-su-pop" hidden role=group aria-label="Get Signal"><p class=nav-su-h>Signal · free, every Friday</p>{signup_form("nav-signal", root, "su-compact", "Subscribe", False)}</div>'
        f'<a class="btn pill nav-signal" href="{signal}" data-su-toggle=su-side aria-controls=su-side>{nav_ico("mail")}<span>Get Signal</span></a></div>'
        f'</header>'
        f'<nav class=tabbar aria-label="Primary">{tabs}'
        f'<button type=button class=tab-more aria-expanded=false aria-controls=nav-more{more_cur}>{nav_ico("more-ico")}<span>More</span></button>'
        f'</nav>'
    )

def footer(root, sticky=True):
    bar = (f'<div class=stickybar hidden role=region aria-label="Subscribe to Signal"><p><strong>Signal</strong> · the weekly direct-to-cell briefing</p>'
           f'<a class="btn pill" href="{esc(sub_url("sticky-bar"))}">Subscribe free</a><button class=x type=button aria-label="Dismiss">×</button></div>') if sticky else ''
    return (f'<footer class=site><div class=wrap><div><a class=logo href="{root or './'}">{LOGO_MARK}Full<span>Duplex</span></a><p>Independent analysis of satellite-to-phone and mobile networks. Made in the UK.</p>'
            f'<p class=copy>© 2026 Full Duplex.</p></div>'
            f'<nav aria-label="Footer"><a href="{esc(sub_url("footer"))}">Subscribe to Signal</a><a href="https://x.com/{X}" target=_blank rel="noopener me">Follow @{X} on X</a>'
            f'<a href="{root}start/">Start here</a><a href="{root}articles/">Articles</a><a href="{root}tracker/">Tracker</a><a href="{root}compare/">Compare services</a><a href="{root}tracker/changes/">Tracker changes</a><a href="{root}launches/">Launches</a><a href="{root}lab/">Lab</a><a href="{root}journey/">What happens when you hit send</a><a href="{root}inner-signal/">Inner Signal</a><a href="{root}satellites/">Meet the satellites</a><a href="{root}check/">Can my phone connect?</a><a href="{root}glossary/">Glossary</a>'
            f'<a href="{root}play/constellation/">Constellation</a><a href="{root}search/">Search</a><a href="{root}feed.xml">RSS</a>'
            f'<a href="{root}resources/">Resources</a><a href="{root}about/">About</a><a href="{root}sponsor/">Partner with Full Duplex</a><a href="{root}privacy/">Privacy</a><a href="{root}disclosure/">Disclosure</a></nav></div></footer>{bar}{_NAV_MORE}')

import hashlib
_AV = {}
def asset_v(rel):
    """Short content hash so browsers fetch new CSS/JS with new HTML (GitHub Pages caches for 10 minutes)."""
    # site.js lazy-loads assets/intro.js with its own ?v=, so its tag covers both files
    if rel not in _AV: _AV[rel] = hashlib.sha1(b''.join((ROOT / r).read_bytes() for r in ([rel, 'assets/intro.js'] if rel == 'assets/site.js' else [rel]) if (ROOT / r).exists())).hexdigest()[:8] if (ROOT / rel).exists() else '0'
    return _AV[rel]
# ---------------------------------------------------------------- hover/tap glossary (src/glossary.json; behaviour in assets/site.js)
GLOSS = json.loads((SRC / 'glossary.json').read_text())
GL_RX = [(t, re.compile('|'.join(t['match']))) for t in GLOSS['terms']]
GL_SKIP = {'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'button', 'script', 'style', 'svg', 'title', 'label', 'select', 'option', 'summary', 'code', 'abbr', 'dt', 'th', 'time', 'noscript', 'aside', 'nav', 'figcaption', 'blockquote'}
GL_VOID = {'br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'wbr', 'col', 'area', 'path', 'circle', 'rect', 'line', 'ellipse', 'polygon', 'polyline', 'stop', 'use'}
_GLN = [0]
def gloss_tip(t, shown, root):
    _GLN[0] += 1; n = _GLN[0]
    return (f'<span class=gw><span class=gl role=button tabindex=0 aria-expanded=false aria-controls=gt{n} aria-describedby=gt{n}>{shown}</span>'
            f'<span class=gt id=gt{n}><b>{esc(t["term"])}</b> {esc(t["def"])} <a href="{root}glossary/#{t["id"]}">Glossary</a></span></span>')
def gloss_html(body, root, limit=14):
    """Wrap the first use of each glossary term in a tooltip, in running text only (never in links, headings, buttons, SVG or Signal blocks)."""
    used, out, stack = set(), [], []
    for tok in re.split(r'(<[^>]+>)', body):
        if tok.startswith('<'):
            m = re.match(r'<(/?)([a-zA-Z0-9]+)', tok)
            if m and not tok.startswith('<!'):
                name = m[2].lower(); closing = m[1] == '/'
                if closing:
                    while stack:
                        if stack.pop()[0] == name: break
                elif name not in GL_VOID and not tok.endswith('/>'):
                    skip = name in GL_SKIP or bool(re.search(r'class=["\']?(signal|sat-jump|row-cta|share-end|byline|crumbs|stats|kicker|sc-src|l-credit|pc-gallery|pb-)', tok))
                    stack.append((name, skip))
            out.append(tok); continue
        if not tok.strip() or any(sk for _, sk in stack) or len(used) >= limit:
            out.append(tok); continue
        res, rest = '', tok
        while rest and len(used) < limit:
            best = None
            for t, rx in GL_RX:
                if t['id'] in used: continue
                mm = rx.search(rest)
                if mm and (best is None or mm.start() < best[1].start()): best = (t, mm)
            if not best: break
            t, mm = best; used.add(t['id'])
            res += rest[:mm.start()] + gloss_tip(t, mm[0], root); rest = rest[mm.end():]
        out.append(res + rest)
    return ''.join(out)

built = []  # (path, lastmod)
SEO = json.loads((SRC / 'seo.json').read_text())['pages']
CRUMB = {'tracker/index.html': [('Tracker', 'tracker/')], 'tracker/changes/index.html': [('Tracker', 'tracker/'), ('Change log', 'tracker/changes/')],
         'articles/index.html': [('Articles', 'articles/')], 'about/index.html': [('About', 'about/')], 'sponsor/index.html': [('Sponsor', 'sponsor/')],
         'privacy/index.html': [('Privacy', 'privacy/')], 'search/index.html': [('Search', 'search/')], 'check/index.html': [('Phone checker', 'check/')],
         'glossary/index.html': [('Glossary', 'glossary/')], 'lab/index.html': [('Lab', 'lab/')], 'launches/flight/starship/index.html': [('Launches', 'launches/'), ('Flight view', 'launches/flight/'), ('Starship flight', 'launches/flight/starship/')], 'lab/doppler/index.html': [('Lab', 'lab/'), ('Doppler Shift Lab', 'lab/doppler/')], 'inner-signal/index.html': [('Inner Signal', 'inner-signal/')], 'resources/index.html': [('Resources', 'resources/')], 'play/constellation/index.html': [('Constellation', 'play/constellation/')], 'start/index.html': [('Start here', 'start/')]}
# ---------------------------------------------------------------- outbound links: /resources/ and the "Sources and further reading" boxes (src/resources.json)
RES = json.loads((SRC / 'resources.json').read_text())
def ext_link(l, label=None):
    """Plain text link to another organisation's own page: new tab, no referrer-opener, no logos, no partnership wording."""
    return f'<a href="{esc(l["url"])}" target=_blank rel="noopener">{esc(label or l["label"])}<span class=sr> (opens in a new tab)</span></a>'
def sources_box(root, key):
    """Compact box at the foot of a content page: 3-6 official links plus a pointer to /resources/."""
    ids = RES['boxes'].get(key)
    if not ids: return ''
    li = ''.join(f'<li>{ext_link(RES["links"][i])}</li>' for i in ids)
    return (f'<aside class=srcbox aria-labelledby=src-h><h2 id=src-h>Sources and further reading</h2><ul>{li}</ul>'
            f'<p class=src-more>More on the <a href="{root}resources/">Resources page</a>. Independent site, not affiliated with any company listed. Links open in a new tab.</p></aside>')

SEARCH = []

def blank_external(h):
    """Every link to another site opens in a new tab with rel=noopener (approved by Sam, 16 Nov 2026). Links to this site and links that already set a target are left alone."""
    def fix(m):
        tag = m[0]
        if re.search(r'\starget=', tag) or BASE.rstrip('/') in m[1] or 'beehiiv.com' in m[1]: return tag
        tag = re.sub(r'\srel=("[^"]*"|\S+)', lambda r: ' rel="' + ' '.join(dict.fromkeys(r[1].strip('"').split() + ['noopener'])) + '"', tag) if re.search(r'\srel=', tag) else tag[:-1] + ' rel="noopener">'
        return tag[:-1] + ' target=_blank>'
    return re.sub(r'<a\s[^>]*?href="(https?://[^"]+)"[^>]*>', fix, h)

def page(*, path, title, description, body, root='', current='', og_type='website', jsonld=None, head_extra='', scripts='',
         viewport='width=device-width,initial-scale=1', sticky=True, full_title=None, lastmod=None, sources=None, search=True, cls='', index=True, search_text=None, og=None, gloss=False, og_art=None, og_sub=None):
    url = BASE + (path[:-len('index.html')] if path.endswith('index.html') else path)
    lastmod = merge_lastmod(lastmod, list(sources or []) + inferred_sources(path))
    ft = full_title or f'{title} | Full Duplex'
    o = SEO.get(path, {})
    if o.get('title'): ft = o['title']
    if o.get('description'):
        old, description = description, o['description']
        for j in jsonld or []:
            if j.get('description') == old: j['description'] = description
    if index and path != 'index.html' and not any(j.get('@type') == 'BreadcrumbList' for j in jsonld or []):
        jsonld = (jsonld or []) + [crumbs([('Home', '')] + CRUMB.get(path, [(title, path)]))]
    if index and (len(ft) > 60 or not 70 <= len(description) <= 160): print(f'WARNING: SEO limits {path}: title {len(ft)}, description {len(description)}')
    slug = 'home' if path == 'index.html' else re.sub(r'(/index)?\.html$', '', path).replace('/', '-')
    kicker, og_title, *og_more = og or ('Full Duplex', title)
    if not index: slug = 'home'
    elif IMGS:
        dest = ROOT / 'assets' / 'og' / IMGS.OG_V2_DIR / f'{slug}.jpg'  # landing-page design, new URLs so X fetches them again
        if og_art:
            IMGS.og_card_art(dest, kicker, og_title, og_art, sub=og_sub)
        else:
            IMGS.og_card(dest, kicker, og_title, chips=og_more[0] if og_more else None)
    raw_body = body
    if gloss: body = gloss_html(body, root)
    og_img = f'{BASE}assets/og/v2/{slug}.jpg'
    if index and not (ROOT / 'assets' / 'og' / 'v2' / f'{slug}.jpg').exists(): print('WARNING: missing OG card', slug, '(pip install pillow)')
    ld = ''.join(f'<script type="application/ld+json">{json.dumps(j, ensure_ascii=False)}</script>' for j in (jsonld or []))
    verify = (f'<meta name="google-site-verification" content="{esc(SITE["google_site_verification"])}" />'
              if SITE.get("google_site_verification") else '')
    head = (f'<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="{viewport}">'
            f'<title>{esc(ft)}</title><meta name="description" content="{esc(description)}"><link rel="canonical" href="{url}">'
            + verify + ('' if index else '<meta name="robots" content="noindex">') +
            f'<link rel="icon" href="{root}assets/favicon-32.png" sizes="32x32" type="image/png"><link rel="icon" href="{root}assets/favicon.svg" sizes="any" type="image/svg+xml">'
            f'<link rel="apple-touch-icon" href="{root}assets/apple-touch-icon.png"><link rel="manifest" href="{root}site.webmanifest">'
            f'<link rel="preload" href="{root}assets/fonts/InterTight-600.woff2" as="font" type="font/woff2" crossorigin>'
            f'<link rel="preload" href="{root}assets/fonts/Newsreader-400.woff2" as="font" type="font/woff2" crossorigin><meta name="theme-color" content="#070b14"><meta name="color-scheme" content="dark">'
            f'<meta property="og:site_name" content="Full Duplex"><meta property="og:locale" content="en_GB"><meta property="og:type" content="{og_type}">'
            f'<meta property="og:title" content="{esc(ft)}"><meta property="og:description" content="{esc(description)}"><meta property="og:url" content="{url}">'
            f'<meta property="og:image" content="{og_img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'
            f'<meta property="og:image:alt" content="{esc(og_title)} (Full Duplex)">'
            f'<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="{og_img}"><meta name="twitter:image:alt" content="{esc(og_title)} (Full Duplex)"><meta name="twitter:site" content="@{X}"><meta name="twitter:title" content="{esc(ft)}"><meta name="twitter:description" content="{esc(description)}">'
            f'<link rel="alternate" type="application/rss+xml" title="Full Duplex" href="{BASE}feed.xml">'
            f'<script>try{{if(localStorage.getItem("fd_nav")==="collapsed")document.documentElement.classList.add("nav-collapsed")}}catch(e){{}}</script>'
            f'<link rel="stylesheet" href="{root}style.css">'
            f'{head_extra}{ld}</head><body{" class=" + cls if cls else ""}>')
    out = (head + header(root, current) + f'<main id=main>{body}</main>' + footer(root, sticky)
           + f'<script src="{root}assets/site.js" defer></script>{scripts}</body></html>\n')
    out = blank_external(out)
    out = re.sub(r'((?:href|src)="((?:\.\./)*)(style\.css|assets/[\w.-]+\.js))"', lambda m: f'{m[1]}?v={asset_v(m[3])}"', out)
    (ROOT / path).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / path).write_text(out)
    if index: built.append((path, lastmod))
    if search: SEARCH.append({'t': title, 'u': path[:-len('index.html')] if path.endswith('index.html') else path, 'd': description, 'x': (search_text if search_text is not None else strip_tags(re.sub(r'<(aside|section) class=["]?signal.*?</\1>', ' ', raw_body, flags=re.S)))[:6000]})
    return url

LOGO = {'@type': 'ImageObject', 'url': BASE + 'assets/logo.svg', 'width': 516, 'height': 516}  # logo A
PUBLISHER = {'@type': 'Organization', '@id': BASE + '#organization', 'name': 'Full Duplex', 'url': BASE, 'logo': LOGO, 'sameAs': [f'https://x.com/{X}']}
AUTHOR = {'@type': 'Person', '@id': BASE + 'about/#sam', 'name': SITE['author'], 'url': BASE + 'about/'}
ORG = {'@context': 'https://schema.org', **PUBLISHER, 'description': 'Independent analysis of satellite-to-phone and mobile networks.',
       'founder': AUTHOR}
PERSON = {'@context': 'https://schema.org', **AUTHOR, 'description': 'Mobile network insider with over 13 years in GSM, writing Full Duplex.',
          'knowsAbout': ['GSM', 'Mobile networks', 'MVNOs', 'Satellite-to-phone', 'Direct-to-cell'], 'worksFor': {'@id': PUBLISHER['@id']}}
def crumbs(items):
    return {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': BASE + (u[:-len('index.html')] if u.endswith('index.html') else u)} for i, (n, u) in enumerate(items)]}

# ---------------------------------------------------------------- tracker data
TRACK = json.loads((ROOT / 'data/tracker.json').read_text())
ROWS = TRACK['rows']
CLS = {'live': 'live', 'trial': 'trial', 'announced': 'ann'}
LABEL = {'live': 'Live', 'trial': 'Trial', 'announced': 'Announced'}
RANK = {'live': 3, 'trial': 2, 'announced': 1}
REGION = SITE['regions']
def provider(sat):
    for k, v in [('Starlink', 'Starlink'), ('AST', 'AST SpaceMobile'), ('Skylo', 'Skylo'), ('Lynk', 'Lynk / Elveo')]:
        if k in sat: return v
    return 'Other'
def region(r):
    if not r['iso_n3']: return 'Multi-country'
    if r['country'] not in REGION: print('WARNING: no region for', r['country'], '- add it to src/site.json regions')
    return REGION.get(r['country'], 'Other')
def country_slug(c): return slugify(c)
def the(c): return ('the ' + c) if c in ('United Kingdom', 'United States', 'Philippines') else c
COUNTRIES = {}
for r in ROWS:
    if r['iso_n3']: COUNTRIES.setdefault(r['country'], []).append(r)
def best(rows): return max((r['status'] for r in rows), key=lambda s: RANK[s])

def counts():
    c = {'live': 0, 'trial': 0, 'announced': 0}
    for r in ROWS: c[r['status']] += 1
    return c, len({r['country'] for r in ROWS if r['status'] == 'live' and r['iso_n3']}), len(COUNTRIES)
C, NLIVE_C, NCOUNTRIES = counts()

def pill(status): return f'<span class="spill s-{CLS[status]}">{LABEL[status]}</span>'
def sources_html(r): return ' · '.join(f"<a href='{s['url']}'>{s['label']}</a>" for s in r['sources'])

ISO2 = {
    '008': 'AL', '036': 'AU', '050': 'BD', '076': 'BR', '124': 'CA', '152': 'CL', '180': 'CD',
    '188': 'CR', '250': 'FR', '348': 'HU', '380': 'IT', '392': 'JP', '398': 'KZ', '404': 'KE',
    '496': 'MN', '554': 'NZ', '591': 'PA', '604': 'PE', '608': 'PH', '682': 'SA', '690': 'SC',
    '724': 'ES', '756': 'CH', '800': 'UG', '804': 'UA', '826': 'GB', '840': 'US',
    '894': 'ZM',
}
def iso_flag(iso_n3):
    code = ISO2.get(str(iso_n3).zfill(3)) if iso_n3 else None
    if not code:
        return ''
    return ''.join(chr(0x1F1E6 + ord(c) - 65) for c in code)

def deal_card(r, root='', extra=False):
    st = r.get('status') if r.get('status') in LABEL else ''
    prov = provider(r['satellite']) if r.get('satellite') else ''
    data = (f' data-status="{esc(st)}"' if st else '') + (f' data-provider="{esc(prov)}"' if prov else '')
    data += f' data-region="{esc(region(r))}"'
    if r.get('checked'):
        data += f' data-checked="{parse_human(r["checked"])}"'
    if r.get('country'):
        data += f' data-country="{esc(r["country"])}"'
    head = '<div class=deal-top>'
    if r.get('operator'):
        head += f'<h3 class=deal-op>{esc(r["operator"])}</h3>'
    if st:
        head += pill(st)
    head += '</div>'
    bits = []
    if r.get('country'):
        flag = iso_flag(r.get('iso_n3'))
        flag_html = f'<span class=deal-flag aria-hidden=true>{flag}</span> ' if flag else ''
        label = f'{flag_html}{esc(r["country"])}'
        if r.get('iso_n3'):
            bits.append(f'<span class=deal-country><a href="{root}tracker/{country_slug(r["country"])}/">{label}</a></span>')
        else:
            bits.append(f'<span class=deal-country>{label}</span>')
    if r.get('satellite'):
        bits.append(f'<span class=deal-sat><span class=sr>Satellite partner: </span>{esc(r["satellite"])}</span>')
    meta = f'<p class=deal-meta>{" ".join(bits)}</p>' if bits else ''
    svc = f'<p class=deal-svc>{esc(r["services"])}</p>' if r.get('services') else ''
    foot = []
    if r.get('checked'):
        foot.append(f'<time datetime="{parse_human(r["checked"])}">{esc(r["checked"])}</time>')
    if r.get('sources'):
        foot.append(f'<span class=deal-src>{sources_html(r)}</span>')
    foot_html = f'<p class=deal-foot>{" ".join(foot)}</p>' if foot else ''
    cls = 'deal deal-extra' if extra else 'deal'
    return f'<article class="{cls}"{data}>{head}{meta}{svc}{foot_html}</article>'

def deal_cards(root=''):
    n = len(ROWS)
    preview = 9 if n > 9 else n
    first = ''.join(deal_card(r, root) for r in ROWS[:preview])
    rest = ''.join(deal_card(r, root, extra=True) for r in ROWS[preview:])
    present = {provider(r['satellite']) for r in ROWS if r.get('satellite')}
    order = ['Starlink', 'AST SpaceMobile', 'Skylo', 'Lynk / Elveo', 'Other']
    provs = [p for p in order if p in present] + sorted(present - set(order))
    statuses = [s for s in ('live', 'trial', 'announced') if any(r.get('status') == s for r in ROWS)]
    st_chips = '<button type=button class=chip data-deal-status=all aria-pressed=true>All</button>' + ''.join(
        f'<button type=button class="chip c-{CLS[s]}" data-deal-status="{s}" aria-pressed=false>{LABEL[s]}</button>' for s in statuses)
    pr_chips = '<button type=button class=chip data-deal-provider=all aria-pressed=true>All providers</button>' + ''.join(
        f'<button type=button class=chip data-deal-provider="{esc(p)}" aria-pressed=false>{esc(p)}</button>' for p in provs)
    regs = sorted({region(r) for r in ROWS})
    opts = ''.join(f'<option>{esc(x)}</option>' for x in regs)
    more = ''
    more_path = ROOT / 'assets' / 'deals-more.html'
    if more_path.exists():
        more_path.unlink()
    if rest:
        more = (f'<p class=deals-morewrap>'
                f'<button type=button class="btn ghost" id=deals-more-btn hidden aria-expanded=false aria-controls=deals-grid>Show all {n} deals</button>'
                f'</p>')
    shown = f'{preview} of {n} deals' if rest else f'{n} deal{"s" if n != 1 else ""}'
    emb_iframe = f'<iframe src="{BASE}embed/tracker/" title="Full Duplex direct-to-cell tracker" width="100%" height="520" loading="lazy" style="border:0;border-radius:12px;max-width:100%"></iframe>'
    emb_html = f'Data: <a href="{BASE}tracker/">Full Duplex direct-to-cell tracker</a> (CC BY 4.0)'
    embed_panel = (
        f'<div id=embed-panel class=embed-panel hidden role=region aria-labelledby=embed-h>'
        f'<div class=embed-head><div><h3 id=embed-h>Embed this tracker</h3>'
        f'<p class=embed-sub>Self-contained, script-free widget with live numbers and attribution. Updates automatically.</p></div>'
        f'<button type=button class="btn ghost sm" id=embed-close aria-label="Close embed panel">Close ×</button></div>'
        f'<div class=embed-tabs role=group aria-label="Widget type">'
        f'<button type=button class=chip data-embed-kind=tracker aria-pressed=true>Tracker summary</button>'
        f'<button type=button class=chip data-embed-kind=leaderboard aria-pressed=false>Race leaderboard</button>'
        f'<a class="btn ghost sm" id=embed-preview-link href="{root}embed/tracker/" target=_blank rel=noopener>Preview widget ↗</a>'
        f'</div>'
        f'<div class=embed-field><label for=embed-code>Iframe embed code</label>'
        f'<textarea id=embed-code readonly rows=3 spellcheck=false>{esc(emb_iframe)}</textarea>'
        f'<div class=embed-actions><button type=button class="btn ghost sm" data-copy-target=embed-code>Copy iframe code</button></div></div>'
        f'<div class=embed-field><label for=embed-link>Plain HTML link (for forums, Reddit &amp; newsletters that strip iframes)</label>'
        f'<textarea id=embed-link readonly rows=2 spellcheck=false>{esc(emb_html)}</textarea>'
        f'<div class=embed-actions><button type=button class="btn ghost sm" data-copy-target=embed-link>Copy HTML link</button></div></div>'
        f'</div>'
    )
    tools = (f'<div class=t-tools><a class="btn ghost" href="{root}data/tracker.csv" download>Download CSV</a>'
             f'<a class="btn ghost" href="{root}data/tracker.json">JSON</a>'
             f'<a class="btn ghost" href="{root}compare/">Compare</a>'
             f'<button type=button class="btn ghost" id=embed-open aria-expanded=false aria-controls=embed-panel>Embed this tracker</button>'
             + share_btn(f"Direct-to-cell tracker: {C['live']} live services, {C['trial']} trials, {C['announced']} announced. Country by country, with sources.", BASE + 'tracker/') +
             f'</div>{embed_panel}'
             f'<p class=cite><strong>Cite this tracker:</strong> Full Duplex, “Direct-to-cell tracker”, last checked {TRACK["last_checked"]}, {BASE}tracker/</p>'
             f'<p class=cite>Tracker data: <a href="{SITE["data_license"]}" rel="license">CC BY 4.0</a>, credit Full Duplex.</p>'
             f'<p class=cite>Writers and newsletters: embed the tracker or leaderboard, free with credit (CC BY 4.0).</p>')
    return (f'<section class=deals id=deals aria-labelledby=deals-h>'
            f'<div class=deals-head id=tbl-h><h2 id=deals-h>Every deal, with sources</h2>'
            f'<p class=deals-lede>One card for each operator and satellite partnership in the tracker. Status, services and dates are taken from the source on the card.</p></div>'
            f'<div class="filters deals-controls" role=search aria-label="Filter deals">'
            f'<div class=f-row><label class=f-search><span class=sr>Search countries and operators</span>'
            f'<input id=t-q type=search placeholder="Search a country or operator" autocomplete=off></label>'
            f'<div class=chips role=group aria-label="Status">{st_chips}</div></div>'
            f'<div class=f-row><div class=chips role=group aria-label="Provider">{pr_chips}</div></div>'
            f'<div class=f-row><label>Region <select id=t-reg><option value="">All</option>{opts}</select></label>'
            f'<label>Sort <select id=t-sort><option value=default>Tracker order</option>'
            f'<option value=country>Country A to Z</option><option value=checked>Last checked</option>'
            f'<option value=status>Status</option></select></label>'
            f'<p id=deals-count class=deals-count role=status aria-live=polite>{shown}</p></div></div>'
            f'{tools}'
            f'<div class=deals-grid id=deals-grid>{first}{rest}</div>{more}</section>')


def stats_strip(root='', compact=False):
    items = [(C['live'], 'live services', 'live'), (NLIVE_C, 'countries with live service', 'live'), (C['trial'], 'trials', 'trial'), (C['announced'], 'announced', 'ann')]
    li = ''.join(f'<li class=s-{k}><b>{n}</b><span>{t}</span></li>' for n, t, k in items)
    return (f'<div class=stats><ul aria-label="Tracker totals">{li}</ul><p class=checked>From the <a href="{root}tracker/">Full Duplex tracker</a>, last checked '
            f'<time datetime="{parse_human(TRACK["last_checked"])}">{TRACK["last_checked"]}</time>.</p></div>')

def tracker_table(root=''):
    head = "<thead><tr><th scope=col>Country</th><th scope=col>Operator partner</th><th scope=col>Satellite provider</th><th scope=col>Status</th><th scope=col>Services</th><th scope=col>Source</th><th scope=col>Last checked</th></tr></thead>"
    rows = []
    for r in ROWS:
        c = (f"<a href='{root}tracker/{country_slug(r['country'])}/'>{r['country']}</a>" if r['iso_n3'] else r['country'])
        rows.append(f"<tr data-status='{r['status']}' data-provider='{esc(provider(r['satellite']))}' data-region='{esc(region(r))}' data-checked='{parse_human(r['checked'])}' data-country='{esc(r['country'])}'>"
                    f"<td data-label='Country'>{c}</td><td data-label='Operator partner'>{r['operator']}</td>"
                    f"<td data-label='Satellite provider'>{r['satellite']}</td><td data-label='Status' class={CLS[r['status']]}>{r['status']}</td>"
                    f"<td data-label='Services'>{r['services']}</td><td data-label='Source'>{sources_html(r)}</td><td data-label='Last checked'>{r['checked']}</td></tr>")
    return ("<!-- TRACKER-TABLE:START (generated from data/tracker.json by scripts/build.py; do not edit by hand) -->"
            "<table id=tracker-table><caption class=sr>Direct-to-cell services by country</caption>" + head + '<tbody>' + ''.join(rows) + "</tbody></table><!-- TRACKER-TABLE:END -->")

# home globe dots (precomputed so the home page needs no map libraries)
sys.dont_write_bytecode = True; sys.path.insert(0, str(ROOT / 'scripts')); import globe_dots; globe_dots.build(ROOT)

# CSV
buf = io.StringIO(); w = csv.writer(buf, lineterminator='\n')
w.writerow(['country', 'iso_n3', 'region', 'operator', 'satellite_provider', 'provider_group', 'status', 'services', 'sources', 'last_checked'])
for r in ROWS:
    w.writerow([r['country'], r['iso_n3'] or '', region(r), r['operator'], r['satellite'], provider(r['satellite']), r['status'], r['services'],
                ' | '.join(s['url'] for s in r['sources']), parse_human(r['checked'])])
(ROOT / 'data/tracker.csv').write_text(buf.getvalue())

# change log from git history of data/tracker.json
def git(*a):
    return subprocess.run(['git', '-C', str(ROOT), *a], capture_output=True, text=True, check=True).stdout
def build_changes():
    try:
        log = [l.split() for l in git('log', '--reverse', '--format=%H %cI', '--', 'data/tracker.json').splitlines() if l.strip()]
    except Exception:
        return None
    versions = [(h, d[:10], json.loads(git('show', f'{h}:data/tracker.json'))['rows']) for h, d in log]
    try:
        cur = json.loads((ROOT / 'data/tracker.json').read_text())['rows']
        if not versions or cur != versions[-1][2]: versions.append(('working-tree', date.today().isoformat(), cur))
    except Exception: pass
    key = lambda r: (r['country'], r['operator'], r['satellite'])
    out = []; prev = None
    for h, d, rows in versions:
        k = {key(r): r for r in rows}
        if prev is None:
            out.append({'date': d, 'commit': h, 'items': [{'type': 'baseline', 'text': f'Tracker published with {len(rows)} entries.'}]})
        else:
            items = []
            for x in k:
                r = k[x]; label = f"{r['country']}: {r['operator']} + {r['satellite']}"
                if x not in prev: items.append({'type': 'added', 'status': r['status'], 'country': r['country'], 'text': f"Added {label} ({r['status']})."})
                elif prev[x]['status'] != r['status']: items.append({'type': 'status', 'status': r['status'], 'country': r['country'], 'text': f"{label}: {prev[x]['status']} → {r['status']}."})
                elif {a: b for a, b in prev[x].items() if a not in ('checked', 'caps')} != {a: b for a, b in r.items() if a not in ('checked', 'caps')}:
                    items.append({'type': 'updated', 'status': r['status'], 'country': r['country'], 'text': f"Updated details for {label}."})
            for x in prev:
                if x not in k: r = prev[x]; items.append({'type': 'removed', 'status': r['status'], 'country': r['country'], 'text': f"Removed {r['country']}: {r['operator']} + {r['satellite']}."})
            if items: out.append({'date': d, 'commit': h, 'items': items})
        prev = k
    return list(reversed(out))
CH_PATH = ROOT / 'data/tracker-changes.json'
CHANGES = build_changes()
if CHANGES is None: CHANGES = json.loads(CH_PATH.read_text()) if CH_PATH.exists() else []
else: CH_PATH.write_text(json.dumps(CHANGES, ensure_ascii=False, indent=1) + '\n')

def change_id(e):
    return 'c-' + (e.get('commit') or e['date'])[:7]

def change_list(entries, root='', limit=None, anchors=False):
    out = []; n = 0
    for e in entries:
        lis = ''
        for it in e['items']:
            if limit and n >= limit: break
            tag = {'added': 'Added', 'status': 'Status', 'updated': 'Updated', 'removed': 'Removed', 'baseline': 'Launch'}[it['type']]
            c = it.get('country')
            txt = esc(it['text'])
            if c in COUNTRIES: txt = txt.replace(esc(c), f'<a href="{root}tracker/{country_slug(c)}/">{esc(c)}</a>', 1)
            lis += f'<li><span class="tag t-{it["type"]}">{tag}</span> {txt}</li>'; n += 1
        if lis:
            aid = f' id="{change_id(e)}"' if anchors else ''
            out.append(f'<li class=chg{aid}><time datetime="{e["date"]}">{human(e["date"], False)}</time><ul>{lis}</ul></li>')
        if limit and n >= limit: break
    return f'<ol class=changes>{"".join(out)}</ol>'


# ---------------------------------------------------------------- quick wins (13 Nov 2026 preview): race leaderboard, phone checker, glossary page
OGC = {'live': '#6ee79a', 'trial': '#f5c26b', 'announced': '#7f93a8', 'cyan': '#5ec8ff', 'muted': '#9fb0c3'}
def short_op(o): return re.split(r'\s*[(;]', o)[0].strip()
def status_chips(rs, n=4): return [(f'{short_op(r["operator"])} · {LABEL[r["status"]]}', OGC[r['status']]) for r in sorted(rs, key=lambda r: -RANK[r['status']])[:n]]
_J = {}
def jdata(rel):
    if rel not in _J: _J[rel] = json.loads((ROOT / rel).read_text()) if (ROOT / rel).exists() else None
    return _J[rel]
def sat_name(i):
    return (i.get('short') or i['id']).replace(' SpaceMobile', '').replace(' Direct to Cell', '').replace(' (iPhone)', '').replace(' / Elveo', '')
def sat_date_phrase(short_year=True):
    """Honest build-time date for phone-capable counts: oldest as_of among counted constellations, plus any newer checks. Never hard-coded."""
    items = [i for i in ((jdata('data/constellations.json') or {}).get('direct_to_device') or []) if i.get('count')]
    if not items:
        return ''
    newest, oldest = max(i['as_of'] for i in items), min(i['as_of'] for i in items)
    hn = human(newest, False)
    if short_year and newest[:4] == oldest[:4] and newest != oldest:
        hn = hn.rsplit(' ', 1)[0]  # '26 Nov 2026' -> '26 Nov'
    if oldest == newest:
        return f'<time datetime="{newest}">{human(newest, False)}</time>'
    stale = [i for i in items if i['as_of'] != newest]
    by = {}
    for i in stale:
        by.setdefault(i['as_of'], []).append(sat_name(i))
    parts = [f'<time datetime="{d}">{human(d, False)}</time> ({esc(", ".join(names))})'
             for d, names in sorted(by.items())]
    return '; '.join(parts) + f'; others <time datetime="{newest}">{hn}</time>'
def sat_date_text():
    return re.sub(r'<[^>]+>', '', sat_date_phrase())
def tracker_when():
    iso = parse_human(TRACK['last_checked'])
    return iso, TRACK['last_checked']
def board_dates_html(root=''):
    """Services/countries/trials/announced from the tracker; satellite column from each constellation as_of."""
    iso, label = tracker_when()
    return (f'Services, countries, trials and announced: <a href="{root}tracker/">tracker</a>, <time datetime="{iso}">{esc(label)}</time>. '
            f'Satellites: <a href="{root}launches/#cnt-h">launch tracker</a>, {sat_date_phrase()}, each count linked to its source.')
BOARD = [  # (label, tracker provider, constellations.json id, race.json series id, colour)
    ('Starlink Direct to Cell', 'Starlink', 'starlink-dtc', 'starlink-dtc', '#00cfff'),
    ('AST SpaceMobile', 'AST SpaceMobile', 'ast', 'ast', '#ff9a3c'),
    ('Skylo', 'Skylo', 'skylo', None, '#8fdbff'),
    ('Lynk / Elveo', 'Lynk / Elveo', 'lynk', 'lynk', '#6ee79a'),
    ('Globalstar (Apple)', None, 'globalstar', 'globalstar', '#b58cff')]
_working_history = {}
def working_counts_on(day):
    # Last recorded constellation counts on or before day, from the same source as today's working counts.
    if day not in _working_history:
        found = {}
        try:
            from datetime import datetime, timezone
            if git('rev-parse', '--is-shallow-repository').strip() == 'true':
                raise ValueError('full git history is needed')
            log = git('log', '--first-parent', '--format=%H %cI', '--', 'data/constellations.json').splitlines()
            for line in log:
                h, stamp = line.split()
                if datetime.fromisoformat(stamp).astimezone(timezone.utc).date().isoformat() <= day:
                    old = json.loads(git('show', f'{h}:data/constellations.json'))
                    found = {i['id']: i.get('count') for i in old.get('direct_to_device', []) if i.get('source')}
                    break
        except (OSError, subprocess.CalledProcessError, ValueError, KeyError):
            found = {}
        _working_history[day] = found
    return _working_history[day]

def board_rows():
    const = jdata('data/constellations.json'); race = jdata('data/race.json')
    ci = {i['id']: i for i in const['direct_to_device'] + const['broadband_only']}
    fr = race['frames'] if race else []
    prev = next((f for f in reversed(fr) if not f.get('final')), None); last = fr[-1] if fr else None
    week = (BUILD_DAY - timedelta(days=7)).isoformat()
    out = []
    for label, prov, cid, rid, col in BOARD:
        rs = [r for r in ROWS if prov and provider(r['satellite']) == prov]
        n = {st: sum(1 for r in rs if r['status'] == st) for st in RANK}
        live_c = sorted({r['country'] for r in rs if r['status'] == 'live' and r['iso_n3']})
        multi = [r for r in rs if not r['iso_n3'] and r['status'] == 'live']
        multi_n = sum(int(m[1]) for r in multi for m in [re.match(r'(\d+)', r['country'])] if m)
        ch = sum(1 for e in CHANGES if e['date'] >= week for it in e['items'] if prov and provider(it['text']) == prov)
        c = ci.get(cid); d = None
        # Monthly race frames count every satellite in orbit. Compare working counts only;
        # if there is no earlier working count, leave the change out.
        if rid and prev and last and c and c.get('count') is not None:
            before = working_counts_on(prev['d']).get(cid)
            # Lynk: counts recorded before 30 Dec 2026 came from McDowell's Lynk statistics page, which still counted
            # Shannon (re-entered 31 Jan 2025) and Lynk Tower 1 (re-entered 12 Mar 2026). Use the corrected GCAT
            # history in data/race.json instead, so a data correction does not show as satellites lost this month.
            if cid == 'lynk' and prev['d'] < '2026-12-30':
                rf = [f for f in fr if f['d'] <= prev['d'] and not f.get('final')]
                if rf: before = rf[-1]['v'].get('lynk')
            if isinstance(before, (int, float)):
                d = (c['count'] - before, prev['d'])
        out.append({'label': label, 'prov': prov, 'col': col, 'n': n, 'live_c': live_c, 'multi_n': multi_n, 'changes': ch, 'const': c, 'delta': d,
                    'key': (n['live'], len(live_c) + multi_n, n['trial'], n['announced'], (c or {}).get('count') or 0)})
    out.sort(key=lambda x: x['key'], reverse=True)
    return out
def country_board(k=6):
    sc = sorted(COUNTRIES.items(), key=lambda kv: (-sum(r['status'] == 'live' for r in kv[1]), -sum(r['status'] == 'trial' for r in kv[1]), -len(kv[1]), kv[0]))
    return sc[:k]
def race_board(root, compact=False):
    """'This week in the race': ranked from data/tracker.json, data/constellations.json, data/race.json and the tracker change log. No numbers of our own."""
    rows = board_rows(); const = jdata('data/constellations.json')
    tr = []
    for i, x in enumerate(rows, 1):
        c = x['const']
        if c and c.get('count') is not None:
            sat = (f'<b>{c["count"]:,}</b><a class=lb-src href="{esc(c["source"]["url"])}" title="{esc(c["source"]["label"])}, as of {human(c["as_of"])}">source</a>'
                   f'<span class=lb-d>as of {human(c["as_of"], False)}</span>')
            if x['delta'] and not compact:
                dv, dd = x['delta']; sat += f'<span class="lb-d{" up" if dv > 0 else " dn" if dv < 0 else ""}">{"+" if dv > 0 else ""}{dv} since {human(dd, False)}</span>'
        else:
            missing = 'None of its own' if c and c.get('count_display') == 'No own satellites' else 'Not disclosed' if c else 'n/a'
            sat = f'<span class=lb-na>{missing}</span>' + (f'<a class=lb-src href="{esc(c["source"]["url"])}">source</a>' if c and c.get('source') else '')
            if c and c.get('as_of'):
                sat += f'<span class=lb-d>as of {human(c["as_of"], False)}</span>'
        if x['prov']:
            cn = f'<b>{len(x["live_c"])}</b>' + (f'<span class=lb-m>+{x["multi_n"]} via partners</span>' if x['multi_n'] else '')
            live = f'<b>{x["n"]["live"]}</b>'; tri = f'{x["n"]["trial"]}'; ann = f'{x["n"]["announced"]}'
            wk = f'{x["changes"]} update{"s" if x["changes"] != 1 else ""}' if x['changes'] else '<span class=lb-na>None</span>'
        else:
            cn = live = tri = ann = '<span class=lb-na>n/a</span>'; wk = '<span class=lb-na>Apple only</span>'
        cells = (f'<td data-l="Live services">{live}</td><td data-l="Countries live">{cn}</td>'
                 + ('' if compact else f'<td data-l="Trials">{tri}</td><td data-l="Announced">{ann}</td>')
                 + f'<td data-l="Working phone satellites">{sat}</td>' + ('' if compact else f'<td data-l="Tracker updates, last 7 days">{wk}</td>'))
        tr.append(f'<tr style="--c:{x["col"]}"><td class=lb-rank>{i}</td><th scope=row><i aria-hidden=true></i>{esc(x["label"])}</th>{cells}</tr>')
    head = ('<tr><th scope=col><span class=sr>Rank</span>#</th><th scope=col>Provider</th><th scope=col>Live services</th><th scope=col>Countries live</th>'
            + ('' if compact else '<th scope=col>Trials</th><th scope=col>Announced</th>') + '<th scope=col>Working phone satellites</th>'
            + ('' if compact else '<th scope=col>Tracker updates, last 7 days</th>') + '</tr>')
    cb = ''.join(f'<li><a href="{root}tracker/{country_slug(c)}/"><span class=lb-cn>{esc(c)}</span><span class=lb-ops>'
                 + ' '.join(f'<span class="spill s-{CLS[r["status"]]}" title="{esc(r["operator"])} with {esc(r["satellite"])}">{esc(short_op(r["operator"]))}</span>' for r in sorted(rs, key=lambda r: -RANK[r['status']]))
                 + '</span></a></li>' for c, rs in country_board(4 if compact else 6))
    note = ('Ranked by live services, then countries with a live service, trials, announced deals and working phone satellites. '
            + board_dates_html(root) + ' '
            'Skylo’s “via partners” figure is the 41-country row in the tracker. Globalstar works through Apple’s own iPhone features rather than operator deals, so it has no tracker rows.')
    if compact: note = (f'Ranked by live services, then countries live. ' + board_dates_html(root) + f' <a href="{root}tracker/#lb-h">Full leaderboard</a>.')
    if compact:
        top = (f'<div class=lb-top><div><p class=kicker>This week in the race</p><h2 id=lb-h>Who’s winning satellite-to-phone</h2>'
               f'<p class=lb-dates>{board_dates_html(root)}</p></div></div>')
    else:
        # Share on X sits at the top right, level with the heading; the dates and sources run underneath.
        top = (f'<div class="lb-top lb-top-share"><p class=kicker>This week in the race</p><h2 id=lb-h>The race leaderboard</h2>'
               + share_btn('Who’s winning satellite-to-phone this week? The Full Duplex race leaderboard, with sources.', BASE + 'tracker/#lb-h')
               + f'<p class=lb-dates>{board_dates_html(root)}</p></div>')
    return (f'<section class="lboard{" compact" if compact else ""}" aria-labelledby=lb-h>' + top
            + f'<div class=lb-grid><div class="tablewrap lbwrap"><table class=lb-table><thead>{head}</thead><tbody>{"".join(tr)}</tbody></table></div>'
            f'<div class=lb-countries><h3>Most connected countries</h3><ol>{cb}</ol></div></div><p class=l-credit>{note}</p></section>')
BUILD_DAY = date.today()
# One shared "data checked" stamp, written by scripts/daily_refresh.py (daily-refresh.yml). Falls back to the build day.
REFRESH = json.loads((ROOT / 'data/refresh.json').read_text()) if (ROOT / 'data/refresh.json').exists() else {}
CHECK_DAY = REFRESH.get('date') or BUILD_DAY.isoformat()

# ---------------------------------------------------------------- articles
arts = []
for slug in SITE['article_order']:
    meta, body, _ = read_src(SRC / 'articles' / f'{slug}.html'); meta['body'] = body; arts.append(meta)
def reading_time(body): return max(1, math.ceil(len(strip_tags(body).split()) / 230))
def insert_mid(body, block):
    hs = [m.start() for m in re.finditer(r'<h2[ >]', body)]
    return body[:hs[1]] + block + body[hs[1]:] if len(hs) >= 2 else body + block
def art_meta(a):
    return f'<p class=meta><time datetime="{a["published"]}">{human(a["published"], False)}</time> · {reading_time(a["body"])} min read</p>'
def art_card(a, root='', level=3, cls='card'):
    inner = (f'<h{level}><a href="{root}articles/{a["slug"]}/">{esc(a["title"])}</a></h{level}>'
             f'<p>{esc(a["summary"])}</p>{art_meta(a)}')
    if 'feature' not in cls.split():
        return f'<article class="{cls}">{inner}</article>'
    # Lead card: approved article plate as a cover background, with a dark fade so the type stays readable.
    href = f'{root}articles/{a["slug"]}/'
    img = (f'<img class="feature-img" src="{root}assets/img/article-plate-1280.webp" '
           f'srcset="{root}assets/img/article-plate-640.webp 640w, {root}assets/img/article-plate-960.webp 960w, {root}assets/img/article-plate-1280.webp 1280w" '
           f'sizes="(min-width:900px) 50vw, 100vw" width="1280" height="512" alt="" decoding="async" loading="lazy">')
    copy = f'<h{level}>{esc(a["title"])}</h{level}><p>{esc(a["summary"])}</p>{art_meta(a)}'
    return f'<article class="{cls}"><a href="{href}">{img}<div class="feature-copy">{copy}</div></a></article>'
def mentions(a, country):
    alias = {'United Kingdom': r'\b(UK|United Kingdom|Britain)\b', 'United States': r'\b(US|USA|United States|America)\b'}
    return re.search(alias.get(country, r'\b' + re.escape(country) + r'\b'), strip_tags(a['body']))
def mention_count(a, country):
    alias = {'United Kingdom': r'\b(UK|United Kingdom|Britain)\b', 'United States': r'\b(US|USA|United States|America)\b'}
    return len(re.findall(alias.get(country, r'\b' + re.escape(country) + r'\b'), strip_tags(a['body'])))
RELATED = {  # article "Keep reading": topic-related articles, most relevant first
    'why-starship-is-a-telco-story': ['how-phone-talks-to-satellite', 'uk-d2d-race', 'where-satellite-phones-are-used'],
    'roaming-vs-esim-vs-satellite': ['o2-satellite-uk', 't-satellite-reality-check', 'how-phone-talks-to-satellite'],
    'where-satellite-phones-are-used': ['t-satellite-reality-check', 'o2-satellite-uk', 'roaming-vs-esim-vs-satellite'],
    '2g-3g-switch-off': ['where-satellite-phones-are-used', 'roaming-vs-esim-vs-satellite', 'how-phone-talks-to-satellite'],
    'how-phone-talks-to-satellite': ['o2-satellite-uk', 'why-starship-is-a-telco-story', 'roaming-vs-esim-vs-satellite'],
    'd2c-and-mvnos': ['t-satellite-reality-check', 'o2-satellite-uk', 'uk-d2d-race'],
    'o2-satellite-uk': ['uk-d2d-race', 'roaming-vs-esim-vs-satellite', 'how-phone-talks-to-satellite'],
    't-satellite-reality-check': ['where-satellite-phones-are-used', 'roaming-vs-esim-vs-satellite', 'uk-d2d-race'],
    'uk-d2d-race': ['o2-satellite-uk', 'why-starship-is-a-telco-story', 't-satellite-reality-check'],
}
def faq_items(body):
    """Visible FAQ on an article: <section class="faq"> with <h3>question</h3><p>answer</p> pairs. Used for FAQPage JSON-LD."""
    m = re.search(r'<section class="faq"[^>]*>(.*?)</section>', body, re.S)
    if not m: return []
    return [(strip_tags(q), strip_tags(ans)) for q, ans in re.findall(r'<h3[^>]*>(.*?)</h3>\s*<p>(.*?)</p>', m.group(1), re.S)]

PC_SIZES = '(min-width:1200px) 470px, (min-width:900px) 350px, (min-width:600px) 520px, 96vw'

def phone_card_gallery(root):
    alts = json.loads((SRC / 'phone-satellite-cards.json').read_text())
    slides = []
    for n, alt in enumerate(alts, 1):
        base = f'{root}assets/img/phone-satellite/card-{n}'
        srcset = ', '.join(f'{base}-{w}.webp {w}w' for w in (360, 720, 1080))
        loading = 'loading="eager" fetchpriority="high"' if n == 1 else 'loading="lazy"'
        slides.append(
            f'<li class="pc-slide"><div class="pc-slide-inner" role="group" aria-roledescription="slide" aria-label="{n} of {len(alts)}">'
            f'<picture><source type="image/avif" srcset="' + ', '.join(f'{base}-{w}.avif {w}w' for w in (360, 720, 1080)) + f'" sizes="{PC_SIZES}">'
            f'<img src="{base}-720.webp" srcset="{srcset}" '
            f'sizes="{PC_SIZES}" '
            f'width="720" height="900" alt="{esc(alt)}" {loading} decoding="async"></picture></div></li>')
    return (
        '<section class="pc-gallery" aria-roledescription="carousel" aria-labelledby="pc-title">'
        '<div class="pc-bar"><h2 class="pc-title" id="pc-title">See it in four cards</h2>'
        '<div class="pc-controls" hidden>'
        '<button class="btn ghost" type="button" data-pc-prev aria-controls="pc-track" aria-label="Previous cards"><span aria-hidden="true">←</span></button>'
        '<span class="pc-count" aria-live="polite" aria-atomic="true">1 / 4</span>'
        '<button class="btn ghost" type="button" data-pc-next aria-controls="pc-track" aria-label="Next cards"><span aria-hidden="true">→</span></button>'
        '</div></div>'
        '<ul class="pc-track" role="list" id="pc-track" tabindex="0" aria-label="Picture cards. Use the left and right arrow keys to change cards.">'
        + ''.join(slides) + '</ul><div class="pc-links" id="pc-links"><a class="btn" href="/check/">Check your phone</a><a class="btn ghost" href="/#get-signal">Get Signal free</a></div></section>'
        f'<script src="{root}assets/phone-satellite-cards.js" defer></script>')

def article_heading(a):
    if a['slug'] == 'how-phone-talks-to-satellite':
        first, sep, second = a['title'].partition('? ')
        if sep:
            return f'{esc(first + sep)}<span class="pc-title-sub">{esc(second)}</span>'
    return esc(a['title'])

for i, a in enumerate(arts):
    path = f"articles/{a['slug']}/index.html"; url = BASE + path[:-len('index.html')]; root = '../../'
    dates = f"<time datetime=\"{a['published']}\">{human(a['published'])}</time>"
    if a.get('updated'): dates += f" · Updated <time datetime=\"{a['updated']}\">{human(a['updated'])}</time>"
    by_slug = {b['slug']: b for b in arts}
    related = [by_slug[x] for x in RELATED.get(a['slug'], []) if x in by_slug and x != a['slug']][:3] or ([b for b in arts if b is not a][:3] if i else arts[1:4])
    body = (f'<article class=post><header class=art-head><p class=kicker><a href="{root}articles/">Analysis</a></p><h1>{article_heading(a)}</h1>'
            f'<p class=dek>{esc(a["summary"])}</p>'
            f'<div class=byline><p>By <a href="{root}about/">{esc(SITE["author"])}</a> · {dates} · {reading_time(a["body"])} min read</p>{share_btn(a["title"], url)}</div></header>' +
            (phone_card_gallery(root) if a.get("picture_cards") else f'<figure class=art-plate><img src="{root}assets/img/article-plate-1280.webp" srcset="{root}assets/img/article-plate-640.webp 640w, {root}assets/img/article-plate-960.webp 960w, {root}assets/img/article-plate-1280.webp 1280w" sizes="(min-width:860px) 820px, 100vw" width="1280" height="512" alt="" decoding="async" fetchpriority="high"></figure>') +
            f'<div class=prose>' + insert_mid(a['body'], signal_block(root, 'mid-article', 'mid')) + '</div>'
            f'<div class=share-end><p>Found this useful? Share it, or follow us for daily updates.</p>{share_btn(a["title"], url)}{follow_btn()}</div></article>'
            + sources_box(root, path)
            + signal_block(root, 'end-article')
            + f'<section class=related aria-labelledby=rel-h><h2 id=rel-h>Keep reading</h2><div class=grid3>{"".join(art_card(b, root) for b in related)}</div></section>')
    ld = [{'@context': 'https://schema.org', '@type': 'NewsArticle', 'headline': a['title'], 'description': a['description'],
           'datePublished': a['published'], 'dateModified': a.get('updated', a['published']), 'author': AUTHOR,
           'publisher': PUBLISHER, 'mainEntityOfPage': url, 'inLanguage': 'en-GB', 'image': [f"{BASE}assets/og/v2/articles-{a['slug']}.jpg"]},
          crumbs([('Home', ''), ('Articles', 'articles/'), (a['short_title'], path)])]
    if faq_items(a['body']):
        ld.append({'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
            {'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': ans}} for q, ans in faq_items(a['body'])]})
    page(path=path, title=a['title'], description=a['description'], body=body, root=root, og_type='article', jsonld=ld, current='articles/index.html',
         full_title=f"{a['short_title']} | Full Duplex", lastmod=a.get('updated', a['published']), cls='is-article', search_text=strip_tags(a['body']), og=('Analysis', a['title'], [(f'By {SITE["author"]}', OGC['cyan']), (f'{reading_time(a["body"])} min read', OGC['muted'])]), gloss=True,
         head_extra=f'<meta property="article:published_time" content="{a["published"]}"><meta property="article:author" content="{esc(SITE["author"])}">' + (f'<link rel="preload" as="image" type="image/avif" imagesrcset="' + ', '.join(f'{root}assets/img/phone-satellite/card-1-{w}.avif {w}w' for w in (360, 720, 1080)) + f'" imagesizes="{PC_SIZES}" fetchpriority="high">' if a.get("picture_cards") else '') + (f'<style>{(ROOT / "assets/phone-satellite-cards.css").read_text().strip()}</style>' if a.get("picture_cards") else '') + (f'<style>{(ROOT / "assets/signal-chart.css").read_text().strip()}</style>' if a.get("signal_chart") else '') + (f'<link rel="stylesheet" href="{root}assets/starship-film.css">' if a['slug'] == 'why-starship-is-a-telco-story' else ''))

# articles index
body = (f'<header class=page-head><p class=kicker>Analysis</p><h1>Articles</h1><p class=lede>Plain-English analysis of direct-to-cell, satellite-to-phone and mobile networks, from a mobile network insider with over 13 years in GSM.</p></header>'
        f'<div class=grid3>{"".join(art_card(a, "../", 2) for a in arts)}</div>' + signal_block('../', 'articles-index'))
page(og=('Analysis', 'All articles'), path='articles/index.html', title='Articles', description='All Full Duplex analysis: direct-to-cell, satellite-to-phone, 2G/3G switch-off, MVNOs and the future of mobile networks.',
     body=body, root='../', current='articles/index.html', lastmod=max(a.get('updated', a['published']) for a in arts), search=False)

# ---------------------------------------------------------------- simple pages
for p in ['about', 'sponsor', 'privacy']:
    meta, body, scripts = read_src(SRC / 'pages' / f'{p}.html')
    body = f'<div class=prose-page>{body}</div>'
    if p == 'about': body += f'<p class=follow-row>{follow_btn()}</p>' + signal_block('../', 'about')
    if p == 'sponsor': body += signal_block('../', 'sponsor', heading='See the newsletter sponsors would appear in')
    ld = [{'@context': 'https://schema.org', '@type': 'AboutPage', 'url': BASE + 'about/', 'name': 'About Full Duplex', 'about': {'@id': PUBLISHER['@id']}, 'mainEntity': {'@id': AUTHOR['@id']}}, PERSON, ORG] if p == 'about' else None
    page(path=f'{p}/index.html', title=meta['title'], description=meta['description'], body=body, root='../', current=f'{p}/index.html', jsonld=ld, sticky=(p != 'privacy'), search_text=strip_tags(read_src(SRC / 'pages' / f'{p}.html')[1]))

meta, body, scripts = read_src(SRC / 'pages' / 'disclosure.html')
page(path='disclosure/index.html', title=meta['title'], description=meta['description'], body=f'<div class=prose-page>{body}</div>', root='../', current='disclosure/index.html', search_text=strip_tags(body))

meta, body, scripts = read_src(SRC / 'pages' / 'constellation.html')
body = body + f'<div class=share-end><p>Beat your score? Challenge someone.</p>{share_btn("I just played Constellation: deploy direct-to-cell satellites before time runs out.", BASE + "play/constellation/", "Share the game on X")}{follow_btn()}</div>' + signal_block('../../', 'game')
page(og=('Play', 'Constellation: deploy direct-to-cell satellites'), path='play/constellation/index.html', title=meta['title'], description=meta['description'], body=body, root='../../', cls='is-game',
     head_extra=meta['head_extra'], scripts=scripts, viewport=meta['viewport'], full_title='Constellation — deploy D2C satellites | Full Duplex')

# ---------------------------------------------------------------- tracker
meta, tbody, tscripts = read_src(SRC / 'pages' / 'tracker.html')
country_links = ''.join(f'<a class="cc s-{CLS[best(rs)]}" href="{country_slug(c)}/">{esc(c)}</a>' for c, rs in sorted(COUNTRIES.items()))
# The old country table used to sit under the map as well as the deal cards, so the
# same 36 partnerships appeared twice. The cards are now the single list: they keep
# the sources, checked dates, search, region, sort, CSV/JSON and cite tools that
# only the table used to have. #tbl-h stays on the cards heading so old links still land.
tbody = tbody.replace('<!--TRACKER-TABLE-->', '')
tbody = re.sub(r'<span id=tracker-checked>.*?</span>', f"<span id=tracker-checked>{TRACK['last_checked']}</span>", tbody)
tbody = tbody.replace('<h1>Direct-to-cell around the world</h1>', '<header class=page-head><p class=kicker>Tracker</p><h1>Direct-to-cell around the world</h1><p class=lede>Starlink Direct to Cell countries and other satellite-to-phone services, country by country.</p><p class=cmp-link>What can each live service actually do? <a href="../compare/">Compare satellite-to-phone services side by side</a>: texts, apps, calls, emergency use and price.</p></header>' + stats_strip('../') + race_board('../'), 1)
tbody = tbody.replace('</section><p class=note>Spotted a change?', '</section>' + signal_block('../', 'tracker', heading='Get told when this map changes',
    intro=f"{C['live']} live services, {NLIVE_C} countries, last checked {TRACK['last_checked']}. Signal is the Friday email when those numbers move.", label='Get told when this map changes') + deal_cards('../') + '<p class=note>Spotted a change?', 1)
assert 'data-su="tracker"' in tbody, 'tracker: map section not found for the Signal block'
assert 'id=deals-h' in tbody, 'tracker: deal cards section missing'
assert 'id=tbl-h' in tbody, 'tracker: #tbl-h anchor missing on the deal cards'
assert 'id=tracker-table' not in tbody, 'tracker: old country table should have been removed'
tbody += (f'<section aria-labelledby=bc-h><h2 id=bc-h>Browse by country</h2><div class=cclist>{country_links}</div></section>'
          f'<p class=note>Next satellites going up: see the <a href="../launches/">launch tracker</a> for upcoming SpaceX, AST SpaceMobile and other direct-to-cell launches, and how many phone-capable satellites each operator has in orbit.</p>'
          f'<section aria-labelledby=ch-h><h2 id=ch-h>What changed</h2>{change_list(CHANGES, "../", 8)}<p><a href="changes/">Full change log</a></p></section>')
ld = [{'@context': 'https://schema.org', '@type': 'Dataset', 'name': 'Full Duplex direct-to-cell tracker', 'description': meta['description'],
       'url': BASE + 'tracker/', 'creator': PUBLISHER, 'license': SITE['data_license'], 'isAccessibleForFree': True, 'inLanguage': 'en-GB', 'dateModified': parse_human(TRACK['last_checked']),
       'distribution': [{'@type': 'DataDownload', 'encodingFormat': 'text/csv', 'contentUrl': BASE + 'data/tracker.csv'},
                        {'@type': 'DataDownload', 'encodingFormat': 'application/json', 'contentUrl': BASE + 'data/tracker.json'}]}]
page(og=('Tracker', 'Direct-to-cell around the world', [(f"{C['live']} live", OGC['live']), (f"{C['trial']} trials", OGC['trial']), (f"{C['announced']} announced", OGC['announced']), (f'{NLIVE_C} countries live', OGC['cyan'])]), path='tracker/index.html', title=meta['title'], description=meta['description'], body=tbody, root='../', current='tracker/index.html', cls='is-tracker',
     head_extra=meta['head_extra'] + f'<link rel="alternate" type="application/rss+xml" title="Full Duplex — Tracker changes" href="{BASE}tracker/changes/feed.xml">' + '<link rel="preload" as="image" href="../assets/img/tracker-map-640.webp" media="(max-width:699px)"><link rel="preload" as="image" href="../assets/img/tracker-map-1280.webp" media="(min-width:700px)">', scripts=tscripts + '<script defer src="../assets/deal-filters.js"></script>', jsonld=ld, lastmod=parse_human(TRACK['last_checked']), sources=['src/pages/tracker.html', 'data/tracker.json'],
     search_text=meta['description'] + ' ' + ' '.join(f"{r['country']} {r['operator']} {r['satellite']} {r['status']}. {strip_tags(r['services'])}." for r in ROWS))

COUNTRY_H1 = {'United States': 'T-Mobile T-Satellite and satellite-to-phone in the United States',
              'United Kingdom': 'O2 Satellite and satellite-to-phone in the United Kingdom'}

# country pages
for c, rs in sorted(COUNTRIES.items()):
    slug = country_slug(c); path = f'tracker/{slug}/index.html'; root = '../../'
    b = best(rs); n = {s: sum(1 for r in rs if r['status'] == s) for s in RANK}
    parts = ', '.join(f"{n[s]} {s}" for s in ['live', 'trial', 'announced'] if n[s])
    checked = max(parse_human(r['checked']) for r in rs)
    ops = '; '.join(f"{r['operator']} with {r['satellite']} ({r['status']})" for r in rs)
    desc = f"Satellite-to-phone in {the(c)}: {ops}. Status, services and sources, last checked {human(checked)}."
    if len(desc) > 160: desc = f"Satellite-to-phone in {the(c)}: {len(rs)} direct-to-cell partnerships tracked ({parts}). Status, services and sources, last checked {human(checked)}."
    cards = ''.join(f'<article class="card op"><div class=op-head><h2>{r["operator"]} <span class=plus>+</span> {r["satellite"]}</h2>{pill(r["status"])}</div>'
                    f'<p>{r["services"]}</p><p class=meta>Source: {sources_html(r)} · Last checked {r["checked"]}</p></article>' for r in rs)
    lead = {'United Kingdom': 'o2-satellite-uk', 'United States': 't-satellite-reality-check'}.get(c)  # lead with the service explainer readers search for
    rel = sorted((a for a in arts if mentions(a, c)), key=lambda a: (a['slug'] != lead, -mention_count(a, c), arts.index(a)))[:3]
    if c == 'United Kingdom':  # the UK race sits beside the O2 service explainer
        race = next((a for a in arts if a['slug'] == 'uk-d2d-race'), None)
        if race and race not in rel: rel = rel[:1] + [race] + rel[1:]
    relh = f'<section aria-labelledby=rel-h><h2 id=rel-h>Related analysis</h2><div class=grid3>{"".join(art_card(a, root) for a in rel)}</div></section>' if rel else ''
    chg = [{'date': e['date'], 'items': [it for it in e['items'] if it.get('country') == c]} for e in CHANGES]
    chg = [e for e in chg if e['items']]
    chh = f'<section aria-labelledby=ch-h><h2 id=ch-h>Changes for {esc(c)}</h2>{change_list(chg, root)}</section>' if chg else ''
    body = (f'<nav class=crumbs aria-label=Breadcrumb><a href="{root}tracker/">Tracker</a> <span aria-hidden=true>/</span> <span aria-current=page>{esc(c)}</span></nav>'
            f'<header class=page-head><p class=kicker>{esc(REGION.get(c, ""))} · {pill(b)}</p><h1>{esc(COUNTRY_H1.get(c, f'Satellite-to-phone in {the(c)}'))}</h1>'
            f'<p class=lede>{len(rs)} direct-to-cell partnership{"s" if len(rs) > 1 else ""} tracked in {esc(the(c))}: {parts}. Last checked {human(checked)}.</p>'
            + ('<p class=lede>O2 Satellite runs on Starlink Direct to Cell, so a normal O2 phone can connect to a satellite where there is no mobile coverage.</p>' if c == 'United Kingdom' else '')
            + ('<p class=cmp-link>Which phones work with T-Mobile T-Satellite? See the <a href="../../check/t-satellite/">T-Satellite compatible phones list</a>.</p>' if c == 'United States' else '')
            + f'<p class=row-cta>{share_btn(f"Satellite-to-phone in {the(c)}: who is live, trialling or announced, with sources.", BASE + path[:-10])}<button type=button class="btn ghost copy-link" data-copy="{BASE}{path[:-10]}">Copy link</button><a class="btn ghost" href="{root}tracker/">All countries</a><a class="btn ghost" href="{root}check/?c={slug}">Check your phone in {esc(the(c))}</a></p></header>'
            f'{cards}<p class=note>Status reflects what the source says on the date checked. Multi-country services such as Skylo are listed on the <a href="{root}tracker/">main tracker</a>.</p>'
            f'<div class=cite-box><p class=cite><strong>Cite this page:</strong> Full Duplex, “Satellite-to-phone in {esc(the(c))}”, checked {human(checked)}, {BASE}{path[:-10]}</p>'
            f'<p class=cite>Tracker data: <a href="{SITE["data_license"]}" rel="license">CC BY 4.0</a>, credit Full Duplex.</p></div>'
            + signal_block(root, 'tracker-country', heading=f'Get told when {esc(the(c))} changes', content=slug, label=f'Get told when {the(c)} changes',
                           intro=f'Live, trial and announced satellite-to-phone services in {esc(the(c))}, with the sources. One email a week, when the row moves.')
            + f'{chh}{relh}')
    ld = [crumbs([('Home', ''), ('Tracker', 'tracker/'), (c, path[:-10])])]
    page(og=('Tracker', f'Satellite-to-phone in {the(c)}', status_chips(rs)), path=path, title=f'Satellite-to-phone in {the(c)}', description=desc, body=body, root=root, current='tracker/index.html', jsonld=ld, lastmod=checked,
         search_text=' '.join(f"{r['operator']} with {r['satellite']}: {r['status']}. {strip_tags(r['services'])}." for r in rs))

# change log page + RSS feed
body = (f'<nav class=crumbs aria-label=Breadcrumb><a href="../../tracker/">Tracker</a> <span aria-hidden=true>/</span> <span aria-current=page>Changes</span></nav>'
        f'<header class=page-head><p class=kicker>Tracker</p><h1>Tracker change log</h1><p class=lede>Every change to the direct-to-cell tracker, newest first. Generated from the tracker data’s history.</p>'
        f'<p class=row-cta><a class="btn ghost" href="feed.xml">RSS feed</a><a class="btn ghost" href="../../tracker/">Back to tracker</a></p></header>'
        + change_list(CHANGES, '../../', anchors=True) + signal_block('../../', 'tracker-changes', heading='Get tracker changes in Signal', intro='Signal rounds up what changed in the tracker every week.'))
page(og=('Tracker', 'Tracker change log'), path='tracker/changes/index.html', title='Tracker change log', description='Every change to the Full Duplex direct-to-cell tracker: new launches, trials and status changes, newest first.',
     body=body, root='../../', current='tracker/index.html', lastmod=CHANGES[0]['date'] if CHANGES else None,
     head_extra=f'<link rel="alternate" type="application/rss+xml" title="Full Duplex — Tracker changes" href="{BASE}tracker/changes/feed.xml">',
     search_text=' '.join(it['text'] for e in CHANGES for it in e['items']))

def _ch_desc(e):
    return '\n'.join(f'- {it["text"]}' for it in e['items']) if len(e['items']) > 1 else e['items'][0]['text']

ch_items = ''.join(
    f'<item><title>{esc("Tracker changes, " + human(e["date"], False))}</title>'
    f'<link>{BASE}tracker/changes/#{change_id(e)}</link>'
    f'<guid isPermaLink="true">{BASE}tracker/changes/#{change_id(e)}</guid>'
    f'<pubDate>{rfc822(e["date"], 12)}</pubDate>'
    f'<description>{esc(_ch_desc(e))}</description></item>'
    for e in CHANGES if e.get('items')
)
ch_last = rfc822(CHANGES[0]['date'], 12) if CHANGES else rfc822(BUILD_DAY.isoformat(), 12)
(ROOT / 'tracker/changes/feed.xml').write_text(
    '<?xml version="1.0" encoding="UTF-8"?>\n'
    f'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>'
    f'<title>Full Duplex — Tracker changes</title>'
    f'<link>{BASE}tracker/changes/</link>'
    f'<atom:link href="{BASE}tracker/changes/feed.xml" rel="self" type="application/rss+xml"/>'
    f'<description>Every change to the Full Duplex direct-to-cell tracker: new launches, trials and status changes, newest first.</description>'
    f'<language>en-gb</language><lastBuildDate>{ch_last}</lastBuildDate>'
    f'{ch_items}</channel></rss>\n'
)

# embeddable widgets (noindex,follow; canonical to /tracker/; excluded from sitemap and search-index)
def embed_links_blank(h):
    def fix(m):
        tag = m[0]
        if not re.search(r'\starget=', tag): tag = tag[:-1] + ' target=_blank>'
        if re.search(r'\srel=', tag):
            tag = re.sub(r'\srel=("[^"]*"|\S+)', lambda r: ' rel="' + ' '.join(dict.fromkeys(r[1].strip('"').split() + ['noopener'])) + '"', tag)
        else:
            tag = tag[:-1] + ' rel="noopener">'
        return tag
    return re.sub(r'<a\s[^>]*?href="[^"]+"[^>]*>', fix, h)

def write_embed(slug, title, inner):
    out_dir = ROOT / 'embed' / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    css_href = f'../../style.css?v={asset_v("style.css")}'
    doc = (
        f'<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{esc(title)} | Full Duplex</title>'
        f'<meta name="robots" content="noindex,follow"><link rel="canonical" href="{BASE}tracker/">'
        f'<meta name="theme-color" content="#070b14"><meta name="color-scheme" content="dark">'
        f'<link rel="stylesheet" href="{css_href}"></head><body class="is-embed">'
        f'<div class="emb-wrap">'
        f'<header class="emb-head">'
        f'<a class="logo" href="{BASE}tracker/" target="_blank" rel="noopener">{LOGO_MARK}<span class="logo-t">Full<span>Duplex</span></span></a>'
        f'<div class="emb-meta"><span class="emb-title">{esc(title)}</span>'
        f'<span class="emb-date">Last checked <time datetime="{parse_human(TRACK["last_checked"])}">{TRACK["last_checked"]}</time></span></div>'
        f'</header>'
        f'<main class="emb-main">{embed_links_blank(inner)}</main>'
        f'<footer class="emb-foot">'
        f'<span>Data by <a href="{BASE}tracker/" target="_blank" rel="noopener">Full Duplex</a> · '
        f'<a href="{SITE["data_license"]}" rel="license noopener" target="_blank">CC BY 4.0</a></span>'
        f'<a class="emb-more" href="{BASE}tracker/" target="_blank" rel="noopener">Full tracker →</a>'
        f'</footer></div></body></html>\n'
    )
    (out_dir / 'index.html').write_text(doc)

# /embed/tracker/: stats_strip totals + compact live services by country
live_by_country = []
for c, rs in sorted(COUNTRIES.items()):
    lrs = [r for r in rs if r['status'] == 'live']
    if not lrs: continue
    ops = ', '.join(f'{short_op(r["operator"])} ({provider(r["satellite"])})' for r in lrs)
    live_by_country.append(
        f'<li><a href="{BASE}tracker/{country_slug(c)}/"><b>{esc(c)}</b><span>{esc(ops)}</span></a></li>'
    )
multi_live = [r for r in ROWS if not r['iso_n3'] and r['status'] == 'live']
for r in multi_live:
    live_by_country.append(
        f'<li><a href="{BASE}tracker/"><b>{esc(r["country"])}</b><span>{esc(short_op(r["operator"]))} ({esc(provider(r["satellite"]))})</span></a></li>'
    )
emb_tracker_body = (
    stats_strip(BASE)
    + f'<section class="emb-live" aria-labelledby="emb-live-h"><h2 id="emb-live-h">Live services by country ({NLIVE_C} countries, {C["live"]} services)</h2>'
    + f'<ul class="emb-clist">{"".join(live_by_country)}</ul></section>'
)
write_embed('tracker', 'Direct-to-cell tracker', emb_tracker_body)

# /embed/leaderboard/: race leaderboard table with honest as-of dates preserved
lb_html = race_board(BASE, compact=False)
lb_html = re.sub(r'<a class="btn ghost" href="https://x\.com/intent/post\?[^"]*"[^>]*>Share on X</a>', '', lb_html, count=1)
write_embed('leaderboard', 'Direct-to-cell race leaderboard', lb_html)

# ---------------------------------------------------------------- launches (data/launches.json from scripts/fetch_launches.py)
from datetime import datetime, timezone, timedelta
LDATA = json.loads((ROOT / 'data/launches.json').read_text()) if (ROOT / 'data/launches.json').exists() else {'fetched_at': None, 'launches': []}
sys.path.insert(0, str(ROOT / 'scripts')); import launch_overrides
launch_overrides.apply(LDATA['launches'])  # sourced corrections over Launch Library 2 (data/launch-overrides.json)
CONST = json.loads((ROOT / 'data/constellations.json').read_text())
SATS = json.loads((SRC / 'satellites.json').read_text())  # /satellites/ content + payload-card stats
LTAGS = json.loads((ROOT / 'data/launch-tags.json').read_text()).get('overrides', {}) if (ROOT / 'data/launch-tags.json').exists() else {}
def iso_dt(s): return datetime.fromisoformat(s.replace('Z', '+00:00'))
BUILD_NOW = datetime.now(timezone.utc)
TAG = {  # label, css class, why it matters for your phone (plain English, no hype)
    'starlink-dtc': ('Starlink Direct to Cell', 'dtc', 'Adds satellites that talk straight to ordinary phones through partner networks such as T-Mobile and One NZ. More of them means more frequent passes overhead and fewer gaps for texts and app data where there’s no signal.'),
    'starlink': ('Starlink', 'sl', 'These serve Starlink dishes, not phones directly. More of them mainly adds broadband capacity, including links some mobile networks use to connect remote masts.'),
    'ast': ('AST SpaceMobile', 'ast', 'Each BlueBird adds coverage for AST’s partner networks, such as AT&T, Verizon and Vodafone. AST says it needs about 45 in orbit before service moves beyond intermittent coverage.'),
    'amazon-leo': ('Amazon Leo · broadband', 'leo', 'Amazon Leo is broadband for dishes, not phones. It matters to telcos as a rival to Starlink for backhaul and business links, not as a phone-to-satellite service.'),
    'd2d-other': ('Other direct-to-device', 'd2d', 'Another phone-to-satellite network. Whether your phone can use it depends on your handset and your mobile operator’s deals.'),
    'other': ('Other', 'oth', 'Not a phone-satellite launch. Listed so you can see everything SpaceX and its rivals are flying.'),
}
WHO = [('all', 'All'), ('phone', 'Phone satellites'), ('spacex', 'SpaceX'), ('ast', 'AST SpaceMobile'), ('amazon-leo', 'Amazon Leo'), ('lynk', 'Lynk / Elveo'), ('others', 'Others')]
EMPTY = {'lynk': 'No Lynk or Elveo launches are listed right now. Elveo says it will start launching its new satellites in Q4 2027.'}
def ltext(l): return ' '.join(str(l.get(k) or '') for k in ('name', 'mission', 'mission_description'))
def classify(l):
    if l['id'] in LTAGS: return LTAGS[l['id']]['tag']
    t = ltext(l)
    if re.search(r'BlueBird|AST SpaceMobile', t): return 'ast'
    if re.search(r'Amazon Leo|Kuiper', t): return 'amazon-leo'
    if re.search(r'\bLynk\b|Elveo|Omnispace|Globalstar', t): return 'd2d-other'
    if re.search(r'Starlink', l['name'] + ' ' + (l.get('mission') or '')):
        # Direct to Cell only when the source text says so (or a sourced override in data/launch-tags.json)
        return 'starlink-dtc' if re.search(r'direct[- ]to[- ]cell|\bDTC\b|direct[- ]to[- ]cell', t, re.I) else 'starlink'
    return 'other'
def who(l, tag):
    w = []
    if l.get('provider') == 'SpaceX' or tag in ('starlink', 'starlink-dtc'): w.append('spacex')
    if tag == 'ast': w.append('ast')
    if tag == 'amazon-leo': w.append('amazon-leo')
    if re.search(r'\bLynk\b|Elveo|Omnispace', ltext(l)): w.append('lynk')
    if tag in ('starlink-dtc', 'ast', 'd2d-other'): w.append('phone')
    if (tag == 'd2d-other' and 'lynk' not in w) or (tag == 'other' and l.get('provider') != 'SpaceX'): w.append('others')
    return w
PRECISE = ('Second', 'Minute', 'Hour')
# ---- launch times (BB-2). Every time on a launch card comes from ONE UTC instant in data/launches.json
# (net / window_start / window_end, all ISO with Z). We print it three ways: UTC, UK time (GMT or BST from the
# Europe/London rules, never a fixed offset) and the launch site's local time (IANA zone per site).
from zoneinfo import ZoneInfo
UTC_Z = ZoneInfo('UTC'); UK_Z = ZoneInfo('Europe/London')
# Launch site -> IANA zone. Launch Library 2's own location.timezone_name (l['tz'], stored by fetch_launches.py) wins;
# this list covers older cached data and any site LL2 leaves blank. Unknown site = no local line (never a guess).
SITE_TZ = [(r'\bFL, USA|Florida|Cape Canaveral|Kennedy Space', 'America/New_York'), (r'\bCA, USA|California|Vandenberg', 'America/Los_Angeles'),
           (r'\bTX, USA|Texas|Starbase|Boca Chica', 'America/Chicago'), (r'\bVA, USA|Wallops', 'America/New_York'), (r'\bAK, USA|Kodiak|Alaska', 'America/Anchorage'),
           (r'\bNM, USA|Spaceport America', 'America/Denver'), (r'Kwajalein|Marshall Islands', 'Pacific/Kwajalein'), (r'French Guiana|Kourou|Guiana Space', 'America/Cayenne'),
           (r'New Zealand|Mahia|Rocket Lab LC-1', 'Pacific/Auckland'), (r'Baikonur|Kazakhstan', 'Asia/Almaty'), (r'Plesetsk|Russian Federation|Russia', 'Europe/Moscow'),
           (r'Vostochny', 'Asia/Yakutsk'), (r'Jiuquan|Xichang|Taiyuan|Wenchang|Haiyang|China|Yellow Sea', 'Asia/Shanghai'), (r'Tanegashima|Uchinoura|Japan|Taiki', 'Asia/Tokyo'),
           (r'Satish Dhawan|Sriharikota|India', 'Asia/Kolkata'), (r'Naro|South Korea|Republic of Korea', 'Asia/Seoul'), (r'Palmachim|Israel', 'Asia/Jerusalem'),
           (r'Semnan|Shahroud|Iran', 'Asia/Tehran'), (r'SaxaVord|Shetland|Sutherland|Cornwall|United Kingdom', 'Europe/London'), (r'And(ø|o)ya|Norway', 'Europe/Oslo'),
           (r'Esrange|Sweden', 'Europe/Stockholm'), (r'Woomera|Bowen|Australia', 'Australia/Adelaide'), (r'Alc[aâ]ntara|Brazil', 'America/Sao_Paulo')]
# Abbreviations that clash or that tzdata only gives as a number.
TZ_ABBR = {'Asia/Shanghai': 'CST China', 'Asia/Kolkata': 'IST India', 'Asia/Jerusalem': None}
def site_zone(l):
    if l.get('tz'):
        try: return ZoneInfo(l['tz'])
        except Exception: pass
    t = f"{l.get('location') or ''} {l.get('pad') or ''}"
    for pat, z in SITE_TZ:
        if re.search(pat, t, re.I): return ZoneInfo(z)
    return None
def zabbr(dt, z):
    key = getattr(z, 'key', '')
    if TZ_ABBR.get(key): return TZ_ABBR[key]
    a = dt.tzname() or ''
    if a[:1] in '+-' or not a:  # tzdata has no letters for this zone: show the offset, e.g. UTC-3
        off = dt.utcoffset(); m = int(off.total_seconds() // 60); sg = '+' if m >= 0 else '−'; m = abs(m)
        return f'UTC{sg}{m // 60}' + (f':{m % 60:02d}' if m % 60 else '')
    return a
def long_day(d): return d.strftime('%a, %-d %b %Y')
def time_lines(l):
    """-> one-line launch time text for a precise launch, all from the same UTC instants:
    'Sun, 29 Nov 2026 · LW 04:39–08:39 (UTC) · 04:39–08:39 (GMT) · 20:39–00:39 (PST) Sat, 28 Nov 2026'
    or 'Sun, 29 Nov 2026 · T-0 15:47 (UTC) · 15:47 (GMT) · 10:47 (EST)'. LW = launch window.
    The UK and launch-site parts add their own date only when it differs from the UTC date."""
    net = iso_dt(l['net']); ws, we = l.get('window_start'), l.get('window_end')
    a = iso_dt(ws) if ws else None; b = iso_dt(we) if we else None
    win = bool(a and b and b > a) and l['precision'] != 'Hour'
    start = a if win else net
    day = start.astimezone(UTC_Z).date()
    def part(z, label):
        x = start.astimezone(z)
        if win: t = f'{x:%H:%M}–{b.astimezone(z):%H:%M} ({label})'
        elif l['precision'] == 'Hour': t = f'{x:%H}:00 ({label})'
        else: t = f'{x:%H:%M} ({label})'
        return t + (f' {long_day(x)}' if x.date() != day else '')
    lead = 'LW ' if win else ('About ' if l['precision'] == 'Hour' else 'T-0 ')
    out = [long_day(start.astimezone(UTC_Z)), lead + part(UTC_Z, 'UTC'), part(UK_Z, start.astimezone(UK_Z).tzname())]
    z = site_zone(l)
    if z and getattr(z, 'key', '') not in ('Europe/London', 'UTC'): out.append(part(z, zabbr(start.astimezone(z), z)))
    return ' · '.join(out)
def when_text(l):
    p = l['precision']; d = iso_dt(l['net'])
    if p in ('Second', 'Minute'): return long_day(d) + f', {d:%H:%M} (UTC)'
    if p == 'Hour': return long_day(d) + f', about {d:%H}:00 (UTC)'
    if p == 'Day': return d.strftime('%a %-d %b %Y') + ' · time not set'
    if p == 'Month': return d.strftime('%B %Y') + ' · date not set'
    if p == 'Week': return 'Week of ' + d.strftime('%-d %b %Y')
    m = re.match(r'Quarter (\d)', p)
    if m: return f'Q{m.group(1)} {d.year} · date not set'
    m = re.match(r'Half (\d)', p)
    if m: return f'H{m.group(1)} {d.year} · date not set'
    if p.startswith('Year'): return f'{d.year} · date not set'
    return 'No earlier than ' + d.strftime('%-d %b %Y')
def net_text3(l):
    """Flight view's 'Planned liftoff' text: the same one-line format as the launch cards."""
    return time_lines(l) if l['precision'] in PRECISE else when_text(l)
def ics_name(l): return f"{(l.get('slug') or slugify(l['name']))[:70]}-{l['id'][:8]}.ics"
def ics(l, tag):
    d = iso_dt(l['net']); stamp = (LDATA.get('fetched_at') or BUILD_NOW.strftime('%Y-%m-%dT%H:%M:%SZ')).replace('-', '').replace(':', '')
    why = TAG[tag][2]
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Full Duplex//Launch tracker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
             f"UID:{l['id']}@fullduplex", f'DTSTAMP:{stamp}']
    if l['precision'] in PRECISE:
        end = iso_dt(l['window_end']) if l.get('window_end') and iso_dt(l['window_end']) > d else d + timedelta(hours=1)
        lines += [f"DTSTART:{d.strftime('%Y%m%dT%H%M%SZ')}", f"DTEND:{end.strftime('%Y%m%dT%H%M%SZ')}"]
    else:
        lines += [f"DTSTART;VALUE=DATE:{d.strftime('%Y%m%d')}", f"DTEND;VALUE=DATE:{(d + timedelta(days=1)).strftime('%Y%m%d')}"]
    def ical_esc(s): return s.replace('\\', '\\\\').replace(';', '\\;').replace(',', '\\,').replace('\n', '\\n')
    desc = f"{l.get('rocket')} from {l.get('pad')}, {l.get('location')}. {TAG[tag][0]}: {why} Launch times move: check {BASE}launches/ before you watch."
    lines += ['SUMMARY:' + ical_esc(f"Launch: {l.get('mission') or l['name']} ({l.get('rocket')})"), 'DESCRIPTION:' + ical_esc(desc),
              'LOCATION:' + ical_esc(f"{l.get('pad')}, {l.get('location')}"), f'URL:{BASE}launches/', 'END:VEVENT', 'END:VCALENDAR']
    out = []
    for ln in lines:  # fold at 75 octets
        b = ln.encode()
        while len(b) > 74:
            cut = 74
            while (b[cut] & 0xC0) == 0x80: cut -= 1
            out.append(b[:cut].decode()); b = b' ' + b[cut:]
        out.append(b.decode())
    return '\r\n'.join(out) + '\r\n'

# keep launches that haven't happened yet at build time (allow 3 h for a launch window in progress)
UPCOMING = []
for l in LDATA['launches']:
    if iso_dt(l['net']) < BUILD_NOW - timedelta(hours=3) and l['precision'] in PRECISE + ('Day',): continue
    tag = classify(l); UPCOMING.append(dict(l, tag=tag, who=who(l, tag)))
CAL = ROOT / 'launches' / 'cal'; CAL.mkdir(parents=True, exist_ok=True)
for f in CAL.glob('*.ics'): f.unlink()
for l in UPCOMING:
    if l['precision'] in PRECISE + ('Day',): (CAL / ics_name(l)).write_bytes(ics(l, l['tag']).encode())
def tag_pill(tag): return f'<span class="ltag l-{TAG[tag][1]}">{TAG[tag][0]}</span>'
LW_ABBR = '<abbr title="Launch window">LW</abbr>'
def local_time(l):
    d = iso_dt(l['net'])
    if l['precision'] in PRECISE:
        # each part stays on one line; the line wraps only between parts
        parts = [f'<span>{esc(x)}</span>'.replace('<span>LW ', f'<span>{LW_ABBR} ', 1).replace(') ', ')</span> <span>', 1) for x in time_lines(l).split(' · ')]
        return f'<time datetime="{l["net"]}" class=tz1>' + ' · '.join(parts) + '</time>'
    return f'<time datetime="{d.date().isoformat()}">{esc(when_text(l))}</time>'
def cal_btn(l, root):
    if l['precision'] not in PRECISE + ('Day',): return ''
    return f'<a class="btn ghost sm" href="{root}launches/cal/{ics_name(l)}" download>Add to calendar<span class=sr> ({esc(l.get("mission") or l["name"])})</span></a>'
# ---- "What's on board" (card back). Only what Launch Library 2's mission text says, or a sourced fact below.
BB2_AREA = {'text': 'Each Block 2 BlueBird’s antenna array is about 2,400 sq ft (223 m²) when unfolded.',
            'src': ('Space.com, 5 Aug 2026', 'https://www.space.com/space-exploration/launches-spacecraft/spacex-launches-ast-spacemobile-11-13-direct-to-cell-satellites')}
def first_sentence(t, n=220):
    t = re.sub(r'\s+', ' ', (t or '')).strip()
    if not t: return ''
    m = re.match(r'(.+?[.!?])(\s|$)', t); t = m.group(1) if m else t
    return t if len(t) <= n else t[:n].rsplit(' ', 1)[0] + '…'
def payload(l):
    """-> (headline, detail, extra_fact_or_None). Never guesses a number."""
    name = l.get('mission') or l['name']; desc = l.get('mission_description') or ''; mt = l.get('mission_type') or ''
    m = re.search(r'BlueBirds? (\d+)\s*[-–]\s*(\d+)', name)
    if m and 'Block 2' in name:
        a, b = int(m[1]), int(m[2])
        return f'{b - a + 1} BlueBird Block 2 satellites (BlueBirds {a}–{b})', 'AST SpaceMobile phone-capable satellites, built to give 4G and 5G phones broadband from space.', BB2_AREA
    if re.search(r'BlueBird', name):
        return 'BlueBird Block 2 satellites · number not disclosed yet', 'AST SpaceMobile phone-capable satellites.', BB2_AREA
    m = re.search(r'\(x\s*(\d+)\)', name)
    if m and 'Globalstar' in name:
        return f'{m[1]} Globalstar replacement satellites', 'They top up the network behind satellite messaging on recent iPhones.', None
    m = re.search(r'\bbatch of (\d+) satellites for the (Starlink|OneWeb)', desc) or re.match(r'(\d+) satellites for (Rivada)', desc)
    if m:
        kind = {'Starlink': 'Starlink broadband', 'OneWeb': 'OneWeb broadband', 'Rivada': 'Rivada'}[m[2]]
        return f'{m[1]} {kind} satellites', first_sentence(desc), None
    if 'Starlink' in name:
        return 'Starlink satellites · number not disclosed', first_sentence(desc), None
    if 'Amazon Leo' in name:
        if l.get('payload_count') and l.get('override_source'):
            o = l['override_source']
            return f'{l["payload_count"]} Amazon Leo broadband satellites', 'Broadband for dishes and terminals, not phones.', {'text': 'Satellite count from', 'src': (o['label'], o['url'])}
        return 'Amazon Leo broadband satellites · number not disclosed in the launch data', 'Broadband for dishes and terminals, not phones.', None
    if mt == 'Government/Top Secret':
        return 'Classified payload', first_sentence(desc) or 'Details not disclosed.', None
    s = first_sentence(desc)
    if not s: return 'Payload not disclosed', '', None
    return (f'{mt} mission' if mt and mt != 'Unknown' else 'Mission'), s, None
ORBIT_WORDS = {'LEO': 'low Earth orbit', 'PO': 'polar orbit', 'SSO': 'sun-synchronous orbit', 'GTO': 'geostationary transfer orbit', 'Direct-GEO': 'geostationary orbit', 'LO': 'lunar orbit'}
def payload_snip(l):
    """Plain fields for the next-launch Payload tab and the data-queue. Never invents a number."""
    h, d, fact = payload(l)
    snip = {'h': h, 'd': d, 'o': ORBIT_WORDS.get(l.get('orbit') or '', ''), 'u': l.get('ll2_url') or ''}
    if fact:
        snip['ft'] = fact['text']; snip['fl'] = fact['src'][0]; snip['fu'] = fact['src'][1]
    return snip
def payload_panel_html(s):
    fx = (f'<p class=pb-fact>{esc(s["ft"])} <a href="{esc(s["fu"])}">{esc(s["fl"])}</a></p>') if s.get('ft') and s.get('fu') else (f'<p class=pb-fact>{esc(s["ft"])}</p>' if s.get('ft') else '')
    src = f'<a href="{esc(s["u"])}">Launch Library 2</a>' if s.get('u') else 'Launch Library 2'
    return ((f'<p class=pb-h>{esc(s["h"])}</p>' if s.get('h') else '') + (f'<p class=pb-d>{esc(s["d"])}</p>' if s.get('d') else '') + fx +
            f'<p class=pb-meta>{("Heading to " + esc(s["o"]) + " · ") if s.get("o") else ""}Source: {src}</p>')
def payload_html(l):
    h, d, fact = payload(l)
    k = satviz.kind_of(l['tag'], ltext(l), l.get('who', []))
    sat = sat_box(k) if k else ''
    return (f'<p class=kicker>What’s on board</p>' + payload_panel_html(payload_snip(l)) + sat)
def sat_box(k):
    """Static picture of the satellite type + basic stats (src/satellites.json 'card'), linking to /satellites/. No motion here."""
    f = next(x for x in SATS['families'] if x['anim'] == k)
    stats = ''.join(f'<div><dt>{esc(x["k"])}</dt><dd>{esc(x["v"])}</dd></div>' for x in f['card'])
    return (f'<div class=pb-sat style="--c:{f["color"]}"><figure class=pb-pic>{satviz.scene(k, "still")}</figure><div class=pb-info>'
            f'<p class=pb-name>{esc(f["name"])}</p><dl class=pb-stats>{stats}</dl>'
            f'<p class=pb-more><a href="../satellites/#{f["id"]}">How it works →<span class=sr> ({esc(f["name"])}, sources and animation)</span></a></p></div></div>')
SAT_ANCHOR = {'starlink-dtc': 'starlink-dtc', 'bluebird': 'bluebird', 'amazon-leo': 'amazon-leo', 'lynk': 'lynk', 'globalstar': 'globalstar'}
SAT_NAME = {'starlink-dtc': 'a Starlink Direct to Cell satellite', 'bluebird': 'a BlueBird', 'amazon-leo': 'an Amazon Leo satellite', 'lynk': 'a Lynk satellite', 'globalstar': 'a Globalstar satellite'}

# Launch sites for the orbit view's launch moment (lat, lon; public pad coordinates, rounded) and an illustrative ascent heading.
PADS = {'Cape Canaveral SFS, FL, USA': (28.56, -80.58, 45), 'Kennedy Space Center, FL, USA': (28.61, -80.60, 45),
        'Vandenberg SFB, CA, USA': (34.63, -120.61, 190), 'SpaceX Starbase, TX, USA': (26.0, -97.16, 95),
        'Guiana Space Centre, French Guiana': (5.24, -52.77, 85)}
def pad_of(l):
    if l.get('pad_lat') is not None: return (l['pad_lat'], l['pad_lon'], PADS.get(l.get('location'), (0, 0, 60))[2])
    return PADS.get(l.get('location'))
def liftoff(l):
    """Data for the launch-moment animation: where it goes up from, how many satellites to drop (if known) and whose."""
    pd = pad_of(l)
    if not pd: return None
    h = payload(l)[0]; m = re.match(r'(\d+) ', h); n = int(m[1]) if m else 0
    who = {'starlink-dtc': 'starlink-dtc', 'ast': 'ast'}.get(l['tag']) or ('globalstar' if 'Globalstar' in (l.get('mission') or '') else 'lynk' if 'lynk' in l['who'] else 'other')
    return {'m': l.get('mission') or l['name'], 'r': l.get('rocket'), 'p': l.get('location'), 'lat': pd[0], 'lon': pd[1], 'az': pd[2], 'n': min(n, 30), 'nt': n, 'c': who, 'net': l['net']}

# ---- share to X (PREVIEW for Sam's approval, 16 Nov 2026). "Post to X" is a plain x.com web intent link: no X scripts on the site.
# Each shareable infographic gets a static share page share/<slug>/index.html with its own og:image (X's crawler runs no JS and
# ignores query strings), which sends people on to the deep link with UTM tags. The 1200x630 JPEG cards (share/<slug>/card.jpg)
# are screenshots of the real globe/infographic made by scripts/render_share.py (headless Chromium + Pillow); build.py only
# writes share/items.json (what to render) and the share pages, and prunes share pages for launches that have gone.
SHARE_UTM = 'utm_source=x&utm_medium=share&utm_campaign=infographic'
SHARE_DIR = ROOT / 'share'
SHARE_MAN = json.loads((SHARE_DIR / 'manifest.json').read_text()) if (SHARE_DIR / 'manifest.json').exists() else {}
SHARE = {}  # slug -> item
SHARE_LAUNCH_IMAGES = 16  # pre-rendered cards for this many upcoming launches (phone first, then broadband; never military); the rest share the flight view's card
SHORT_WHY = {'starlink-dtc': 'More satellites that talk straight to ordinary phones means fewer gaps with no signal.',
             'starlink': 'These serve dishes, not phones, but add capacity some mobile masts rely on.',
             'ast': 'Each BlueBird adds space coverage for ordinary phones on AT&T, Verizon and Vodafone.',
             'amazon-leo': 'Broadband for dishes, not phones: Amazon’s Starlink rival for telco backhaul.',
             'd2d-other': 'Another network built to reach ordinary phones from space.',
             'other': ''}
VIA = f' via @{X}'
def share_deep(path, anchor=''): return BASE + path + ('&' if '?' in path else '?') + SHARE_UTM + (f'#{anchor}' if anchor else '')
def share_fit(text):
    """X counts any URL as 23 characters; keep text + space + URL + ' via @FullDuplexHQ' within 280."""
    room = 280 - 24 - len(VIA)
    if len(text) <= room: return text
    return text[:room - 1].rsplit(' ', 1)[0].rstrip(',;:') + '…'
def share_item(slug, *, text, title, desc, path, anchor='', alt, render=None, img=None):
    # img: a static 1200x630 card (path from the site root) for items that have no rendered card, e.g. the explainer videos
    it = {'slug': slug, 'text': share_fit(text), 'title': title, 'desc': desc, 'target': share_deep(path, anchor), 'alt': alt, 'render': render, 'img': img}
    if render: it['key'] = hashlib.sha1(json.dumps([render, title, 'jpg', 'landing-v2'], sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:10]
    SHARE[slug] = it; return it
def share_has_png(it): return bool(it.get('render')) and (SHARE_DIR / it['slug'] / 'card-v2.jpg').exists()
def share_png(it, root): return f'{root}share/{it["slug"]}/card-v2.jpg' if share_has_png(it) else ''
def share_link(it): return f'{BASE}share/{it["slug"]}/'
X_ICO = ('<svg class=shr-ico viewBox="0 0 24 24" width=15 height=15 aria-hidden=true focusable=false><path fill=currentColor d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78L17.75 3zm-1.08 16.17h1.7L7.4 4.74H5.58l11.09 14.43z"/></svg>')
DL_ICO = ('<svg class=shr-ico viewBox="0 0 24 24" width=15 height=15 aria-hidden=true focusable=false><path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 19.5h14" fill=none stroke=currentColor stroke-width=2.2 stroke-linecap=round stroke-linejoin=round /></svg>')
def share_bar(it, root, what, canvas=None, tag='div', extra='', keep_save=False):
    """'Post to X' + 'Save image' for one infographic. canvas: CSS selector of a live <canvas> to save (with a watermark) instead of the card."""
    png = share_png(it, root)
    save = ''
    if png or canvas or keep_save:  # keep_save: flight view swaps launches in JS, so keep a (hidden) link to fill in
        dl = f'full-duplex-{it["slug"]}.{"jpg" if png else "png"}'  # share.js saves live globes as PNG
        save = (f'<a class="btn ghost sm shr-save" href="{png or "#"}" download="{dl}"' + (f' data-canvas="{esc(canvas)}"' if canvas else '') +
                f'{"" if png else " hidden"}>{DL_ICO}<span class=shr-t>Save image</span><span class=sr> of {esc(what)}</span></a>')
    return (f'<{tag} class="shr{(" " + extra) if extra else ""}"><a class="btn ghost sm shr-x" href="{esc(share_url(it["text"], share_link(it)))}" target=_blank rel=noopener>{X_ICO}'
            f'<span class=shr-t>Post to X</span><span class=sr> about {esc(what)} (opens X in a new tab)</span></a>{save}</{tag}>')
def share_launch(l):
    """Share item for one launch: the flight view of that launch (deep link ?l=<slug>)."""
    if not l.get('slug'): return None
    s = 'l-' + l['slug'][:80]
    if s in SHARE: return SHARE[s]
    m = l.get('mission') or l['name']; r = re.sub(r'\s+Block 5$', '', l.get('rocket') or 'its rocket')
    d = iso_dt(l['net'])
    when = d.strftime('%a %-d %b') if l['precision'] in PRECISE else d.strftime('%-d %b') if l['precision'] == 'Day' else when_text(l).split(' · ')[0]
    h = payload(l)[0]; h = re.sub(r'\s*\(.*?\)', '', h)
    cnt = h if re.match(r'\d+ ', h) else ''
    lead = f'{m}: {cnt} go up on {r}, {when}.' if cnt else f'{m} goes up on {r}, {when}.'
    why = SHORT_WHY.get(l['tag'], '')
    text = ' '.join(x for x in (lead, why, 'Follow the flight stage by stage:') if x)
    pick = l['slug'] in SHARE_PICK
    return share_item(s, text=text, title=f'{m}: {r} launch, {when}', path=f'launches/flight/?l={l["slug"]}',
                      desc=(f'{cnt[:1].upper() + cnt[1:]}. ' if cnt else '') + (why or 'Follow the launch stage by stage: ascent profile, stage events and mission clock.'),
                      alt=f'Flight view infographic for {m} on {r}',
                      render={'kind': 'flight', 'page': f'launches/flight/?l={l["slug"]}&nowelcome', 'sel': '#fl-hud', 'layout': 'wide',
                              'kicker': f'Launch · {when}', 'title': m, 'sub': f'{r}' + (f' · {cnt}' if cnt else ''), 'tag': l['tag']} if pick else None)
MILITARY = re.compile(r'\b(USSF|NROL|SDA|Tranche|SICRAL|Victus|Space Force|Reconnaissance|Space Development Agency)\b', re.I)
def share_tier(l):
    """Who gets the 16 pre-rendered launch cards (Sam, 16 Nov 2026): phone/direct-to-cell first, then Starlink/Amazon Leo/OneWeb
    broadband, then other commercial communications launches. Military/NRO launches never get one (they keep the generic card)."""
    ag = ' '.join(a.get('name', '') if isinstance(a, dict) else str(a) for a in (l.get('mission_agencies') or []))
    if l.get('mission_type') == 'Government/Top Secret' or MILITARY.search(ltext(l) + ' ' + ag): return None
    if l['tag'] in ('starlink-dtc', 'ast', 'd2d-other') or 'phone' in l['who']: return 0
    if l['tag'] in ('starlink', 'amazon-leo') or re.search(r'OneWeb', ltext(l)): return 1
    if l.get('mission_type') == 'Communications': return 2
    return None
def share_pick():
    ls = [(share_tier(l), i, l) for i, l in enumerate(UPCOMING) if l.get('slug')]
    out, seen = [], {}
    for t, i, l in sorted((t, i, l) for t, i, l in ls if t is not None):
        series = re.sub(r'[\s\-#]*\d+$', '', l.get('mission') or l['name'])  # e.g. Rivada 1..12: at most 3 near-identical cards
        if t == 2 and seen.get(series, 0) >= 3: continue
        seen[series] = seen.get(series, 0) + 1; out.append(l['slug'])
    return out[:SHARE_LAUNCH_IMAGES]
SHARE_PICK = share_pick()

def launch_share(l, root):
    it = share_launch(l)
    return share_bar(it, root, f'{l.get("mission") or l["name"]}', tag='span', extra='shr-in') if it else ''
def explainer_btn(l, root):
    """Starship launches get a link to the 30-second Starship explainers (hot staging, satellite release, tower catch)."""
    if 'Starship' not in (l.get('rocket') or '') + ' ' + l['name']: return ''
    return f'<a class="btn ghost sm" href="{root}lab/#hot-staging">Watch the explainer<span class=sr>s: how Starship launches, releases satellites and is caught</span></a>'
def starship_hls(l):
    return bool(re.search(r'\bHLS\b', l.get('name') or '', re.I)) or 'hls' in (l.get('slug') or '').split('-')
def starship_film_btn(l, root):
    """Starship launches get a link to the Starship flight film page."""
    if 'Starship' not in (l.get('rocket') or '') + ' ' + l['name']: return ''
    if starship_hls(l):
        return f'<a class="btn ghost sm" href="{root}launches/flight/starship/">Watch a Starship mission<span class=sr> (illustration of a different planned mission)</span></a>'
    return f'<a class="btn ghost sm" href="{root}launches/flight/starship/">Watch the Starship flight<span class=sr> illustration, from launch to the ship catch, for {esc(l.get("mission") or l["name"])}</span></a>'
def launch_item(l, root):
    cd = f'<p class=lcd data-countdown="{l["net"]}" aria-hidden=true></p>' if l['precision'] in PRECISE else ''
    status = l.get('status') or ''
    st = f'<span class="lst{" go" if (l.get("status_abbrev") == "Go") else ""}">{esc(status)}</span>' if status else ''
    return (f'<li class="launch t-{TAG[l["tag"]][1]}" data-who="{" ".join(l["who"])}"><div class=l-when>{local_time(l)}{cd}</div>'
            f'<div class=l-body><div class=flip><div class="face front"><div class=l-top>{tag_pill(l["tag"])}{st}</div><h3>{esc(l.get("mission") or l["name"])}</h3>'
            f'<p class=l-meta>{esc(l.get("rocket") or "")} · {esc(l.get("provider") or "")} · {esc(l.get("location") or "")}</p>'
            f'<p class=l-why><strong>Why it matters for your phone:</strong> {esc(TAG[l["tag"]][2])}</p>'
            f'<div class=l-act><button type=button class="btn ghost sm flipbtn" aria-expanded=false>What’s on board<span class=sr> {esc(l.get("mission") or l["name"])}</span></button><a class="btn ghost sm" href="{flight_url(l, root)}">Flight view<span class=sr> for {esc(l.get("mission") or l["name"])}</span></a>{explainer_btn(l, root)}{starship_film_btn(l, root)}{cal_btn(l, root)}{launch_share(l, root)}</div></div>'
            f'<div class="face back" id="pb-{l["id"][:8]}">{payload_html(l)}<p class=l-act><button type=button class="btn ghost sm flipback">Back to launch<span class=sr> details</span></button></p></div></div></div></li>')
def human_dt(iso):
    d = iso_dt(iso); return d.strftime('%-d %b %Y, %H:%M UTC')
def next_launches(n=6):
    return [l for l in UPCOMING if l['precision'] in PRECISE and iso_dt(l['net']) > BUILD_NOW - timedelta(hours=3)][:n]
def next_card(root=''):
    q = next_launches()
    if not q: return ''
    l = q[0]
    queue = json.dumps([{'n': x['net'], 'm': x.get('mission') or x['name'], 'r': x.get('rocket'), 'p': x.get('location'), 'tl': time_lines(x), 't': TAG[x['tag']][0], 'c': TAG[x['tag']][1], 'pay': payload_snip(x)} for x in q], ensure_ascii=False, separators=(',', ':'))
    ph = next((x for x in UPCOMING if x['tag'] in ('starlink-dtc', 'ast', 'd2d-other')), None)
    phone = (f'<p class=nl-phone>Next phone-satellite launch: <strong>{esc(ph.get("mission") or ph["name"])}</strong> · {esc(when_text(ph))}</p>') if ph else ''
    pay = payload_snip(l)
    return (f'<section class=nextlaunch aria-labelledby=nl-h data-queue="{esc(queue)}"><div class=nl-main><p class=kicker>Next launch <span class=nl-tag>{tag_pill(l["tag"])}</span></p>'
            f'<h2 id=nl-h class=nl-title>{esc(l.get("mission") or l["name"])}</h2>'
            f'<p class=nl-meta><span class=nl-rocket>{esc(l.get("rocket") or "")}</span> · <span class=nl-pad>{esc(l.get("location") or "")}</span></p></div>'
            f'<div class=nl-side><p class=nl-cd data-countdown="{l["net"]}" role=timer aria-live=off>T− <span>--d --h --m --s</span></p>'
            f'<div class=nl-tabs role=tablist aria-label="Launch details">'
            f'<button type=button class=nl-tab role=tab id=nl-tab-overview aria-controls=nl-panel-overview aria-selected=true tabindex=0>Overview</button>'
            f'<button type=button class=nl-tab role=tab id=nl-tab-payload aria-controls=nl-panel-payload aria-selected=false tabindex=-1>Payload</button>'
            f'</div>'
            f'<div id=nl-panel-overview class=nl-panel role=tabpanel aria-labelledby=nl-tab-overview>'
            f'<p class=nl-when>{local_time(l)}</p>'
            f'<p class=nl-links><a class=btn href="{root}launches/">All launches</a><a class="btn ghost" href="{flight_url(l, root)}">Flight view</a>{cal_btn(l, root)}</p></div>'
            f'<div id=nl-panel-payload class=nl-panel role=tabpanel aria-labelledby=nl-tab-payload hidden>{payload_panel_html(pay)}</div>'
            f'</div>{phone}</section>')
def count_rows(items, root):
    top = max([i['count'] for i in items if i['count']] or [1])
    out = []
    for i in items:
        n = i['count']
        num = f'{n:,}' if n is not None else esc(i.get('count_display') or 'Not disclosed')
        bar = (f'<span class=cbar aria-hidden=true><i style="width:{max(1.2, 100 * n / top):.1f}%"></i></span>') if n else '<span class="cbar none" aria-hidden=true></span>'
        srcs = [i['source']] + i.get('extra_sources', [])
        src = ' · '.join(f'<a href="{esc(s["url"])}">{esc(s["label"])}</a>' for s in srcs)
        plan = f'<p class=cplan><strong>Plan:</strong> {esc(i["planned"]["text"])}. <a href="{esc(i["planned"]["source"]["url"])}">Source</a></p>' if i.get('planned') else ''
        out.append(f'<li class="crow f-{i["filter"]}"><div class=chead><div><h3>{esc(i["network"])}</h3><p class=cop>{esc(i["operator"])}</p></div>'
                   f'<p class=cnum><b{" class=nd" if n is None else ""}>{num}</b><span>{esc(i["count_label"])}</span></p></div>{bar}'
                   f'<p class=cnote>{esc(i["note"])}</p>'
                   + (f'<p class=cnote>{esc(i["count_note"])}</p>' if i.get("count_note") else '')
                   + f'{plan}<p class=csrc>As of <time datetime="{i["as_of"]}">{human(i["as_of"])}</time> · Source: {src}</p></li>')
    return '<ul class=counts>' + ''.join(out) + '</ul>'

def glance(root):
    items = [i for i in CONST['direct_to_device'] if i['count'] is not None]
    li = ''.join(f'<li class="g-{i["filter"]}"><b>{i["count"]:,}</b><span>{esc(i["short"])}</span></li>' for i in items)
    asof = max(i['as_of'] for i in items)
    return (f'<div class="stats glance"><p class=kicker>Phone-capable satellites in orbit</p><ul aria-label="Phone-capable satellites in orbit by network">{li}</ul>'
            f'<p class=checked>As of {human(asof)}, with sources. <a href="#cnt-h">Compare them, plus broadband-only networks</a>.</p></div>')
# ---- orbit view (assets/orbits.js): one dot per phone-capable satellite, real totals from data/constellations.json
OCOL = {'starlink-dtc': '#00cfff', 'ast': '#ff9a3c', 'globalstar': '#b58cff', 'lynk': '#6ee79a', 'other': '#e8eef7'}
# Illustrative shells: inclination (deg) and height (km) from McDowell's catalogue/stats; split of Starlink DTC per data/constellations.json note.
OSHELLS = {'starlink-dtc': [(310 / 637, 53, 360, 24), (327 / 637, 43, 360, 24)], 'ast': [(1, 53, 520, 3)],
           'globalstar': [(1, 52, 1414, 8)], 'lynk': [(1, 97.5, 510, 4)]}
OSHORT = {'starlink-dtc': 'Starlink DTC', 'ast': 'BlueBirds', 'globalstar': 'Globalstar', 'lynk': 'Lynk'}
def orbit_view_share():
    """Old 'Orbit view' share link (share/orbit-view/). The section was merged into 'This week in orbit' on 30 Dec 2026,
    so the share page now sends people to #ow-h. Its card and URL stay as they were, so links shared earlier keep working."""
    items = [i for i in CONST['direct_to_device'] if i['count'] and i['id'] in OSHELLS]
    total = sum(i['count'] for i in items)
    big = sorted(items, key=lambda i: -i['count'])
    chip_order = sorted(items, key=lambda i: list(OSHORT).index(i['id']) if i['id'] in OSHORT else 9)
    share_item('orbit-view', text=f'Every satellite that can talk to an ordinary phone, one dot each: {total:,} in orbit today. '
                     f'{big[0]["short"]} has {big[0]["count"]:,} of them; AST’s BlueBirds are far fewer but each one is huge.',
                     title=f'{total:,} phone-capable satellites, one dot each', path='launches/', anchor='ow-h',
                     desc='Every satellite that can talk straight to an ordinary phone, on one globe: ' + ', '.join(f'{i["count"]:,} {i["short"]}' for i in items) + '.',
                     alt=f'Globe with {total:,} dots, one per phone-capable satellite in orbit',
                     render={'kind': 'canvas', 'page': 'launches/?nowelcome', 'sel': '#orbitview', 'layout': 'square', 'kicker': f'Orbit view · {sat_date_text()}',
                             'title': f'{total:,} satellites that can talk to your phone', 'sub': 'One dot = one satellite',
                             'chips': [[f'{i["count"]:,} {OSHORT.get(i["id"], i["short"])}', OCOL[i['id']]] for i in chip_order]})
orbit_view_share()

# ---- race chart (assets/race.js) from data/race.json (scripts/race_data.py)
RACE = json.loads((ROOT / 'data/race.json').read_text()) if (ROOT / 'data/race.json').exists() else None
def race_section(root):
    if not RACE: return ''
    R = RACE; fin = R['frames'][-1]; ser = {x['id']: x for x in R['series']}
    top = max(fin['v'].values()) * 1.12
    order = sorted(ser, key=lambda k: -fin['v'][k])
    rows = ''.join(f'<div class="rrow r-{k}" data-id="{k}" style="--c:{ser[k]["color"]};transform:translateY({i * 100}%)"><span class=rlab>{esc(ser[k]["label"])}</span>'
                   f'<span class=rbar><i style="width:{100 * fin["v"][k] / top:.2f}%"></i><b class=rval>{fin["v"][k]:,}</b></span></div>' for i, k in enumerate(order))
    t = R['target']
    tl = f'<div class=rtarget style="left:{100 * t["value"] / top:.2f}%"><span>{esc(t["label"])}</span></div>'
    q = [f for f in R['frames'] if f['d'][5:7] in ('03', '06', '09', '12') or f.get('final')]
    thead = '<tr><th scope=col>Date</th>' + ''.join(f'<th scope=col>{esc(ser[k]["label"])}</th>' for k in ser) + '</tr>'
    trows = ''.join(f'<tr><th scope=row>{human(f["d"], False)}{" (today, working)" if f.get("final") else ""}</th>' + ''.join(f'<td>{f["v"][k]:,}</td>' for k in ser) + '</tr>' for f in q)
    srcs = ''.join(f'<li><strong>{esc(x["label"])}:</strong> ' + ' · '.join(f'<a href="{esc(y["url"])}">{esc(y["label"])}</a>' for y in x['sources']) + (f'. {esc(x["note"])}' if x.get('note') else '') + '</li>' for x in R['series'])
    evs = ''.join(f'<li><time datetime="{e["d"]}">{human(e["d"], False)}</time> {esc(e["t"])} (<a href="{esc(e["src"]["url"])}">{esc(e["src"]["label"])}</a>)</li>' for e in R['events'])
    data = {'f': [[f['d'], [f['v'][k] for k in ser]] for f in R['frames']], 'k': list(ser), 't': t['value'], 'e': [[e['d'], e['t'], e['s']] for e in R['events']]}
    first = R['frames'][0]['d']
    rsh = share_item('race', text=f'The race for satellites that talk to your phone, month by month since {human(first, False)[-4:]}: '
                     + ', '.join(f'{ser[k]["label"]} {fin["v"][k]:,}' for k in order[:3]) + f'. AST is aiming for about {t["value"]} BlueBirds.',
                     title='Phone-capable satellites in orbit, month by month', path='launches/', anchor='race-h',
                     desc=f'Starlink, AST SpaceMobile and the rest: phone-capable satellites in orbit from {human(first, False)} to today, with sources.',
                     alt='Bar chart race of phone-capable satellites in orbit by network',
                     render={'kind': 'dom', 'page': 'launches/?nowelcome', 'sel': '.race-chart', 'layout': 'wide', 'kicker': f'The race so far · {human(fin["d"], False)}',
                             'title': 'Satellites that can talk to your phone', 'sub': 'Working satellites in orbit, by network'})
    summary = (f'From {human(first)} to {human(fin["d"])}: ' + ', '.join(f'{ser[k]["label"]} went from {R["frames"][0]["v"][k]:,} to {fin["v"][k]:,}' for k in ser) + f'. AST’s target is about {t["value"]} BlueBirds by mid-2027.')
    return (f'<section class=race aria-labelledby=race-h data-race="{esc(json.dumps(data, ensure_ascii=False, separators=(",", ":")))}">'
            f'<p class=kicker>The race so far</p><h2 id=race-h>Phone-capable satellites in orbit, month by month</h2>'
            f'<p class=l-intro>Starlink raced ahead in 2024 and has held about 640 direct-to-cell satellites since. AST is now launching three big BlueBirds at a time towards its target of about 45.</p>'
            f'<div class=race-chart aria-hidden=true><p class=race-date>{human(fin["d"], False)}</p><div class=race-plot>{rows}{tl}</div><p class=race-event>Today, working satellites</p></div>'
            f'<p class=sr>{esc(summary)}</p>'
            f'<div class=race-ctl><button type=button class="btn sm" id=race-play>Replay the race</button>'
            f'<button type=button class="btn ghost sm" id=race-zoom aria-pressed=false>Zoom in on the smaller networks</button>{share_bar(rsh, root, "the satellite race chart", tag="span", extra="shr-in")}'
            f'<label class=race-scrub>Month <input id=race-range type=range min=0 max="{len(R["frames"]) - 1}" value="{len(R["frames"]) - 1}" step=1 aria-valuetext="{human(fin["d"], False)}"></label></div>'
            f'<details class=race-data><summary>Data and sources</summary><p class=l-credit>{esc(R["metric"])} Bars move smoothly between month ends for the animation only; every month-end value comes from the sources below.</p>'
            f'<div class=tablewrap><table><caption class=sr>Phone-capable satellites in orbit, by quarter</caption><thead>{thead}</thead><tbody>{trows}</tbody></table></div>'
            f'<p class=l-credit>Every month end is in <a href="{root}data/race.json">race.json</a>.</p><ul class=race-src>{srcs}</ul><h3 class=bb-h>Milestones</h3><ul class=race-src>{evs}</ul></details></section>')

def LAUNCH_CHIPS():
    nx = next_launches(1)
    out = [(f'Next: {nx[0]["name"].split("|")[-1].strip()[:30]} · {iso_dt(nx[0]["net"]).strftime("%-d %b")}', OGC['cyan'])] if nx else []
    return out + SAT_CHIPS()[:2]
# ---------------------------------------------------------------- this week in orbit (/launches/, preview 30 Dec 2026)
def ow_launch_name(m):
    """Launch name without catalogue codes such as '(Block 2 #9-11)' or '(x 9)'."""
    return re.sub(r'\s*\((?:Block[^)]*|x ?\d+)\)', '', m or '').strip()
OW_POSTER = ROOT / 'assets/orbit-week/phone-satellites-orbit-poster.jpg'
def orbit_week_section(root):
    sys.path.insert(0, str(ROOT / 'scripts'))
    import orbit_week as OW
    f = OW.facts()
    clip = f['clip']
    total = sum(clip.get('shown', {}).values())
    wk = f'{f["start"].day} {f["start"].strftime("%B")} to {OW.human(f["end"])}' if f['start'].year == f['end'].year and f['start'].month == f['end'].month else f'{OW.human(f["start"])} to {OW.human(f["end"])}'
    if f['phone_week']:
        week = 'New phone satellites this week: ' + '; '.join(f'{esc(ow_launch_name(g["label"]))}, {g["n"]} satellites, launched {OW.human(OW._d(g["date"]))}' for g in f['phone_week']) + '.'
    else:
        week = f'No new phone satellites were launched from {wk}.'
    nx = f['next']
    if nx:
        prec = nx.get('precision') or ''
        when = 'the first quarter of 2027' if prec == 'Quarter 1' else OW.human(OW._d(nx['net']))
        nxt = f'Next phone launch: <a href="{flight_url(nx, root)}">{esc(ow_launch_name(nx["mission"]))}</a>, expected in {when}. The date is not confirmed yet.'
    else:
        nxt = 'No upcoming phone launch is listed yet.'
    v = root + 'assets/orbit-week/'
    src = (f'Orbit data: {esc(clip.get("orbit_data", "CelesTrak GP"))}, fetched {OW.human(OW._d(clip.get("orbit_data_fetched", "2026-12-30")))}. '
           f'Earth imagery: NASA Black Marble. Launch data: CelesTrak recent launches and Launch Library 2, fetched {OW.human(OW._d(f["launches_fetched"]))}.')
    # Fleet numbers: live counts from data/constellations.json (updated by the daily refresh), as the old orbit view showed them.
    items = [i for i in CONST['direct_to_device'] if i['count'] and i['id'] in OSHELLS]
    fleets = ''.join(f'<li class="o-{i["id"]}"><i style="background:{OCOL[i["id"]]}" aria-hidden=true></i><b>{i["count"]:,}</b><span>{esc(i["short"])}</span></li>' for i in items)
    ftotal = sum(i['count'] for i in items)
    big = sorted(items, key=lambda i: -i['count'])
    chip_order = sorted(items, key=lambda i: list(OSHORT).index(i['id']) if i['id'] in OSHORT else 9)
    cstart = clip.get('clip_start', '2026-12-30T12:00:00Z')
    poster_key = hashlib.sha1(OW_POSTER.read_bytes()).hexdigest()[:10] if OW_POSTER.exists() else '0'
    # Same post text as the old orbit view's "Post to X"; the share page carries a still from the clip.
    wsh = share_item('orbit-week', text=f'Every satellite that can talk to an ordinary phone, one dot each: {ftotal:,} in orbit today. '
                     f'{big[0]["short"]} has {big[0]["count"]:,} of them; AST’s BlueBirds are far fewer but each one is huge.',
                     title=f'{ftotal:,} satellites that can talk to your phone', path='launches/', anchor='ow-h',
                     desc='Satellites that can talk straight to ordinary phones, moving on their real orbits over the night side of Earth: ' + ', '.join(f'{i["count"]:,} {i["short"]}' for i in items) + '.',
                     alt=f'Still from the orbit clip: Earth at night with {ftotal:,} phone satellites around it',
                     render={'kind': 'poster', 'file': 'assets/orbit-week/phone-satellites-orbit-poster.jpg', 'crop': [0, 60, 720, 730], 'poster': poster_key,
                             'kicker': f'This week in orbit · {human(cstart[:10], False)}',
                             'title': f'{ftotal:,} satellites that can talk to your phone', 'sub': 'On their real orbits over the night side of Earth',
                             'chips': [[f'{i["count"]:,} {OSHORT.get(i["id"], i["short"])}', OCOL[i['id']]] for i in chip_order]})
    share = share_bar(wsh, root, 'this week in orbit', tag='span', extra='shr-in')
    return (f'<section class=ow id=ov-h aria-labelledby=ow-h><div class=ow-head><p class=kicker>This week in orbit</p><h2 id=ow-h>Phone satellites over the night side of Earth</h2></div>'
            f'<figure class=ow-media><video class=ow-video muted loop playsinline preload=none width=720 height=1280 poster="{v}phone-satellites-orbit-poster.jpg" aria-label="Animation of {total} phone satellites moving on their real orbits over a night-time Earth">'
            f'<source data-src="{v}phone-satellites-orbit-web.mp4" type="video/mp4"></video>'
            f'<div class=ow-ctl><button type=button class="btn ghost sm ow-toggle" hidden aria-pressed=false>Play the clip</button></div></figure>'
            f'<div class=ow-copy><p>Watch the satellites that can reach ordinary phones move on their real orbits above the night side of Earth.</p>'
            f'<ul class="ov-legend ow-fleets" aria-label="Phone-capable satellites in orbit by network">{fleets}</ul>'
            f'<p class=checked>Counts: {sat_date_phrase()}, with sources <a href="#cnt-h">below</a>.</p>'
            f'<ul class=ow-facts><li>{week}</li><li>{nxt}</li></ul>'
            f'<p class="row-cta ow-cta"><a class="btn" href="#ow-signal">Get Signal</a>{share}</p>'
            f'<p class=ow-live><a href="{root}satellites/#live-globe">Open the live globe</a></p>'
            f'<details class=ow-src><summary>Sources</summary><p>{src}</p></details></div></section>')

def launches_page():
    root = '../'
    fetched = LDATA.get('fetched_at')
    chips = ''.join(f'<button type=button class=chip data-who={k} aria-pressed={"true" if k == "phone" else "false"}>{t}</button>' for k, t in WHO)
    FIRST = 20
    items = ''.join(launch_item(l, root) for l in UPCOMING[:FIRST])
    rest = UPCOMING[FIRST:]
    more = (f'<details class=lmore id=launch-more><summary>Show {len(rest)} more launches</summary><ol class=launches start={FIRST + 1}>'
            + ''.join(launch_item(l, root) for l in rest) + '</ol></details>') if rest else ''
    n_phone = sum(1 for l in UPCOMING if 'phone' in l['who'])
    empty = ''.join(f' data-empty-{k}="{esc(v)}"' for k, v in EMPTY.items())
    upd = (f'Launch data from <a href="https://thespacedevs.com/llapi">The Space Devs Launch Library 2</a>, refreshed <time datetime="{fetched}">{human_dt(fetched)}</time>.' if fetched else 'Launch data from The Space Devs Launch Library 2.')
    body = (f'<header class=page-head><p class=kicker>Launches</p><h1>Launch tracker</h1>'
            f'<p class=lede>What SpaceX and its rivals are launching next, and what each launch means for the phone in your pocket.</p></header>'
            + next_card(root) + orbit_week_section(root) +
            f'<section aria-labelledby=up-h><h2 id=up-h>Upcoming launches</h2>'
            f'<p class=l-intro>{len(UPCOMING)} upcoming launches from SpaceX, AST SpaceMobile, Amazon Leo and other satellite-to-phone players, {n_phone} of them carrying phone-capable satellites. Each one is tagged by what it means for mobile.</p>'
            f'<div class=filters role=search aria-label="Filter launches"><div class=f-row><div class=chips role=group aria-label="Show launches for">{chips}</div>'
            f'<p id=l-count class=t-count role=status aria-live=polite>{len(UPCOMING)} launches</p></div></div>'
            f'<div id=launch-list><ol class=launches>{items}</ol>{more}</div><p class=l-allrow><button type=button class="btn ghost sm" id=l-all hidden>Show all {len(UPCOMING)} launches</button></p><p id=l-empty class=l-empty hidden{empty} data-empty="No upcoming launches match this filter right now.">No upcoming launches match this filter right now.</p>'
            f'<p class=l-credit>{upd} Times are shown in UTC, then UK time (GMT or BST), then local time at the launch site, with that day’s date if it differs. Key: LW = launch window; T-0 = planned liftoff time. Launch dates slip often, so check again on the day. We tag a Starlink launch as Direct to Cell only when the launch data or a reliable source says it carries direct-to-cell satellites.</p></section>'
            + race_section(root) +
            f'<section aria-labelledby=cnt-h class=countsec><h2 id=cnt-h>Phone satellites in orbit: who has how many</h2>'
            f'<p class=l-intro>Satellites that can connect to ordinary phones, by operator. Every number has a source and a date. If a company doesn’t publish a figure and we can’t find a reliable independent one, we say so rather than guess.</p>'
            + count_rows(CONST['direct_to_device'], root) +
            f'<h3 class=bb-h>Broadband-only constellations (not phone-capable)</h3><p class=l-intro>For scale: these networks serve dishes and terminals, not phones directly.</p>'
            + count_rows(CONST['broadband_only'], root) +
            f'<p class=l-credit>Counts: {sat_date_phrase()}' + (f' (daily check, last run <time datetime="{REFRESH["updated"]}">{human_dt(REFRESH["updated"])}</time>; a count only gets a new date when its source confirms it)' if REFRESH.get('updated') else '') + f'. Satellite totals change with every launch and re-entry. Data: <a href="{root}data/constellations.json">constellations.json</a> · <a href="{root}data/launches.json">launches.json</a></p></section>'
            f'<section class="card tlink" aria-labelledby=tl-h><p class=kicker>From the tracker</p><h2 id=tl-h><a href="{root}tracker/">Where these satellites already reach phones</a></h2>'
            f'<p>{C["live"]} live direct-to-cell services in {NLIVE_C} countries, plus {C["trial"]} trials and {C["announced"]} announced. See who’s live, country by country, with sources.</p>'
            f'<p class=row-cta><a class="btn ghost" href="{root}tracker/">Open the tracker</a><a class="btn ghost" href="{root}articles/why-starship-is-a-telco-story/">Why Starship is a telco story</a></p></section>'
            + explainers_card(root) + inner_signal_card(root) + journey_card(root) + sats_card(root)
            + sources_box(root, 'launches/index.html')
            + signal_block(root, 'launches', heading='Get launch alerts in Signal', intro='Signal is our free weekly direct-to-cell briefing. Subscribe for the launches that matter for your phone and what changed in the tracker, in one email a week.'))
    body = body.replace('<section class=signal ', '<section class=signal id=ow-signal ', 1)
    ld = [crumbs([('Home', ''), ('Launches', 'launches/')]),
          {'@context': 'https://schema.org', '@type': 'Dataset', 'name': 'Full Duplex: phone-capable satellites in orbit by operator', 'description': 'Direct-to-device satellite counts by operator, each with a source and an as-of date, kept separate from broadband-only constellations.',
           'url': BASE + 'launches/', 'creator': PUBLISHER, 'license': SITE['data_license'], 'isAccessibleForFree': True, 'dateModified': CONST['last_checked'],
           'distribution': [{'@type': 'DataDownload', 'encodingFormat': 'application/json', 'contentUrl': BASE + 'data/constellations.json'}]}]
    page(og=('Launches', 'Launch tracker: what’s going up, and what it means for your phone', LAUNCH_CHIPS()), path='launches/index.html', title='Launch tracker',
         full_title='Launch tracker: SpaceX, AST SpaceMobile and phone-satellite launches | Full Duplex',
         description='Upcoming SpaceX, AST SpaceMobile, Amazon Leo and direct-to-cell launches, tagged by what they mean for your phone, plus a sourced count of phone-capable satellites in orbit.',
         body=body, root=root, current='launches/index.html', jsonld=ld, cls='is-launches', head_extra=f'<link rel="stylesheet" href="{root}assets/orbit-week.css?v={asset_v("assets/orbit-week.css")}">', lastmod=(fetched or BUILD_NOW.isoformat())[:10],
         scripts=f'<script defer src="{root}assets/launches.js"></script><script defer src="{root}assets/orbit-week.js"></script><script defer src="{root}assets/race.js"></script><script defer src="{root}assets/share.js"></script>',
         search_text='Launch tracker. ' + ' '.join(f"{l.get('mission')} {l.get('rocket')} {TAG[l['tag']][0]}." for l in UPCOMING) + ' ' + ' '.join(f"{i['network']} {i['operator']} {i['note']}" for i in CONST['direct_to_device'] + CONST['broadband_only']))
# ---------------------------------------------------------------- flight view (/launches/flight/; assets/flight.js + lazy assets/flight-globe.js)
FLIGHT = json.loads((SRC / 'flight-profiles.json').read_text())['profiles']
GPR = json.loads((ROOT / 'data/gp-recent.json').read_text()) if (ROOT / 'data/gp-recent.json').exists() else None
def flight_profile(l):
    slug, rocket, text = l.get('slug') or '', l.get('rocket') or '', ltext(l)
    for p in FLIGHT:
        if p.get('match_slug') and p['match_slug'] in slug: return p
    for p in FLIGHT:
        if p.get('match_slug') or not p.get('match_rocket'): continue
        if p['match_rocket'] in rocket and (not p.get('match_text') or p['match_text'] in text): return p
    return FLIGHT[-1]
FL_NET = {'starlink-dtc': 'starlink', 'starlink': 'starlink', 'ast': 'ast', 'amazon-leo': 'amazon-leo'}
def fl_net(l):
    t = ltext(l)
    if 'Globalstar' in t: return 'globalstar'
    if 'OneWeb' in t: return 'oneweb'
    if re.search(r'\bLynk\b', t): return 'lynk'
    return FL_NET.get(l['tag'])
def flight_url(l, root): return f'{root}launches/flight/?l={l.get("slug") or l["id"]}'
def flight_events_html(p):
    return ''.join(f'<li class="fe fe-{k}" data-t="{t}"><span class=fe-t>T+{int(t) // 3600:d}:{int(t) % 3600 // 60:02d}:{int(t) % 60:02d}</span><span class=fe-b><b>{esc(lab)}</b> {esc(d)}</span></li>' for t, k, lab, d in p['events'])
GPF = json.loads((ROOT / 'data/gp-fleets.json').read_text()) if (ROOT / 'data/gp-fleets.json').exists() else None
def gp_counts():
    """Real counts for the live globe, straight from the cached CelesTrak files (never typed in)."""
    n_rec = sum(g['n'] for g in GPR['groups']) if GPR else 0
    n_fl = sum(f['n'] for f in GPF['fleets']) if GPF else 0
    return n_rec, (len(GPR['groups']) if GPR else 0), n_fl
def gp_fleet_parts():
    parts = []
    for f in (GPF or {}).get('fleets', []):
        if f['id'] == 'ast':
            bw = sum(1 for o in f['objects'] if o['OBJECT_NAME'].startswith('BLUEWALKER'))
            parts.append(f'{f["n"]:,} AST SpaceMobile' + (f' ({f["n"] - bw} BlueBirds plus the BlueWalker 3 test satellite)' if bw else ''))
        elif f['id'] == 'globalstar': parts.append(f'{f["n"]:,} Globalstar (second generation)')
        else: parts.append(f'{f["n"]:,} {f["label"]}')
    return parts[0] if len(parts) == 1 else ', '.join(parts[:-1]) + ' and ' + parts[-1] if parts else ''
GPO = json.loads((ROOT / 'data/gp-orbit.json').read_text()) if (ROOT / 'data/gp-orbit.json').exists() else None
def gp_orbit_counts():
    """'Everything in orbit' layer: every broadband satellite in data/gp-orbit.json plus the phone-capable fleets (deduplicated by
    NORAD number: Starlink Direct to Cell satellites are in both). Returns (total, phone, parts text)."""
    if not GPO or not GPF: return 0, 0, ''
    fl = {o['NORAD_CAT_ID'] for f in GPF['fleets'] for o in f['objects']}
    extra = sum(1 for r in GPO['sats'] if r[1] not in fl)
    n_ph = len(fl); total = n_ph + extra
    dtc = next((f['n'] for f in GPF['fleets'] if f['id'] == 'starlink-dtc'), 0)
    parts = [f'{n["n"]:,} {n["label"]}' + (f' ({dtc:,} of them Direct to Cell)' if n['net'] == 'starlink' and dtc else '') for n in sorted(GPO['nets'], key=lambda n: -n['n'])]
    others = [f'{f["n"]:,} {"Globalstar" if f["id"] == "globalstar" else f["label"]}' for f in GPF['fleets'] if f['id'] != 'starlink-dtc']
    txt = ', '.join(parts) + (', plus ' + ', '.join(others[:-1]) + ' and ' + others[-1] if len(others) > 1 else (', plus ' + others[0] if others else ''))
    return total, n_ph, txt
ME_PLACES = [('London', 51.507, -0.128), ('Manchester', 53.481, -2.243), ('Birmingham', 52.486, -1.890), ('Glasgow', 55.864, -4.252),
             ('Edinburgh', 55.953, -3.188), ('Cardiff', 51.481, -3.179), ('Belfast', 54.597, -5.930), ('Dublin', 53.350, -6.260),
             ('Paris', 48.857, 2.352), ('Berlin', 52.520, 13.405), ('Madrid', 40.417, -3.704), ('New York', 40.713, -74.006),
             ('Los Angeles', 34.052, -118.244), ('Toronto', 43.653, -79.383), ('São Paulo', -23.551, -46.633), ('Lagos', 6.524, 3.379),
             ('Nairobi', -1.292, 36.822), ('Dubai', 25.205, 55.271), ('Mumbai', 19.076, 72.878), ('Singapore', 1.352, 103.820),
             ('Tokyo', 35.676, 139.650), ('Sydney', -33.869, 151.209), ('Auckland', -36.848, 174.763)]
def over_me_panel():
    opts = ''.join(f'<option value="{esc(n)}" data-lat={la} data-lon={lo}>{esc(n)}</option>' for n, la, lo in ME_PLACES)
    return ('<div class=gl-me id=gl-me role=group aria-labelledby=gl-me-h><p class=gl-k id=gl-me-h>What’s over me right now</p>'
            '<div class=gl-me-ctl><button type=button class="btn sm" id=gl-me-go>Use my location</button>'
            '<label class=gl-me-pl><span>or pick a place</span><select id=gl-me-place><option value="">Choose…</option>' + opts + '</select></label>'
            '<button type=button class="btn ghost sm" id=gl-me-x hidden>Stop</button></div>'
            '<p class=gl-me-fine>Your browser asks first, and only when you press the button. Your location stays in your browser: we don’t store it or send it anywhere.</p>'
            '<p class=gl-me-st id=gl-me-st role=status aria-live=polite></p>'
            '<div id=gl-me-out class=gl-me-out hidden><p id=gl-me-sum></p>'
            '<p class=gl-me-next>Next phone-capable satellite above 25°: <b id=gl-me-cd>working it out…</b> <span id=gl-me-nn></span></p>'
            '<p class=gl-k id=gl-me-lh>Nearest to you</p><ol id=gl-me-list class=gl-me-list aria-labelledby=gl-me-lh></ol>'
            '<p class=gl-me-fine>25° above the horizon is a common minimum angle for a satellite link, clear of most buildings and trees. Worked out in your browser from the published orbits with satellite.js look angles.</p></div></div>')
GLOBE_SPEED = ('<div class=gl-speed role=group aria-label="Playback speed"><button type=button class="chip" data-x=1 aria-pressed=true>Real time</button>'
               '<button type=button class=chip data-x=60 aria-pressed=false>×60</button><button type=button class=chip data-x=600 aria-pressed=false>×600</button></div>')
SATCREDIT = ('. Positions are computed in your browser with <a href="https://github.com/shashwatak/satellite-js">satellite.js</a> (SGP4). '
             'They’re typically within a few kilometres near the data’s date, and drift if a satellite fires its thrusters.')
def live_globe(root, where):
    """The live satellite globe (assets/flight-globe.js). One component: 'flight' for /launches/flight/, 'sats' for the top of /satellites/,
    which adds the layer toggle, network filters and the tap-a-dot card."""
    n_rec, n_l, n_fl = gp_counts()
    gp_note = f'{n_rec} satellites from {n_l} recent broadband and phone-network launches' if GPR else ''
    if where == 'flight':
        gsh = share_item('flight-globe', text=f'Where the newest broadband and phone satellites are right now'
                         + (f': {GPR and sum(g["n"] for g in GPR["groups"])} satellites from the last 30 days of launches' if GPR else '')
                         + ', placed on their real orbits. Fresh batches fly as a tight “train”, then spread out.',
                         title='Where the newest satellites are right now', path='launches/flight/', anchor='gl-h',
                         desc='Real orbits of satellites launched in the last 30 days for broadband and phone networks, computed from CelesTrak data.',
                         alt='Globe of recently launched broadband and phone satellites at their computed positions',
                         render={'kind': 'canvas', 'page': 'launches/flight/?nowelcome', 'sel': '#glview', 'layout': 'square', 'kicker': 'After deployment · real orbits',
                                 'title': 'Where the newest satellites are right now', 'sub': gp_note[:1].upper() + gp_note[1:] if gp_note else 'From CelesTrak orbit data'})
        return (f'<section class="orbit flg" aria-labelledby=gl-h data-base="{root}">'
            f'<div class=ov-copy><p class=kicker>After deployment</p><h2 id=gl-h>Where the newest satellites are right now</h2>'
            f'<p class=ov-intro>Each dot is a real satellite launched in the last 30 days for a broadband or phone network, placed using its latest published orbit. A fresh batch flies as a tight “train”, then spreads out around the orbit over the following weeks.</p>'
            f'<p class=gl-sel id=gl-sel role=status aria-live=polite></p>'
            f'<div class=gl-chips id=gl-chips role=group aria-label="Highlight a launch"></div>'
            f'<p class=gl-sum id=gl-sum></p><p class=gl-time id=gl-time></p>'
            + (share_bar(gsh, root, 'the live satellite globe', canvas='#glview canvas') if GPR else '') +
            GLOBE_SPEED +
            f'<p class=checked id=gl-credit>Orbits: <a href="https://celestrak.org/">CelesTrak</a> GP data'
            + (f', fetched <time datetime="{GPR["fetched_at"]}">{human_dt(GPR["fetched_at"])}</time> ({gp_note})' if GPR else '')
            + SATCREDIT + '</p></div>'
            f'<figure class=ov-fig><div id=glview class="globe ov-globe" role=img aria-label="Globe showing recently launched broadband and phone-network satellites at their computed current positions"></div>'
            f'<figcaption>Real orbits, computed in your browser. Heights to scale; dots enlarged. Drag to spin.</figcaption></figure></section>')
    # Satellites page: newest launches plus the whole phone-capable fleets
    gsh = share_item('sat-globe', text='Where the satellites are right now: '
                     + (f'{n_rec} from the last 30 days of launches and ' if GPR else '') + (f'{n_fl:,} phone-capable satellites, ' if GPF else '')
                     + 'placed on their real orbits. Tap a dot to see what it is.',
                     title='Where the satellites are right now', path='satellites/', anchor='live-globe',
                     desc='The newest broadband and phone satellites, plus the Starlink Direct to Cell, AST SpaceMobile, Globalstar and Lynk fleets, on their real orbits from CelesTrak data.',
                     alt='Globe of broadband and phone satellites at their computed positions',
                     render={'kind': 'canvas', 'page': 'satellites/?nowelcome', 'sel': '#glview', 'layout': 'square', 'kicker': 'Live · real orbits',
                             'title': 'Where the satellites are right now', 'sub': gp_note[:1].upper() + gp_note[1:] if gp_note else 'From CelesTrak orbit data'})
    fleet_p = (f'<p class=gl-fleet data-for-layer=fleets hidden><strong>{n_fl:,} phone-capable satellites</strong> in CelesTrak’s published orbits: {esc(gp_fleet_parts())}. '
               f'Our <a href="{root}launches/#cnt-h">sourced count</a> of working phone-capable satellites is {sum(i["count"] for i in CONST["direct_to_device"] if i.get("count")):,}' + ('; the two differ slightly because one comes from tracking data and the other from operators and independent catalogues.' if n_fl != sum(i["count"] for i in CONST["direct_to_device"] if i.get("count")) else ', the same number.') + '</p>') if GPF else ''
    n_all, n_allph, all_txt = gp_orbit_counts()
    all_p = (f'<p class=gl-fleet data-for-layer=all hidden><strong>{n_all:,} satellites in orbit, {n_allph:,} can talk to a phone</strong> (about {round(100 * n_allph / n_all)}%; '
             f'the phone-capable fleets are larger and glow, the rest are smaller and dimmer and serve dishes only; each colour is a fleet, matching the key below): {esc(all_txt)}. '
             'That’s everything CelesTrak tracks under these names, including satellites still climbing to their working orbit, spares and ones being retired.</p>') if n_all else ''
    layer = ('<div class=gl-layer id=gl-layer role=group aria-label="What the globe shows"><button type=button class=chip data-layer=recent aria-pressed=true>Newest launches</button>'
             '<button type=button class=chip data-layer=fleets aria-pressed=false>Phone-capable fleets</button>'
             + ('<button type=button class=chip data-layer=all aria-pressed=false>Everything in orbit</button>' if n_all else '') + '</div>') if GPF else ''
    credit = (f'<p class=checked id=gl-credit>Orbits: <a href="https://celestrak.org/">CelesTrak</a> GP data'
              + (f'. Newest launches fetched <time datetime="{GPR["fetched_at"]}">{human_dt(GPR["fetched_at"])}</time> ({gp_note})' if GPR else '')
              + (f'. Phone-capable fleets fetched <time datetime="{GPF["fetched_at"]}">{human_dt(GPF["fetched_at"])}</time>: satellites CelesTrak names as Starlink Direct to Cell, AST SpaceMobile, second-generation Globalstar and Lynk, and lists as working' if GPF else '')
              + (f'. Everything in orbit fetched <time datetime="{GPO["fetched_at"]}">{human_dt(GPO["fetched_at"])}</time>: every satellite in CelesTrak’s Starlink and OneWeb groups, and every one it names KUIPER (Amazon Leo), QIANFAN or HULIANWANG DIGUI (China SatNet), plus the phone-capable fleets' if n_all else '')
              + SATCREDIT + '</p>')
    card = ('<p class=gl-pick><button type=button class="btn ghost sm" id=gl-next>Next satellite</button><span>or tap a dot on the globe</span></p>'
            '<div id=gl-card class=gl-card tabindex=-1 role=group aria-labelledby=glc-n hidden><button type=button class=glc-x aria-label="Close satellite details">×</button>'
            '<p class=glc-n id=glc-n></p><p class=glc-net></p><dl><div><dt>Height now</dt><dd class=glc-h></dd></div><div><dt>Speed</dt><dd class=glc-v></dd></div><div><dt>Launched</dt><dd class=glc-d></dd></div></dl>'
            '<p class=glc-p></p></div><p id=gl-live class=sr role=status aria-live=polite></p>')
    return (f'<section class="orbit flg glx" id=live-globe aria-labelledby=lg-h data-base="{root}" data-wv="{asset_v("assets/globe-worker.js")}">'
            f'<div class=gl-head><p class=kicker>Live · real orbits</p><h2 id=lg-h>Where the satellites are right now</h2>'
            f'<p class=ov-intro>Every dot is a real satellite on its latest published orbit, moving in real time. Tap or click one to see what it is.</p>' + layer + '</div>'
            f'<div class=ov-copy>' + (over_me_panel() if n_all else '') +
            f'<div data-for-layer=recent><p class=gl-k id=gl-chips-h>Highlight a launch</p><div class=gl-chips id=gl-chips role=group aria-labelledby=gl-chips-h></div><p class=gl-sum id=gl-sum></p></div>'
            + fleet_p + all_p +
            f'<p class=gl-k id=gl-nets-h>Show or hide a network</p><div class="gl-chips gl-nets" id=gl-nets role=group aria-labelledby=gl-nets-h></div>'
            f'<p class=gl-time id=gl-time></p>'
            + GLOBE_SPEED
            + (share_bar(gsh, root, 'the live satellite globe', canvas='#glview canvas') if GPR else '')
            + credit + '</div>'
            f'<figure class=ov-fig><div id=glview class="globe ov-globe" role=img aria-label="Globe showing broadband and phone-network satellites at their computed current positions. Use the Next satellite button for details of each one."></div>'
            + card +
            f'<figcaption>Real orbits, computed in your browser. Heights to scale; dots enlarged. Drag to spin.</figcaption></figure></section>')
def starship_film_flight_link(root):
    """Flight view: 'Watch the Starship flight' link, shown only while a Starship launch is selected (self-contained inline script)."""
    star = [l['slug'] for l in UPCOMING if l.get('slug') and 'Starship' in (l.get('rocket') or '') + ' ' + l['name']]
    if not star: return ''
    js = ('(function(){var a=document.getElementById("sf-film-link"),s=null;if(!a)return;'
          'var S=' + json.dumps(star, separators=(',', ':')) + ';'
          'var H=' + json.dumps([l['slug'] for l in UPCOMING if l.get('slug') in star and starship_hls(l)], separators=(',', ':')) + ';'
          'function u(){var q=new URLSearchParams(location.search).get("l");if(!q&&!s)return;var k=q||s.value;a.hidden=S.indexOf(k)<0;var h=H.indexOf(k)>=0;a.querySelector("a").textContent=h?"Watch a Starship mission":"Watch the Starship flight";a.querySelector("span").textContent=h?"A 66-second illustration of a different, planned Starship mission. This is not the HLS demonstration.":"A 66-second illustration of a planned Starship mission, from launch to the ship catch.";}'
          'function go(){s=document.getElementById("fl-sel");if(!s)return;s.addEventListener("change",function(){setTimeout(u,0)});u();}'
          'document.addEventListener("click",function(e){if(e.target.closest&&e.target.closest("[data-l]"))setTimeout(u,0)});'
          'window.addEventListener("popstate",u);'
          'if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",go);else go();})();')
    return (f'<style>#sf-film-link[hidden]{{display:none!important}}</style><p class=fl-expl id=sf-film-link hidden><a class="btn ghost sm" href="{root}launches/flight/starship/">Watch the Starship flight</a>'
            f'<span>A 66-second illustration of a planned Starship mission, from launch to the ship catch.</span></p><script>{js}</script>')

def flight_page():
    root = '../../'
    ls = [l for l in UPCOMING if l.get('slug')]
    if not ls: return
    data = [{'id': l['id'], 's': l['slug'], 'm': l.get('mission') or l['name'], 'r': l.get('rocket') or '', 'pv': l.get('provider') or '', 'n': l['net'], 'pr': l['precision'],
             'w': net_text3(l), 'loc': l.get('location') or '', 'st': l.get('status') or '', 'tag': TAG[l['tag']][0], 'tc': TAG[l['tag']][1], 'why': TAG[l['tag']][2],
             'p': flight_profile(l)['id'], 'net': fl_net(l), 'ph': 'phone' in l['who'],
             'x': share_launch(l)['text'], 'sh': share_launch(l)['slug'], 'pg': int(share_has_png(share_launch(l)))} for l in ls]
    profs = {p['id']: {k: p[k] for k in ('title', 'vehicle', 'events', 'keypoints', 'booster') if k in p} | {'src': p.get('source'), 'basis': p.get('basis', ''), 'pay': p.get('payload_note', ''), 'gen': bool(p.get('generic'))} for p in FLIGHT}
    d0 = ls[0]; p0 = flight_profile(d0)
    quick = [l for l in ls if l['tag'] != 'other'][:6]
    if d0 not in quick: quick = [d0] + quick[:5]
    opts = ''.join(f'<option value="{esc(l["slug"])}"{" selected" if l is d0 else ""}>{esc(iso_dt(l["net"]).strftime("%-d %b %Y") if l["precision"] in PRECISE + ("Day",) else when_text(l).split(" · ")[0])} · {esc(l.get("mission") or l["name"])} · {esc(l.get("rocket") or "")}</option>' for l in ls)
    chips = ''.join(f'<a class=chip href="?l={esc(l["slug"])}" data-l="{esc(l["slug"])}"{" aria-current=true" if l is d0 else ""}>{esc(l.get("mission") or l["name"])}</a>' for l in quick)
    src0 = p0.get('source')
    body = (f'<header class=page-head><p class=kicker><a href="{root}launches/">Launches</a> · Flight view</p><h1>Flight view: follow a launch, stage by stage</h1>'
            f'<p class=lede>Follow a launch from the pad to orbit: the climb, each stage event and the moment the satellites are let go. Then see where the newest satellites are right now.</p>'
            f'<p class=fl-expl><a class="btn ghost sm" href="{root}lab/#hot-staging">Watch the explainer</a><span>Starship Flight 15 in three 30-second animations: hot staging, satellite release and the tower catch.</span></p></header>'
            + starship_film_flight_link(root)
            + f'<section class=fl aria-labelledby=fl-h data-base="{root}"><h2 id=fl-h class=sr>Launch infographic</h2>'
            f'<div class=fl-pick><label for=fl-sel class=kicker>Choose a launch</label><select id=fl-sel>{opts}</select>'
            f'<div class=fl-quick role=group aria-label="Quick picks: phone and broadband launches">{chips}</div></div>'
            f'<div class=fl-hud id=fl-hud><div class=fl-top><div><p class=fl-mission id=fl-mission>{esc(d0.get("mission") or d0["name"])}</p>'
            f'<p class=fl-veh id=fl-veh>{esc(d0.get("rocket") or "")} · {esc(d0.get("location") or "")}</p></div>'
            f'<p class=fl-badge>Planned profile · not live telemetry</p></div>'
            f'<div class="fs" id="fs" data-phone="{int('phone' in d0['who'])}"><div class="fs-art" aria-hidden="true">'
            f'<img src="{root}assets/img/flight-hero-1000.webp" srcset="{root}assets/img/flight-hero-760.webp 760w, {root}assets/img/flight-hero-1000.webp 1000w" sizes="(max-width:760px) 100vw, 760px" width="1000" height="864" alt="" decoding="async" fetchpriority="high">'
            f'<svg class="fs-svg" viewBox="0 0 1736 1500" preserveAspectRatio="xMidYMid meet" focusable="false">'
            f'<defs><linearGradient id="fs-body" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#9fd7ff"/><stop offset=".45" stop-color="#ffffff"/><stop offset="1" stop-color="#7f93a8"/></linearGradient>'
            f'<linearGradient id="fs-flameg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff6d6"/><stop offset=".4" stop-color="#f5c26b"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"></linearGradient>'
            f'<radialGradient id="fs-glow"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#f5c26b" stop-opacity=".8"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"></radialGradient>'
            f'<linearGradient id="fs-beamg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#f5c26b"/><stop offset="1" stop-color="#5ec8ff"/></linearGradient></defs>'
            f'<path id="fs-trail" class="fs-trail" d=""/>'
            f'<g id="fs-beam" class="fs-beam" opacity="0"><path class="fs-beam-l" d="M790 215 L1240 880"/><path class="fs-beam-p" d="M790 215 L1240 880"/><circle class="fs-ring" cx="1252" cy="1062" r="70"></circle><circle class="fs-ring r2" cx="1252" cy="1062" r="70"></g>'
            f'<g id="fs-sat" class="fs-sat" opacity="0"><circle class="fs-sat-halo" cx="0" cy="0" r="40"></circle><circle class="fs-sat-core" cx="0" cy="0" r="30"></circle><rect x="-22" y="-13" width="44" height="26" rx="5" class="fs-sat-b"></rect><rect x="-70" y="-9" width="42" height="18" rx="3" class="fs-sat-p"></rect><rect x="28" y="-9" width="42" height="18" rx="3" class="fs-sat-p"></g>'
            f'<g id="fs-boost" class="fs-boost" opacity="0"><path d="M-9 -26 L9 -26 L9 22 L-9 22 Z" class="fs-boost-b"></path><path d="M-9 22 L-15 34 L-9 31 Z M9 22 L15 34 L9 31 Z" class="fs-fin"></g>'
            f'<g id="fs-rocket" class="fs-rocket"><circle id="fs-padglow" class="fs-padglow" cx="0" cy="10" r="70"></circle><path id="fs-flame" class="fs-flame" d="M-11 40 Q0 118 11 40 Z"/><g id="fs-veh-f9" class="fs-veh">'
            f'<path d="M0 -64 C9 -50 13 -36 13 -22 L13 36 L-13 36 L-13 -22 C-13 -36 -9 -50 0 -64 Z" fill="url(#fs-body)"/>'
            f'<path d="M-13 14 L-27 40 L-13 36 Z M13 14 L27 40 L13 36 Z" class="fs-fin"></path><rect x="-13" y="36" width="26" height="6" rx="2" class="fs-noz"></rect>'
            f'<rect x="-13" y="-8" width="26" height="5" class="fs-band"></g>'
            f'<g id="fs-veh-ss" class="fs-veh fs-ss" opacity="0">'
            f'<path d="M0 -78 C10 -62 14 -46 14 -28 L14 40 L-14 40 L-14 -28 C-14 -46 -10 -62 0 -78 Z" fill="url(#fs-body)"/>'
            f'<path d="M-14 -40 L-30 -30 L-30 -16 L-14 -22 Z M14 -40 L30 -30 L30 -16 L14 -22 Z M-14 18 L-32 30 L-32 42 L-14 38 Z M14 18 L32 30 L32 42 L14 38 Z" class="fs-fin"></path><rect x="-14" y="40" width="28" height="6" rx="2" class="fs-noz"></rect></g>'
            f'</g></svg></div>'
            f'<div class="fs-copy"><p class="fs-kicker">Illustration · planned flight</p><p class="fs-title" id="fs-title">From launch to your phone</p><p class="fs-phase" id="fs-phase">Waiting on the pad</p><button type="button" class="fs-pause" id="fs-pause" aria-pressed="false" hidden>Pause rotation</button></div>'
            f'<p class="sr" id="fs-desc">Illustration of the planned flight, not live tracking. A rocket climbs from the glowing launch platform towards a satellite beside the Full Duplex globe. When the satellites are released, the satellite sends a signal down to the phone on the platform.</p></div>'
            f'<div class="fl-bar fl-tiles"><div class="fl-tile fl-clockbox h3d-card h3d-c-cyan"><p class=fl-k>Mission clock</p><p class=fl-clock id=fl-clock role=timer aria-live=off>T− --:--:--</p><p class=fl-next id=fl-next></p></div>'
            f'<div class="fl-tile fl-g h3d-card h3d-c-amber"><p class=fl-k>Speed <span>(est.)</span></p><p class=fl-val><b id=fl-spd>0</b> <span>km/h</span></p><span class=fl-meter aria-hidden=true><i id=fl-spd-bar></i></span></div>'
            f'<div class="fl-tile fl-g h3d-card h3d-c-violet"><p class=fl-k>Height above Earth <span>(est.)</span></p><p class=fl-val><b id=fl-alt>0</b> <span>km</span></p><span class=fl-meter aria-hidden=true><i id=fl-alt-bar></i></span></div></div>'
f'<div class=fl-ctl><div class=fl-btns role=group aria-label="Clock mode"><button type=button class="btn sm" id=fl-live aria-pressed=true>Live clock</button>'
            f'<button type=button class="btn ghost sm" id=fl-replay aria-pressed=false>Replay the flight</button></div>'
            f'<label class=fl-scrub>Scrub through the flight <input id=fl-range type=range min=0 max=1000 value=0 step=1></label></div>'
            f'<section class=fl-chart id=fl-chart aria-labelledby=fl-chart-h><div class=fl-chart-head><h2 id=fl-chart-h>Altitude chart: the planned climb</h2><p class=fl-chart-sub>Planned profile · not live telemetry. Heights are estimates.</p></div>'
            f'<div class=fl-plot><svg id=fl-svg viewBox="0 0 1000 340" role=img aria-label="Ascent profile: planned altitude against time, with stage events marked" preserveAspectRatio="xMidYMid meet"></svg></div><ol class=fl-legend id=fl-legend aria-label="Stage events on the chart"></ol></section>'
            + share_bar(share_launch(d0), root, 'this launch', extra='fl-share" id="fl-share', keep_save=True) +
            f'<p class=fl-status id=fl-status role=status aria-live=polite></p>'
            f'<p class=fl-fine id=fl-note>The clock counts to the launch time in our launch data, refreshed every hour, and every 15 minutes in the six hours before a launch. Speed and altitude follow the planned profile as if the rocket flies exactly on time and on plan. They’re our estimates, not readings from the rocket.</p></div>'
            f'<div class=fl-cols><div><h2 id=fe-h>What happens, step by step</h2><ol class=fl-events id=fl-events aria-labelledby=fe-h>{flight_events_html(p0)}</ol></div>'
            f'<aside class="card fl-side"><p class=kicker>Why it matters for your phone</p><p id=fl-why>{esc(TAG[d0["tag"]][2])}</p>'
            f'<p class=fl-pay id=fl-pay>{esc(p0.get("payload_note", ""))}</p>'
            f'<p class=kicker>Where the timeline comes from</p><p class=fl-src id=fl-src>'
            + (f'Event times: <a href="{esc(src0["url"])}">{esc(src0["label"])}</a>, checked {human(src0["checked"])}. ' if src0 else '')
            + f'{esc(p0.get("basis", ""))} Speed and altitude between events are Full Duplex estimates.</p>'
            f'<p class=fl-fine>Launch times: <a href="https://thespacedevs.com/llapi">The Space Devs Launch Library 2</a>. Times slip often; check on the day.</p></aside></div></section>'
            + live_globe(root, 'flight') +
            f'<section class="card fl-why" aria-labelledby=sp-h><h2 id=sp-h>Why new satellites spread out</h2>'
            f'<p>Rockets drop a whole batch of satellites in one place. To cover the planet, each satellite needs its own slot, so over the following weeks they use small thrusters to climb to slightly different heights. Lower satellites go round faster than higher ones, so the batch slowly stretches into a line, then a ring.</p>'
            f'<p><strong>Why it matters for your phone:</strong> a satellite only helps your phone when it’s overhead. Until a new batch has spread out and reached its working height, it adds little coverage. That’s why a launch today usually means better gaps-in-signal coverage weeks later, not tonight.</p></section>'
            + sources_box(root, 'launches/flight/index.html')
            + signal_block(root, 'flight', heading='Get launch alerts in Signal', intro='Signal is our free weekly direct-to-cell briefing: the launches that matter for your phone, in one email a week.'))
    fdata = json.dumps({'l': data, 'p': profs}, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    body += f'<script type="application/json" id=fl-data>{fdata}</script>'
    ld = [crumbs([('Home', ''), ('Launches', 'launches/'), ('Flight view', 'launches/flight/')])]
    page(og=('Launches', 'Flight view: follow a launch, stage by stage'), path='launches/flight/index.html', title='Flight view: follow a launch, stage by stage',
         description='A webcast-style infographic for upcoming launches: ascent profile, stage events and mission clock, plus a live globe of newly launched broadband and phone satellites.',
         body=body, root=root, current='launches/index.html', jsonld=ld, cls='is-flight', lastmod=BUILD_NOW.isoformat()[:10],
         scripts=f'<script defer src="{root}assets/flight-globe.js"></script><script defer src="{root}assets/flight.js"></script><script defer src="{root}assets/share.js"></script><link rel="stylesheet" href="{root}assets/bot-panel/bot-panel.css?v={asset_v("assets/bot-panel/bot-panel.css")}"><script defer src="{root}assets/bot-panel/bot-panel.js?v={asset_v("assets/bot-panel/bot-panel.js")}"></script>',
         search_text='Flight view. Launch infographic: ascent profile, Max-Q, MECO, stage separation, fairing, booster landing, SECO, payload deployment. Globe of new Starlink, Amazon Leo and phone satellites.')
# ---------------------------------------------------------------- journey explainer (src/pages/journey.html; animations in style.css + assets/journey.js)
JOURNEY_MINI = ('<svg viewBox="0 0 150 90" aria-hidden=true focusable=false><rect width=150 height=90 rx=12 fill="#0c1830"/><path d="M0 78C30 62 60 58 90 64S130 80 150 76V90H0z" fill="#16243d"/>'
                '<path d="M40 64L75 18 116 70" fill=none stroke="#00cfff" stroke-width=1.6 stroke-dasharray="3 4"/><rect x=64 y=12 width=22 height=10 rx=2 fill="#e8eef7"/><rect x=50 y=14 width=12 height=6 fill="#06324a" stroke="#00cfff"/><rect x=88 y=14 width=12 height=6 fill="#06324a" stroke="#00cfff"/>'
                '<rect x=34 y=56 width=10 height=17 rx=2 fill="#1b2840" stroke="#8fdbff"/><path d="M108 74h16M112 74l4-10 4 10" stroke="#7f93a8" stroke-width=1.6 fill="none"/></svg>')
def journey_card(root):
    return (f'<section class="card jcard" aria-labelledby=jc-h>{JOURNEY_MINI}<div><p class=kicker>Explainer</p><h2 id=jc-h><a href="{root}journey/">What happens when you hit send</a></h2>'
            f'<p>Follow one text from a hillside with no signal, up to a satellite, through the mobile network and on to the person you’re texting. Six short animated scenes.</p></div></section>')
def journey_page():
    meta, body, _ = read_src(SRC / 'pages' / 'journey.html'); root = '../'; url = BASE + 'journey/'
    share = share_btn('What happens when you hit send from a phone with no signal: one text message, via satellite, in six scenes.', url)
    body = body.replace('<!--SHARE-TOP-->', f'<p class=row-cta>{share}{follow_btn()}</p>')
    body += (f'<div class=share-end><p>Know someone who still thinks satellite phones need a brick-sized handset? Send them this.</p>{share}{follow_btn()}</div>'
             + signal_block(root, 'journey', heading='Get Signal: the weekly direct-to-cell briefing', intro='One email a week on satellite-to-phone, mobile networks and what it means for you, from a mobile network insider with over 13 years in GSM. Plain English, with sources.'))
    ld = [crumbs([('Home', ''), ('What happens when you hit send', 'journey/')]),
          {'@context': 'https://schema.org', '@type': 'Article', 'headline': meta['title'], 'description': meta['description'], 'author': AUTHOR, 'publisher': PUBLISHER,
           'mainEntityOfPage': url, 'inLanguage': 'en-GB', 'image': [f'{BASE}assets/og/v2/journey.jpg'], 'datePublished': '2026-11-10'}]
    page(og=('Explainer', 'What happens when you hit send: one text, via satellite'), gloss=True, path='journey/index.html', title=meta['title'], description=meta['description'],
         body=body, root=root, current='', jsonld=ld, cls='is-journey', lastmod='2026-11-10', scripts=f'<script defer src="{root}assets/journey.js"></script>',
         full_title='What happens when you hit send: a text via satellite | Full Duplex')
# ---------------------------------------------------------------- Inner Signal explainer (src/pages/inner-signal.html; scroll animation in assets/inner-signal.js + .css)
def inner_signal_card(root):
    return (f'<section class="card jcard" aria-labelledby=is-h>'
            f'<img class=is-thumb src="{root}assets/img/inner-signal/p-sat.webp" width="400" height="400" alt="" decoding="async">'
            f'<div><p class=kicker>Explainer · new</p><h2 id=is-h><a href="{root}inner-signal/">Inner Signal: the life of a phone call</a></h2>'
            f'<p>Ride a phone call from a mobile in Warminster to a hiker with no mast, via satellite, then on to the bill. Fourteen animated chapters, in plain English.</p></div></section>')
def inner_signal_page():
    meta, body, _ = read_src(SRC / 'pages' / 'inner-signal.html'); root = '../'; url = BASE + 'inner-signal/'
    share = share_btn('Inner Signal: follow one phone call from a mobile in Warminster to a hiker with no mast, via satellite, all the way to the bill.', url)
    body = body.replace('<!--SHARE-TOP-->', f'<p class=row-cta>{share}{follow_btn()}</p>').replace('<!--SHARE-END-->',
        f'<div class=share-end><p>Know someone who has always wondered what happens between dialling and ringing? Send them this.</p>{share}{follow_btn()}</div>')
    mid = signal_block(root, 'inner-signal-mid', variant='mid', source='site', heading='Get the next chapter in your inbox',
                       intro='The chapters below stay here. Signal is the Friday briefing on satellite-to-phone, from a mobile network insider with over 13 years in GSM.',
                       label='Get the next chapter in your inbox')
    if '<!--MID-SIGNAL-->' not in body:
        raise SystemExit('inner-signal: missing <!--MID-SIGNAL--> placeholder after chapter 7')
    body = body.replace('<!--MID-SIGNAL-->', mid)
    body += signal_block(root, 'inner-signal', source='site', heading='Get Signal: the weekly direct-to-cell briefing', intro='One email a week on satellite-to-phone, mobile networks and what it means for you, from a mobile network insider with over 13 years in GSM. Plain English, with sources.')
    css = f'<link rel="stylesheet" href="{root}assets/inner-signal.css?v={asset_v("assets/inner-signal.css")}">'
    ld = [crumbs([('Home', ''), ('Inner Signal', 'inner-signal/')]),
          {'@context': 'https://schema.org', '@type': 'Article', 'headline': meta['title'], 'description': meta['description'], 'author': AUTHOR, 'publisher': PUBLISHER,
           'mainEntityOfPage': url, 'inLanguage': 'en-GB', 'image': [f'{BASE}assets/og/v2/inner-signal.jpg'], 'datePublished': '2026-11-22'}]
    page(og=('Explainer', 'Inner Signal: the life of a phone call'), gloss=True, path='inner-signal/index.html', title=meta['title'], description=meta['description'],
         body=body, root=root, current='inner-signal/index.html', cls='is-inner', index=True, search=True, lastmod='2026-11-22', sources=['src/pages/inner-signal.html', 'scripts/gen_inner_signal.py'], jsonld=ld, head_extra=css,
         og_art=ROOT / 'assets' / 'img' / 'inner-signal' / 'satellite-beam.webp', og_sub='Fourteen chapters. One phone call. Via satellite.',
         scripts=f'<script defer src="{root}assets/inner-signal.js"></script>')
# ---------------------------------------------------------------- satellites explainer (src/satellites.json; drawings in scripts/satviz.py)
def const_item(cid): return next((i for i in CONST['direct_to_device'] + CONST['broadband_only'] if i['id'] == cid), None)
def sats_card(root):
    return (f'<section class="card jcard scard" aria-labelledby=sc-h>{satviz.scene("bluebird")}<div><p class=kicker>Explainer · new</p><h2 id=sc-h><a href="{root}satellites/">Meet the satellites</a></h2>'
            f'<p>What a Starlink, a BlueBird, a Lynk and a Globalstar satellite look like, how high they fly and how they reach an ordinary phone. Plus why Amazon Leo isn’t a phone satellite (yet).</p></div></section>')
def SAT_CHIPS():
    out = []
    for cid, nm, col in (('starlink-dtc', 'Starlink DTC', '#00cfff'), ('ast', 'BlueBirds', '#ff9a3c'), ('globalstar', 'Globalstar', '#b58cff'), ('lynk', 'Lynk', '#6ee79a')):
        c = const_item(cid)
        if c and c.get('count') is not None: out.append((f'{c["count"]:,} {nm}', col))
    return out
def sat_share(f, ci):
    n = ci['count'] if ci and ci.get('count') is not None else None
    lede = first_sentence(f['lede'], 150)
    if lede.split(' ', 1)[0] in ('A', 'An', 'The', 'Few'): lede = lede[:1].lower() + lede[1:]
    cnt = f' {n:,} in orbit today.' if n else ''
    return share_item(f'sat-{f["id"]}', text=f'Meet {f["short"] if f["short"] != f["name"] else f["name"]}: {lede}{cnt}{" What it looks like and how it reaches your phone:" if f["phone"] else " Why it doesn’t talk to your phone (yet):"}',
                      title=f'Meet the satellites: {f["name"]}', path='satellites/', anchor=f['id'], desc=f['lede'][:157] + ('…' if len(f['lede']) > 157 else ''),
                      alt=f'Illustration of {SAT_NAME.get(f["anim"], f["name"])} by Full Duplex',
                      render={'kind': 'dom', 'page': 'satellites/?nowelcome', 'sel': f'#{f["id"]} .sc-art > :first-child', 'layout': 'square', 'kicker': f'Meet the satellites · {f["operator"]}',
                              'title': f['name'], 'sub': (f'{n:,} in orbit · ' if n else '') + ('Talks to ordinary phones' if f['phone'] else 'Dishes only, not phones'), 'color': f['color']})
def satellites_page():
    root = '../'; url = BASE + 'satellites/'; S = SATS['sources']
    def src(keys):
        if not keys: return ''
        return '<span class=sc-src>Source: ' + ' · '.join(f'<a href="{esc(S[k][1])}">{esc(S[k][0])}</a>' for k in keys) + '</span>'
    fams = SATS['families']
    jump = ''.join(f'<li><a href="#{f["id"]}" style="--c:{f["color"]}">{satviz.scene(f["anim"])}<span><i aria-hidden=true></i>{esc(f["short"])}</span></a></li>' for f in fams)
    # infographic 1: phone antennas to scale (sides in metres; BlueBird squares have the same area as the real array)
    scale = [('Lynk', 'whole satellite, about 1 m across', 1, 1, '#6ee79a', ['keeptrack-lynk']),
             ('Starlink DTC', 'phone antenna, about 2.7 × 2.3 m', 2.7, 2.3, '#00cfff', ['astrospace-dtc']),
             ('BlueBird Block 1', 'array about 64 m² (693 sq ft)', 8.02, 8.02, '#ff9a3c', ['keeptrack-ast']),
             ('BlueBird Block 2', 'array about 223 m² (2,400 sq ft)', 14.93, 14.93, '#ff9a3c', ['space-bb2'])]
    person = '<svg class=person viewBox="0 0 10 36" aria-hidden=true focusable=false><circle cx=5 cy=4 r=3.4 fill="#9fb0c3"/><path d="M1.5 10h7l-.6 12H7.2L6.8 35H3.2L2.8 22H2.1z" fill="#9fb0c3"/></svg>'
    sc_li = ''.join(f'<li style="--w:{w};--h:{h};--c:{c}"><span class=sqbox><span class=sq aria-hidden=true></span></span><b>{esc(n)}</b><span>{esc(t)}</span></li>' for n, t, w, h, c, _ in scale)
    sc_src = src(sorted({k for *_, ks in scale for k in ks}, key=list(S).index))
    scale_html = (f'<section class=sat-info aria-labelledby=scale-h><p class=kicker>To scale</p><h2 id=scale-h>How big is the bit that talks to your phone?</h2>'
                  f'<p class=l-intro>Bigger antennas can hear a phone’s weak signal from further away. Drawn to the same scale, next to a 1.8 m person. BlueBird squares have the same area as the real arrays.</p>'
                  f'<ul class=scale-row><li class=sp style="--h:1.8"><span class=sqbox>{person}</span><b>Person</b><span>1.8 m tall</span></li>{sc_li}</ul>'
                  f'<p class=l-credit>Globalstar’s antenna size: TBC. Amazon Leo isn’t shown because it doesn’t talk to phones. {sc_src}</p>'
                  + share_bar(share_item('sat-scale', text='How big is the bit that talks to your phone? Lynk, Starlink and BlueBird antennas drawn to the same scale, next to a 1.8 m person. BlueBird’s is about 223 m².',
                                         title='How big is the bit that talks to your phone?', path='satellites/', anchor='scale-h',
                                         desc='Phone antennas on Lynk, Starlink Direct to Cell and AST’s BlueBirds, drawn to the same scale next to a person.',
                                         alt='Satellite phone antennas drawn to scale next to a person',
                                         render={'kind': 'dom', 'page': 'satellites/?nowelcome', 'sel': '.scale-row', 'layout': 'wide', 'kicker': 'To scale',
                                                 'title': 'How big is the bit that talks to your phone?', 'sub': 'Antennas drawn to the same scale, next to a 1.8 m person'}),
                              root, 'the antennas-to-scale chart') + '</section>')
    # infographic 2: how high they fly
    alts = [('Starlink DTC', 360, 'about 360 km', '#00cfff', ['keeptrack-dtc']), ('BlueBird', 520, 'about 520 km', '#ff9a3c', ['keeptrack-ast']),
            ('Amazon Leo', 630, '590 to 630 km', '#f5c26b', ['wiki-leo']), ('Globalstar', 1414, 'about 1,414 km', '#b58cff', ['gs-fcc-c3'])]
    al_li = ''.join(f'<li style="--c:{c}"><span class=al-n>{esc(n)}</span><span class=al-bar><i style="width:{100 * v / 1414:.1f}%"></i></span><span class=al-v>{esc(t)}</span></li>' for n, v, t, c, _ in alts)
    alt_html = (f'<section class=sat-info aria-labelledby=alt-h><p class=kicker>Height</p><h2 id=alt-h>How high they fly</h2>'
                f'<p class=l-intro>Lower satellites are closer to your phone, so the signal has less distance to cover, but each one passes overhead faster and you need more of them.</p>'
                f'<ul class=alt-chart>{al_li}<li style="--c:#6ee79a"><span class=al-n>Lynk</span><span class="al-bar tbc"></span><span class=al-v>low orbit, height TBC</span></li></ul>'
                f'<p class=l-credit>{src(["keeptrack-dtc", "keeptrack-ast", "wiki-leo", "gs-fcc-c3", "keeptrack-lynk"])}</p>'
                + share_bar(share_item('sat-height', text='How high the satellites that talk to phones fly: ' + ', '.join(f'{n} {t}' for n, v, t, c, _ in alts) + '. Closer means a stronger signal, but you need more of them.',
                                       title='How high phone satellites fly', path='satellites/', anchor='alt-h',
                                       desc='Starlink Direct to Cell, BlueBird, Amazon Leo and Globalstar altitudes compared, with sources.',
                                       alt='Bar chart of satellite altitudes',
                                       render={'kind': 'dom', 'page': 'satellites/?nowelcome', 'sel': '.alt-chart', 'layout': 'wide', 'kicker': 'Height',
                                               'title': 'How high phone satellites fly', 'sub': 'Lower is closer to your phone, but each one passes faster'}),
                            root, 'the satellite heights chart') + '</section>')
    cards = []; rows = []
    for f in fams:
        ci = const_item(f['count_id'])
        if ci and ci['count'] is not None:
            cnt = (f'<p class=sc-count><b>{ci["count"]:,}</b><span>{esc(ci["count_label"])} · as of <time datetime="{ci["as_of"]}">{human(ci["as_of"])}</time> · '
                   f'Source: <a href="{esc(ci["source"]["url"])}">{esc(ci["source"]["label"])}</a></span>'
                   + (f'<span class=sc-cnote>{esc(ci["count_note"])}</span>' if ci.get("count_note") else '') + '</p>')
            cnt_s = f'{ci["count"]:,} ({human(ci["as_of"], False)})'
        else:
            cnt = '<p class=sc-count><b>TBC</b><span>No sourced count yet</span></p>'; cnt_s = 'TBC'
        facts = ''.join(f'<div><dt>{esc(x["k"])}</dt><dd>{esc(x["v"])} {src(x["s"])}</dd></div>' for x in f['facts'])
        nxt = f'<p class=sc-next><strong>What’s next:</strong> {esc(f["next"]["v"])} {src(f["next"]["s"])}</p>'
        badge = f'<span class="sc-badge{"" if f["phone"] else " no"}">{esc(f["badge"])}</span>'
        wv = next((v for v in EXPL['sat_videos'] if v['sat'] == f['id']), None)
        watch = (f'<p class=sc-watch><a class="btn ghost sm" href="{root}lab/#{wv["id"]}">Watch it unfold<span class=sr>: 30-second video of {esc(f["short"])}</span></a></p>' if wv else '')
        cards.append(f'<article class=satcard id="{f["id"]}" style="--c:{f["color"]}" aria-labelledby="h-{f["id"]}">'
                     f'<figure class=sc-art>{satviz.scene(f["anim"], "card")}<figcaption>Illustration drawn by Full Duplex from public descriptions. Not to scale.</figcaption></figure>'
                     f'<div class=sc-body><p class=kicker>{esc(f["operator"])}</p>{badge}<h2 id="h-{f["id"]}">{esc(f["name"])}</h2><p class=sc-lede>{esc(f["lede"])}</p>'
                     f'{cnt}<dl class=sc-facts>{facts}</dl>{nxt}{watch}{share_bar(sat_share(f, ci), root, f["name"])}</div></article>')
        rows.append(f'<tr><th scope=row><a href="#{f["id"]}">{esc(f["short"])}</a></th><td data-l="Ordinary phones?">{"Yes" if f["phone"] else "No, dishes only"}</td><td data-l="Frequencies">{esc(f["glance"]["spec"])}</td><td data-l="Today">{esc(f["glance"]["today"])}</td><td data-l="In orbit">{cnt_s}</td></tr>')
    glance = ('<section class=sat-info aria-labelledby=gl-h><p class=kicker>At a glance</p><h2 id=gl-h>Which is which</h2><div class=tablewrap><table class=sat-table>'
              '<thead><tr><th scope=col>Satellite</th><th scope=col>Talks to ordinary phones?</th><th scope=col>Whose frequencies</th><th scope=col>What works today</th><th scope=col>In orbit</th></tr></thead>'
              f'<tbody>{"".join(rows)}</tbody></table></div><p class=l-credit>Sources are listed with each satellite above. Satellite counts come from our <a href="{root}launches/#cnt-h">launch tracker</a> and change with every launch.</p></section>')
    share = share_btn('Meet the satellites that talk to your phone: what Starlink, AST’s BlueBird, Lynk and Globalstar look like and how they work.', url)
    life = SATS['working_life']
    life_icons = {
        'power': '<rect x="9" y="7" width="6" height="10" rx="1"></rect><path d="M7 12h2M15 12h2"></path><rect x="1.5" y="8" width="5.5" height="8" rx=".5"></rect><rect x="17" y="8" width="5.5" height="8" rx=".5"></rect><path d="M12 12h.01" stroke-width="3"></path>',
        'heat': '<path d="M7 14c-2-2 2-4 0-6s2-4 0-5"></path><path d="M12 14c-2-2 2-4 0-6s2-4 0-5"></path><path d="M17 14c-2-2 2-4 0-6s2-4 0-5"></path><rect x="3" y="17" width="18" height="4" rx="1"></rect><path d="M12 19h.01"></path>',
        'pointing': '<circle cx="12" cy="12" r="7"></circle><circle cx="12" cy="12" r="2.5"></circle><path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>',
        'disposal': '<path d="M3 18a15 15 0 0 1 18 0"></path><path d="M4 21.5a14 14 0 0 1 16 0"></path><path d="M5 4c5 0 9 2 10 8" stroke-dasharray="0 .1 3 2"></path><path d="M12 10l3.5 3 3-3.5"></path>',
    }
    life_cards = []
    for part in life['parts']:
        links = ' · '.join(f'<a href="{esc(SATS["sources"][k][1])}">{esc(SATS["sources"][k][0])}<span class=sr> (opens in a new tab)</span></a>' for k in part['sources'])
        label = 'Source' if len(part['sources']) == 1 else 'Sources'
        life_cards.append(f'<li class="card sl-card"><div class=sl-head><span class=sl-icon><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{life_icons[part["icon"]]}</svg></span><h3>{esc(part["q"])}</h3></div>'
                          f'<p>{esc(part["text"])}</p><p class=sc-src>{label}: {links} · checked <time datetime="{life["checked"]}">{date.fromisoformat(life["checked"]).day} {MON[date.fromisoformat(life["checked"]).month-1]} {date.fromisoformat(life["checked"]).year}</time></p></li>')
    working_html = (f'<section class=sat-info id=satellite-life aria-labelledby=satellite-life-h><p class=kicker>Behind the signal</p><h2 id=satellite-life-h>{esc(life["title"])}</h2>'
                    f'<p class=sl-intro>{esc(life["intro"])}</p><ul class=sl-grid>{"".join(life_cards)}</ul></section>')
    body = (f'<header class="page-head sathead"><p class=kicker>Explainer · satellite to phone</p><h1>Meet the satellites</h1>'
            f'<p class=lede>The satellites that can talk to an ordinary phone, and one that can’t yet. Where they are right now, what each looks like, how high it flies, how it reaches your phone and who it works with.</p></header>'
            + live_globe(root, 'sats') +
            f'<div class="page-head sathead sathead-2"><p class=jcred>Written by a mobile network insider with over 13 years in GSM, from IVR and SMS to call routing and thin and thick MVNOs.</p>'
            f'<p class=row-cta>{share}{follow_btn()}</p><ul class=sat-jump aria-label="Jump to a satellite">{jump}</ul></div>'
            + scale_html + alt_html + ''.join(cards) + glance + working_html
            + f'<p class=l-credit>Checked {human(SATS["checked"])}. Illustrations are drawn by Full Duplex from public descriptions and are not to scale. Where we couldn’t find a reliable figure we say TBC. Watch the next launches on our <a href="{root}launches/">launch tracker</a>.</p>'
            + f'<div class=share-end><p>Know someone who thinks every satellite is the same? Send them this.</p>{share}{follow_btn()}</div>'
            + sources_box(root, 'satellites/index.html')
            + signal_block(root, 'satellites', heading='Get Signal: the weekly direct-to-cell briefing', intro='One email a week on satellite-to-phone, mobile networks and what it means for you, from a mobile network insider with over 13 years in GSM. Plain English, with sources.'))
    ld = [crumbs([('Home', ''), ('Meet the satellites', 'satellites/')]),
          {'@context': 'https://schema.org', '@type': 'Article', 'headline': 'Meet the satellites', 'description': 'What Starlink Direct to Cell, AST SpaceMobile BlueBird, Amazon Leo, Lynk and Globalstar satellites look like, how high they fly and how they reach an ordinary phone.',
           'author': AUTHOR, 'publisher': PUBLISHER, 'mainEntityOfPage': url, 'inLanguage': 'en-GB', 'image': [f'{BASE}assets/og/v2/satellites.jpg'], 'datePublished': SATS['checked']}]
    page(og=('Explainer', 'Meet the satellites that talk to your phone', SAT_CHIPS()), gloss=True, path='satellites/index.html', title='Meet the satellites',
         full_title='Meet the satellites: Starlink, BlueBird, Lynk, Globalstar and Amazon Leo explained | Full Duplex',
         description='What Starlink Direct to Cell, AST SpaceMobile BlueBird, Amazon Leo, Lynk and Globalstar satellites look like, how high they fly and how they reach an ordinary phone. Plain English, with sources.',
         body=body, root=root, current='satellites/index.html', jsonld=ld, cls='is-sats', head_extra=f'''<link rel="stylesheet" href="{root}assets/satellites-life.css?v={asset_v('assets/satellites-life.css')}">''', lastmod=SATS['checked'], scripts=f'<script defer src="{root}assets/flight-globe.js"></script><script defer src="{root}assets/share.js"></script>')
# ---------------------------------------------------------------- Starship explainer videos (/explainers/; src/explainers.json + assets/explainers/)
EXPL = json.loads((SRC / 'explainers.json').read_text())
def expl_file(rel, root): return f'{root}{rel}?v={asset_v(rel)}'
def explainers_card(root):
    return (f'<section class="card xcard" aria-labelledby=xc-h><p class=kicker>Explainers · 30 seconds each</p><h2 id=xc-h><a href="{root}lab/#hot-staging">Starship explained: launch, satellite release and the catch</a></h2>'
            f'<p>Three short animations from Starship Flight 15: how the rocket splits in two, how 26 satellites leave one door, and how the tower caught the ship. Simple physics, and what it means for your phone.</p>'
            f'<p class=row-cta><a class="btn ghost" href="{root}lab/#hot-staging">Watch the explainers</a></p></section>')
# ---------------------------------------------------------------- Full Duplex Lab hub (/lab/; replaces /explainers/, 21 Dec 2026)
# Left column: Interactive (3D Doppler Pass Simulator, 3D Carrier Bolt-On Stage, Live Satellite Globe).
# Right column: Hardware Explainers (the Starship + satellite videos that used to live on /explainers/).
def lab_thumb(name, root, alt, w, h):
    rel = f'assets/lab/{name}'
    return (f'<img class=lab-thumb src="{root}{rel}.webp?v={asset_v(rel + ".webp")}" alt="{esc(alt)}" width={w} height={h} loading=lazy decoding=async>')
def lab_page():
    root = '../'
    psh = share_item('explainers', text='Starship explained in 30 seconds: hot staging, how 26 satellites leave one door, and the first tower catch from orbit. Three short animations with the maths:',
                     title='Starship explained in 30 seconds', path='lab/', desc='Three 30-second animations from Starship Flight 15: hot staging, satellite release and the tower catch.',
                     alt='Three Full Duplex Starship explainer videos', img='assets/explainers/card-explainers-v2.jpg')
    figs, ld_v = '', []
    for i, v in enumerate(EXPL['videos']):
        vid, mp4, poster = v['id'], f'assets/explainers/{v["id"]}.mp4', f'assets/explainers/{v["id"]}.jpg'
        sh = share_item(f'x-{vid}', text=v['share'], title=v['title'], path='lab/', anchor=vid, desc=v['intro'][:150].rsplit(' ', 1)[0] + '…',
                        alt=v['alt'], img=f'assets/explainers/card-{vid}-v2.jpg')
        figs += (f'<article class="lab-card lab-vid" id={vid} aria-labelledby={vid}-h><div class=lab-vid-media><video controls playsinline preload=metadata width=864 height=1080 poster="{expl_file(poster, root)}" aria-describedby={vid}-p>'
                 f'<source src="{expl_file(mp4, root)}" type="video/mp4"><a href="{expl_file(mp4, root)}">Download the video (MP4)</a></video></div>'
                 f'<div class=lab-vid-copy><p class=kicker>{esc(v["kicker"])}</p><h3 id={vid}-h>{esc(v["title"])}</h3><p id={vid}-p>{esc(v["intro"])}</p>'
                 f'<details class=lab-more><summary>The details and why it matters</summary><p class=xv-facts>{esc(v["facts"])}</p><p class=xv-why><strong>Why it matters for your phone:</strong> {esc(v["phone"])}</p></details>'
                 + share_bar(sh, root, v['title']) + '</div></article>')
        ld_v.append({'@context': 'https://schema.org', '@type': 'VideoObject', 'name': v['title'], 'description': v['intro'], 'thumbnailUrl': BASE + poster,
                     'contentUrl': BASE + mp4, 'uploadDate': EXPL['updated'] + 'T12:00:00+00:00', 'duration': 'PT30S', 'publisher': PUBLISHER, 'inLanguage': 'en-GB'})
    sat_figs = ''
    for v in EXPL['sat_videos']:
        vid, mp4, poster = v['id'], f'assets/explainers/{v["file"]}.mp4', f'assets/explainers/{v["file"]}.jpg'
        vsrc = ' · '.join(f'<a href="{esc(u)}">{esc(l)}</a>' for l, u in v['sources'])
        stat = f'<p class=xv-facts>{esc(v["status"])}</p>' if v.get('status') else ''
        sat_figs += (f'<article class="lab-card lab-vid" id={vid} aria-labelledby={vid}-h><div class=lab-vid-media><video controls playsinline preload="none" width=864 height=1080 poster="{expl_file(poster, root)}" aria-label="{esc(v["alt"])}" aria-describedby={vid}-p>'
                     f'<source src="{expl_file(mp4, root)}" type="video/mp4"><a href="{expl_file(mp4, root)}">Download the video (MP4)</a></video></div>'
                     f'<div class=lab-vid-copy><p class=kicker>{esc(v["kicker"])}</p><h3 id={vid}-h>{esc(v["title"])}</h3><p id={vid}-p>{esc(v["intro"])}</p>'
                     + (f'<details class=lab-more><summary>Status and sources</summary>{stat}<p class=xv-src>Sources: {vsrc}</p></details>' if stat else f'<p class=xv-src>Sources: {vsrc}</p>')
                     + f'<p class=row-cta><a class="btn ghost sm" href="{root}satellites/#{v["sat"]}">See it on the satellites page</a></p></div></article>')
        ld_v.append({'@context': 'https://schema.org', '@type': 'VideoObject', 'name': v['title'], 'description': v['intro'], 'thumbnailUrl': BASE + poster,
                     'contentUrl': BASE + mp4, 'uploadDate': EXPL['updated'] + 'T12:00:00+00:00', 'duration': 'PT30S', 'publisher': PUBLISHER, 'inLanguage': 'en-GB'})
    srcs = ' · '.join(f'<a href="{esc(s["url"])}">{esc(s["label"])}</a>' for s in EXPL['sources'])

    toys = [
        dict(cls='lab-toy is-flagship', href='lab/doppler/', thumb='doppler-pass', alt='The 3D Doppler Shift station: a satellite sweeping over a phone on a glowing pedestal, with compressed blue-shifted waves',
             tags=['Interactive 3D', '1.9 GHz LEO'], title='3D Doppler Pass Simulator', flag='Flagship',
             desc='Watch a direct-to-cell satellite sweep overhead, see its radio waves compress as it approaches and stretch as it leaves, and hear the shift. Compare Starlink and AST BlueBird orbits.',
             cta='Launch simulator'),
        dict(cls='lab-toy', href='compare/#cmp-3d', thumb='carrier-stage', alt='The 3D Carrier Bolt-On Stage: a glossy T-Mobile carrier bot on a lit pedestal with its satellite bolt-ons',
             tags=['Interactive 3D', '8 Live Carriers'], title='3D Carrier Bolt-On Stage', flag='',
             desc='Pick a live carrier and watch its verified satellite bolt-ons snap into place: texts, apps and light data, app calls, emergency use and its satellite partner.',
             cta='Open carrier stage'),
        dict(cls='lab-toy', href='satellites/#live-globe', thumb='live-globe', alt='The live satellite globe on the Meet the satellites page, showing real satellite orbits in real time',
             tags=['Live Orbit View', 'Real-Time LEO'], title='Live Satellite Globe', flag='',
             desc='Spin a 3D globe of the satellites we track, moving on their latest published orbits in real time. Tap a satellite to see what it is.',
             cta='Open live globe'),
    ]
    toy_html = ''
    for t in toys:
        tags = ''.join(f'<span class=lab-tag>{esc(x)}</span>' for x in t['tags'])
        flag = f'<span class=lab-flag>{esc(t["flag"])}</span>' if t['flag'] else ''
        toy_html += (f'<article class="lab-card {t["cls"]}"><a class=lab-toy-media href="{root}{t["href"]}" tabindex=-1 aria-hidden=true>{lab_thumb(t["thumb"], root, t["alt"], 960, 600)}</a>'
                     f'<div class=lab-toy-copy><p class=lab-tags>{flag}{tags}</p><h3><a href="{root}{t["href"]}">{esc(t["title"])}</a></h3><p>{esc(t["desc"])}</p>'
                     f'<p class=row-cta><a class="btn lab-cta" href="{root}{t["href"]}">{esc(t["cta"])} <span aria-hidden=true>→</span></a></p></div></article>')

    body = (f'<header class="page-head lab-head"><p class=kicker>Full Duplex Lab · Interactive 3D and hardware explainers</p><h1>Full Duplex Lab</h1>'
            f'<p class=lede>Hands-on 3D tools that show how satellites reach your phone, next to short animated explainers of the rockets and satellites that make it possible.</p>'
            f'<p class=lab-jump><a href="#interactive">Interactive</a><a href="#hardware">Hardware explainers</a></p></header>'
            f'<div class=lab-cols>'
            f'<section class="lab-col lab-col-play" id=interactive aria-labelledby=lab-play-h><div class=lab-col-head><p class=kicker>Play with it</p><h2 id=lab-play-h>Interactive</h2>'
            f'<p>Drag, scrub and spin: live 3D tools built on the same data as our tracker.</p></div>{toy_html}</section>'
            f'<section class="lab-col lab-col-hw" id=hardware aria-labelledby=lab-hw-h><div class=lab-col-head><p class=kicker>Watch it · 30 seconds each</p><h2 id=lab-hw-h>Hardware Explainers</h2>'
            f'<p>Three short animations from Starship Flight 15 (13–14 Nov 2026), then four stylised 3D models of the satellites that talk to phones. On Flight 16 (21–22 Dec 2026), <a href="https://www.spacex.com/launches/starship-flight-16" rel="noopener">SpaceX</a> caught both the Super Heavy booster and the ship, the first full recovery of an orbital rocket, and deployed 24 more Starlink V3 satellites.</p>'
            f'<p class=lab-col-share>{share_bar(psh, root, "the Starship explainers", tag="span", extra="shr-in")}</p></div>'
            f'<div class=lab-vids>{figs}'
            f'<p class=lab-sub id=satellites-unfolded>Satellites · the satellites, unfolded</p>{sat_figs}</div></section>'
            f'</div>'
            f'<section class="card tlink lab-why" aria-labelledby=xw-h><p class=kicker>Why Starship matters to telcos</p><h2 id=xw-h><a href="{root}articles/why-starship-is-a-telco-story/">Why Starship is a telco story</a></h2>'
            f'<p>Cheaper, bigger launches change how many satellites can be put up, and that includes the satellites that talk straight to ordinary phones.</p>'
            f'<p class=row-cta><a class="btn ghost" href="{root}articles/why-starship-is-a-telco-story/">Read the analysis</a><a class="btn ghost" href="{root}launches/flight/">Open the flight view</a><a class="btn ghost" href="{root}launches/">Upcoming launches</a></p></section>'
            f'<p class=l-credit>The animations use illustrative physics (simple models with round-number inputs), not flight telemetry. Mission times and facts: {srcs}. Videos have captions burned in, so they work with the sound off.</p>'
            + sources_box(root, 'explainers/index.html')
            + signal_block(root, 'explainers', heading='Get launch alerts in Signal', intro='Signal is our free weekly direct-to-cell briefing: the launches that matter for your phone, explained simply, in one email a week.'))
    page(og=('Full Duplex Lab', 'Interactive 3D tools and hardware explainers', [('Doppler simulator', OGC['cyan']), ('Carrier stage', OGC['live']), ('Starship explainers', OGC['trial'])]),
         path='lab/index.html', title='Full Duplex Lab', full_title='Full Duplex Lab: 3D tools and hardware explainers',
         description='Play with the 3D Doppler pass simulator, carrier bolt-on stage and live satellite globe, and watch short Starship and satellite hardware explainers.',
         body=body, root=root, current='lab/index.html', jsonld=ld_v, cls='is-lab is-lab-hub', lastmod=EXPL['updated'],
         sources=['scripts/build.py', 'src/explainers.json', 'style.css'],
         scripts=f'<script defer src="{root}assets/share.js"></script>')
    # /explainers/ moved to /lab/: same stub convention as the legacy .html addresses (noindex, canonical, meta refresh, hash kept).
    (ROOT / 'explainers').mkdir(parents=True, exist_ok=True)
    (ROOT / 'explainers' / 'index.html').write_text(
        '<!doctype html><html lang=en-GB><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">'
        '<title>Page moved | Full Duplex</title><meta name=robots content="noindex"><link rel=canonical href="' + BASE + 'lab/">'
        '<meta http-equiv="refresh" content="0; url=/lab/"><meta name=color-scheme content=dark>'
        '<style>body{background:#070b14;color:#cfd6e4;font:16px/1.5 system-ui,sans-serif;padding:2rem}a{color:#8ab4ff}</style>'
        '<script>location.replace("/lab/"+location.search+location.hash)</script></head>'
        '<body><p>This page has moved to <a href="/lab/">' + BASE + 'lab/</a>.</p></body></html>\n')

# ---------------------------------------------------------------- /resources/ (src/resources.json)
def resources_page():
    root = '../'
    secs, ld_items = '', []
    for s in RES['sections']:
        li = ''.join(f'<li>{ext_link(RES["links"][i])}<span class=res-why>{esc(RES["links"][i]["why"])}</span></li>' for i in s['items'])
        secs += (f'<section class=res-sec id={s["id"]} aria-labelledby={s["id"]}-h><h2 id={s["id"]}-h>{esc(s["title"])}</h2><p class=res-intro>{s["intro"].replace("{root}", root)}</p><ul class=res-list>{li}</ul></section>')
        ld_items += [{'@type': 'ListItem', 'position': len(ld_items) + 1, 'name': RES['links'][i]['label'], 'url': RES['links'][i]['url']} for i in s['items']]
    jump = ''.join(f'<li><a href="#{s["id"]}">{esc(s["title"])}</a></li>' for s in RES['sections'])
    body = (f'<header class=page-head><p class=kicker>Resources</p><h1>Sources and further reading</h1>'
            f'<p class=lede>The official pages, regulators, standards and data sets we use when we write about satellite-to-phone, launches and mobile networks. One line on why each is worth your time.</p>'
            f'<p class=res-disc><strong>Independent site, not affiliated with any company listed.</strong> {esc(RES["disclaimer"])}</p>'
            f'<ul class=res-jump aria-label="Jump to a section">{jump}</ul></header>'
            f'{secs}'
            f'<p class=l-credit>Links last checked {human(RES["checked"])}. Pages change and some sites block automated checks, so if a link has moved, <a href="https://x.com/{X}" target=_blank rel="noopener me">tell us on X</a>. Our own data and sources are on the <a href="{root}tracker/">tracker</a>, the <a href="{root}launches/">launch tracker</a> and <a href="{root}satellites/">Meet the satellites</a>.</p>'
            + signal_block(root, 'resources', heading='Get Signal: the weekly direct-to-cell briefing', intro='One email a week on satellite-to-phone, mobile networks and what it means for you, from a mobile network insider with over 13 years in GSM. Plain English, with sources.'))
    ld = [{'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': 'Sources and further reading', 'url': BASE + 'resources/', 'publisher': PUBLISHER, 'inLanguage': 'en-GB',
           'mainEntity': {'@type': 'ItemList', 'itemListElement': ld_items}}]
    page(og=('Resources', 'Sources and further reading', [('Launches', OGC['cyan']), ('Satellites', OGC['live']), ('Regulators', OGC['trial'])]),
         path='resources/index.html', title='Sources and further reading', full_title='Satellite, carrier and regulator links | Full Duplex',
         description='Official sites, regulators, standards and data sets for satellite-to-phone, launches and mobile networks, each with a line on why it is useful.',
         body=body, root=root, current='resources/index.html', jsonld=ld, cls='is-resources', lastmod=RES['checked'])
# ---------------------------------------------------------------- Starship flight film (/launches/flight/starship/; body in src/pages/starship-film.html)
def starship_film_page():
    root = '../../../'
    src = SRC / 'pages' / 'starship-film.html'
    if not src.exists(): return
    body = src.read_text()
    body += signal_block(root, 'starship-film', heading='Get launch alerts in Signal', intro='Signal is our free weekly direct-to-cell briefing: the launches that matter for your phone, in one email a week.')
    ld = [{'@context': 'https://schema.org', '@type': 'VideoObject', 'name': 'Watch the Starship flight, from launch to catch',
           'description': 'Illustration of a planned Starship mission from Starbase, from liftoff and hot-staging through the booster catch, Starlink deployment, re-entry, the flip and the ship catch, with illustrative speed and height figures.',
           'thumbnailUrl': BASE + 'assets/media/starship-film/stills/s01_launch.jpg', 'duration': 'PT66S',
           'contentUrl': BASE + 'assets/media/starship-film/clips/desktop/s01_launch.mp4',
           'publisher': PUBLISHER, 'inLanguage': 'en-GB'}]
    page(og=('Launches', 'Watch the Starship flight, from launch to catch'), path='launches/flight/starship/index.html',
         title='Starship flight: from launch to catch',
         description='A 66-second illustration of a planned Starship mission, from liftoff to the ship catch, with illustrative speed and height figures.',
         body=body, root=root, current='launches/index.html', jsonld=ld, cls='is-starship-film',
         head_extra=f'<link rel="stylesheet" href="{root}assets/starship-film.css">\n',
         scripts=f'<script defer src="{root}assets/starship-film.js"></script>',
         sources=[src, ROOT / 'assets' / 'starship-film.css', ROOT / 'assets' / 'starship-film.js'],
         search_text='Starship flight film. Watch the Starship flight from launch to catch: liftoff, hot-staging, Super Heavy booster catch, Starlink satellite deployment, re-entry, belly-flop flip and ship catch. Illustration of a planned mission.')

launches_page()
flight_page()
starship_film_page()
lab_page()
resources_page()
journey_page()
inner_signal_page()
satellites_page()

def share_pages():
    """share/<slug>/index.html for every share item: per-item X card tags, then straight on to the deep link. Prunes stale items."""
    SHARE_DIR.mkdir(exist_ok=True)
    for it in SHARE.values():
        png = share_has_png(it)
        img = f'{BASE}share/{it["slug"]}/card-v2.jpg?v={SHARE_MAN.get(it["slug"], {}).get("key", "0")}' if png else f'{BASE}{it["img"]}?v={asset_v(it["img"])}' if it.get('img') else f'{BASE}assets/og/v2/{"launches-flight" if it["slug"].startswith("l-") else "launches"}.jpg'
        t = f'{it["title"]} | Full Duplex'; tj = json.dumps(it['target'])
        out = ('<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
               f'<title>{esc(t)}</title><meta name="description" content="{esc(it["desc"])}"><meta name="robots" content="noindex,follow">'
               f'<meta property="og:site_name" content="Full Duplex"><meta property="og:locale" content="en_GB"><meta property="og:type" content="website">'
               f'<meta property="og:title" content="{esc(t)}"><meta property="og:description" content="{esc(it["desc"])}"><meta property="og:url" content="{share_link(it)}">'
               f'<meta property="og:image" content="{img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="{esc(it["alt"])}">'
               f'<meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@{X}"><meta name="twitter:title" content="{esc(t)}">'
               f'<meta name="twitter:description" content="{esc(it["desc"])}"><meta name="twitter:image" content="{img}"><meta name="twitter:image:alt" content="{esc(it["alt"])}">'
               f'<meta http-equiv="refresh" content="0; url={esc(it["target"])}"><link rel="icon" href="../../assets/favicon-32.png" sizes="32x32" type="image/png">'
               f'<script>location.replace({tj})</script>'
               '<style>body{background:#070b14;color:#e8eef7;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0}a{color:#5ec8ff}</style></head>'
               f'<body><p>Opening <a href="{esc(it["target"])}">{esc(it["title"])}</a> on Full Duplex…</p></body></html>\n')
        d = SHARE_DIR / it['slug']; d.mkdir(exist_ok=True)
        if not it.get('render') and (d / 'card-v2.jpg').exists(): (d / 'card-v2.jpg').unlink()  # dropped out of the pre-rendered set
        # the old card.jpg files are kept, so links to them that were shared earlier still work
        if (d / 'card.png').exists(): (d / 'card.png').unlink()  # PNG cards replaced by JPEG (Sam, 16 Nov 2026)
        if not (d / 'index.html').exists() or (d / 'index.html').read_text() != out: (d / 'index.html').write_text(out)
    for d in SHARE_DIR.iterdir():  # launches that have gone (or items we no longer make) lose their share page and card
        if d.is_dir() and d.name not in SHARE:
            for f in d.iterdir(): f.unlink()
            d.rmdir()
    items = [{'slug': it['slug'], 'key': it['key'], **it['render']} for it in SHARE.values() if it.get('render')]
    (SHARE_DIR / 'items.json').write_text(json.dumps({'_readme': 'What scripts/render_share.py renders into share/<slug>/card.jpg. Written by build.py.', 'items': items}, ensure_ascii=False, indent=1) + '\n')
    long = [it['slug'] for it in SHARE.values() if len(it['text']) + 24 + len(VIA) > 280]
    if long: print('WARNING: share text too long', long)
share_pages()


# ---------------------------------------------------------------- "Can my phone connect?" checker (src/phones.json + data/tracker.json; logic in assets/check.js)
PHONES = json.loads((SRC / 'phones.json').read_text())
def check_data():
    rows = [{'c': r['country'], 'cs': country_slug(r['country']) if r['iso_n3'] else '', 'o': r['operator'], 'os': slugify(short_op(r['operator'])),
             'p': provider(r['satellite']), 'sat': r['satellite'], 'st': r['status'], 'sv': strip_tags(r['services']),
             'src': [[x['label'], x['url']] for x in r['sources']], 'chk': r['checked'], **({'on': op_names(r['operator'])} if ';' in r['operator'] else {})} for r in ROWS]
    return {'rows': rows, 'phones': PHONES, 'checked': TRACK['last_checked'], 'base': BASE, 'sub': sub_url('check-my-phone'), 'privacy': '../privacy/'}
def op_names(o):
    """A tracker row can group several networks ("SoftBank; NTT docomo"); the checker offers each one on its own."""
    return {slugify(short_op(n)): n.strip() for n in o.split(';') if n.strip()}
def check_ops():
    ops = {}
    for r in ROWS:
        if not r['iso_n3']: continue
        names = op_names(r['operator']) if ';' in r['operator'] else {slugify(short_op(r['operator'])): r['operator']}
        for slug, name in names.items(): ops.setdefault(country_slug(r['country']), []).append([slug, name])
    return json.dumps(ops, ensure_ascii=False, separators=(',', ':'))
def check_selects(idp, countries, models, op_hint=True):
    copt = ''.join(f'<option value="{country_slug(c)}">{esc(c)}</option>' for c in countries)
    groups = {}
    for mid, lab, brand in models: groups.setdefault(brand, []).append(f'<option value="{mid}">{esc(lab)}</option>')
    popt = ''.join(f'<optgroup label="{esc(b)}">{"".join(o)}</optgroup>' for b, o in groups.items())
    return (f'<label><span>Country</span><select id={idp}-c name=c required><option value="">Pick a country</option>{copt}<option value=other>Somewhere else</option></select></label>'
            f'<label><span>Network</span><select id={idp}-o name=o><option value="">Pick a network</option></select></label>'
            f'<label><span>Phone</span><select id={idp}-p name=p><option value="">Pick a phone</option>{popt}</select></label>')
def check_box(root):
    """Compact entry box for the home page: a plain GET form to /check/, so it works without JavaScript too."""
    return (f'<section class="card chkbox" aria-labelledby=ck-h><div class=ck-copy><p class=kicker>New · 3 taps, no sign-up</p><h2 id=ck-h><a href="{root}check/">Can my phone connect to a satellite?</a></h2>'
            f'<p>Pick your country, network and phone. We’ll tell you what’s live, what’s on trial and how to check your handset, with sources. No IMEI needed.</p></div>'
            f'<form class=ck-form action="{root}check/" method=get data-chk data-ops="{esc(check_ops())}">{check_selects("hk", sorted(COUNTRIES), PHONES["models"])}<button class=btn type=submit>Check</button></form></section>')
def phone_list_sources(country, operator, L):
    """Official list link(s) for a phone-compatibility list: its own URL, or the tracker row's sources when the list comes from the tracker."""
    if L.get('url'): return [(L['label'], L['url'])]
    for r in ROWS:
        if r['country'] == country and short_op(r['operator']) == short_op(operator):
            names = {'Source': f'{short_op(operator)} announcement', 'Provider': f'{short_op(operator)} service page'}
            return [(names.get(x['label'], f"Ookla {x['label'].lower()}" if 'ookla.com' in x['url'] else x['label']), x['url']) for x in r['sources'][:2]]
    return []
PHONE_TABLE_OPEN = ['United States|T-Mobile', 'United Kingdom|Virgin Media O2', 'Australia|Telstra', 'Japan|KDDI (au)']  # KDDI au takes the fourth open slot (Sam, 17 Dec 2026)
def phone_anchor(key):
    country, operator = key.split('|', 1)
    return f'phones-{country_slug(country)}-{slugify(short_op(operator))}'
def phone_table_card(root, key, L, heading=True, check_base='./'):
    """One network's static compatibility table. heading=False when a <summary> already names the network."""
    labels = {m[0]: m[1] for m in PHONES['models']}
    order = [m[0] for m in PHONES['models'] if m[0] != 'unsure']
    status = {'yes': ('Works', 's-live'), 'part': ('Partly', 's-trial'), 'no': ('Not listed', 's-ann')}
    country, operator = key.split('|', 1)
    cs, os_ = country_slug(country), slugify(short_op(operator))
    yes, part = L.get('yes', {}), L.get('part', {})
    rows = []
    for mid in order:
        if mid in yes: st, note = 'yes', yes[mid]
        elif mid in part: st, note = 'part', part[mid]
        elif L.get('only') and mid != 'other': st, note = 'no', ''
        else: continue
        if note == 'Listed': note = ''
        lab, cls = status[st]
        rows.append(f'<tr><th scope=row>{esc(labels[mid])}</th><td data-label="Status"><span class="spill {cls}">{lab}</span></td>'
                    f'<td data-label="Notes">{esc(note) if note else "&mdash;"}</td></tr>')
    srcs = ' · '.join(f'<a href="{esc(u)}" rel="noopener">{esc(l)}</a>' for l, u in phone_list_sources(country, operator, L))
    extra = ''.join(f'<p class=ck-note>{esc(L[k])}</p>' for k in ('no_text', 'extra') if L.get(k))
    aid = phone_anchor(key)
    name = short_op(operator)
    head = f'<h3 id="ph-{cs}-{os_}">{esc(name)} ({esc(country)})</h3>' if heading else ''
    card = (f'<section class="ck-tbl card"' + (f' id="{aid}"' if heading else '') + (f' aria-labelledby="ph-{cs}-{os_}"' if heading else f' aria-label="{esc(name)} ({esc(country)})"') + '>'
            f'{head}'
            f'<div class=ck-tw><table class=ph-tbl><thead><tr><th scope=col>Phone</th><th scope=col>Status</th><th scope=col>Notes</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div>'
            f'{extra}<p class=meta>{"Official list: " + srcs + " · " if srcs else ""}List checked {human(L["checked"])}. '
            f'<a href="{check_base}?c={cs}&amp;o={os_}">Check {esc(name)} with your phone</a> · <a href="{root}tracker/{cs}/">Satellite-to-phone in {esc(the(country))}</a></p></section>')
    return card, sum(1 for r in rows if 'Not listed' not in r)
def phone_tables_html(root):
    """Static, crawlable compatibility tables for /check/, generated from src/phones.json (same data the interactive checker uses).
    The biggest networks stay open in a grid; the rest sit in <details> sections so the page stays tidy while crawlers still read every row."""
    lists = PHONES['lists']
    open_keys = [k for k in PHONE_TABLE_OPEN if k in lists]
    more_keys = [k for k in lists if k not in open_keys]
    cards = [phone_table_card(root, k, lists[k])[0] for k in open_keys]
    more = []
    for k in more_keys:
        country, operator = k.split('|', 1)
        card, n = phone_table_card(root, k, lists[k], heading=False)
        aid = phone_anchor(k)
        more.append(f'<details class=ck-more id="{aid}"><summary><span class=ck-more-n>{esc(short_op(operator))}</span> <span class=ck-more-c>{esc(country)}</span>'
                    f'<span class=ck-more-k>{n} phone groups on its list</span></summary>{card}</details>')
    how = ''.join(f'<div><h3>{esc(h["h"])}</h3><ol>{"".join(f"<li>{esc(x)}</li>" for x in h["steps"])}</ol>'
                  f'<p class=meta>Source: <a href="{esc(h["src"][1])}" rel="noopener">{esc(h["src"][0])}</a></p></div>' for h in PHONES['howto'])
    apple = PHONES['apple_carrier']
    jump = ''.join(f'<a href="#{phone_anchor(k)}">{esc(short_op(k.split("|", 1)[1]))}</a>' for k in open_keys + more_keys)
    more_html = (f'<div class=ck-more-wrap><h3 id=more-nets>More networks with an official phone list</h3>'
                 f'<p class=ck-more-i>Open a network to see its table.</p>{"".join(more)}</div>') if more else ''
    return (f'<section class=ck-lists aria-labelledby=pl-h><h2 id=pl-h>Which phones work with satellite, by network</h2>'
            f'<p>These tables use the same official lists as the checker above. <strong>Works</strong> means the phone is on the network\'s list; <strong>partly</strong> means some models in that group are listed, or only some features work; <strong>not listed</strong> means the phone isn\'t on that network\'s list. Where a network hasn\'t published a complete list for a phone, the phone is left out of its table rather than marked. Lists change often, so confirm on your network\'s own page before you pay for anything. {esc(apple["rule"])}</p>'
            f'<nav class=ck-jump aria-label="Jump to a network">{jump}</nav>'
            f'<div class=ck-grid>{"".join(cards)}</div>{more_html}</section>'
            f'<section class=ck-setup aria-labelledby=setup-h><h2 id=setup-h>How to check and use satellite on your phone</h2><div class=ck-how-g>{how}</div>'
            f'<p class=cmp-link>New to satellite on your phone? Read <a href="../articles/how-phone-talks-to-satellite/">how an ordinary phone talks to a satellite</a>, or see <a href="../articles/where-satellite-phones-are-used/">where phones are really talking to satellites</a>.</p></section>')
def check_page():
    root = '../'; url = BASE + 'check/'
    data = json.dumps(check_data(), ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    srcs = sorted({(v['label'], v['url']) for v in PHONES['lists'].values() if v.get('url')} | {(PHONES[k]['label'], PHONES[k]['url']) for k in ('apple_carrier', 'apple_sos', 'pixel_sos')} | {(h['src'][0], h['src'][1]) for h in PHONES['howto']})
    body = (f'<header class=page-head><p class=kicker>Checker · satellite to phone</p><h1>Can my phone connect to a satellite?</h1>'
            f'<p class=lede>Pick your country, your network and your phone. You’ll get a plain-English answer from our tracker: what’s live, what’s only on trial, what it does, and whether your phone is on the official list. Below the checker, tables show which phones work with satellite on each network that publishes a list.</p>'
            f'<p class=jcred>Built by a mobile network insider with over 13 years in GSM. We never ask for your IMEI and nothing you pick leaves your browser.</p></header>'
            f'<form id=chk class="card ck-form big" action="./" method=get data-chk data-ops="{esc(check_ops())}">{check_selects("ck", sorted(COUNTRIES), PHONES["models"])}<button class=btn type=submit>Check</button></form>'
            f'<div id=chk-out class=ck-out aria-live=polite></div>'
            f'<noscript><p class=note>The checker needs JavaScript. Every service is listed in the <a href="{root}tracker/">tracker</a>, with sources.</p></noscript>'
            f'<p class=cmp-link>Using T-Mobile in the US? See <a href="t-satellite/">T-Satellite compatible phones: what we know</a>. Want to compare services? See <a href="../compare/">what each live satellite-to-phone service supports</a>.</p>'
            f'{phone_tables_html(root)}'
            f'<section class=ck-about aria-labelledby=ca-h><h2 id=ca-h>How the checker works</h2><ul>'
            f'<li>Network answers come straight from the <a href="{root}tracker/">Full Duplex tracker</a> (last checked {TRACK["last_checked"]}): {len(ROWS)} services in {NCOUNTRIES} countries.</li>'
            f'<li>Phone answers only use official compatibility lists from networks, Apple and Google. If we don’t have one for your network and phone, we say so and show you how to check on the phone itself.</li>'
            f'<li>Lists change often. Always confirm on your network’s own page before you pay for anything.</li></ul>'
            f'<p class=l-credit>Phone lists used (checked {human(PHONES["checked"])}): ' + ' · '.join(f'<a href="{esc(u)}">{esc(l)}</a>' for l, u in srcs) + '. Orange and Telstra details come from the tracker’s own sources.</p></section>'
            f'<script type=application/json id=chk-data>{data}</script>'
            + signal_block(root, 'checker', heading='Get told when your network goes live', intro='Signal covers new launches, trials and status changes every week, country by country, with the sources.'))
    ld = [{'@context': 'https://schema.org', '@type': 'WebApplication', 'name': 'Can my phone connect to a satellite?', 'url': url,
           'description': 'Check whether satellite-to-phone works on your network and phone: pick your country, network and handset for a plain-English answer with sources.',
           'applicationCategory': 'UtilitiesApplication', 'operatingSystem': 'Any (web browser)', 'browserRequirements': 'Requires JavaScript for the interactive checker; the compatibility tables on the page need no JavaScript.',
           'isAccessibleForFree': True, 'inLanguage': 'en-GB', 'publisher': PUBLISHER, 'dateModified': PHONES['checked']}]
    page(og=('Checker', 'Can my phone connect to a satellite?', [(f'{len(ROWS)} services', OGC['cyan']), (f'{NCOUNTRIES} countries', OGC['live']), ('No IMEI needed', OGC['muted'])]),
         path='check/index.html', title='Can my phone connect?', full_title='Can my phone connect to a satellite? Check by country, network and phone | Full Duplex',
         description='Check whether satellite-to-phone works on your network and phone: pick your country, network and handset for a plain-English answer with sources. No IMEI needed.',
         body=body, root=root, current='check/index.html', cls='is-check', jsonld=ld, scripts='<script defer src="../assets/check.js"></script>', lastmod=parse_human(TRACK['last_checked']), sources=['src/phones.json', 'data/tracker.json', 'assets/check.js'],
         search_text='Can my phone connect to a satellite? Phone checker by country, network and phone model. ' + ' '.join(f"{r['country']} {r['operator']}" for r in ROWS))


# ---------------------------------------------------------------- compare page + T-Satellite phones page (preview, Dec 2026)
def _cmp_country(r, root):
    if r['iso_n3'] and r['country'] in COUNTRIES:
        return f'<a href="{root}tracker/{country_slug(r["country"])}/">{esc(r["country"])}</a>'
    return esc(r['country'])
CMP_LISTS = {  # live rows that have an official phone list in src/phones.json
    ('United States', 'T-Mobile'): 'United States|T-Mobile',
    ('United Kingdom', 'Virgin Media O2'): 'United Kingdom|Virgin Media O2',
    ('France', 'Orange'): 'France|Orange',
    ('Australia', 'Telstra'): 'Australia|Telstra',
    ('New Zealand', 'One NZ'): 'New Zealand|One NZ',
    ('Japan', 'KDDI (au)'): 'Japan|KDDI (au)',
    ('Peru', 'Entel'): 'Peru|Entel',
}
CMP_PHONE_NOTES = {  # only where the tracker row itself says something about handsets and there is no official list
    ('Ukraine', 'Kyivstar'): 'SMS: Android and iPhone 13 or newer. Light Data: 4G Android; iPhone test access',
    ('Philippines', 'Globe'): 'Compatible Android, iPhone and HarmonyOS LTE/4G/5G phones',
    ('Kazakhstan', 'Beeline Kazakhstan (VEON)'): 'LTE Android phones for now',
    ('DR Congo', 'Airtel DRC (Airtel Africa)'): 'Compatible LTE Android phones',
    ('Panama', '+Móvil (Cable & Wireless Panamá)'): 'Android phones only so far',
    ('Seychelles', 'Airtel Seychelles (Airtel Africa)'): 'No handset list published',
    ('Bangladesh', 'Banglalink (VEON)'): 'Needs a 4G phone and Banglalink SIM',
}
CMP_COLS = [('texts', 'Texts (SMS/MMS/RCS)'), ('apps', 'Apps &amp; light data'), ('app_calls', 'Calls through apps'),
            ('voice', 'Native voice'), ('emergency', 'Emergency'), ('price', 'Price')]
def cmp_phones_cell(r, root):
    key = CMP_LISTS.get((r['country'], r['operator']))
    if key and key in PHONES['lists']:
        L = PHONES['lists'][key]
        href = f'{root}check/t-satellite/' if key == 'United States|T-Mobile' else f'{root}check/#{phone_anchor(key)}'
        return f'<a href="{href}">Official list</a> <span class=cmp-sub>(checked {human(L["checked"])})</span>'
    note = CMP_PHONE_NOTES.get((r['country'], r['operator']), 'Not stated')
    return f'<span class="cmp-b cmp-b-ns">{esc(note)}</span>' if note == 'Not stated' else esc(note)
def cmp_badge(k, v):
    """Pill styling for compare-table capability cells: short 'yes' values, 'No ...' values, Not stated, short prices."""
    low = (v or '').strip().lower()
    if v == 'Not stated':
        return f'<span class="cmp-b cmp-b-ns">{esc(v)}</span>'
    if k == 'price':
        if low in ('no price published',) or len(v) <= 34:
            return f'<span class="cmp-b cmp-b-price">{esc(v)}</span>'
        return esc(v)
    if low.startswith('no '):
        return f'<span class="cmp-b cmp-b-no">{esc(v)}</span>' if len(v) <= 24 else f'<span class=cmp-no>{esc(v)}</span>'
    if len(v) <= 26:
        return f'<span class="cmp-b cmp-b-yes">{esc(v)}</span>'
    return esc(v)

def cmp_table(rows, root, caption, cards=False):
    head = ('<thead><tr><th scope=col>Country</th><th scope=col>Network</th><th scope=col>Satellite partner</th>'
            + ''.join(f'<th scope=col>{lab}</th>' for _, lab in CMP_COLS)
            + '<th scope=col>Compatible phones</th><th scope=col>Last checked</th><th scope=col>Source</th></tr></thead>')
    out = []
    for r in rows:
        c = r.get('caps') or {}
        tds = ''
        for k, lab in CMP_COLS:
            v = c.get(k, 'Not stated')
            cls = ' class=cmp-ns' if v == 'Not stated' else ''
            tds += f'<td data-label="{lab}"{cls}>{cmp_badge(k, v)}</td>'
        attrs = ''
        if cards:
            caps_on = ' '.join(k for k, _ in CMP_COLS[:5] if _cmp_bolt_on(k, c.get(k, 'Not stated')))
            attrs = (f' data-partner="{esc(r["satellite"])}" data-caps="{caps_on}"'
                     f' data-find="{esc((r["country"] + " " + r["operator"] + " " + r["satellite"]).lower())}"')
        out.append(f'<tr{attrs}><th scope=row data-label="Country">{_cmp_country(r, root)}</th>'
                   f'<td data-label="Network">{esc(r["operator"])}</td>'
                   f'<td data-label="Satellite partner">{esc(r["satellite"])}</td>'
                   f'{tds}'
                   f'<td data-label="Compatible phones">{cmp_phones_cell(r, root)}</td>'
                   f'<td data-label="Last checked">{esc(r["checked"])}</td>'
                   f'<td data-label="Source">{sources_html(r)}</td></tr>')
    hint = '' if cards else '<p class=cmp-scroll aria-hidden=true><span>Scroll sideways for every column</span><span class=cmp-scroll-arrow>→</span></p>'
    cls = 'cmp-tw cmp-cards' if cards else 'cmp-tw'
    tid = ' id=cmp-live' if cards else ''
    return (f'<div class="{cls}"{tid} tabindex=0 role=region aria-label="{esc(caption)}">{hint}<table class=cmp-tbl><caption class=sr>{esc(caption)}</caption>'
            f'{head}<tbody>{"".join(out)}</tbody></table></div>')
CMP_3D_FEATURED = [
    ('United States', 'T-Mobile', 'T-Mobile', 'US', '#e20074', '#ff6ec7'),
    ('United Kingdom', 'Virgin Media O2', 'O2', 'UK', '#0050ff', '#5ca4ff'),
    ('Canada', 'Rogers', 'Rogers', 'CA', '#da291c', '#ff6e63'),
    ('New Zealand', 'One NZ', 'One NZ', 'NZ', '#00c389', '#52f5c0'),
    ('Ukraine', 'Kyivstar', 'Kyivstar', 'UA', '#00a8ff', '#6bd4ff'),
    ('Australia', 'Telstra', 'Telstra', 'AU', '#ff6a00', '#ffa35c'),
    ('France', 'Orange', 'Orange', 'FR', '#ff7900', '#ffb35c'),
    ('Japan', 'KDDI (au)', 'KDDI (au)', 'JP', '#ff9e00', '#ffd266'),
]
def _cmp_bolt_on(key, val):
    v = (val or '').strip()
    if not v or v.lower() == 'not stated':
        return False
    low = v.lower()
    if key == 'emergency':
        # Active if emergency texting/911/999 EmergencySMS is supported; false for flat refusals like "No Triple Zero calls or texts"
        if low.startswith('no triple zero') or low in ('no', 'none', 'not supported'):
            return False
        return ('911' in low) or ('999' in low) or ('emergencysms' in low) or ('alert' in low) or ('text' in low) or (not low.startswith('no '))
    return not low.startswith('no ')

def cmp_3d_stage(live, root):
    by_key = {(r['country'], r['operator']): r for r in live}
    items = []
    for country, op, label, cc, col, acc in CMP_3D_FEATURED:
        r = by_key.get((country, op))
        if not r:
            continue
        c = r.get('caps') or {}
        list_key = CMP_LISTS.get((country, op))
        if list_key and list_key in PHONES['lists']:
            if list_key == 'United States|T-Mobile':
                phones_href = f'{root}check/t-satellite/'
                phones_label = 'T-Satellite phone list'
            else:
                phones_href = f'{root}check/#{phone_anchor(list_key)}'
                phones_label = f'{label} compatible phones'
        else:
            phones_href = f'{root}check/'
            phones_label = 'Check your phone'
        items.append({
            'id': f'{country_slug(country)}-{label.lower().replace(" ", "-")}',
            'name': label,
            'operator': op,
            'country': country,
            'cc': cc,
            'color': col,
            'accent': acc,
            'satellite': r['satellite'],
            'checked': r['checked'],
            'caps': {
                'texts': c.get('texts', 'Not stated'),
                'apps': c.get('apps', 'Not stated'),
                'app_calls': c.get('app_calls', 'Not stated'),
                'voice': c.get('voice', 'Not stated'),
                'emergency': c.get('emergency', 'Not stated'),
                'price': c.get('price', 'Not stated'),
            },
            'bolts': {
                'texts': _cmp_bolt_on('texts', c.get('texts')),
                'apps': _cmp_bolt_on('apps', c.get('apps')),
                'app_calls': _cmp_bolt_on('app_calls', c.get('app_calls')),
                'emergency': _cmp_bolt_on('emergency', c.get('emergency')),
            },
            'phones_href': phones_href,
            'phones_label': phones_label,
            'tracker_href': f'{root}tracker/{country_slug(country)}/',
        })
    if not items:
        return ''
    pills = ''.join(
        f'<button type=button role=tab class="c3d-pill{" is-active" if i == 0 else ""}" '
        f'aria-selected="{"true" if i == 0 else "false"}" style="--p-col:{it["color"]}">'
        f'<span class=c3d-pdot aria-hidden=true></span>'
        f'<span class=c3d-pname>{esc(it["name"])}</span>'
        f'<span class=c3d-pcc>{esc(it["cc"])}</span></button>'
        for i, it in enumerate(items)
    )
    first = items[0]
    data_json = json.dumps(items, ensure_ascii=False).replace('</', '<\\/')
    return (
        f'<section id=cmp-3d class=c3d aria-labelledby=c3d-h style="--c3d-col:{first["color"]};--c3d-acc:{first["accent"]}">'
        f'<div class=c3d-top>'
        f'<div><p class=c3d-kicker>Interactive 3D carrier stage · live tracker data</p>'
        f'<h2 id=c3d-h>Pick a carrier to see its satellite bolt-ons</h2></div>'
        f'<p class=c3d-hint>Drag the stage to orbit · bolt-ons match the verified table below</p>'
        f'</div>'
        f'<div class=c3d-pills role=tablist aria-label="Featured live satellite-to-phone carriers">{pills}</div>'
        f'<div class=c3d-grid>'
        f'<div class=c3d-stage>'
        f'<div class=c3d-stage-bg aria-hidden=true></div>'
        f'<div class=c3d-canvas-wrap aria-hidden=true></div>'
        f'<div class=c3d-legend aria-hidden=true>'
        f'<span><i style="background:#38bdf8"></i>Texts</span>'
        f'<span><i style="background:#60a5fa"></i>Apps</span>'
        f'<span><i style="background:#c084fc"></i>App calls</span>'
        f'<span><i style="background:#f59e0b"></i>Emergency</span>'
        f'</div>'
        f'</div>'
        f'<aside class=c3d-hud aria-live=polite>'
        f'<div class=c3d-hud-head>'
        f'<div><span class=c3d-country data-c3d="country">{esc(first["country"])}</span>'
        f'<h3 class=c3d-title data-c3d="title">{esc(first["name"])}</h3></div>'
        f'<span class="c3d-sat-pill is-starlink" data-c3d="sat">{esc(first["satellite"])} orbital ring</span>'
        f'</div>'
        f'<div class=c3d-count-bar><span class=c3d-count data-c3d="count">4 of 4 bolt-ons active</span>'
        f'<span class=c3d-checked data-c3d="checked">Checked {esc(first["checked"])}</span></div>'
        f'<ul class=c3d-bolts data-c3d="bolts"></ul>'
        f'<div class=c3d-meta-box>'
        f'<div><span class=c3d-mlab>Price</span><p class=c3d-mval data-c3d="price">{esc(first["caps"]["price"])}</p></div>'
        f'<div><span class=c3d-mlab>Native voice</span><p class=c3d-mval data-c3d="voice">{esc(first["caps"]["voice"])}</p></div>'
        f'</div>'
        f'<div class=c3d-actions>'
        f'<a class="btn c3d-cta" data-c3d="phones" href="{first["phones_href"]}">{esc(first["phones_label"])}</a>'
        f'<a class="btn ghost" data-c3d="tracker" href="{first["tracker_href"]}">{esc(first["country"])} tracker</a>'
        f'</div>'
        f'</aside>'
        f'</div>'
        f'<script id=cmp-3d-data type="application/json">{data_json}</script>'
        f'</section>'
    )

CMP_CAP_FILTERS = [('texts', 'Texts'), ('apps', 'Apps &amp; data'), ('app_calls', 'App calls'), ('emergency', 'Emergency')]
def cmp_filters(live):
    """Filter bar for the live-services cards. Hidden until assets/compare-filters.js runs, so without JS every card shows."""
    partners = []
    for r in live:
        if r['satellite'] not in partners:
            partners.append(r['satellite'])
    partners.sort(key=lambda p: -sum(1 for r in live if r['satellite'] == p))
    def chip(attr, val, label, on):
        return f'<button type=button class=cmp-chip {attr}="{esc(val)}" aria-pressed={"true" if on else "false"}>{label}</button>'
    pchips = chip('data-partner', '', 'All', True) + ''.join(chip('data-partner', p, esc(p), False) for p in partners)
    cchips = ''.join(chip('data-cap', k, lab, False) for k, lab in CMP_CAP_FILTERS)
    return (f'<div class=cmp-filters id=cmp-filters hidden role=search aria-label="Filter live services">'
            f'<div class=cmp-f-grid>'
            f'<div class=cmp-f-group><label class=cmp-f-lab for=cmp-q>Country or network</label>'
            f'<input class=cmp-q id=cmp-q type=search placeholder="e.g. Japan or Orange" autocomplete=off spellcheck=false></div>'
            f'<div class=cmp-f-group role=group aria-labelledby=cmp-fp-lab><span class=cmp-f-lab id=cmp-fp-lab>Satellite partner</span><div class=cmp-chips>{pchips}</div></div>'
            f'<div class=cmp-f-group role=group aria-labelledby=cmp-fc-lab><span class=cmp-f-lab id=cmp-fc-lab>Can do</span><div class=cmp-chips>{cchips}</div></div>'
            f'</div>'
            f'<div class=cmp-f-foot><p class=cmp-f-count id=cmp-count role=status aria-live=polite>Showing {len(live)} of {len(live)} live services</p>'
            f'<button type=button class=cmp-clear id=cmp-clear hidden>Clear filters</button></div></div>'
            f'<p class=cmp-empty id=cmp-empty hidden>No live services match these filters. <button type=button class=cmp-clear data-clear>Clear filters</button></p>')

def compare_page():
    root = '../'; path = 'compare/index.html'; url = BASE + 'compare/'
    live = [r for r in ROWS if r['status'] == 'live']
    trials = [r for r in ROWS if r['status'] == 'trial']
    missing = [f"{r['country']} / {r['operator']}" for r in live if not r.get('caps')]
    assert not missing, f'compare: live rows without caps: {missing}'
    countries = len({r['country'] for r in live if r['iso_n3']})
    trial_rows = ''.join(
        f'<tr><th scope=row data-label="Country">{_cmp_country(r, root)}</th><td data-label="Network">{esc(r["operator"])}</td>'
        f'<td data-label="Satellite partner">{esc(r["satellite"])}</td><td data-label="Where it stands">{r["services"]}</td>'
        f'<td data-label="Source">{sources_html(r)}</td></tr>' for r in trials)
    body = (f'<header class=page-head><p class=kicker>Compare · satellite to phone</p><h1>Compare satellite-to-phone services: what works where</h1>'
            f'<p class=lede>What each live satellite-to-phone service can actually do today: texts, apps and light data, calls through apps, native voice calls, emergency use and price, side by side. '
            f'{len(live)} live services, including {countries} countries with a live country service, taken from the <a href="{root}tracker/">Full Duplex tracker</a> (last checked {TRACK["last_checked"]}).</p>'
            f'<div class=cmp-trk-cta><a class="btn cmp-trk-btn" href="{root}tracker/"><span>Open Full Duplex Tracker</span><span class=cmp-trk-sub>map &amp; all {len(ROWS)} services</span><span class=cmp-trk-arrow aria-hidden=true>→</span></a>'
            f'<a class="btn ghost" href="{root}check/">Check my phone</a></div></header>'
            + cmp_3d_stage(live, root)
            + f'<section aria-labelledby=live-h><div class=cmp-sec-head><h2 id=live-h>Live services, side by side</h2>'
            f'<a class="btn cmp-trk-btn cmp-trk-sm" href="{root}tracker/"><span>Open Full Duplex Tracker</span><span class=cmp-trk-sub>map &amp; all {len(ROWS)} services</span><span class=cmp-trk-arrow aria-hidden=true>→</span></a></div>'
            f'<p class=cmp-note><strong>Not stated</strong> means the sources we track don’t say either way; it does not mean “no”. '
            f'<strong>Calls through apps</strong> means calls made inside an app such as WhatsApp, which is different from a normal phone call (<strong>native voice</strong>). '
            f'</p>'
            + cmp_filters(live) +
            f'{cmp_table(live, root, "Live satellite-to-phone services compared", cards=True)}'
            f'<p class=cite>Tracker data: <a href="{SITE["data_license"]}" rel="license">CC BY 4.0</a>, credit Full Duplex. Always check your network’s own page before you pay for anything.</p></section>'
            f'<details class=cmp-trials><summary><span>Trials: not yet available to customers ({len(trials)})</span></summary>'
            f'<p class=cmp-note>These partnerships are testing satellite-to-phone service. None is a service you can buy yet.</p>'
            f'<div class=cmp-tw tabindex=0 role=region aria-label="Satellite-to-phone trials"><table class="cmp-tbl cmp-trial-tbl"><caption class=sr>Satellite-to-phone trials</caption>'
            f'<thead><tr><th scope=col>Country</th><th scope=col>Network</th><th scope=col>Satellite partner</th><th scope=col>Where it stands</th><th scope=col>Source</th></tr></thead>'
            f'<tbody>{trial_rows}</tbody></table></div></details>'
            + signal_block(root, 'compare', heading='Get told when a service changes', intro='Signal covers new launches, trials and status changes every week, country by country, with the sources.'))
    desc = 'Compare live satellite-to-phone services side by side: texts, apps, calls, emergency use, price and compatible phones, by country and network, with sources.'
    ld = [{'@context': 'https://schema.org', '@type': 'WebPage', 'name': 'Compare satellite-to-phone services: what works where', 'url': url,
           'description': desc, 'inLanguage': 'en-GB', 'publisher': PUBLISHER, 'dateModified': parse_human(TRACK['last_checked'])},
          crumbs([('Home', ''), ('Tracker', 'tracker/'), ('Compare services', 'compare/')])]
    page(og=('Compare', 'Satellite-to-phone services compared', [(f'{len(live)} live services', OGC['live']), ('Side by side', OGC['cyan'])]),
         path=path, title='Compare satellite-to-phone services', full_title='Compare satellite-to-phone: what works where | Full Duplex',
         description=desc, body=body, root=root, current='tracker/index.html', jsonld=ld, lastmod=parse_human(TRACK['last_checked']),
         scripts='<script type="module" src="../assets/compare-3d.js"></script><script defer src="../assets/compare-filters.js"></script>',
         sources=['scripts/build.py', 'data/tracker.json', 'src/phones.json', 'assets/compare-3d.js'],
         search_text='Compare satellite-to-phone services side by side: what each live service supports, texts, apps, calls, emergency, price. ' + ' '.join(f"{r['country']} {r['operator']}" for r in live))
compare_page()

def t_satellite_phones_page():
    root = '../../'; path = 'check/t-satellite/index.html'; url = BASE + 'check/t-satellite/'
    key = 'United States|T-Mobile'; L = PHONES['lists'][key]
    us = next(r for r in ROWS if r['country'] == 'United States' and r['operator'] == 'T-Mobile')
    card = phone_table_card(root, key, L, check_base='../')[0]
    labels = {m[0]: m[1] for m in PHONES['models']}
    body = (f'<nav class=crumbs aria-label=Breadcrumb><a href="{root}check/">Check my phone</a> <span aria-hidden=true>/</span> <span aria-current=page>T-Satellite compatible phones</span></nav>'
            f'<header class=page-head><p class=kicker>Phone list · T-Mobile T-Satellite</p><h1>T-Satellite compatible phones: what we know</h1>'
            f'<p class=lede>Which phones work with T-Mobile’s T-Satellite, the Starlink-powered satellite service in the US, and what each one can do: texts, picture messages and app data, or texts only.</p>'
            f'<p class=row-cta><a class="btn" href="../?c=united-states&amp;o=t-mobile">Check your phone with T-Mobile picked</a><a class="btn ghost" href="{root}tracker/united-states/">Satellite-to-phone in the US</a></p></header>'
            f'<section class=tsat-about aria-labelledby=ts-what><h2 id=ts-what>What T-Satellite does, and what it costs</h2><p>{us["services"]}.</p>'
            f'<p class=meta>Sources: {sources_html(us)} · Tracker row last checked {esc(us["checked"])}</p></section>'
            f'<section aria-labelledby=ts-list><h2 id=ts-list>T-Mobile’s T-Satellite phone list</h2>'
            f'<p>This is the same list the <a href="../">phone checker</a> uses. <strong>Works</strong> means the phone is on the list for texts, picture messages and app data; <strong>partly</strong> means only some features work, or only some models in that group are listed. '
            f'T-Mobile’s support page asks customers to check their own phone’s eligibility in the T-Life app or with T-Mobile’s IMEI checker, so confirm your exact model there. Our list was last checked against T-Mobile’s page on {human(L["checked"])}.</p>'
            f'{card}</section>'
            f'<section aria-labelledby=ts-next><h2 id=ts-next>Related</h2><ul>'
            f'<li><a href="{root}tracker/united-states/">T-Mobile T-Satellite and satellite-to-phone in the United States</a>: current status, with sources.</li>'
            f'<li><a href="{root}articles/t-satellite-reality-check/">T-Satellite a year on: lifeline, not a replacement</a>: how the service has done since launch.</li>'
            f'<li><a href="{root}compare/">Compare satellite-to-phone services</a>: what each live service supports, side by side.</li>'
            f'<li><a href="../#pl-h">Phone lists for other networks</a> on the phone checker.</li></ul></section>'
            + signal_block(root, 't-satellite-phones', heading='Get told when phone lists change', intro='Signal covers new launches, trials and status changes every week, country by country, with the sources.'))
    desc = 'T-Satellite compatible phones: which iPhone, Pixel and Galaxy models work with T-Mobile’s satellite service, what each can do, and what it costs.'
    ld = [{'@context': 'https://schema.org', '@type': 'WebPage', 'name': 'T-Satellite compatible phones: what we know', 'url': url,
           'description': desc, 'inLanguage': 'en-GB', 'publisher': PUBLISHER, 'dateModified': L['checked']},
          crumbs([('Home', ''), ('Phone checker', 'check/'), ('T-Satellite compatible phones', 'check/t-satellite/')])]
    page(og=('Phone list', 'T-Satellite compatible phones'), path=path, title='T-Satellite compatible phones',
         full_title='T-Satellite compatible phones: what we know | Full Duplex', description=desc, body=body, root=root, current='check/index.html',
         jsonld=ld, lastmod=L['checked'], sources=['scripts/build.py', 'src/phones.json', 'data/tracker.json'],
         search_text='T-Satellite compatible phones list. Which phones work with T-Mobile T-Satellite. ' + ' '.join(labels[m] for m in list(L.get('yes', {})) + list(L.get('part', {}))))
t_satellite_phones_page()

def glossary_page():
    root = '../'; terms = sorted(GLOSS['terms'], key=lambda t: t['term'].lower())
    jump = ''.join(f'<a href="#{t["id"]}">{esc(t["term"])}</a>' for t in terms)
    items = ''.join(f'<div class=gl-item id="{t["id"]}"><dt>{esc(t["term"])}</dt><dd><p>{esc(t["def"])}</p><p class=gl-src>Source: '
                    + ' · '.join(f'<a href="{esc(u)}">{esc(l)}</a>' for l, u in t['src']) + '</p></dd></div>' for t in terms)
    body = (f'<header class=page-head><p class=kicker>Glossary</p><h1>Satellite-to-phone jargon, in plain English</h1>'
            f'<p class=lede>The terms you’ll meet in our articles and explainers. Tap or hover a dotted word anywhere on the site to see its meaning without leaving the page.</p>'
            f'<p class=jcred>Definitions by a mobile network insider with over 13 years in GSM. Checked {human(GLOSS["checked"])}.</p></header>'
            f'<nav class=gl-jump aria-label="Jump to a term">{jump}</nav><dl class=gl-list>{items}</dl>'
            + signal_block(root, 'glossary'))
    page(og=('Glossary', 'Satellite-to-phone jargon, in plain English', [(f'{len(terms)} terms', OGC['cyan']), ('D2D · NTN · LEO · MVNO', OGC['muted'])]),
         path='glossary/index.html', title='Glossary', full_title='Satellite-to-phone glossary: D2D, NTN, LEO, MVNO and more | Full Duplex',
         description='Plain-English definitions of satellite-to-phone and mobile network jargon: D2D, NTN, LEO, MVNO, spectrum, eNodeB, bent pipe and more, with sources.',
         body=body, root=root, lastmod=GLOSS['checked'])
check_page()
glossary_page()

# ---------------------------------------------------------------- Start here (src/pages/start.html): reader onboarding, also a post-subscribe landing page
def start_page():
    meta, body, _ = read_src(SRC / 'pages' / 'start.html'); root = '../'
    body = body.replace('{{root}}', root)
    search_text = strip_tags(body)
    body += (f'<section aria-labelledby=start-arts><h2 id=start-arts class=sec>Read the analysis</h2><div class=grid3>'
             f'{"".join(art_card(a, root) for a in arts)}</div><p><a href="{root}articles/">All articles</a></p></section>')
    body += signal_block(root, 'start-here', heading='Get Signal: the weekly direct-to-cell briefing',
                         intro='One email a week on direct-to-cell, mobile networks and what it means for you, from a mobile network insider with over 13 years in GSM. Plain English, with sources.')
    desc = meta['description']
    ld = [{'@context': 'https://schema.org', '@type': 'WebPage', 'name': 'Start here', 'url': BASE + 'start/', 'description': desc,
           'isPartOf': {'@id': PUBLISHER['@id']}, 'author': AUTHOR, 'inLanguage': 'en-GB'}]
    page(og=('Start here', 'The best places to begin on Full Duplex', [('Inner Signal', OGC['cyan']), ('Check my phone', OGC['muted']), ('Launch tracker', OGC['live'])]),
         path='start/index.html', title=meta['title'], description=desc, body=body, root=root, current='', jsonld=ld, cls='is-start',
         sources=['src/pages/start.html'], search_text=search_text)
start_page()

# ---------------------------------------------------------------- search + 404
body = ('<header class=page-head><p class=kicker>Search</p><h1>Search Full Duplex</h1></header>'
        '<form class=searchbox role=search action="./" method=get><label for=q class=sr>Search articles, countries and operators</label>'
        '<input id=q name=q type=search placeholder="Try Starlink, Japan or 2G" autocomplete=off><button type=submit class=btn>Search</button></form>'
        '<p id=s-status class=t-count role=status aria-live=polite></p><ol id=s-results class=results></ol>'
        '<noscript><p>Search needs JavaScript. Browse the <a href="../articles/">articles</a> or the <a href="../tracker/">tracker</a>.</p></noscript>')
page(path='search/index.html', title='Search', description='Search Full Duplex articles, tracker countries and operators.', body=body, root='../', current='search/index.html',
     scripts='<script defer src="../assets/search.js"></script>', search=False, index=True, sources=['scripts/build.py', 'assets/search.js'])
body = ('<header class=page-head><p class=kicker>404</p><h1>Lost signal</h1><p class=lede>That page isn’t here. It may have moved.</p></header>'
        f'<p class=row-cta><a class=btn href="{BASE}">Go to the home page</a><a class="btn ghost" href="{BASE}search/">Search the site</a><a class="btn ghost" href="{BASE}tracker/">Open the tracker</a></p>')
# 404 is served at any depth, so it uses absolute URLs
page(path='404.html', title='Page not found', description='Page not found.', body=body, root=BASE, search=False, index=False, sticky=False)

# ---------------------------------------------------------------- home: "the race to your phone" hero (assets/hero-race.js) + real-data dashboard
# REDESIGN PREVIEW (branch redesign-preview, 26 Nov 2026). Every number below is read from data/*.json; nothing is typed in by hand.
HERO_IDS = [('starlink-dtc', 'Starlink Direct to Cell', 'Starlink'), ('ast', 'AST SpaceMobile', 'AST SpaceMobile'),
            ('globalstar', 'Globalstar (iPhone)', None), ('lynk', 'Lynk / Elveo', 'Lynk / Elveo'), ('skylo', 'Skylo', 'Skylo')]
BCOL = {cid: col for _, _, cid, _, col in BOARD}
def d2d(cid): return next((i for i in CONST['direct_to_device'] if i['id'] == cid), None)
SAT_ITEMS = [i for i in CONST['direct_to_device'] if i.get('count')]
SAT_TOTAL = sum(i['count'] for i in SAT_ITEMS)
SAT_ASOF = max(i['as_of'] for i in SAT_ITEMS) if SAT_ITEMS else ''
SAT_ASOF_OLDEST = min(i['as_of'] for i in SAT_ITEMS) if SAT_ITEMS else ''
def totals_source_html():
    """Services/countries from the tracker; satellites from the launch-tracker counts, with an honest mixed-date line."""
    iso, label = tracker_when()
    return (f'Services and countries: <a href="tracker/">tracker</a>, <time datetime="{iso}">{esc(label)}</time>. '
            f'Satellites: <a href="launches/#cnt-h">launch tracker</a>, {sat_date_phrase()}.')
def hero_data():
    race = jdata('data/race.json')
    ser = []
    for cid, label, prov in HERO_IDS:
        c = d2d(cid)
        if not c: continue
        mx = max([f['v'].get(cid, 0) for f in race['frames']] or [0])
        ser.append({'id': cid, 'l': label, 'c': BCOL.get(cid, '#e8eef7'), 'n': c['count'], 'max': mx, **({} if c['count'] else {'note': c.get('count_label', '')})})
    phones = {}
    for cid, label, prov in HERO_IDS:
        if prov: phones[cid] = [[short_op(r['operator']), r['status']] for r in sorted((r for r in ROWS if provider(r['satellite']) == prov), key=lambda r: -RANK[r['status']])]
    # Globalstar has no operator deals in the tracker: its "phone" is the iPhone, per data/constellations.json
    if d2d('globalstar'): phones['globalstar'] = [['iPhone', 'device']]
    frames = [[f['d'], {k: v for k, v in f['v'].items()}] for f in race['frames']]
    events = [[e['d'], e['s'], e['t']] for e in race['events']]
    return {'s': ser, 'f': frames, 'e': events, 'p': phones}
def hero_race():
    D = hero_data(); race = jdata('data/race.json')
    leo = next((i for i in CONST['broadband_only'] if i['id'] == 'amazon-leo'), None)
    nph = {k: len(v) for k, v in D['p'].items()}
    legend = ''.join(f'<li><i style="background:{s["c"]}" aria-hidden=true></i>{esc(s["l"])} <b>{s["n"]:,}</b></li>' if s['n'] else
                     f'<li><i class=hollow style="border-color:{s["c"]}" aria-hidden=true></i>{esc(s["l"])} <b>{esc(s.get("note", ""))}</b></li>' for s in D['s'])
    ms = ''.join(f'<li><time datetime="{e[0]}">{human(e[0])}</time> {esc(e[2])}</li>' for e in D['e'])
    alt = (f'Animation: Earth in the centre with one cluster of dots per network, one dot per phone-capable satellite, growing month by month from {human(race["frames"][0]["d"], False)} to '
           f'{human(race["frames"][-1]["d"])}. Today: ' + ', '.join(f'{s["n"]:,} {s["l"]}' for s in D['s'] if s['n']) +
           f'. Then small phones appear for each partner network in our tracker, coloured live, trial or announced.')
    tot = (f'<ul class=hr-totals aria-label="Totals today"><li><b>{C["live"]}</b><span>live services</span></li><li><b>{NLIVE_C}</b><span>countries live</span></li>'
           f'<li><b>{SAT_TOTAL:,}</b><span>satellites</span></li></ul>')
    cta = (f'<p class=hr-cta><a class="btn hr-primary" href="check/">Check your phone</a><a class="btn ghost" href="{esc(sub_url("home-hero"))}">Get Signal free</a></p>')
    return (f'<section class="hero hr" aria-labelledby=hr-h><div class=hr-copy><p class=kicker>The race to your phone</p>'
            f'<h1 id=hr-h>Your phone is about to talk to space.</h1>'
            f'<p class=lede>Satellites that connect straight to ordinary phones are going up every month. We track who’s live, where, and whether your phone can join in.</p>'
            + cta +
            f'<div class=hr-author><span class=hr-av aria-hidden=true>SB</span><p><strong>Plain English from a network insider.</strong> '
            f'By <a href="about/">{esc(SITE["author"])}</a>, 13+ years in mobile networks (GSM). {follow_btn("xinline")}</p></div>'
            f'<p class=start-hint>New here? <a href="start/">Start here</a>.</p></div>'
            f'<figure class=hr-fig><div id=hr-stage class=hr-stage data-race="{esc(json.dumps(D, ensure_ascii=False, separators=(",", ":")))}">'
            f'<div class=hr-cv><canvas role=img aria-label="{esc(alt)}"></canvas><div class=hr-brand aria-hidden=true>{LOGO_MARK}Full<span>Duplex</span></div></div>'
            f'<div class=hr-bar><div class=hr-clock aria-live=off><span class=hr-date>{esc(human(race["frames"][-1]["d"]))}</span><span class=hr-tot><b>{SAT_TOTAL:,}</b> phone-capable satellites in orbit</span></div>'
            f'<div class=hr-msg><div class=hr-pops aria-hidden=true></div><div class=hr-end>{tot}<p class=hr-clipcta aria-hidden=true>Check your phone at <b>fullduplexhq.com</b></p></div></div>'
            f'<button type=button id=hr-replay class="btn ghost sm hr-replay">↻ Replay<span class=sr> the animation</span></button></div></div>'
            f'<figcaption><ul class=hr-legend aria-label="Phone-capable satellites in orbit, by network">{legend}</ul>'
            f'<p>1 dot = 1 satellite, from <a href="launches/#cnt-h">our launch tracker</a> (as of {human(SAT_ASOF)}). Phones = partner networks in the <a href="tracker/">tracker</a> '
            f'(<span class=k-live>live</span> <span class=k-trial>trial</span> <span class=k-ann>announced</span>).'
            + (f' Amazon Leo ({leo["count"]:,}) isn’t shown: it serves dishes, not phones.' if leo and leo.get('count') else '') + '</p>'
            f'<details><summary>Milestones in this animation</summary><ol class=hr-ms>{ms}</ol><p>From <a href="launches/#race-h">the race chart</a> data, each with a source.</p></details></figcaption></figure></section>')

def spark(vals, w=120, h=34):
    if len(vals) < 2: return ''
    lo, hi = min(vals), max(vals); rng = (hi - lo) or 1
    pts = ' '.join(f'{i * w / (len(vals) - 1):.1f},{h - 3 - (v - lo) / rng * (h - 6):.1f}' for i, v in enumerate(vals))
    return f'<svg class=spark viewBox="0 0 {w} {h}" width={w} height={h} aria-hidden=true focusable=false><polyline points="{pts}" fill=none stroke=currentColor stroke-width=1.6 stroke-linejoin=round /></svg>'
def dash():
    race = jdata('data/race.json'); tot_series = [sum(f['v'].values()) for f in race['frames']]
    last_ch = CHANGES[0] if CHANGES else None
    def added(st): return sum(1 for it in (last_ch or {}).get('items', []) if it['type'] == 'added' and it['status'] == st)
    skylo_multi = next((r for r in ROWS if provider(r['satellite']) == 'Skylo' and not r['iso_n3'] and r['status'] == 'live'), None)
    trk = f'<p class=d-stamp><a href="tracker/">Source: tracker</a> · checked <time datetime="{parse_human(TRACK["last_checked"])}">{TRACK["last_checked"]}</time></p>'
    n_all = sum(C.values())
    split = ''.join(f'<i class=s-{CLS[k]} style="width:{100 * C[k] / n_all:.1f}%"></i>' for k in ('live', 'trial', 'announced'))
    tiles = (f'<li class="dtile t-live"><p class=d-lab>Live services</p><p class=d-num>{C["live"]}</p>'
             f'<p class=d-sub>of {n_all} tracked deals: {C["trial"]} trial, {C["announced"]} announced</p><span class=d-split aria-hidden=true>{split}</span>{trk}</li>'
             f'<li class="dtile t-cty"><p class=d-lab>Countries with live service</p><p class=d-num>{NLIVE_C}</p>'
             + (f'<p class=d-sub>plus Skylo in {esc(skylo_multi["country"])} via partners</p>' if skylo_multi else '') + f'{trk}</li>'
             f'<li class="dtile t-trial"><p class=d-lab>Trials running</p><p class=d-num>{C["trial"]}</p>'
             + (f'<p class=d-sub>{added("trial")} added on {human(last_ch["date"], False)}, {added("live")} new live</p>' if last_ch and (added('trial') or added('live')) else '') + f'{trk}</li>'
             f'<li class="dtile t-sat"><p class=d-lab>Phone-capable satellites</p><p class=d-num>{SAT_TOTAL:,}</p>'
             f'<p class=d-sub>in orbit, by month since {human(race["frames"][0]["d"], False)}</p>{spark(tot_series)}'
             f'<p class=d-stamp><a href="launches/#cnt-h">Sources: launch tracker</a> · {sat_date_phrase()}</p></li>')
    # provider leaderboard (same ranking as the tracker's leaderboard: board_rows)
    rows = board_rows(); top_live = max([x['n']['live'] for x in rows] or [1]) or 1
    tr = []
    for i, x in enumerate(rows, 1):
        c = x['const']
        sat = f'{c["count"]:,}' if c and c.get('count') is not None else esc((c or {}).get('count_display') or 'n/a')
        if x['prov']:
            pills = ''.join(f'<span class="dpill s-{CLS[k]}">{x["n"][k]} {LABEL[k].lower()}</span>' for k in ('live', 'trial', 'announced') if x['n'][k])
            cn = f'{len(x["live_c"])}' + (f' <small>+{x["multi_n"]} via partners</small>' if x['multi_n'] else '')
        else:
            pills = '<span class="dpill s-dev">iPhone features</span>'; cn = '<span class=lb-na>n/a</span>'
        bar = f'<span class=d-bar aria-hidden=true><i style="width:{max(2, 100 * x["n"]["live"] / top_live):.0f}%"></i></span>' if x['prov'] else ''
        tr.append(f'<tr style="--c:{x["col"]}"><td class=d-rk>{i}</td><th scope=row><i aria-hidden=true></i>{esc(x["label"])}</th>'
                  f'<td data-l="Status">{pills}{bar}</td><td data-l="Countries live">{cn}</td><td data-l="Satellites">{sat}</td></tr>')
    board = (f'<section class="dcard d-board" aria-labelledby=db-h><div class=d-head><h2 id=db-h>Provider leaderboard</h2><a href="tracker/#lb-h">Full leaderboard →</a></div>'
             f'<div class=tablewrap><table class=d-table><thead><tr><th scope=col><span class=sr>Rank</span>#</th><th scope=col>Provider</th><th scope=col>Tracker status</th><th scope=col>Countries live</th><th scope=col>Satellites</th></tr></thead>'
             f'<tbody>{"".join(tr)}</tbody></table></div><p class=d-stamp>Ranked by live services, then countries. Tracker {TRACK["last_checked"]} · satellites {sat_date_phrase()}, <a href="launches/#cnt-h">sources</a>.</p>'
             f'<p class=d-note>Why is Skylo No. 2? The ranking counts live services first, and Skylo has two live tracker rows (one covers 41 countries through partners). It doesn’t own satellites: it uses partners’ geostationary ones.</p></section>')
    # orbit heights, to scale (the orbit view's shells: OSHELLS, from McDowell's catalogue)
    items = [i for i in CONST['direct_to_device'] if i['count'] and i['id'] in OSHELLS]
    alts = sorted({(OSHELLS[i['id']][0][2], i['id']) for i in items})
    W_, H_, top_km = 300, 190, 1500
    y = lambda km: H_ - 18 - km / top_km * (H_ - 34)
    lines = []; ly_prev = -99
    for alt, cid in sorted(alts, reverse=True):  # top to bottom; labels never overlap
        it = d2d(cid); yy = y(alt); ly = max(yy - 5, ly_prev + 14); ly_prev = ly
        lines.append(f'<line x1=8 x2={W_ - 8} y1={yy:.1f} y2={yy:.1f} stroke="{OCOL[cid]}" stroke-opacity=.55 stroke-dasharray="2 3" />'
                     f'<circle cx={W_ - 24} cy={yy:.1f} r=3.4 fill="{OCOL[cid]}" />'
                     f'<text x=12 y={ly:.1f} fill="#e8eef7" font-size=10.5><tspan fill="{OCOL[cid]}">●</tspan> {esc(OSHORT[cid])} · {it["count"]:,} sats · {alt:,} km</text>')
    orbit = (f'<section class="dcard d-orbit" aria-labelledby=do-h><div class=d-head><h2 id=do-h>How high they fly</h2><a href="launches/#ow-h">This week in orbit →</a></div>'
             f'<svg viewBox="0 0 {W_} {H_}" role=img aria-label="Orbit heights to scale: ' + '; '.join(f'{OSHORT[c]} {a:,} km' for a, c in alts) + '">'
             f'<defs><linearGradient id=dgE x1=0 x2=0 y1=0 y2=1><stop offset=0 stop-color="#2a5c9a"/><stop offset=1 stop-color="#081a33"/></linearGradient></defs>'
             f'<rect x=0 y={H_ - 18} width={W_} height=18 fill="url(#dgE)" /><text x=8 y={H_ - 5} fill="#9fb0c3" font-size=10>Earth’s surface · 0 km</text>'
             + ''.join(lines) + f'</svg><p class=d-stamp>Heights to scale. Skylo uses partners’ geostationary satellites, far above this chart.</p></section>')
    # daily data status (data/refresh.json + data/launches.json)
    chk = REFRESH.get('checks', []); ver = sum(1 for c in chk if c['status'] == 'verified'); man = sum(1 for c in chk if c['status'] == 'manual')
    lf = LDATA.get('fetched_at')
    status = (f'<section class="dcard d-status" aria-labelledby=ds-h><h2 id=ds-h>Mission control</h2>'
              f'<nav aria-label="Dashboard shortcuts"><ul class=d-nav><li><a href="tracker/">Tracker</a></li><li><a href="check/">Check my phone</a></li><li><a href="launches/">Launches</a></li>'
              f'<li><a href="articles/">Articles</a></li><li><a href="play/constellation/">Play</a></li><li><a href="sponsor/">Sponsor</a></li></ul></nav>'
              f'<h3>Data status</h3><ul class=d-log>'
              + (f'<li><span class="dot ok" aria-hidden=true></span>Daily check <time datetime="{REFRESH["updated"]}">{human_dt(REFRESH["updated"])}</time>: {ver} sources confirmed, {man} checked by hand</li>' if REFRESH.get('updated') else '')
              + (f'<li><span class="dot ok" aria-hidden=true></span>Launches refreshed <time datetime="{lf}">{human_dt(lf)}</time></li>' if lf else '')
              + f'<li><span class=dot aria-hidden=true></span>Tracker rows read by hand, last {TRACK["last_checked"]}</li></ul></section>')
    nl = next_card('')
    return (f'<section class=dash aria-labelledby=dash-h><div class=dash-top><div><p class=kicker>Dashboard · real data, sources linked</p><h2 id=dash-h>Where satellite-to-phone stands today</h2></div>'
            f'<p class=d-stamp>{totals_source_html()}</p></div>'
            f'<ul class=dtiles aria-label="Key numbers">{tiles}</ul>{sponsor_slot()}'
            f'<div class=dgrid><div class=d-nl>{nl}</div>{board}{status}{orbit}{switchoff_card()}</div></section>')


# ---- shared redesign components (variants B and C). Each one renders NOTHING unless its data exists: no placeholders.
def opt_json(rel):
    f = ROOT / rel
    try: return json.loads(f.read_text()) if f.exists() else None
    except Exception as e: print('WARNING: bad', rel, e); return None
def weekly_strip():
    """'What changed this week' from data/weekly.json (News Desk supplies it): {"week_of": "YYYY-MM-DD", "items": [{"d", "t", "src": {"label", "url"}}]}"""
    W = opt_json('data/weekly.json')
    items = [i for i in (W or {}).get('items', []) if i.get('t') and i.get('src', {}).get('url')][:5]
    if not items: return ''
    li = ''.join(f'<li><time datetime="{esc(i["d"])}">{human(i["d"], False)}</time> ' + ('<span class=wk-sec>Secondary source</span> ' if i.get('secondary') else '') + f'{esc(i["t"])} <a href="{esc(i["src"]["url"])}">Source</a></li>' for i in items)
    return (f'<section class=wk aria-labelledby=wk-h><div class=wk-top><h2 id=wk-h>What changed this week <small>w/c {human(W["week_of"], False) if W.get("week_of") else ""}</small></h2>'
            f'<a class="btn ghost sm" href="{esc(sub_url("weekly-strip"))}">Get these every Friday</a></div><ul>{li}</ul></section>')
def switchoff_card():
    """Upcoming 2G/3G switch-offs from data/switchoffs.json (News Desk, sourced). Countdown only when the source gives an exact day. Hidden without data."""
    S_ = opt_json('data/switchoffs.json')
    items = sorted((i for i in (S_ or {}).get('items', []) if i.get('sort') and i.get('src', {}).get('url') and i['sort'] >= BUILD_DAY.isoformat()), key=lambda i: i['sort'])[:4]
    if not items: return ''
    i = items[0]
    cd = f'<p class=nl-cd data-countdown="{esc(i["start"])}T00:00:00Z" role=timer aria-live=off>T− <span>--d --h --m --s</span></p>' if i.get('start') else ''
    li = ''.join(f'<li><b>{esc(x["operator"])} {esc(x["tech"])}</b>, {esc(x["country"])}: {esc(x["when"])} <a href="{esc(x["src"]["url"])}">source</a></li>' for x in items[1:])
    return (f'<section class="dcard d-switch" aria-labelledby=sw-h><div class=d-head><h2 id=sw-h>2G/3G switch-offs</h2><a href="articles/2g-3g-switch-off/">What it means →</a></div>'
            f'<p class=sw-next><b>Next: {esc(i["operator"])} {esc(i["tech"])}, {esc(i["country"])}</b> · {esc(i["when"])} · <a href="{esc(i["src"]["url"])}">source</a></p>{cd}'
            f'<ul class=sw-list>{li}</ul><p class=d-stamp>Official operator or regulator dates only' + (f' · checked {human(i["checked"])}' if i.get('checked') else '') + '</p></section>')
PHONE_TAGS = ('starlink-dtc', 'ast', 'd2d-other')
def launch_day():
    """Launch-day mode: a phone-satellite launch with a set time in the next 24 hours. Counts never change here; they move only when
    the daily check confirms new satellites in data/constellations.json."""
    l = next((x for x in UPCOMING if x['tag'] in PHONE_TAGS and x['precision'] in PRECISE and timedelta(0) < iso_dt(x['net']) - BUILD_NOW <= timedelta(hours=24)), None)
    if not l: return ''
    return (f'<aside class=lday aria-label="Launch day"><p class=kicker>Launch day · {tag_pill(l["tag"])}</p><p><strong>{esc(l.get("mission") or l["name"])}</strong> · {local_time(l)}</p>'
            f'<p class=nl-cd data-countdown="{l["net"]}" role=timer aria-live=off>T− <span>--h --m --s</span></p>'
            f'<p class=d-stamp>New satellites join the count only after the operator confirms they’re deployed.</p></aside>')
def signal_latest():
    """'Latest from Signal': newest published issue from src/site.json. Bullets show only if the issue has a "bullets" list there."""
    i = SITE['issues'][0]
    bl = ''.join(f'<li>{esc(b)}</li>' for b in i.get('bullets', [])[:3])
    return (f'<section class="dcard sig-latest" aria-labelledby=sl-h><p class=kicker>Latest from Signal · #{esc(i["no"])} · {human(i["date"])}</p>'
            f'<h2 id=sl-h><a href="{esc(i["url"])}">{esc(i["title"])}</a></h2>' + (f'<ul>{bl}</ul>' if bl else '')
            + signup_form('latest-signal', '', 'su-card', 'Get Signal free', False) +
            f'<p class=sl-act><a href="{esc(SITE["archive_url"])}">All past issues</a></p>'
            f'<p class=d-stamp>New milestones and dashboard changes land in Signal first.</p></section>')
def hero_signup(cls=''):
    """Inline sign-up card: our own email box (signup_form), never a beehiiv embed (the 14 Nov 2026 privacy decision in signal_block)."""
    return (f'<div class="hsign {cls}"><p><strong>Get Signal:</strong> the direct-to-cell story, explained by a 13-year GSM insider.</p>'
            + signup_form('hero-signup', '', 'su-hero') + '</div>')
def sponsor_slot():
    """'Dashboard supported by …' only when src/site.json has "dashboard_sponsor": {"name", "url"}. Always labelled Sponsored. Hidden today."""
    sp = SITE.get('dashboard_sponsor')
    if not sp: return ''
    return f'<p class=d-sponsor><span class=spill>Sponsored</span> Dashboard supported by <a href="{esc(sp["url"])}" rel="sponsored noopener">{esc(sp["name"])}</a></p>'
def affiliate_block(kind):
    """Future affiliate block (eSIM, rugged phones): only when src/site.json "affiliates" has the kind. Always carries the commission line
    and a /disclosure/ link. Hidden today."""
    a = (SITE.get('affiliates') or {}).get(kind)
    if not a: return ''
    li = ''.join(f'<li><a href="{esc(x["url"])}" rel="sponsored noopener">{esc(x["name"])}</a> {esc(x.get("note", ""))}</li>' for x in a.get('items', []))
    return (f'<aside class="dcard aff"><p class=kicker><span class=spill>Affiliate</span> {esc(a.get("title", ""))}</p><ul>{li}</ul>'
            f'<p class=fine>We may earn a commission if you buy through these links. <a href="disclosure/">Disclosure</a>.</p></aside>')


# ---- VARIANT C "Signal story" (branch redesign-c): scroll-driven narrative with a sticky graphic (assets/story.js).
# Data: race.json (monthly satellites in orbit), milestones.json (News Desk, sourced), constellations.json, tracker (board_rows).
def country_centres():
    t = json.loads((ROOT / 'assets/vendor/countries-110m.json').read_text())
    sx, sy = t['transform']['scale']; tx, ty = t['transform']['translate']
    arcs = []
    for a in t['arcs']:
        x = y = 0; pts = []
        for dx, dy in a: x += dx; y += dy; pts.append((x * sx + tx, y * sy + ty))
        arcs.append(pts)
    def ring(idx):
        out = []
        for i in idx: seg = arcs[i] if i >= 0 else arcs[~i][::-1]; out.extend(seg)
        return out
    want = {int(r['iso_n3']): country_slug(r['country']) for r in ROWS if r['iso_n3']}
    res = {}
    for g in t['objects']['countries']['geometries']:
        try: gid = int(g.get('id'))
        except (TypeError, ValueError): continue
        if gid not in want: continue
        polys = g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]
        best = None
        for poly in polys:
            r_ = ring(poly[0]); a = cxs = cys = 0.0
            for (x1, y1), (x2, y2) in zip(r_, r_[1:] + r_[:1]):
                f = x1 * y2 - x2 * y1; a += f; cxs += (x1 + x2) * f; cys += (y1 + y2) * f
            if a and (best is None or abs(a) > abs(best[0])): best = (a, cxs / (3 * a), cys / (3 * a))
        if best: res[want[gid]] = [round(best[2], 1), round(best[1], 1)]
    return res
def orbital_data():
    shells = []
    for i in CONST['direct_to_device']:
        if not i['count'] or i['id'] not in OSHELLS: continue
        left = i['count']
        for k, (f, inc, alt, planes) in enumerate(OSHELLS[i['id']]):
            n = left if k == len(OSHELLS[i['id']]) - 1 else round(i['count'] * f); left -= n
            shells.append({'id': i['id'], 'c': OCOL[i['id']], 'n': n, 'inc': inc, 'alt': alt, 'pl': planes})
    rows = [[country_slug(r['country']), slugify(short_op(r['operator'])), list(op_names(r['operator']).keys()) if ';' in r['operator'] else [],
             provider(r['satellite']), r['status'], r['country'], r['operator'], r['sources'][0]['url'], r['satellite']] for r in ROWS if r['iso_n3']]
    def lurl(k, v):
        if v.get('url'): return v['url']
        c, o = k.split('|', 1); r = next((r for r in ROWS if r['country'] == c and r['operator'] == o), None)
        return r['sources'][0]['url'] if r else 'check/'
    lists = {k: {'l': v['label'], 'u': lurl(k, v), 'y': list(v.get('yes', {}).keys())} for k, v in PHONES['lists'].items()}
    return {'s': shells, 'r': rows, 'ctry': country_centres(), 'lists': lists, 'models': {m[0]: m[1] for m in PHONES['models']},
            'cols': {'Starlink': OCOL['starlink-dtc'], 'AST SpaceMobile': OCOL['ast'], 'Lynk / Elveo': OCOL['lynk'], 'Skylo': BCOL.get('skylo', '#8fdbff')},
            'ids': {'Starlink': 'starlink-dtc', 'AST SpaceMobile': 'ast', 'Lynk / Elveo': 'lynk'}, 'sub': sub_url('find-your-phone'), 'base': BASE}

# ---- THE MIX (branch redesign-mix, Sam 26 Nov 2026): C's scroll story is the spine, B's globe is the "find yours" centrepiece,
# A's race (clusters, 1 dot = 1 satellite, date counter, partner phones) is the race scene, driven by scroll and the rewind bar.
# The homepage H1 and deck come from one place: src/site.json "home_headline".
# First sentence = the big headline; a second sentence, if present, is the subhead.
def split_home_headline(text):
    text = (text or '').replace("'", '’').strip()
    if '. ' in text:
        a, b = text.split('. ', 1)
        return a.rstrip('.') + '.', b
    return text, ''
HOME_H1, HOME_DECK = split_home_headline(SITE.get('home_headline') or 'Your phone is about to talk to space.')
def orbital_scene():
    D = orbital_data()
    items = [i for i in CONST['direct_to_device'] if i['count'] and i['id'] in OSHELLS]
    legend = ''.join(f'<li><i style="--c:{OCOL[i["id"]]}" aria-hidden=true></i><span>{esc(OSHORT[i["id"]])}</span><b>{i["count"]:,}</b><small>{OSHELLS[i["id"]][0][2]:,} km</small></li>' for i in sorted(items, key=lambda i: OSHELLS[i['id']][0][2]))
    alt = (f'Globe with {SAT_TOTAL:,} glowing dots, one per phone-capable satellite, on orbits drawn at their true height above the Earth: '
           + ', '.join(f'{i["count"]:,} {OSHORT[i["id"]]} at {OSHELLS[i["id"]][0][2]:,} km' for i in items) + '. Countries with live service glow green, trials amber.')
    return (f'<section class=orb aria-labelledby=orb-h data-orb="{esc(json.dumps(D, ensure_ascii=False, separators=(",", ":")))}" data-dots="assets/globe-dots.json">'
            f'<div class=orb-bg aria-hidden=true></div><canvas class=orb-cv role=img aria-label="{esc(alt)}"></canvas>'
            f'<div class=orb-copy><p class=kicker>Find yours · {SAT_TOTAL:,} phone satellites</p><h2 id=orb-h>Which satellite would catch your phone?</h2>'
            f'<p class=lede>Every glowing dot is a real satellite that can reach an ordinary phone, flying at its true height. Pick your country, network and phone.</p></div>'
            f'<ul class=orb-legend aria-label="Phone-capable satellites by network, with orbit height">{legend}<li class=orb-geo><i aria-hidden=true></i><span>Skylo</span><small>partners’ geostationary satellites, ~100× higher: off this view</small></li></ul>'
            f'<form id=fy class=orb-find action="check/" method=get data-chk data-ops="{esc(check_ops())}" aria-labelledby=fy-h><h3 id=fy-h>Find your phone in the sky</h3>'
            f'{check_selects("fy", sorted(COUNTRIES), PHONES["models"])}<button class="btn hr-primary" type=submit>Find my satellite</button>'
            f'<div class=fy-out role=status aria-live=polite></div></form>'
            f'<p class=orb-note>Heights to scale with the Earth; positions are illustrative, not live tracking. Counts: {sat_date_phrase()} (<a href="launches/#cnt-h">sources</a>). Drag to spin.</p></section>')
def story_data():
    race = jdata('data/race.json'); M = opt_json('data/milestones.json') or {'items': []}
    rows = board_rows(); H = hero_data()
    return {'f': [[f['d'], f['v']] for f in race['frames']], 'final': bool(race['frames'][-1].get('final')),
            'ms': [[m['d'], m['t'], m['src']['url'], m['src']['label']] for m in M['items']],
            'race': {'s': H['s'], 'p': H['p']},
            'b': [{'l': x['label'], 'c': x['col'], 'n': x['n'], 'cn': len(x['live_c']), 'm': x['multi_n'], 'sat': (x['const'] or {}).get('count')} for x in rows],
            'tot': {'live': C['live'], 'cty': NLIVE_C, 'sats': SAT_TOTAL, 'trk': TRACK['last_checked'], 'sat': sat_date_text()}}
def story_step(k, h, p, extra=''):
    return f'<div class=st-step data-s="{k}"><div class=st-card><h2>{h}</h2><p>{p}</p>{extra}</div></div>'
def hero_3d():
    """Standalone 3D orbital stage hero (assets/hero-3d.js + Three.js) with dark frosted-glass HUD powered by real tracker/site data."""
    lede = HOME_DECK or 'Satellites that connect straight to ordinary phones are going up every month. Here’s who’s live, who’s testing, and what it really does.'
    iss = SITE['issues'][0]
    iss_num = int(iss['no'])
    return (
        f'<section id=hero-3d class=h3d aria-labelledby=h3d-h>'
        f'<div class=h3d-bg aria-hidden=true></div>'
        f'<div class=h3d-canvas-wrap aria-hidden=true></div>'
        f'<div class=h3d-inner>'
        f'<div class=h3d-copy>'
        f'<div class=h3d-pills>'
        f'<span class=h3d-pill><span class=h3d-dot aria-hidden=true></span>ORBITAL LINK · LIVE</span>'
        f'<span class=h3d-hint aria-hidden=true>DRAG TO ORBIT</span>'
        f'</div>'
        f'<h1 id=h3d-h>{esc(HOME_H1)}</h1>'
        f'<p class=h3d-lede>{esc(lede)}</p>'
        f'<p class=h3d-cta>'
        f'<a class="btn h3d-primary" href="check/">Check my phone</a>'
        f'<a class="btn h3d-ghost" href="tracker/">Open the tracker</a>'
        f'</p>'
        f'<div class=h3d-byline><span class=hr-av aria-hidden=true>SB</span>'
        f'<p><strong>Plain English from a network insider.</strong> By <a href="about/">{esc(SITE["author"])}</a>, 13+ years in mobile networks (GSM).</p></div>'
        f'</div>'
        f'<div class=h3d-hud role=region aria-label="Live Full Duplex telemetry">'
        f'<a class="h3d-card h3d-c-cyan" href="tracker/"><span class=h3d-k>LIVE SERVICES</span><b class=h3d-v data-count="{C["live"]}">{C["live"]}</b><span class=h3d-s>across {NLIVE_C} countries</span></a>'
        f'<a class="h3d-card h3d-c-amber" href="tracker/"><span class=h3d-k>TRIALS TRACKED</span><b class=h3d-v data-count="{C["trial"]}">{C["trial"]}</b><span class=h3d-s>active field tests</span></a>'
        f'<a class="h3d-card h3d-c-violet" href="satellites/"><span class=h3d-k>PHONE SATELLITES</span><b class=h3d-v data-count="{SAT_TOTAL}">{SAT_TOTAL:,}</b><span class=h3d-s>direct-to-cell in orbit</span></a>'
        f'<a class="h3d-card h3d-c-live" href="{esc(iss["url"])}" rel=noopener><span class=h3d-k>LATEST SIGNAL</span><b class=h3d-v data-count="{iss_num}" data-prefix="#" data-pad="3">#{esc(iss["no"])}</b><span class=h3d-s>{human(iss["date"], False)} · weekly</span></a>'
        f'</div>'
        f'<div class=h3d-foot><p class=h3d-meta>{totals_source_html()}</p><span class=h3d-scroll aria-hidden=true>Scroll to explore ↓</span></div>'
        f'</div></section>'
    )

def story():
    """Returns (part 1, part 2). Part 1: hero + phone + mast + satellite. Part 2: race + leaderboard + today."""
    D = story_data(); race = jdata('data/race.json')
    sats = ', '.join(f'{i["count"]:,} {i["short"]}' for i in CONST['direct_to_device'] if i['count'])
    lead = board_rows()[0]; msn = len(D['ms'])
    leo = next((i for i in CONST['broadband_only'] if i['id'] == 'amazon-leo'), None)
    cta = lambda src: f'<p class=hr-cta><a class="btn hr-primary" href="#fy">Check your phone</a><a class="btn ghost" href="#get-signal">Get Signal free</a></p>'  # jumps to the on-site form (Nov 2026)
    race_alt = (f'Animation: Earth in the centre with one cluster of dots per network, one dot per phone-capable satellite, growing month by month from {human(race["frames"][0]["d"], False)} to '
                f'{human(race["frames"][-1]["d"])}. ' + (f'Today: {sum(round(s["n"]) for s in D["race"]["s"] if s["n"]):,} working phone satellites: ' if race['frames'][-1].get('final') else 'Today: ') + ', '.join(f'{s["n"]:,} {s["l"]}' for s in D['race']['s'] if s['n']) + '. Then small phones appear for each partner network in our tracker. Skylo uses partners’ satellites.')
    lede = HOME_DECK or 'Satellites that connect straight to ordinary phones are going up every month. Here’s how it works, who’s winning, and whether yours can join in. Every number is sourced.'
    hero = (f'<div class="st-step st-hero" data-s="intro"><div class=st-intro><p class=kicker>The race to your phone</p><h1 id=st-h>{esc(HOME_H1)}</h1>'
            f'<p class=lede>{esc(lede)}</p>'
            + cta('home-hero') +
            f'<ul class=st-tot aria-label="Totals today"><li><b>{C["live"]}</b> live services</li><li><b>{NLIVE_C}</b> countries live</li><li><b>{SAT_TOTAL:,}</b> satellites</li></ul>'
            f'<p class=st-dates>{totals_source_html()}</p>'
            f'<div class=hr-author><span class=hr-av aria-hidden=true>SB</span><p><strong>Plain English from a network insider.</strong> By <a href="about/">{esc(SITE["author"])}</a>, 13+ years in mobile networks (GSM).</p></div>'
            f'<p class=st-down aria-hidden=true>Scroll ↓</p></div></div>')
    p1 = [('phone', 'This is your phone.', 'It already talks to the sky, just not to space. Every call, text and scroll goes to a mast a few kilometres away.'),
          ('tower', 'Out of range, it goes quiet.', 'Walk far enough from the masts, onto a hill, a boat or a rural road, and the signal has nowhere to go.'),
          ('sat', 'Now a satellite can catch it.', f'Satellites in low orbit now act like masts in the sky, using the same mobile spectrum, so ordinary phones can connect. <b>{SAT_TOTAL:,}</b> phone-capable satellites are up today: {esc(sats)}. Which one would catch yours? Find out next.')]
    p2 = [('race', 'The race, month by month.', f'One dot per phone-capable satellite, month by month since {human(race["frames"][0]["d"], False)}, then the partner networks in our tracker. Drag the rewind bar through {msn} sourced milestones from {D["ms"][0][0][:4] if D["ms"] else ""} on.'
                     + (f' Amazon Leo ({leo["count"]:,}) isn’t shown: it serves dishes, not phones.' if leo and leo.get('count') else '')),
          ('board', 'Who’s ahead.', f'{esc(lead["label"])} leads on live services. Ranked by live services, then countries, from our <a href="tracker/">tracker</a> ({TRACK["last_checked"]}). Skylo is second because it has two live tracker rows (one covers 41 countries via partners); it uses partners’ satellites, not its own.'),
          ('today', 'Where it stands today.', f'<b>{C["live"]}</b> live services in <b>{NLIVE_C}</b> countries, and <b>{SAT_TOTAL:,}</b> satellites overhead. Is your phone one of them? <span class=st-dates>{totals_source_html()}</span>')]
    ms_list = ''.join(f'<li><time datetime="{m[0]}">{human(m[0])}</time> {esc(m[1])} <a href="{esc(m[2])}">Source</a></li>' for m in D['ms'])
    data = json.dumps(D, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    part1 = (f'<section class=story aria-label="How satellite-to-phone works"><script type=application/json id=story-data>{data}</script>'
             f'<div class=st-wrap><figure class=st-fig><canvas aria-hidden=true></canvas></figure>'
             f'<div class=st-steps>{"".join(story_step(*x) for x in p1)}</div></div></section>')
    part2 = (f'<section class="story st-2" aria-label="The race, who’s ahead and today’s totals">'
             f'<div class=st-wrap><figure class=st-fig><div class=st-racehead hidden><p class=st-rdate></p><p class=st-rcount></p></div><canvas role=img aria-label="{esc(race_alt)}"></canvas>'
             f'<div class=st-rw hidden><div class=st-rctl role="toolbar" aria-label="Race animation controls"><button type=button class=st-rbtn data-act=play aria-label="Play the race" aria-pressed=false>Play</button><button type=button class=st-rbtn data-act=pause aria-label="Pause the race" aria-pressed=false>Pause</button><button type=button class=st-rbtn data-act=replay aria-label="Replay the race from the start">Replay</button></div><label for=st-range>Rewind</label><input id=st-range type=range min=0 max=100 value=100 aria-describedby=st-ms><p id=st-ms class=st-ms aria-live=polite></p></div></figure>'
             f'<div class=st-steps>{"".join(story_step(k, h, p, cta("story-end") if k == "today" else "") for k, h, p in p2)}</div></div>'
             f'<div class=st-after>{hero_signup("st-sign")}<details class=st-mslist><summary>All {msn} milestones, with sources</summary><ol>{ms_list}</ol></details></div></section>')
    return part1, part2

def globe_tile():
    """Home page tile under the phone checker, pointing to the live globe at the top of /satellites/. Counts come from the cached CelesTrak files."""
    n_rec, n_l, n_fl = gp_counts()
    if not GPR: return ''
    img = ''
    if (SHARE_DIR / 'flight-globe' / 'card.jpg').exists():
        img = (f'<div class=gt-img aria-hidden=true><img src="share/flight-globe/card.jpg?v={SHARE_MAN.get("flight-globe", {}).get("key", "0")}" alt="" width=1200 height=630 loading=lazy decoding=async></div>')
    line = f'{n_rec} satellites from the last 30 days of launches' + (f' and {n_fl:,} phone-capable satellites' if GPF else '') + ', placed on their real orbits and moving in real time. Tap or click any dot to see what it is.'
    return (f'<section class="card gtile" aria-labelledby=gt-h>{img}<div class=gt-copy><p class=kicker>Live · real orbits</p>'
            f'<h2 id=gt-h><a href="satellites/#live-globe">Where the satellites are right now</a></h2><p>{line}</p>'
            f'<p class=gt-cta><a class="btn ghost sm" href="satellites/#live-globe">Open the live globe</a></p></div></section>')
# ---------------------------------------------------------------- home
feat, rest = arts[0], arts[1:]
ST1, ST2 = story()
home = (launch_day() + hero_3d() + ST1 + orbital_scene() + globe_tile() + ST2
        + weekly_strip()
        + dash()
        + signal_latest()
        + f'<section aria-labelledby=latest class=front><h2 id=latest class=sec>Latest analysis</h2><div class=front-grid>{art_card(feat, "", 3, "card feature")}'
          f'<div class=grid3>{"".join(art_card(a) for a in rest[:3])}</div></div></section>'
        + signal_block('', 'home').replace('<section class=signal', '<section id=get-signal class=signal', 1)
        + f'<section aria-labelledby=ft-h class=from-tracker><h2 id=ft-h class=sec>From the tracker</h2><div class=two><div>{change_list(CHANGES, "", 5)}<p><a href="tracker/changes/">All tracker changes</a></p></div>'
          f'<div class="card"><h3><a href="tracker/">Direct-to-cell tracker</a></h3><p>Who’s live, who’s trialling and who’s announced, country by country, with sources. Filter by status, provider and region, or download the CSV.</p>'
          f'<div class=cclist>{"".join(f"<a class=\"cc s-{CLS[best(rs)]}\" href=\"tracker/{country_slug(c)}/\">{esc(c)}</a>" for c, rs in sorted(COUNTRIES.items(), key=lambda kv: -RANK[best(kv[1])])[:8])}</div></div></div></section>'
        + f'<section aria-labelledby=more-h><h2 id=more-h class=sec>More analysis</h2><div class=list>{"".join(art_card(a, "", 3, "row") for a in rest[3:])}</div><p><a href="articles/">All articles</a></p></section>'
        + '<section aria-labelledby=play-h class="card play"><p class=kicker>Play</p><h2 id=play-h><a href="play/constellation/">Constellation</a></h2><p>Deploy direct-to-cell satellites into orbit. A 75-second browser game: hit the slots before time runs out.</p></section>'
        + inner_signal_card('') + journey_card('')
        + '<aside class=sponsor-card aria-label="Sponsorship"><p class=kicker>Presented by · slot available</p><h2>Put your brand in front of the people building satellite-to-phone</h2>'
          '<p>Engineers, operator teams, investors and early adopters read Full Duplex. One sponsor at a time, always clearly labelled.</p>'
          '<p><a class="btn ghost" href="sponsor/">See sponsor options</a></p></aside>')
ld = [{'@context': 'https://schema.org', '@type': 'WebSite', 'name': 'Full Duplex', 'url': BASE, 'inLanguage': 'en-GB', 'publisher': PUBLISHER,
       'potentialAction': {'@type': 'SearchAction', 'target': BASE + 'search/?q={q}', 'query-input': 'required name=q'}}, ORG]
page(og=('Full Duplex', HOME_H1, [(f"{C['live']} live services", OGC['live']), (f'{NLIVE_C} countries', OGC['cyan']), ('Weekly briefing: Signal', OGC['muted'])]), path='index.html', title='Satellite-to-phone and the future of mobile', full_title='Satellite-to-phone and the future of mobile | Full Duplex',
     description=SITE['home_description'], body=home, current='index.html', jsonld=ld, cls='is-home',
     head_extra="<meta name='impact-site-verification' value='129cb172-d554-4bf7-90f2-92a71d514675'>",
     scripts='<script type="module" src="assets/hero-3d.js"></script><script defer src="assets/story.js"></script><script defer src="assets/orbital.js"></script><script defer src="assets/launches.js"></script>', lastmod=max(a.get('updated', a['published']) for a in arts), sources=['scripts/build.py', 'src/site.json', 'data/tracker.json', 'data/launches.json', 'data/race.json', 'data/constellations.json', 'data/refresh.json', 'data/milestones.json', 'assets/story.js', 'assets/orbital.js', 'src/pages/inner-signal.html', 'src/pages/start.html'], search=False)

# ---------------------------------------------------------------- lab: 3D Doppler Shift station
dop_meta, dop_body, _ = read_src(SRC / 'pages' / 'lab-doppler.html')
dop_body = dop_body + signal_block('../../', 'lab-doppler', variant='mid', heading='Signal: the weekly briefing behind this lab')
page(
    og=('Full Duplex Lab', 'Doppler Shift Lab: watch and hear a satellite pass in 3D'),
    path='lab/doppler/index.html',
    title=dop_meta['title'],
    description=dop_meta['description'],
    body=dop_body,
    root='../../',
    current='lab/doppler/index.html',
    cls='is-lab',
    scripts='<script type="module" src="../../assets/doppler-3d.js"></script>',
    sources=['scripts/build.py', 'src/pages/lab-doppler.html', 'assets/doppler-3d.js', 'style.css'],
    search=False,
)

# ---------------------------------------------------------------- legacy .html addresses (moved to folder-style URLs, Dec 2026)
# GitHub Pages cannot send a server 301, so every old <name>.html address stays as a small stub: noindex, canonical to the new
# address, meta refresh as the no-JavaScript fallback and location.replace (query string and #hash kept) as the normal route.
MOVED = ['about', 'sponsor', 'privacy', 'search', 'tracker', 'play/constellation'] + [f'articles/{a["slug"]}' for a in arts]
def redirect_stub(old, new_dir):
    """old: site-relative path ending .html; new_dir: the folder URL it moved to (site-relative, ends with /)."""
    rel = new_dir[len(old.rsplit('/', 1)[0]) + 1:] if '/' in old else new_dir  # target relative to the stub's own folder
    ttl = 'Page moved'
    (ROOT / old).parent.mkdir(parents=True, exist_ok=True)
    (ROOT / old).write_text('<!doctype html><html lang=en-GB><head><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">'
        f'<title>{esc(ttl)} | Full Duplex</title><meta name=robots content="noindex"><link rel=canonical href="{BASE}{new_dir}">'
        f'<meta http-equiv=refresh content="0; url={rel}"><meta name=color-scheme content=dark>'
        f'<style>body{{background:#070b14;color:#cfd6e4;font:16px/1.5 system-ui,sans-serif;padding:2rem}}a{{color:#8ab4ff}}</style>'
        f'<script>location.replace({json.dumps(rel)}+location.search+location.hash)</script></head>'
        f'<body><p>This page has moved to <a href="{rel}">{BASE}{new_dir}</a>.</p></body></html>\n')
for m in MOVED: redirect_stub(f'{m}.html', f'{m}/')

# ---------------------------------------------------------------- feeds, sitemap, search index
sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
for p, lm in sorted(built):
    loc = BASE + (p[:-len('index.html')] if p.endswith('index.html') else p)
    sm.append(f'<url><loc>{loc}</loc>' + (f'<lastmod>{lm}</lastmod>' if lm else '') + '</url>')
sm.append('</urlset>')
(ROOT / 'sitemap.xml').write_text('\n'.join(sm) + '\n')
(ROOT / 'robots.txt').write_text(
    'User-agent: *\nAllow: /\n'
    f'Disallow: {BASE_PATH}src/\n'
    f'Disallow: {BASE_PATH}scripts/\n'
    f'\nSitemap: {BASE}sitemap.xml\n'
)
latest = max(a.get('updated', a['published']) for a in arts)
items = ''.join(f'<item><title>{esc(a["title"])}</title><link>{BASE}articles/{a["slug"]}/</link><guid>{BASE}articles/{a["slug"]}/</guid>'
                f'<pubDate>{rfc822(a["published"])}</pubDate><description>{esc(a["description"])}</description></item>'
                for a in sorted(arts, key=lambda a: a['published'], reverse=True))
(ROOT / 'feed.xml').write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Full Duplex</title><link>{BASE}</link>'
                               f'<atom:link href="{BASE}feed.xml" rel="self" type="application/rss+xml"/><description>{esc(SITE["home_description"])}</description><language>en-gb</language>'
                               f'<lastBuildDate>{rfc822(latest)}</lastBuildDate>{items}</channel></rss>\n')
(ROOT / 'search-index.json').write_text(json.dumps(SEARCH, ensure_ascii=False, separators=(',', ':')) + '\n')
print(f'built {len(built)} indexed pages (+404), {len(COUNTRIES)} country pages, {sum(len(e["items"]) for e in CHANGES)} change-log items; tracker rows: {len(ROWS)}')
