#!/usr/bin/env python3
"""Render the 1200x630 share cards for "Post to X" (PREVIEW, needs Sam's approval before it goes live).

Reads share/items.json (written by build.py), opens the real page in headless Chromium, screenshots the real
globe / infographic element, and adds logo A branding and a short caption with Pillow -> share/<slug>/card-v2.jpg (JPEG q88, 4:4:4 chroma so text stays crisp).
Only renders cards that are missing or whose content key changed (share/manifest.json), so the refresh workflow
commits new images only when a launch is added or its details change. Stale cards are pruned by build.py.

  python3 scripts/render_share.py            render what's missing or changed
  python3 scripts/render_share.py --pending  exit 0 if anything needs rendering, 1 if not (stdlib only, no browser)
  python3 scripts/render_share.py --all      re-render everything
Needs: pip install playwright pillow && python -m playwright install --with-deps chromium
Then run scripts/build.py again so the share pages point at the new cards.
"""
import functools, http.server, io, json, pathlib, sys, threading

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHARE = ROOT / 'share'
ITEMS = json.loads((SHARE / 'items.json').read_text())['items'] if (SHARE / 'items.json').exists() else []
MAN_P = SHARE / 'manifest.json'
MAN = json.loads(MAN_P.read_text()) if MAN_P.exists() else {}

def todo(force=False):
    return [it for it in ITEMS if force or MAN.get(it['slug'], {}).get('key') != it['key'] or not (SHARE / it['slug'] / 'card-v2.jpg').exists()]

HIDE = ('header.site,.stickybar,.welcome,.shr,.skip,.gw .gt,#fl-hud .fl-ctl,#fl-hud .fl-fine,#fl-hud .fl-status{display:none!important}'
        '*{scroll-behavior:auto!important}'
        '.scale-row,.alt-chart{padding:22px 26px!important;background:#0b1424;border-radius:14px;box-sizing:border-box}.alt-chart{max-width:900px}.scale-row{flex-wrap:nowrap!important}')

def serve():
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT))
    class Q(h.func):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(ROOT)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{srv.server_address[1]}/'

def poster_art(it):
    """A still from the orbit clip (the poster frame), cropped to the globe."""
    from PIL import Image
    im = Image.open(ROOT / it['file']).convert('RGB')
    return im.crop(tuple(it['crop'])) if it.get('crop') else im

def grab(page, base, it):
    page.goto(base + it['page'], wait_until='load')
    page.add_style_tag(content=HIDE)
    page.evaluate('document.fonts.ready')
    el = page.locator(it['sel']).first
    el.scroll_into_view_if_needed()
    if it['kind'] == 'flight':  # scrub to just after the satellites are let go (or the last event), so the whole climb is drawn
        page.evaluate("""() => { const evs=[...document.querySelectorAll('#fl-events .fe')]; const r=document.getElementById('fl-range');
            const pay=evs.find(e=>/deploy|separat/i.test(e.textContent)&&/payload|satellite|deploy/i.test(e.textContent)) || evs[evs.length-1];
            // fl-range is 0..1000 over the profile; walk it until the clock passes the chosen event
            const T=+pay.dataset.t; let lo=0, hi=1000;
            for(let k=0;k<14;k++){ const m=(lo+hi)/2; r.value=m; r.dispatchEvent(new Event('input')); const c=document.getElementById('fl-clock').textContent;
              const mm=c.match(/T\\+\\s*(\\d+):(\\d+):(\\d+)/); const t=mm? (+mm[1])*3600+(+mm[2])*60+(+mm[3]) : -1; if(t<T+20) lo=m; else hi=m; }
            r.value=lo; r.dispatchEvent(new Event('input')); }""")
        page.wait_for_timeout(400)
    elif it['kind'] == 'canvas':
        page.wait_for_function(f"() => {{ const c=document.querySelector({json.dumps(it['sel'] + ' canvas')}); return c && c.width>0 && (!c.parentNode.classList.contains('ov-globe') || c.parentNode.classList.contains('ready') || {json.dumps(it['sel'])}=='#orbitview'); }}", timeout=20000)
        page.wait_for_timeout(2500)
    else:
        page.wait_for_timeout(600)
    return el.screenshot(animations='disabled' if it['kind'] == 'dom' and 'sc-art' not in it['sel'] else 'allow')

def compose(shot, it):
    """Put the page graphic on the approved landing-page share card, text on the left."""
    import tempfile
    sys.path.insert(0, str(ROOT / 'scripts')); import images as I
    g = Image_open(shot)
    chips = [(t, c) for t, c in it.get('chips') or []][:4] or None
    with tempfile.TemporaryDirectory() as td:
        out = pathlib.Path(td) / 'card.jpg'
        I.art_card(out, it['kicker'], it['title'], g, sub=it.get('sub') or None, chips=chips)
        return out.read_bytes()

def Image_open(shot):
    import io
    from PIL import Image
    return Image.open(io.BytesIO(shot)).convert('RGB')

def main():
    force = '--all' in sys.argv
    work = todo(force)
    if '--pending' in sys.argv:
        print(f'{len(work)} share card(s) to render'); sys.exit(0 if work else 1)
    if not work: print('share cards up to date'); return
    done = 0
    def save(it, png):
        (SHARE / it['slug']).mkdir(exist_ok=True); (SHARE / it['slug'] / 'card-v2.jpg').write_bytes(png)
        MAN[it['slug']] = {'key': it['key']}
    stills = [it for it in work if it['kind'] == 'poster']
    for it in stills:
        try:
            buf = io.BytesIO(); poster_art(it).save(buf, 'PNG'); save(it, compose(buf.getvalue(), it)); done += 1
            print(f'rendered {it["slug"]} from the clip poster')
        except Exception as e:
            print(f'WARNING: could not render {it["slug"]}: {e}')
    work = [it for it in work if it['kind'] != 'poster']
    if work:
      from playwright.sync_api import sync_playwright
      srv, base = serve()
      try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            ctx = b.new_context(viewport={'width': 1440, 'height': 1000}, device_scale_factor=2, reduced_motion='reduce', color_scheme='dark')
            for it in work:
                page = ctx.new_page(); errs = []
                page.on('pageerror', lambda e: errs.append(str(e)))
                try:
                    png = compose(grab(page, base, it), it)
                    (SHARE / it['slug']).mkdir(exist_ok=True); (SHARE / it['slug'] / 'card-v2.jpg').write_bytes(png)
                    MAN[it['slug']] = {'key': it['key']}; done += 1
                    print(f'rendered {it["slug"]} ({len(png) // 1024} KB)' + (f' page errors: {errs}' if errs else ''))
                except Exception as e:
                    print(f'WARNING: could not render {it["slug"]}: {e}')
                finally:
                    page.close()
            b.close()
      finally:
          srv.shutdown()
    live = {it['slug'] for it in ITEMS}
    MAN_P.write_text(json.dumps({k: v for k, v in sorted(MAN.items()) if k in live}, indent=1) + '\n')
    print(f'{done} share card(s) rendered')

if __name__ == '__main__':
    main()
