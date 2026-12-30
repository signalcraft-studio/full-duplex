/* This week in orbit: lazy-load the clip near the viewport, play only when allowed, pause control. */
(function(){
  var box=document.querySelector('.ow'); if(!box) return;
  var v=box.querySelector('video'), btn=box.querySelector('.ow-toggle'); if(!v||!btn) return;
  var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  var loaded=false, userPaused=false;
  function load(){ if(loaded) return; loaded=true; var s=v.querySelector('source'); if(s&&s.dataset.src){ s.src=s.dataset.src; v.load(); } }
  function label(){ btn.textContent=v.paused?'Play the clip':'Pause the clip'; btn.setAttribute('aria-pressed', v.paused?'false':'true'); }
  function play(){ load(); var p=v.play(); if(p&&p.catch) p.catch(function(){}); }
  btn.hidden=false;
  btn.addEventListener('click',function(){ if(v.paused){ userPaused=false; play(); } else { userPaused=true; v.pause(); } });
  v.addEventListener('play',label); v.addEventListener('pause',label); label();
  if(!('IntersectionObserver' in window)){ load(); return; }
  new IntersectionObserver(function(es){
    var vis=es[0].isIntersecting;
    if(vis){ load(); if(!reduce&&!userPaused) play(); }
    else if(!v.paused){ v.pause(); }
  },{rootMargin:'200px 0px',threshold:0.25}).observe(v);
})();
