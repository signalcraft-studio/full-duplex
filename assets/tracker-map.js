/* Full Duplex D2C tracker map. Data: data/tracker.json (single source of truth). */
(function(){
  var box=document.getElementById('fd-map'); if(!box||!window.d3||!window.topojson) return;
  var COL={live:'#6ee79a',trial:'#f5c26b',announced:'#7f93a8'}, NONE='#1f2c44', RANK={live:3,trial:2,announced:1};
  var tip=document.getElementById('fd-map-tip'), multi=document.getElementById('fd-map-multi');
  function esc(t){var d=document.createElement('div');d.innerHTML=t;return d.textContent;}
  function el(tag,cls,txt){var e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e;}
  Promise.all([fetch('../data/tracker.json').then(function(r){return r.json()}),fetch('../assets/vendor/countries-110m.json').then(function(r){return r.json()}),fetch('../data/map-markers.json').then(function(r){return r.json();}).catch(function(){return {markers:{}};})]).then(function(res){
    var data=res[0], world=res[1], MK=(res[2]&&res[2].markers)||{}, by={}, others=[];
    data.rows.forEach(function(r){ if(r.iso_n3){(by[r.iso_n3]=by[r.iso_n3]||[]).push(r);} else others.push(r); });
    var W=960,H=480, proj=d3.geoNaturalEarth1().fitExtent([[4,4],[W-4,H-4]],{type:'Sphere'}), path=d3.geoPath(proj);
    var NS='http://www.w3.org/2000/svg', svg=document.createElementNS(NS,'svg');
    svg.setAttribute('viewBox','0 0 '+W+' '+H); svg.setAttribute('aria-hidden','false');
    var feats=topojson.feature(world,world.objects.countries).features.filter(function(f){return f.id!=='010';});
    var sel=null;
    function show(f,p){
      var rows=by[f.id]; if(sel)sel.classList.remove('sel'); sel=p; p.classList.add('sel');
      tip.innerHTML=''; var c=el('div','card'); c.appendChild(el('strong',null,esc(rows[0].country)));
      var ul=el('ul'); rows.forEach(function(r){var li=el('li');li.appendChild(el('span',null,esc(r.operator)+' + '+esc(r.satellite)+': '));li.appendChild(el('span',r.status==='announced'?'ann':r.status,r.status));li.appendChild(el('span',null,'. '+esc(r.services)));ul.appendChild(li);});
      c.appendChild(ul); tip.appendChild(c);
    }
    feats.forEach(function(f){
      var p=document.createElementNS(NS,'path'); p.setAttribute('d',path(f)||''); p.setAttribute('class','c');
      var rows=by[f.id], best=null;
      if(rows){ rows.forEach(function(r){ if(!best||RANK[r.status]>RANK[best]) best=r.status; });
        p.setAttribute('fill',COL[best]); p.classList.add('has'); p.setAttribute('tabindex','0'); p.setAttribute('role','button');
        p.setAttribute('aria-label',esc(rows[0].country)+': '+best+'. '+rows.map(function(r){return esc(r.operator)+' with '+esc(r.satellite)+', '+r.status}).join('; '));
        p.addEventListener('mouseenter',function(){show(f,p)}); p.addEventListener('click',function(){show(f,p)}); p.addEventListener('focus',function(){show(f,p)});
        p.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();show(f,p);}});
        var t=document.createElementNS(NS,'title'); t.textContent=esc(rows[0].country)+': '+best; p.appendChild(t);
      } else { p.setAttribute('fill',NONE); p.setAttribute('aria-hidden','true'); }
      svg.appendChild(p);
    });
    // tiny tracker countries with no shape in the 110m atlas: a marker dot at the position in data/map-markers.json
    var shapeIds={}; feats.forEach(function(f){shapeIds[f.id]=1;});
    var marked=[], unmarked=[];
    Object.keys(by).forEach(function(id){
      if(shapeIds[id]) return;
      var rows=by[id], ll=MK[id]; if(!ll){ unmarked.push(rows[0].country); return; }
      var best=null; rows.forEach(function(r){ if(!best||RANK[r.status]>RANK[best]) best=r.status; });
      var xy=proj([ll[1],ll[0]]); if(!xy) return;
      var g=document.createElementNS(NS,'g'); g.setAttribute('class','mk');
      var ring=document.createElementNS(NS,'circle'), dot=document.createElementNS(NS,'circle'), hit=document.createElementNS(NS,'circle');
      [ring,dot,hit].forEach(function(c){c.setAttribute('cx',xy[0].toFixed(1)); c.setAttribute('cy',xy[1].toFixed(1));});
      ring.setAttribute('r','11'); ring.setAttribute('class','mk-ring'); ring.setAttribute('stroke',COL[best]);
      dot.setAttribute('r','6.5'); dot.setAttribute('class','mk-dot'); dot.setAttribute('fill',COL[best]);
      hit.setAttribute('r','26'); hit.setAttribute('class','mk-hit');
      g.appendChild(ring); g.appendChild(dot); g.appendChild(hit);
      g.setAttribute('tabindex','0'); g.setAttribute('role','button');
      var label=esc(rows[0].country)+': '+best+'. '+rows.map(function(r){return esc(r.operator)+' with '+esc(r.satellite)+', '+r.status}).join('; ');
      g.setAttribute('aria-label',label);
      var t=document.createElementNS(NS,'title'); t.textContent=esc(rows[0].country)+': '+best; g.appendChild(t);
      var f={id:id};
      g.addEventListener('mouseenter',function(){show(f,g)}); g.addEventListener('click',function(){show(f,g)}); g.addEventListener('focus',function(){show(f,g)});
      g.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();show(f,g);}});
      svg.appendChild(g); marked.push(rows[0].country);
    });
    box.appendChild(svg);
    // keep markers and their tap area a usable size on screen (the SVG shrinks on small screens)
    function sizeMarks(){ var w=svg.getBoundingClientRect().width; if(!w) return; var k=W/w, mob=w<600;
      svg.querySelectorAll('g.mk').forEach(function(g){
        g.querySelector('.mk-dot').setAttribute('r',((mob?5:5.5)*k).toFixed(2));
        g.querySelector('.mk-ring').setAttribute('r',((mob?8.5:9.5)*k).toFixed(2));
        g.querySelector('.mk-hit').setAttribute('r',(Math.max(13,22)*k).toFixed(2)); }); }
    sizeMarks(); addEventListener("resize",sizeMarks);
    var legend=document.querySelector('.maplegend');
    if(marked.length&&legend&&!legend.querySelector('.k-marker')){ var sp=el('span'); sp.appendChild(el('i','k-marker')); sp.appendChild(document.createTextNode(' Dot = small island country (no outline)')); legend.appendChild(sp); legend.removeAttribute('aria-hidden'); }
    tip.textContent=marked.length?'Tap or hover a coloured country or dot for details.':'Tap or hover a coloured country for details.';
    if(others.length){ multi.appendChild(el('p',null,'Not shown on the map (multi-country or non-country rows):')); var ul=el('ul');
      others.forEach(function(r){var li=el('li');li.appendChild(el('strong',null,esc(r.satellite)));li.appendChild(el('span',null,' ('+esc(r.country)+', '+esc(r.operator)+'): '));li.appendChild(el('span',r.status==='announced'?'ann':r.status,r.status));li.appendChild(el('span',null,'. '+esc(r.services)));ul.appendChild(li);});
      multi.appendChild(ul); }
  }).catch(function(){ tip.textContent='The map could not load. All the data is in the deals below.'; });
})();
