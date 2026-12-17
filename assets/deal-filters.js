/* Deal-card filters on the tracker. All cards are in the HTML. Without JS,
   every card is visible. With JS, the first 9 show until “Show all” or a
   filter, search or sort needs the rest. */
(function(){
  var grid=document.getElementById('deals-grid')||document.querySelector('#deals .deals-grid');
  if(!grid) return;
  var moreBtn=document.getElementById('deals-more-btn');
  var count=document.getElementById('deals-count');
  var statusBtns=[].slice.call(document.querySelectorAll('#deals [data-deal-status]'));
  var provBtns=[].slice.call(document.querySelectorAll('#deals [data-deal-provider]'));
  var q=document.getElementById('t-q');
  var reg=document.getElementById('t-reg');
  var sort=document.getElementById('t-sort');
  var extras=[].slice.call(grid.querySelectorAll('.deal-extra'));
  var status='all', prov='all', expanded=false;
  var order=[].slice.call(grid.querySelectorAll('.deal'));
  var total=order.length;
  var RANK={live:0,trial:1,announced:2};

  var params=new URLSearchParams(location.search);
  if(q && params.get('q')) q.value=params.get('q');
  if(params.get('status')) status=params.get('status');
  if(params.get('provider')) prov=params.get('provider');
  if(reg && params.get('region')) reg.value=params.get('region');

  function needAll(){
    var s=sort && sort.value && sort.value!=='default';
    var term=q && q.value.trim();
    var r=reg && reg.value;
    return status!=='all'||prov!=='all'||!!term||!!r||s;
  }
  function expand(){
    if(expanded) return;
    extras.forEach(function(c){ c.hidden=false; });
    expanded=true;
    if(moreBtn){ moreBtn.setAttribute('aria-expanded','true'); moreBtn.hidden=true; }
  }
  function apply(){
    if(needAll()) expand();
    var term=q?q.value.trim().toLowerCase():'';
    var r=reg?reg.value:'';
    var s=sort?sort.value:'default';
    var cards=order.slice();
    if(s==='country') cards.sort(function(a,b){ return (a.dataset.country||'').localeCompare(b.dataset.country||''); });
    if(s==='checked') cards.sort(function(a,b){ return (b.dataset.checked||'').localeCompare(a.dataset.checked||''); });
    if(s==='status') cards.sort(function(a,b){ return (RANK[a.dataset.status]||9)-(RANK[b.dataset.status]||9); });
    var n=0;
    cards.forEach(function(c){
      var ok=(status==='all'||c.getAttribute('data-status')===status)
        &&(prov==='all'||c.getAttribute('data-provider')===prov)
        &&(!r||c.getAttribute('data-region')===r)
        &&(!term||c.textContent.toLowerCase().indexOf(term)>-1);
      if(!expanded && c.classList.contains('deal-extra')) ok=false;
      c.hidden=!ok; if(ok) n++;
      grid.appendChild(c);
    });
    statusBtns.forEach(function(b){ b.setAttribute('aria-pressed', String(b.getAttribute('data-deal-status')===status)); });
    provBtns.forEach(function(b){ b.setAttribute('aria-pressed', String(b.getAttribute('data-deal-provider')===prov)); });
    if(count){
      count.textContent = (n===total) ? (n+' deal'+(n===1?'':"s")) : (n+' of '+total+' deals');
    }
    var u=new URLSearchParams();
    if(term) u.set('q', q.value.trim());
    if(status!=='all') u.set('status', status);
    if(prov!=='all') u.set('provider', prov);
    if(r) u.set('region', r);
    history.replaceState(null,'',location.pathname+(u.toString()?'?'+u:'')+location.hash);
  }

  if(moreBtn && extras.length){
    moreBtn.hidden=false;
    extras.forEach(function(c){ c.hidden=true; });
    moreBtn.addEventListener('click', function(){ expand(); apply(); });
  }
  statusBtns.forEach(function(b){ b.addEventListener('click', function(){ status=b.getAttribute('data-deal-status'); apply(); }); });
  provBtns.forEach(function(b){ b.addEventListener('click', function(){ prov=b.getAttribute('data-deal-provider'); apply(); }); });
  if(q) q.addEventListener('input', apply);
  if(reg) reg.addEventListener('change', apply);
  if(sort) sort.addEventListener('change', apply);
  apply();
})();

(function(){
  var openBtn=document.getElementById('embed-open');
  var panel=document.getElementById('embed-panel');
  if(!openBtn || !panel) return;
  var closeBtn=document.getElementById('embed-close');
  var codeEl=document.getElementById('embed-code');
  var linkEl=document.getElementById('embed-link');
  var prevLink=document.getElementById('embed-preview-link');
  var tabs=Array.prototype.slice.call(panel.querySelectorAll('[data-embed-kind]'));
  var KINDS={
    tracker:{
      src:'https://fullduplexhq.com/embed/tracker/',
      rel:'../embed/tracker/',
      title:'Full Duplex direct-to-cell tracker',
      height:'520',
      html:'Data: <a href="https://fullduplexhq.com/tracker/">Full Duplex direct-to-cell tracker</a> (CC BY 4.0)'
    },
    leaderboard:{
      src:'https://fullduplexhq.com/embed/leaderboard/',
      rel:'../embed/leaderboard/',
      title:'Full Duplex direct-to-cell race leaderboard',
      height:'580',
      html:'Data: <a href="https://fullduplexhq.com/tracker/#lb-h">Full Duplex direct-to-cell race leaderboard</a> (CC BY 4.0)'
    }
  };
  function setKind(k){
    var cfg=KINDS[k]||KINDS.tracker;
    if(codeEl) codeEl.value='<iframe src="'+cfg.src+'" title="'+cfg.title+'" width="100%" height="'+cfg.height+'" loading="lazy" style="border:0;border-radius:12px;max-width:100%"></iframe>';
    if(linkEl) linkEl.value=cfg.html;
    if(prevLink) prevLink.setAttribute('href', cfg.rel);
    tabs.forEach(function(b){ b.setAttribute('aria-pressed', String(b.getAttribute('data-embed-kind')===k)); });
  }
  function setOpen(v){
    panel.hidden=!v;
    openBtn.setAttribute('aria-expanded', v?'true':'false');
  }
  openBtn.addEventListener('click', function(){ setOpen(panel.hidden); });
  if(closeBtn) closeBtn.addEventListener('click', function(){ setOpen(false); openBtn.focus(); });
  tabs.forEach(function(b){ b.addEventListener('click', function(){ setKind(b.getAttribute('data-embed-kind')); }); });
  Array.prototype.forEach.call(panel.querySelectorAll('[data-copy-target]'), function(btn){
    btn.addEventListener('click', function(){
      var ta=document.getElementById(btn.getAttribute('data-copy-target'));
      if(!ta) return;
      var orig=btn.textContent;
      function done(){ btn.textContent='Copied'; setTimeout(function(){ btn.textContent=orig; }, 1800); }
      if(navigator.clipboard && navigator.clipboard.writeText){
        navigator.clipboard.writeText(ta.value).then(done, function(){ ta.select(); try{document.execCommand('copy');}catch(e){} done(); });
      } else {
        ta.select(); try{document.execCommand('copy');}catch(e){} done();
      }
    });
  });
})();
