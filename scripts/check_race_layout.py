#!/usr/bin/env python3
"""Browser checks for the Full Duplex homepage race.

Usage: python scripts/check_race_layout.py [BASE_URL] [--out DIR] [--sizes 360x640 ...] [--mode normal|large|double|reduced]
Requires Playwright and Chromium. Set CHROME to a browser executable if needed.
"""
import argparse, functools, http.server, json, os, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DATES = [('2020-01', '2020-01-01'), ('2023-12', '2023-12-31'),
         ('2024-11', '2024-11-15'), ('2025-07', '2025-07-15'),
         ('2026-12-29', '2026-12-29')]
SIZES = [f'{w}x{h}' for w in (320, 360, 390, 412, 430) for h in (560, 800)]
SIZES += ['740x360', '844x390', '1440x900', '1440x600']

HOOK = r"""(() => {
 const P=CanvasRenderingContext2D.prototype;
 window.__race=[];
 const race=c=>c.canvas&&c.canvas.matches&&c.canvas.matches('.story.st-2 canvas');
 const clear=P.clearRect;
 P.clearRect=function(){if(race(this))window.__race=[];return clear.apply(this,arguments);};
 const fill=P.fillText;
 P.fillText=function(t,x,y,...rest){
   if(race(this)&&this.globalAlpha>.01){
     const m=this.measureText(t),tr=this.getTransform();
     const left=this.textAlign==='center'?m.width/2:(this.textAlign==='right'||this.textAlign==='end')?m.width:0;
     window.__race.push({text:String(t),box:[x-left,y-m.actualBoundingBoxAscent,x-left+m.width,y+m.actualBoundingBoxDescent],
       transform:[tr.a,tr.b,tr.c,tr.d]});
   }
   return fill.call(this,t,x,y,...rest);
 };
})();"""

READ = r"""() => {
 const s=document.querySelector('.story.st-2'),f=s.querySelector('.st-fig'),c=f.querySelector('canvas');
 const box=e=>{if(!e)return null;const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]};
 const r=c.getBoundingClientRect(),g=c.raceGeometry||null;
 const header=document.querySelector('header.site'),tab=document.querySelector('.tabbar');
 return {width:r.width,height:r.height,canvas:box(c),fig:box(f),backing:[c.width,c.height],
   geometry:g,texts:window.__race,head:s.querySelector('.st-racehead').innerText,
   position:getComputedStyle(f).position,milestone:box(s.querySelector('#st-ms')),
   milestoneText:s.querySelector('#st-ms').innerText,controls:box(s.querySelector('.st-rw')),
   card:box(s.querySelector('.st-fig > .st-card')),
   header:(()=>{const r=getComputedStyle(document.documentElement),v=r.getPropertyValue('--topbar').trim();let n=parseFloat(v)||54;return v.endsWith('rem')?n*parseFloat(r.fontSize):n;})(),
   tab:tab&&getComputedStyle(tab).display!=='none'?tab.getBoundingClientRect().height:0,
   overflow:document.documentElement.scrollWidth>innerWidth+1,
   viewport:[innerWidth,innerHeight],ratio:devicePixelRatio};
}"""

def overlap(a,b):
 return min(a[2],b[2])-max(a[0],b[0])>.5 and min(a[3],b[3])-max(a[1],b[1])>.5

def circle_hit(c,b):
 x=max(b[0],min(c['x'],b[2]));y=max(b[1],min(c['y'],b[3]))
 return (x-c['x'])**2+(y-c['y'])**2<(c['r']-.5)**2

def check(d,final=False):
 errors=[]
 w,h=d['width'],d['height'];g=d['geometry']
 if w<=0 or h<=0:return ['empty canvas']
 if h<319:errors.append(f'canvas too short: {h:.1f}')
 sx=d['backing'][0]/w;sy=d['backing'][1]/h
 if abs(d['backing'][0]/sx-w)>.01 or abs(d['backing'][0]-round(w*min(3,d['ratio'])))>2 or abs(d['backing'][1]-round(h*min(3,d['ratio'])))>2:
  errors.append(f"stale canvas backing size {d['backing']} for {w:.1f}x{h:.1f}")
 if abs(sx/sy-1)>.012:errors.append(f'distorted canvas scale {sx:.3f}, {sy:.3f}')
 if not g:return errors+['no race geometry']
 texts=d['texts']
 if not texts:errors.append('no labels drawn')
 def bounds(b,name):
  if b[0]<-.5 or b[1]<-.5 or b[2]>w+.5 or b[3]>h+.5:errors.append(f'clipped {name}: {[round(v,1) for v in b]} in {w:.0f}x{h:.0f}')
 for i,t in enumerate(texts):
  b=t['box'];name=t['text'];bounds(b,name)
  tr=t['transform']
  if abs((tr[0]/sx)/(tr[3]/sy)-1)>.003 or abs(tr[1])>.001 or abs(tr[2])>.001:
   errors.append(f'distorted text {name}')
  for o in texts[i+1:]:
   if overlap(b,o['box']):errors.append(f"text overlap: {name} / {o['text']}")
  if final:
   for p in g['phones']:
    if overlap(b,p):
     errors.append(f'phone overlaps {name}');break
  for c in g['clusters']+[dict(g['earth'],id='Earth')]:
   if circle_hit(c,b):errors.append(f"{name} overlaps {c['id']}")
 labels=[t['text'] for t in texts]
 sky=[l for l in g['labels'] if l['id']=='skylo']
 if ' '.join(l['text'] for l in sky)!='Skylo':errors.append(f'Skylo label changed: {labels}')
 circles=g['clusters']+[dict(g['earth'],id='Earth')]
 for i,c in enumerate(circles):
  bounds([c['x']-c['r'],c['y']-c['r'],c['x']+c['r'],c['y']+c['r']],c['id'])
  for o in circles[i+1:]:
   if ((c['x']-o['x'])**2+(c['y']-o['y'])**2)**.5<c['r']+o['r']-1:
    errors.append(f"clusters overlap: {c['id']} / {o['id']}")
  if final and any(circle_hit(c,p) for p in g['phones']):errors.append(f"phone overlaps {c['id']}")
 if final:
  for i,p in enumerate(g['phones']):
   bounds(p,'phone')
   if any(overlap(p,q) for q in g['phones'][i+1:]):
    errors.append('phone icons overlap');break
 if d['viewport'][0]<900:
  fh=d['fig'][3]-d['fig'][1]
  available=d['viewport'][1]-d['header']-d['tab']
  if fh>available+2 and d['position']=='sticky':errors.append('oversized section remains pinned')
  if d['controls'] and overlap(d['canvas'],d['controls']):errors.append('controls overlap canvas')
  if d['card'] and (overlap(d['card'],d['canvas']) or (d['controls'] and overlap(d['card'],d['controls']))):
   errors.append('explanatory card overlaps race')
 if d['canvas'][3]>d['fig'][3]+1 or d['canvas'][1]<d['fig'][1]-1:errors.append('canvas extends outside its section')
 if d['viewport'][0]>=900 and d['fig'][3]-d['fig'][1]>d['viewport'][1]-d['header']+2 and d['position']=='sticky':
  errors.append('oversized desktop section remains pinned')
 if d['overflow']:errors.append('horizontal page overflow')
 return errors

def enter(pg):
 # Use the wrapper: a sticky figure's current position is not the start of the section.
 for _ in range(2):
  pg.locator('.story.st-2 .st-wrap').evaluate("""e=>{
   const root=getComputedStyle(document.documentElement),v=root.getPropertyValue('--topbar').trim();
   let top=parseFloat(v)||(innerWidth<900?3.35:3.6)*parseFloat(root.fontSize);
   if(v.endsWith('rem'))top*=parseFloat(root.fontSize);
   scrollTo({top:e.getBoundingClientRect().top+scrollY-top,behavior:'instant'});
   dispatchEvent(new Event('scroll'));
  }""")
  pg.wait_for_timeout(350)

def value(pg,date):
 return pg.evaluate("""d=>{
 const x=JSON.parse(document.getElementById('story-data').textContent);
 const a=Date.parse(x.f[0][0]),z=Date.parse(x.f[x.f.length-1][0]),t0=Date.parse('2020-01-01'),t=Date.parse(d);
 if(t>=z)return 100;
 return t<=a?25*(t-t0)/(a-t0):25+75*(t-a)/(z-a);
 }""",date)

def set_date(pg,date):
 v=value(pg,date)
 pg.locator('#st-range').evaluate("(i,v)=>{i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));}",v)
 pg.wait_for_timeout(120)

def touch_drag(ctx,pg,date):
 sl=pg.locator('#st-range')
 sl.evaluate("e=>{const r=e.getBoundingClientRect();scrollBy({top:r.top-innerHeight*.55,behavior:'instant'});dispatchEvent(new Event('scroll'));}")
 pg.wait_for_timeout(150)
 b=sl.bounding_box();v=value(pg,date)
 # Start at the current thumb and drag to the requested position.
 current=float(sl.input_value())/100
 sx=b['x']+8+(b['width']-16)*current
 ex=b['x']+8+(b['width']-16)*v
 y=b['y']+b['height']/2
 cdp=ctx.new_cdp_session(pg)
 cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':sx,'y':y}]})
 for k in range(1,6):
  cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':sx+(ex-sx)*k/5,'y':y}]})
  pg.wait_for_timeout(35)
 cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});cdp.detach()
 pg.wait_for_timeout(150)

def main():
 ap=argparse.ArgumentParser()
 ap.add_argument('base',nargs='?')
 ap.add_argument('--out',default='/tmp/race-layout')
 ap.add_argument('--sizes',nargs='+',default=SIZES)
 ap.add_argument('--mode',choices=['normal','large','double','reduced'],default='normal')
 ap.add_argument('--sweep',action='store_true',help='Check all 101 rewind positions')
 ap.add_argument('--controls',action='store_true',help='Touch-drag rewind and use playback controls')
 ap.add_argument('--canvas',action='store_true',help='Also save the complete canvas for each date')
 args=ap.parse_args()
 out=Path(args.out);out.mkdir(parents=True,exist_ok=True)
 server=None;base=args.base
 if not base:
  class Quiet(http.server.SimpleHTTPRequestHandler):
   def log_message(self,*a):pass
  server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT)))
  threading.Thread(target=server.serve_forever,daemon=True).start()
  base=f'http://127.0.0.1:{server.server_port}'
 base=base.rstrip('/')
 results=[];failures=0
 def record(pg,size,stage,expected=None):
  nonlocal failures
  d=pg.evaluate(READ)
  errors=check(d,final=d['head'].startswith('29 Dec 2026'))
  if expected and not d['head'].startswith(expected):errors.append(f"wrong date: {d['head']!r}, expected {expected}")
  if args.mode=='reduced' and d['texts']:
   pass
  failures+=bool(errors)
  item={'size':size,'mode':args.mode,'stage':stage,'date':d['head'].split('\n')[0],
        'canvas':[round(d['width'],1),round(d['height'],1)],'position':d['position'],'errors':sorted(set(errors))}
  results.append(item)
  if errors:print('FAIL',json.dumps(item,ensure_ascii=False),flush=True)
  return d

 with sync_playwright() as p:
  chrome=os.environ.get('CHROME') or ('/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None)
  br=p.chromium.launch(executable_path=chrome,headless=True,args=['--enable-unsafe-swiftshader','--renderer-process-limit=2']) if chrome else p.chromium.launch(headless=True)
  for size in args.sizes:
   w,h=map(int,size.split('x'));mobile=w<900
   ctx=br.new_context(viewport={'width':w,'height':h},device_scale_factor=3 if mobile else 1,
      is_mobile=mobile,has_touch=mobile,reduced_motion='reduce' if args.mode=='reduced' else 'no-preference')
   ctx.add_init_script(HOOK)
   pg=ctx.new_page();page_errors=[]
   pg.on('pageerror',lambda e:page_errors.append(str(e)))
   pg.goto(base+'/?nowelcome',wait_until='load',timeout=60000)
   pg.evaluate('document.fonts.ready')
   if args.mode in ('large','double'):
    pg.add_style_tag(content=f"html{{font-size:{150 if args.mode=='large' else 200}% !important}}")
   enter(pg)
   heights=[]
   start=len(results);before=failures
   for idx,(name,date) in enumerate(DATES):
    if args.controls and mobile:
     touch_drag(ctx,pg,date)
     record(pg,size,'drag-'+name)
     enter(pg)
    set_date(pg,date)
    mon={'2020-01':'Jan 2020','2023-12':'Dec 2023','2024-11':'Nov 2024','2025-07':'Jul 2025','2026-12-29':'29 Dec 2026'}[name]
    d=record(pg,size,name,mon)
    heights.append(round(d['height'],1))
    # Check that the screenshot actually shows the start of the race.
    enter(pg)
    set_date(pg,date)
    d=pg.evaluate(READ)
    if d['canvas'][1]<d['header']-2 or d['canvas'][1]>=h-d['tab']:
     failures+=1
     results.append({'size':size,'mode':args.mode,'stage':'screenshot-'+name,'errors':['race canvas not visible in screenshot']})
     print('FAIL screenshot position',size,name,d['canvas'],flush=True)
    pg.screenshot(path=str(out/f'{size}-{name}.png'))
    if args.canvas:
     # Export the rendered canvas without changing the browser viewport.
     import base64
     data=pg.locator('.story.st-2 canvas').evaluate("""c=>{
       const o=document.createElement('canvas');o.width=c.width;o.height=c.height;
       const x=o.getContext('2d');x.fillStyle='#070b14';x.fillRect(0,0,o.width,o.height);
       x.drawImage(c,0,0);return o.toDataURL('image/png').split(',')[1];
     }""")
     (out/f'{size}-{name}-canvas.png').write_bytes(base64.b64decode(data))
    if idx==2:
     # Resize part-way through, including a height-only change, then restore.
     pg.set_viewport_size({'width':w,'height':800 if h<700 else 560})
     pg.wait_for_timeout(300);enter(pg);set_date(pg,date);record(pg,size,'resize-height',mon)
     nw=430 if w==360 else (360 if w<900 else 1100)
     pg.set_viewport_size({'width':nw,'height':h})
     pg.wait_for_timeout(300);enter(pg);set_date(pg,date);record(pg,size,'resize-width',mon)
     pg.set_viewport_size({'width':w,'height':h})
     pg.wait_for_timeout(300);enter(pg);set_date(pg,date);record(pg,size,'resize-restored',mon)
   if len(set(heights))>1:
    failures+=1;print('FAIL',size,'height changes with date',heights,flush=True)
    results.append({'size':size,'mode':args.mode,'stage':'stability','errors':[f'height changes: {heights}']})
   if args.sweep:
    # Read each rendered frame; reduce drawing overhead only by checking synchronously.
    sweep=pg.evaluate("""()=>{const i=document.querySelector('#st-range'),c=document.querySelector('.story.st-2 canvas'),a=[];
      for(let v=0;v<=100;v++){i.value=v;i.dispatchEvent(new Event('input',{bubbles:true}));
       a.push({v,texts:window.__race,geometry:c.raceGeometry,head:document.querySelector('.story.st-2 .st-racehead').innerText,
       height:c.getBoundingClientRect().height,fig:document.querySelector('.story.st-2 .st-fig').getBoundingClientRect().height});}
      return a;}""")
    base_d=pg.evaluate(READ);bad=[];sh=set();fh=set()
    for frame in sweep:
     d=dict(base_d,texts=frame['texts'],geometry=frame['geometry'],head=frame['head'])
     phones=frame['v']>=95
     es=check(d,final=phones)
     if es:bad.append({'v':frame['v'],'errors':sorted(set(es))})
     sh.add(round(frame['height'],1));fh.add(round(frame['fig'],1))
    if len(sh)>1 or len(fh)>1:bad.append({'errors':[f'layout changed during sweep: canvas {sorted(sh)}, figure {sorted(fh)}']})
    failures+=bool(bad)
    results.append({'size':size,'mode':args.mode,'stage':'sweep','positions':len(sweep),'errors':bad})
    if bad:print('FAIL sweep',size,json.dumps(bad[:4],ensure_ascii=False),flush=True)
   if args.controls:
    enter(pg);set_date(pg,'2024-11-15')
    for label in ['Play','Pause','Replay','Pause']:
     btn=pg.locator('.story.st-2 button[data-act="'+label.lower()+'"]')
     try:
      btn.scroll_into_view_if_needed()
      if mobile:btn.tap(timeout=5000)
      else:btn.click(timeout=5000)
      pg.wait_for_timeout(700 if label!='Pause' else 200)
      d=record(pg,size,label.lower())
      if label=='Pause':
       first=pg.locator('#st-range').input_value();pg.wait_for_timeout(250)
       if first!=pg.locator('#st-range').input_value():raise RuntimeError('Pause did not stop playback')
      if label=='Replay' and float(pg.locator('#st-range').input_value())>15:raise RuntimeError('Replay did not return to start')
      if args.mode=='reduced' and label=='Replay' and float(pg.locator('#st-range').input_value())!=0:raise RuntimeError('Reduced-motion replay animated')
     except Exception as e:
      failures+=1;print('FAIL control',size,label,str(e)[:250],flush=True)
      results.append({'size':size,'mode':args.mode,'stage':label,'errors':[str(e)[:500]]})
     enter(pg)
   if page_errors:
    failures+=1;print('FAIL page errors',size,page_errors,flush=True)
    results.append({'size':size,'mode':args.mode,'stage':'javascript','errors':page_errors})
   print(size,args.mode,'canvas heights',heights,'checks',len(results)-start,'failures',failures-before,flush=True)
   ctx.close()
   (out/'results.json').write_text(json.dumps(results,indent=2,ensure_ascii=False))
  br.close()
 if server:server.shutdown()
 raise SystemExit(1 if failures else 0)

if __name__=='__main__':main()
