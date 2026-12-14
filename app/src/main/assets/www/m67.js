import {speechSegments,segmentIndex,analyzeBook,localDay,mergeRanges,summarizeActivity,learningOverview} from './insights.js';
import {tokenize,makeAnchor} from './engine.js';
import {uid,STATES} from './learning.js';
import {store} from './storage.js';
export async function setupM67(host,m23,m45){const {$,esc,modal,dlg,toast}=host,data=m23.data;let audioPrefs={training:"normal",count:1,gap:0,rate:1,voice:'',follow:true,loop:false,online:false,...await store.getSetting('audioPrefs')},player=null,activeId=null,started=0,timeout=null,activity=Date.now(),lastTick=performance.now(),seenKey='',seenSince=0,pending=new Map(),flushChain=Promise.resolve(),statsDays=7,followSuspended=false,tokenCache=null;const b=()=>host.book(),c=()=>host.chapter();const now=()=>Date.now();
 function record(bookId,patch,at=now()){if(!bookId)return;let day=localDay(at),id=day+':'+bookId,r=pending.get(id)||{id,day,bookId,readMs:0,listenMs:0,lookups:0,translations:0,ranges:{},modes:{}};for(const k of ['readMs','listenMs','lookups','translations'])r[k]+=patch[k]||0;if(patch.mode)r.modes[patch.mode]=(r.modes[patch.mode]||0)+(patch.readMs||0);if(patch.range){let [ch,a,z]=patch.range;r.ranges[ch]=mergeRanges([...(r.ranges[ch]||[]),[a,z]])}pending.set(id,r)}
 function flush(){let batch=[...pending.values()];pending.clear();if(!batch.length)return flushChain;flushChain=flushChain.catch(()=>{}).then(async()=>{let ops=batch.map(r=>{let old=data.activityDays.find(x=>x.id===r.id);if(old){for(let k of ['readMs','listenMs','lookups','translations'])r[k]+=old[k]||0;for(let [k,v] of Object.entries(old.modes||{}))r.modes[k]=(r.modes[k]||0)+v;for(let [k,v] of Object.entries(old.ranges||{}))r.ranges[k]=mergeRanges([...(r.ranges[k]||[]),...v])}return {table:'activityDays',value:r}});await m23.commit(ops)}).catch(e=>{toast('学习记录保存失败：'+e.message)});return flushChain}
 function note(kind){if(b()&&host.reading())record(b().id,{[kind]:1})}
 function sample(){let t=performance.now(),dt=t-lastTick;lastTick=t;if(!host.reading()||document.hidden||dlg.open||!b()||!c()||now()-activity>60000||dt>3500){seenKey='';return}record(b().id,{readMs:Math.max(0,dt),mode:m45.effectiveAssist().mode});let reader=$('#reader');if(!reader)return;let box=reader.getBoundingClientRect(),visible=[];for(let blk of reader.querySelectorAll('[data-block]')){let br=blk.getBoundingClientRect();if(br.bottom<box.top-3||br.top>box.bottom+3||br.right<box.left-3||br.left>box.right+3)continue;for(let w of blk.querySelectorAll('[data-word]')){let r=w.getBoundingClientRect();if(r.top>=box.top-3&&r.bottom<=box.bottom+3&&r.left>=box.left-3&&r.right<=box.right+3)visible.push(w)}}if(!visible.length)return;let key=b().id+':'+c().id+':'+visible[0].dataset.start+':'+visible.at(-1).dataset.end;if(key!==seenKey){seenKey=key;seenSince=t;return}if(t-seenSince<1500)return;if(tokenCache?.chapter!==c()){let words=tokenize(c().text).filter(w=>/^[A-Za-z]+(?:['’\-][A-Za-z]+)*$/.test(w.text));tokenCache={chapter:c(),indices:new Map(words.map((w,i)=>[w.start,i]))}}for(let w of visible){let i=tokenCache.indices.get(Number(w.dataset.start));if(i!==undefined)record(b().id,{range:[c().id,i,i+1]})}}
 setInterval(sample,2000);setInterval(flush,10000);for(let event of ['pointerdown','keydown','wheel','touchstart'])document.addEventListener(event,()=>{activity=now()},{passive:true});document.addEventListener('visibilitychange',()=>{if(document.hidden){if(!host.native)pause();flush();seenKey=''}else{activity=now();lastTick=performance.now()}});window.addEventListener('pagehide',()=>{pause();flush()});
 const stopEngine=()=>{if(host.native)host.emit('tts.stop');else window.speechSynthesis?.cancel()};function account(){if(started&&player){let ms=Math.max(0,performance.now()-started);record(player.bookId,{listenMs:ms});started=0}}function invalidate(action='stop'){
  account();activeId=null;clearTimeout(timeout);
  if(!host.native||action==='stop')stopEngine();
  else if(action==='pause')host.emit('tts.pause');
 }
 function stop(){setSleep(0);invalidate();player=null;paint();flush()}function pause(){if(!playing())return;invalidate('pause');player.state='paused';paint();flush()}
 function current(){return player?.segments[player.index]}
 let cursor=null,wordOffset=null;
 function moveCursor(offset){
  wordOffset=offset;
  const word=Array.from(document.querySelectorAll('#article .tts-current')).find(w=>+w.dataset.start<=offset&&+w.dataset.end>offset);
  if(!word)return;
  cursor?.classList.remove('tts-word');
  cursor=word;
  cursor.classList.add('tts-word');
  if(!audioPrefs.follow||followSuspended||!host.reading()||document.hidden)return;
  const rect=word.getBoundingClientRect(),box=$('#reader').getBoundingClientRect();
  if(rect.left<box.left-1||rect.right>box.right+1||rect.top<box.top||rect.bottom>box.bottom)host.restore(offset);
 }
 function paint(){
  cursor?.classList.remove('tts-word');
  cursor=null;
  if(player?.state!=='playing')wordOffset=null;
  let bar=$('#listenBar');document.querySelectorAll('.tts-current').forEach(x=>x.classList.remove('tts-current'));if(!bar)return;
  const blind=player&&audioPrefs.training==='blind'&&!player.revealed;
  $('#reader').classList.toggle('blind',!!blind);
  bar.hidden=!player;
  if($('#resumeListening'))$('#resumeListening').hidden=!!player||!b()?.listenPosition;
  if(!player)return;
  const s=current(),p=player;
  $('#listenJump').classList.toggle('active',!!p.jump);
  $('#listenJump').textContent=p.jump?'请点正文':'点句跳读';
  $('#listenReveal').hidden=audioPrefs.training!=='blind';
  $('#listenReveal').textContent=blind?'显示原文':'隐藏原文';
  $('#listenA').textContent=p.begin==null?'设 A':'A '+(p.begin+1);
  $('#listenB').textContent=p.end==null?'设 B':'清除 AB';
  $('#listenA').classList.toggle('active',p.begin!=null);
  $('#listenB').classList.toggle('active',p.end!=null);
  $('#listenInfo').textContent=[audioPrefs.training==='normal'?'':trainingNames[audioPrefs.training],audioPrefs.count>1?p.round+'/'+audioPrefs.count+' 遍':'',sleepUntil?Math.max(1,Math.ceil((sleepUntil-now())/60000))+' 分钟':''].filter(Boolean).join(' · ');
  bar.querySelector('#listenState').textContent=({waiting:p.waitLabel,playing:p.phase==='zh'?'中文译文':p.phase==='replay'?'重听原文':'朗读中',loading:'准备语音…',paused:'已暂停 · 恢复时重读本句',error:'朗读失败',ended:'朗读结束'})[player.state]+' · '+(player.index+1)+'/'+player.segments.length;bar.querySelector('#listenText').textContent=blind?'盲听中 · 点击显示原文核对':p.phase==='zh'&&p.state!=='paused'?p.spoken:s?.text||'';bar.querySelector('#listenPlay').textContent=playing()?'Ⅱ':'▶';bar.querySelector('#listenLoop').classList.toggle('active',audioPrefs.loop);bar.querySelector('#listenFollowNow').classList.toggle('active',audioPrefs.follow&&!followSuspended);if(s&&player.bookId===b()?.id&&player.chapterId===c()?.id&&player.state==='playing')document.querySelectorAll('[data-word]').forEach(w=>{if(+w.dataset.start<s.end&&+w.dataset.end>s.start)w.classList.add('tts-current')});if(wordOffset!==null)moveCursor(wordOffset)}
 function follow(){let s=current();if(s&&audioPrefs.follow&&!followSuspended&&host.reading()&&b()?.id===player.bookId&&c()?.id===player.chapterId)host.restore(wordOffset??s.start)}
 function receive(m){
  if(m.type==='tts.control'&&player){
   if(m.command==='pause')pause();
   if(m.command==='play'&&player.state==='paused')play();
   if(m.command==='prev')shift(-1);
   if(m.command==='next')shift(1);
   if(m.command==='stop')stop();
   return;
  }
  if(!player||!activeId||m.id!==activeId)return;
  if(m.type==='tts.error'&&player.phase==='zh'){
   account();activeId=null;clearTimeout(timeout);
   toast(m.message||'中文语音不可用，继续英文');player.phase='replay';finishSentence();return;
  }
  if(m.type==='tts.range'){
   const s=current();
   if(player.phase!=='zh'&&player.state==='playing'&&s&&m.start>=0&&m.start<s.text.length)moveCursor(s.start+m.start);
   return;
  }
  if(m.type==='tts.start'){if(player.state!=='loading')return;player.state='playing';player.retries=0;started=performance.now();clearTimeout(timeout);timeout=setTimeout(()=>receive({type:'tts.error',id:activeId,message:'语音回调超时'}),180000);paint();follow()}else if(m.type==='tts.done'){completedUtterance()}else if(m.type==='tts.error'||m.type==='tts.interrupt'){if(m.type==='tts.error'&&player.phase==='en'&&(player.retries||0)<1&&!(m.message||'').includes('未安装')&&!(m.message||'').includes('未找到')){player.retries=(player.retries||0)+1;invalidate('replace');timeout=setTimeout(()=>speakPart('en'),500);return}invalidate(m.type==='tts.interrupt'?'pause':'stop');player.state=m.type==='tts.interrupt'?'paused':'error';paint();toast(m.message||'系统英语语音不可用，请检查 TTS 设置');flush()}}
 window.addEventListener('between-tts-range',e=>receive(e.detail)); function playing(){return ['playing','loading','waiting'].includes(player?.state)}
 setInterval(()=>{if(!host.native&&player?.state==='playing'&&!document.hidden)try{window.speechSynthesis?.resume()}catch{}},10000);
 const trainingNames={normal:'连续听读',shadow:'影子跟读',blind:'盲听',dual:'英中英'};
 let sleepTimer=null,sleepUntil=0;
 function setSleep(minutes){
  clearTimeout(sleepTimer);sleepUntil=minutes?now()+minutes*60000:0;
  if(minutes)sleepTimer=setTimeout(()=>{stop();toast('听读定时结束')},minutes*60000);
 }
 function speechRate(){return b()?.preferences?.speechRate??audioPrefs.rate}
 function setRate(value){
  if(b()){b().preferences={...b().preferences,speechRate:value};host.saveBook()}
  else audioPrefs.rate=value;
 }
 function remember(){
  if(!current()||b()?.id!==player.bookId)return;
  const offset=current().start,chapterId=player.chapterId,pos=b().listenPosition;
  if(pos?.chapterId===chapterId&&pos.offset===offset)return;
  b().listenPosition={chapterId,offset};host.saveBook();
 }
 function schedule(ms,label,fn){
  if(!ms){fn();return}
  player.state='waiting';player.waitLabel=label;paint();
  timeout=setTimeout(fn,ms);
 }
 function finishSentence(){
  const p=player;
  if(p.round<audioPrefs.count){
   schedule(450,'准备重读',()=>play(p.round+1));return;
  }
  schedule(audioPrefs.gap*1000,'句间停顿',()=>{
   if(player.index%10===0)flush();
   if(audioPrefs.loop)return play();
   if(p.end!=null&&p.index>=p.end){p.index=p.begin;return play()}
   if(p.index+1<p.segments.length){p.index++;return play()}
   const idx=b().chapters.findIndex(x=>x.id===p.chapterId);
   for(const next of b().chapters.slice(idx+1)){
    const segments=speechSegments(next);if(!segments.length)continue;
    p.chapterId=next.id;p.segments=segments;p.index=p.runStart=0;p.begin=p.end=null;
    host.gotoChapter(next.id,0);return play();
   }
   p.state='ended';stopEngine();setSleep(0);paint();flush();
  });
 }
 function chineseFor(s){
  const match=t=>t.anchor.bookId===player.bookId&&t.anchor.chapterId===player.chapterId;
  const exact=data.translations.find(t=>match(t)&&t.anchor.start===s.start&&t.anchor.end===s.end);
  const history=data.history.find(h=>match(h)&&h.context?.start===s.start&&h.context.sentence?.trim()===s.text);
  if(exact||history?.result?.sentenceZh)return exact?.translation||history.result.sentenceZh;
  // A paragraph translation belongs after its last sentence, never after every word or sentence.
  const next=player.segments[player.index+1];
  const para=data.translations.find(t=>match(t)&&t.anchor.start<=s.start&&t.anchor.end>=s.end&&(!next||next.start>=t.anchor.end));
  if(para){
   const first=segmentIndex(player.segments,para.anchor.start);
   player.replayFrom=Math.max(first,player.begin??0,player.runStart??0);
   return para.translation;
  }
  return '';
 }
 function completedUtterance(){
  const p=player,ms=started?performance.now()-started:0;
  account();activeId=null;clearTimeout(timeout);
  if(p.phase==='zh'){
   p.replayEnd=p.index;p.index=p.replayFrom??p.index;
   return speakPart('replay');
  }
  if(p.phase==='replay'&&p.index<p.replayEnd){p.index++;return speakPart('replay')}
  if(p.phase==='en'&&audioPrefs.training==='shadow'){
   const seconds=Math.max(2,Math.ceil(ms/1000));
   return schedule(seconds*1000,'请跟读 · '+seconds+' 秒',()=>speakPart('replay'));
  }
  if(p.phase==='en'&&audioPrefs.training==='dual'){
   const zh=chineseFor(current());
   if(zh&&zh.length<=900)return speakPart('zh',zh);
   if(zh)toast('译文超出语音长度限制，已跳过中文');
  }
  finishSentence();
 }
 function play(round=1){
  if(!player||!current())return;
  player.round=round;player.revealed=false;player.replayFrom=null;player.replayEnd=null;
  remember();speakPart('en');
 }
 function speakPart(phase,text=current().text){
  if(sleepUntil&&now()>=sleepUntil)return stop();
  invalidate('replace');wordOffset=null;
  const id=uid(),lang=phase==='zh'?'zh':'en',voice=lang==='en'?audioPrefs.voice:'',rate=speechRate();
  activeId=id;player.phase=phase;player.spoken=text;player.state='loading';paint();
  timeout=setTimeout(()=>receive({id,type:'tts.error',message:'语音启动超时'}),15000);
  if(host.native){host.emit('tts.speak',{id,text,lang,title:b()?.title||'',rate,voice,online:audioPrefs.online});return}
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){receive({id,type:'tts.error'});return}
  const voices=speechSynthesis.getVoices().filter(v=>v.lang.toLowerCase().startsWith(lang)&&(audioPrefs.online||v.localService));
  const v=voices.find(v=>v.voiceURI===voice)||voices[0];
  if(!v){receive({id,type:'tts.error',message:lang==='zh'?'未安装中文语音':'未找到可用的英语语音'});return}
  const u=new SpeechSynthesisUtterance(text);u.voice=v;u.lang=v.lang;u.rate=rate;
  u.onboundary=e=>{if(e.name==='word')receive({id,type:'tts.range',start:e.charIndex})};
  u.onstart=()=>receive({id,type:'tts.start'});u.onend=()=>receive({id,type:'tts.done'});u.onerror=()=>receive({id,type:'tts.error'});speechSynthesis.speak(u);
 }
 function jump(offset){
  if(!player?.jump)return false;
  player.jump=false;followSuspended=false;player.index=segmentIndex(player.segments,offset);
  if(player.end!=null||player.index<player.begin)player.begin=player.end=null;
  player.runStart=player.index;play();return true;
 }
 function resumeSaved(){
  const pos=b()?.listenPosition;
  if(!pos)return;
  stop();
  if(c().id!==pos.chapterId)host.gotoChapter(pos.chapterId,pos.offset);
  start(pos.offset);
 }

 function start(offset=host.visible()){if(!b()||!c())return;invalidate();followSuspended=false;let segments=speechSegments(c());if(!segments.length){toast('本章没有可朗读文本');return}player={bookId:b().id,chapterId:c().id,segments,index:segmentIndex(segments,offset),state:'paused'};player.runStart=player.index;play()}
 function shift(delta){if(!player)return;let i=player.index+delta;if(i>=0&&i<player.segments.length){if(player.end!=null&&(i<player.begin||i>player.end))player.begin=player.end=null;player.index=i;player.runStart=i;play()}else toast('已到本章边界')}
 function settings(){
  const voiceLabel=v=>{
   const id=String(v?.name||v?.id||'');
   const region=/^en-us/i.test(id)?'美式英语':/^en-gb/i.test(id)?'英式英语':/^en-au/i.test(id)?'澳式英语':/^en-in/i.test(id)?'印度英语':'英语';
   const code=id.match(/-x-([a-z0-9]+)-/i)?.[1];
   const tag=id.endsWith('-language')?'系统基础音':code||id;
   return `${region} · ${tag}${v.online?' (联网高清)':' (本地)'}`;
  };
  const voices=(host.native?nativeVoices:(window.speechSynthesis?.getVoices()||[]).filter(v=>/^en/i.test(v.lang)).map(v=>({id:v.voiceURI,name:v.name,online:!v.localService}))).map(v=>({...v,label:voiceLabel(v)}));
  const options=(list,value)=>list.map(([k,name])=>`<option value="${k}" ${k===value?'selected':''}>${name}</option>`).join('');
  const remaining=sleepUntil?Math.max(1,Math.ceil((sleepUntil-now())/60000)):0;
  const saved=b().listenPosition;
  const chapter=b().chapters.find(ch=>ch.id===saved?.chapterId);
  modal('听读与训练',`<div class="pref-card"><div class="training-grid" style="margin:0">
   <label>训练方式<select id="training" class="search">${options(Object.entries(trainingNames),audioPrefs.training)}</select></label>
   <label>每句遍数<select id="sentenceCount" class="search">${options([1,2,3,4,5].map(n=>[n,n+' 遍']),audioPrefs.count)}</select></label>
   <label>句间停顿<select id="sentenceGap" class="search">${options(Array.from({length:11},(_,i)=>[i,i?i+' 秒':'不停顿']),audioPrefs.gap)}</select></label>
   <label>定时关闭<select id="sleepMinutes" class="search">${remaining?'<option value="-1">剩余 '+remaining+' 分钟</option>':''}${options([[0,'关闭'],[15,'15 分钟'],[30,'30 分钟'],[60,'60 分钟']],remaining?-1:0)}</select></label>
  </div><p class="hint" id="trainingTip" style="margin:10px 0 0"></p></div>
  <div class="pref-card">
   <label class="dialogrow"><span>本书语速 <output id="listenRateOut">${speechRate()}×</output></span><input id="listenRate" type="range" min="0.5" max="1.75" step="0.05" value="${speechRate()}"></label>
   <label class="dialogrow">跟随正文<input id="listenFollow" type="checkbox" ${audioPrefs.follow?'checked':''}></label>
   <label class="dialogrow">无限循环当前句<input id="listenRepeat" type="checkbox" ${audioPrefs.loop?'checked':''}></label>
  </div>
  <div class="pref-card">
   <div class="sectiontitle" style="margin:0 0 8px"><h2>语音音色与引擎</h2><span class="caption" id="voiceCountBadge">${voices.length} 个可用英语音</span></div>
   ${host.native&&nativeEngines.length?`<label>语音引擎<select class="search" id="listenEngine">${nativeEngines.map(e=>`<option value="${esc(e.id)}" ${e.id===nativeEngine?'selected':''}>${esc(e.label||e.id)}</option>`).join('')}</select></label>`:''}
   <label>英语音色<select class="search" aria-label="英语语音" id="listenVoice"><option value="">自动优选最自然语音</option>${voices.map(v=>`<option value="${esc(v.id)}">${esc(v.label)}</option>`).join('')}</select></label>
   <label class="dialogrow">允许联网语音（优先 Google 高清音色）<input id="listenOnline" type="checkbox" ${audioPrefs.online?'checked':''}></label>
   <div class="m23-actions" style="margin:6px 0 0"><button type="button" id="listenPreview">▶ 试听所选音色</button>${host.native?'<button type="button" id="openTtsSys">系统语音包设置</button>':''}</div>
   <p class="caption" style="margin-top:8px">提示：国产手机系统默认语音包通常英语音色较少，可在上方切换 Google 语音引擎，或打开「系统语音包设置」下载高清英语音色。</p>
  </div>
  <button class="primary" id="listenSave">${player?'完成':'开始听读'}</button>
  ${chapter?`<button class="item" id="listenResume">继续上次听读 · ${esc(chapter.title)}<br><small>${esc(chapter.text.slice(saved.offset,saved.offset+55))}…</small></button>`:''}
  <button class="item" id="listenHere">从阅读位置开始</button>
  <p class="caption">所有设置选择后即时生效。播放栏支持设 A/B 区间复读与「点句跳读」。</p>`,{live:true});
  const tips={normal:'整句连读。可调遍数和每句结束后的停顿。',shadow:'听原句 → 留出与原音等长的跟读时间 → 重听原句。不录音。',blind:'隐藏正文和字幕，可随时显示核对，下一句自动隐藏。',dual:'英文 → 已有中文译文 → 英文。整段译文在段尾播放并重听该段。无译文处只读英文，不调用 AI。需中文语音包。'};
  const commitAudio=async(replayIfPlaying=false)=>{
   const sleep=+$('#sleepMinutes').value,rate=+$('#listenRate').value;
   const next={rate:audioPrefs.rate,voice:$('#listenVoice').value,follow:$('#listenFollow').checked,loop:$('#listenRepeat').checked,online:$('#listenOnline').checked,training:$('#training').value,count:+$('#sentenceCount').value,gap:+$('#sentenceGap').value};
   try{await store.setSetting('audioPrefs',next)}catch(e){toast('保存失败：'+e.message);return}
   audioPrefs=next;setRate(rate);followSuspended=false;
   if(player){player.revealed=false;if(next.loop)player.begin=player.end=null}
   bindRate($('#listenSpeed'));
   if(sleep>=0)setSleep(sleep);
   if(replayIfPlaying&&playing())play();else paint();
  };
  $('#training').onchange=()=>{$('#trainingTip').textContent=tips[$('#training').value];commitAudio(false)};
  $('#trainingTip').textContent=tips[$('#training').value];
  $('#listenVoice').value=audioPrefs.voice;
  $('#listenVoice').onchange=()=>{const v=(host.native?nativeVoices:[]).find(x=>x.id===$('#listenVoice').value);if(v?.online)$('#listenOnline').checked=true;commitAudio(true)};
  $('#listenEngine')?.addEventListener('change',e=>{host.emit('tts.setEngine',{engine:e.target.value});toast('正在切换语音引擎…')});
  $('#openTtsSys')?.addEventListener('click',()=>host.emit('tts.openSettings'));
  $('#sentenceCount').onchange=()=>commitAudio(false);$('#sentenceGap').onchange=()=>commitAudio(false);$('#sleepMinutes').onchange=()=>commitAudio(false);
  $('#listenFollow').onchange=()=>commitAudio(false);$('#listenRepeat').onchange=()=>commitAudio(false);$('#listenOnline').onchange=()=>commitAudio(true);
  $('#listenRate').oninput=e=>{$('#listenRateOut').textContent=e.target.value+'×';setRate(+e.target.value);bindRate($('#listenSpeed'))};
  $('#listenRate').onchange=()=>commitAudio(true);
  $('#listenPreview').onclick=()=>{
   const v=$('#listenVoice').value,on=$('#listenOnline').checked,r=+$('#listenRate').value;
   const sample='In the quiet morning light, every sentence flows naturally.';
   if(host.native)host.emit('tts.probe',{text:sample,rate:r,voice:v,online:on});
   else if(window.speechSynthesis&&window.SpeechSynthesisUtterance){
    const u=new SpeechSynthesisUtterance(sample),hit=(speechSynthesis.getVoices()||[]).find(x=>x.voiceURI===v||/^en/i.test(x.lang));
    if(hit)u.voice=hit;u.lang='en-US';u.rate=r;speechSynthesis.cancel();speechSynthesis.speak(u);
   }
  };
  const save=async action=>{
   await commitAudio(false);
   dlg.close();
   if(action==='resume')resumeSaved();
   else if(action==='here'||!player)start();
   else if(playing())play();else paint();
  };
  $('#listenSave').onclick=()=>save('apply');$('#listenHere').onclick=()=>save('here');
  $('#listenResume')?.addEventListener('click',()=>save('resume'));
  if(host.native)host.emit('tts.voices');
 }

 let nativeVoices=[],nativeEngine='',nativeEngines=[];window.addEventListener('between-tts-range',e=>{if(e.detail.type==='tts.voices'){nativeVoices=Array.isArray(e.detail.voices)?e.detail.voices:[];nativeEngine=e.detail.engine||'';nativeEngines=Array.isArray(e.detail.engines)?e.detail.engines:[];let badge=$('#voiceCountBadge');if(badge)badge.textContent=`${nativeVoices.length} 个可用英语音`;let eng=$('#listenEngine');if(eng&&nativeEngines.length){eng.replaceChildren(...nativeEngines.map(x=>new Option(x.label||x.id,x.id)));eng.value=nativeEngine}let el=$('#listenVoice');if(el){let selected=el.value||audioPrefs.voice;const fmt=v=>{const id=String(v?.name||v?.id||''),region=/^en-us/i.test(id)?'美式英语':/^en-gb/i.test(id)?'英式英语':/^en-au/i.test(id)?'澳式英语':/^en-in/i.test(id)?'印度英语':'英语',code=id.match(/-x-([a-z0-9]+)-/i)?.[1];return `${region} · ${id.endsWith('-language')?'系统基础音':code||id}${v.online?' (联网高清)':' (本地)'}`};el.replaceChildren(new Option('自动优选最自然语音',''),...nativeVoices.map(v=>new Option(fmt(v),v.id)));el.value=selected}}});
 function bindRate(el){
  const rates=[0.5,0.75,0.85,1,1.1,1.25,1.5,1.75];
  if(!rates.includes(speechRate()))rates.push(speechRate());
  el.replaceChildren(...rates.sort((a,b)=>a-b).map(rate=>new Option(rate+'×',rate)));
  el.value=speechRate();
  el.onchange=()=>{
   setRate(Number(el.value));
   if(playing())play();
   store.setSetting('audioPrefs',audioPrefs).catch(()=>toast('语速保存失败'));
  };
 }
 function bindReader(){
  $('#resumeListening').onclick=resumeSaved;
  $('#listenJump').onclick=()=>{player.jump=!player.jump;if(player.jump)player.revealed=true;paint()};
  $('#listenReveal').onclick=()=>{player.revealed=!player.revealed;paint()};
  $('#listenA').onclick=()=>{
   player.begin=player.begin===player.index&&player.end==null?null:player.index;
   player.end=null;paint();
   if(player.begin!=null)toast('已设起点，切到结束句后点「设 B」');
  };
  $('#listenB').onclick=()=>{
   if(player.end!=null){player.begin=player.end=null;paint();return}
   if(player.begin==null||player.index<player.begin)return toast('请先在较早的句子设置 A');
   player.end=player.index;player.index=player.runStart=player.begin;
   if(audioPrefs.loop){audioPrefs.loop=false;store.setSetting('audioPrefs',audioPrefs).catch(()=>toast('循环设置保存失败'))}
   play();
  };
  bindRate($('#listenSpeed'));if(player&&(b()?.id!==player.bookId||c()?.id!==player.chapterId))stop();$('#tool-listen').onclick=()=>{if(!player)start();else settings()};$('#listenPlay').onclick=()=>playing()?pause():player?play():start();$('#listenPrev').onclick=()=>shift(-1);$('#listenNext').onclick=()=>shift(1);$('#listenLoop').onclick=async()=>{audioPrefs.loop=!audioPrefs.loop;if(audioPrefs.loop)player.begin=player.end=null;await store.setSetting('audioPrefs',audioPrefs);paint()};$('#listenFollowNow').onclick=()=>{if(audioPrefs.follow&&!followSuspended){followSuspended=true}else{audioPrefs.follow=true;followSuspended=false;follow()}paint()};$('#listenSettings').onclick=settings;$('#listenClose').onclick=stop;$('#tool-listen').oncontextmenu=e=>{e.preventDefault();settings()};let pointer=null;$('#reader').addEventListener('pointerdown',e=>{pointer=[e.clientX,e.clientY]});$('#reader').addEventListener('pointermove',e=>{if(pointer&&Math.hypot(e.clientX-pointer[0],e.clientY-pointer[1])>12&&player&&!followSuspended){followSuspended=true;paint()}});$('#reader').addEventListener('pointerup',()=>pointer=null);$('#reader').addEventListener('pointercancel',()=>pointer=null);$('#reader').addEventListener('wheel',()=>{if(player&&!followSuspended){followSuspended=true;paint()}},{passive:true});paint()}
 function analysis(book,chapterId=null){return analyzeBook(book,data,m45.currentLex(),{...m45.effectiveAssist(),...book.assistPrefs},chapterId)}
 const pct=(x,n)=>n?(100*x/n).toFixed(1)+'%':'—';function difficulty(book){let a=analysis(book),names={confirmed:'已确认掌握',estimated:'等级推测认识',learn:'建议学习',deferred:'暂缓／忽略',unknown:'等级未知'};modal('阅读难度',`<p class="caption">${esc(book.title)} · ${a.truncated?'前 100,000 个有效词抽样':'全文分析'} · 当前等级 ${esc(book.assistPrefs?.level||m45.effectiveAssist().level)}</p><div class="insight-hero"><small>已确认＋等级推测覆盖（非实测）</small><strong>${a.coverage===null?'—':pct(a.coverage,1)}</strong><span>有效英文词次 ${a.n.toLocaleString()} · 排除 ${a.counts.excluded.toLocaleString()} · 词表缺失 ${pct(a.counts.unknown,a.n)}</span></div><div class="insight-stack">${Object.entries(a.counts).filter(([k])=>k!=='excluded').map(([k,v])=>`<i class="${k}" style="width:${a.n?100*v/a.n:0}%"></i>`).join('')}</div>${Object.entries(names).map(([k,v])=>`<div class="insight-row"><span><i class="dot ${k}"></i>${v}</span><b>${a.counts[k].toLocaleString()} · ${pct(a.counts[k],a.n)}</b></div>`).join('')}<p class="caption">若未知词均认识，覆盖估计可达 ${pct(a.counts.confirmed+a.counts.estimated+a.counts.unknown,a.n)}；这只是词表缺失的敏感性分析，并非能力区间。</p><p class="hint">按词次计算；已确认状态仅用于对应原文位置。排除非英文、标题和部分疑似专名。未知词不当作 C2；词表未补全时不宜据此判断实际水平。</p><details><summary>已分级词次分布</summary>${Object.entries(a.levels).map(([k,v])=>`<div class="insight-row"><span>${k}</span><b>${v} 词次</b></div>`).join('')}</details><p class="caption">按 120–180 英文词/分钟估算：${Math.ceil(a.n/180)}–${Math.ceil(a.n/120)} 分钟${a.truncated?'（仅样本）':''}，不含查词。</p><button class="primary" id="prepBook">章节预习</button>`);$('#prepBook').onclick=()=>preview(book,book.position.chapterId)}
 function preview(book,id){let chapter=book.chapters.find(x=>x.id===id)||book.chapters[0],a=analysis(book,chapter.id),list=a.previews.slice(0,5);modal('章节预习',`<p class="caption">只推荐反复出现、等级接近当前阶段的词。无需预习即可阅读。</p><select id="prepChapter" class="search">${book.chapters.map(x=>`<option value="${esc(x.id)}" ${x.id===chapter.id?'selected':''}>${esc(x.title)}</option>`).join('')}</select>${list.map((x,i)=>`<div class="prep-entry"><div><b>${esc(x.word)}</b><p class="caption">${x.level} · 本章 ${x.count} 次</p></div><button data-prep="${i}">语境查词 ›</button></div>`).join('')||'<p class="hint">没有符合条件的重复候选词。可能是词表不完整或章节较短。</p>'}<button id="prepRead" class="primary">跳过预习，开始阅读</button>`);$('#prepChapter').onchange=e=>preview(book,e.target.value);$('#prepRead').onclick=()=>{dlg.close();host.openBook(book.id,{chapterId:chapter.id,start:0})};dlg.querySelectorAll('[data-prep]').forEach(el=>el.onclick=async()=>{let x=list[+el.dataset.prep];dlg.close();let anchor=makeAnchor(book,chapter,x.start,x.end);await host.openBook(book.id,anchor);m23.select(anchor,true)})}
 function sparkSvg(points,color){
  if(!points.length)return '';
  const vals=points.map(p=>p.v),lo=Math.min(...vals),hi=Math.max(...vals),span=Math.max(1e-6,hi-lo);
  const pts=points.map((p,i)=>`${points.length===1?140:(i/(points.length-1)*268+6).toFixed(1)},${(54-(p.v-lo)/span*42).toFixed(1)}`).join(' ');
  return `<svg class="spark-svg" viewBox="0 0 280 62" aria-hidden="true">${points.length>1?`<polyline fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${pts}"/>`:''}${points.map((p,i)=>`<circle cx="${points.length===1?140:(i/(points.length-1)*268+6).toFixed(1)}" cy="${(54-(p.v-lo)/span*42).toFixed(1)}" r="2.8" fill="${color}"/>`).join('')}</svg>`;
 }
 async function stats(){
  await flush();
  const s=summarizeActivity(data.activityDays,data,statsDays),ov=learningOverview(data.activityDays,data,host.books?.()||[]);
  const mins=m=>(m/60000).toFixed(1),duration=m=>m>0&&m<6000?'<0.1':mins(m),max=Math.max(1,...s.daily.map(d=>d.readMs+d.listenMs));
  const fmtSpeed=v=>v===null?'—':`${v} 词/min`;
  const speedPts=ov.trends.speeds.map(d=>({day:d.day,v:d.readingSpeed}));
  const lookupPts=ov.trends.lookupRates.map(d=>({day:d.day,v:d.lookupRate}));
  const vocabPts=ov.curve.map(c=>({day:c.day,v:c.mastered}));
  modal('学习报告',`<div class="pills"><button id="stats7" class="${statsDays===7?'active':''}">近 7 天</button><button id="stats30" class="${statsDays===30?'active':''}">近 30 天</button></div>
   <div class="stats-achievements">
    <div><small>阅读速度（${statsDays}天）</small><strong id="statsSpeed">${fmtSpeed(s.readingSpeed)}</strong></div>
    <div><small>估计掌握词汇</small><strong>${ov.totals.estimatedMastered.toLocaleString()} 词</strong></div>
    <div><small>累计阅读词数</small><strong>${ov.totals.allWords.toLocaleString()}</strong></div>
    <div><small>连续学习 / 读完</small><strong>${ov.streak} 天 · ${ov.totals.finishedBooks} 本</strong></div>
   </div>
   <div class="stats-grid">${[['阅读分钟',duration(s.readMs)],['听力分钟',duration(s.listenMs)],['可见去重词数',s.words.toLocaleString()],['千词主动查词',s.lookupRate===null?'—':s.lookupRate.toFixed(1)],['主动查询',s.lookups],['复习评价',s.ratings]].map(([k,v])=>`<div><small>${k}</small><strong>${esc(v)}</strong></div>`).join('')}</div>
   <h3 class="minorhead">阅读与听读 · 每日分钟</h3><div class="stats-chart">${s.daily.map(d=>`<div title="${d.day}：阅读 ${mins(d.readMs)} 分钟，听读 ${mins(d.listenMs)} 分钟"><div class="stats-bar"><i style="height:${100*d.listenMs/max}%"></i><b style="height:${100*d.readMs/max}%"></b></div><small>${statsDays===7?d.day.slice(5):''}</small></div>`).join('')}</div><p class="caption">深紫：阅读　浅紫：听读</p>
   <h3 class="minorhead">年度阅读热力图（近 52 周）</h3>
   <div class="stats-heatmap" id="statsHeatmap">${ov.heatmap.map((h,i)=>`<button type="button" data-hidx="${i}" data-level="${h.level}" aria-label="${h.day} 阅读 ${mins(h.readMs)} 分钟"></button>`).join('')}</div>
   <p class="caption" id="heatmapDetail">点击任意日期方块查看当天阅读与复习记录</p>
   <h3 class="minorhead">阅读速度变化（词/min）</h3>
   ${speedPts.length?`<div class="trend-card"><div class="trend-head"><span>近 30 天有效阅读日 · ${speedPts.length} 天</span><b>最新 ${speedPts.at(-1).v} 词/min</b></div>${sparkSvg(speedPts,'#7663a4')}</div>`:'<p class="caption">持续阅读超过 6 秒后开始记录每日阅读速度</p>'}
   <h3 class="minorhead">每千词查词次数变化</h3>
   ${lookupPts.length?`<div class="trend-card"><div class="trend-head"><span>${lookupPts[0].day.slice(5)} → ${lookupPts.at(-1).day.slice(5)}</span><b>${lookupPts[0].v.toFixed(1)} → ${lookupPts.at(-1).v.toFixed(1)} 次/千词</b></div>${sparkSvg(lookupPts,'#4f8c6f')}</div>`:'<p class="caption">暂无千词查词趋势数据</p>'}
   <h3 class="minorhead">词汇成长曲线</h3>
   ${vocabPts.length?`<div class="trend-card"><div class="trend-head"><span>已记录 ${ov.totals.totalSenses} 词 · 已掌握 ${ov.totals.estimatedMastered} 词</span><b>${ov.curve.at(-1).saved} 词</b></div>${sparkSvg(vocabPts,'#8b6ab8')}</div>`:'<p class="caption">收藏词汇后将展示累计词汇成长曲线</p>'}
   <h3 class="minorhead">每本书的学习成果（已读完 ${ov.totals.finishedBooks} 本）</h3>
   ${ov.bookOutcomes.map(bk=>`<div class="collection-card"><div class="caption">${bk.completed?'已读完':'进度 '+bk.progressPct+'%'} · ${fmtSpeed(bk.speed)}</div><h3>${esc(bk.title)}</h3><p>阅读 ${mins(bk.readMs)} 分 · 听读 ${mins(bk.listenMs)} 分 · 去重 ${bk.words.toLocaleString()} 词 · 查词 ${bk.lookups} 次</p><small>生词 ${bk.savedWords} · 句藏 ${bk.savedSentences} · 标注 ${bk.marks}</small></div>`).join('')||'<p class="caption">书架暂无书籍</p>'}
   <h3 class="minorhead">词汇与复习</h3>${Object.entries(STATES).map(([k,v])=>`<div class="insight-row"><span>${v}义项</span><b>${data.senses.filter(x=>x.status===k).length}</b></div>`).join('')}<div class="insight-row"><span>收藏内容（当前总数）</span><b>${data.favorites.length}</b></div><div class="insight-row"><span>复习独立卡片 / 忘记比例</span><b>${s.reviewed} / ${pct(s.again,s.ratings)}</b></div><div class="insight-row"><span>主动翻译操作</span><b>${s.translations}</b></div>
   <h3 class="minorhead">辅助使用时长</h3>${Object.entries(s.modeMs).map(([k,v])=>`<div class="insight-row"><span>${esc(({plain:'纯英文',light:'轻度',smart:'智能',intensive:'精读',bilingual:'双语'})[k]||k)}</span><b>${mins(v)} 分钟</b></div>`).join('')||'<p class="caption">暂无记录</p>'}
   <p class="hint">前台阅读且近期有交互才累计；阅读速度 = 可见去重词数 ÷ 有效阅读分钟（≥6秒起算）。掌握词汇为「已标记已掌握 + 复习稳定度≥7天或连续答对2次」的去重统计。旧版本无事件不补造。</p>`);
  const hm=$('#statsHeatmap');if(hm)hm.scrollLeft=hm.scrollWidth;
  hm?.querySelectorAll('[data-hidx]').forEach(b=>b.onclick=()=>{const h=ov.heatmap[+b.dataset.hidx];$('#heatmapDetail').textContent=`${h.day}：阅读 ${mins(h.readMs)} 分钟 · 听读 ${mins(h.listenMs)} 分钟 · 复习 ${h.reviews} 次`});
  $('#stats7').onclick=()=>{statsDays=7;stats()};$('#stats30').onclick=()=>{statsDays=30;stats()};
 }
 return {jump,bindRate,get rate(){return speechRate()},audioConfig:()=>({voice:audioPrefs.voice,online:audioPrefs.online}),bindReader,stop,pause,settings,difficulty,preview,stats,overview:()=>learningOverview(data.activityDays,data,host.books?.()||[]),flush,note,start,receive,async reload(){stop();pending.clear();tokenCache=null;seenKey='';audioPrefs={training:"normal",count:1,gap:0,rate:1,voice:'',follow:true,loop:false,online:false,...await store.getSetting('audioPrefs')};},get player(){return player}};
}
