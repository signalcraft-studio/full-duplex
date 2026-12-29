/* Full Duplex flight view (/launches/flight/): a webcast-style infographic for an upcoming launch.
   Ascent profile (SVG), stage events, speed/altitude gauges and a mission clock against T-0 from data/launches.json.
   Event times come from the cited mission page or a clearly labelled generic profile (src/flight-profiles.json).
   Speed and altitude are interpolated estimates, never telemetry. Respects prefers-reduced-motion. */
(function(){
  var el=document.getElementById('fl-data'), svg=document.getElementById('fl-svg'); if(!el||!svg) return;
  var D; try{D=JSON.parse(el.textContent);}catch(e){return;}
  var $=function(id){return document.getElementById(id);};
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var NS='http://www.w3.org/2000/svg', L=null, P=null, TEND=0, MAXA=1, K=20, mode='live', offscreen=false, pausedAt=0, rT0=0, rStart=0, raf=0, tick=0, lastIdx=-2;
  var X0=70, X1=975, Y0=290, Y1=40, VW=1000, SHORT={maxq:'MAX-Q',meco:'MECO',sep:'STAGE SEP',ses:'ENGINE START',fairing:'FAIRING',landing:'LANDING',seco:'ENGINE CUTOFF',deploy:'DEPLOY',liftoff:'LIFTOFF',other:''};
  var PRECISE={Second:1,Minute:1,Hour:1};
  function u(t){ return t<=0?0:Math.min(1,Math.log(1+t/K)/Math.log(1+TEND/K)); }
  function tOf(v){ return K*(Math.exp(v*Math.log(1+TEND/K))-1); }
  function state(t){ var k=P.keypoints; if(t<=0) return [0,0]; if(t>=k[k.length-1][0]) return [k[k.length-1][1],k[k.length-1][2]];
    for(var i=1;i<k.length;i++) if(t<=k[i][0]){ var a=k[i-1], b=k[i], f=(t-a[0])/(b[0]-a[0]); return [a[1]+(b[1]-a[1])*f, a[2]+(b[2]-a[2])*f]; } }
  function xy(t){ var s=state(t); return [X0+(X1-X0)*u(t), Y0-(Y0-Y1)*Math.sqrt(s[0]/MAXA)]; }
  function mk(tag,attrs,parent,text){ var n=document.createElementNS(NS,tag); for(var a in attrs) n.setAttribute(a,attrs[a]); if(text!=null) n.textContent=text; (parent||svg).appendChild(n); return n; }
  function pad2(n){ return (n<10?'0':'')+n; }
  function hms(s){ s=Math.floor(Math.abs(s)); return Math.floor(s/3600)+':'+pad2(Math.floor(s%3600/60))+':'+pad2(s%60); }
  function clock(t){ var s=Math.floor(Math.abs(t)), d=Math.floor(s/86400); s%=86400;
    return (t<0?'T− ':'T+ ')+(d?d+'d ':'')+pad2(Math.floor(s/3600))+':'+pad2(Math.floor(s%3600/60))+':'+pad2(s%60); }
  var path, flown, dot, glow, nowLine, marks=[];
  var PLAIN={liftoff:'Liftoff',maxq:'Hardest push through the air',meco:'Main engines off',sep:'Stages separate',ses:'Upper stage engine starts',fairing:'Nose cone opens',landing:'Booster lands',seco:'Upper engine off',deploy:'Satellites released',other:''};
  var legend=[];
  function draw(){
    while(svg.firstChild) svg.removeChild(svg.firstChild); marks=[]; legend=[];
    var cw=svg.parentNode.clientWidth||1000, narrow=cw<640; VW=narrow?600:1000; X0=narrow?84:70; X1=VW-22; Y0=narrow?330:280; Y1=narrow?46:40;
    var H=Y0+46;
    svg.setAttribute('viewBox','0 0 '+VW+' '+H); svg.classList.toggle('narrow',narrow);
    var defs=mk('defs',{}), g=mk('radialGradient',{id:'flglow'},defs); mk('stop',{offset:'0','stop-color':'#fff'},g); mk('stop',{offset:'.35','stop-color':'#7dd3fc','stop-opacity':'.85'},g); mk('stop',{offset:'1','stop-color':'#38bdf8','stop-opacity':'0'},g);
    var lg=mk('linearGradient',{id:'flline',x1:'0',x2:'1',y1:'0',y2:'0'},defs); mk('stop',{offset:'0','stop-color':'#a855f7'},lg); mk('stop',{offset:'.55','stop-color':'#38bdf8'},lg); mk('stop',{offset:'1','stop-color':'#5ec8ff'},lg);
    var fl=mk('filter',{id:'flneon',x:'-10%',y:'-40%',width:'120%',height:'180%'},defs); mk('feGaussianBlur',{'stdDeviation':'5'},fl);
    var step=MAXA>300?100:50;
    for(var a=step;a<MAXA;a+=step){ var y=Y0-(Y0-Y1)*Math.sqrt(a/MAXA); mk('line',{x1:X0,x2:X1,y1:y,y2:y,class:'fl-grid'}); mk('text',{x:X0-8,y:y+4,class:'fl-ax','text-anchor':'end'},null,a+' km'); }
    mk('line',{x1:X0,x2:X1,y1:Y0,y2:Y0,class:'fl-ground'});
    [60,600,3600].forEach(function(t){ if(t<TEND*0.9){ var x=X0+(X1-X0)*u(t); mk('text',{x:x,y:Y0+32,class:'fl-ax','text-anchor':'middle'},null,'T+'+(t<3600?(t/60)+' min':'1 hr')); mk('line',{x1:x,x2:x,y1:Y0,y2:Y0+6,class:'fl-ground'}); } });
    mk('text',{x:X0,y:Y0+32,class:'fl-ax','text-anchor':'start'},null,'time');
    var d='', N=220; for(var i=0;i<=N;i++){ var p=xy(tOf(i/N)); d+=(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1); }
    mk('path',{d:d,class:'fl-glow',filter:'url(#flneon)'});
    path=mk('path',{d:d,class:'fl-plan'}); flown=mk('path',{d:'',class:'fl-flown'});
    var sep=null, land=null; P.events.forEach(function(e){ if(e[1]==='sep'&&sep==null) sep=e[0]; if(e[1]==='landing') land=e[0]; });
    if(P.booster==='landing'&&sep!=null&&land!=null){ var s0=xy(sep), lx=X0+(X1-X0)*u(land);
      mk('path',{d:'M'+s0[0]+' '+s0[1]+' Q'+((s0[0]+lx)/2)+' '+(s0[1]-30)+' '+lx+' '+Y0,class:'fl-boost'}); }
    // numbered markers on the curve; the plain-English names sit in the key below, so nothing overlaps
    var n=0, seen={}, placed=[];
    var R=narrow?11:12;
    P.events.forEach(function(e,i){ var t=e[0], k=e[1], p=(k==='landing')?[X0+(X1-X0)*u(t),Y0]:xy(t);
      n++; var dup=false;
      placed.push({t:t,k:k,e:e,ax:p[0],ay:p[1],x:p[0],y:p[1],dup:dup,n:n}); });
    // keep numbered markers apart: nudge a crowded marker off the line, joined back by a thin leader
    var gap=2*R+3;
    function hits(m,x,y){ for(var q=0;q<placed.length;q++){ var o=placed[q]; if(o===m||o.x==null) continue; if(Math.hypot(o.x-x,o.y-y)<gap) return true; } return false; }
    var fixed=[];
    placed.forEach(function(m){
      var ok=true; for(var q=0;q<fixed.length;q++){ if(Math.hypot(fixed[q].x-m.x,fixed[q].y-m.y)<gap) ok=false; }
      if(ok){ fixed.push(m); return; }
      var best=null;
      [26,40,54,68].forEach(function(d){ [[0,-1],[0,1],[-1,-0.6],[1,-0.6],[-1,0.6],[1,0.6],[-1,0],[1,0]].forEach(function(dir){
        if(best) return;
        var x=m.ax+dir[0]*d, y=m.ay+dir[1]*d;
        if(x-R<2||x+R>VW-2||y-R<2||y+R>H-2) return;
        var clear=true; fixed.forEach(function(o){ if(Math.hypot(o.x-x,o.y-y)<gap) clear=false; });
        placed.forEach(function(o){ if(o!==m&&fixed.indexOf(o)<0&&Math.hypot(o.ax-x,o.ay-y)<gap) clear=false; });
        if(clear) best=[x,y]; }); });
      if(best){ m.x=best[0]; m.y=best[1]; }
      fixed.push(m); });
    placed.forEach(function(m){
      if(m.x!==m.ax||m.y!==m.ay){ mk('line',{x1:m.ax,y1:m.ay,x2:m.x,y2:m.y,class:'fl-leader'}); mk('circle',{cx:m.ax,cy:m.ay,r:3,class:'fl-anchor'}); }
      var c=mk('circle',{cx:m.x,cy:m.y,r:R,class:'fl-ev k-'+m.k}); mk('title',{},c,(PLAIN[m.k]||m.e[2])+' · T+'+hms(m.t));
      var tx=mk('text',{x:m.x,y:m.y+(narrow?4.5:5),class:'fl-num','text-anchor':'middle'},null,String(m.dup?'':m.n));
      marks.push({t:m.t,c:c,txt:tx});
      if(!m.dup) legend.push({n:m.n,k:m.k,t:m.t,label:(m.k==='ses'&&m.e[2].indexOf('restart')>=0)?'Upper stage engine starts again':(PLAIN[m.k]||m.e[2]),orig:m.e[2]}); });
    nowLine=mk('line',{x1:X0,x2:X0,y1:Y1-20,y2:Y0,class:'fl-now'});
    glow=mk('circle',{cx:X0,cy:Y0,r:20,fill:'url(#flglow)'}); dot=mk('circle',{cx:X0,cy:Y0,r:5,class:'fl-dot'});
    var ol=$('fl-legend'); if(ol){ ol.innerHTML=''; legend.forEach(function(L){ var li=document.createElement('li'); li.setAttribute('data-t',L.t);
      li.innerHTML='<b></b><span></span><small></small>'; li.querySelector('b').textContent=L.n; li.querySelector('span').textContent=L.label; li.querySelector('small').textContent='T+'+hms(L.t); li.title=L.orig; ol.appendChild(li); }); }
  }
  function events(){
    var ol=$('fl-events'); ol.innerHTML='';
    P.events.forEach(function(e){ var li=document.createElement('li'); li.className='fe fe-'+e[1]; li.setAttribute('data-t',e[0]);
      li.innerHTML='<span class=fe-t>T+'+hms(e[0])+'</span><span class=fe-b><b></b> </span>'; li.querySelector('b').textContent=e[2]; li.querySelector('.fe-b').appendChild(document.createTextNode(e[3])); ol.appendChild(li); });
  }
  function esc(s){ var d=document.createElement('div'); d.textContent=s; return d.innerHTML; }
  function setLaunch(key,push){
    var l=null; for(var i=0;i<D.l.length;i++) if(D.l[i].s===key||D.l[i].id===key) l=D.l[i]; L=l||D.l[0]; P=D.p[L.p]||D.p.generic;
    TEND=Math.max(P.events[P.events.length-1][0],P.keypoints[P.keypoints.length-1][0])*1.04; MAXA=0; P.keypoints.forEach(function(k){MAXA=Math.max(MAXA,k[1]);}); MAXA*=1.12;
    $('fl-mission').textContent=L.m; $('fl-veh').textContent=L.r+' · '+L.loc+(L.st?' · '+L.st:'');
    $('fl-why').textContent=L.why; $('fl-pay').textContent=P.pay||''; $('fl-pay').hidden=!P.pay;
    var src=P.src?'Event times: <a href="'+esc(P.src.url)+'">'+esc(P.src.label)+'</a>, checked '+esc(P.src.checked)+'. ':'';
    $('fl-src').innerHTML=src+esc(P.basis||'')+' Speed and altitude between events are Full Duplex estimates.';
    var sel=$('fl-sel'); if(sel.value!==L.s) sel.value=L.s;
    [].forEach.call(document.querySelectorAll('.fl-quick .chip'),function(a){ a.getAttribute('data-l')===L.s?a.setAttribute('aria-current','true'):a.removeAttribute('aria-current'); });
    if(push&&history.replaceState) history.replaceState(null,'','?l='+encodeURIComponent(L.s));
    draw(); events(); lastIdx=-2; setMode('live');
    document.dispatchEvent(new CustomEvent('fd:flight',{detail:L}));
  }
  function liveT(){ return (Date.now()-Date.parse(L.n))/1000; }
  function render(t){
    var p=xy(Math.max(0,t)), s=state(Math.max(0,t));
    glow.setAttribute('cx',p[0]); glow.setAttribute('cy',p[1]); dot.setAttribute('cx',p[0]); dot.setAttribute('cy',p[1]);
    nowLine.setAttribute('x1',p[0]); nowLine.setAttribute('x2',p[0]);
    var d='', N=Math.max(2,Math.round(220*u(Math.max(0,t)))); if(t>0) for(var i=0;i<=N;i++){ var q=xy(tOf(u(t)*i/N)); d+=(i?'L':'M')+q[0].toFixed(1)+' '+q[1].toFixed(1); }
    flown.setAttribute('d',d);
    $('fl-spd').textContent=Math.round(s[1]).toLocaleString('en-GB'); $('fl-alt').textContent=(s[0]<10?s[0].toFixed(1):Math.round(s[0])).toLocaleString('en-GB');
    if($('fl-spd-bar')) $('fl-spd-bar').style.width=(Math.min(1,s[1]/30000)*100).toFixed(1)+'%';
    if($('fl-alt-bar')) $('fl-alt-bar').style.width=(Math.min(1,s[0]/MAXA)*100).toFixed(1)+'%';
    if(window.fdScene) window.fdScene(t,s);
    var imprecise=mode==='live'&&!PRECISE[L.pr];
    $('fl-clock').textContent=imprecise?'T− '+L.w.split(' · ')[0]:clock(t);
    var idx=-1; for(var i2=0;i2<P.events.length;i2++) if(t>=P.events[i2][0]) idx=i2;
    if(idx!==lastIdx){ var lis=$('fl-events').children;
      for(var j=0;j<lis.length;j++){ lis[j].classList.toggle('done',j<=idx); lis[j].classList.toggle('next',j===idx+1); }
      marks.forEach(function(m,j){ m.c.classList.toggle('done',j<=idx); });
      var lg=$('fl-legend'); if(lg){ var kk=0; for(var q2=0;q2<lg.children.length;q2++){ var lt=+lg.children[q2].getAttribute('data-t'); lg.children[q2].classList.toggle('done',t>=lt); lg.children[q2].classList.toggle('now',idx>=0&&Math.abs(lt-P.events[idx][0])<0.01); } }
      if(lastIdx!==-2&&idx>lastIdx&&idx>=0&&mode!=='scrub') $('fl-status').textContent=P.events[idx][2]+' (T+'+hms(P.events[idx][0])+', planned).';
      lastIdx=idx; }
    var nx=P.events[idx+1], nt=$('fl-next');
    if(imprecise) nt.textContent='Launch time not set yet. Try “Replay the flight”.';
    else if(t<0) nt.textContent='Planned liftoff '+L.w+(mode==='live'?'':' · replay');
    else if(nx) nt.textContent='Next: '+nx[2]+' in '+hms(nx[0]-t);
    else nt.textContent=mode==='live'?'Planned profile complete. See where satellites are now, below.':'Profile complete.';
    if(mode!=='scrub') $('fl-range').value=Math.round(u(Math.max(0,t))*1000);
  }
  function stop(){ cancelAnimationFrame(raf); clearInterval(tick); raf=0; tick=0; }
  var DUR=18000, PRE=2000;
  function setMode(m){
    stop(); mode=m;
    $('fl-live').setAttribute('aria-pressed',m==='live'); $('fl-replay').setAttribute('aria-pressed',m==='replay');
    $('fl-live').className='btn sm'+(m==='live'?'':' ghost'); $('fl-replay').className='btn sm'+(m==='replay'?'':' ghost');
    if(m==='live'){ render(liveT()); tick=setInterval(function(){ if(!document.hidden) render(liveT()); },250); }
    if(m==='replay'){ rStart=performance.now(); $('fl-status').textContent='Replaying the planned flight, sped up.'; lastIdx=-1;
      runReplay(); }
  }
  function runReplay(){ (function f(now){ if(offscreen||document.hidden){ pausedAt=now; raf=0; return; } var e=now-rStart, t; if(e<PRE) t=-10+10*e/PRE; else t=tOf(Math.min(1,(e-PRE)/DUR));
        render(t); if(e<PRE+DUR) raf=requestAnimationFrame(f); else { raf=0; $('fl-replay').textContent='Replay again'; } })(rStart); }
  $('fl-live').addEventListener('click',function(){ setMode('live'); $('fl-status').textContent='Live clock: counting to the planned launch time.'; });
  if(reduce){ $('fl-replay').hidden=true; }
  $('fl-replay').addEventListener('click',function(){ this.textContent='Replay the flight'; setMode('replay'); });
  $('fl-range').addEventListener('input',function(){ if(mode!=='scrub') setMode('scrub'); render(tOf(this.value/1000)); this.setAttribute('aria-valuetext','T+'+hms(tOf(this.value/1000))); });
  $('fl-sel').addEventListener('change',function(){ setLaunch(this.value,true); });
  [].forEach.call(document.querySelectorAll('.fl-quick .chip'),function(a){ a.addEventListener('click',function(e){ e.preventDefault(); setLaunch(a.getAttribute('data-l'),true); }); });
  document.addEventListener('visibilitychange',function(){ if(!document.hidden&&mode==='live') render(liveT()); if(!document.hidden&&mode==='replay'&&!raf&&pausedAt&&!offscreen){ rStart+=performance.now()-pausedAt; pausedAt=0; runReplay(); } });
  if(window.IntersectionObserver){ new IntersectionObserver(function(en){ var off=!en[0].isIntersecting; if(off===offscreen) return; offscreen=off;
    if(!off&&mode==='replay'&&!raf&&pausedAt&&!document.hidden){ rStart+=performance.now()-pausedAt; pausedAt=0; runReplay(); } }).observe($('fl-hud')); }
  var rw=0; addEventListener('resize',function(){ var w=svg.parentNode.clientWidth; if((w<640)!==(rw<640)){ rw=w; var v=$('fl-range').value; draw(); lastIdx=-2; render(mode==='live'?liveT():tOf(v/1000)); } rw=w; });

  var q=(location.search.match(/[?&]l=([^&#]+)/)||[])[1];
  setLaunch(q?decodeURIComponent(q):D.l[0].s,false);
  if(/[?&]replay/.test(location.search)&&!reduce) setMode('replay');
})();

/* "From launch to your phone" scene: the rocket's height follows the same planned altitude as the tiles. Illustration only, not live tracking. */
(function(){
  var fs=document.getElementById('fs'); if(!fs) return;
  var $=function(id){return document.getElementById(id);};
  var rocket=$('fs-rocket'), boost=$('fs-boost'), sat=$('fs-sat'), beam=$('fs-beam'), trail=$('fs-trail'), flame=$('fs-flame'), pad=$('fs-padglow'), phase=$('fs-phase');
  var f9=$('fs-veh-f9'), ss=$('fs-veh-ss'), title=$('fs-title'), desc=$('fs-desc'), steps=$('fs-steps');
  // path in plate coordinates (1736 x 1500): pad on the left of the platform, up the left side, to a spot just left of the hero satellite
  var P0=[470,975], C1=[250,640], C2=[440,250], P1=[790,190], SAT=[770,180];
  var SC=1.45;
  function bez(u){ var m=1-u; return [m*m*m*P0[0]+3*m*m*u*C1[0]+3*m*u*u*C2[0]+u*u*u*P1[0], m*m*m*P0[1]+3*m*m*u*C1[1]+3*m*u*u*C2[1]+u*u*u*P1[1]]; }
  function tang(u){ var m=1-u; return [3*m*m*(C1[0]-P0[0])+6*m*u*(C2[0]-C1[0])+3*u*u*(P1[0]-C2[0]), 3*m*m*(C1[1]-P0[1])+6*m*u*(C2[1]-C1[1])+3*u*u*(P1[1]-C2[1])]; }
  var D=null, L=null, PR=null;
  try{ D=JSON.parse($('fl-data').textContent); }catch(e){}
  function launch(){ if(!D) return; var sel=$('fl-sel'), key=sel?sel.value:''; L=D.l[0]; for(var i=0;i<D.l.length;i++) if(D.l[i].s===key) L=D.l[i]; PR=D.p[L.p]||D.p.generic;
    var phone=!!L.ph;
    title.textContent=phone?'From launch to your phone':'From launch to orbit';
    fs.setAttribute('data-phone',phone?'1':'0');
    var isSS=/starship/i.test(L.r||'');
    f9.setAttribute('opacity',isSS?'0':'1'); ss.setAttribute('opacity',isSS?'1':'0');
    if(steps){ var last=steps.querySelector('[data-step="deploy"] span'); if(last) last.textContent=phone?'Satellites released, signal to your phone':'Payload released in orbit'; }
    desc.textContent=phone?'Illustration of the planned flight, not live tracking. A rocket climbs from the glowing launch platform towards a satellite beside the Full Duplex globe. When the satellites are released, the satellite sends a signal down to the phone on the platform.'
      :'Illustration of the planned flight, not live tracking. A rocket climbs from the glowing launch platform towards orbit beside the Full Duplex globe, where the payload is released. This launch does not carry satellites that talk to phones.';
  }
  function evT(kind){ var r=null; if(!PR) return r; PR.events.forEach(function(e){ if(e[1]===kind&&r==null) r=e[0]; }); return r; }
  function altAt(t){ var k=PR.keypoints; if(t<=0) return 0; if(t>=k[k.length-1][0]) return k[k.length-1][1];
    for(var i=1;i<k.length;i++) if(t<=k[i][0]){ var a=k[i-1], b=k[i]; return a[1]+(b[1]-a[1])*(t-a[0])/(b[0]-a[0]); } return 0; }
  var N=60, pts=[]; for(var i=0;i<=N;i++) pts.push(bez(i/N));
  function trailTo(u){ var d='', n=u*N, k=Math.floor(n); for(var i=0;i<=k;i++) d+=(i?'L':'M')+pts[i][0].toFixed(1)+' '+pts[i][1].toFixed(1);
    if(k<N){ var q=bez(u); d+='L'+q[0].toFixed(1)+' '+q[1].toFixed(1); } return d; }
  function place(el,q,ang,sc){ el.setAttribute('transform','translate('+q[0].toFixed(1)+' '+q[1].toFixed(1)+') rotate('+ang.toFixed(1)+') scale('+sc+')'); }
  window.fdScene=function(t,s){
    if(!PR) launch();
    var dep=evT('deploy'); if(dep==null) dep=PR.keypoints[PR.keypoints.length-1][0];
    var sep=evT('sep'), land=evT('landing');
    var aTop=Math.max(1,altAt(dep)), alt=s[0];
    var f=t<=0?0:Math.max(0,Math.min(1,alt/aTop));
    var u=Math.pow(f,0.8);
    var q=bez(u), tg=tang(u), ang=t<=0?0:Math.atan2(tg[1],tg[0])*180/Math.PI+90;
    var released=t>=dep;
    place(rocket,q,ang,SC);
    rocket.setAttribute('opacity',released?'0':'1');
    flame.setAttribute('opacity',t>0&&!released?'1':'0');
    pad.setAttribute('opacity',t>0&&t<25?String(Math.max(0,1-t/25)):'0');
    if(t>0&&u>0.01){ trail.setAttribute('d',trailTo(released?1:u)); trail.setAttribute('opacity',released?'.45':'.9'); } else trail.setAttribute('opacity','0');
    if(sep!=null&&land!=null&&PR.booster==='landing'&&t>=sep&&t<land+60){ var b=Math.min(1,(t-sep)/Math.max(1,land-sep));
      var sb=bez(Math.pow(Math.max(0,Math.min(1,altAt(sep)/aTop)),0.8));
      var bx=sb[0]+(P0[0]-120-sb[0])*b-60*Math.sin(b*Math.PI), by=sb[1]+(P0[1]-sb[1])*b*b;
      place(boost,[bx,by],180*Math.min(1,b*2.5),1.2); boost.setAttribute('opacity',String(b>=1?0:0.9)); }
    else boost.setAttribute('opacity','0');
    if(released){ sat.setAttribute('transform','translate('+SAT[0]+' '+SAT[1]+') rotate(-12) scale(1.25)'); sat.setAttribute('opacity','1'); }
    else sat.setAttribute('opacity','0');
    var phone=fs.getAttribute('data-phone')==='1';
    beam.setAttribute('opacity',released&&phone?'1':'0');
    if(window.fdScene3D){ var links=linkRules(L);
      window.fdScene3D.setFlight({u:u,t:t,released:released,starship:/starship/i.test(L.r||''),links:links}); }
    var txt, st;
    if(t<=0){ txt='Waiting on the pad'; st=0; }
    else if(released){ txt=phone?'Satellites released: signal to your phone':'Payload released in orbit'; st=4; }
    else if(sep!=null&&t>=sep){ txt='Climbing to orbit'; st=3; }
    else if(t<8){ txt='Liftoff'; st=1; }
    else { txt='Climbing through the atmosphere'; st=1; }
    if(phase.textContent!==txt) phase.textContent=txt;
    if(steps){ var li=steps.children; for(var j=0;j<li.length;j++){ li[j].classList.toggle('done',j+1<=st); li[j].classList.toggle('now',j+1===st); } }
  };
  /* Signal rules, from the launch data we already hold (tag, network and phone flag):
     phone satellites (ph) -> phone + ground station; Starlink broadband, Amazon Leo, OneWeb -> home + portable dish + ground station;
     everything else (military, science, crew, unknown, other) -> nothing. A Starlink launch not marked as phone-capable is broadband only. */
  function linkRules(L){
    if(!L) return {};
    if(L.ph) return {phone:true,ground:true};
    if(L.tc==='sl'||L.tc==='leo'||L.net==='starlink'||L.net==='amazon-leo'||L.net==='oneweb') return {home:true,portable:true,ground:true};
    return {};
  }
  function describe(L){
    var k=linkRules(L), base='Illustration of the planned flight, not live tracking. A rocket climbs from the glowing launch platform beside the Full Duplex globe. On the platform are a phone, a house, a portable dish and a ground station. ';
    if(k.phone) return base+'When the satellites are released, the satellite sends a signal down to the phone, and the ground station links it back to the network.';
    if(k.home) return base+'When the satellites are released, the satellite sends a signal down to the house and the portable dish, and the ground station links it back to the network.';
    return base+'This launch is not a phone or broadband satellite launch in our data, so no signal is shown.';
  }
  document.addEventListener('fd:flight',function(){ launch(); if(L&&desc) desc.textContent=describe(L); });
  launch(); if(L&&desc) desc.textContent=describe(L);

  // Lazy-load the 3D scene when the flight view is near the screen. The still image stays if 3D is unavailable.
  var art=fs.querySelector('.fs-art'), pauseBtn=$('fs-pause'), started=false;
  var reduce=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
  function boot(){ if(started) return; started=true;
    import('./flight-3d.js').then(function(m){
      var api=null; try{ api=m.start({art:art,reduced:reduce}); }catch(e){ api=null; console.error("fd3d", e); }
      if(!api){ fs.classList.add('fs-no3d'); return; }
      window.fdScene3D=api; fs.classList.add('fs-has3d');
      if(pauseBtn&&!reduce){ pauseBtn.hidden=false; pauseBtn.addEventListener('click',function(){ var p=pauseBtn.getAttribute('aria-pressed')!=='true'; pauseBtn.setAttribute('aria-pressed',p?'true':'false'); pauseBtn.textContent=p?'Play rotation':'Pause rotation'; api.setPaused(p); }); }
      if(reduce&&pauseBtn) pauseBtn.hidden=true;
      window.fdSceneRefresh=function(){};
      document.dispatchEvent(new CustomEvent('fd:flight'));

    }).catch(function(){ fs.classList.add('fs-no3d'); });
  }
  if('IntersectionObserver' in window){ var io=new IntersectionObserver(function(en){ if(en.some(function(e){return e.isIntersecting;})){ io.disconnect(); boot(); } },{rootMargin:'300px'}); io.observe(fs); }
  else boot();
})();
