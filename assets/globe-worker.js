/* Full Duplex live globe worker: the "Everything in orbit" layer and "What's over me right now" (Satellites page).
   Runs SGP4 (satellite.js) for every satellite off the main thread, so the page stays responsive on phones.
   Reads only our own cached files (data/gp-orbit.json, data/gp-fleets.json). The observer position it is given
   for "What's over me" stays in this worker in the browser: it is never stored or sent anywhere. */
var S=[], ready=false, RE=6371, R=Math.PI/180;
function rec(o){ try{ return satellite.json2satrec(o); }catch(e){ return null; } }
function omm(r,ref,name){ return {OBJECT_NAME:name,OBJECT_ID:r[3],EPOCH:new Date(ref+r[4]*864e5).toISOString().replace('Z',''),MEAN_MOTION:r[5],
  ECCENTRICITY:r[6],INCLINATION:r[7],RA_OF_ASC_NODE:r[8],ARG_OF_PERICENTER:r[9],MEAN_ANOMALY:r[10],EPHEMERIS_TYPE:0,CLASSIFICATION_TYPE:'U',
  NORAD_CAT_ID:r[1],ELEMENT_SET_NO:999,REV_AT_EPOCH:0,BSTAR:r[11],MEAN_MOTION_DOT:r[12],MEAN_MOTION_DDOT:r[13]}; }
function init(base){
  importScripts(base+'assets/vendor/satellite.min.js');
  Promise.all([fetch(base+'data/gp-orbit.json').then(function(r){ return r.json(); }), fetch(base+'data/gp-fleets.json').then(function(r){ return r.json(); })]).then(function(a){
    var O=a[0], F=a[1], seen={}, nets=[], meta=[];
    // phone-capable fleets first (CelesTrak SATCAT lists them as working), then every broadband satellite not already in them
    F.fleets.forEach(function(f){ var ni=nets.length; nets.push({k:f.id,net:f.net,l:f.label,phone:true,n:0});
      f.objects.forEach(function(o){ var x=rec(o); if(!x) return; seen[o.NORAD_CAT_ID]=1; nets[ni].n++; S.push({r:x,phone:1});
        meta.push([o.OBJECT_NAME,ni,o.LAUNCH_DATE||o.OBJECT_ID]); }); });
    var ref=Date.parse(O.epoch_ref), base2=nets.length;
    O.nets.forEach(function(n){ nets.push({k:n.net,net:n.net,l:n.label,phone:false,n:0}); });
    O.sats.forEach(function(r){ if(seen[r[1]]) return; var x=rec(omm(r,ref,r[2])); if(!x) return; nets[base2+r[0]].n++; S.push({r:x,phone:0}); meta.push([r[2],base2+r[0],r[3]]); });
    ready=true; postMessage({type:'meta',meta:meta,nets:nets,orbit_at:O.fetched_at,fleets_at:F.fetched_at});
  }).catch(function(e){ postMessage({type:'error',msg:String(e)}); });
}
function at(i,d,gm){ var p=satellite.propagate(S[i].r,d); if(!p||!p.position||isNaN(p.position.x)) return null; return satellite.eciToEcf(p.position,gm); }
// quick spherical test first (is it anywhere near above the horizon?), then satellite.js look angles for the ones that are
function up(obs){ var c=Math.cos(obs.latitude); return [c*Math.cos(obs.longitude),c*Math.sin(obs.longitude),Math.sin(obs.latitude)]; }
function near(o,e){ var dx=e.x-o[0]*RE, dy=e.y-o[1]*RE, dz=e.z-o[2]*RE; return dx*o[0]+dy*o[1]+dz*o[2]>-0.05*Math.sqrt(dx*dx+dy*dy+dz*dz); }
function look(obs,e){ return satellite.ecfToLookAngles(obs,e); }
function positions(t,obs){
  var n=S.length, b=new Float32Array(n*5), d=new Date(t), gm=satellite.gstime(d), over=null, list=[], np=0, nabove=0, o=obs&&up(obs);
  for(var i=0;i<n;i++){ var p=satellite.propagate(S[i].r,d); if(!p||!p.position||isNaN(p.position.x)){ b[i*5+3]=0; continue; }
    var e=satellite.eciToEcf(p.position,gm), m=Math.sqrt(e.x*e.x+e.y*e.y+e.z*e.z), v=p.velocity;
    b[i*5]=e.x/m; b[i*5+1]=e.y/m; b[i*5+2]=e.z/m; b[i*5+3]=m/RE; b[i*5+4]=Math.sqrt(v.x*v.x+v.y*v.y+v.z*v.z);
    if(obs&&near(o,e)){ var l=look(obs,e); if(l.elevation>0){ nabove++; if(S[i].phone) np++; list.push([i,l.elevation/R,l.azimuth/R,l.rangeSat]); } } }
  if(obs){ list.sort(function(a,b){ return a[3]-b[3]; }); over={n:nabove,phone:np,near:list.slice(0,5),phone25:list.filter(function(x){ return S[x[0]].phone&&x[1]>=25; }).length,
    nearPhone:list.filter(function(x){ return S[x[0]].phone; }).slice(0,1)}; }
  postMessage({type:'pos',t:t,buf:b,over:over},[b.buffer]);
}
// next phone-capable satellite climbing through minEl: scan ahead in 20 s steps (up to 6 hours), then narrow it to a second
function nextRise(t,obs,minEl){
  var ph=[], i; for(i=0;i<S.length;i++) if(S[i].phone) ph.push(i);
  var o=up(obs); function el(i,ms){ var d=new Date(ms), e=at(i,d,satellite.gstime(d)); return !e?-90:near(o,e)?look(obs,e).elevation/R:-10; }
  var prev=ph.map(function(i){ return el(i,t); }), step=20000;
  for(var k=1;k<=1080;k++){ var tk=t+k*step;
    for(var j=0;j<ph.length;j++){ var now=el(ph[j],tk);
      if(now>=minEl&&prev[j]<minEl){ var lo=tk-step, hi=tk; while(hi-lo>1000){ var mid=(lo+hi)/2; if(el(ph[j],mid)>=minEl) hi=mid; else lo=mid; }
        // highest point of this pass, for the list
        var top=now, tt=hi; for(var q=1;q<40;q++){ var e2=el(ph[j],hi+q*10000); if(e2<top) break; top=e2; tt=hi+q*10000; }
        postMessage({type:'next',from:t,at:hi,i:ph[j],peak:top,peakAt:tt}); return; }
      prev[j]=now; } }
  postMessage({type:'next',from:t,at:null});
}
onmessage=function(m){ var d=m.data;
  if(d.cmd==='init') return init(d.base);
  if(!ready) return;
  var obs=d.obs?{latitude:d.obs.lat*R,longitude:d.obs.lon*R,height:0}:null;
  if(d.cmd==='pos') positions(d.t,obs);
  else if(d.cmd==='next') nextRise(d.t,obs,d.minEl||25);
};
