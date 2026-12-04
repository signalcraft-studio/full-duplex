/* Full Duplex live satellite globe: real positions of broadband and phone-network satellites.
   Used on /launches/flight/ (newest launches) and at the top of /satellites/ (same code; the extra controls
   below switch on only when their elements are in the page):
     #gl-layer  "Newest launches" / "Phone-capable fleets" (data/gp-fleets.json, fetched only when chosen) /
                "Everything in orbit" (data/gp-orbit.json plus the fleets, about 12,800 satellites: loaded only when chosen and
                propagated in a Web Worker, assets/globe-worker.js, about every 1.5 s; phone-capable ones in a colour of their own)
     #gl-me     "What's over me right now": opt-in browser location (or a place from a list), never stored or sent. Look angles
                (satellite.js) for every satellite above the horizon, and a countdown to the next phone-capable one above 25°
     #gl-nets   network filter buttons (aria-pressed), toggle each network's dots
     #gl-card   tap or click a dot (or use "Next satellite") for its name, network, height, speed and launch date
   Orbits: data/gp-recent.json and data/gp-fleets.json (CelesTrak GP data, cached by scripts/fetch_gp.py; browsers never call CelesTrak).
   Propagation: satellite.js (SGP4, MIT), loaded only when the globe scrolls into view. All dots are drawn on one canvas in
   batched paths (one per colour), never DOM nodes. Pauses off-screen; under prefers-reduced-motion it draws still frames
   (refreshed every 15 s) with no spinning. */
(function(){
  var sec=document.querySelector('section.flg'), box=document.getElementById('glview'); if(!sec||!box) return;
  var base=sec.getAttribute('data-base')||'', R=Math.PI/180, RE=6371;
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var COL={starlink:'#00cfff','amazon-leo':'#f5c26b',ast:'#ff9a3c',globalstar:'#b58cff',lynk:'#6ee79a',oneweb:'#e8eef7',qianfan:'#ff6b8b',guowang:'#ff8f6b'};
  var MON='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  var started=false, ready=false, visible=false, running=false, cv, ctx, dpr=Math.min(2,window.devicePixelRatio||1), W=0, r=0, cx=0;
  var land=null, landV=null, G=null, F=null, sats=[], recent=[], fleet=null, sel=null, launch=null, lam=0, phi=0.4, drag=null, last=0, x=1,
      simBase=Date.now(), perfBase=performance.now(), lastSum=0, layer='recent', hide={}, picked=null, nextIdx=0, slow=0, propAt=0, propFor=null;
  function $(id){ return document.getElementById(id); }
  var elLayer=$('gl-layer'), elNets=$('gl-nets'), elCard=$('gl-card'), elLive=$('gl-live'), elNext=$('gl-next'), elMe=$('gl-me');
  var wk=null, ALL=null, wkBusy=false, wkT=0, wkWait=null, me=null, meOver=null, meNext=null, meTick=null, tween=null,
      perf=/glperf/.test(location.search)?(window.FDGlobePerf={frames:0,ms:0,max:0,pos:0}):null;
  function simNow(){ return new Date(simBase+(performance.now()-perfBase)*x); }
  function vec(lat,lon){ var c=Math.cos(lat); return [c*Math.cos(lon),c*Math.sin(lon),Math.sin(lat)]; }
  function proj(v,h){ var a=v[0]*Math.cos(lam)-v[1]*Math.sin(lam), b=v[1]*Math.cos(lam)+v[0]*Math.sin(lam);
    var X=b*h, Y=(Math.cos(phi)*v[2]-Math.sin(phi)*a)*h, Z=(Math.sin(phi)*v[2]+Math.cos(phi)*a)*h; return [cx+r*X, cx-r*Y, Z, X*X+Y*Y]; }
  function resize(){ var b=box.clientWidth; W=Math.round(b*1.28); cv.width=W*dpr; cv.height=W*dpr; cx=W/2; r=b/2-3; }
  function fmtDate(s){ if(!s) return 'date unknown'; var p=s.split('-'); return (+p[2])+' '+MON[+p[1]-1]+' '+p[0]; }
  function num(n){ return Math.round(n).toLocaleString('en-GB'); }
  function pos(s,d,gm){ var p=satellite.propagate(s.rec,d); if(!p||!p.position||isNaN(p.position.x)) return null;
    var e=satellite.eciToEcf(p.position,gm), n=Math.sqrt(e.x*e.x+e.y*e.y+e.z*e.z); return {u:[e.x/n,e.y/n,e.z/n],h:n/RE,eci:p.position,v:p.velocity}; }
  function shown(s){ return !hide[s.k]; }
  function render(){
    if(!ctx) return; var t0=performance.now(), d=simNow(), gm=satellite.gstime(d);
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,W,W);
    if(landV){ var ds=Math.max(1.2,r/120), B={};
      // land and sea dots, batched into one path per colour and brightness step
      for(var i=0;i<landV.length;i++){ var L=landV[i], q=proj(L.v,1); if(q[2]<=0.02) continue;
        var key=L.c+'|'+Math.min(3,Math.floor(q[2]*4)); (B[key]||(B[key]=[])).push(q[0]-ds/2,q[1]-ds/2); }
      for(var key in B){ var a=B[key], c=key.split('|'); ctx.globalAlpha=0.18+0.42*((+c[1]+0.5)/4); ctx.fillStyle=c[0]; ctx.beginPath();
        for(var j=0;j<a.length;j+=2) ctx.rect(a[j],a[j+1],ds,ds); ctx.fill(); } }
    var hi=[], P={}, fresh=layer!=='all'&&(sats!==propFor||Math.abs(d-propAt)>900); if(fresh){ propFor=sats; propAt=d.getTime(); }
    if(layer==='all') drawAll(d); else {
    // SGP4 for every satellite only when simulated time has moved on by about a second (under a kilometre, less than a pixel);
    // in between, frames only re-project the last positions as the globe turns. Sped-up playback propagates every frame.
    for(var k=0;k<sats.length;k++){ var s=sats[k], Q=fresh?pos(s,d,gm):s.now; if(fresh) s.now=Q; s.q=null; if(!Q||!shown(s)) continue;
      if(sel&&s.g===sel){ hi.push(s); continue; }
      var q2=proj(Q.u,Q.h); if(q2[2]<0&&q2[3]<1) continue; s.q=q2;
      var pk=(COL[s.net]||'#e8eef7')+'|'+(q2[2]<0?0:1); (P[pk]||(P[pk]=[])).push(q2[0],q2[1]); }
    for(var pk2 in P){ var pa=P[pk2], pc=pk2.split('|'); ctx.globalAlpha=(pc[1]==='0'?0.25:0.6)*(sel?0.75:1); ctx.fillStyle=pc[0]; ctx.beginPath();
      for(var m=0;m<pa.length;m+=2){ ctx.moveTo(pa[m]+1.7,pa[m+1]); ctx.arc(pa[m],pa[m+1],1.7,0,7); } ctx.fill(); } }
    // highlighted launch and the picked satellite: short trails (last 8 minutes of flight) then bright dots
    if(picked&&picked.now&&shown(picked)&&hi.indexOf(picked)<0) hi.push(picked);
    hi.forEach(function(s){ trail(s,d,0.45,1.2,fresh); });
    hi.forEach(function(s){ var q4=proj(s.now.u,s.now.h); s.q=q4; if(q4[2]<0&&q4[3]<1){ s.q=null; return; } var c=COL[s.net]||'#fff';
      ctx.globalAlpha=q4[2]<0?0.35:0.3; ctx.fillStyle=c; ctx.beginPath(); ctx.arc(q4[0],q4[1],6,0,7); ctx.fill();
      ctx.globalAlpha=q4[2]<0?0.5:1; ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(q4[0],q4[1],2.4,0,7); ctx.fill(); });
    if(me) drawMe();
    if(picked&&picked.q){ var pq=picked.q; ctx.globalAlpha=1; ctx.strokeStyle='#fff'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.arc(pq[0],pq[1],10,0,7); ctx.stroke(); }
    ctx.globalAlpha=1;
    var now=performance.now(); if(now-lastSum>1000){ lastSum=now; summary(d); card(); }
    // phones that can't keep up: drop to about 15 frames a second
    slow=slow*0.9+(now-t0)*0.1; if(perf){ var ms=performance.now()-t0; perf.frames++; perf.ms+=ms; perf.max=Math.max(perf.max,ms); }
  }
  // ---- "Everything in orbit": positions come from the worker; frames only re-project them as the globe turns
  function drawAll(d){
    var t=d.getTime(); if(wk&&!wkBusy&&Math.abs(t-wkT)>(x>1?0:1500)) ask(t);
    var B={}, cl=Math.cos(lam), sl=Math.sin(lam), cp=Math.cos(phi), sp=Math.sin(phi);
    // same maths as proj(), inlined without allocating: about 12,800 points a frame
    for(var k=0;k<sats.length;k++){ var s=sats[k], Q=s.now; s.q=null; if(!Q||hide[s.k]) continue;
      var u=Q.u, h=Q.h, a=u[0]*cl-u[1]*sl, X=(u[1]*cl+u[0]*sl)*h, Y=(cp*u[2]-sp*a)*h, Z=(sp*u[2]+cp*a)*h, D=X*X+Y*Y;
      if(Z<0&&D<1) continue; var q=s.qa||(s.qa=[0,0,0,0]); q[0]=cx+r*X; q[1]=cx-r*Y; q[2]=Z; q[3]=D; s.q=q;
      var key=(s.phone?'p':'d')+'|'+(Z<0?'b':'f')+'|'+(COL[s.net]||'#e8eef7');
      (B[key]||(B[key]=[])).push(q[0],q[1]); }
    var f=picked||me?0.8:1, keys=Object.keys(B);
    // dish-only fleets first (smaller, dimmer), then phone-capable (larger, with a soft glow) so the 5% sit on top
    keys.sort();
    for(var i=0;i<keys.length;i++){ var parts=keys[i].split('|'), a=B[keys[i]], c=parts[2], phone=parts[0]==='p', back=parts[1]==='b';
      if(phone){ if(!back) dots(a,c,0.2*f,4.6,true); dots(a,c,(back?0.45:1)*f,2.2,true); }
      else dots(a,c,(back?0.2:0.48)*f,1.3,false); }
  }
  function dots(a,c,al,sz,round){ if(!a.length) return; ctx.globalAlpha=al; ctx.fillStyle=c; ctx.beginPath(); var m;
    if(round) for(m=0;m<a.length;m+=2){ ctx.moveTo(a[m]+sz,a[m+1]); ctx.arc(a[m],a[m+1],sz,0,7); }
    else for(m=0;m<a.length;m+=2) ctx.rect(a[m]-sz/2,a[m+1]-sz/2,sz,sz);
    ctx.fill(); }
  function ask(t){ wkBusy=true; wkT=t; wk.postMessage({cmd:'pos',t:t,obs:me}); }
  function onWorker(e){ var m=e.data;
    if(m.type==='meta'){ ALL=m.meta.map(function(a){ var n=m.nets[a[1]]; return {name:a[0],k:n.k,kl:n.l,net:n.net,phone:n.phone,ld:a[2],now:null}; });
      ALL.nets=m.nets; ALL.n=ALL.length; ALL.np=ALL.filter(function(s){ return s.phone; }).length; var w=wkWait; wkWait=null; if(w) w(); return; }
    if(m.type==='error'){ wkWait=null; say('Sorry, the satellite data didn’t load. Try refreshing the page.'); return; }
    if(m.type==='pos'){ wkBusy=false; if(perf) perf.pos++; var b=m.buf;
      for(var i=0;i<ALL.length;i++){ var j=i*5; ALL[i].now=b[j+3]>0?{u:[b[j],b[j+1],b[j+2]],h:b[j+3],kms:b[j+4]}:null; }
      if(m.over&&me) { meOver=m.over; meShow(); }
      if(!running&&layer==='all') render(); if(picked) card(); return; }
    if(m.type==='next'&&me){ meNext=m.at?m:{at:null}; meShow(true); }
  }
  function loadAll(done){ if(ALL) return done(); wkWait=done; if(wk) return;
    say('Loading every broadband satellite in orbit…');
    try{ wk=new Worker(base+'assets/globe-worker.js?v='+(sec.getAttribute('data-wv')||'0')); }catch(e){ say('Sorry, this browser can’t show every satellite.'); return; }
    wk.onmessage=onWorker; wk.postMessage({cmd:'init',base:new URL(base||'./',location.href).href}); }
  function trail(s,d,a,w,fresh){ if(!s.rec) return; ctx.beginPath(); var pen=false;
    if(fresh||!s.tr){ s.tr=[]; for(var i=16;i>=1;i--){ var t=new Date(d.getTime()-i*30000); s.tr.push(pos(s,t,satellite.gstime(t))); } }
    for(var j=16;j>=0;j--){ var P2=j?s.tr[16-j]:s.now; if(!P2) continue;
      var q3=proj(P2.u,P2.h); if(q3[2]<0&&q3[3]<1){ pen=false; continue; } pen?ctx.lineTo(q3[0],q3[1]):ctx.moveTo(q3[0],q3[1]); pen=true; }
    ctx.globalAlpha=a; ctx.strokeStyle=COL[s.net]||'#fff'; ctx.lineWidth=w; ctx.stroke(); }
  function summary(d){
    var el=$('gl-sum'), g=layer==='recent'&&G&&G.groups.filter(function(g){return g.id===sel;})[0];
    $('gl-time').textContent='Positions for '+d.toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'})+(x>1?' (sped up ×'+x+')':'');
    if(!g){ el.textContent=''; return; }
    var hs=[], ang=[], n0=null, r0=null;
    sats.forEach(function(s){ if(s.g!==sel||!s.now) return; hs.push((s.now.h-1)*RE);
      var p=s.now.eci, v=s.now.v; if(!n0){ n0=[p.y*v.z-p.z*v.y,p.z*v.x-p.x*v.z,p.x*v.y-p.y*v.x]; var nn=Math.hypot(n0[0],n0[1],n0[2]); n0=n0.map(function(a){return a/nn;}); r0=[p.x,p.y,p.z]; }
      var t1=[n0[1]*r0[2]-n0[2]*r0[1],n0[2]*r0[0]-n0[0]*r0[2],n0[0]*r0[1]-n0[1]*r0[0]];
      var a=Math.atan2(t1[0]*p.x+t1[1]*p.y+t1[2]*p.z, r0[0]*p.x+r0[1]*p.y+r0[2]*p.z)/R; ang.push((a+360)%360); });
    if(!hs.length){ el.textContent=''; return; }
    ang.sort(function(a,b){return a-b;}); var gap=360-ang[ang.length-1]+ang[0]; for(var i=1;i<ang.length;i++) gap=Math.max(gap,ang[i]-ang[i-1]);
    var spread=Math.round(360-gap), days=Math.max(0,Math.round((d-Date.parse(g.launch_date+'T12:00:00Z'))/864e5));
    el.innerHTML=''; var b=document.createElement('strong'); b.textContent=g.label+' · '+g.n+' satellites'; el.appendChild(b);
    el.appendChild(document.createTextNode(' launched '+fmtDate(g.launch_date)+(days?' ('+days+' days ago)':'')+' · international designator '+g.id+'. Now '+Math.round(Math.min.apply(0,hs))+'–'+Math.round(Math.max.apply(0,hs))+' km up, spread over about '+spread+'° of their orbit (a full ring is 360°).'+(g.phone?' These can connect to ordinary phones.':' Broadband satellites: they serve dishes, not phones.')));
  }
  function chips(){
    var box2=$('gl-chips'); box2.innerHTML='';
    G.groups.forEach(function(g){ var b=document.createElement('button'); b.type='button'; b.className='chip'; b.setAttribute('aria-pressed',g.id===sel);
      b.innerHTML='<i style="background:'+(COL[g.net]||'#fff')+'"></i>'; b.appendChild(document.createTextNode(g.label.replace(/ \(.*\)$/,'')+' · '+fmtDate(g.launch_date).replace(/ \d{4}$/,'')+' ('+g.n+')'));
      b.addEventListener('click',function(){ pick(g.id,true); }); box2.appendChild(b); });
  }
  function aimAt(s){ s=s||sats.filter(function(s){return s.g===sel&&s.now;})[0]; if(!s||!s.now) return; var u=s.now.u;
    lam=-Math.atan2(u[1],u[0])+0.5; phi=Math.max(-0.9,Math.min(0.9,Math.asin(u[2]))); }
  function pick(id,aim){ sel=id; [].forEach.call($('gl-chips').children,function(b,i){ b.setAttribute('aria-pressed',G.groups[i].id===id); });
    lastSum=-1e9; render(); if(aim){ aimAt(); render(); } }
  function match(){
    var el=$('gl-sel'); if(!el) return null; if(!launch){ el.textContent=''; return null; }
    var day=launch.n.slice(0,10), past=Date.parse(launch.n)<Date.now(), m=null;
    if(G) G.groups.forEach(function(g){ if(!m&&g.net===launch.net&&g.launch_date===day) m=g; });
    if(m){ el.textContent=launch.m+': '+m.n+' satellites from this launch are in the tracking data. They’re highlighted on the globe.'; return m.id; }
    if(!past) el.textContent=launch.m+' hasn’t launched yet (planned '+launch.w+'). '+(launch.net?'Its satellites will appear here once they’re tracked and published, usually within a few days of launch. Until then, here are the newest satellites already up.':'It isn’t carrying broadband or phone satellites, so the globe shows the newest ones that are.');
    else el.textContent=launch.m+' has launched, but its satellites aren’t in the published tracking data yet. They usually appear within a few days.';
    return null;
  }
  function chooseDefault(){ var id=match(); if(id) return id; var g=null;
    if(launch&&launch.net) G.groups.forEach(function(x){ if(!g&&x.net===launch.net) g=x; });
    if(!g) G.groups.forEach(function(x){ if(!g&&x.net==='starlink') g=x; });
    return (g||G.groups[0]).id; }
  // ---- network filters (Satellites page)
  function nets(){
    if(!elNets) return; elNets.innerHTML=''; var seen={}, list=[];
    sats.forEach(function(s){ if(!seen[s.k]){ seen[s.k]={k:s.k,l:s.kl,net:s.net,phone:s.phone,n:0}; list.push(seen[s.k]); } seen[s.k].n++; });
    list.forEach(function(o){ var b=document.createElement('button'); b.type='button'; b.className='chip'; b.setAttribute('aria-pressed',!hide[o.k]);
      var c=COL[o.net]||'#fff'; b.innerHTML='<i class="'+(o.phone?'is-glow':'is-dim')+'" style="background:'+c+(o.phone?';box-shadow:0 0 7px 1px '+c:'')+'"></i>';
      b.appendChild(document.createTextNode(o.l+' ('+num(o.n)+')'));
      b.addEventListener('click',function(){ hide[o.k]=!hide[o.k]; b.setAttribute('aria-pressed',!hide[o.k]);
        if(picked&&hide[picked.k]) unpick(); say((hide[o.k]?'Hiding ':'Showing ')+o.l+' satellites.'); if(!running) render(); });
      elNets.appendChild(b); });
  }
  // ---- layers (Satellites page)
  function mk(o,extra){ try{ var s={name:o.OBJECT_NAME,rec:satellite.json2satrec(o)}; for(var k in extra) s[k]=extra[k]; return s; }catch(e){ return null; } }
  function setLayer(l){
    if(l===layer&&sats.length) return;
    if(l==='fleets'&&!fleet){ say('Loading the phone-capable fleets…');
      return fetch(base+'data/gp-fleets.json').then(function(r){ return r.json(); }).then(function(j){ F=j; fleet=[];
        j.fleets.forEach(function(f){ f.objects.forEach(function(o){ var s=mk(o,{g:f.id,net:f.net,k:f.id,kl:f.label,phone:true,ld:o.LAUNCH_DATE}); if(s) fleet.push(s); }); });
        setLayer('fleets'); }).catch(function(){ say('Sorry, the fleet data didn’t load. Try refreshing the page.'); }); }
    if(l==='all'&&!ALL) return loadAll(function(){ setLayer('all'); });
    layer=l; hide={}; unpick(true); sats=l==='fleets'?fleet:l==='all'?ALL:recent; if(l==='all'&&wk&&!wkBusy) ask(simNow().getTime());
    if(me&&l!=='all') meStop(true);
    if(elLayer) [].forEach.call(elLayer.querySelectorAll('button'),function(b){ b.setAttribute('aria-pressed',b.getAttribute('data-layer')===l); });
    [].forEach.call(sec.querySelectorAll('[data-for-layer]'),function(e){ e.hidden=e.getAttribute('data-for-layer')!==l; });
    sel=l==='recent'?chooseDefault():null; if(l==='recent'){ [].forEach.call($('gl-chips').children,function(b,i){ b.setAttribute('aria-pressed',G.groups[i].id===sel); }); }
    nets(); lastSum=-1e9;
    render(); if(l==='recent'){ aimAt(); render(); }
    if(ready&&started) say(l==='fleets'?'Showing '+num(fleet.length)+' phone-capable satellites from CelesTrak’s published orbits.':l==='all'?'Showing '+num(ALL.n)+' satellites in orbit. '+num(ALL.np)+' of them can talk to a phone, shown as larger, glowing dots in each fleet’s colour.':'Showing satellites from the newest broadband and phone-network launches.');
  }
  // ---- picking a dot (Satellites page)
  function say(t){ if(elLive){ elLive.textContent=''; setTimeout(function(){ elLive.textContent=t; },30); } }
  function label(s){ return s.kl||s.net; }
  function phoneOf(s){ return s.phone||/\[DTC\]/.test(s.name); }
  function nice(s){ return s.name.replace(/ \[DTC\]$/,'').replace(/^BLUEWALKER-3$/,'BlueWalker 3 (test satellite)'); }
  function card(){
    if(!elCard||!picked||!picked.now) return; var s=picked;
    var v=s.now.v, kms=s.now.kms!=null?s.now.kms:Math.sqrt(v.x*v.x+v.y*v.y+v.z*v.z), h=(s.now.h-1)*RE;
    elCard.querySelector('.glc-n').textContent=nice(s);
    elCard.querySelector('.glc-net').textContent=label(s)+(s.net==='starlink'&&/\[DTC\]/.test(s.name)?' · Direct to Cell':'');
    elCard.querySelector('.glc-h').textContent=num(h)+' km';
    elCard.querySelector('.glc-v').textContent=num(kms*3600)+' km/h ('+kms.toFixed(1)+' km/s)';
    elCard.querySelector('.glc-d').textContent=/^\d{4}-\d{3}/.test(s.ld||'')?'In '+s.ld.slice(0,4)+' (launch '+s.ld.slice(0,8)+')':fmtDate(s.ld);
    elCard.querySelector('.glc-p').textContent=phoneOf(s)?'Phones: it can connect to ordinary phones':'Dishes: it serves broadband dishes, not phones';
    elCard.querySelector('.glc-p').className='glc-p '+(phoneOf(s)?'is-phone':'is-dish');
  }
  function choose(s,focus){
    if(!elCard||!s.now) return; picked=s; elCard.hidden=false; lastSum=-1e9; if(!running) render(); card();
    say('Selected '+nice(s)+', '+label(s)+', '+num((s.now.h-1)*RE)+' km up. '+(phoneOf(s)?'It can connect to ordinary phones.':'It serves dishes, not phones.'));
    if(focus) elCard.focus();
  }
  function unpick(quiet){ picked=null; if(elCard) elCard.hidden=true; if(!quiet&&!running&&ctx) render(); }
  function hit(e){ var b=cv.getBoundingClientRect(), sx=(e.clientX-b.left)*W/b.width, sy=(e.clientY-b.top)*W/b.height, best=null, bd=(e.pointerType==='touch'?22:14);
    bd*=bd; sats.forEach(function(s){ if(!s.q||!shown(s)||s.q[2]<0) return; var dx=s.q[0]-sx, dy=s.q[1]-sy, dd=dx*dx+dy*dy; if(dd<bd){ bd=dd; best=s; } }); return best; }
  function next(){ // keyboard and screen reader route to the same card: front-facing satellites, nearest the centre first
    var vis=sats.filter(function(s){ return s.q&&shown(s)&&s.q[2]>0; }).sort(function(a,b){ return a.q[3]-b.q[3]; });
    if(!vis.length){ say('No satellites are facing you right now. Spin the globe or show more networks.'); return; }
    nextIdx=picked?(vis.indexOf(picked)+1)%vis.length:0; choose(vis[nextIdx],false); }
  // ---- "What's over me right now" (Satellites page). Opt-in only; the position never leaves the browser.
  var COMP='N NE E SE S SW W NW'.split(' ');
  function meSay(t){ var el=$('gl-me-st'); if(el) el.textContent=t; }
  function drawMe(){ var q=proj(vec(me.lat*R,me.lon*R),1); if(q[2]<=0) return;
    var near=meOver&&layer==='all'?meOver.near:[]; ctx.lineWidth=1; ctx.strokeStyle='#fff';
    near.forEach(function(a){ var s=sats[a[0]]; if(!s||!s.q||s.q[2]<0) return; ctx.globalAlpha=0.55; ctx.beginPath(); ctx.moveTo(q[0],q[1]); ctx.lineTo(s.q[0],s.q[1]); ctx.stroke();
      ctx.globalAlpha=1; ctx.beginPath(); ctx.arc(s.q[0],s.q[1],4.5,0,7); ctx.stroke(); });
    var ns=meNext&&meNext.i!=null&&sats[meNext.i]; if(ns&&ns.q&&ns.q[2]>=0){ ctx.globalAlpha=1; ctx.strokeStyle=COL[ns.net]||'#fff'; ctx.lineWidth=1.5; ctx.beginPath(); ctx.arc(ns.q[0],ns.q[1],7,0,7); ctx.stroke(); }
    ctx.globalAlpha=0.35; ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(q[0],q[1],9,0,7); ctx.fill();
    ctx.globalAlpha=1; ctx.fillStyle='#ff4d6d'; ctx.strokeStyle='#fff'; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(q[0],q[1],4.5,0,7); ctx.fill(); ctx.stroke(); }
  function dur(ms){ var s=Math.max(0,Math.round(ms/1000)), h=Math.floor(s/3600), m=Math.floor(s%3600/60); s%=60;
    return h?h+' h '+m+' min':m?m+' min '+s+' s':s+' s'; }
  function clock(ms){ return new Date(ms).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZoneName:'short'}); }
  function meShow(fresh){
    if(!me||!elMe) return; var o=meOver, out=$('gl-me-out'); out.hidden=false;
    if(o){ $('gl-me-sum').innerHTML=''; var b=document.createElement('strong'); b.textContent=num(o.n)+' satellites';
      $('gl-me-sum').append('Above '+me.label+' right now: ',b,', '+num(o.phone)+' of them can talk to a phone.'+(o.phone25?' '+(o.phone25===1?'One of the phone-capable ones is':num(o.phone25)+' of the phone-capable ones are')+' more than 25° up.':''));
      var ol=$('gl-me-list'); ol.innerHTML='';
      o.near.forEach(function(a){ var s=sats[a[0]]; if(!s) return; var li=document.createElement('li'), n=document.createElement('b'); n.textContent=nice(s); li.appendChild(n);
        li.appendChild(document.createTextNode(' · '+s.kl+' · '+Math.round(a[1])+'° up, to the '+COMP[Math.round(a[2]/45)%8]+' · '+num(a[3])+' km away'));
        if(s.phone){ var t=document.createElement('span'); t.className='gl-tag'; t.textContent='phone'; li.appendChild(t); } ol.appendChild(li); });
      if(!me.said){ me.said=true; say('Above '+me.label+' right now: '+num(o.n)+' satellites, '+num(o.phone)+' of them can talk to a phone.'+(meNext?'':' Working out when the next phone-capable one rises.')); } }
    meCount(fresh);
  }
  function meCount(fresh){
    var el=$('gl-me-cd'), nn=$('gl-me-nn'); if(!el||!me) return;
    if(!meNext){ el.textContent='working it out…'; nn.textContent=''; return; }
    if(!meNext.at){ el.textContent='none in the next 6 hours'; nn.textContent=''; return; }
    var left=meNext.at-Date.now(), s=sats[meNext.i];
    if(left<=0){ say((s?nice(s):'A phone-capable satellite')+' is now more than 25° above '+me.label+'.'); var from=Date.now()+1000; meNext=null; meCount(); wk.postMessage({cmd:'next',t:from,obs:me,minEl:25}); return; }
    el.textContent='in '+dur(left);
    nn.textContent=s?nice(s)+' ('+s.kl+'), at '+clock(meNext.at)+', climbing to about '+Math.round(meNext.peak)+'°.':'';
    if(fresh) say('Next phone-capable satellite above 25° over '+me.label+': '+(s?nice(s)+', ':'')+'in '+dur(left)+'.');
  }
  function aimMe(){ var l1=-me.lon*R, p1=Math.max(-1.1,Math.min(1.1,me.lat*R)), d=((l1-lam)%(2*Math.PI)+3*Math.PI)%(2*Math.PI)-Math.PI;
    if(reduce||!running){ lam=lam+d; phi=p1; tween=null; render(); } else tween={l0:lam,p0:phi,l1:lam+d,p1:p1,t0:performance.now()}; }
  function setMe(lat,lon,lab){
    me={lat:lat,lon:lon,label:lab}; meOver=null; meNext=null; unpick(true);
    // real time only: the countdown is about now
    if(x!==1){ var rt=sec.querySelector('.gl-speed .chip[data-x="1"]'); if(rt) rt.click(); }
    $('gl-me-x').hidden=false; meSay(''); $('gl-me-out').hidden=false; meCount();
    loadAll(function(){ if(layer!=='all') setLayer('all'); if(!me) return; aimMe(); wkBusy=false; ask(simNow().getTime()); wk.postMessage({cmd:'next',t:Date.now(),obs:me,minEl:25}); });
    clearInterval(meTick); meTick=setInterval(function(){ if(me&&!document.hidden) meCount(); },1000);
  }
  function meStop(quiet){ me=null; meOver=null; meNext=null; clearInterval(meTick); if(!elMe) return; $('gl-me-out').hidden=true; $('gl-me-x').hidden=true;
    $('gl-me-place').value=''; if(!quiet){ say('Stopped showing what’s over you.'); $('gl-me-go').focus(); } if(!running&&ctx) render(); }
  if(elMe){
    $('gl-me-go').addEventListener('click',function(){ if(!ready){ meSay('The globe is still loading. Try again in a moment.'); return; }
      if(!navigator.geolocation){ meSay('This browser can’t share a location. Pick a place from the list instead.'); $('gl-me-place').focus(); return; }
      meSay('Asking your browser for your location…');
      navigator.geolocation.getCurrentPosition(function(p){ setMe(p.coords.latitude,p.coords.longitude,'you'); },
        function(){ meSay('Your location wasn’t shared, so nothing was used. Pick a place from the list instead.'); $('gl-me-place').focus(); },
        {enableHighAccuracy:false,timeout:15000,maximumAge:600000}); });
    $('gl-me-place').addEventListener('change',function(e){ var o=e.target.selectedOptions[0]; if(!ready||!o||!o.value) return;
      setMe(+o.getAttribute('data-lat'),+o.getAttribute('data-lon'),o.textContent); });
    $('gl-me-x').addEventListener('click',function(){ meStop(); });
  }
  function frame(t){ if(!running) return; requestAnimationFrame(frame); var gap=slow>18||layer==='all'?66:40; if(t-last<gap) return; var dt=last?Math.min(100,t-last):40; last=t;
    if(tween){ var k=Math.min(1,(t-tween.t0)/1200), e=k<0.5?2*k*k:1-Math.pow(-2*k+2,2)/2; lam=tween.l0+(tween.l1-tween.l0)*e; phi=tween.p0+(tween.p1-tween.p0)*e; if(k>=1) tween=null; }
    else if(!drag&&!me) lam+=dt*0.00005; render(); }
  function play(){ if(reduce||running||!visible||document.hidden||!ready) return; running=true; last=0; requestAnimationFrame(frame); }
  function pause(){ running=false; }
  function load(src){ return new Promise(function(ok,no){ if(window.satellite) return ok(); var s=document.createElement('script'); s.src=src; s.onload=ok; s.onerror=no; document.head.appendChild(s); }); }
  function start(){
    if(started) return; started=true;
    cv=document.createElement('canvas'); cv.setAttribute('aria-hidden','true'); box.appendChild(cv); ctx=cv.getContext('2d'); resize();
    Promise.all([load(base+'assets/vendor/satellite.min.js'), fetch(base+'data/gp-recent.json').then(function(r){return r.json();}),
                 fetch(base+'assets/globe-dots.json').then(function(r){return r.json();}).catch(function(){return null;})]).then(function(a){
      G=a[1]; land=a[2];
      if(land){ landV=[]; var p=land.p; for(var i=0;i<p.length;i+=3) landV.push({v:vec(p[i]/10*R,p[i+1]/10*R),c:p[i+2]===3?'#2f7d5a':p[i+2]===2?'#6b5a35':'#2d4468'}); }
      G.groups.forEach(function(g){ g.objects.forEach(function(o){ var s=mk(o,{g:g.id,net:g.net,k:g.net,kl:g.label.replace(/ \(.*\)$/,''),phone:g.phone,ld:g.launch_date}); if(s) recent.push(s); }); });
      sats=recent; ready=true; box.classList.add('ready'); chips(); nets(); pick(chooseDefault(),true); play();
      if(reduce) setInterval(function(){ if(visible&&!document.hidden){ lastSum=-1e9; render(); } },15000);
    }).catch(function(){ var el=$('gl-sel')||elLive; if(el) el.textContent='Sorry, the satellite data didn’t load. Try refreshing the page.'; });
    addEventListener('resize',function(){ resize(); render(); });
    cv.addEventListener('pointerdown',function(e){ drag={x:e.clientX,y:e.clientY,l:lam,p:phi,moved:false}; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove',function(e){ if(!drag) return; if(Math.abs(e.clientX-drag.x)+Math.abs(e.clientY-drag.y)>6) drag.moved=true;
      lam=drag.l+(e.clientX-drag.x)*0.006; phi=Math.max(-1.1,Math.min(1.1,drag.p+(e.clientY-drag.y)*0.006)); if(!running) render(); });
    cv.addEventListener('pointerup',function(e){ var d0=drag; drag=null; if(elCard&&d0&&!d0.moved&&ready){ var s=hit(e); if(s) choose(s,false); else if(picked) unpick(); } });
    cv.addEventListener('pointercancel',function(){ drag=null; });
  }
  [].forEach.call(sec.querySelectorAll('.gl-speed .chip'),function(b){
    if(reduce){ b.parentNode.hidden=true; return; }
    b.addEventListener('click',function(){ simBase=simNow().getTime(); perfBase=performance.now(); x=+b.getAttribute('data-x');
      [].forEach.call(b.parentNode.children,function(c){ c.setAttribute("aria-pressed",c===b); }); lastSum=-1e9; }); });
  if(elLayer) [].forEach.call(elLayer.querySelectorAll('button'),function(b){ b.addEventListener('click',function(){ if(ready) setLayer(b.getAttribute('data-layer')); }); });
  if(elNext) elNext.addEventListener('click',function(){ if(ready) next(); });
  if(elCard){ var xb=elCard.querySelector('.glc-x'); if(xb) xb.addEventListener('click',function(){ unpick(); say('Selection cleared.'); if(elNext) elNext.focus(); });
    elCard.addEventListener('keydown',function(e){ if(e.key==='Escape'){ unpick(); say('Selection cleared.'); if(elNext) elNext.focus(); } }); }
  document.addEventListener('fd:flight',function(e){ launch=e.detail; if(ready&&layer==='recent'){ pick(chooseDefault(),true); } else match(); });
  if('IntersectionObserver' in window){
    new IntersectionObserver(function(es){ visible=es[0].isIntersecting; if(visible){ if(!started) (window.requestIdleCallback||setTimeout)(start,{timeout:1200}); else play(); } else pause(); },{rootMargin:'200px',threshold:0}).observe(box);
  } else { visible=true; start(); }
  document.addEventListener('visibilitychange',function(){ document.hidden?pause():play(); });
})();
