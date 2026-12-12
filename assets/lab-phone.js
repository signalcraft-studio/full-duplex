/* Full Duplex Lab: "Would my phone connect here?" (preview).
   Everything runs in your browser. Orbits: satellite.js (SGP4) on our own cached CelesTrak data (data/gp-fleets.json).
   Services: our tracker, embedded in the page. The pin / location is never stored or sent anywhere.
   Rules of thumb (ours, marked as such on the page): more than 25 degrees up = ok, 10 to 25 = might struggle. */
(function(){
  'use strict';
  var dEl=document.getElementById('lab-data'); if(!dEl||!document.getElementById('lab-map')) return;
  var D=JSON.parse(dEl.textContent), ROOT=D.root, R=Math.PI/180, RE=6371, C=299792.458, MU=398600.4418;
  var MIN_OK=25, MIN_LOW=10, DOPPLER_HZ=1.9e9;
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $(id){ return document.getElementById(id); }
  function el(tag,cls,txt){ var e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; }
  function clamp(v,a,b){ return Math.max(a,Math.min(b,v)); }
  function esc(s){ return String(s).replace(/[&<>"]/g,function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }

  /* ---------- measurement: this site has no analytics (see /privacy/). Events are announced to the page (fd:event) and, only if
     the site config ever sets events_endpoint, sent there as a tiny beacon. Never includes a location. ---------- */
  function track(name,props){
    var ev={name:name,props:props||{},t:Date.now()}; ev.props.station='phone-connect';
    (window.fdEvents=window.fdEvents||[]).push(ev);
    try{ window.dispatchEvent(new CustomEvent('fd:event',{detail:ev})); }catch(e){}
    if(D.events_endpoint&&navigator.sendBeacon){ try{ navigator.sendBeacon(D.events_endpoint,JSON.stringify(ev)); }catch(e){} }
  }
  document.addEventListener('click',function(e){ var a=e.target.closest&&e.target.closest('[data-ev]'); if(a&&a.getAttribute('data-ev')!=='lab_play') track(a.getAttribute('data-ev'),{provider:S.prov,mode:S.mode}); });

  /* ---------- state ---------- */
  var S={prov:D.providers[0].id,mode:'text',off:0,pin:null,ready:false,fleets:{},meta:{},res:null,runId:0};
  var P={}; D.providers.forEach(function(p){ P[p.id]=p; });
  var MODES={text:{l:'send a text',s:'text'},data:{l:'use an app',s:'app data'},voice:{l:'make a call',s:'voice call'}};
  var RANK={live:3,trial:2,announced:1};
  var TINT={live:'rgba(110,231,154,.24)',trial:'rgba(245,194,107,.22)',announced:'rgba(127,147,168,.22)'};

  /* ---------- time ---------- */
  function simMs(){ return Date.now()+S.off*60000; }
  function fmtTime(ms,short){ try{ return new Date(ms).toLocaleString('en-GB',short?{hour:'2-digit',minute:'2-digit',timeZoneName:'short'}:{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}); }catch(e){ return new Date(ms).toISOString(); } }
  function offLabel(){ if(!S.off) return 'Now'; var h=Math.floor(S.off/60), m=S.off%60; return '+'+(h?h+' h ':'')+(m?m+' min':'').trim(); }
  function timeLabel(){ $('lab-t-l').textContent=offLabel()+' · '+fmtTime(simMs()); }
  function dur(ms){ var s=Math.max(0,Math.round(ms/1000)), h=Math.floor(s/3600), m=Math.floor(s%3600/60); return h?h+' h '+m+' min':m?m+' min':'under a minute'; }

  /* ---------- orbit maths ---------- */
  function obsOf(p){ return {latitude:p.lat*R,longitude:p.lon*R,height:0}; }
  function upVec(o){ var c=Math.cos(o.latitude); return [c*Math.cos(o.longitude),c*Math.sin(o.longitude),Math.sin(o.latitude)]; }
  function near(u,e){ var dx=e.x-u[0]*RE, dy=e.y-u[1]*RE, dz=e.z-u[2]*RE; return dx*u[0]+dy*u[1]+dz*u[2]>-0.05*Math.sqrt(dx*dx+dy*dy+dz*dz); }
  function ecf(sat,d,gm){ var p=satellite.propagate(sat.rec,d); if(!p||!p.position||isNaN(p.position.x)) return null; return {e:satellite.eciToEcf(p.position,gm),v:p.velocity,eci:p.position}; }
  function skyAt(fleet,obs,ms){
    var d=new Date(ms), gm=satellite.gstime(d), u=upVec(obs), out=[];
    for(var i=0;i<fleet.length;i++){ var s=ecf(fleet[i],d,gm); if(!s||!near(u,s.e)) continue; var l=satellite.ecfToLookAngles(obs,s.e);
      if(l.elevation>0) out.push({i:i,el:l.elevation/R,az:l.azimuth/R,range:l.rangeSat,v:s.v}); }
    out.sort(function(a,b){ return b.el-a.el; }); return out;
  }
  function bestEl(fleet,obs,ms){
    var d=new Date(ms), gm=satellite.gstime(d), u=upVec(obs), best=-90;
    for(var i=0;i<fleet.length;i++){ var s=ecf(fleet[i],d,gm); if(!s||!near(u,s.e)) continue; var l=satellite.ecfToLookAngles(obs,s.e); if(l.elevation/R>best) best=l.elevation/R; }
    return best;
  }
  function elOne(sat,obs,ms){ var d=new Date(ms), s=ecf(sat,d,satellite.gstime(d)); if(!s) return {el:-90,range:0}; var l=satellite.ecfToLookAngles(obs,s.e); return {el:l.elevation/R,range:l.rangeSat,az:l.azimuth/R}; }
  function altOf(o){ var n=o.MEAN_MOTION*2*Math.PI/86400; return Math.cbrt(MU/(n*n))-RE; }
  function footprintDeg(h,el){ el=(el==null?MIN_OK:el)*R; return (Math.acos(RE*Math.cos(el)/(RE+h))-el)/R; }
  // highest latitude a fleet's satellites can serve above 25 degrees (inclination plus footprint radius). Used to say "never" quickly.
  function fleetReach(f){ var m=0; f.objs.forEach(function(o){ var inc=o.INCLINATION; inc=Math.min(inc,180-inc); m=Math.max(m,inc+footprintDeg(altOf(o))); }); return m; }
  function geoPos(sat,ms){ var d=new Date(ms), gm=satellite.gstime(d), s=ecf(sat,d,gm); if(!s) return null; var g=satellite.eciToGeodetic(s.eci,gm); return {lat:g.latitude/R,lon:g.longitude/R,h:g.height}; }

  /* ---------- load data ---------- */
  var topo=null, feats=[], LAND=null, BORD=null;
  function loadAll(){
    var st=$('lab-maphint');
    if(!window.satellite||!window.d3||!window.topojson){ st.textContent='Sorry, the map code didn’t load. Try refreshing the page.'; return; }
    Promise.all([fetch(ROOT+'data/gp-fleets.json').then(function(r){ return r.json(); }),fetch(ROOT+'assets/vendor/countries-110m.json').then(function(r){ return r.json(); })]).then(function(a){
      var F=a[0]; topo=a[1];
      F.fleets.forEach(function(f){ var arr=[]; f.objects.forEach(function(o){ try{ var rec=satellite.json2satrec(o); if(rec&&!rec.error) arr.push({rec:rec,name:String(o.OBJECT_NAME).replace(/\s*\[DTC\]/,''),o:o}); }catch(e){} }); arr.objs=arr.map(function(x){ return x.o; }); S.fleets[f.id]=arr; S.meta[f.id]={reach:fleetReach(arr)}; });
      D.orbit_at=F.fetched_at;
      LAND=topojson.feature(topo,topo.objects.land); BORD=topojson.mesh(topo,topo.objects.countries,function(x,y){ return x!==y; });
      feats=topojson.feature(topo,topo.objects.countries).features;
      S.ready=true; $('lab-maphint').textContent='Tap the map to drop your phone pin.'; fillMethod(); updateGo(); drawMapNow();
    }).catch(function(){ st.textContent='Sorry, the satellite data didn’t load. Try refreshing the page.'; });
  }
  function fillMethod(){
    var parts=D.providers.map(function(p){ return (S.fleets[p.id]?S.fleets[p.id].length:0)+' '+p.short; }); $('lab-m-fleet').textContent=parts.join(', ');
    try{ $('lab-m-at').textContent=new Date(D.orbit_at).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'}); }catch(e){ $('lab-m-at').textContent=D.orbit_at; }
  }

  /* ---------- country + service ---------- */
  function countryAt(lat,lon){ for(var i=0;i<feats.length;i++){ if(d3.geoContains(feats[i],[lon,lat])) return {iso:String(feats[i].id).padStart(3,'0'),name:feats[i].properties.name}; } return null; }
  function bestStatus(p,iso){ var rows=p.service&&iso&&p.service[iso]; if(!rows||!rows.length) return null; var b=null; rows.forEach(function(r){ if(!b||RANK[r.status]>RANK[b]) b=r.status; }); return b; }
  function serviceFor(p,mode,pin){
    var c=pin.country, out={tracked:!!p.service,country:c,rows:[],live:[],ok:[],status:null,appvoice:[]};
    if(!p.service) return out;
    out.rows=(c&&p.service[c.iso])||[]; if(c&&out.rows.length) c.name=out.rows[0].country; out.live=out.rows.filter(function(r){ return r.status==='live'; });
    out.status=bestStatus(p,c&&c.iso);
    out.ok=out.live.filter(function(r){ return mode==='text'?r.text:mode==='data'?r.data:false; });
    out.appvoice=out.live.filter(function(r){ return r.app_voice; });
    return out;
  }
  function the(n){ if(n==='United States of America') return 'the United States'; return /^(United |Philippines|Netherlands|Czech|Central African|Dominican|Bahamas|Gambia|Dem\. Rep|Congo)/.test(n)?'the '+n:n; }
  function opNames(rows){ var s=[]; rows.forEach(function(r){ if(s.indexOf(r.operator)<0) s.push(r.operator); }); return s.join(' and '); }

  /* ---------- evaluate one network at the pin ---------- */
  function evalProv(pid,mode,ms){
    var p=P[pid], fleet=S.fleets[pid], obs=obsOf(S.pin), sky=skyAt(fleet,obs,ms), svc=serviceFor(p,mode,S.pin);
    var best=sky[0]||null, nOk=sky.filter(function(x){ return x.el>=MIN_OK; }).length;
    var skyKind=best&&best.el>=MIN_OK?'ok':best&&best.el>=MIN_LOW?'low':'none';
    var r={id:pid,p:p,mode:mode,ms:ms,sky:sky,best:best,nUp:sky.length,nOk:nOk,skyKind:skyKind,svc:svc,next:undefined,never:(skyKind==='none'&&Math.abs(S.pin.lat)>S.meta[pid].reach+0.5),rib:null,pass:null,dop:null,fleet:fleet};
    r.kind=kindOf(r); return r;
  }
  function kindOf(r){
    if(r.mode==='voice') return 'future';
    if(r.never) return 'nosat';
    if(r.svc.tracked&&!r.svc.ok.length) return 'noservice';
    if(r.skyKind==='ok') return r.svc.tracked?'connect':'skyonly';
    if(r.skyKind==='low') return 'low';
    return 'nosat';
  }
  var KIND={connect:{b:'Likely to connect',c:'v-connect'},low:{b:'Might struggle',c:'v-low'},nosat:{b:'Not right now',c:'v-no'},noservice:{b:'No service here',c:'v-no'},future:{b:'Not live yet',c:'v-future'},skyonly:{b:'Sky check only',c:'v-future'}};
  function shortRes(k){ return {connect:'Likely',low:'Might struggle',nosat:'Not now',noservice:'No service',future:'Future',skyonly:'Sky ok'}[k]; }

  /* ---------- async extras: pass length, doppler, 60-minute strip, next time overhead ---------- */
  function addPassAndDoppler(r){
    if(!r.best) return; var sat=r.fleet[r.best.i], obs=obsOf(S.pin);
    var a=elOne(sat,obs,r.ms), b=elOne(sat,obs,r.ms+1000), rr=(b.range-a.range); // km/s, positive = moving away
    var sp=r.best.v?Math.sqrt(r.best.v.x*r.best.v.x+r.best.v.y*r.best.v.y+r.best.v.z*r.best.v.z):null;
    r.dop={rr:rr,shift:-DOPPLER_HZ*rr/C,speed:sp};
    if(r.best.el>=MIN_OK){ var t0=r.ms,t1=r.ms,k; for(k=1;k<=120;k++){ if(elOne(sat,obs,r.ms-k*10000).el<MIN_OK) break; t0=r.ms-k*10000; }
      for(k=1;k<=120;k++){ if(elOne(sat,obs,r.ms+k*10000).el<MIN_OK) break; t1=r.ms+k*10000; }
      r.pass={from:t0,to:t1,min:(t1-t0)/60000}; }
  }
  function ribbon(r){ var obs=obsOf(S.pin), out=[]; for(var m=0;m<60;m++){ var e=bestEl(r.fleet,obs,r.ms+m*60000); out.push(e>=MIN_OK?'a':e>=MIN_LOW?'b':''); } r.rib=out; }
  function findNext(r,done){
    if(r.skyKind==='ok'){ r.next=r.ms; return done(); }
    var m=S.meta[r.id], lat=Math.abs(S.pin.lat);
    if(lat>m.reach+0.5){ r.next=null; r.never=true; return done(); }
    var small=r.fleet.length<=60, step=small?30000:60000, maxMs=(small?24:3)*3600000, k=1, obs=obsOf(S.pin), t0=r.ms, N=Math.floor(maxMs/step);
    (function chunk(){ var stop=performance.now()+14;
      while(k<=N){ if(bestEl(r.fleet,obs,t0+k*step)>=MIN_OK){ r.next=t0+k*step; return done(); } k++; if(performance.now()>stop) return setTimeout(chunk,0); }
      r.next=null; r.scanned=maxMs; done(); })();
  }

  /* ---------- verdict text ---------- */
  function elTxt(x){ return Math.round(x)+'°'; }
  function nextTxt(r){
    if(r.next===undefined) return 'Working out when the next one comes over…';
    if(r.never) return 'The orbits of this network’s satellites don’t reach this far from the equator, so none will rise above 25° here.';
    if(r.next===null) return 'None rise above 25° in the next '+(r.scanned>=86400000?'24 hours':Math.round(r.scanned/3600000)+' hours')+'.';
    return 'The next one climbs above 25° at '+fmtTime(r.next,true)+', in about '+dur(r.next-r.ms)+'.';
  }
  function verdictHtml(r){
    var p=r.p, K=KIND[r.kind], pin=S.pin, m=MODES[r.mode], place=pin.label, svc=r.svc, c=svc.country, b=r.best, sat=b?r.fleet[b.i].name:'';
    var head, reason='', checks=[], quote=null;
    // sky line
    if(b&&r.skyKind==='ok') checks.push(['y','Sky: '+sat+' is '+elTxt(b.el)+' up and about '+Math.round(b.range)+' km away. '+r.nOk+' '+p.short+' satellite'+(r.nOk===1?' is':'s are')+' above 25° right now.']);
    else if(b&&r.skyKind==='low') checks.push(['m','Sky: the best satellite ('+sat+') is only '+elTxt(b.el)+' up. That is below our 25° rule of thumb.']);
    else if(b) checks.push(['n','Sky: the only satellite above the horizon is '+elTxt(b.el)+' up, too low to count.']);
    else checks.push(['n','Sky: no '+p.short+' satellite is above the horizon at this spot at this time.']);
    // service line
    if(r.mode==='voice'){ checks.push(['n','Voice: no network in our tracker lists native voice calls over satellite as live.']);
      if(svc.appvoice.length) checks.push(['m',opNames(svc.appvoice)+' lists voice or calls inside apps such as WhatsApp. Try “Use an app”.']); }
    else if(!svc.tracked) checks.push(['m','Service: '+p.service_note]);
    else if(svc.ok.length){ checks.push(['y','Service: '+opNames(svc.ok)+' lists a live '+(r.mode==='text'?'texting':'app data')+' service in '+the(c.name)+' (tracker, checked '+svc.ok[0].checked+').']); quote=svc.ok[0]; }
    else if(!c) checks.push(['n','Service: this pin isn’t inside a country with a '+p.short+' partner in our tracker (open sea, or a border area on our simplified map).']);
    else if(svc.live.length){ checks.push(['n','Service: '+opNames(svc.live)+' is live in '+the(c.name)+', but its listing doesn’t mention '+(r.mode==='text'?'texting':'app data')+'.']); quote=svc.live[0]; }
    else if(svc.rows.length){ var st=svc.rows[0].status; checks.push(['n','Service: in '+the(c.name)+' the tracker lists '+opNames(svc.rows)+' as '+(st==='trial'?'a trial or test only, not open to customers':'announced, not launched')+'.']); quote=svc.rows[0]; }
    else checks.push(['n','Service: the tracker lists no '+p.short+' partner in '+the(c.name)+'.']);
    // headline + reason
    var who=p.short;
    if(r.kind==='connect'){ head='Likely yes: '+who+' could carry '+(r.mode==='text'?'your text':'your app data')+' here';
      reason='A satellite is high enough in the sky and an operator in '+the(c.name)+' lists a live service. Real-world results still depend on your phone, plan and a clear view of the sky.'; }
    else if(r.kind==='low'){ head='It might struggle: the satellite is low';
      reason='A satellite is up, but low on the horizon the signal has a longer path through the air and is easier for hills, buildings and trees to block. '+nextTxt(r); }
    else if(r.kind==='nosat'){ head=r.never?'Out of reach: these satellites don’t fly this far '+(S.pin.lat>0?'north':'south'):'Not right now: no satellite is high enough';
      reason=nextTxt(r); }
    else if(r.kind==='noservice'){ head='No: there’s no live '+who+' service to connect to here';
      reason='Satellites don’t help if no operator is selling the service.'+(quote?' The tracker’s listing for this spot is below.':'')+(r.skyKind==='ok'?' (The sky itself looks fine.)':r.skyKind==='none'?' Also, no satellite is high enough right now. '+nextTxt(r):''); }
    else if(r.kind==='future'){ head='Voice calls over satellite aren’t live yet';
      reason='We only show what’s live. Native voice calls over direct-to-cell aren’t listed as live by any operator in our tracker. Texts and some app data are. The sky check below is still real.'; }
    else { head=(r.skyKind==='ok'?'A '+who+' satellite is overhead, but we can’t check service':'Not right now');
      reason=(r.skyKind==='ok'?'':nextTxt(r)); }
    var ql=quote?'<blockquote class="lab-quote">'+esc(quote.operator)+' (tracker): '+esc(quote.services.length>230?quote.services.slice(0,227)+'…':quote.services)+' <a href="'+esc(quote.url)+'" target="_blank" rel="noopener">Source</a></blockquote>':'';
    var facts='';
    if(b){ var rtt=4*b.range/C*1000;
      facts='<div class="lab-facts"><div><b>'+elTxt(b.el)+'</b><span>best satellite’s height above the horizon</span></div>'
        +'<div><b>'+Math.round(b.range)+' km</b><span>distance to it</span></div>'
        +'<div><b>≈'+(rtt<10?rtt.toFixed(1):Math.round(rtt))+' ms</b><span>light-travel time, round trip <em>approx.</em></span></div>'
        +'<div><b>'+(r.pass?'≈'+Math.max(1,Math.round(r.pass.min))+' min':'–')+'</b><span>'+(r.pass?'this satellite stays above 25°':'time above 25°: n/a')+'</span></div></div>'; }
    var dop='';
    if(r.dop&&b){ var kh=r.dop.shift/1000; dop='<p class="lab-doppler"><strong>Doppler note:</strong> this satellite is '+(r.dop.rr<0?'closing in':'moving away')+' at about '+Math.abs(r.dop.rr).toFixed(1)+' km/s relative to you. On an example 1.9 GHz signal that shifts the frequency by about '+(kh>0?'+':'−')+Math.abs(kh).toFixed(0)+' kHz. (Example frequency, not any operator’s.)</p>'; }
    var ck='<ul class="lab-checks">'+checks.map(function(c){ return '<li class="'+c[0]+'"><i aria-hidden="true">'+(c[0]==='y'?'✓':c[0]==='m'?'~':'✕')+'</i><span>'+esc(c[1])+'</span></li>'; }).join('')+'</ul>';
    return '<div class="lab-vh"><span class="lab-badge">'+(r.never?'Out of reach':K.b)+'</span><h3>'+esc(head)+'</h3></div>'
      +'<p class="lab-where">'+esc(place)+' · '+esc(fmtTime(r.ms))+' · '+esc(p.short)+', '+m.l+'</p>'
      +'<p class="lab-reason">'+esc(reason)+'</p>'+ck+ql+facts+dop;
  }
  function renderVerdict(r){
    var v=$('lab-verdict'); v.className='lab-verdict '+KIND[r.kind].c; v.innerHTML=verdictHtml(r);
  }
  function renderScience(r){
    var p=r.p, box=$('lab-science'), h='<h3>What you just saw</h3>', b=r.best;
    var many=r.fleet.length>100;
    var aha;
    if(many) aha='You just saw why low orbit needs so many satellites. A '+p.short+' satellite crosses your sky in a few minutes'+(r.pass?' (this one stays above 25° for about '+Math.max(1,Math.round(r.pass.min))+' min)':'')+', so another has to be ready to take over. The orbit data lists '+r.fleet.length+' working ones, and '+r.nOk+' were above 25° at your spot at that moment.';
    else aha='You just saw the other way to do it: fewer, much bigger satellites. '+p.short+' has '+r.fleet.length+' working in the orbit data. Each covers a wide area (the big circles on the map), but there are gaps between them, so a satellite isn’t always overhead.'+(p.planned?' Company target: '+p.planned+'.':'');
    var rib=''; if(r.rib){ var ok=r.rib.filter(function(x){ return x==='a'; }).length, lowc=r.rib.filter(function(x){ return x==='b'; }).length;
      rib='<p>In the next hour at this spot, there’s a '+p.short+' satellite above 25° for about <strong>'+ok+' of the 60 minutes</strong>'+(lowc?' (and a low one for another '+lowc+')':'')+'.</p>'; }
    var why='<p><strong>Why 25°?</strong> Low on the horizon the signal travels through more air and is far easier to block. It’s our rule of thumb, not an operator’s limit.</p>';
    var dp=(r.dop&&r.dop.speed)?'<p><strong>The Doppler shift:</strong> the satellite is moving at about '+r.dop.speed.toFixed(1)+' km/s. As it approaches, the signal’s frequency is squeezed up, and as it recedes it’s stretched down, like a passing siren. Networks have to correct for that, many times per pass.</p>':'';
    var lat=(b)?'<p><strong>Speed of light:</strong> the trip up and back alone costs about '+Math.max(1,Math.round(4*b.range/C*1000))+' ms. Low orbit is close, which is why direct-to-cell can feel quick compared with the old high satellites.</p>':'';
    box.innerHTML=h+'<p class="aha">'+esc(aha)+'</p>'+rib+why+lat+dp+'<p class="lab-fine">Want the full story? <a href="../../inner-signal/">Inner Signal</a> follows a text message through the network. <a href="../../satellites/">Meet the satellites</a> shows them on a live globe.</p>';
  }

  /* ---------- table: all networks ---------- */
  var CMP={};
  function renderCompare(){
    var t=$('lab-compare'); var h='<thead><tr><th>Network</th><th>Sky now</th><th>Service here</th><th>Result</th><th>Next 60 min</th></tr></thead><tbody>';
    D.providers.forEach(function(p){ var r=CMP[p.id]; if(!r){ h+='<tr><td><span class="dot" style="background:'+p.color+'"></span>'+esc(p.short)+'</td><td colspan="4">working…</td></tr>'; return; }
      var sky=r.best?(Math.round(r.best.el)+'° up'+(r.skyKind==='ok'?'':' (too low)')):'none up';
      var sv=!r.svc.tracked?'not checked':r.svc.ok.length?esc(opNames(r.svc.ok))+' · live':r.svc.live.length?esc(opNames(r.svc.live))+' · live (not '+(r.mode==='text'?'text':'app data')+')':r.svc.rows.length?esc(opNames(r.svc.rows))+' · '+esc(r.svc.status):'none listed';
      if(r.mode==='voice') sv='no native voice live';
      h+='<tr class="row'+(p.id===S.prov?' sel':'')+'" tabindex="0" data-p="'+p.id+'" aria-label="Run '+esc(p.short)+'"><td><span class="dot" style="background:'+p.color+'"></span><strong>'+esc(p.short)+'</strong></td><td data-l="Sky now">'+sky+'</td><td data-l="Service here">'+sv+'</td><td><span class="lab-res '+KIND[r.kind].c+'">'+shortRes(r.kind)+'</span></td><td data-l="Next 60 min">'
        +(r.rib?'<div class="rib" role="img" aria-label="'+r.rib.filter(function(x){return x==="a";}).length+' of the next 60 minutes have a satellite above 25 degrees">'+r.rib.map(function(x){ return '<span class="'+x+'"></span>'; }).join('')+'</div>':'…')+'</td></tr>'; });
    t.innerHTML=h+'</tbody>';
  }
  $('lab-compare').addEventListener('click',function(e){ var tr=e.target.closest('tr.row'); if(tr){ track('lab_compare_row',{provider:tr.getAttribute('data-p')}); selectProv(tr.getAttribute('data-p')); run(true); } });
  $('lab-compare').addEventListener('keydown',function(e){ if((e.key==='Enter'||e.key===' ')&&e.target.matches('tr.row')){ e.preventDefault(); e.target.click(); } });

  /* ---------- the run ---------- */
  function run(again){
    if(!S.ready||!S.pin) return; var id=++S.runId; S.freeze=simMs(); var ms=S.freeze;
    track('lab_play',{provider:S.prov,mode:S.mode,offset_min:S.off,again:!!again});
    var out=$('lab-out'); out.hidden=false; $('lab-share').hidden=true; $('lab-compare-w').hidden=true; CMP={};
    var r=evalProv(S.prov,S.mode,ms); addPassAndDoppler(r); S.res=r; renderVerdict(r); renderScience(r);
    startAnim(r);
    track('lab_result',{provider:S.prov,mode:S.mode,kind:r.kind});
    if(!again||true){ setTimeout(function(){ var v=$('lab-out'); if(v.scrollIntoView) v.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'}); },60); }
    var tasks=[];
    tasks.push(function(done){ ribbon(r); findNext(r,function(){ done(); }); });
    D.providers.forEach(function(p){ if(p.id===r.id) return; tasks.push(function(done){ var q=evalProv(p.id,S.mode,ms); addPassAndDoppler(q); ribbon(q); CMP[p.id]=q; $('lab-compare-w').hidden=false; renderCompare(); findNext(q,function(){ done(); }); }); });
    CMP[r.id]=r; var i=0;
    (function next(){ if(id!==S.runId) return; if(i>=tasks.length){ finish(); return; } var t=tasks[i++]; t(function(){ if(id!==S.runId) return; if(S.res===r){ renderVerdict(r); renderScience(r); } renderCompare(); setTimeout(next,0); }); })();
    function finish(){ if(id!==S.runId) return; $('lab-compare-w').hidden=false; renderCompare(); renderVerdict(r); renderScience(r); setTimeout(function(){ if(id===S.runId) buildShare(r); },(reduce?0:A.total*1000-300)); }
  }

  /* ---------- map ---------- */
  var M={cv:$('lab-map'),k:3,cx:-8,cy:48,w:300,h:300,dpr:1,ptr:{},drag:null,pinch:null,raf:0};
  var mg=M.cv.getContext('2d');
  function projFor(w,h,k,cx,cy){ return d3.geoEquirectangular().scale((h/Math.PI)*k).center([cx,cy]).translate([w/2,h/2]); }
  function sizeMap(){ var b=M.cv.getBoundingClientRect(); M.dpr=Math.min(2,window.devicePixelRatio||1); M.w=Math.max(200,Math.round(b.width)); M.h=Math.max(200,Math.round(b.height)); M.cv.width=M.w*M.dpr; M.cv.height=M.h*M.dpr; mg.setTransform(M.dpr,0,0,M.dpr,0,0); }
  function fleetNow(pid,ms){ var f=S.fleets[pid]||[], out=[]; for(var i=0;i<f.length;i++){ var g=geoPos(f[i],ms); if(g) out.push(g); } return out; }
  function drawMap(g,w,h,proj,o){
    g.fillStyle='#09111f'; g.fillRect(0,0,w,h); var path=d3.geoPath(proj,g);
    g.beginPath(); path(LAND); g.fillStyle='#15233a'; g.fill();
    if(o.tint){ feats.forEach(function(f){ var st=bestStatus(P[o.prov],String(f.id).padStart(3,'0')); if(st){ g.beginPath(); path(f); g.fillStyle=TINT[st]; g.fill(); } }); }
    g.beginPath(); path(BORD); g.strokeStyle='rgba(255,255,255,.14)'; g.lineWidth=.6; g.stroke();
    if(o.sats){ var col=P[o.prov].color, big=o.sats.length<=60;
      if(big){ o.sats.forEach(function(s){ var c=d3.geoCircle().center([s.lon,s.lat]).radius(footprintDeg(s.h))(); g.beginPath(); path(c); g.fillStyle=hexA(col,.1); g.fill(); g.strokeStyle=hexA(col,.45); g.lineWidth=.8; g.stroke(); }); }
      g.fillStyle=col; o.sats.forEach(function(s){ var q=proj([s.lon,s.lat]); if(!q||q[0]<-5||q[0]>w+5||q[1]<-5||q[1]>h+5) return; g.beginPath(); g.arc(q[0],q[1],big?2.6:1.5,0,7); g.fill(); }); }
    if(o.pin){ var q=proj([o.pin.lon,o.pin.lat]); if(q){ g.lineWidth=2; g.strokeStyle='#fff'; g.fillStyle='#ff4d6d'; g.beginPath(); g.arc(q[0],q[1],7,0,7); g.fill(); g.stroke();
      g.strokeStyle='rgba(255,77,109,.5)'; g.lineWidth=1.5; g.beginPath(); g.arc(q[0],q[1],13+(o.pulse||0),0,7); g.stroke(); } }
  }
  function hexA(hex,a){ var n=parseInt(hex.slice(1),16); return 'rgba('+(n>>16)+','+(n>>8&255)+','+(n&255)+','+a+')'; }
  function drawMapNow(){ if(!S.ready||!window.d3) return; sizeIfNeeded(); var proj=projFor(M.w,M.h,M.k,M.cx,M.cy); M.proj=proj;
    drawMap(mg,M.w,M.h,proj,{tint:true,prov:S.prov,sats:fleetNow(S.prov,simMs()),pin:S.pin}); }
  function sizeIfNeeded(){ var b=M.cv.getBoundingClientRect(); if(Math.round(b.width)!==M.w||Math.round(b.height)!==M.h||!M.cv.width) sizeMap(); }
  function redraw(){ if(M.raf) return; M.raf=requestAnimationFrame(function(){ M.raf=0; drawMapNow(); }); }
  function setView(cx,cy,k){ M.cx=clamp(cx,-180,180); M.cy=clamp(cy,-80,80); M.k=clamp(k,1,60); redraw(); }
  M.cv.addEventListener('pointerdown',function(e){ M.cv.setPointerCapture(e.pointerId); M.ptr[e.pointerId]={x:e.clientX,y:e.clientY}; var ids=Object.keys(M.ptr);
    if(ids.length===1) M.drag={x:e.clientX,y:e.clientY,cx:M.cx,cy:M.cy,moved:false}; else if(ids.length===2){ var a=M.ptr[ids[0]], b=M.ptr[ids[1]]; M.pinch={d:Math.hypot(a.x-b.x,a.y-b.y),k:M.k}; if(M.drag) M.drag.moved=true; } });
  M.cv.addEventListener('pointermove',function(e){ if(!M.ptr[e.pointerId]) return; M.ptr[e.pointerId]={x:e.clientX,y:e.clientY}; var ids=Object.keys(M.ptr);
    if(ids.length>=2&&M.pinch){ var a=M.ptr[ids[0]], b=M.ptr[ids[1]]; setView(M.cx,M.cy,M.pinch.k*Math.hypot(a.x-b.x,a.y-b.y)/M.pinch.d); return; }
    if(M.drag){ var dx=e.clientX-M.drag.x, dy=e.clientY-M.drag.y; if(Math.abs(dx)+Math.abs(dy)>6) M.drag.moved=true;
      if(M.drag.moved){ var s=(M.h/Math.PI)*M.k; setView(M.drag.cx-dx/s/R,M.drag.cy+dy/s/R,M.k); } } });
  function endPtr(e){ var d=M.drag; delete M.ptr[e.pointerId]; if(!Object.keys(M.ptr).length){ M.pinch=null; M.drag=null; }
    if(e.type==='pointerup'&&d&&!d.moved&&S.ready&&M.proj){ var b=M.cv.getBoundingClientRect(), ll=M.proj.invert([e.clientX-b.left,e.clientY-b.top]); if(ll&&isFinite(ll[0])&&Math.abs(ll[1])<=90) dropPin(ll[1],((ll[0]+540)%360)-180,'Dropped pin','tap'); } }
  M.cv.addEventListener('pointerup',endPtr); M.cv.addEventListener('pointercancel',endPtr);
  M.cv.addEventListener('wheel',function(e){ if(!(e.ctrlKey||e.metaKey)) return; e.preventDefault(); setView(M.cx,M.cy,M.k*(e.deltaY<0?1.25:0.8)); },{passive:false});
  M.cv.addEventListener('keydown',function(e){ var st=e.shiftKey?5:1, p=S.pin||{lat:M.cy,lon:M.cx}, m={ArrowUp:[1,0],ArrowDown:[-1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[e.key];
    if(m){ e.preventDefault(); dropPin(clamp(p.lat+m[0]*st,-85,85),((p.lon+m[1]*st+540)%360)-180,'Dropped pin','key'); }
    else if(e.key==='Enter'&&S.pin&&!$('lab-go').disabled){ e.preventDefault(); $('lab-go').click(); }
    else if(e.key==='+'||e.key==='='){ setView(M.cx,M.cy,M.k*1.4); } else if(e.key==='-'){ setView(M.cx,M.cy,M.k/1.4); } });
  $('lab-zin').addEventListener('click',function(){ setView(M.cx,M.cy,M.k*1.6); });
  $('lab-zout').addEventListener('click',function(){ setView(M.cx,M.cy,M.k/1.6); });
  $('lab-zworld').addEventListener('click',function(){ setView(0,20,1); });
  addEventListener('resize',function(){ M.w=0; redraw(); if(A.res) { sizeAnim(); } });

  /* ---------- pin ---------- */
  function fmtLL(lat,lon,dp){ return Math.abs(lat).toFixed(dp)+'°'+(lat>=0?'N':'S')+', '+Math.abs(lon).toFixed(dp)+'°'+(lon>=0?'E':'W'); }
  function dropPin(lat,lon,label,kind){
    if(!S.ready) return; var c=countryAt(lat,lon);
    S.pin={lat:lat,lon:lon,label:label,kind:kind,country:c};
    if(kind==='tap'||kind==='key') S.pin.label='Dropped pin'; 
    $('lab-pin-st').textContent=label+' · '+fmtLL(lat,lon,2)+' · '+(c?c.name:'open sea or no country on our map');
    $('lab-maphint').textContent=''; if(kind==='spot'||kind==='geo'){ var k=Math.max(M.k,3); setView(lon,lat,k); } else redraw();
    updateGo(); S.res=null; $('lab-spot').value=(kind==='spot'?$('lab-spot').value:'');
  }
  function updateGo(){ var b=$('lab-go'), n=$('lab-go-note'); if(!S.ready){ b.disabled=true; n.textContent='Loading satellite data…'; return; }
    b.disabled=!S.pin; n.textContent=S.pin?'Ready. This takes a few seconds.':'Drop a pin to begin.'; }
  // shareable place name: named spots as they are; any other pin is rounded to whole degrees (about 100 km) so a share never gives away an exact spot
  function shareLabel(){ var p=S.pin; if(p.kind==='spot') return p.label; return 'near '+Math.round(Math.abs(p.lat))+'°'+(p.lat>=0?'N':'S')+' '+Math.round(Math.abs(p.lon))+'°'+(p.lon>=0?'E':'W'); }
  (function(){ var sel=$('lab-spot'), groups={}; D.places.forEach(function(pl,i){ var g=groups[pl.g]; if(!g){ g=groups[pl.g]=document.createElement('optgroup'); g.label=pl.g; sel.appendChild(g); }
      var o=document.createElement('option'); o.value=String(i); o.textContent=pl.n; g.appendChild(o); });
    sel.addEventListener('change',function(){ if(!sel.value) return; var pl=D.places[+sel.value]; var v=sel.value; dropPin(pl.lat,pl.lon,pl.n,'spot'); sel.value=v; }); })();
  $('lab-geo').addEventListener('click',function(){ var st=$('lab-pin-st'); if(!S.ready){ st.textContent='Still loading. Try again in a moment.'; return; }
    if(!navigator.geolocation){ st.textContent='This browser can’t share a location. Pick a place or tap the map instead.'; return; }
    st.textContent='Asking your browser for your location…';
    navigator.geolocation.getCurrentPosition(function(p){ dropPin(p.coords.latitude,p.coords.longitude,'Your location','geo'); },
      function(){ st.textContent='Your location wasn’t shared, so nothing was used. Pick a place or tap the map instead.'; },{enableHighAccuracy:false,timeout:15000,maximumAge:600000}); });

  /* ---------- controls ---------- */
  function selectProv(id){ S.prov=id; [].forEach.call($('lab-prov').children,function(b){ b.setAttribute('aria-pressed',b.getAttribute('data-p')===id); }); provNote(); redraw(); }
  function nice(d){ var m=/^(\d{4})-(\d\d)-(\d\d)/.exec(d||''); if(!m) return d; return (+m[3])+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m[2]-1]+' '+m[1]; }
  function provNote(){ var p=P[S.prov]; $('lab-prov-note').textContent=p.operator+': '+(p.count!=null?p.count+' '+p.count_label+' (sourced, as of '+nice(p.as_of)+'). ':'')+'The orbit data lists '+p.orbit_n+' working. On the map: green countries have a live service in our tracker, amber a trial, grey announced.'; }
  D.providers.forEach(function(p){ var b=el('button','chip',p.short); b.type='button'; b.setAttribute('data-p',p.id); b.setAttribute('aria-pressed',p.id===S.prov);
    var d=el('span'); d.style.cssText='display:inline-block;width:.6rem;height:.6rem;border-radius:50%;margin-right:.4rem;background:'+p.color; b.insertBefore(d,b.firstChild);
    b.addEventListener('click',function(){ selectProv(p.id); }); $('lab-prov').appendChild(b); });
  provNote();
  [].forEach.call($('lab-mode').querySelectorAll('.chip'),function(b){ b.addEventListener('click',function(){ S.mode=b.getAttribute('data-mode'); [].forEach.call($('lab-mode').children,function(x){ x.setAttribute('aria-pressed',x===b); }); }); });
  $('lab-t').addEventListener('input',function(){ S.off=(+this.value)*15; timeLabel(); redraw(); });
  timeLabel(); setInterval(function(){ if(!S.off&&!document.hidden) timeLabel(); },30000);
  $('lab-go').addEventListener('click',function(){ run(false); });
  $('lab-again').addEventListener('click',function(){ $('lab').scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'}); M.cv.focus({preventScroll:true}); });

  /* ---------- the signal path animation ---------- */
  var A={cv:$('lab-path'),res:null,t0:0,raf:0,w:0,h:0,total:5.2,stars:[]};
  var ag=A.cv.getContext('2d');
  for(var si=0;si<60;si++) A.stars.push([Math.random(),Math.random()*0.7,Math.random()*1.2+.3]);
  function sizeAnim(){ var b=A.cv.getBoundingClientRect(), dpr=Math.min(2,window.devicePixelRatio||1); A.w=Math.round(b.width); A.h=Math.round(b.height); A.cv.width=A.w*dpr; A.cv.height=A.h*dpr; ag.setTransform(dpr,0,0,dpr,0,0); drawAnim(A.last||0); }
  function layout(){ var w=A.w,h=A.h, gy=h*0.8; return {gy:gy,phone:{x:w*0.11,y:gy},gs:{x:w*0.67,y:gy},net:{x:w*0.9,y:gy}}; }
  function satPos(L,el,idx){ var e=clamp(el,6,84)*R, len=Math.min((A.w*0.45-L.phone.x)/Math.cos(e),(L.gy-30)/Math.sin(e)); return {x:L.phone.x+len*Math.cos(e),y:L.gy-len*Math.sin(e),len:len}; }
  function startAnim(r){
    A.res=r; A.t0=performance.now(); sizeAnim(); steps(r,0,true);
    [].forEach.call($('lab-steps').children,function(li){ li.className=''; });
    var K=r.kind, hold=[];
    function mark(i,cls,delay){ if(reduce){ $('lab-steps').children[i].className=cls; return; } hold.push(setTimeout(function(){ $('lab-steps').children[i].className=cls; },delay*1000)); }
    var fail=failLeg(r);
    mark(0,'ok',0.2);
    if(fail===0){ mark(1,'fail',1.4); }
    else { mark(1,K==='low'?'weak':'ok',1.4); if(fail===1){ mark(2,'fail',2.6); } else { mark(2,'ok',2.6); if(fail===2) mark(3,K==='future'?'weak':'fail',3.8); else mark(3,K==='skyonly'?'weak':'ok',3.8); } }
    cancelAnimationFrame(A.raf); if(reduce){ drawAnim(A.total+1); return; } A.last=0; (function loop(){ var t=(performance.now()-A.t0)/1000; drawAnim(t); if(t<A.total+6&&!document.hidden) A.raf=requestAnimationFrame(loop); else if(t<A.total+6) A.raf=requestAnimationFrame(loop); })();
  }
  function steps(r){ var li=$('lab-steps').children, b=r.best, sat=b?r.fleet[b.i].name:'';
    li[0].lastChild.textContent=S.pin.label+(S.pin.kind==='spot'?'':'');
    li[1].lastChild.textContent=r.skyKind==='ok'||r.skyKind==='low'?sat+', '+elTxt(b.el)+' up':b?'best is only '+elTxt(b.el)+' up':'no satellite in view';
    li[2].lastChild.textContent='schematic';
    li[3].lastChild.textContent=r.mode==='voice'?'native voice not live':r.svc.tracked?(r.svc.ok.length?opNames(r.svc.ok)+' · live':'no live service here'):'not checked'; }
  function failLeg(r){ // 0 = phone to satellite, 2 = at the network, null = none
    if(r.kind==='nosat'||r.skyKind==='none') return 0; if(r.kind==='noservice'||r.kind==='future') return 2; return null; }
  function lerp(a,b,t){ return a+(b-a)*t; }
  function drawAnim(t){
    A.last=t; var r=A.res; if(!r||!A.w) return; var g=ag, w=A.w, h=A.h, L=layout(), col=r.p.color, K=r.kind;
    g.clearRect(0,0,w,h);
    g.fillStyle='#fff'; A.stars.forEach(function(s){ g.globalAlpha=0.25+0.5*s[2]/1.5; g.fillRect(s[0]*w,s[1]*h,s[2],s[2]); }); g.globalAlpha=1;
    // ground
    var gr=g.createLinearGradient(0,L.gy,0,h); gr.addColorStop(0,'#10241a'); gr.addColorStop(1,'#0a1410'); g.fillStyle=gr; g.fillRect(0,L.gy,w,h-L.gy);
    g.strokeStyle='rgba(110,231,154,.35)'; g.lineWidth=1.5; g.beginPath(); g.moveTo(0,L.gy); g.lineTo(w,L.gy); g.stroke();
    // elevation guides
    [[MIN_OK,w<480?'25° rule':'25° rule of thumb',.55],[MIN_LOW,'10°',.3]].forEach(function(gd){ var e=gd[0]*R, len=Math.min((w*0.97-L.phone.x)/Math.cos(e),(L.gy-4)/Math.sin(e)); g.setLineDash([5,6]); g.strokeStyle='rgba(245,194,107,'+gd[2]+')'; g.lineWidth=1;
      g.beginPath(); g.moveTo(L.phone.x,L.phone.y-8); g.lineTo(L.phone.x+len*Math.cos(e),L.gy-len*Math.sin(e)); g.stroke(); g.setLineDash([]);
      g.fillStyle='rgba(245,194,107,'+(gd[2]+.25)+')'; g.font='600 11px ui-sans-serif,system-ui,sans-serif'; g.textAlign='right'; var ex=Math.min(L.phone.x+len*Math.cos(e),w-6), ey=L.gy-(ex-L.phone.x)*Math.tan(e); g.fillText(gd[1],ex,ey-6); g.textAlign='left'; });
    // other satellites in view (faint)
    var best=r.best, sp=null; r.sky.slice(0,14).forEach(function(s,i){ if(s===best) return; var e=clamp(s.el,6,84)*R, k=0.55+0.45*((s.i*7919)%100)/100, len0=Math.min((w*0.45-L.phone.x)/Math.cos(e),(L.gy-30)/Math.sin(e))*k; g.fillStyle=hexA(col,.35); g.beginPath(); g.arc(L.phone.x+len0*Math.cos(e),L.gy-len0*Math.sin(e),3,0,7); g.fill(); });
    if(best) sp=satPos(L,best.el);
    var ghost=!best||best.el<0;
    if(ghost){ sp=satPos(L,38); }
    var ap=clamp(t/0.6,0,1);
    // beam
    if(!ghost&&sp&&(K!=='nosat')&&r.skyKind!=='none'){ var bw=Math.max(40,w*0.1)*(K==='low'?0.8:1); var gb=g.createLinearGradient(sp.x,sp.y,L.phone.x,L.gy); gb.addColorStop(0,hexA(col,.35*ap)); gb.addColorStop(1,hexA(col,.04*ap));
      g.fillStyle=gb; g.beginPath(); g.moveTo(sp.x,sp.y); g.lineTo(L.phone.x-bw/2,L.gy); g.lineTo(L.phone.x+bw/2,L.gy); g.closePath(); g.fill(); }
    // legs: 0 phone-sat, 1 sat-gs, 2 gs-net
    var pts=[[L.phone.x,L.phone.y-14],sp?[sp.x,sp.y]:[w*0.42,L.gy-60],[L.gs.x,L.gs.y-14],[L.net.x,L.net.y-14]];
    var fail=failLeg(r), legT=function(i){ return clamp((t-0.3-i*1.15)/1.15,0,1); };
    for(var i=0;i<3;i++){ var a=pts[i], b=pts[i+1], p=legT(i), lim=1; if(fail===i&&i===0) lim=0.55;
      g.setLineDash([4,6]); g.strokeStyle='rgba(159,176,195,.35)'; g.lineWidth=1.2; g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); g.stroke(); g.setLineDash([]);
      if(fail===0&&i>0) continue;
      var q=Math.min(p,lim); if(q>0){ var weak=(K==='low'&&i<2); g.strokeStyle=(fail===i&&i===0)?'#ff6b8b':hexA(col,weak?.5:.95); g.lineWidth=weak?2:3; if(weak) g.setLineDash([8,6]); g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(lerp(a[0],b[0],q),lerp(a[1],b[1],q)); g.stroke(); g.setLineDash([]); }
      if(p>0&&p<1&&!(fail===0&&i===0&&p>lim)){ drawPulse(g,a,b,p,col,r.mode,t,i); }
      if(fail===0&&i===0&&p>=lim){ var x=lerp(a[0],b[0],lim), y=lerp(a[1],b[1],lim); cross(g,x,y,'#ff6b8b'); }
    }
    // after the path completes, a gentle repeating pulse on success
    if(fail===null&&t>A.total-0.4&&K!=='future'){ var cyc=((t-(A.total-0.4))*0.5)%3; for(var j=0;j<3;j++){ var pp=clamp(cyc-j,0,1); if(pp>0&&pp<1) drawPulse(g,pts[j],pts[j+1],pp,col,r.mode,t,j); } }
    // nodes
    drawPhone(g,L.phone.x,L.phone.y,t); drawGS(g,L.gs.x,L.gs.y); drawNet(g,L.net.x,L.net.y,r);
    if(sp) drawSat(g,sp.x,sp.y,col,ghost,K==='nosat'&&!ghost);
    if(ghost){ g.fillStyle='rgba(255,255,255,.6)'; g.font='600 12px ui-sans-serif,system-ui,sans-serif'; g.textAlign='center'; g.fillText('no satellite above the horizon',clamp(sp.x,90,w-90),Math.max(18,sp.y-30)); }
    // labels
    g.textAlign='center'; g.font='600 11px ui-sans-serif,system-ui,sans-serif'; g.fillStyle='#9fb0c3';
    if(w<480) g.font='600 10px ui-sans-serif,system-ui,sans-serif'; g.fillText('your phone',L.phone.x,L.gy+22); g.fillText(w<480?'ground station':'ground station (schematic)',L.gs.x,L.gs.y+22); g.fillText('network',L.net.x,L.net.y+22);
    if(best&&!ghost){ g.fillStyle='#e8eef7'; g.fillText(elTxt(best.el)+' up',sp.x,sp.y-26); }
    // failure marks
    if(fail===2&&t>3.6){ cross(g,L.net.x,L.net.y-66,K==='future'?'#b58cff':'#ff6b8b'); }
    if(fail===null&&t>3.6&&K!=='skyonly'&&K!=='low'){ tick(g,L.net.x,L.net.y-66,'#6ee79a'); }
    if(K==='low'&&t>3.6){ g.fillStyle='#f5c26b'; g.font='700 18px ui-sans-serif'; g.fillText('~',L.net.x,L.net.y-60); }
  }
  function drawPulse(g,a,b,p,col,mode,t,leg){
    var n=mode==='data'?3:mode==='voice'?5:1; for(var k=0;k<n;k++){ var q=p-k*(mode==='voice'?0.09:0.14); if(q<=0||q>=1) continue; var x=lerp(a[0],b[0],q), y=lerp(a[1],b[1],q);
      g.fillStyle=mode==='voice'?'rgba(181,140,255,.95)':col; g.shadowColor=g.fillStyle; g.shadowBlur=10; g.globalAlpha=1-k*0.2;
      if(mode==='text'){ g.fillRect(x-7,y-5,14,10); g.strokeStyle='#06101c'; g.lineWidth=1.2; g.beginPath(); g.moveTo(x-7,y-5); g.lineTo(x,y+1); g.lineTo(x+7,y-5); g.stroke(); }
      else { g.beginPath(); g.arc(x,y,mode==='voice'?3:4,0,7); g.fill(); } g.globalAlpha=1; g.shadowBlur=0; }
  }
  function cross(g,x,y,c){ g.strokeStyle=c; g.lineWidth=3.5; g.lineCap='round'; g.beginPath(); g.moveTo(x-8,y-8); g.lineTo(x+8,y+8); g.moveTo(x+8,y-8); g.lineTo(x-8,y+8); g.stroke(); g.lineCap='butt'; }
  function tick(g,x,y,c){ g.strokeStyle=c; g.lineWidth=3.5; g.lineCap='round'; g.beginPath(); g.moveTo(x-8,y); g.lineTo(x-2,y+7); g.lineTo(x+9,y-8); g.stroke(); g.lineCap='butt'; }
  function drawPhone(g,x,y,t){ g.fillStyle='#e8eef7'; rr(g,x-9,y-30,18,30,3); g.fill(); g.fillStyle='#0a1424'; rr(g,x-7,y-27,14,22,2); g.fill();
    g.fillStyle='#ff4d6d'; g.beginPath(); g.arc(x,y+2,4.5,0,7); g.fill(); g.strokeStyle='rgba(255,77,109,.5)'; g.lineWidth=1.5; g.beginPath(); g.arc(x,y+2,8+3*Math.sin(t*3),0,7); g.stroke(); }
  function rr(g,x,y,w,h,r){ g.beginPath(); g.moveTo(x+r,y); g.arcTo(x+w,y,x+w,y+h,r); g.arcTo(x+w,y+h,x,y+h,r); g.arcTo(x,y+h,x,y,r); g.arcTo(x,y,x+w,y,r); g.closePath(); }
  function drawSat(g,x,y,col,ghost,bad){ g.save(); g.translate(x,y); g.rotate(-0.4); g.globalAlpha=ghost?.35:1; g.fillStyle=bad?'#ff6b8b':col; g.fillRect(-26,-4,15,8); g.fillRect(11,-4,15,8); g.fillStyle='#e8eef7'; g.fillRect(-9,-8,18,16); g.strokeStyle='#06101c'; g.lineWidth=1; g.strokeRect(-9,-8,18,16); g.restore(); g.globalAlpha=1; }
  function drawGS(g,x,y){ g.strokeStyle='#e8eef7'; g.lineWidth=2.5; g.beginPath(); g.moveTo(x,y); g.lineTo(x,y-16); g.stroke(); g.beginPath(); g.arc(x,y-20,13,Math.PI*0.15,Math.PI*0.85,false); g.stroke(); g.fillStyle='#e8eef7'; g.beginPath(); g.arc(x,y-30,2.5,0,7); g.fill(); }
  function drawNet(g,x,y,r){ g.strokeStyle='#e8eef7'; g.lineWidth=2.5; g.beginPath(); g.moveTo(x,y); g.lineTo(x,y-26); g.stroke(); g.lineWidth=2; for(var k=1;k<=2;k++){ g.beginPath(); g.arc(x,y-28,6*k,Math.PI*1.2,Math.PI*1.8); g.stroke(); g.beginPath(); g.arc(x,y-28,6*k,Math.PI*0.2,Math.PI*0.8); g.stroke(); } g.fillStyle='#e8eef7'; g.beginPath(); g.arc(x,y-28,2.5,0,7); g.fill(); }
  document.addEventListener('visibilitychange',function(){ if(!document.hidden&&A.res&&!reduce){ var t=(performance.now()-A.t0)/1000; if(t<A.total+6){ cancelAnimationFrame(A.raf); (function loop(){ var tt=(performance.now()-A.t0)/1000; drawAnim(tt); if(tt<A.total+6) A.raf=requestAnimationFrame(loop); })(); } } });

  /* ---------- share card ---------- */
  var logoImg=new Image(); logoImg.src=ROOT+'assets/logo.svg';
  var shareText='', shareLink='';
  function wrap(g,text,x,y,maxW,lh,maxLines){ var words=text.split(' '), line='', n=0; for(var i=0;i<words.length;i++){ var test=line?line+' '+words[i]:words[i]; if(g.measureText(test).width>maxW&&line){ g.fillText(line,x,y); y+=lh; line=words[i]; if(++n>=maxLines-1&&i<words.length-1){ var rest=words.slice(i).join(' '); while(g.measureText(rest+'…').width>maxW&&rest.length>3) rest=rest.slice(0,-1); g.fillText(rest+'…',x,y); return y+lh; } } else line=test; } g.fillText(line,x,y); return y+lh; }
  function buildShare(r){
    if(S.res!==r) return;
    var cv=$('lab-card'), g=cv.getContext('2d'), W=1200, H=630, K=KIND[r.kind], hue={connect:'#6ee79a',low:'#f5c26b',nosat:'#ff6b8b',noservice:'#ff6b8b',future:'#b58cff',skyonly:'#b58cff'}[r.kind];
    var done=function(){
      g.fillStyle='#070b14'; g.fillRect(0,0,W,H); var rg=g.createRadialGradient(W*0.9,0,0,W*0.9,0,700); rg.addColorStop(0,'rgba(94,200,255,.18)'); rg.addColorStop(1,'rgba(94,200,255,0)'); g.fillStyle=rg; g.fillRect(0,0,W,H);
      // map panel
      var mx=40,my=118,mw=560,mh=420; g.save(); rr(g,mx,my,mw,mh,18); g.clip(); g.translate(mx,my);
      var proj=projFor(mw,mh,Math.min(5,Math.max(2.2,M.k)),S.pin.lon,S.pin.lat); drawMap(g,mw,mh,proj,{tint:true,prov:r.id,sats:fleetNow(r.id,r.ms),pin:S.pin,pulse:6}); g.restore();
      g.strokeStyle='rgba(255,255,255,.18)'; g.lineWidth=2; rr(g,mx,my,mw,mh,18); g.stroke();
      // header
      if(logoImg.complete&&logoImg.naturalWidth) g.drawImage(logoImg,40,28,64,64);
      g.textBaseline='alphabetic'; g.textAlign='left'; g.fillStyle='#fff'; g.font='600 34px "Inter Tight",ui-sans-serif,system-ui,sans-serif'; g.fillText('Full',116,72); var fw=g.measureText('Full').width; g.fillStyle='#5ec8ff'; g.fillText('Duplex',116+fw,72);
      g.textAlign='right'; g.fillStyle='#9fb0c3'; g.font='600 22px "Inter Tight",ui-sans-serif,system-ui,sans-serif'; g.fillText('LAB · WOULD MY PHONE CONNECT HERE?',W-40,68); g.textAlign='left';
      // right column
      var x=640, y=170; g.fillStyle=hue; g.font='700 22px ui-sans-serif,system-ui,sans-serif'; g.fillText((r.never?'Out of reach':K.b).toUpperCase(),x,y); y+=20;
      g.fillStyle='#fff'; g.font='600 50px "Inter Tight",ui-sans-serif,system-ui,sans-serif';
      var head={connect:'Likely yes. A satellite is overhead.',low:'It might struggle. The satellite is low.',nosat:r.never?'Out of reach for these satellites.':'Not right now. No satellite high enough.',noservice:'No live service here.',future:'Voice calls aren’t live yet.',skyonly:'A satellite is overhead.'}[r.kind];
      y=wrap(g,head,x,y+50,520,56,3); y+=6;
      g.fillStyle='#e8eef7'; g.font='600 30px "Inter Tight",ui-sans-serif,system-ui,sans-serif'; y=wrap(g,shareLabel(),x,y+14,520,36,2);
      g.fillStyle='#9fb0c3'; g.font='500 24px ui-sans-serif,system-ui,sans-serif'; g.fillText(fmtTime(r.ms),x,y+4); y+=38;
      g.fillStyle=r.p.color; g.beginPath(); g.arc(x+8,y-8,8,0,7); g.fill(); g.fillStyle='#e8eef7'; g.fillText(r.p.short+' · '+MODES[r.mode].s,x+26,y);
      if(r.best){ y+=40; g.fillStyle='#9fb0c3'; g.font='500 22px ui-sans-serif,system-ui,sans-serif'; g.fillText('Best satellite '+elTxt(r.best.el)+' up · light-travel ≈ '+Math.max(1,Math.round(4*r.best.range/C*1000))+' ms (approx.)',x,y); }
      // footer
      g.fillStyle='rgba(255,255,255,.08)'; g.fillRect(0,H-70,W,70); g.fillStyle='#fff'; g.font='600 24px "Inter Tight",ui-sans-serif,system-ui,sans-serif'; g.textAlign='left'; g.fillText('Built on Full Duplex Lab · fullduplexhq.com/lab/phone-connect',40,H-30);
      g.textAlign='right'; g.fillStyle='#9fb0c3'; g.font='500 18px ui-sans-serif,system-ui,sans-serif'; g.fillText('Illustrative, not a guarantee of service',W-40,H-30); g.textAlign='left';
      // buttons
      var label=shareLabel();
      shareText='Would my phone connect '+(S.pin.kind==='spot'?'at '+label:label)+'? '+head.replace(/\.$/,'')+'. '+r.p.short+', '+fmtTime(r.ms)+'. Illustrative. Built on Full Duplex Lab:';
      shareLink=D.share_url+'?utm_source=x&utm_medium=social&utm_campaign=lab-phone-connect&utm_content='+r.kind;
      $('lab-sh-x').href='https://x.com/intent/post?text='+encodeURIComponent(shareText)+'&url='+encodeURIComponent(shareLink)+'&via='+encodeURIComponent(D.x);
      cv.toBlob(function(b){ if(!b) return; if(S.blobUrl) URL.revokeObjectURL(S.blobUrl); S.blobUrl=URL.createObjectURL(b); S.blob=b; $('lab-sh-dl').href=S.blobUrl;
        var nat=$('lab-sh-native'); if(navigator.canShare&&navigator.share){ try{ var f=new File([b],'full-duplex-lab-phone-connect.png',{type:'image/png'}); if(navigator.canShare({files:[f]})){ nat.hidden=false; S.file=f; } }catch(e){} } },'image/png');
      $('lab-share').hidden=false; var sc=$('lab-sh-st'); sc.textContent='';
    };
    var go=function(){ try{ done(); }catch(e){ $('lab-share').hidden=true; } };
    if(document.fonts&&document.fonts.load){ document.fonts.load('600 30px "Inter Tight"').then(go,go); } else go();
  }
  $('lab-sh-native').addEventListener('click',function(){ if(!S.file) return; navigator.share({files:[S.file],text:shareText,url:shareLink}).catch(function(){}); });
  $('lab-sh-copy').addEventListener('click',function(){ var st=$('lab-sh-st'), t=shareText+' '+shareLink;
    if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function(){ st.textContent='Copied.'; },function(){ st.textContent='Couldn’t copy. Select and copy the text from the X button instead.'; });
    else st.textContent='Copying isn’t available in this browser. Use the X button or save the image.'; });
  $('lab-sh-x').addEventListener('click',function(){ if($('lab-sh-x').getAttribute('href')==='#') return false; });

  /* ---------- go ---------- */
  sizeMap(); drawMapNow && 0; track('lab_view',{}); updateGo(); loadAll();
  window.fdLab={state:S,run:run,dropPin:dropPin,select:selectProv};
})();
