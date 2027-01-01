/* الصحة والسلامة — app */
'use strict';

var Q=null, AN=null, EX=null;
var $=function(s,r){return (r||document).querySelector(s);};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));};
function ar(v){return String(v);}
function hasAr(s){return /[\u0600-\u06FF]/.test(s||'');}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function dattr(s){return hasAr(s)?'':' dir="ltr"';}
function norm(s){
  return String(s||'')
    .replace(/[\u064B-\u0652\u0670\u0640]/g,'')
    .replace(/[\u0623\u0625\u0622\u0671]/g,'\u0627')
    .replace(/\u0649/g,'\u064A')
    .replace(/\u0629/g,'\u0647')
    .replace(/[\u200C-\u200F]/g,'')
    .toLowerCase();
}

/* ---------- state ---------- */
var KEY='hs.v2';
var ST={items:{},review:false,filter:'all',last:null};
function load(){try{var r=localStorage.getItem(KEY);if(r){var o=JSON.parse(r);if(o&&o.items)ST.items=o.items;if(typeof o.review==='boolean')ST.review=o.review;if(o.filter)ST.filter=o.filter;if(o.last)ST.last=o.last;}}catch(e){}}
function save(){try{localStorage.setItem(KEY,JSON.stringify(ST));}catch(e){}}
function it(id){return ST.items[id]||(ST.items[id]={});}

/* ---------- data ---------- */
function boot(){
  load();
  Promise.all([
    fetch('questions.json',{cache:'no-cache'}).then(function(r){return r.json();}),
    fetch('analysis.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return null;}),
    fetch('exams.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return null;})
  ]).then(function(a){Q=a[0];AN=a[1];EX=a[2];afterBoot();})
  .catch(function(){ $('#main').innerHTML='<div class="empty">تعذّر تحميل ملف الأسئلة (questions.json). حدّث الصفحة.</div>'; });
}
function afterBoot(){
  var m=Q.meta.counts;
  $('#q').placeholder='دوّر في '+ar(m.total)+' سؤال...';
  setToph();
  window.addEventListener('resize',setToph);
  window.addEventListener('hashchange',route);
  $('#q').addEventListener('input',onSearch);
  var pagesBtn=$('#pagesBtn'),pagesMenu=$('#pagesMenu');
  if(pagesBtn&&pagesMenu){pagesBtn.addEventListener('click',function(e){e.stopPropagation();
    pagesMenu.hidden=!pagesMenu.hidden;pagesBtn.setAttribute('aria-expanded',pagesMenu.hidden?'false':'true');});}
  var fab=$('#fab');
  if(fab){fab.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});
    window.addEventListener('scroll',function(){fab.classList.toggle('show',window.scrollY>600);},{passive:true});}
  window.toggleHide=function(){
    ST.review=!ST.review;save();route();
  };
  document.addEventListener('keydown',function(e){
    if(e.key==='/'&&document.activeElement!==$('#q')){e.preventDefault();$('#q').focus();}
    else if((e.key==='r'||e.key==='R')&&!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)){e.preventDefault();window.toggleHide();}
    else if(e.key==='Escape'&&document.activeElement===$('#q')){$('#q').blur();}
  });
  route();
}

/* ---------- helpers over data ---------- */
var SECBY={},QBY={};
function indexData(){
  Q.sections.forEach(function(s){SECBY[s.id]=s;});
  Q.mcq.forEach(function(q){QBY[q.id]=q;});
  Q.open.forEach(function(q){QBY[q.id]=q;});
}
function secNum(id){var i=Q.sections.findIndex(function(s){return s.id===id;});return i<0?'':String(i+1).padStart(2,'0');}
function secTitle(id){return SECBY[id]?SECBY[id].title:id;}
function pagesOf(sec){
  var ps=[];
  (sec.questions||[]).forEach(function(n){var q=Q.mcq.find(function(x){return x.n===n;});if(q&&q.source&&q.source.page)ps.push(q.source.page);});
  ps=Array.from(new Set(ps)).sort(function(a,b){return a-b;});
  if(!ps.length)return '';
  return ps.length===1?('PDF ص '+ar(ps[0])):('PDF ص '+ar(ps[0])+'–'+ar(ps[ps.length-1]));
}
function setToph(){
  var t=document.querySelector('.top');
  if(t)document.documentElement.style.setProperty('--toph',Math.round(t.getBoundingClientRect().height)+'px');
}
function readingOrder(){
  var out=[];
  Q.sections.forEach(function(sec){
    if(sec.id==='s24')return;
    sec.questions.forEach(function(n){var q=Q.mcq.find(function(x){return x.n===n;});if(q)out.push(q);});
  });
  return out;
}
function resumeTarget(){
  var ord=readingOrder();
  if(ST.last){var i=ord.findIndex(function(q){return q.id===ST.last;});if(i>-1&&!ST.items[ST.last]||i>-1)return {q:ord[i],pos:i+1};}
  for(var i=0;i<ord.length;i++){if(!(ST.items[ord[i].id]&&ST.items[ord[i].id].a))return {q:ord[i],pos:i+1};}
  return {q:ord[0],pos:1};
}
function resumeLabel(){var r=resumeTarget();return 'كمّل من سؤال '+r.pos;}
function answered(id){var s=ST.items[id];return s&&s.a?1:0;}
function sectionPct(id){
  var sec=SECBY[id];
  if(!sec||!sec.questions||!sec.questions.length)return 0;
  var done=sec.questions.filter(function(n){var q=Q.mcq.find(function(x){return x.n===n;});return q&&answered(q.id);}).length;
  return Math.round(100*done/sec.questions.length);
}
function overallPct(){
  var tot=Q.meta.counts.mcq,done=0;
  Q.mcq.forEach(function(q){if(answered(q.id))done++;});
  return Math.round(100*done/tot);
}
function reviewCount(){return Q.mcq.filter(function(q){return ST.items[q.id]&&ST.items[q.id].s==='review';}).length;}

/* ---------- sidebar + mobnav ---------- */
var PAGES=[['','المراجعة'],['analysis','تحليل'],['methods','طرق المذاكرة'],['exam','الاختبار'],['open','المفتوحة'],['notes','ملاحظاتي']];

function shortSec(t){return t.split('—')[0].split(':')[0].split('(')[0].trim();}
function renderSide(cur){
  var side=$('#side'),mo=$('#mobnav');
  if(!Q){side.innerHTML='';mo.innerHTML='';return;}
  var h='<p class="side-t">الصفحات</p><ul class="seclist" style="margin-bottom:8px">';
  PAGES.forEach(function(p){
    var href='#'+(p[0]?'/'+p[0]:'');
    h+='<li><a href="'+href+'"'+(cur===p[0]?' class="on"':'')+'><span class="nm">'+p[1]+'</span></a></li>';
  });
  h+='</ul><div class="sidebar-sep"></div>';
  if(cur===''){
    h+='<p class="side-t">الأقسام · '+Q.meta.counts.sections+'</p><ul class="seclist">';
    Q.sections.forEach(function(s){
      if(s.id==='s24')return;
      h+='<li><a href="#sec-'+s.id+'" data-sec="'+s.id+'"><span class="nm">'+esc(s.title)+'</span><span class="ct">'+s.count+'</span></a>'+
         '<div class="mini"><i style="width:'+sectionPct(s.id)+'%"></i></div></li>';
    });
    h+='</ul><div class="sidebar-sep"></div>';
  }
  h+='<div class="totalbar">اتجاوب '+countAnswered()+' من '+Q.meta.counts.mcq+'<div class="bar h6"><i style="width:'+overallPct()+'%"></i></div></div>';
  side.innerHTML=h;
  side.onclick=function(e){
    var a=e.target.closest('[data-sec]');
    if(a){e.preventDefault();var el=document.getElementById('sec-'+a.getAttribute('data-sec'));
      if(el)el.scrollIntoView({block:'start'});else location.hash='#sec-'+a.getAttribute('data-sec');}
  };
  var pm=$('#pagesMenu');
  if(pm){
    var mm='';
    PAGES.forEach(function(p){mm+='<a href="#'+(p[0]?'/'+p[0]:'')+'"'+(cur===p[0]?' class="on"':'')+'>'+p[1]+'</a>';});
    pm.innerHTML=mm;
    pm.onclick=function(){pm.hidden=true;var b=$('#pagesBtn');if(b)b.setAttribute('aria-expanded','false');};
  }
  var m='';
  if(cur===''){
    m+='<div class="secstrip">';
    Q.sections.forEach(function(s){
      if(s.id==='s24')return;
      m+='<a class="chip" href="#sec-'+s.id+'" data-sec="'+s.id+'"><span class="num">'+secNum(s.id)+'</span>'+esc(shortSec(s.title))+'</a>';
    });
    m+='</div>';
  }
  mo.innerHTML=m;
  mo.onclick=function(e){
    var a=e.target.closest('[data-sec]');
    if(a){e.preventDefault();var el=document.getElementById('sec-'+a.getAttribute('data-sec'));if(el)el.scrollIntoView({block:'start'});}
  };
}

function countAnswered(){var d=0;Q.mcq.forEach(function(q){if(answered(q.id))d++;});return d;}

/* ---------- question card ---------- */

function optsHTML(q,s){
  var ltr=!hasAr(q.question);
  var h='<div class="opts"'+(ltr?' dir="ltr"':'')+'>';
  ['A','B','C','D'].forEach(function(L){
    var t=q.options[L];if(t==null)return;
    var cls='opt';
    if(s.a){ if(L===q.answer)cls+=' ok'; else if(L===s.a)cls+=' bad'; }
    var mk='';
    if(s.a&&L===q.answer)mk='<span class="mk">\u2713</span>';
    else if(s.a&&L===s.a)mk='<span class="mk">\u2715</span>';
    var bdg='<span class="bdg">'+L+'</span>';
    var txt='<span class="txt">'+esc(t)+'</span>';
    h+='<button class="'+cls+'" data-pick="'+L+'"'+(s.a?' disabled':'')+'>'+(ltr?(bdg+txt+mk):(txt+mk+bdg))+'</button>';
  });
  h+='</div>';return h;
}
function cardHTML(q,opts){
  opts=opts||{};
  var s=it(q.id);
  var isRev=opts.forceReview||ST.review;
  var ltr=!hasAr(q.question);
  var h='<article class="q" id="q-'+q.id+'" data-id="'+q.id+'">';
  h+='<div class="qn"><span>س '+q.n+'</span>';
  if(q.source&&q.source.page)h+='<span>· PDF ص '+q.source.page+'</span>';
  if(q.flags&&q.flags.length)h+='<span class="tag warn">إجابة المصدر مش متأكد</span>';
  if(!q.answer)h+='<span class="tag warn">مفيش سطر إجابة في الملف</span>';
  if(s.s==='review')h+='<span class="tag">للمراجعة</span>';
  h+='</div>';
  h+='<p class="qtext"'+(ltr?' dir="ltr"':'')+'>'+esc(q.question)+'</p>';
  h+=optsHTML(q,s);
  var showWhy=!isRev||!!s.a;
  if(q.explanation)h+='<div class="why"'+(showWhy?'':' hidden')+'><b>ليه:</b> '+esc(q.explanation)+'</div>';
  h+='<div class="qfoot">';
  h+='<button class="btn pri" data-know="1">'+(s.a?'عرفتها':'عرفها')+'</button>';
  h+='<button class="btn" data-mark="1" aria-pressed="'+(s.s==='review')+'">راجعها بعدين</button>';
  h+='</div></article>';
  return h;
}

function bindCards(root){
  root.addEventListener('click',function(e){
    var card=e.target.closest('.q');if(!card)return;
    var id=card.getAttribute('data-id'),q=QBY[id];if(!q)return;
    var pick=e.target.closest('[data-pick]');
    if(pick){
      var L=pick.getAttribute('data-pick');
      var s=it(id);s.a=L;s.ok=(L===q.answer);s.s=s.s||'seen';save();
      redrawCard(card,q);syncChrome();return;
    }
    if(e.target.closest('[data-know]')){
      var s2=it(id);s2.s='seen';if(!s2.a){s2.a=q.answer;s2.ok=true;}save();
      redrawCard(card,q);syncChrome();return;
    }
    if(e.target.closest('[data-mark]')){
      var s3=it(id);s3.s=(s3.s==='review')?'seen':'review';save();
      redrawCard(card,q);syncChrome();return;
    }
  });
}
function redrawCard(card,q){
  var tmp=document.createElement('div');tmp.innerHTML=cardHTML(q);
  var nc=tmp.firstChild;card.replaceWith(nc);
  // replaceWith detaches listener? listener is on parent container -> fine
}

/* ---------- views ---------- */

function openCardHTML(o,i){
  return '<article class="q open-q" data-oid="'+o.id+'"><div class="qn"><span>م '+(i+1)+'</span><span>· سؤال مفتوح</span>'+
    (o.source?('<span class="tag">'+esc(o.source.file)+' · س '+o.source.q+'</span>'):'')+'</div>'+
    '<p class="qtext"'+(hasAr(o.question)?'':' dir="ltr"')+'>'+esc(o.question)+'</p>'+
    '<div class="qfoot"><button class="btn pri" data-reveal="'+o.id+'">اعرض الإجابة</button></div>'+
    '<div class="qa" data-ans="'+o.id+'" hidden>'+
    '<div class="col"><h4>EN</h4><p dir="ltr" style="text-align:left">'+esc(o.answer_en)+'</p></div>'+
    '<div class="col"><h4>AR</h4><p>'+esc(o.answer_ar)+'</p></div></div></article>';
}
function viewReview(){
  var done=countAnswered(),tot=Q.meta.counts.mcq+Q.meta.counts.open;
  var pct=Math.round(100*done/Q.meta.counts.mcq);
  var h='<header class="hero"><h1>الصحة والسلامة</h1>'+
    '<p class="sub">'+Q.meta.counts.mcq+' سؤال اختيار و'+Q.meta.counts.open+' مفتوحة، مرتبين للمذاكرة مش للصفحات.</p>'+
    '<div class="statrow"><div class="stats">'+
      '<span><b>'+Q.meta.counts.mcq+'</b> اختيار</span><span class="sep">·</span>'+
      '<span><b>'+Q.meta.counts.open+'</b> مفتوحة</span><span class="sep">·</span>'+
      '<span><b>'+Q.meta.counts.sections+'</b> قسم</span><span class="sep">·</span>'+
      '<span>اتجاوب <b>'+done+'</b>/'+tot+' (<b>'+pct+'%</b>)</span></div>'+
      '<a class="btn acc" id="resumeBtn" href="#">'+resumeLabel()+'</a></div>'+
    '<div class="bar h6"><i style="width:'+pct+'%"></i></div></header>';
  h+='<div class="filters">';
  [['all','الكل'],['left','لسه'],['wrong','غلطت فيها'],['review','للمراجعة']].forEach(function(f){
    h+='<button class="chip'+(ST.filter===f[0]?' on':'')+'" data-filter="'+f[0]+'">'+f[1]+'</button>';
  });
  h+='<span class="spacer"></span>';
  h+='<button class="chip'+(ST.review?' on':'')+'" data-hide="1" aria-pressed="'+(ST.review?'true':'false')+'">اخفي الصح لحد ما أجاوب <kbd>R</kbd></button>';
  h+='</div>';
  h+='<p class="note">أرقام الأسئلة هي رقمها في ملف الـPDF.</p>';
  var q=norm($('#q').value||''),f=ST.filter,shown=0;
  Q.sections.forEach(function(sec){
    if(sec.id==='s24')return;
    var list=sec.questions.map(function(n){return Q.mcq.find(function(x){return x.n===n;});}).filter(Boolean);
    if(f==='review')list=list.filter(function(x){return ST.items[x.id]&&ST.items[x.id].s==='review';});
    else if(f==='left')list=list.filter(function(x){return !(ST.items[x.id]&&ST.items[x.id].a);});
    else if(f==='wrong')list=list.filter(function(x){return ST.items[x.id]&&ST.items[x.id].a&&!ST.items[x.id].ok;});
    if(q)list=list.filter(function(x){return matchQ(x,q);});
    if(!list.length)return;
    shown+=list.length;
    h+='<div class="shead" id="sec-'+sec.id+'"><span class="snum">'+secNum(sec.id)+'</span><h2>'+esc(sec.title)+'</h2>'+
       '<span class="meta">'+list.length+' أسئلة · '+pagesOf(sec)+'</span></div>';
    list.forEach(function(x){h+=cardHTML(x);});
  });
  if(!shown)h+='<div class="empty">'+(q?'مفيش سؤال فيه «'+esc($('#q').value)+'».':'مفيش أسئلة في الفلتر ده.')+'</div>';
  if(!q&&f==='all'){
    h+='<div class="shead" id="sec-s24"><span class="snum">م</span><h2>أسئلة مفتوحة (Word)</h2><span class="meta">'+Q.open.length+' أسئلة</span></div>';
    Q.open.forEach(function(o,i){h+=openCardHTML(o,i);});
  }
  return h;
}

function matchQ(q,nq){
  var hay=[q.question,q.explanation,q.answer_text].concat(['A','B','C','D'].map(function(L){return q.options[L]||'';})).join(' ');
  return norm(hay).indexOf(nq)>-1;
}

function viewAnalysis(){
  if(!AN)return '<div class="empty">ملف التحليل مش موجود.</div>';
  var h='<h2 class="vt">تحليل الملف</h2><p class="vsub">محسوب من أسئلة الملف نفسها: التوزيع، القوالب المتكررة، الفخاخ، والأسئلة اللي إجابتها ناقصة في المصدر.</p>';
  // letters
  var L=AN.letters,tot=L.A+L.B+L.C+L.D;
  h+='<div class="card"><h3>حرف الإجابة</h3><div style="display:flex;gap:22px;flex-wrap:wrap;margin:6px 0 8px">';
  ['A','B','C','D'].forEach(function(k){
    h+='<div><b class="mono" style="font-size:20px">'+ar(L[k])+'</b><div class="muted" style="font-size:12px">'+k+' · '+ar(Math.round(100*L[k]/tot))+'٪</div></div>';
  });
  h+='</div><p>الأسئلة اللي إجابتها B أكتر من نص الأسئلة اللي إجابتها A وD مع بعض. يعني مفيش نمط تتوقعه، ومتحفظش الحرف — اقرا الخيار نفسه.</p></div>';
  // distribution
  h+='<div class="card"><h3>توزيع الأسئلة على الأقسام</h3><div>';
  AN.dist.forEach(function(d){
    h+='<div class="distrow"><div class="nm"><b>'+esc(d.title)+'</b><div class="bar" style="margin-top:2px"><i style="width:'+d.pct+'%"></i></div></div>'+
       '<div class="n">'+ar(d.count)+'</div><div class="p">'+ar(d.pct)+'٪</div></div>';
  });
  h+='</div><p style="margin-top:10px">أكبر '+ar(3)+' أقسام: '+AN.dist.slice(0,3).map(function(d){return esc(d.title)+' ('+ar(d.count)+')';}).join(' · ')+'.</p></div>';
  // templates
  h+='<div class="card"><h3>قوالب بتتكرر</h3>';
  AN.templates.forEach(function(t){
    h+='<p><b>'+esc(t.stem)+'</b> — '+ar(t.count)+' أسئلة · الإجابات: '+
       Object.keys(t.letters).map(function(k){return k+'='+ar(t.letters[k]);}).join(' / ')+'<br><span class="muted">'+esc(t.note)+'</span></p>';
  });
  h+='</div>';
  // repeats
  if(AN.repeats&&AN.repeats.length){
    h+='<div class="card"><h3>نفس الفكرة بصيغتين (إجابة واحدة)</h3>';
    AN.repeats.forEach(function(p){h+=pairHTML(p,'نفس الإجابة: '+p.aa+' — '+p.ta);});
    h+='</div>';
  }
  // traps
  h+='<div class="card"><h3>فخاخ: شكل السؤال واحد والإجابة مختلفة</h3>';
  (AN.traps||[]).forEach(function(p){
    h+=pairHTML(p,'الإجابة في '+ar(p.a)+': '+p.aa+' — '+p.ta+'<br>الإجابة في '+ar(p.b)+': '+p.ab+' — '+p.tb);
  });
  (AN.extraTraps||[]).forEach(function(t){
    h+='<div class="card" style="background:#fff;margin:10px 0 0;padding:13px 15px"><p style="margin:0"><b>س '+ar(t.a)+' ضد س '+ar(t.b)+'</b> — '+esc(t.why)+'</p></div>';
  });
  h+='</div>';
  // gaps
  h+='<div class="card"><h3>إجابات ناقصة أو مش متأكد منها</h3>';
  (AN.noAnswer||[]).forEach(function(x){
    h+='<p><span class="tagline warn">مفيش إجابة في الملف</span> س '+ar(x.n)+' — '+esc(x.question)+'<br><span class="muted">سايبها من غير إجابة على الصفحة، والملف مفيهوش سطر إجابة للسؤال ده.</span></p>';
  });
  (AN.flags||[]).forEach(function(x){
    h+='<p><span class="tagline warn">مش متأكد</span> س '+ar(x.n)+' — '+esc(x.question)+'<br><span class="muted">سطر الإجابة ظهر منفصل عن السؤال في الملف؛ الإجابة المكتوبة على الصفحة هي اللي في الملف.</span></p>';
  });
  h+='</div>';
  h+='<div class="card"><h3>ثغرات وملاحظات في المصدر</h3>';
  AN.issues.forEach(function(i){
    h+='<p><b>'+esc(i.title)+'</b> <span class="muted mono" style="font-size:11px">'+esc(i.where||'')+'</span><br>'+esc(i.detail)+'</p>';
  });
  h+='</div>';
  h+='<div class="card"><h3>الملفات</h3>';
  (AN.sourceFiles||[]).forEach(function(f){
    h+='<p class="mono" style="font-size:12.5px">'+esc(f.file)+'</p>';
  });
  h+='<p class="muted" style="font-size:12.5px">'+ar(Q.meta.counts.mcq)+' اختيار من متعدد + '+ar(Q.meta.counts.open)+' مفتوحة = '+ar(Q.meta.counts.total)+' سؤال.</p></div>';
  return h;
}
function pairHTML(p,note){
  return '<div class="pair">'+
    '<div class="p1"><div class="qn">س '+ar(p.a)+'</div><div class="qt"'+dattr(p.qa)+'>'+esc(p.qa)+'</div><div class="an">'+esc(p.ta)+'</div></div>'+
    '<div class="p1"><div class="qn">س '+ar(p.b)+'</div><div class="qt"'+dattr(p.qb)+'>'+esc(p.qb)+'</div><div class="an">'+esc(p.tb)+'</div></div>'+
    '</div><p class="muted" style="font-size:12.5px;margin:-6px 0 14px">'+note+'</p>';
}

function viewMethods(){
  var top=AN?AN.dist.slice(0,3).map(function(d){return esc(d.title);}).join('، '):'';
  var h='<h2 class="vt">طرق المذاكرة</h2><p class="vsub">أربع طرق، كل واحدة مبنية على حاجة في الملف نفسه — مش نصايح عامة.</p><div class="mgrid">';
  h+='<div class="mcard"><h3><span class="num">٠١</span> تكثيف</h3><p>٢٠ سؤال من أكبر الأقسام في الملف ('+top+')، والشرح مخفي لحد ما تجاوب. التركيز على الأقسام اللي فيها أسئلة أكتر مش على اللي بتحبها.</p><a class="btn pri go" href="#/drill">ابدأ التكثيف</a></div>';
  h+='<div class="mcard"><h3><span class="num">٠٢</span> بطاقات</h3><p>بطاقة لكل سؤال: السؤال قدامك، والإجابة الصح ورا البطاقة بنص الملف. مفيدة للحاجات اللي بتتلخبط فيها (الألوان، تعريفات التصيّد، أنواع المخاطر).</p><a class="btn pri go" href="#/cards">افتح البطاقات</a></div>';
  h+='<div class="mcard"><h3><span class="num">٠٣</span> امتحان بوقت</h3><p>٦٠ دقيقة، ٤٠ سؤال اختيار من متعدد موزّعين بنسبة كل قسم في الملف، وسؤالين مفتوحين. بتشوف درجتك في الآخر.</p><a class="btn pri go" href="#/exam">افتح الاختبار</a></div>';
  h+='<div class="mcard"><h3><span class="num">٠٤</span> مراجعة آخر ساعة</h3><p>أهم ٢٠ نقطة، الأسئلة المفتوحة السبعة، والفخاخ والثغرات اللي في الملف — صفحة واحدة تقراها قبل الامتحان.</p><a class="btn pri go" href="#/last">افتح المراجعة</a></div>';
  h+='</div>';
  if(AN){
    h+='<div class="card" style="margin-top:14px"><h3>ليه الطرق دي</h3><p>الأسئلة مش موزعة بالتساوي: '+esc(AN.dist[0].title)+' فيه '+ar(AN.dist[0].count)+' سؤال و'+esc(AN.dist[AN.dist.length-1].title)+' فيه '+ar(AN.dist[AN.dist.length-1].count)+'. '+
       'وفي '+ar((AN.traps||[]).length+(AN.extraTraps||[]).length)+' فخ: سؤالين شكلهم واحد وإجابتهم مختلفة. و'+ar((AN.noAnswer||[]).length+(AN.flags||[]).length)+' سؤال إجابته ناقصة أو مش متأكد منها في المصدر.</p></div>';
  }
  return h;
}

/* drill */
var DRILL=null;
function drillSet(){
  if(DRILL)return DRILL;
  var out=[];
  var order=(AN?AN.dist:[]).map(function(d){return d.id;});
  var idx=0;
  while(out.length<20&&idx<40){
    var added=false;
    order.forEach(function(id){
      if(out.length>=20)return;
      var sec=SECBY[id];if(!sec)return;
      var qs=sec.questions.map(function(n){return Q.mcq.find(function(x){return x.n===n;});}).filter(function(x){return x&&x.answer;});
      if(qs[idx]){out.push(qs[idx].id);added=true;}
    });
    if(!added)break;idx++;
  }
  DRILL=out;return out;
}
function viewDrill(){
  var ids=drillSet();
  var done=ids.filter(function(id){return ST.items[id]&&ST.items[id].a;}).length;
  var ok=ids.filter(function(id){return ST.items[id]&&ST.items[id].ok;}).length;
  var h='<h2 class="vt">تكثيف · ٢٠ سؤال</h2><p class="vsub">الشرح مخفي لحد ما تجاوب. '+ar(done)+' من '+ar(ids.length)+' اتجاوبوا'+(done?(' · '+ar(ok)+' صح'):'')+'.</p>';
  h+='<div class="bar" style="margin-bottom:18px"><i style="width:'+Math.round(100*done/ids.length)+'%"></i></div>';
  ids.forEach(function(id){var q=QBY[id];if(!q)return;
    h+='<div class="shead"><span class="snum">'+secNum(q.section)+'</span><h2 style="font-size:15px">'+esc(secTitle(q.section))+'</h2></div>'+cardHTML(q,{forceReview:true});
  });
  return h;
}

/* cards */
var CIDX=0;
function cardsList(){
  var a=Q.mcq.filter(function(q){return q.answer;}).map(function(q){return {id:q.id,qt:q.question,an:q.answer+' — '+q.answer_text};});
  Q.open.forEach(function(o){a.push({id:o.id,qt:o.question,an:o.answer_en});});
  return a;
}
function viewCards(){
  var list=cardsList();
  if(CIDX>=list.length)CIDX=0;
  var c=list[CIDX];
  var h='<h2 class="vt">بطاقات</h2><p class="vsub">دوس على البطاقة تشوف الإجابة. '+ar(CIDX+1)+' من '+ar(list.length)+'.</p>';
  h+='<div class="fc" id="fc"><p class="lbl">سؤال '+ar(CIDX+1)+'</p><p class="qt"'+dattr(c.qt)+'>'+esc(c.qt)+'</p><div class="an" hidden>'+esc(c.an)+'</div><p class="hint">دوس تشوف الإجابة</p></div>';
  h+='<div style="display:flex;gap:8px"><button class="btn" id="prev">السابق</button><button class="btn pri" id="next">التالي</button></div>';
  return h;
}
function bindFlash(){
  var fc=$('#fc');if(!fc)return;
  fc.addEventListener('click',function(){
    var an=fc.querySelector('.an');an.hidden=!an.hidden;
    fc.querySelector('.hint').textContent=an.hidden?'دوس تشوف الإجابة':'دوس تخفيها';
  });
  var n=$('#next'),p=$('#prev');
  if(n)n.onclick=function(){CIDX++;route();};
  if(p)p.onclick=function(){CIDX=Math.max(0,CIDX-1);route();};
}

/* last hour */
function viewLast(){
  var h='<h2 class="vt">مراجعة آخر ساعة</h2><p class="vsub">أهم ٢٠ نقطة، الأسئلة المفتوحة، والفخاخ — في صفحة واحدة.</p>';
  h+='<div class="card"><h3>أهم ٢٠ نقطة</h3>';
  Q.top20.forEach(function(t,i){
    h+='<p><b class="mono" style="font-size:12px;color:#6b6f76">'+ar(i+1)+'</b> <b>'+esc(t.point)+'</b> — '+esc(t.why)+' <span class="muted mono" style="font-size:11px">'+esc(t.refs)+'</span></p>';
  });
  h+='</div>';
  h+='<div class="card"><h3>الأسئلة المفتوحة السبعة</h3>';
  Q.open.forEach(function(o){
    h+='<p><b'+dattr(o.question)+'>'+esc(o.question)+'</b><br>'+esc(o.answer_en)+'</p>';
  });
  h+='</div>';
  if(AN){
    h+='<div class="card"><h3>الفخاخ</h3>';
    (AN.traps||[]).forEach(function(p){
      h+='<p><b>س '+ar(p.a)+':</b> '+esc(p.qa)+' → <b>'+p.aa+'</b><br><b>س '+ar(p.b)+':</b> '+esc(p.qb)+' → <b>'+p.ab+'</b></p>';
    });
    (AN.extraTraps||[]).forEach(function(t){h+='<p><b>س '+ar(t.a)+' ضد س '+ar(t.b)+'</b> — '+esc(t.why)+'</p>';});
    h+='</div>';
    h+='<div class="card"><h3>ثغرات المصدر</h3>';
    AN.issues.forEach(function(i){h+='<p><b>'+esc(i.title)+'</b> — '+esc(i.detail)+'</p>';});
    h+='</div>';
  }
  return h;
}

/* open questions */
function viewOpen(){
  var h='<h2 class="vt">الأسئلة المفتوحة · '+ar(Q.open.length)+'</h2><p class="vsub">من ملف الـWord، بالإنجليزي والعربي. الإجابة مخفية لحد ما تدوس.</p>';
  Q.open.forEach(function(o,i){
    h+='<article class="q" data-oid="'+o.id+'"><div class="qn"><span>م '+ar(i+1)+'</span>'+(o.source?('<span class="tag">'+esc(o.source.file)+' · س '+ar(o.source.q)+'</span>'):'')+'</div>';
    h+='<p class="qtext" dir="ltr">'+esc(o.question)+'</p>';
    h+='<div class="qfoot" style="margin-top:4px"><button class="btn pri" data-reveal="'+o.id+'">اعرض الإجابة</button></div>';
    h+='<div class="qa" data-ans="'+o.id+'" hidden>';
    h+='<div class="col"><h4>EN</h4><p dir="ltr" style="text-align:left">'+esc(o.answer_en)+'</p></div>';
    h+='<div class="col"><h4>AR</h4><p>'+esc(o.answer_ar)+'</p></div>';
    h+='</div></article>';
  });
  return h;
}
function bindOpen(){
  var m=$('#main');if(m.dataset.openBound)return;m.dataset.openBound='1';
  m.addEventListener('click',function(e){
    var b=e.target.closest('[data-reveal]');if(!b)return;
    var box=$('[data-ans="'+b.getAttribute('data-reveal')+'"]');
    if(box){box.hidden=!box.hidden;b.textContent=box.hidden?'اعرض الإجابة':'اخفي الإجابة';}
  });
}

/* notes */
function viewNotes(){
  var marks=Q.mcq.filter(function(q){return ST.items[q.id]&&ST.items[q.id].s==='review';});
  var wrong=Q.mcq.filter(function(q){return ST.items[q.id]&&ST.items[q.id].a&&!ST.items[q.id].ok;});
  var h='<h2 class="vt">ملاحظاتي</h2><p class="vsub">الأسئلة اللي علّمتها، واللي غلطت فيها، والثغرات اللي في المصدر.</p>';
  h+='<div class="card"><h3>راجعها بعدين · '+ar(marks.length)+'</h3>';
  h+=marks.length?marks.map(function(q){return '<p><b>س '+ar(q.n)+'</b> — '+esc(q.question)+'</p>';}).join(''):'<p class="muted">لسه مفيش أسئلة متعلّمة.</p>';
  h+='</div>';
  h+='<div class="card"><h3>غلطت فيها · '+ar(wrong.length)+'</h3>';
  h+=wrong.length?wrong.map(function(q){return '<p><b>س '+ar(q.n)+'</b> — '+esc(q.question)+'<br><span class="muted">الصح: '+q.answer+' — '+esc(q.answer_text)+'</span></p>';}).join(''):'<p class="muted">لسه مفيش أخطاء مسجلة.</p>';
  h+='</div>';
  if(AN){h+='<div class="card"><h3>ثغرات المصدر</h3>'+AN.issues.map(function(i){return '<p><b>'+esc(i.title)+'</b> — '+esc(i.detail)+'</p>';}).join('')+'</div>';}
  return h;
}

/* exam */
var EXKEY='hs.exam.v1';
var EXS=null;
function loadExam(){try{var r=localStorage.getItem(EXKEY);EXS=r?JSON.parse(r):null;}catch(e){EXS=null;}}
function saveExam(){try{if(EXS)localStorage.setItem(EXKEY,JSON.stringify(EXS));else localStorage.removeItem(EXKEY);}catch(e){}}
function model(id){return EX&&EX.models?EX.models.filter(function(m){return m.id===id;})[0]:null;}
function viewExam(){
  var h='<h2 class="vt">الاختبار</h2>';
  h+='<p class="vsub">'+(EX?esc(EX.note):'')+'</p>';
  if(!EX)return h+'<div class="empty">ملف الاختبار مش موجود.</div>';
  if(!EXS||!EXS.model){
    h+='<p class="side-t" style="font-size:12px">النماذج</p>';
    EX.models.forEach(function(m){
      if(m.state==='ready'){
        h+='<button class="pick" data-model="'+m.id+'"><span class="bdg">'+ar(m.mcq.length)+'</span><span class="txt"><b>'+esc(m.title)+'</b> — '+esc(m.name)+'<br><span class="muted" style="font-size:12.5px">'+ar(m.minutes)+' دقيقة · '+ar(m.mcq.length)+' اختيار + '+ar(m.open.length)+' مفتوح · '+ar(m.marks.total)+' درجة</span></span></button>';
      }else{
        h+='<div class="await" style="margin-bottom:8px"><b style="color:#08090a">'+esc(m.title)+' — '+esc(m.name)+'</b><br>مستني المحتوى</div>';
      }
    });
    h+='<div class="card" style="margin-top:14px"><h3>شكل النموذج</h3><p class="muted">'+esc(EX.note)+'. الأسئلة بنصها من الملف، والتوزيع على الأقسام بنسبة عدد أسئلة كل قسم، والدرجات والوقت من التحليل.</p></div>';
    return h;
  }
  var m=model(EXS.model);
  if(!m)return h+'<div class="empty">النموذج مش موجود.</div>';
  var total=m.mcq.length+m.open.length;
  var answeredN=Object.keys(EXS.ans||{}).length;
  var left=Math.max(0,Math.round((EXS.endsAt-Date.now())/1000));
  var mm=String(Math.floor(left/60)).padStart(2,'0'),ss=String(left%60).padStart(2,'0');
  h+='<div class="exbar"><span class="t'+(left<300?' low':'')+'" id="clock">'+ar(mm)+':'+ar(ss)+'</span>'+
     '<span class="muted mono" style="font-size:12px">'+ar(answeredN)+'/'+ar(total)+'</span>'+
     '<div class="prog bar"><i style="width:'+Math.round(100*answeredN/total)+'%"></i></div>'+
     '<button class="btn pri" id="submitExam">سلّم</button>'+
     '<button class="btn" id="abortExam">إلغاء</button></div>';
  h+='<p class="vsub">'+esc(m.title)+' · '+esc(m.name)+' · '+ar(m.minutes)+' دقيقة · '+ar(m.marks.total)+' درجة</p>';
  if(EXS.done){
    var sc=scoreOf(m);
    h+='<div class="card"><h3>النتيجة</h3><div class="score">'+
       '<div><b>'+ar(sc.mcq)+'</b><span>من '+ar(m.marks.mcq)+' (اختيار)</span></div>'+
       '<div><b>'+ar(sc.open)+'</b><span>من '+ar(m.marks.open)+' (مفتوح)</span></div>'+
       '<div><b>'+ar(sc.total)+'</b><span>من '+ar(m.marks.total)+'</span></div>'+
       '<div><b>'+ar(Math.round(100*sc.total/m.marks.total))+'٪</b><span>النسبة</span></div></div>'+
       '<p class="muted">المفتوح بيتقيّم ذاتيًا: شوف الإجابة النموذجية وحدد درجتك من ٥.</p></div>';
  }
  m.mcq.forEach(function(id,i){
    var q=QBY[id];if(!q)return;
    var s={a:EXS.ans&&EXS.ans[id],ok:EXS.ans&&EXS.ans[id]===q.answer};
    var hh='<article class="q" data-exam="'+id+'"><div class="qn"><span>'+ar(i+1)+'</span><span class="tag">'+esc(secTitle(q.section))+'</span></div>';
    hh+='<p class="qtext"'+(hasAr(q.question)?'':' dir="ltr"')+'>'+esc(q.question)+'</p>';
    hh+=optsHTML(q,s);
    if(EXS.done&&q.explanation)hh+='<div class="why"><b>ليه:</b> '+esc(q.explanation)+'</div>';
    hh+='</article>';
    h+=hh;
  });
  m.open.forEach(function(id,i){
    var o=QBY[id];if(!o)return;
    h+='<article class="q" data-open="'+id+'"><div class="qn"><span>م '+ar(i+1)+'</span><span class="tag">سؤال مفتوح · ٥ درجات</span></div>';
    h+='<p class="qtext" dir="ltr">'+esc(o.question)+'</p>';
    if(!EXS.done){
      h+='<p class="muted" style="font-size:13px">اكتب إجابتك في ورقة، ولما تسلّم هتشوف الإجابة النموذجية وتقيّم نفسك.</p>';
    }else{
      h+='<div class="qa"><div class="col"><h4>EN</h4><p dir="ltr" style="text-align:left">'+esc(o.answer_en)+'</p></div><div class="col"><h4>AR</h4><p>'+esc(o.answer_ar)+'</p></div></div>';
      h+='<div class="selfgrade">درجتي: ';
      for(var g=0;g<=5;g++)h+='<button data-grade="'+g+'" data-oid="'+id+'"'+(EXS.open&&EXS.open[id]===g?' class="on"':'')+'>'+ar(g)+'</button>';
      h+='</div>';
    }
    h+='</article>';
  });
  return h;
}
function scoreOf(m){
  var mcq=0;
  m.mcq.forEach(function(id){var q=QBY[id];if(q&&EXS.ans&&EXS.ans[id]===q.answer)mcq++;});
  var op=0;Object.keys(EXS.open||{}).forEach(function(k){op+=EXS.open[k]||0;});
  return {mcq:mcq,open:op,total:mcq+op};
}
var clockT=null;
function bindExam(){
  var m=EXS&&EXS.model?model(EXS.model):null;
  if(clockT){clearInterval(clockT);clockT=null;}
  var mn=$('#main');
  if(!mn.dataset.examBound){mn.dataset.examBound='1';
  mn.addEventListener('click',function(e){
    var p=e.target.closest('[data-model]');
    if(p){startExam(p.getAttribute('data-model'));return;}
    var pick=e.target.closest('[data-pick]');
    if(pick&&EXS&&!EXS.done){
      var card=pick.closest('[data-exam]');var id=card.getAttribute('data-exam');
      EXS.ans=EXS.ans||{};EXS.ans[id]=pick.getAttribute('data-pick');saveExam();route();return;
    }
    if(e.target.closest('#submitExam')){finishExam();return;}
    if(e.target.closest('#abortExam')){
      if(confirm('تلغي الاختبار وتشيل الإجابات؟')){EXS=null;saveExam();route();}
      return;
    }
    var g=e.target.closest('[data-grade]');
    if(g){EXS.open=EXS.open||{};EXS.open[g.getAttribute('data-oid')]=+g.getAttribute('data-grade');saveExam();route();return;}
  });}
  if(m&&EXS&&!EXS.done){
    clockT=setInterval(function(){
      var left=Math.max(0,Math.round((EXS.endsAt-Date.now())/1000));
      var c=$('#clock');
      if(c){c.textContent=ar(String(Math.floor(left/60)).padStart(2,'0'))+':'+ar(String(left%60).padStart(2,'0'));
        if(left<300)c.classList.add('low');}
      if(left<=0){clearInterval(clockT);clockT=null;finishExam();}
    },1000);
  }
}
function startExam(id){
  var m=model(id);if(!m)return;
  EXS={model:id,ans:{},open:{},startedAt:Date.now(),endsAt:Date.now()+m.minutes*60000,done:false};
  saveExam();route();
}
function finishExam(){
  if(!EXS||EXS.done)return;
  EXS.done=true;EXS.endsAt=Date.now();saveExam();route();
}

/* ---------- router ---------- */
function onSearch(){ if(current===''||current==='open'){route();} else {location.hash='#/';} }
var current='';
function route(){
  if(!Q)return;
  indexData();
  var hash=location.hash.replace(/^#\/?/,'');
  var secMatch=hash.match(/^sec-(.+)$/);
  if(secMatch){hash='';}
  current=hash;
  var html='';
  if(hash==='')html=viewReview();
  else if(hash==='analysis')html=viewAnalysis();
  else if(hash==='methods')html=viewMethods();
  else if(hash==='drill')html=viewDrill();
  else if(hash==='cards')html=viewCards();
  else if(hash==='last')html=viewLast();
  else if(hash==='open')html=viewOpen();
  else if(hash==='notes')html=viewNotes();
  else if(hash==='exam')html=viewExam();
  else html=viewReview();
  var main=$('#main');
  main.innerHTML=html;
  renderSide(current);
  if(hash==='')bindCardsRoot();
  setToph();
  requestAnimationFrame(measureTwoCol);
  if(hash==='cards')bindFlash();
  if(hash==='open')bindOpen();
  if(hash==='exam')bindExam();
  if(secMatch){var el=document.getElementById('sec-'+secMatch[1]);if(el)el.scrollIntoView({block:'start'});}
  else window.scrollTo({top:0,behavior:'instant'in document.documentElement.style?'instant':'auto'});
}
function measureTwoCol(){
  if(window.innerWidth<861)return;
  $$('.opts').forEach(function(o){
    if(o.dataset.m)return;o.dataset.m='1';
    var opts=$$('.opt',o);if(opts.length<2)return;
    var lh=parseFloat(getComputedStyle(opts[0]).lineHeight)||20;
    o.classList.add('two');
    var bad=opts.some(function(b){var t=b.querySelector('.txt');return t.getBoundingClientRect().height>lh*1.35;});
    if(bad)o.classList.remove('two');
  });
}
function bindCardsRoot(){bindQ($('#main'));}

function bindQ(root){
  if(root.dataset.bound)return;
  root.dataset.bound='1';
  root.addEventListener('click',function(e){
    var fb=e.target.closest('[data-filter]');
    if(fb){ST.filter=fb.getAttribute('data-filter');save();route();return;}
    if(e.target.closest('[data-hide]')){window.toggleHide();return;}
    var rb=e.target.closest('#resumeBtn');
    if(rb){e.preventDefault();var t=resumeTarget();
      var el=document.getElementById('q-'+t.q.id);
      if(el){el.scrollIntoView({block:'center'});el.style.outline='2px solid var(--acc)';setTimeout(function(){el.style.outline='';},1600);}
      return;}
    if(e.target.closest('[data-top]')){window.scrollTo({top:0,behavior:'smooth'});return;}
    var rev=e.target.closest('[data-reveal]');
    if(rev){var box=$('[data-ans="'+rev.getAttribute('data-reveal')+'"]');
      if(box){box.hidden=!box.hidden;rev.textContent=box.hidden?'اعرض الإجابة':'اخفي الإجابة';}return;}
    var card=e.target.closest('.q[data-id]');if(!card)return;
    var id=card.getAttribute('data-id'),q=QBY[id];if(!q)return;
    var pick=e.target.closest('[data-pick]');
    if(pick){var s=it(id);s.a=pick.getAttribute('data-pick');s.ok=(s.a===q.answer);s.s=s.s||'seen';ST.last=id;save();swap(card,q);syncChrome();return;}
    if(e.target.closest('[data-know]')){var s2=it(id);s2.s='seen';if(!s2.a){s2.a=q.answer;s2.ok=true;}ST.last=id;save();swap(card,q);syncChrome();return;}
    if(e.target.closest('[data-mark]')){var s3=it(id);s3.s=(s3.s==='review')?'seen':'review';save();swap(card,q);syncChrome();return;}
  });
}

function swap(card,q){
  var tmp=document.createElement('div');tmp.innerHTML=cardHTML(q);
  card.replaceWith(tmp.firstChild);
  requestAnimationFrame(measureTwoCol);
}
function syncChrome(){
  var side=$('#side');
  if(side)renderSide(current);
  var st=$('.statrow .stats');
  if(st&&current===''){
    var done=countAnswered(),tot=Q.meta.counts.mcq+Q.meta.counts.open,pct=Math.round(100*done/Q.meta.counts.mcq);
    st.innerHTML='<span><b>'+Q.meta.counts.mcq+'</b> اختيار</span><span class="sep">·</span><span><b>'+Q.meta.counts.open+'</b> مفتوحة</span><span class="sep">·</span><span><b>'+Q.meta.counts.sections+'</b> قسم</span><span class="sep">·</span><span>اتجاوب <b>'+done+'</b>/'+tot+' (<b>'+pct+'%</b>)</span>';
    var b=$('.hero .bar i');if(b)b.style.width=pct+'%';
    var r=$('#resumeBtn');if(r)r.textContent=resumeLabel();
  }
}

loadExam();
boot();
