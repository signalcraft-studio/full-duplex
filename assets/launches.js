/* Full Duplex launch tracker: countdowns, local times, launch filters. No libraries, no trackers. */
(function(){
  // Launch times are written by scripts/build.py from one UTC value: UTC, UK (GMT/BST) and launch-site time.
  // No browser time-zone conversion here, so every visitor sees the same three labelled lines.
  // Launch time is one line built by scripts/build.py from one UTC value (UTC · UK · launch site). LW = launch window.
  function lines(el,tl){
    if(!el||!tl)return; el.textContent=''; var tm=document.createElement('time'); tm.className='tz1';
    tl.split(' · ').forEach(function(x,i){
      if(i)tm.appendChild(document.createTextNode(' · '));
      var sp=document.createElement('span');
      if(x.indexOf('LW ')===0){var ab=document.createElement('abbr'); ab.title='Launch window'; ab.textContent='LW'; sp.appendChild(ab); x=x.slice(2);}
      var d=x.indexOf(') '); // a local date after the zone wraps as its own piece
      sp.appendChild(document.createTextNode(d<0?x:x.slice(0,d+1))); tm.appendChild(sp);
      if(d>=0){var s2=document.createElement('span'); s2.textContent=x.slice(d+2); tm.appendChild(document.createTextNode(' ')); tm.appendChild(s2);}
    });
    el.appendChild(tm);
  }
  function pad(n){return (n<10?'0':'')+n;}
  function left(ms){
    var s=Math.floor(ms/1000),d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);
    return 'T− '+(d?d+'d ':'')+pad(h)+'h '+pad(m)+'m '+pad(s%60)+'s';
  }
  var card=document.querySelector('.nextlaunch'), queue=[];
  if(card){try{queue=JSON.parse(card.getAttribute('data-queue'))||[];}catch(e){}}
  // If the first launch in the card has passed (the page is rebuilt a few times a day), roll on to the next one.
  function roll(){
    var now=Date.now();
    while(queue.length>1&&new Date(queue[0].n).getTime()<now-3*3600e3)queue.shift();
    if(!card||!queue.length)return;
    var q=queue[0], t=card.querySelector('.nl-title');
    if(t.textContent!==q.m){
      t.textContent=q.m; card.querySelector('.nl-rocket').textContent=q.r||''; card.querySelector('.nl-pad').textContent=q.p||'';
      lines(card.querySelector('.nl-when'),q.tl); var tm=card.querySelector('.nl-when time'); if(tm)tm.setAttribute('datetime',q.n);
      card.querySelector('.nl-cd').setAttribute('data-countdown',q.n);
      var tg=card.querySelector('.nl-tag .ltag'); if(tg){tg.textContent=q.t; tg.className='ltag l-'+q.c;}
      var cal=card.querySelector('.nl-links a[download]'); if(cal)cal.remove();
      if(q.pay) fillPay(card,q.pay);
    }
  }
  var cds=[].slice.call(document.querySelectorAll('[data-countdown]')), main=card&&card.querySelector('.nl-cd'), prevMs=null;
  function tick(){
    roll(); var now=Date.now();
    if(main){ // launch moment: tell the orbit view (assets/orbits.js) when the countdown reaches zero
      var mm=new Date(main.getAttribute('data-countdown')).getTime()-now;
      if(prevMs!==null&&prevMs>0&&mm<=0){try{document.dispatchEvent(new CustomEvent('fd:liftoff',{detail:{net:main.getAttribute('data-countdown')}}));}catch(e){}}
      prevMs=mm;
    }
    cds.forEach(function(el){
      var ms=new Date(el.getAttribute('data-countdown')).getTime()-now;
      el.textContent= ms>0 ? left(ms) : (ms>-3*3600e3 ? 'Launch window open: check the status' : 'Launched or moved: data refreshes several times a day');
      el.classList.toggle('nl-cd-copy', ms<=0);
    });
  }
  if(cds.length){tick(); setInterval(tick,1000);}

  function fillPay(card,pay){
    var pan=card.querySelector('#nl-panel-payload'); if(!pan||!pay) return;
    var h=pan.querySelector('.pb-h'), d=pan.querySelector('.pb-d'), fact=pan.querySelector('.pb-fact'), meta=pan.querySelector('.pb-meta');
    if(h) h.textContent=pay.h||'';
    if(d){ if(pay.d){ d.textContent=pay.d; d.hidden=false; } else { d.textContent=''; d.hidden=true; } }
    if(fact){
      if(pay.ft){ fact.hidden=false; fact.textContent=''; fact.appendChild(document.createTextNode(pay.ft+(pay.fl?' ':'')));
        if(pay.fu&&pay.fl){var a=document.createElement('a'); a.href=pay.fu; a.textContent=pay.fl; fact.appendChild(a);} }
      else { fact.textContent=''; fact.hidden=true; }
    }
    if(meta){ var src=pay.u?null:'Launch Library 2'; meta.textContent='';
      if(pay.o) meta.appendChild(document.createTextNode('Heading to '+pay.o+' · '));
      meta.appendChild(document.createTextNode('Source: '));
      if(pay.u){var a=document.createElement('a'); a.href=pay.u; a.textContent='Launch Library 2'; meta.appendChild(a);}
      else meta.appendChild(document.createTextNode('Launch Library 2')); }
  }
  function bindTabs(root){
    var tabs=[].slice.call(root.querySelectorAll('[role=tab]')); if(!tabs.length) return;
    root.classList.add('js-nl');
    function select(btn){
      tabs.forEach(function(t){
        var on=t===btn; t.setAttribute('aria-selected',String(on)); t.tabIndex=on?0:-1;
        var pan=document.getElementById(t.getAttribute('aria-controls')); if(pan) pan.hidden=!on;
      });
    }
    tabs.forEach(function(t){ t.addEventListener('click',function(){ select(t); }); });
    var list=root.querySelector('[role=tablist]');
    if(list) list.addEventListener('keydown',function(e){
      var i=tabs.findIndex(function(t){return t.getAttribute('aria-selected')==='true';}), n=i;
      if(e.key==='ArrowRight'||e.key==='ArrowDown') n=(i+1)%tabs.length;
      else if(e.key==='ArrowLeft'||e.key==='ArrowUp') n=(i-1+tabs.length)%tabs.length;
      else if(e.key==='Home') n=0;
      else if(e.key==='End') n=tabs.length-1;
      else return;
      e.preventDefault(); select(tabs[n]); tabs[n].focus();
    });
  }
  if(card) bindTabs(card);
  function cueBoard(){
    document.querySelectorAll('.d-board .tablewrap').forEach(function(w){
      var need=w.scrollWidth>w.clientWidth+2;
      w.classList.toggle('is-scroll',need);
      var hint=w.parentNode&&w.parentNode.querySelector('.d-scrollhint');
      if(need&&!hint){ hint=document.createElement('p'); hint.className='d-scrollhint'; hint.textContent='Swipe sideways for the rest of the table'; w.parentNode.insertBefore(hint,w); }
      else if(!need&&hint) hint.remove();
    });
  }
  if(document.querySelector('.d-board .tablewrap')){ cueBoard(); addEventListener('resize',function(){ cueBoard(); }); }

  // "What's on board": flip a launch card to its payload side (button, keyboard and screen-reader friendly).
  var flips=[].slice.call(document.querySelectorAll('.flip'));
  if(flips.length){
    document.body.classList.add('flipready');
    flips.forEach(function(f){
      var front=f.querySelector('.front'), back=f.querySelector('.back'), open=f.querySelector('.flipbtn'), close=f.querySelector('.flipback');
      open.setAttribute('aria-controls',back.id);
      function set(on){
        f.classList.toggle('on',on); open.setAttribute('aria-expanded',String(on));
        back.inert=!on; front.inert=on; back.setAttribute('aria-hidden',String(!on)); front.setAttribute('aria-hidden',String(on));
        (on?close:open).focus({preventScroll:true});
      }
      back.inert=true; back.setAttribute('aria-hidden','true');
      open.addEventListener('click',function(){set(true);}); close.addEventListener('click',function(){set(false);});
      f.addEventListener('keydown',function(e){if(e.key==='Escape'&&f.classList.contains('on'))set(false);});
    });
  }
  // Filters on /launches/
  var list=document.getElementById('launch-list'); if(!list)return;
  var chips=[].slice.call(document.querySelectorAll('.chip[data-who]')), items=[].slice.call(list.querySelectorAll('li.launch')), more=document.getElementById('launch-more');
  var count=document.getElementById('l-count'), empty=document.getElementById('l-empty');
  var DEF='phone', allB=document.getElementById('l-all');
  if(allB)allB.addEventListener('click',function(){apply('all',true);var c=document.querySelector('.chip[data-who=all]');if(c)c.focus({preventScroll:true});});
  function apply(k,push){
    var n=0;
    items.forEach(function(li){var on=k==='all'||(' '+li.getAttribute('data-who')+' ').indexOf(' '+k+' ')>-1; li.hidden=!on; if(on)n++;});
    chips.forEach(function(c){c.setAttribute('aria-pressed',String(c.getAttribute('data-who')===k));});
    count.textContent=n+(n===1?' launch':' launches');
    if(more){var hid=more.querySelectorAll('li.launch:not([hidden])').length; if(k!=='all'&&hid)more.open=true; more.hidden=!hid; more.querySelector('summary').textContent='Show '+hid+' more launch'+(hid===1?'':'es');}
    empty.hidden=n>0; if(!n)empty.textContent=empty.getAttribute('data-empty-'+k)||empty.getAttribute('data-empty');
    if(allB){allB.hidden=k==='all'; allB.textContent='Show all '+items.length+' launches';}
    if(push){try{history.replaceState(null,'',k===DEF?location.pathname:'#'+k);}catch(e){}}
  }
  chips.forEach(function(c){c.addEventListener('click',function(){apply(c.getAttribute('data-who'),true);});});
  /* Opens on "Phone satellites" (UAT 14 Nov 2026); #all, the All chip or the "Show all" button bring every launch back. */
  var h=location.hash.slice(1); apply(h&&chips.some(function(c){return c.getAttribute('data-who')===h;})?h:DEF,false);
})();
