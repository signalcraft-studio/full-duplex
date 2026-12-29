/* Full Duplex home, "the mix": C's scroll story with sticky canvas graphics, in two parts around B's globe (assets/orbital.js).
   Part 1: hero -> your phone -> out of range -> a satellite catches it. Part 2: A's race (one dot per phone-capable satellite, clusters per
   network, date counter, then the partner phones from the tracker) driven by scroll and the rewind bar over sourced milestones ->
   leaderboard -> today's totals. Every number comes from #story-data (race.json, milestones.json, constellations.json, tracker). No libraries.
   Phones (<700px) and prefers-reduced-motion get still frames that change with scroll only; desktop animates only while on screen.
   Play, Pause and Replay sit with the rewind bar under the chart. Pause freezes the race (WCAG 2.2.2).
   Play and Replay run a time-driven pass of the race in place: they must not change scroll position.
   Scroll-driven mode comes back only when the reader scrolls. */
(function(){
  var el=document.getElementById('story-data'); if(!el) return;
  var D; try{D=JSON.parse(el.textContent);}catch(e){return;}
  var RM=matchMedia('(prefers-reduced-motion: reduce)').matches, step=/[?&]step\b/.test(location.search);
  var STILL=RM||(matchMedia('(max-width: 699px)').matches&&!step);
  var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var ms=function(s){return Date.parse(s+'T00:00:00Z');};
  var F=D.f.map(function(f){return {t:ms(f[0]),v:f[1]};}), MS=D.ms.map(function(m){return {t:ms(m[0]),d:m[0],x:m[1],u:m[2],l:m[3]};});
  var F0=F[0].t, T1=F[F.length-1].t, T0=Date.UTC(new Date(Math.min(MS.length?MS[0].t:F0,F0)).getUTCFullYear(),0,1);
  // time axis for scroll and the rewind bar: the first quarter covers the early milestones (before monthly counts start), the rest the counts
  var Q=F0>T0?.25:0;
  function timeOf(u){return u<=Q?T0+(F0-T0)*(Q?u/Q:1):F0+(T1-F0)*(u-Q)/(1-Q);}
  function uOf(tt){return tt<=F0?(Q?Q*(tt-T0)/(F0-T0):0):Q+(1-Q)*(tt-F0)/(T1-F0);}
  var ease=function(x){x=Math.max(0,Math.min(1,x)); return RM?(x>0?1:0):x<.5?2*x*x:1-Math.pow(-2*x+2,2)/2;};
  var cl=function(x){return Math.max(0,Math.min(1,x));};
  function fmt(d,day){var x=new Date(d); return (day?x.getUTCDate()+' ':'')+MON[x.getUTCMonth()]+' '+x.getUTCFullYear();}
  function escH(s){return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  var insts=[];
  [].forEach.call(document.querySelectorAll('section.story .st-wrap'),function(wrap){insts.push(make(wrap));});
  function make(wrap){
    var sec=wrap.parentNode, fig=wrap.querySelector('.st-fig'), cv=fig.querySelector('canvas'), ctx=cv.getContext&&cv.getContext('2d'); if(!ctx) return null;
    sec.classList.add('js');
    var steps=[].slice.call(wrap.querySelectorAll('.st-step')), rw=fig.querySelector('.st-rw'), range=fig.querySelector('input[type=range]'), msEl=fig.querySelector('.st-ms');
    var head=fig.querySelector('.st-racehead'), headD=head&&head.querySelector('.st-rdate'), headN=head&&head.querySelector('.st-rcount');
    var first=steps[0].getAttribute('data-s');
    var W=0,H=0,DPR=1,t=0,last=0,running=false,cur={k:first,p:0},prev=null,fadeT=-1e9,override=null,lastP=-1,paused=!!RM,playBtn=null,pauseBtn=null,replayBtn=null,drive=null,driveP=0,playU=0,playFromU=0,playToU=1,playStartT=0,playDur=0;
    var narrow=function(){return W<700;};
    var landQ=matchMedia('(max-width:899px) and (orientation:landscape)'); // short landscape: each count sits on the same line as its name
    // ---- race layout (A's "race to your phone"), inside a box of the canvas
    var R={s:D.race.s,p:D.race.p,col:{}}, parts=[], emitAt={}, prevN={};
    R.s.forEach(function(s){R.col[s.id]=s.c;});
    function raceTextScale(){
      var root=parseFloat(getComputedStyle(document.documentElement).fontSize)||16;
      return Math.max(1,root/16);
    }
    function hitRect(A,B,pad){pad=pad||0;return A[0]<B[2]+pad&&B[0]<A[2]+pad&&A[1]<B[3]+pad&&B[1]<A[3]+pad;}
    function hitCircle(c,B,pad){var x=Math.max(B[0],Math.min(c.x,B[2])),y=Math.max(B[1],Math.min(c.y,B[3]));return Math.pow(x-c.x,2)+Math.pow(y-c.y,2)<Math.pow(c.r+(pad||0),2);}
    // Rebuilt from the canvas box. Each network keeps its own label area at every date.
    function raceLayout(){
      if(W<=0||H<=0)return;
      var nw=W<700, scale=raceTextScale(), wide=W/H>1.25;
      R.scale=scale;R.nw=nw;R.bw=W;R.bh=H;R.K=1;
      var fs=(nw?12:Math.min(15,Math.max(13,W/55)))*scale,fs2=fs*.96;
      R.fs=fs;R.fs2=fs2;
      var ps=Math.max(9,Math.min(14,W/52));R.ps=ps;
      R.cx=W/2;R.cy=H/2;
      R.rx2=W/2-ps*.4-5;R.ry2=H/2-ps*.6-5;
      var wgt={},tot=0;
      R.s.forEach(function(s){var n=(R.p[s.id]||[]).length;wgt[s.id]=n?Math.max(n,3):0;tot+=wgt[s.id];});
      var a=180-(tot?wgt['starlink-dtc']/tot*360:0)/2;R.phones=[];
      ['starlink-dtc','skylo','lynk','globalstar','ast'].forEach(function(id){var ph=R.p[id]||[],span=tot?wgt[id]/tot*360:0;
        ph.forEach(function(p,i){var th=-(a+span*(i+.5)/ph.length)*Math.PI/180,co=Math.cos(th),si=Math.sin(th);
          // A rounded ring leaves enough room for labels on narrow screens.
          var x=(co<0?-1:1)*Math.pow(Math.abs(co),.65),y=(si<0?-1:1)*Math.pow(Math.abs(si),.65);
          R.phones.push({id:id,l:p[0],st:p[1],x:R.cx+R.rx2*x,y:R.cy+R.ry2*y,i:R.phones.length});});a+=span;});

      var P=wide?{
        'ast':          [.50,.19,.50,.045],
        'starlink-dtc': [.22,.36,.22,.55],
        'globalstar':   [.78,.36,.78,.55],
        'lynk':         [.34,.75,.34,.82],
        'skylo':        [.69,.76,.69,.83]
      }:{
        'ast':          [.50,.155,.50,.06],
        'starlink-dtc': [.26,.315,.26,.43],
        'globalstar':   [.74,.315,.74,.43],
        'lynk':         [.27,.72,.27,.775],
        'skylo':        [.73,.72,.73,.775]
      };
      R.ex=W*.5;R.ey=H*(wide?.49:.56);
      // The Earth and its links use cx/cy; the partner ring uses the same centre shifted below.
      R.cx=R.ex;R.cy=R.ey;
      R.re=Math.min(W*(wide?.065:.10),H*(wide?.12:.085),55);
      R.c=Math.min(W*(wide?.0032:.0039),H*(wide?.0052:.0037),3.3);
      R.hubs={};R.labelPlan={};

      function makeLabel(s,maxW){
        var lbl=nw?s.l.replace(/ \(.*\)/,'').replace(' Direct to Cell',''):s.l;
        var max=Math.max(s.n||0,s.max||0);
        var val=s.id==='skylo'?'':s.n?Math.round(max).toLocaleString('en-GB'):(s.note||'');
        var f1='600 '+fs+'px "Inter Tight",system-ui,sans-serif',f2='500 '+fs2+'px "JetBrains Mono",ui-monospace,monospace';
        ctx.font=f1;var w1=ctx.measureText(lbl).width;
        ctx.font=f2;var w2=val?ctx.measureText(val).width:0;
        var gap=val?fs*.45:0,lines=[];
        if(w1+gap+w2<=maxW){
          lines.push({texts:[{text:lbl,font:f1,color:'#e8eef7',count:false}].concat(val?[{text:val,font:f2,color:s.c,count:true}]:[]),size:fs});
        }else{
          var words=lbl.split(' '),line='';
          ctx.font=f1;
          words.forEach(function(word){var next=line?line+' '+word:word;
            if(line&&ctx.measureText(next).width>maxW){lines.push({texts:[{text:line,font:f1,color:'#e8eef7'}],size:fs});line=word;}else line=next;});
          if(line)lines.push({texts:[{text:line,font:f1,color:'#e8eef7'}],size:fs});
          if(val)lines.push({texts:[{text:val,font:f2,color:s.c,count:true}],size:fs2});
        }
        var width=0,height=0;
        lines.forEach(function(l){l.width=0;l.texts.forEach(function(tx,i){ctx.font=tx.font;l.width+=ctx.measureText(tx.text).width+(i?gap:0);});
          width=Math.max(width,l.width);l.y=height;height+=fs*1.35;});
        return {s:s,lines:lines,w:width,h:height,gap:gap};
      }
      R.s.forEach(function(s){
        var q=P[s.id];if(!q)return;
        R.hubs[s.id]={x:W*q[0],y:H*q[1]};
        var L=makeLabel(s,W*(s.id==='ast'?.64:.40));
        var x=Math.max(4,Math.min(W-L.w-4,W*q[2]-L.w/2)),y=H*q[3];
        L.box=[x,y,x+L.w,y+L.h];R.labelPlan[s.id]=L;
      });

      // Put each side label directly below its cluster, leaving the centre for Earth.
      function radius(s,c){
        var n=Math.max(s.n||0,s.max||0);
        return n?c*Math.sqrt(n-.5)*1.18+c*1.25:c*5.2+1;
      }
      function phoneBox(q){return [q.x-ps*.36-1,q.y-ps*.5-1,q.x+ps*.36+1,q.y+ps*.5+1];}
      function placeSideLabels(){
        R.s.forEach(function(s){var L=R.labelPlan[s.id],h=R.hubs[s.id];if(!L)return;
          if(s.id==='ast'){
            L.box[3]=L.box[1]+L.h;
            h.y=Math.max(H*(wide?.19:.155),L.box[3]+8+radius(s,R.c));
          }else{
            var y=H*P[s.id][3];
            y=Math.max(y,h.y+radius(s,R.c)+6);
            L.box[1]=y;L.box[3]=y+L.h;
          }
        });
      }
      function collisions(){
        var bad=0,cs=R.s.map(function(s){return {id:s.id,x:R.hubs[s.id].x,y:R.hubs[s.id].y,r:radius(s,R.c)};});
        cs.push({id:'earth',x:R.cx,y:R.cy,r:R.re});
        cs.forEach(function(c,i){
          if(c.x-c.r<3||c.x+c.r>W-3||c.y-c.r<3||c.y+c.r>H-3)bad++;
          cs.slice(i+1).forEach(function(o){if(Math.hypot(c.x-o.x,c.y-o.y)<c.r+o.r+2)bad++;});
          R.phones.forEach(function(q){if(hitCircle(c,phoneBox(q),1))bad++;});
          R.s.forEach(function(s){var L=R.labelPlan[s.id];if(L&&hitCircle(c,L.box,2))bad++;});
        });
        var ls=R.s.map(function(s){return R.labelPlan[s.id];}).filter(Boolean);
        ls.forEach(function(l,i){
          if(l.box[0]<2||l.box[1]<2||l.box[2]>W-2||l.box[3]>H-2)bad++;
          R.phones.forEach(function(q){if(hitRect(l.box,phoneBox(q),1))bad++;});
          ls.slice(i+1).forEach(function(o){if(hitRect(l.box,o.box,3))bad++;});
        });
        return bad;
      }
      // Move labels away from the partner ring when enlarged text makes them wider.
      function clearPhones(){
        R.s.forEach(function(s){
          var L=R.labelPlan[s.id];if(!L)return;
          function conflicts(B){
            if(B[0]<3||B[1]<3||B[2]>W-3||B[3]>H-3)return true;
            if(R.phones.some(function(q){return hitRect(B,phoneBox(q),3);}))return true;
            if(hitCircle({x:R.cx,y:R.cy,r:R.re},B,3))return true;
            if(R.s.some(function(o){var h=R.hubs[o.id];return hitCircle({x:h.x,y:h.y,r:radius(o,R.c)},B,3);}))return true;
            return R.s.some(function(o){return o.id!==s.id&&R.labelPlan[o.id]&&hitRect(B,R.labelPlan[o.id].box,3);});
          }
          if(!R.phones.some(function(q){return hitRect(L.box,phoneBox(q),1);}))return;
          var original=L.box.slice(),best=null;
          for(var dy=-Math.ceil(H*.35);dy<=Math.ceil(H*.35);dy+=4){
            for(var dx=-40;dx<=40;dx+=8){
              var B=[original[0]+dx,original[1]+dy,original[2]+dx,original[3]+dy];
              var distance=Math.abs(dy)+Math.abs(dx)*1.5;
              if((!best||distance<best.distance)&&!conflicts(B))best={box:B,distance:distance};
            }
          }
          if(best)L.box=best.box;
        });
      }
      placeSideLabels();clearPhones();
      for(var attempt=0;attempt<18&&collisions();attempt++){R.c*=.92;placeSideLabels();clearPhones();}
      R.layoutProblems=collisions();
      R.dots={};R.s.forEach(function(s){var n=Math.max(s.n||0,s.max||0),arr=[];
        for(var i=0;i<n;i++)arr.push({r:R.c*Math.sqrt(i+.5)*1.18,a:i*2.39996,b:-1});R.dots[s.id]=arr;});
      R.geometry={phones:R.phones.map(phoneBox),earth:{x:R.cx,y:R.cy,r:R.re},
        clusters:R.s.map(function(s){return {id:s.id,x:R.hubs[s.id].x,y:R.hubs[s.id].y,r:radius(s,R.c)};}),labels:[]};
      cv.raceGeometry=R.geometry;
    }
    function drawRaceLabels(st,a,ph){
      R.geometry.labels=[];
      ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.globalAlpha=a;
      R.s.forEach(function(s){
        var L=R.labelPlan[s.id];if(!L)return;
        var center=(L.box[0]+L.box[2])/2;
        L.lines.forEach(function(line){
          var texts=line.texts.map(function(tx){
            var text=tx.count?Math.round(st[s.id]||0).toLocaleString('en-GB'):tx.text;
            if(tx.count&&!s.n)text=s.note||'';
            ctx.font=tx.font;return {text:text,font:tx.font,color:tx.color,w:ctx.measureText(text).width};
          });
          var width=texts.reduce(function(n,tx,i){return n+tx.w+(i?L.gap:0);},0);
          var x=center-width/2,y=L.box[1]+line.y+R.fs;
          texts.forEach(function(tx){
            if(tx.text){ctx.font=tx.font;ctx.save();ctx.lineJoin='round';ctx.lineWidth=4;ctx.strokeStyle='rgba(5,10,22,.94)';ctx.strokeText(tx.text,x,y);ctx.restore();ctx.fillStyle=tx.color;ctx.fillText(tx.text,x,y);
              var m=ctx.measureText(tx.text);
              R.geometry.labels.push({id:s.id,text:tx.text,box:[x-(m.actualBoundingBoxLeft||0),y-m.actualBoundingBoxAscent,x+Math.max(tx.w,m.actualBoundingBoxRight||0),y+m.actualBoundingBoxDescent]});}
            x+=tx.w+L.gap;
          });
        });
      });
    }
    function countsAt(tt){var o={};
      if(tt<=F0||tt>=T1){var f=tt<=F0?F[0]:F[F.length-1]; R.s.forEach(function(s){o[s.id]=f.v[s.id]||0;}); return o;}
      for(var k=0;k<F.length-1;k++) if(tt<F[k+1].t){var u=(tt-F[k].t)/(F[k+1].t-F[k].t); R.s.forEach(function(s){var a=F[k].v[s.id]||0,b=F[k+1].v[s.id]||0; o[s.id]=a+(b-a)*u;}); return o;}
      return o;}
    function bez(p,q,u,bend){var mx=(p.x+q.x)/2,my=(p.y+q.y)/2,dx=q.x-p.x,dy=q.y-p.y,ox=mx-dy*bend,oy=my+dx*bend,v=1-u; return {x:v*v*p.x+2*v*u*ox+u*u*q.x,y:v*v*p.y+2*v*u*oy+u*u*q.y,ox:ox,oy:oy};}
    function emit(a,b,c,dur,bend){if(parts.length<200) parts.push({a:a,b:b,c:c,t0:t,d:dur,bend:bend});}
    function miniPhone(x,y,s,c,a){ctx.globalAlpha=a; ctx.strokeStyle=c; ctx.lineWidth=1.3; var w=s*.62,h=s; ctx.beginPath(); if(ctx.roundRect) ctx.roundRect(x-w/2,y-h/2,w,h,s*.14); else ctx.rect(x-w/2,y-h/2,w,h); ctx.stroke(); ctx.fillStyle=c; ctx.globalAlpha=a*.25; ctx.fill();}
    // ---- part 1 drawing helpers (C)
    // Desktop hero uses the viewport, not canvas width: the right-hand canvas is often
    // under 700px wide on a 1440px screen, which used to draw the phone-layout ground
    // (starting at 56% height) and leave a tall empty field.
    function desk(){return matchMedia('(min-width:900px)').matches;}
    function ground(){return H*(desk()?.80:narrow()?.56:.8);}
    function phonePos(){return {x:W*(desk()||narrow()?.3:.32), y:ground()};}
    function drawGround(a){ctx.globalAlpha=a; var g=ctx.createLinearGradient(0,ground(),0,H); g.addColorStop(0,'rgba(47,224,200,.10)'); g.addColorStop(1,'rgba(47,224,200,0)'); ctx.fillStyle=g; ctx.fillRect(0,ground(),W,H-ground());
      ctx.strokeStyle='rgba(143,219,255,.35)'; ctx.lineWidth=1; ctx.beginPath(); ctx.moveTo(0,ground()); ctx.lineTo(W,ground()); ctx.stroke();}
    function phone(x,y,s,a,lit){var w=s*.5,h=s; ctx.globalAlpha=a; ctx.fillStyle='#0d1730'; ctx.strokeStyle='#cfe3ff'; ctx.lineWidth=2;
      ctx.beginPath(); if(ctx.roundRect) ctx.roundRect(x-w/2,y-h,w,h,s*.08); else ctx.rect(x-w/2,y-h,w,h); ctx.fill(); ctx.stroke();
      var g=ctx.createLinearGradient(x,y-h,x,y); g.addColorStop(0,lit||'#5ec8ff'); g.addColorStop(1,'#9b7bff'); ctx.fillStyle=g; ctx.globalAlpha=a*.85; ctx.fillRect(x-w/2+4,y-h+10,w-8,h-20);}
    function ripples(x,y,dir,col,a){if(STILL){ctx.globalAlpha=a*.5; ctx.strokeStyle=col; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(x,y,30,dir-0.7,dir+0.7); ctx.stroke(); ctx.globalAlpha=a*.25; ctx.beginPath(); ctx.arc(x,y,60,dir-0.7,dir+0.7); ctx.stroke(); return;}
      for(var i=0;i<3;i++){var r=((t/1400+i/3)%1); ctx.globalAlpha=a*(1-r); ctx.strokeStyle=col; ctx.lineWidth=2; ctx.beginPath(); ctx.arc(x,y,10+r*90,dir-0.7,dir+0.7); ctx.stroke();}}
    function tower(x,y,s,a){ctx.globalAlpha=a; ctx.strokeStyle='#8fa6c2'; ctx.lineWidth=2; ctx.beginPath(); ctx.moveTo(x-s*.18,y); ctx.lineTo(x,y-s); ctx.lineTo(x+s*.18,y);
      for(var i=1;i<5;i++){var yy=y-s*i/5, ww=s*.18*(1-i/5); ctx.moveTo(x-ww,yy); ctx.lineTo(x+ww,yy);} ctx.stroke(); ctx.fillStyle='#f5c26b'; ctx.beginPath(); ctx.arc(x,y-s,4,0,7); ctx.fill();}
    function sat(x,y,s,a){ctx.globalAlpha=a; ctx.fillStyle='#e8eef7'; ctx.fillRect(x-s*.12,y-s*.12,s*.24,s*.24); ctx.fillStyle='#2b5aa8'; ctx.strokeStyle='#8fdbff'; ctx.lineWidth=1;
      ctx.fillRect(x-s*.7,y-s*.09,s*.5,s*.18); ctx.strokeRect(x-s*.7,y-s*.09,s*.5,s*.18); ctx.fillRect(x+s*.2,y-s*.09,s*.5,s*.18); ctx.strokeRect(x+s*.2,y-s*.09,s*.5,s*.18);
      var g=ctx.createRadialGradient(x,y,0,x,y,s); g.addColorStop(0,'rgba(94,200,255,.35)'); g.addColorStop(1,'rgba(94,200,255,0)'); ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,s,0,7); ctx.fill();}
    function dash(x1,y1,x2,y2,col,a,k){ctx.globalAlpha=a; ctx.strokeStyle=col; ctx.lineWidth=2; ctx.setLineDash([6,6]); ctx.lineDashOffset=STILL?0:-t/30; ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x1+(x2-x1)*k,y1+(y2-y1)*k); ctx.stroke(); ctx.setLineDash([]);}
    var stars=null;
    function starfield(a){if(!stars){stars=[]; var seed=11; var rnd=function(){seed=(seed*16807)%2147483647; return seed/2147483647;}; for(var i=0;i<140;i++) stars.push([rnd(),rnd()*.75,rnd()]);}
      ctx.fillStyle='#dce8ff'; stars.forEach(function(s){ctx.globalAlpha=a*(.15+s[2]*.5); ctx.fillRect(s[0]*W,s[1]*H,s[2]>.9?2:1,s[2]>.9?2:1);});}
    function drawHeroClusters(a){
      // Faint decorative preview of the race clusters, desktop only. 1 dot = 1 satellite from D.race (real counts). No labels or invented numbers.
      if(matchMedia('(max-width:899px)').matches) return;
      if(!R.s||!R.s.length) return;
      var m=desk()?Math.min(W*1.08,H*.64):Math.min(W,H), cx=W*.56, cy=H*(desk()?.42:.36), re=m*.12, rx=m*.28, ry=m*.26, c=m*.0036;
      var HANG={'starlink-dtc':180,'ast':-40,'globalstar':2,'lynk':34,'skylo':64};
      var spin=STILL?0:t/90000;
      ctx.save();
      // earth
      var g=ctx.createRadialGradient(cx-re*.35,cy-re*.4,re*.1,cx,cy,re); g.addColorStop(0,'#2a5c9a'); g.addColorStop(.6,'#123158'); g.addColorStop(1,'#081a33');
      var halo=ctx.createRadialGradient(cx,cy,re*.9,cx,cy,re*1.7); halo.addColorStop(0,'rgba(94,200,255,.18)'); halo.addColorStop(1,'rgba(94,200,255,0)');
      ctx.globalAlpha=a*.7; ctx.fillStyle=halo; ctx.beginPath(); ctx.arc(cx,cy,re*1.7,0,7); ctx.fill();
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(cx,cy,re,0,7); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.arc(cx,cy,re,0,7); ctx.clip(); ctx.strokeStyle='rgba(143,219,255,.18)'; ctx.lineWidth=.8;
      for(var i=-2;i<=2;i++){ctx.beginPath(); ctx.ellipse(cx,cy+i*re*.36,re*Math.sqrt(1-Math.pow(i*.36,2)),re*.08,0,0,7); ctx.stroke();}
      ctx.restore();
      ctx.globalAlpha=a*.7; ctx.strokeStyle='rgba(143,219,255,.45)'; ctx.lineWidth=1; ctx.beginPath(); ctx.arc(cx,cy,re,0,7); ctx.stroke();
      // clusters
      R.s.forEach(function(s){
        var th=(HANG[s.id]||0)*Math.PI/180, hx=cx+rx*Math.cos(th)*(s.id==='starlink-dtc'?.92:1), hy=cy+ry*Math.sin(th);
        var n=s.n||0;
        ctx.globalAlpha=.14*a; ctx.strokeStyle=s.c; ctx.lineWidth=1;
        if(!s.n) ctx.setLineDash([3,4]);
        ctx.beginPath(); ctx.moveTo(cx,cy); ctx.lineTo(hx,hy); ctx.stroke(); ctx.setLineDash([]);
        if(!s.n){ctx.globalAlpha=.5*a; ctx.strokeStyle=s.c; ctx.lineWidth=1.2; ctx.beginPath(); ctx.arc(hx,hy,c*3.2,0,7); ctx.stroke(); ctx.globalAlpha=.2*a; ctx.beginPath(); ctx.arc(hx,hy,c*5.2,0,7); ctx.stroke(); return;}
        ctx.fillStyle=s.c;
        for(var i=0;i<n;i++){var r=c*Math.sqrt(i+.5)*1.18, an=i*2.39996+spin*(1+12/(r+4));
          ctx.globalAlpha=.55*a; ctx.beginPath(); ctx.arc(hx+Math.cos(an)*r,hy+Math.sin(an)*r,c*.34,0,7); ctx.fill();}
      });
      ctx.restore();
    }
    var sz=function(){return desk()?Math.min(W,H)*.16:H*(narrow()?.14:.2);};
    var phn=function(){return !desk()&&narrow();};
    var S={
      intro:function(p,a){starfield(a); drawHeroClusters(a); drawGround(a); var P=phonePos(), s=sz(), rise=STILL?1:ease(t/1400); phone(P.x,P.y+(1-rise)*s*1.2,s,a); if(rise>.95) ripples(P.x,P.y-s*.9,-Math.PI/2+.5,'#5ec8ff',a);},
      phone:function(p,a){starfield(a); drawGround(a); var P=phonePos(), s=sz(); phone(P.x,P.y,s,a); var tx=W*(phn()?.78:.72); tower(tx,ground(),H*(phn()?.22:.32),a); dash(P.x+s*.25,P.y-s*.8,tx,ground()-H*(phn()?.22:.32),'#f5c26b',a,1); ripples(P.x,P.y-s*.9,-Math.PI/2+.5,'#5ec8ff',a);},
      tower:function(p,a){starfield(a); drawGround(a); var P=phonePos(), s=sz(); phone(P.x,P.y,s,a,'#7f93a8'); var tx=W*(phn()?.78:.72)+ease(cl(p*1.4-.1))*W*.5, k=1-ease(cl(p*1.4-.1));
        tower(tx,ground(),H*(phn()?.22:.32),a); dash(P.x+s*.25,P.y-s*.8,tx,ground()-H*(phn()?.22:.32),'#f5c26b',a*k,1);
        if(k<.4){ctx.globalAlpha=a*(1-k/.4); ctx.fillStyle='#ff9a8a'; ctx.font='600 '+Math.round(H*.03)+'px "Inter Tight",system-ui'; ctx.textAlign='center'; ctx.fillText('No service',P.x,P.y-s-18);}},
      sat:function(p,a){starfield(a); drawGround(a); var P=phonePos(), s=sz(); phone(P.x,P.y,s,a,'#6ee79a'); var sx=W*(phn()?.7:.68), sy=H*(phn()?.12:.2)-(1-ease(p*2))*H*.4, k=ease(cl(p*2-.5));
        ctx.globalAlpha=a*.25; ctx.strokeStyle='#5ec8ff'; ctx.lineWidth=1; ctx.beginPath(); ctx.ellipse(W*.5,H*1.6,W*.9,H*1.4,0,Math.PI*1.1,Math.PI*1.9); ctx.stroke();
        sat(sx,sy,H*.09,a); dash(P.x,P.y-s,sx,sy,'#6ee79a',a,k); if(k>=1&&!STILL){for(var i=0;i<3;i++){var u=(t/1100+i/3)%1, up=i%2===0; var x=up?P.x+(sx-P.x)*u:sx+(P.x-sx)*u, y=up?(P.y-s)+(sy-P.y+s)*u:sy+(P.y-s-sy)*u; ctx.globalAlpha=a; ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(x,y,3.5,0,7); ctx.fill();}}},
      race:function(p,a){
        var curT=override!=null?override:timeOf(cl(p*1.15)), st=countsAt(curT), early=curT<F0, ph=cl((curT-(T1-70*864e5))/(70*864e5)), H_=R.hubs, nw=narrow();
        // Earth -> hub links
        R.s.forEach(function(s){var h=H_[s.id], n=st[s.id], on=(n>0||!s.n)?1:.25, q=bez({x:R.cx,y:R.cy},h,.5,.12);
          ctx.globalAlpha=.22*a*on; ctx.strokeStyle=s.c; ctx.lineWidth=1; if(!s.n) ctx.setLineDash([3,4]); ctx.beginPath(); ctx.moveTo(R.cx,R.cy); ctx.quadraticCurveTo(q.ox,q.oy,h.x,h.y); ctx.stroke(); ctx.setLineDash([]);});
        if(ph>0) R.phones.forEach(function(q){var h=H_[q.id]; if(!h) return; var b=bez(h,q,.5,.08), k=cl(ph*1.6-q.i/R.phones.length*.6); q.a=k;
          ctx.globalAlpha=(q.st==='announced'?.12:.2)*k*a; ctx.strokeStyle=R.col[q.id]; ctx.lineWidth=1; if(q.st==='announced') ctx.setLineDash([2,4]); ctx.beginPath(); ctx.moveTo(h.x,h.y); ctx.quadraticCurveTo(b.ox,b.oy,q.x,q.y); ctx.stroke(); ctx.setLineDash([]);});
        // Earth
        var re=R.re, g=ctx.createRadialGradient(R.cx-re*.35,R.cy-re*.4,re*.1,R.cx,R.cy,re); g.addColorStop(0,'#2a5c9a'); g.addColorStop(.6,'#123158'); g.addColorStop(1,'#081a33');
        var halo=ctx.createRadialGradient(R.cx,R.cy,re*.9,R.cx,R.cy,re*1.7); halo.addColorStop(0,'rgba(94,200,255,.28)'); halo.addColorStop(1,'rgba(94,200,255,0)');
        ctx.globalAlpha=a; ctx.fillStyle=halo; ctx.beginPath(); ctx.arc(R.cx,R.cy,re*1.7,0,7); ctx.fill(); ctx.fillStyle=g; ctx.beginPath(); ctx.arc(R.cx,R.cy,re,0,7); ctx.fill();
        ctx.save(); ctx.beginPath(); ctx.arc(R.cx,R.cy,re,0,7); ctx.clip(); ctx.strokeStyle='rgba(143,219,255,.22)'; ctx.lineWidth=.8;
        for(var i=-2;i<=2;i++){ctx.beginPath(); ctx.ellipse(R.cx,R.cy+i*re*.36,re*Math.sqrt(1-Math.pow(i*.36,2)),re*.08,0,0,7); ctx.stroke();}
        var rot=STILL?.1:(t/9000)%1; for(i=0;i<4;i++){var p2=((rot+i/4)%1)*Math.PI; ctx.beginPath(); ctx.ellipse(R.cx,R.cy,Math.abs(Math.cos(p2))*re,re,0,0,7); ctx.stroke();}
        ctx.restore(); ctx.globalAlpha=a; ctx.strokeStyle='rgba(143,219,255,.6)'; ctx.lineWidth=1.2; ctx.beginPath(); ctx.arc(R.cx,R.cy,re,0,7); ctx.stroke();
        // clusters: 1 dot = 1 satellite
        var spin=STILL?0:t/60000;
        var labs=[];
        R.s.forEach(function(s){var h=H_[s.id], n=st[s.id], arr=R.dots[s.id]||[], dim=early?.35:1;
          if(!s.n){ctx.globalAlpha=.85*a; ctx.strokeStyle=s.c; ctx.lineWidth=1.4; ctx.beginPath(); ctx.arc(h.x,h.y,R.c*3.2,0,7); ctx.stroke(); ctx.globalAlpha=.35*a; ctx.beginPath(); ctx.arc(h.x,h.y,R.c*5.2,0,7); ctx.stroke();}
          ctx.fillStyle=s.c;
          for(var i=0;i<arr.length;i++){var d=arr[i], vis=cl(n-i); if(vis<=0){d.b=-1; continue;} if(d.b<0) d.b=t; var glow=STILL?0:Math.max(0,1-(t-d.b)/700), an=d.a+spin*(1+12/(d.r+4));
            ctx.globalAlpha=Math.min(1,vis*(.82+glow*.18))*a*dim; ctx.beginPath(); ctx.arc(h.x+Math.cos(an)*d.r,h.y+Math.sin(an)*d.r,R.c*(.34+glow*.9),0,7); ctx.fill();}
          var whole=Math.floor(n); if(!STILL&&prevN[s.id]!==undefined&&whole>prevN[s.id]){var k=Math.min(3,whole-prevN[s.id]); while(k--) emit({x:R.cx,y:R.cy},h,s.c,900+Math.random()*500,.12);} prevN[s.id]=whole;
          if(!STILL&&(n>0||!s.n)&&t>(emitAt[s.id]||0)){emit({x:R.cx,y:R.cy},h,s.c,1300,.12); if(ph>0) emit(h,{x:R.cx,y:R.cy},s.c,1300,-.12); emitAt[s.id]=t+2000/(1+Math.log(1+(s.n||3))/3);}
          labs.push({s:s,h:h,n:n,cr:arr.length?arr[arr.length-1].r:R.c*5.2});});
        R.labs=labs;
        if(ph>0){var ps=R.ps; R.phones.forEach(function(q){var c=q.st==='live'?'#6ee79a':q.st==='trial'?'#f5c26b':q.st==='announced'?'#7f93a8':R.col[q.id]; miniPhone(q.x,q.y,ps,c,(q.a||0)*a);
          if(!STILL&&q.a>.9&&q.st!=='announced'&&Math.random()<(q.st==='live'?.01:.004)){var h=H_[q.id]; if(Math.random()<.5) emit(h,q,R.col[q.id],1100,.08); else emit(q,h,'#6ee79a',1100,-.08);}});}
        parts=parts.filter(function(q){var u=(t-q.t0)/q.d; if(u>=1) return false; var b=bez(q.a,q.b,u,q.bend); ctx.globalAlpha=Math.sin(u*Math.PI)*a; ctx.fillStyle=q.c; ctx.beginPath(); ctx.arc(b.x,b.y,R.c*.7,0,7); ctx.fill();
          ctx.globalAlpha*=.25; ctx.beginPath(); ctx.arc(b.x,b.y,R.c*2,0,7); ctx.fill(); return true;});
        drawRaceLabels(st,a,ph);
        // date counter + total: written into the header row above the canvas, never over the drawing
        var tot=0; R.s.forEach(function(s){tot+=Math.round(st[s.id]||0);});
        if(head){var hd=fmt(Math.min(curT,T1),curT>=T1), hn=early?'Monthly satellite counts start '+fmt(F0):tot.toLocaleString('en-GB')+(D.final&&curT>=T1?' working phone satellites':' phone-capable satellites in orbit');
          if(headD.textContent!==hd) headD.textContent=hd; if(headN.textContent!==hn) headN.textContent=hn;}
        // milestone text under the rewind bar
        var mi=-1; MS.forEach(function(m,i){if(m.t<=curT) mi=i;});
        if(msEl&&mi!==msEl._i){msEl._i=mi; msEl.innerHTML=mi<0?'':'<time>'+fmt(MS[mi].t,1)+'</time> '+escH(MS[mi].x)+' <a href="'+escH(MS[mi].u)+'">'+escH(MS[mi].l)+'</a>';}
        if(range&&override==null) range.value=Math.round(100*uOf(Math.min(curT,T1)));},
      board:function(p,a){var n=D.b.length, L=W*(narrow()?.06:.08), Rr=W*.92, Tp=H*(narrow()?.06:.16), rowH=Math.min(70,(H*(narrow()?.46:.62))/n), mx=0;
        D.b.forEach(function(b){mx=Math.max(mx,b.n.live+b.n.trial+b.n.announced);});
        D.b.forEach(function(b,i){var y=Tp+i*rowH, k=ease(cl(p*1.6-i*.12)), x=L, bw=(Rr-L)*.62, fs=Math.round(Math.min(18,rowH*.3));
          ctx.globalAlpha=a; ctx.fillStyle='#7f93a8'; ctx.font='500 '+fs+'px "JetBrains Mono",monospace'; ctx.textAlign='left'; ctx.fillText(i+1,x,y+fs);
          ctx.fillStyle='#fff'; ctx.font='600 '+fs+'px "Inter Tight",system-ui'; ctx.fillText(b.l,x+fs*1.5,y+fs);
          var bx=x+fs*1.5, by=y+fs*1.5, bh=Math.max(8,rowH*.22); [['live','#6ee79a'],['trial','#f5c26b'],['announced','#7f93a8']].forEach(function(z){var w=bw*(b.n[z[0]]/Math.max(1,mx))*k; if(w>0){ctx.fillStyle=z[1]; ctx.fillRect(bx,by,w,bh); bx+=w+2;}});
          ctx.fillStyle='#cfdbe8'; ctx.font='500 '+Math.round(fs*.75)+'px "JetBrains Mono",monospace'; ctx.globalAlpha=a*k;
          var txt=(b.n.live?b.n.live+' live ':'')+(b.n.trial?b.n.trial+' trial ':'')+(b.n.announced?b.n.announced+' announced ':'')+(b.n.live+b.n.trial+b.n.announced?'':'iPhone features ')+'· '+(b.sat!=null?b.sat+' sats':'partners’ sats');
          if(narrow()) ctx.fillText(txt,x+fs*1.5,by+bh+fs*1.05); else ctx.fillText(txt,bx+8,by+bh);});},
      today:function(p,a){var vals=[[D.tot.live,'live services','#6ee79a'],[D.tot.cty,'countries live','#5ec8ff'],[D.tot.sats,'satellites','#9b7bff']], k=ease(p*2);
        vals.forEach(function(v,i){var nw=narrow(), x=nw?W*.5:W*(.2+i*.3), y=nw?H*(.12+i*.15):H*.42, fs=Math.round(nw?H*.08:Math.min(W*.09,H*.16));
          ctx.globalAlpha=a; ctx.textAlign='center'; ctx.fillStyle=v[2]; ctx.font='600 '+fs+'px "Inter Tight",system-ui'; ctx.fillText(Math.round(v[0]*k).toLocaleString('en-GB'),x,y);
          ctx.fillStyle='#cfdbe8'; ctx.font='500 '+Math.round(fs*.22)+'px "JetBrains Mono",monospace'; ctx.fillText(v[1].toUpperCase(),x,y+fs*.4);});}
    };
    var hasRace=!!wrap.querySelector('[data-s=race]'), started=false;
    // Phones and tablets: keep the race's explanatory card inside the sticky figure, pinned above the bottom tab bar,
    // so it can never slide up over the rewind bar and controls while the figure scrolls into place.
    var raceStep=wrap.querySelector('.st-step[data-s=race]'), raceCard=raceStep&&raceStep.querySelector('.st-card'), cardMQ=matchMedia('(max-width:899px)');
    function placeCard(){
      if(!hasRace||!raceCard) return;
      if(cardMQ.matches){ if(raceCard.parentNode!==fig){fig.appendChild(raceCard); fig.classList.add('has-race-card');} }
      else if(raceCard.parentNode!==raceStep){ raceStep.appendChild(raceCard); fig.classList.remove('has-race-card'); }
    }
    function size(){
      if(hasRace&&started)syncStage();
      var r=cv.getBoundingClientRect();W=r.width;H=r.height;
      DPR=hasRace?Math.min(3,devicePixelRatio||1):Math.min(2,devicePixelRatio||1);
      cv.width=Math.round(W*DPR);cv.height=Math.round(H*DPR);stars=null;
      if(hasRace){raceLayout();syncStage();}
    }
    function scrollU(p){return uOf(timeOf(cl(p*1.15)));}
    function nowU(){return override!=null?uOf(override):scrollU(cur.p);}
    // Reserve the same milestone space for every date, including before the first milestone.
    var msMeasure=null,msKey='';
    function syncMilestones(){
      if(!msEl||!rw||rw.hidden)return;
      var cs=getComputedStyle(msEl),width=msEl.clientWidth;
      if(!width)return;
      var full=msEl.getBoundingClientRect().width;
      var key=[full,cs.font,cs.fontSize,cs.lineHeight,cs.letterSpacing].join('|');
      if(key===msKey)return;
      msKey=key;
      if(!msMeasure){
        msMeasure=msEl.cloneNode(false);msMeasure.removeAttribute('id');
        msMeasure.removeAttribute('aria-live');msMeasure.setAttribute('aria-hidden','true');
        msMeasure.style.position='absolute';msMeasure.style.visibility='hidden';
        msMeasure.style.pointerEvents='none';msMeasure.style.left='0';msMeasure.style.top='0';
        msMeasure.style.minHeight='0';msMeasure.style.height='auto';msMeasure.style.margin='0';
        rw.appendChild(msMeasure);
      }
      msMeasure.style.width=full+'px';
      var max=0;
      MS.forEach(function(m){
        msMeasure.innerHTML='<time>'+fmt(m.t,1)+'</time> '+escH(m.x)+' <a>'+escH(m.l)+'</a>';
        max=Math.max(max,msMeasure.getBoundingClientRect().height);
      });
      msEl.style.minHeight=Math.ceil(max)+'px';
    }
    function raceTop(){
      var root=getComputedStyle(document.documentElement),v=root.getPropertyValue('--topbar').trim(),n=parseFloat(v);
      if(isFinite(n))return v.slice(-3)==='rem'?n*(parseFloat(root.fontSize)||16):n;
      return (cardMQ.matches?3.35:3.6)*(parseFloat(root.fontSize)||16);
    }
    var headKey='';
    function syncHead(){
      if(!head||head.hidden||!head.getBoundingClientRect().width)return;
      var q=getComputedStyle(headN),d=getComputedStyle(headD);
      var key=[head.getBoundingClientRect().width,q.fontSize,q.fontFamily,q.lineHeight,d.fontSize,d.fontFamily,d.lineHeight].join('|');
      if(key===headKey)return;
      headKey=key;
      var clone=head.cloneNode(true);
      clone.setAttribute('aria-hidden','true');
      clone.style.position='absolute';clone.style.visibility='hidden';clone.style.pointerEvents='none';
      clone.style.left='0';clone.style.top='0';clone.style.width=head.getBoundingClientRect().width+'px';
      clone.style.minHeight='0';clone.style.height='auto';
      head.style.minHeight='';
      fig.appendChild(clone);
      var max=0;
      var texts=['Monthly satellite counts start '+fmt(F0),(d.textContent?'999,999 phone-capable satellites in orbit':'')];
      texts.forEach(function(tx){
        clone.children[0].textContent='29 Dec 2026';clone.children[1].textContent=tx;
        max=Math.max(max,clone.getBoundingClientRect().height);
      });
      clone.remove();
      head.style.minHeight=Math.ceil(max)+'px';
    }
    function syncStage(){
      if(!hasRace)return;
      syncMilestones();
      syncHead();
      // Explicit heights prevent the canvas bitmap's intrinsic size from expanding an auto-height grid.
      if(!cardMQ.matches&&rw&&!rw.hidden){
        var availableDesktop=innerHeight-raceTop();
        var headHeight=head&&!head.hidden?head.getBoundingClientRect().height:0;
        var controlsHeight=rw.getBoundingClientRect().height;
        var desired=Math.max(360,Math.floor(availableDesktop-headHeight-controlsHeight));
        if(cv.style.getPropertyValue('--race-desktop-height')!==desired+'px')cv.style.setProperty('--race-desktop-height',desired+'px');
      }
      var mobile=cardMQ.matches;
      var fr=fig.getBoundingClientRect();
      var top=raceTop();
      var tabEl=mobile?document.querySelector('.tabbar'):null;
      var tab=tabEl&&getComputedStyle(tabEl).display!=='none'?tabEl.getBoundingClientRect().height:0;
      var available=innerHeight-top-tab;
      var flow=fr.height>available+1;
      if(wrap.classList.contains('race-flow')!==flow)wrap.classList.toggle('race-flow',flow);
      var h=Math.round(fr.height*100)/100;
      if(h>0){
        if(wrap.style.getPropertyValue('--race-stage-height')!==h+'px')wrap.style.setProperty('--race-stage-height',h+'px');
        if(raceStep){
          var want=mobile&&flow?Math.ceil(h+innerHeight*.85):0;
          if(want){if(raceStep.style.getPropertyValue('--race-step-height')!==want+'px')raceStep.style.setProperty('--race-step-height',want+'px');}
          else if(raceStep.style.getPropertyValue('--race-step-height'))raceStep.style.removeProperty('--race-step-height');
        }
      }
    }
    function syncPad(){
      if(!fig||!hasRace) return;
      var card=raceCard||wrap.querySelector('.st-step[data-s=race] .st-card');
      if(!card||(rw&&rw.hidden)){fig.style.removeProperty('--race-pad'); return;}
      var h=Math.ceil(card.getBoundingClientRect().height);
      if(h>0) fig.style.setProperty('--race-pad',h+'px');
    }
    function measure(){var vh=innerHeight, k=null, p=0;
      steps.forEach(function(s){var r=s.getBoundingClientRect(); if(r.top<vh*.65){k=s.getAttribute('data-s'); p=cl((vh*.65-r.top)/r.height);}});
      if(!k){k=first; p=0;}
      if(k!==cur.k){prev={k:cur.k,p:cur.k==='race'?1:cur.p}; fadeT=t;
        if(k!=='race'){drive=null; if(!(paused&&cur.k==='race')) override=null;}
        if(head) head.hidden=(k!=='race');
        if(rw){var hide=(k!=='race'); if(rw.hidden!==hide){rw.hidden=hide; if(started) size();}}
        steps.forEach(function(s){s.classList.toggle('on',s.getAttribute('data-s')===k);});}
      if(drive==='time'&&k==='race'){
        if(Math.abs(p-driveP)>.04){drive=null; override=null; lastP=p; cur={k:k,p:p}; syncCtl();}
      } else if(paused&&cur.k==='race'&&k==='race'){
        if(override==null) override=timeOf(cl(cur.p*1.15));
      } else {
        if(!paused&&override!=null&&Math.abs(p-lastP)>.04) override=null;
        lastP=p; cur={k:k,p:p};
      }
      var fr=fig.getBoundingClientRect(), wr=wrap.getBoundingClientRect(), stick=parseFloat(getComputedStyle(fig).top)||0;
      // Stuck only while this story is actually on screen, so a fixed beat card cannot linger over later sections
      // (in landscape the last card would otherwise sit over the orbital globe).
      var nxt=sec.nextElementSibling, leave=nxt&&nxt.getBoundingClientRect().top<vh*.5;
      wrap.classList.toggle('is-stuck', fr.top<=stick+1 && wr.bottom>stick+8 && !leave);
      syncPad();}
    function draw(){
      if(hasRace&&started){
        syncStage();
        var bounds=cv.getBoundingClientRect();
        if(Math.abs(bounds.width-W)>.25||Math.abs(bounds.height-H)>.25||Math.min(3,devicePixelRatio||1)!==DPR||R.scale!==raceTextScale())size();
        if(W<=0||H<=0)return;
        ctx.setTransform(cv.width/W,0,0,cv.height/H,0,0);
      }else ctx.setTransform(DPR,0,0,DPR,0,0); ctx.clearRect(0,0,W,H); var fa=STILL?1:cl((t-fadeT)/350);
      if(prev&&fa<1&&prev.k!=='race') S[prev.k](prev.p,1-fa); S[cur.k](cur.p,fa); ctx.globalAlpha=1;}
    function frame(ts){if(!running) return; var dt=last?Math.min(50,ts-last):16; last=ts; t+=dt;
      if(drive==='time'&&!paused){
        var u=playDur<=0?playToU:playFromU+Math.min(1,(t-playStartT)/playDur)*(playToU-playFromU);
        if(u>=playToU-1e-6){u=playToU; drive=null; override=timeOf(u);}
        else override=timeOf(u);
        playU=u; if(range) range.value=Math.round(100*u);
        syncCtl();
      }
      measure(); draw(); requestAnimationFrame(frame);}
    function play(){if(paused||running) return; running=true; last=0; requestAnimationFrame(frame);}
    function syncCtl(){
      var playing=drive==='time'&&!paused;
      if(playBtn) playBtn.setAttribute('aria-pressed', playing?'true':'false');
      if(pauseBtn) pauseBtn.setAttribute('aria-pressed', paused?'true':'false');
      if(rw) rw.classList.toggle('is-paused', paused);
    }
    // Full T0-to-T1 pass takes 18s; a mid-point Play uses the remaining fraction. Decorative motion speeds are unchanged.
    var PLAY_MS=18000;
    function startDrive(fromU,toU){
      drive='time'; paused=false;
      playFromU=cl(fromU); playToU=cl(Math.max(fromU+.001,toU)); playU=playFromU;
      override=timeOf(playU); if(range) range.value=Math.round(100*playU);
      playStartT=t; playDur=PLAY_MS*(playToU-playFromU);
      driveP=cur.p; lastP=cur.p;
      syncCtl(); if(started) draw();
      if(!document.hidden) play();
    }
    function pauseRace(){
      if(paused){syncCtl(); return;}
      paused=true; running=false;
      if(drive==='time') override=timeOf(playU);
      else if(override==null&&cur.k==='race') override=timeOf(cl(cur.p*1.15));
      drive=null; driveP=cur.p; lastP=cur.p;
      syncCtl(); if(started) draw();
    }
    function playRace(){
      var u=nowU();
      if(u>=.995){paused=false; drive=null; syncCtl(); if(started) draw(); if(!document.hidden) play(); return;}
      startDrive(u,1);
    }
    function replayRace(){
      parts=[]; prevN={}; emitAt={};
      if(RM){
        drive=null; paused=true; override=timeOf(0); playU=0;
        if(range) range.value=0; driveP=cur.p; lastP=cur.p;
        syncCtl(); if(started) draw(); return;
      }
      startDrive(0,1);
    }
    function bindCtl(){
      if(!rw) return;
      playBtn=rw.querySelector('[data-act=play]');
      pauseBtn=rw.querySelector('[data-act=pause]');
      replayBtn=rw.querySelector('[data-act=replay]');
      if(playBtn) playBtn.addEventListener('click', playRace);
      if(pauseBtn) pauseBtn.addEventListener('click', pauseRace);
      if(replayBtn) replayBtn.addEventListener('click', replayRace);
      var bar=rw.querySelector('[role=toolbar]');
      if(bar) bar.addEventListener('keydown', function(e){
        var btns=[].slice.call(bar.querySelectorAll('button')), i=btns.indexOf(document.activeElement);
        if(i<0) return;
        var k=e.key;
        if(k==='ArrowRight'||k==='ArrowDown'){e.preventDefault(); btns[(i+1)%btns.length].focus();}
        else if(k==='ArrowLeft'||k==='ArrowUp'){e.preventDefault(); btns[(i-1+btns.length)%btns.length].focus();}
        else if(k==='Home'){e.preventDefault(); btns[0].focus();}
        else if(k==='End'){e.preventDefault(); btns[btns.length-1].focus();}
      });
      syncCtl();
    }
    function start(){
      if(started) return; started=true;
      if(rw) rw.hidden=(cur.k!=='race');
      if(head) head.hidden=(cur.k!=='race');
      placeCard(); if(head) head.hidden=(cur.k!=='race');
      size(); measure(); steps.forEach(function(s){s.classList.toggle('on',s.getAttribute('data-s')===cur.k);}); draw();
      var rz; addEventListener('resize',function(){clearTimeout(rz); rz=setTimeout(function(){if(!started) return; placeCard(); msKey='';headKey=''; size(); measure(); draw();},120);});
      if(hasRace){
        var racePending=false;
        var refreshRace=function(){
          if(racePending)return;racePending=true;
          requestAnimationFrame(function(){
            racePending=false;if(!started)return;
            placeCard();syncStage();
            var b=cv.getBoundingClientRect();
            if(Math.abs(b.width-W)>.25||Math.abs(b.height-H)>.25||R.scale!==raceTextScale())size();
            measure();draw();
          });
        };
        if('ResizeObserver' in window){
          var raceObserver=new ResizeObserver(refreshRace);
          [fig,cv,rw,head,raceCard].forEach(function(e){if(e)raceObserver.observe(e);});
        }
        window.visualViewport&&window.visualViewport.addEventListener('resize',refreshRace);
        if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){msKey='';headKey='';size();measure();draw();});
        if(document.fonts&&document.fonts.addEventListener)document.fonts.addEventListener('loadingdone',function(){msKey='';headKey='';size();measure();draw();});
      }
      bindCtl(); if(range) range.addEventListener('input',function(){drive=null; override=timeOf(range.value/100); driveP=cur.p; lastP=cur.p; if(started) draw();});
    }
    var api={render:function(dt){if(!started) start(); t+=dt; measure(); draw();}};
    if(step){ start(); return api; }
    var vis=true;
    var bootNow=fig.getBoundingClientRect().top <= innerHeight*1.5;
    if(bootNow) start();
    else if('IntersectionObserver' in window){var boot=new IntersectionObserver(function(es){if(es[0].isIntersecting){boot.disconnect(); start(); if(!STILL&&!paused&&vis&&!document.hidden) play();}},{rootMargin:'200% 0px'}); boot.observe(wrap);}
    else start();
    function release(){wrap.classList.remove('is-stuck');}
    if(STILL){var pend=false; addEventListener('scroll',function(){if(pend) return; pend=true; requestAnimationFrame(function(){pend=false; var r=wrap.getBoundingClientRect(); if(r.bottom<0||r.top>innerHeight){release(); return;} if(!started) start(); measure(); draw();});},{passive:true}); return api;}
    if('IntersectionObserver' in window) new IntersectionObserver(function(es){vis=es[0].isIntersecting; if(vis&&!document.hidden){if(!started) start(); if(!paused) play();} else {running=false; release();}}).observe(wrap); else {if(!started) start(); if(!paused) play();}
    document.addEventListener('visibilitychange',function(){if(document.hidden) running=false; else if(vis){if(!started) start(); if(!paused) play();}});
    return api;
  }
  if(step) window.__story={render:function(dt){insts.forEach(function(i){if(i) i.render(dt);});}};
})();
