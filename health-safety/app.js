/* الصحة والسلامة — app */
'use strict';
var Q=null, GL=null, EX=null;
var $=function(s,r){return (r||document).querySelector(s);};
var $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s));};
function hasAr(s){return /[\u0600-\u06FF]/.test(s||'');}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function norm(s){
  return String(s||'')
    .replace(/[\u064B-\u0652\u0670\u0640]/g,'')
    .replace(/[\u0623\u0625\u0622\u0671]/g,'\u0627')
    .replace(/\u0649/g,'\u064A').replace(/\u0629/g,'\u0647')
    .replace(/[\u200C-\u200F]/g,'').toLowerCase();
}

/* ---------- data ---------- */
function boot(){
  Promise.all([
    fetch('questions.json',{cache:'no-cache'}).then(function(r){return r.json();}),
    fetch('glossary.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return [];}),
    fetch('exams.json',{cache:'no-cache'}).then(function(r){return r.json();}).catch(function(){return null;})
  ]).then(function(a){
    Q=a[0];GL=a[1]||[];EX=a[2];
    indexData();loadExam();
    $('#q').addEventListener('input',function(){route();});
    $('#fab').addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});
    window.addEventListener('scroll',function(){$('#fab').classList.toggle('show',window.scrollY>700);},{passive:true});
    window.addEventListener('hashchange',route);
    var qIn=$('#q');
    function fitSearch(){qIn.placeholder=(window.innerWidth<=700)?'بحث':'دوّر في الأسئلة';}
    fitSearch();window.addEventListener('resize',fitSearch);
    document.addEventListener('keydown',function(e){
      if(e.key==='/'&&document.activeElement!==$('#q')){e.preventDefault();$('#q').focus();}
      else if(e.key==='Escape'){$('#q').blur();}
    });
    route();
  }).catch(function(){
    $('#main').innerHTML='<p class="empty">تعذّر تحميل ملف الأسئلة. حدّث الصفحة.</p>';
  });
}
var SECBY={},QBY={};
function indexData(){
  Q.sections.forEach(function(s){SECBY[s.id]=s;});
  Q.mcq.forEach(function(q){QBY[q.id]=q;});
  Q.open.forEach(function(q){QBY[q.id]=q;});
}
function secNum(id){var i=Q.sections.findIndex(function(s){return s.id===id;});return i<0?'':String(i+1).padStart(2,'0');}
function secTitle(id){return SECBY[id]?SECBY[id].title:(id||'');}
function pagesOf(sec){
  var ps=[];
  (sec.questions||[]).forEach(function(n){var q=Q.mcq.find(function(x){return x.n===n;});if(q&&q.source&&q.source.page)ps.push(q.source.page);});
  ps=Array.from(new Set(ps)).sort(function(a,b){return a-b;});
  if(!ps.length)return '';
  return ps.length===1?('PDF ص '+ps[0]):('PDF ص '+ps[0]+'–'+ps[ps.length-1]);
}
function matchQ(q,nq){
  var hay=[q.question,q.question_ar||'',q.explanation||'',q.answer_text||''].concat(['A','B','C','D'].map(function(L){return (q.options&&q.options[L])||'';})).join(' ');
  return norm(hay).indexOf(nq)>-1;
}

/* ---------- review ---------- */
function optsHTML(q){
  var h='<ol class="opts">';
  ['A','B','C','D'].forEach(function(L){
    var t=q.options&&q.options[L];if(t==null)return;
    var ok=(L===q.answer);
    h+='<li'+(ok?' class="ok"':'')+'><span class="l">'+L+'</span><span class="t"'+(hasAr(t)?'':' dir="ltr"')+'>'+esc(t)+'</span></li>';
  });
  h+='</ol>';return h;
}
function qHTML(q,ord,tot){
  var ltr=!hasAr(q.question);
  var h='<div class="q" id="q-'+q.id+'">';
  var src=(String(ord)===String(q.n)?'':('في الملف س '+q.n+' · '))+(q.source&&q.source.page?('PDF ص '+q.source.page):'');
  h+='<p class="qn"><span class="run">س '+ord+(tot?(' من '+tot):'')+'</span>'+
     (src?(' · <span class="src">'+src+'</span>'):'')+
     (q.flags&&q.flags.length?' · <span class="flag">إجابة المصدر مش متأكد</span>':'')+
     (!q.answer?' · <span class="flag">مفيش سطر إجابة في الملف</span>':'')+'</p>';
  h+='<p class="qt"'+(ltr?' dir="ltr"':'')+'>'+esc(q.question)+'</p>';
  if(q.question_ar)h+='<p class="qar">'+esc(q.question_ar)+'</p>';
  h+=optsHTML(q);
  if(q.explanation)h+='<p class="why"><b>ليه:</b> '+esc(q.explanation)+'</p>';
  h+='</div>';
  return h;
}
function openHTML(o,i){
  var h='<div class="open-q"><p class="qn">م '+(i+1)+(o.source?(' · '+esc(o.source.file)):'')+'</p>';
  h+='<p class="qt"'+(hasAr(o.question)?'':' dir="ltr"')+'>'+esc(o.question)+'</p>';
  if(o.question_ar)h+='<p class="qar">'+esc(o.question_ar)+'</p>';
  if(o.answer_en)h+='<p class="ans"><span class="lbl">EN</span><span dir="ltr">'+esc(o.answer_en)+'</span></p>';
  if(o.answer_ar)h+='<p class="ans"><span class="lbl">AR</span>'+esc(o.answer_ar)+'</p>';
  if(o.grading)h+='<p class="ans"><span class="lbl">تصحيح</span>'+esc(o.grading)+'</p>';
  h+='</div>';return h;
}
function viewReview(){
  var nq=norm($('#q').value||'');
  var h='<h1>الصحة والسلامة</h1><p class="lede">'+Q.meta.counts.mcq+' سؤال اختيار من متعدد و'+Q.meta.counts.open+' أسئلة مفتوحة على '+Q.meta.counts.sections+' قسم. الإجابة الصح معلّمة على الجنب، والشرح تحت كل سؤال.</p>';
  if(!nq){
    var idx='';
    Q.sections.forEach(function(s){
      if(s.id==='s24')return;
      idx+='<a href="#sec-'+s.id+'"><span class="sn">'+secNum(s.id)+'</span><span class="t">'+esc(s.title)+'&nbsp;<span class="c">'+s.count+'</span></span></a>';
    });
    h+='<div class="index">'+idx+'</div>';
    h+='<details class="index-m"><summary>الأقسام · '+Q.meta.counts.sections+'</summary><div class="index-in">'+idx+'</div></details>';
  }
  var shown=0;
  Q.sections.forEach(function(sec){
    if(sec.id==='s24')return;
    var full=sec.questions.map(function(n){return Q.mcq.find(function(x){return x.n===n;});}).filter(Boolean);
    var list=nq?full.filter(function(x){return matchQ(x,nq);}):full;
    if(!list.length)return;
    shown+=list.length;
    h+='<h2 id="sec-'+sec.id+'"><span class="n">'+secNum(sec.id)+'</span>'+esc(sec.title)+' <span class="c">'+list.length+' أسئلة</span></h2>';
    if(pagesOf(sec))h+='<p class="meta">'+pagesOf(sec)+'</p>';
    list.forEach(function(x){h+=qHTML(x,full.indexOf(x)+1,full.length);});
  });
  if(nq&&!shown)h+='<p class="empty">مفيش سؤال فيه «'+esc($('#q').value)+'».</p>';
  if(!nq){
    h+='<h2 id="sec-s24"><span class="n">م</span>أسئلة مفتوحة <span class="c">'+Q.open.length+' أسئلة</span></h2>';
    h+='<p class="meta">من ملف الـWord</p>';
    Q.open.forEach(function(o,i){h+=openHTML(o,i);});
  }
  return h;
}

/* ---------- terms ---------- */
function viewTerms(){
  var h='<h1>المصطلحات</h1><p class="lede">'+GL.length+' مصطلح من الملفين: التعريف بنص المصدر، وجنبه الشرح العربي اللي في الملف.</p>';
  if(!GL.length)return h+'<p class="empty">ملف المصطلحات مش موجود.</p>';
  GL.forEach(function(t){
    h+='<div class="term"><dl><dt'+(hasAr(t.term)?'':' dir="ltr"')+'>'+esc(t.term)+'</dt>'+
       '<dd'+(t.arOnly?'':' dir="ltr"')+'>'+esc(t.def)+'</dd>'+
       (t.ar?('<dd class="ar">'+esc(t.ar)+'</dd>'):'')+
       '<dd class="ref">'+esc(t.ref||'')+'</dd></dl></div>';
  });
  return h;
}

/* ---------- exam ---------- */
var EXKEY='hs.exam.v3';
var EXST=null;
function loadExam(){
  try{var r=localStorage.getItem(EXKEY);EXST=r?JSON.parse(r):null;}catch(e){EXST=null;}
  if(!EXST||!EXST.models)EXST={models:{},active:null};
}
function saveExam(){try{localStorage.setItem(EXKEY,JSON.stringify(EXST));}catch(e){}}
function model(id){return EX&&EX.models?EX.models.filter(function(m){return m.id===id;})[0]:null;}
function stOf(id){EXST.models[id]=EXST.models[id]||{};return EXST.models[id];}
function hashStr(s){var h=0;for(var i=0;i<(s||'').length;i++){h=(h*31+s.charCodeAt(i))|0;}return h;}
function resolveQ(ref,defMarks){
  var q;
  if(typeof ref==='string'){q=QBY[ref];return q?{q:q,marks:defMarks||1}:null;}
  if(!ref||!ref.question)return null;
  q={id:ref.id||('x-'+Math.abs(hashStr(ref.question))),n:ref.n||'',section:ref.section||'',
     question:ref.question,question_ar:ref.question_ar||'',options:ref.options||{},answer:ref.answer,
     answer_text:ref.answer_text||((ref.options&&ref.answer)?(ref.options[ref.answer]||''):''),
     explanation:ref.explanation||'',answer_en:ref.answer_en||'',answer_ar:ref.answer_ar||'',
     grading:ref.grading||'',source:ref.source||null,flags:ref.flags||[]};
  QBY[q.id]=q;
  return {q:q,marks:ref.marks||defMarks||1};
}
function examItems(m){
  var out=[];
  (m.mcq||[]).forEach(function(r){var x=resolveQ(r,m.perMcq||1);if(x){x.kind='mcq';out.push(x);}});
  (m.open||[]).forEach(function(r){var x=resolveQ(r,m.perOpen||5);if(x){x.kind='open';out.push(x);}});
  return out;
}
function totalMarks(m){var t=0;examItems(m).forEach(function(x){t+=x.marks;});return t;}
function scoreModel(m){
  var items=examItems(m),st=stOf(m.id),got=0,tot=0;
  items.forEach(function(x){
    tot+=x.marks;
    if(x.kind==='mcq'){if(st.ans&&st.ans[x.q.id]===x.q.answer)got+=x.marks;}
    else{got+=((st.open&&st.open[x.q.id])||0);}
  });
  return {got:got,tot:tot,items:items};
}
function examHTML(){
  var h='<h1>الاختبار</h1>';
  if(!EX||!EX.models)return h+'<p class="empty">ملف الاختبار مش موجود.</p>';
  if(!EXST.active){
    h+='<p class="lede">ثلاثة نماذج: نموذجان متوقّعان من ميوس، ونموذج من تحليل الملف. كل نموذج مستقل بدرجاته ونتيجته.</p><div class="models">';
    EX.models.forEach(function(m){
      if(m.state!=='ready'){
        h+='<div class="model"><div class="txt"><p class="nm">'+esc(m.name||m.title)+'</p><p class="sub">'+esc(m.note||'مستني المحتوى')+'</p></div></div>';
        return;
      }
      var tm=totalMarks(m),st=stOf(m.id),res=st.done?scoreModel(m):null;
      h+='<div class="model"><div class="txt"><p class="nm">'+esc(m.name||m.title)+'</p>'+
         '<p class="sub">'+(m.mcq||[]).length+' اختيار + '+(m.open||[]).length+' مقالي · '+tm+' درجة'+(m.minutes?(' · '+m.minutes+' دقيقة'):' · من غير وقت')+'</p>'+
         (m.state==='ready'&&m.notice?('<p class="note">'+esc(m.notice)+'</p>'):'')+
         (res?('<p class="res">آخر نتيجة: '+res.got+' / '+res.tot+' ('+Math.round(100*res.got/(res.tot||1))+'%)</p>'):'')+
         '</div><button class="btn" data-model="'+m.id+'">'+(res?'ابدأ من جديد':'ابدأ')+'</button></div>';
    });
    h+='</div>';
    return h;
  }
  var m=model(EXST.active);
  if(!m)return h+'<p class="empty">النموذج مش موجود.</p>';
  var st=stOf(m.id),items=examItems(m),tm=totalMarks(m);
  var answeredN=items.filter(function(x){return st.ans&&st.ans[x.q.id];}).length;
  var left=Math.max(0,Math.round(((st.endsAt||Date.now())-Date.now())/1000));
  h+='<div class="examhead">';
  h+='<span class="prog">'+esc(m.name||m.title)+' · '+answeredN+' / '+items.length+'</span>';
  if(m.minutes&&!st.done)h+='<span class="t" id="clock">'+String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0')+'</span>';
  h+='<span class="sp"></span>';
  if(st.done)h+='<button class="btn ghost" id="backModels">النماذج</button>';
  else h+='<button class="btn ghost" id="abortExam">إلغاء</button><button class="btn" id="submitExam">سلّم</button>';
  h+='</div>';
  if(st.done){
    var sc=scoreModel(m);
    h+='<div class="score"><div><b>'+sc.got+'</b><span>من '+sc.tot+'</span></div>'+
       '<div><b>'+Math.round(100*sc.got/(sc.tot||1))+'%</b><span>النسبة</span></div></div>';
    var wrong=items.filter(function(x){return x.kind==='mcq'&&st.ans&&st.ans[x.q.id]&&st.ans[x.q.id]!==x.q.answer;});
    if(wrong.length){
      h+='<h2>الإجابات الغلط <span class="c">'+wrong.length+'</span></h2><div class="wrong">';
      wrong.forEach(function(x){
        var q=x.q;
        h+='<p><b'+(hasAr(q.question)?'':' dir="ltr"')+'>'+esc(q.question)+'</b><br>'+
           '<span class="y">إجابتك: '+esc(st.ans[q.id])+' — '+esc(q.options[st.ans[q.id]]||'')+'</span><br>'+
           '<span class="c">الصح: '+esc(q.answer)+' — '+esc(q.options[q.answer]||q.answer_text)+'</span>'+
           (q.explanation?('<br><span class="y">'+esc(q.explanation)+'</span>'):'')+'</p>';
      });
      h+='</div>';
    }
  }
  items.forEach(function(x,i){
    var q=x.q;
    if(x.kind==='mcq'){
      var a=st.ans&&st.ans[q.id];
      var ltr=!hasAr(q.question);
      h+='<div class="q"><p class="qn">'+(i+1)+(x.marks!==1?(' · '+x.marks+' درجات'):'')+(st.done&&a===q.answer?' · <span style="color:var(--acc)">صح</span>':'')+'</p>'+
         '<p class="qt"'+(ltr?' dir="ltr"':'')+'>'+esc(q.question)+'</p>'+
         (q.question_ar?('<p class="qar">'+esc(q.question_ar)+'</p>'):'');
      h+='<ol class="opts">';
      ['A','B','C','D'].forEach(function(L){
        var t=q.options[L];if(t==null)return;
        var cls='';
        if(st.done&&L===q.answer)cls=' class="ok"';
        else if(st.done&&a===L)cls=' class="bad"';
        var mark=(st.done&&L===q.answer)?'<span class="l" style="color:var(--acc)">'+L+' ✓</span>':('<span class="l">'+L+'</span>');
        h+='<li'+cls+'>'+(a===L&&!st.done?'<span class="l" style="color:var(--ink)">'+L+' ●</span>':mark)+
           '<span class="t"'+(hasAr(t)?'':' dir="ltr"')+'>'+esc(t)+'</span></li>';
      });
      h+='</ol>';
      if(!st.done){
        h+='<div class="grade">اختيارك: ';
        ['A','B','C','D'].forEach(function(L){
          if(q.options[L]==null)return;
          h+='<button data-pick="'+L+'" data-q="'+q.id+'"'+(a===L?' class="on"':'')+'>'+L+'</button>';
        });
        h+='</div>';
      } else if(q.explanation){
        h+='<p class="why"><b>ليه:</b> '+esc(q.explanation)+'</p>';
      }
      h+='</div>';
    }else{
      h+='<div class="open-q"><p class="qn">م '+(i+1)+' · '+x.marks+' درجات</p>'+
         '<p class="qt"'+(hasAr(q.question)?'':' dir="ltr"')+'>'+esc(q.question)+'</p>'+
         (q.question_ar?('<p class="qar">'+esc(q.question_ar)+'</p>'):'');
      if(!st.done){
        h+='<p class="why">اكتب إجابتك في ورقة. بعد التسليم تشوف الإجابة النموذجية ونقاط التصحيح وتحدد درجتك.</p>';
      }else{
        if(q.answer_en)h+='<p class="ans"><span class="lbl">EN</span><span dir="ltr">'+esc(q.answer_en)+'</span></p>';
        if(q.answer_ar)h+='<p class="ans"><span class="lbl">AR</span>'+esc(q.answer_ar)+'</p>';
        if(q.grading)h+='<p class="ans"><span class="lbl">تصحيح</span>'+esc(q.grading)+'</p>';
        h+='<div class="grade">درجتي: ';
        for(var g=0;g<=x.marks;g++)h+='<button data-grade="'+g+'" data-q="'+q.id+'"'+(st.open&&st.open[q.id]===g?' class="on"':'')+'>'+g+'</button>';
        h+='</div>';
      }
      h+='</div>';
    }
  });
  return h;
}
var clockT=null;
function bindExam(){
  var m=EXST&&EXST.active?model(EXST.active):null;
  if(clockT){clearInterval(clockT);clockT=null;}
  var main=$('#main');
  if(!main.dataset.examBound){
    main.dataset.examBound='1';
    main.addEventListener('click',function(e){
      var p=e.target.closest('[data-model]');
      if(p){startModel(p.getAttribute('data-model'));return;}
      if(e.target.closest('#backModels')){EXST.active=null;saveExam();route();return;}
      var pick=e.target.closest('[data-pick]');
      if(pick&&EXST.active){var st=stOf(EXST.active);if(st.done)return;
        st.ans=st.ans||{};st.ans[pick.getAttribute('data-q')]=pick.getAttribute('data-pick');saveExam();route();return;}
      if(e.target.closest('#submitExam')){finishExam();return;}
      if(e.target.closest('#abortExam')){
        if(confirm('تلغي الامتحان وتشيل الإجابات؟')){delete EXST.models[EXST.active];EXST.active=null;saveExam();route();}
        return;
      }
      var g=e.target.closest('[data-grade]');
      if(g){var s2=stOf(EXST.active);s2.open=s2.open||{};s2.open[g.getAttribute('data-q')]=+g.getAttribute('data-grade');saveExam();route();return;}
    });
  }
  if(m&&m.minutes&&EXST&&!stOf(m.id).done){
    clockT=setInterval(function(){
      var st=stOf(m.id),left=Math.max(0,Math.round(((st.endsAt||Date.now())-Date.now())/1000));
      var c=$('#clock');if(c)c.textContent=String(Math.floor(left/60)).padStart(2,'0')+':'+String(left%60).padStart(2,'0');
      if(left<=0){clearInterval(clockT);clockT=null;finishExam();}
    },1000);
  }
}
function startModel(id){
  var m=model(id);if(!m||m.state!=='ready')return;
  var st=stOf(id);
  st.done=false;st.ans={};st.open={};st.startedAt=Date.now();
  st.endsAt=m.minutes?(Date.now()+m.minutes*60000):null;
  EXST.active=id;saveExam();route();
}
function finishExam(){
  if(!EXST.active)return;
  var st=stOf(EXST.active);if(st.done)return;
  st.done=true;st.endsAt=Date.now();saveExam();route();
}

/* ---------- router ---------- */
function route(){
  if(!Q)return;
  var page=location.hash.replace(/^#\/?/,'');
  var secMatch=page.match(/^sec-(.+)$/);
  if(secMatch)page='';
  $$('#nav a').forEach(function(a){a.classList.toggle('on',a.getAttribute('data-p')===page);});
  var main=$('#main');
  if(page==='exam'){main.innerHTML=examHTML();bindExam();}
  else if(page==='terms'){main.innerHTML=viewTerms();}
  else {main.innerHTML=viewReview();}
  if(secMatch){
    var el=document.getElementById('sec-'+secMatch[1]);
    if(el)el.scrollIntoView({block:'start'});
  } else if(!secMatch&&location.hash!=='#/exam'){window.scrollTo({top:0});}
}
boot();
