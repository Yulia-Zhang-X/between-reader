// The host supplies book/reader state through callbacks. All saved records use independent stores.
import {wordForm,practiceStats,smartStages,smartStage,LEARNING_STORES,STATES,MARK_COLORS,uid,anchorKey,contextFor,validateMark,candidates,buildSenseSave,normalizeLemma} from './learning.js';
import {AiService,aiKey,endpoint,browserTransport,modelFor,estimateTokens} from './ai.js';
import {makeAnchor,resolveAnchor,tokenize} from './engine.js';
import {INFLECTIONS} from './advanced-levels.js';
import {store} from './storage.js';
export async function setupM23(host){
 const {$,esc,modal,dlg,toast}=host;const data=Object.fromEntries(await Promise.all(LEARNING_STORES.map(async t=>[t,await store.records(t)])));let write=Promise.resolve(),cfg={base:'https://api.deepseek.com',model:'',models:{lookup:'',translate:'',report:''},jsonMode:false,...await store.getSetting('aiConfig')},key='',pending=null,epoch=0,filter='word',search='',source='',statusFilter='',lastColor=await store.getSetting('markColor')||MARK_COLORS[0],mode='highlight',chapterTask=null,hiddenTranslations=new Set(),visibleTranslations=new Set();
 const transport=host.native?async({url,key,body,signal})=>new Promise((resolve,reject)=>{const id=uid();let done=false;const clean=()=>{window.removeEventListener('between-ai',receive);signal.removeEventListener('abort',cancel)};const finish=(f,v)=>{if(done)return;done=true;clean();f(v)};const receive=e=>{if(e.detail.id!==id)return;if(e.detail.ok)finish(resolve,e.detail.data);else finish(reject,Error(e.detail.message||'AI 请求失败'))};const cancel=()=>{host.emit('ai.cancel',{id});finish(reject,Error('已取消'))};window.addEventListener('between-ai',receive);signal.addEventListener('abort',cancel,{once:true});if(signal.aborted){cancel();return}host.emit('ai.complete',{id,url,body})}):browserTransport;
 const ai=new AiService(transport);let budgetQueue=Promise.resolve();
 const secretCall=(type,payload={})=>new Promise((resolve,reject)=>{const id=uid(),receive=e=>{if(e.detail.id!==id)return;cleanup();e.detail.ok?resolve(e.detail):reject(Error(e.detail.message||'密钥操作失败'))},cleanup=()=>{clearTimeout(timeout);window.removeEventListener('between-system',receive)},timeout=setTimeout(()=>{cleanup();reject(Error('密钥操作超时'))},type==='secret.configure'?180000:10000);window.addEventListener('between-system',receive);host.emit(type,{id,...payload})});
 async function syncNativeKey(){if(!host.native)return;key='';try{let r=await secretCall('secret.status',{url:endpoint(cfg.base)});if(r.configured)key='native'}catch{}}
 if(host.native)queueMicrotask(syncNativeKey);
 function budgetOp(fn){let p=budgetQueue.catch(()=>{}).then(fn);budgetQueue=p;return p}
 async function runBudgeted(task,input,config,secret,signal){if(!secret||!config.model?.trim())throw Error('请先配置模型及 API Key');if(signal?.aborted)throw Error('已取消');await budgetOp(async()=>{let day=new Date().toISOString().slice(0,10),budget=await store.getSetting('aiBudget'),limit=budget?.dailyLimit??80,usage=await store.getSetting('aiUsage');if(usage?.day!==day)usage={day,requests:0,tokens:0};if(budget?.tokenLimit>0&&usage.tokens>=budget.tokenLimit)throw Error('已达每日 Token 上限');if(limit>0&&usage.requests>=limit)throw Error('已达每日 AI 请求上限，可在隐私与 AI 用量中修改');await store.setSetting('aiUsage',{...usage,requests:usage.requests+1})});let r=await ai.run(task,input,config,secret,signal);if(r.usage?.total>=0)await budgetOp(async()=>{let usage=await store.getSetting('aiUsage');if(usage?.day===new Date().toISOString().slice(0,10))await store.setSetting('aiUsage',{...usage,tokens:usage.tokens+r.usage.total})});return r}

 const by=(t,id)=>data[t].find(x=>x.id===id);const book=()=>host.book(),ch=()=>host.chapter();const valid=a=>book()&&ch()&&resolveAnchor(book(),ch(),a);const ctx=a=>contextFor(ch(),a);
 async function commit(ops,guard){let p=write.catch(()=>{}).then(async()=>{guard?.();await store.batch(ops);for(let op of ops){let list=data[op.table],id=op.remove||op.value.id,i=list.findIndex(x=>x.id===id);if(op.remove){if(i>=0)list.splice(i,1)}else if(i>=0)list[i]=op.value;else list.push(op.value)}});write=p;await p}
 function cancel(){epoch++;pending?.abort();pending=null;if(chapterTask){chapterTask.abort();chapterTask=null}}
 function clearSelectionHighlight(){document.querySelectorAll('#article .active-selection').forEach(x=>x.classList.remove('active-selection'))}
 function highlightSelection(a){clearSelectionHighlight();if(!a)return;document.querySelectorAll('#article [data-word]').forEach(w=>{let s=Number(w.dataset.start),e=Number(w.dataset.end);if(s<a.end&&e>a.start)w.classList.add('active-selection')})}
 dlg.addEventListener('close',()=>{if(!dlg.open){cancel();clearSelectionHighlight();if(host.reading())scheduleDwell()}});
 function panel(title,body){clearTimeout(dwellTimer);cancel();modal(title,body)}
 function errorText(e){return e?.name==='AbortError'?'请求取消或超时':String(e?.message||e).slice(0,300)}
 const modelCfg=(task,c=cfg)=>({...c,model:modelFor(task,c)});
 async function ask(task,input,signal,{force=false}={}){const mc=modelCfg(task);const id=aiKey(task,input,mc);const cached=by('aiCache',id);if(cached&&!force)return {result:cached.result,cached:true,usage:cached.usage};if(!key&&host.native)throw Error('未配置 AI 服务，可使用离线词典或手动填写。');if(!key)throw Error('未配置本次会话 API Key。可离线查看已缓存内容。');let r=await runBudgeted(task,input,mc,key,signal);if(signal?.aborted)throw Error('已取消');await commit([{table:'aiCache',value:{id,task,result:r.result,usage:r.usage,createdAt:Date.now()}}]);return {...r,cached:false}}
 function config(){panel('AI 服务设置',`<p class="hint">仅将主动查询或选择的书籍文本发送至你配置的 HTTPS 模型。${host.native?'本软件不内置任何 API Key；你输入的个人 API Key 仅由本机 Android Keystore 加密保存在当前设备，且仅绑定所选 HTTPS 地址。':'API Key 仅存本次运行内存，退出需重填。'}不会写入历史、缓存或备份。</p><label>Base URL<input class="search" id="aiBase" value="${esc(cfg.base)}"></label><label>默认模型名称<input class="search" id="aiModel" value="${esc(cfg.model)}" placeholder="例如 deepseek-chat"></label><details><summary>按功能指定模型（可选，留空用默认模型）</summary><label>查词与追问<input class="search" id="aiModelLookup" value="${esc(cfg.models?.lookup||'')}" placeholder="留空则使用默认模型"></label><label>注词与翻译<input class="search" id="aiModelTranslate" value="${esc(cfg.models?.translate||'')}" placeholder="留空则使用默认模型"></label><label>精读与章节报告<input class="search" id="aiModelReport" value="${esc(cfg.models?.report||'')}" placeholder="留空则使用默认模型"></label></details>${host.native?`<button id="nativeKeySet" class="item">${key?'已保存个人 API Key · 更换':'填写个人 API Key（仅存本机）'} <span>›</span></button>`:`<label>API Key<input class="search" type="password" autocomplete="off" id="aiKey" placeholder="${key?'已配置，留空保留':'本次会话密钥'}"></label>`}<label class="dialogrow">启用 JSON mode<input id="aiJson" type="checkbox" ${cfg.jsonMode?'checked':''}></label><label class="dialogrow">同意将所选原文发送给该服务<input id="aiConsent" type="checkbox" ${cfg.consented?'checked':''}></label><button id="saveAi" class="primary">保存配置</button><button id="testAi" class="item">测试连接（真实请求）</button><button id="clearKey" class="item danger">清除 API Key</button><p id="aiStatus" class="caption"></p>${!host.native?'<p class="caption">浏览器版需要服务商允许跨域请求（CORS）；正式 Android 由原生网络桥发送。</p>':''}`);
 const draft=()=>{let c={base:$('#aiBase').value.trim(),model:$('#aiModel').value.trim(),models:{lookup:$('#aiModelLookup')?.value.trim()||'',translate:$('#aiModelTranslate')?.value.trim()||'',report:$('#aiModelReport')?.value.trim()||''},jsonMode:$('#aiJson').checked,consented:$('#aiConsent').checked};endpoint(c.base);if(!c.model||c.model.length>150)throw Error('请输入模型名称');for(let v of Object.values(c.models))if(v.length>150)throw Error('功能模型名称过长');if(!c.consented)throw Error('请确认文本发送范围');return c};const save=async()=>{let c=draft(),changed=c.base!==cfg.base,newKey=$('#aiKey')?.value.trim()||'';if(changed&&!newKey)key='';if(newKey)key=newKey;cfg=c;await store.setSetting('aiConfig',cfg);if($('#aiKey'))$('#aiKey').value='';if(host.native)await syncNativeKey();};$('#saveAi').onclick=async()=>{try{await save();toast('配置已保存');dlg.close()}catch(e){$('#aiStatus').textContent=errorText(e)}};$('#testAi').onclick=async()=>{try{await save();let el=$('#aiStatus');el.textContent='正在测试…';let ctrl=new AbortController();pending=ctrl;await runBudgeted('TEST',{test:true},cfg,key,ctrl.signal);if(el.isConnected)el.textContent='连接测试通过（模型返回有效 JSON）'}catch(e){if($('#aiStatus'))$('#aiStatus').textContent=errorText(e)}};$('#nativeKeySet')?.addEventListener('click',async()=>{try{await save();let r=await secretCall('secret.configure',{url:endpoint(cfg.base)});key=r.configured?'native':'';$('#aiStatus').textContent='密钥已加密保存';$('#nativeKeySet').textContent='已保存个人 API Key · 更换'}catch(e){$('#aiStatus').textContent=errorText(e)}});$('#clearKey').onclick=async()=>{try{if(host.native)await secretCall('secret.clear');key='';if($('#aiKey'))$('#aiKey').value='';$('#aiStatus').textContent='密钥已清除'}catch(e){$('#aiStatus').textContent=errorText(e)}}
 }
 function sourceLine(a){return `<p class="caption">${esc(book()?.title||'')} · ${esc(ch()?.title||'')} · 原文 ${a.start}–${a.end}</p>`}
 function toolbar(a,isWord){return `<div class="m23-actions"><button id="doLookup" class="${isWord?'active':''}">${isWord?'语境查词':'解释选区'}</button><button id="doTranslate">翻译</button><button id="doGrammar">句子拆解</button><button id="doFollowup">AI 追问</button><button id="doMark">标注</button><button id="doSentence">收藏句子</button><button id="selectBk">书签</button><button id="readSelection">从这里朗读</button></div>`}
 function setActiveTool(id){dlg.querySelectorAll('.m23-actions button').forEach(b=>{if(['doLookup','doTranslate','doGrammar','doFollowup'].includes(b.id))b.classList.toggle('active',b.id===id)})}
 function isShortLookup(a){let t=a.exact.trim(),words=t.split(/\s+/).filter(Boolean);return words.length<=4&&!/[.!?\n]/.test(t)}
 function bindToolbar(a){$('#readSelection').onclick=()=>host.playSelection?.(a);$('#doLookup').onclick=()=>lookup(a);$('#doTranslate').onclick=()=>translateSelection(a);$('#doGrammar').onclick=()=>grammar(a);$('#doFollowup').onclick=()=>followup(a);$('#doMark').onclick=()=>markEditor(a);$('#doSentence').onclick=()=>{let c=ctx(a);sentenceSave(makeAnchor(book(),ch(),c.start,c.end))};$('#selectBk').onclick=()=>{if(!book().bookmarks.some(x=>anchorKey(x)===anchorKey(a))){book().bookmarks.push(a);host.saveBook()}dlg.close();toast('书签已保存')}}
 function progressId(a){return JSON.stringify([a.bookId,a.chapterId,a.start])}
 function readEntry(a,lookup=false){
  const id=progressId(a),old=by('wordProgress',id),at=Date.now();
  return {table:'wordProgress',value:{id,kind:'read',anchor:a,form:wordForm(a.exact),at:old?.at??at,
   lookups:(old?.lookups||0)+Number(lookup),lastLookup:lookup?at:old?.lastLookup||0}};
 }
 function noteLookup(a){
  if(!/^[A-Za-z][A-Za-z'’-]{0,99}$/.test(a.exact))return;
  commit([readEntry(a,true)]).then(()=>refreshStages(wordForm(a.exact))).catch(()=>toast('查词记录保存失败'));
 }
 function refreshStages(resetForm){
  const nodes=document.querySelectorAll('#article ruby[data-form]');
  if(!nodes.length)return;
  const stages=smartStages(data);
  for(const ruby of nodes){
   if(!ruby.dataset.visited||ruby.dataset.form===resetForm) ruby.dataset.stage=smartStage(stages.get(ruby.dataset.form));
  }
 }
 async function growth(text,sense){
  await write.catch(()=>{});
  const form=wordForm(text),places=new Map(),books=new Map(host.books().map(b=>[b.id,b]));
  const forms=new Set([form]);
  if(sense)for(const e of data.examples)if(e.senseId===sense.id)forms.add(wordForm(e.anchor.exact));
  const related=data.senses.filter(s=>s.kind==='word'&&forms.has(wordForm(s.lemma)));
  const includes=a=>forms.has(wordForm(a.exact));
  const add=(a,at,context,title)=>{
   if(!a||!includes(a))return;
   const key=progressId(a),previous=places.get(key);
   places.set(key,{a,at:Math.min(previous?.at??Infinity,at||Date.now()),context:context||previous?.context,title:books.get(a.bookId)?.title||title||previous?.title||'原书已移除'});
  };
  let lookups=0;
  for(const p of data.wordProgress)if(p.kind==='read'&&forms.has(p.form)){add(p.anchor,p.at);lookups+=p.lookups}
  for(const h of data.history)if(includes(h.anchor)){add(h.anchor,h.createdAt,h.context,h.bookTitle);if(!h.tracked)lookups++}
  for(const e of [...data.examples,...data.occurrences])add(e.anchor,e.createdAt,e.context,e.bookTitle);
  const rows=[...places.values()].sort((a,b)=>a.at-b.at),stats=practiceStats(data);
  const sum=key=>related.reduce((n,s)=>n+(stats.get(s.id)?.[key]||0),0);
  const stage=smartStage(smartStages(data).get(form));
  const metrics=[['遇见位置',rows.length],['主动查词',lookups],['涉及书籍',new Set(rows.map(r=>r.a.bookId)).size],['有效复习',sum('reviews')],['拼写练习',sum('attempts')],['拼写错误',sum('errors')]];
  panel('单词成长档案',`<h3>${esc(text)}</h3>
   <p class="caption">智能提示 · ${({full:'完整释义',light:'淡化释义',hidden:'隐藏释义'})[stage]}　同一原文位置只计一次</p>
   <div class="growth-metrics">${metrics.map(([label,n])=>`<div><b>${n}</b><small>${label}</small></div>`).join('')}</div>
   ${related.map(s=>`<p>${esc(s.glossZh)} · ${STATES[s.status]}${stats.get(s.id)?.difficult?' · 易错词':''}</p>`).join('')}
   ${rows.length?`<p class="caption">首次遇见 · ${esc(rows[0].title)}<br>最近新增 · ${esc(rows.at(-1).title)}</p>`:''}
   <p class="caption">查词次数包含新版点词及旧版保留的查询记录。拼写与评分按词义分别记录。</p>
   <h3 class="minorhead">原文足迹</h3><div id="wordTrail"></div><button id="moreTrail" class="item">查看更多</button>`);
  let cursor=rows.length;
  function more(){
   const end=Math.max(0,cursor-12);
   while(cursor>end){
    const row=rows[--cursor],a=row.a,ch=books.get(a.bookId)?.chapters.find(x=>x.id===a.chapterId);
    const sentence=row.context?.sentence||(ch&&resolveAnchor(books.get(a.bookId),ch,a)?contextFor(ch,a).sentence:a.exact);
    const button=document.createElement('button');button.className='trail-entry';
    button.innerHTML=`<small>${esc(row.title)} · ${new Date(row.at).toLocaleDateString('zh-CN')} ›</small><span>${esc(sentence)}</span>`;
    button.onclick=()=>jump(a);$('#wordTrail').append(button);
   }
   if(!cursor)$('#moreTrail').remove();
  }
  $('#moreTrail').onclick=more;more();
 }
 function quickWord(a,word){
  if(!valid(a))return;
  host.pauseAudio();host.pronounce(a.exact);host.emit('word.tapped',a);host.noteActivity('lookups');noteLookup(a);
  const rect=word.getBoundingClientRect(),c=ctx(a);
  const key=anchorKey(a);
  const cached=data.history.findLast(h=>h.kind==='word'&&anchorKey(h.anchor)===key)?.result;
  const hint=by('assistHints',key);
  panel('快速查词',`<div class="quick-head"><strong>${esc(a.exact)}</strong><button id="quickSpeak" aria-label="再次发音">▶</button></div>
   <div id="quickSource" class="caption"></div><p id="quickGloss">查询中…</p>
   <div class="quick-actions"><button id="quickSave">收藏</button><button id="quickKnown">已掌握</button><button id="quickRead">从这句听</button><button id="quickGrowth">档案</button><button id="quickDetails">详情 ›</button></div>`);
  dlg.classList.add('quick-word');highlightSelection(a);
  const gloss=$('#quickGloss'),source=$('#quickSource');
  function place(){
   const h=dlg.offsetHeight;
   dlg.style.top=Math.max(8,Math.min(innerHeight-h-8,rect.bottom+12+h<innerHeight?rect.bottom+10:rect.top-h-10))+'px';
  }
  let result=cached||{lemma:normalizeLemma(a.exact),glossZh:''};
  function display(hit){
   if(!gloss.isConnected||!dlg.open)return;
   if(!cached)result={lemma:hit?.lemma||result.lemma,ipa:hit?.ipa,glossZh:hint?.glossZh||hit?.full||''};
   source.textContent=[result.ipa,result.pos,cached?'本句释义 · 已缓存':hint?.glossZh?'本句注释':hit?'离线词典':'未收录'].filter(Boolean).join(' · ');
   gloss.textContent=result.glossZh||'展开详情查询语境，或手动填写释义';
   place();
  }
  place();if(cached)display();else offlineGloss(a.exact).then(display);
  $('#quickGrowth').onclick=()=>growth(a.exact);$('#quickSpeak').onclick=()=>host.pronounce(a.exact);
  $('#quickDetails').onclick=()=>select(a,true,true);
  $('#quickRead').onclick=()=>host.playSelection(a);
  $('#quickSave').onclick=()=>chooseSense('word',result,a,c,true);
  $('#quickKnown').onclick=()=>{chooseSense('word',result,a,c,false);$('#senseState').value='KNOWN'};
 }
 dlg.addEventListener('click',e=>{
  if(e.target!==dlg||!dlg.classList.contains('quick-word'))return;
  const r=dlg.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();
 });
 function earlierExamples(a){
  const seen=new Set([ctx(a).sentence.trim()]),items=[];
  for(const h of [...data.history].reverse()){
   const sentence=h.context?.sentence?.trim();
   if(!sentence||seen.has(sentence)||normalizeLemma(h.anchor.exact)!==normalizeLemma(a.exact))continue;
   seen.add(sentence);
   items.push(`<p>${esc(sentence)}</p><small>${esc(h.bookTitle||'')} · ${esc(h.result?.glossZh||'')}</small>`);
   if(items.length===5)break;
  }
  return items.length?`<details><summary>曾经读过的例句</summary>${items.join('')}</details>`:'';
 }
 function select(a,isWord,fromQuick=false){if(!valid(a))return;if(!fromQuick){host.pauseAudio?.();if(isWord)host.pronounce(a.exact);host.emit(isWord?'word.tapped':'selection.changed',a);}const autoLookup=isWord||isShortLookup(a);panel(isWord?'语境查词':'文本选区',`<div class="quote">${esc(a.exact)}</div>${sourceLine(a)}${toolbar(a,autoLookup)}<div id="aiResult"></div>${isWord?earlierExamples(a):''}`);highlightSelection(a);bindToolbar(a);if(autoLookup)lookup(a,fromQuick);else translateSelection(a)}
 async function runPanel(task,input,container,render,{force=false,onSuccess,offline,manual}={}){const token=++epoch;pending?.abort();let ctrl=new AbortController();pending=ctrl;container.innerHTML='<div class="hint">正在分析原文… <button id="cancelAi">取消</button></div>';$('#cancelAi').onclick=()=>ctrl.abort();if(offline)offlineEntry(offline,container);try{let r=await ask(task,input,ctrl.signal,{force});if(token!==epoch||!container.isConnected||!dlg.open)return;await onSuccess?.(r);if(token!==epoch||!container.isConnected||!dlg.open)return;render(r)}catch(e){if(token!==epoch||!container.isConnected||!dlg.open)return;container.innerHTML=`<p class="hint">${esc(errorText(e))}</p><div class="m23-actions"><button id="retryAi">重试</button><button id="openAI">配置 AI</button></div>`;$('#retryAi').onclick=()=>runPanel(task,input,container,render,{force,onSuccess,offline,manual});$('#openAI').onclick=config;if(offline)offlineEntry(offline,container);
 if(manual){
  const button=document.createElement('button');button.className='item';button.id='manualTranslation';
  button.textContent='手动填写译文';button.onclick=()=>render({result:{translation:''},manual:true});container.append(button)
 }}}
 let dictionary,dictCache=null;
 async function loadDict(){if(dictCache)return dictCache;if(!dictionary)dictionary=fetch('offline.json').then(r=>r.json()).then(d=>{dictCache=d;return d}).catch(()=>{dictionary=null;return null});return await dictionary}
 function lookupInDict(dict,raw){if(!dict)return null;const w=normalizeLemma(raw);if(!w||w.length>80)return null;let lemma=w,entry=Object.hasOwn(dict,w)?dict[w]:null;if(!entry&&Object.hasOwn(INFLECTIONS,w)){lemma=INFLECTIONS[w];entry=dict[lemma]||null}if(!entry){const stems=[];if(w.endsWith('ies'))stems.push(w.slice(0,-3)+'y');if(w.endsWith('ied'))stems.push(w.slice(0,-3)+'y');if(w.endsWith('es'))stems.push(w.slice(0,-2));if(w.endsWith('s')&&!w.endsWith('ss'))stems.push(w.slice(0,-1));if(w.endsWith('ed'))stems.push(w.slice(0,-1),w.slice(0,-2));if(w.endsWith('ing'))stems.push(w.slice(0,-3),w.slice(0,-3)+'e');for(let s of stems){if(s.length>=2&&Object.hasOwn(dict,s)){lemma=s;entry=dict[s];break}}}if(!entry||!entry[0])return null;const clean=String(entry[0]).replace(/\([^)]*\)|\[[^\]]*\]/g,'').split(/[；;\n·,，、]/).map(x=>x.replace(/^(?:[a-z]+\.\s*)+/i,'').trim()).find(Boolean)||'';return {lemma,gloss:(clean||String(entry[0])).slice(0,10),full:entry[0],ipa:entry[1]||'',rank:entry[2]}}
 async function offlineGloss(raw){return lookupInDict(await loadDict(),raw)}
 function offlineGlossSync(raw){return lookupInDict(dictCache,raw)}
 function dictReady(){return Boolean(dictCache)}
 async function offlineEntry(a,target){
  const word=normalizeLemma(a.exact),isPhrase=/\s/.test(word);
  if(!word||word.length>100)return;
  let lemma=word,gloss='',ipa='',rank;
  if(!isPhrase){
   const hit=await offlineGloss(word);
   if(hit)[lemma,gloss,ipa,rank]=[hit.lemma,hit.full,hit.ipa,hit.rank];
  }
  if(!target.isConnected||!dlg.open||target.querySelector('#offlineEntry'))return;
  const node=document.createElement('section');
  node.id='offlineEntry';
  node.innerHTML='<div class="caption">'+(gloss?'离线词典 · ECDICT'+(rank?' · 词频排名 '+rank:''):'手动添加释义')+'</div>'+
   '<b>'+esc(lemma)+'</b> '+esc(ipa)+'<p>'+esc(gloss)+'</p><button class="primary">确认释义并收藏</button>';
  node.querySelector('button').onclick=()=>{pending?.abort();chooseSense(isPhrase?'phrase':'word',{lemma,glossZh:gloss,ipa},a,ctx(a),true)};
  target.append(node);
 }
 function lookup(a,counted=false){if(!valid(a))return;if(!counted){host.noteActivity?.("lookups");noteLookup(a)}const c=ctx(a),input={sentence:c.sentence,target:c.target,previousSentence:c.previousSentence,nextSentence:c.nextSentence,sourceLanguage:'en',targetLanguage:'zh-CN'};if(!$('#aiResult')){panel('语境查词',`<div class="quote">${esc(a.exact)}</div>${sourceLine(a)}${toolbar(a,true)}<div id="aiResult"></div>`);highlightSelection(a);bindToolbar(a)}else setActiveTool('doLookup');let target=$('#aiResult');runPanel('LOOKUP',input,target,r=>showLookup(a,c,r),{offline:a,onSuccess:async r=>{const id=uid();let matches=candidates(data.senses,'word',r.result.lemma);let ops=[{table:'history',value:{id,kind:'word',tracked:true,anchor:a,result:r.result,context:c,bookTitle:book()?.title,createdAt:Date.now()}}];if(matches.length&&!data.examples.some(x=>matches.some(s=>s.id===x.senseId)&&anchorKey(x.anchor)===anchorKey(a)))ops.push({table:'occurrences',value:{id:'pending:'+anchorKey(a),anchor:a,context:c,bookTitle:book()?.title,result:r.result,candidateIds:matches.map(x=>x.id),status:'pending',createdAt:Date.now()}});await commit(ops)}})}
 function showLookup(a,c,{result:r,cached}){let t=$('#aiResult');t.innerHTML=`<div class="ai-card"><div class="caption">${cached?'已缓存 · ':''}AI 语境释义 · ${r.confidence==='high'?'模型自评较确定':'含义待核实'}</div><div class="wordhead"><h3>${esc(r.lemma)}</h3><button id="pronounce" aria-label="朗读">▶</button></div><p class="caption">${esc(r.ipa)} · ${esc(r.pos)}</p><p class="gloss">${esc(r.glossZh)}</p><p class="caption">${esc(r.senseDescription)}</p><div class="quote">${esc(c.sentence)}</div><p class="translationText">${esc(r.sentenceZh)}</p><button id="saveWord" class="primary">收藏单词义项</button><div class="m23-actions"><button id="manageSense">设置掌握度</button><button id="requery">重新查询</button><button id="askFromLookup">针对此句追问</button></div>${[['morphology','构词与词缀'],['contrast','近义辨析'],['example','补充例句']].map(([key,label])=>r[key]?`<details><summary>${label}</summary><p>${esc(r[key])}</p></details>`:'').join('')}${r.otherGlosses.length?`<details><summary>其他常见含义（非当前语境）</summary><p>${esc(r.otherGlosses.join('；'))}</p></details>`:''}${r.phrases.length?'<h3 class="minorhead">识别到的搭配</h3>'+r.phrases.map((p,i)=>`<div class="phrase-row"><div><b>${esc(p.display)}</b><p>${esc(p.glossZh)}</p><small>${esc(p.ranges.map(x=>x.text).join(' … '))}</small></div><button data-savephrase="${i}">收藏</button></div>`).join(''):''}</div>`;$('#saveWord').onclick=()=>chooseSense('word',r,a,c,true);$('#manageSense').onclick=()=>chooseSense('word',r,a,c,false);$('#askFromLookup').onclick=()=>followup(a);$('#requery').onclick=()=>{host.noteActivity?.('lookups');noteLookup(a);let input={sentence:c.sentence,target:c.target,previousSentence:c.previousSentence,nextSentence:c.nextSentence,sourceLanguage:'en',targetLanguage:'zh-CN'};runPanel('LOOKUP',input,t,x=>showLookup(a,c,x),{force:true})};$('#pronounce').onclick=()=>host.pronounce(a.exact);t.querySelectorAll('[data-savephrase]').forEach(b=>b.onclick=()=>{let p=r.phrases[Number(b.dataset.savephrase)],pa=makeAnchor(book(),ch(),c.start+p.ranges[0].start,c.start+p.ranges.at(-1).end);chooseSense('phrase',{lemma:p.display,glossZh:p.glossZh,pos:'phrase',senseDescription:p.display},pa,{...c,phraseRanges:p.ranges},true)})}
 function chooseSense(kind,result,a,c,favorite){let options=candidates(data.senses,kind,result.lemma);panel(favorite?'收藏义项':'设置掌握度',`<div class="quote">${esc(result.lemma)}</div><label>当前语境释义<input id="senseGloss" class="search" value="${esc(result.glossZh)}"></label><p class="caption">${options.length?'确认是否与已有义项相同；不同含义请选择新义项。':'创建独立义项，可之后补充更多例句。'}</p><label class="dialogrow">义项<select id="senseChoice"><option value="">新义项</option>${options.map(x=>`<option value="${esc(x.id)}">${esc(x.glossZh)}</option>`).join('')}</select></label><label class="dialogrow">掌握状态<select id="senseState">${Object.entries(STATES).map(([k,v])=>`<option value="${k}" ${k===(favorite?'LEARNING':'UNKNOWN')?'selected':''}>${v}</option>`).join('')}</select></label><button class="primary" id="confirmSense">保存</button>`);let exact=options.find(x=>data.examples.some(e=>e.senseId===x.id&&anchorKey(e.anchor)===anchorKey(a)));if(exact){$('#senseChoice').value=exact.id;$('#senseState').value=exact.status;$('#senseGloss').value=exact.glossZh}$('#senseChoice').onchange=()=>{let s=by('senses',$('#senseChoice').value);if(s){$('#senseState').value=s.status;$('#senseGloss').value=s.glossZh}else $('#senseGloss').value=result.glossZh};$('#confirmSense').onclick=async()=>{let b=$('#confirmSense');b.disabled=true;try{let existingId=$('#senseChoice').value,gloss=$('#senseGloss').value.trim();if(!gloss)throw Error('释义不能为空');let saved=buildSenseSave({senses:data.senses,existingId,kind,result:{...result,glossZh:gloss},anchor:a,context:c,bookTitle:book()?.title,favorite});saved.ops[0].value={...saved.ops[0].value,status:$('#senseState').value,statusAt:Date.now(),glossZh:gloss};saved.ops.push({table:'occurrences',remove:'pending:'+anchorKey(a)});await commit(saved.ops);dlg.close();refreshReader();toast(favorite?'已保存收藏与原文语境':'掌握度已更新')}catch(e){toast(errorText(e));b.disabled=false}}}
 function translationId(a){return anchorKey(a)}
 async function saveTranslation(a,translation,show=true){const id=translationId(a);await commit([{table:'translations',value:{id,anchor:a,translation,hidden:false,createdAt:Date.now()}}]);if(show)visibleTranslations.add(id);hiddenTranslations.delete(id)}
 async function setTranslationHidden(ids,hidden){await commit(ids.map(id=>by('translations',id)).filter(Boolean).map(t=>({table:'translations',value:{...t,hidden}})));for(let id of ids){if(hidden){hiddenTranslations.add(id);visibleTranslations.delete(id)}else{hiddenTranslations.delete(id);visibleTranslations.add(id)}}}
 function blockAnchor(b){return makeAnchor(book(),ch(),b.start,b.end)}
 function translateSelection(a){host.noteActivity?.("translations");if(!valid(a))return;const c=ctx(a),inSelection=Boolean($('#aiResult')&&$('#doTranslate'));if(!inSelection){panel('翻译原文',`<div class="quote">${esc(a.exact)}</div><div id="aiResult"></div>`);highlightSelection(a)}else setActiveTool('doTranslate');let target=$('#aiResult'),existing=by('translations',translationId(a));const render=({result:r,cached,manual})=>{if(!target.isConnected)return;target.innerHTML=`<p class="caption">${manual?'手动译文':cached?'已保存 / 缓存':'AI 翻译'}</p><p class="translationText">${esc(r.translation)}</p><label>修改译文（可选）<textarea id="editTranslation" class="search" rows="3">${esc(r.translation)}</textarea></label><button id="saveTranslation" class="primary">保存并显示译文</button><div class="m23-actions"><button id="hideTranslation">隐藏译文</button><button id="retranslate">重新翻译</button><button id="favoriteTranslation">收藏原文与译文</button></div>`;$('#saveTranslation').onclick=async()=>{let text=$('#editTranslation').value.trim();if(!text)return toast('译文不能为空');await saveTranslation(a,text);dlg.close();refreshReader();toast('已保存译文')};$('#hideTranslation').onclick=async()=>{await setTranslationHidden([translationId(a)],true);dlg.close();refreshReader()};$('#retranslate').onclick=()=>{if(existing&&!confirm('重新翻译不会覆盖已保存译文，直到你再次保存。继续？'))return;runPanel('TRANSLATE',{text:a.exact,context:c.sentence},target,render,{force:true})};$('#favoriteTranslation').onclick=()=>sentenceSave(a,$('#editTranslation').value.trim())};if(existing)render({result:existing,cached:true});else runPanel('TRANSLATE',{text:a.exact,context:c.sentence},target,render,{manual:true})}
 function grammar(a){if(!valid(a))return;let c=ctx(a),sentence=makeAnchor(book(),ch(),c.start,c.end),inSelection=Boolean($('#aiResult')&&$('#doGrammar'));if(!inSelection){panel('长难句拆解',`<div class="quote">${esc(sentence.exact)}</div><div id="aiResult"></div>`);highlightSelection(sentence)}else setActiveTool('doGrammar');runPanel('GRAMMAR',{text:sentence.exact},$('#aiResult'),({result:r,cached})=>{$('#aiResult').innerHTML=`<p class="caption">${cached?'已缓存 · ':''}AI 句法分析</p><div class="hint"><b>句子主干</b><p>${esc(r.main)}</p></div>${r.parts.map((p,i)=>`<div class="grammar-part"><b>${esc(p.quote)}</b><small>${esc(p.role)}</small><p>${esc(p.explanation)}</p></div>`).join('')}<p class="translationText">${esc(r.translation)}</p><div class="m23-actions"><button class="primary" id="saveGrammar">收藏该句</button><button id="askFromGrammar">追问语法</button></div>`;$('#saveGrammar').onclick=()=>sentenceSave(sentence,r.translation);$('#askFromGrammar').onclick=()=>followup(sentence)})}
 function followup(a){
  if(!valid(a))return;
  const c=ctx(a),blk=ch().blocks.find(b=>a.start>=b.start&&a.start<b.end),paragraph=(blk?.text||c.sentence).slice(0,2400);
  const inSelection=Boolean($('#aiResult')&&$('#doFollowup'));
  if(!inSelection){panel('AI 语境追问',`<div class="quote">${esc(a.exact)}</div>${sourceLine(a)}<div id="aiResult"></div>`);highlightSelection(a)}else setActiveTool('doFollowup');
  const presets=['这里为什么使用当前时态？','这里的代词指代什么？','请用更简单的英语解释这句话','这个词为什么不能换成近义词？'];
  const target=$('#aiResult'),thread=[];
  target.innerHTML=`<details><summary>已自动携带当前段落上下文（${paragraph.length} 字符）</summary><p>${esc(paragraph)}</p></details>
   <div class="followup-presets">${presets.map((q,i)=>`<button type="button" data-fpreset="${i}">${esc(q)}</button>`).join('')}</div>
   <div class="followup-compose"><input class="search" id="followupQ" placeholder="输入你想追问的问题，例如：这个 it 指代什么？"><button class="primary" id="followupAsk">提问</button></div>
   <div id="followupThread"></div>`;
  const renderThread=()=>{$('#followupThread').innerHTML=thread.map((item,i)=>`<div class="followup-item"><div class="followup-q"><b>问：</b>${esc(item.q)}</div>${item.loading?'<p class="caption">正在结合上下文分析… <button data-fcancel="'+i+'">取消</button></p>':item.error?`<p class="danger">${esc(item.error)}</p><button class="item" data-fretry="${i}">重试</button>`:`<div class="followup-a"><span class="caption">${item.cached?'已缓存 · ':'AI 解答 · '}${esc(modelFor('ASK',cfg)||'未配置')}</span><p>${esc(item.res.answer)}</p>${item.res.keyPoint?`<div class="hint"><b>要点：</b>${esc(item.res.keyPoint)}</div>`:''}${item.res.simpleEnglish?`<p class="quote">${esc(item.res.simpleEnglish)}</p>`:''}</div>`}</div>`).join('');
   $('#followupThread').querySelectorAll('[data-fcancel]').forEach(b=>b.onclick=()=>thread[+b.dataset.fcancel]?.ctrl?.abort());
   $('#followupThread').querySelectorAll('[data-fretry]').forEach(b=>b.onclick=()=>{const q=thread[+b.dataset.fretry].q;thread.splice(+b.dataset.fretry,1);askQuestion(q)});
  };
  async function askQuestion(question){
   const q=question.trim();if(!q)return toast('请输入追问内容');
   const history=thread.filter(x=>x.res).slice(-2).map(x=>({q:x.q,a:x.res.answer.slice(0,400)}));
   const input={target:a.exact,sentence:c.sentence,paragraph,question:q,...(history.length?{history}:{})};
   const ctrl=new AbortController(),item={q,loading:true,ctrl};thread.push(item);$('#followupQ').value='';renderThread();
   try{const r=await ask('ASK',input,ctrl.signal);if(!target.isConnected||!dlg.open)return;item.loading=false;item.res=r.result;item.cached=r.cached}
   catch(e){if(!target.isConnected||!dlg.open)return;item.loading=false;item.error=errorText(e)}
   renderThread();
  }
  target.querySelectorAll('[data-fpreset]').forEach(b=>b.onclick=()=>askQuestion(presets[+b.dataset.fpreset]));
  $('#followupAsk').onclick=()=>askQuestion($('#followupQ').value);
  $('#followupQ').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();askQuestion($('#followupQ').value)}};
 }
 function findInChapter(targetChapter,phrase){
  if(!targetChapter||!phrase)return null;
  const escaped=phrase.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const m=new RegExp(`(?:^|[^A-Za-z])${escaped}(?:$|[^A-Za-z])`,'i').exec(targetChapter.text)||new RegExp(escaped,'i').exec(targetChapter.text);
  if(!m)return null;
  const idx=m[0].toLowerCase().indexOf(phrase.trim().toLowerCase());
  const start=m.index+Math.max(0,idx),end=start+phrase.trim().length;
  return makeAnchor(book(),targetChapter,start,end);
 }
 function chapterReport(targetChapter=ch()){
  if(!book()||!targetChapter)return toast('请先打开章节');
  const raw=targetChapter.text.trim(),words=tokenize(raw).filter(t=>/^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(t.text)).length;
  const marksCount=data.marks.filter(m=>m.anchor.bookId===book().id&&m.anchor.chapterId===targetChapter.id).length;
  const favWords=data.examples.filter(e=>e.anchor.bookId===book().id&&e.anchor.chapterId===targetChapter.id).length;
  const favSents=data.favorites.filter(f=>f.kind==='sentence'&&f.anchor.bookId===book().id&&f.anchor.chapterId===targetChapter.id).length;
  const slice=raw.slice(0,12000),input={title:targetChapter.title,bookTitle:book().title,text:slice};
  const model=modelFor('REPORT',cfg),est=estimateTokens(slice.length,900);
  const render=({result:r,cached,error}={})=>{
   const header=`<div class="report-summary-meta"><span>约 ${words.toLocaleString()} 词 · 标注 ${marksCount} · 词义 ${favWords} · 句藏 ${favSents}</span></div>`;
   if(!r){
    panel('章节学习报告',`<h3>${esc(targetChapter.title)}</h3>${header}<div class="hint"><b>生成前用量预估</b><p>待分析字符：${slice.length.toLocaleString()}${raw.length>12000?'（长章节先分析前 12,000 字符）':''}<br>预计消耗：约 ${est.toLocaleString()} tokens<br>使用模型：${esc(model||'未配置')}</p></div>${error?`<p class="danger">${esc(error)}</p>`:''}<button class="primary" id="genReport">生成章节学习报告与阅读理解</button><p class="caption">优先读取本地缓存；不含自动后台调用，需手动点击生成。</p>`);
    $('#genReport').onclick=()=>run(false);return;
   }
   const quizState=new Map();
   panel('章节学习报告',`<h3>${esc(targetChapter.title)}</h3>${header}<p class="caption">${cached?'已命中缓存（0 Token 消耗）':'AI 生成完成'} · 模型 ${esc(model)}</p>
    <div class="report-section"><h4>本章核心内容</h4><p>${esc(r.summary)}</p></div>
    ${r.vocab.length?`<div class="report-section"><h4>重点生词</h4>${r.vocab.map((v,i)=>`<div class="report-row"><div><b>${esc(v.word)}</b> <small>${esc(v.pos)}</small><p>${esc(v.glossZh)}</p>${v.note?`<small>${esc(v.note)}</small>`:''}</div><button data-repvocab="${i}">收藏</button></div>`).join('')}</div>`:''}
    ${r.idioms.length?`<div class="report-section"><h4>地道表达</h4>${r.idioms.map((x,i)=>`<div class="report-row"><div><b>${esc(x.expression)}</b><p>${esc(x.glossZh)}</p>${x.example?`<small>${esc(x.example)}</small>`:''}</div><button data-repidiom="${i}">收藏</button></div>`).join('')}</div>`:''}
    ${r.longSentences.length?`<div class="report-section"><h4>长难句精析</h4>${r.longSentences.map((s,i)=>`<div class="grammar-part"><div class="quote">${esc(s.sentence)}</div><p>${esc(s.analysis)}</p>${s.translation?`<p class="caption">${esc(s.translation)}</p>`:''}<button class="item" data-replong="${i}">收藏此句 ›</button></div>`).join('')}</div>`:''}
    ${r.quotes.length?`<div class="report-section"><h4>值得背诵的句子</h4>${r.quotes.map((q,i)=>`<div class="collection-card"><p class="quote">${esc(q.sentence)}</p>${q.translation?`<p>${esc(q.translation)}</p>`:''}${q.reason?`<small>${esc(q.reason)}</small>`:''}<div class="m23-actions"><button data-repquote="${i}">收藏句子</button></div></div>`).join('')}</div>`:''}
    ${r.questions.length?`<div class="report-section"><h4>阅读理解测验 <span id="quizScore" class="caption">共 ${r.questions.length} 题</span></h4>${r.questions.map((q,qi)=>`<div class="quiz-card" data-qcard="${qi}"><p><b>${qi+1}. ${esc(q.question)}</b></p><div class="quiz-options">${q.options.map((o,oi)=>`<button type="button" data-quiz="${qi}:${oi}">${String.fromCharCode(65+oi)}. ${esc(o)}</button>`).join('')}</div><p class="quiz-explain caption" hidden></p></div>`).join('')}</div>`:''}
    <button class="item" id="regenReport">重新生成章节报告</button>`);
   $('#regenReport').onclick=()=>run(true);
   dlg.querySelectorAll('[data-repvocab]').forEach(b=>b.onclick=()=>{
    const v=r.vocab[+b.dataset.repvocab],a=findInChapter(targetChapter,v.word);
    if(!a)return toast('章节文本中未精确找到该词，请在正文中点击收藏');
    chooseSense('word',{lemma:v.word,glossZh:v.glossZh,pos:v.pos,ipa:''},a,contextFor(targetChapter,a),true);
   });
   dlg.querySelectorAll('[data-repidiom]').forEach(b=>b.onclick=()=>{
    const x=r.idioms[+b.dataset.repidiom],a=findInChapter(targetChapter,x.expression);
    if(!a)return toast('章节文本中未精确找到该搭配，请在正文中选区收藏');
    chooseSense('phrase',{lemma:x.expression,glossZh:x.glossZh,pos:'phrase',ipa:''},a,contextFor(targetChapter,a),true);
   });
   const saveReportSentence=(text,zh)=>{
    const a=findInChapter(targetChapter,text);
    if(!a)return toast('章节文本中未精确找到该句，请在正文中选句收藏');
    sentenceSave(a,zh||'');
   };
   dlg.querySelectorAll('[data-replong]').forEach(b=>b.onclick=()=>{const s=r.longSentences[+b.dataset.replong];saveReportSentence(s.sentence,s.translation)});
   dlg.querySelectorAll('[data-repquote]').forEach(b=>b.onclick=()=>{const q=r.quotes[+b.dataset.repquote];saveReportSentence(q.sentence,q.translation)});
   dlg.querySelectorAll('[data-quiz]').forEach(b=>b.onclick=()=>{
    const [qi,oi]=b.dataset.quiz.split(':').map(Number),q=r.questions[qi];
    quizState.set(qi,oi===q.answerIndex);
    const card=dlg.querySelector(`[data-qcard="${qi}"]`);
    card.querySelectorAll('[data-quiz]').forEach((btn,idx)=>{
     btn.classList.toggle('quiz-correct',idx===q.answerIndex);
     btn.classList.toggle('quiz-wrong',idx===oi&&idx!==q.answerIndex);
    });
    const exp=card.querySelector('.quiz-explain');
    exp.hidden=false;
    exp.textContent=(oi===q.answerIndex?'回答正确！':'答错了。')+`正确答案：${String.fromCharCode(65+q.answerIndex)}。${q.explanation||''}`;
    const right=[...quizState.values()].filter(Boolean).length;
    $('#quizScore').textContent=`已答 ${quizState.size}/${r.questions.length} · 正确 ${right} 题`;
   });
  };
  async function run(force=false){
   panel('章节学习报告',`<h3>${esc(targetChapter.title)}</h3><div class="hint">正在生成章节总结与阅读理解… <button id="cancelReport">取消</button></div>`);
   const ctrl=new AbortController();pending=ctrl;
   $('#cancelReport').onclick=()=>ctrl.abort();
   try{const res=await ask('REPORT',input,ctrl.signal,{force});if(dlg.open)render(res)}
   catch(e){if(dlg.open)render({error:errorText(e)})}
  }
  const hit=by('aiCache',aiKey('REPORT',input,modelCfg('REPORT')));
  render(hit?{result:hit.result,cached:true}:{});
 }
 function currentVisibleBlock(){if(!ch())return null;let blocks=ch().blocks.filter(b=>b.kind==='p');return blocks.find(x=>host.visible()>=x.start&&host.visible()<x.end)||blocks[0]}
 function translateCurrent(){let b=currentVisibleBlock();if(b)translateSelection(blockAnchor(b));else toast('当前无可翻译段落')}
 function grammarCurrent(){let b=currentVisibleBlock();if(!b)return toast('当前无可拆解句子');let pos=Math.max(b.start,Math.min(b.end-1,host.visible())),c=ctx(makeAnchor(book(),ch(),pos,Math.min(b.end,pos+1)));grammar(makeAnchor(book(),ch(),c.start,c.end))}
 function chapterTranslationStats(bilingual=false){if(!book()||!ch())return {total:0,visible:0};let ts=data.translations.filter(t=>valid(t.anchor));return {total:ts.length,visible:ts.filter(t=>translationVisible(t,bilingual)).length}}
 async function toggleChapterTranslations(bilingual=false){if(!book()||!ch())return;let ts=data.translations.filter(t=>valid(t.anchor));if(!ts.length)return toast('本章暂无译文，正在或请先开启双语翻译');let anyVisible=ts.some(t=>translationVisible(t,bilingual));await setTranslationHidden(ts.map(t=>t.id),anyVisible);refreshReader()}
 function hasAi(task='LOOKUP'){return Boolean(key&&modelFor(task,cfg)&&cfg.consented)}
 function pickFocusSentence(text){let sents=(text.match(/[^.!?\n]+[.!?]*/g)||[text]).map(x=>x.trim()).filter(Boolean);let best=sents.reduce((a,c)=>c.length>a.length?c:a,'');return (best||text.trim()).slice(0,500)}
 function cachedResult(task,input){return by('aiCache',aiKey(task,input,modelCfg(task)))?.result||null}
 function buildTranslationEl(b,t){let d=document.createElement('div');d.className='inline-translation';d.dataset.translation='1';d.dataset.tid=t.id;d.innerHTML=`<div><span>${esc(t.anchor.exact===b.text?'段落译文':'选区译文')}</span><button aria-label="隐藏译文">隐藏</button></div><p>${esc(t.translation)}</p>`;d.querySelector('button').onclick=async()=>{await setTranslationHidden([t.id],true);refreshReader()};return d}
 function insertBlockTranslation(b,t){if(!b||!t||!translationVisible(t,true))return;let p=document.querySelector(`#article [data-block="${CSS.escape(b.id)}"]`);if(!p)return;let existing=p.parentElement?.querySelector(`.inline-translation[data-tid="${CSS.escape(t.id)}"]`);if(existing){existing.querySelector('p').textContent=t.translation;return}p.after(buildTranslationEl(b,t))}
 async function analyzeBlockBilingual(b,signal){let a=blockAnchor(b),id=translationId(a),old=by('translations',id);if(old)return old;let r=await ask('TRANSLATE',{text:a.exact,context:a.exact},signal);if(signal?.aborted)return null;await saveTranslation(a,r.result.translation,false);return by('translations',id)}
 function cachedIntensive(b){let focus=pickFocusSentence(b.text),gram=cachedResult('GRAMMAR',{text:focus}),trans=by('translations',translationId(blockAnchor(b)))?.translation||cachedResult('TRANSLATE',{text:b.text,context:b.text})?.translation;return {focus,gram,trans:trans||gram?.translation||''}}
 async function analyzeBlockIntensive(b,signal){let a=blockAnchor(b),focus=pickFocusSentence(b.text),gram=await ask('GRAMMAR',{text:focus},signal);if(signal?.aborted)return null;let tid=translationId(a),trans=by('translations',tid)?.translation||cachedResult('TRANSLATE',{text:a.exact,context:a.exact})?.translation;if(!trans){if(focus.length>=b.text.trim().length*0.85&&gram.result?.translation){trans=gram.result.translation}else{try{let tr=await ask('TRANSLATE',{text:a.exact,context:a.exact},signal);if(!signal?.aborted&&tr?.result?.translation)trans=tr.result.translation}catch{trans=gram.result?.translation||''}}}return {focus,gram:gram.result,trans:trans||gram.result?.translation||''}}
 function sentenceSave(a,translation=''){if(!valid(a))return;let c=ctx(a);let sa=a.exact.trim().includes(' ')?a:makeAnchor(book(),ch(),c.start,c.end);if(anchorKey(sa)!==anchorKey(a))translation='';const id='sentence:'+anchorKey(sa),existing=by('favorites',id);panel('收藏句子',`<div class="quote">${esc(sa.exact)}</div><label>中文译文（可选）<textarea id="sentenceZh" class="search" rows="3">${esc(translation||existing?.translation||'')}</textarea></label><button id="confirmSentence" class="primary">保存句子</button>`);$('#confirmSentence').onclick=async()=>{await commit([{table:'favorites',value:{id,kind:'sentence',anchor:sa,translation:$('#sentenceZh').value.trim(),bookTitle:book()?.title,createdAt:existing?.createdAt||Date.now()}}]);dlg.close();toast('句子已收藏')}}
 function markEditor(a,id=null){if(!a?.exact)return;let old=id?by('marks',id):null,color=old?.color||lastColor,style=old?.style||mode;panel(old?'编辑标注':'阅读标注',`<div class="quote">${esc(a.exact)}</div><div class="mark-colors">${MARK_COLORS.map(c=>`<button aria-label="标注颜色 ${c}" data-color="${c}" class="${c===color?'chosen':''}" style="--swatch:${c}"></button>`).join('')}</div><div class="pills markstyles">${[['highlight','荧光笔'],['underline','下划线'],['wave','波浪线'],['note','仅笔记']].map(([v,l])=>`<button data-style="${v}" class="${v===style?'active':''}">${l}</button>`).join('')}</div><label>备注（选填）<textarea class="search" id="markNote" rows="3" placeholder="不需要备注可直接保存">${esc(old?.note||'')}</textarea></label><button class="primary" id="saveMark">保存标注</button>${old?'<button class="item danger" id="deleteMark">删除此标注</button>':''}`);dlg.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{color=b.dataset.color;dlg.querySelectorAll('[data-color]').forEach(x=>x.classList.toggle('chosen',x===b))});dlg.querySelectorAll('[data-style]').forEach(b=>b.onclick=()=>{style=b.dataset.style;dlg.querySelectorAll('[data-style]').forEach(x=>x.classList.toggle('active',x===b))});$('#saveMark').onclick=async()=>{try{let note=$('#markNote').value;if(style==='note'&&!note.trim())throw Error('纯笔记需要填写内容');let m=validateMark({id:id||uid(),anchor:a,color,style,note,bookTitle:old?.bookTitle||book()?.title,createdAt:old?.createdAt||Date.now()});await commit([{table:'marks',value:m}]);lastColor=color;mode=style;await store.setSetting('markColor',color);dlg.close();refreshReader();host.refreshCollections();toast('标注已保存')}catch(e){toast(errorText(e))}};$('#deleteMark')?.addEventListener('click',async()=>{await commit([{table:'marks',remove:id}]);dlg.close();refreshReader();host.refreshCollections();toast('已删除标注，收藏不受影响')})}
 function markList(){let list=data.marks.filter(m=>m.anchor.bookId===book().id&&m.anchor.chapterId===ch().id);panel('阅读标注',`<p class="caption">长按或拖选正文，在选区工具中点标注。备注可为空。</p>${list.map(m=>`<button class="item" data-markedit="${esc(m.id)}"><span class="mark-dot" style="background:${m.color}"></span><span>${esc(m.anchor.exact)}<small class="caption">${esc(m.note)}</small></span>›</button>`).join('')||'<p class="hint">本章暂无标注</p>'}${host.native?'':'<button class="item" id="glossDemo">注释定位测试（浏览器开发验证）</button>'}`);dlg.querySelectorAll('[data-markedit]').forEach(b=>b.onclick=()=>markEditor(by('marks',b.dataset.markedit).anchor,b.dataset.markedit))}
 const saveAiTask=t=>store.setSetting('pendingAiTask',t).catch(()=>{});
 const clearAiTask=()=>store.setSetting('pendingAiTask',null).catch(()=>{});
 const getAiTask=()=>store.getSetting('pendingAiTask').catch(()=>null);
 function translationTools(){let blocks=ch().blocks.filter(b=>b.kind==='p'),b=blocks.find(x=>host.visible()>=x.start&&host.visible()<x.end)||blocks[0];panel('阅读翻译',`<p class="caption">仅发送你选择的原文。章节翻译逐段执行，可取消，已完成段落保留。</p><button class="primary" id="paragraphTranslate">翻译当前段落</button><button class="item" id="chapterTranslate">当前章中英对照</button><button class="item" id="hideAll">隐藏本章全部译文</button><button class="item" id="showAll">显示已保存译文</button><p class="caption" id="chapterStatus"></p>`);$('#paragraphTranslate').onclick=()=>b?translateSelection(blockAnchor(b)):toast('无可翻译段落');$('#hideAll').onclick=async()=>{await setTranslationHidden(data.translations.filter(x=>x.anchor.bookId===book().id&&x.anchor.chapterId===ch().id).map(t=>t.id),true);dlg.close();refreshReader()};$('#showAll').onclick=async()=>{await setTranslationHidden(data.translations.filter(x=>x.anchor.bookId===book().id&&x.anchor.chapterId===ch().id).map(t=>t.id),false);dlg.close();refreshReader()};$('#chapterTranslate').onclick=async()=>{const uncached=blocks.filter(x=>!by('translations',translationId(blockAnchor(x))));const chars=uncached.reduce((n,x)=>n+x.text.length,0);const est=uncached.length?estimateTokens(chars,uncached.length*80):0;if(!confirm(`将逐段翻译当前章 ${blocks.length} 段（已缓存跳过 ${blocks.length-uncached.length} 段，待处理 ${uncached.length} 段，预估约 ${est} tokens，模型 ${modelFor('TRANSLATE',cfg)||'未配置'}），继续？`))return;let ctrl=new AbortController();chapterTask=ctrl;let origin=book().id,chapter=ch().id,status=$('#chapterStatus'),done=0,fail=0;$('#chapterTranslate').disabled=true;let stop=document.createElement('button');stop.className='item';stop.textContent='取消剩余翻译';stop.onclick=()=>ctrl.abort();status.before(stop);for(let b of blocks){if(ctrl.signal.aborted||book()?.id!==origin||ch()?.id!==chapter)break;let a=blockAnchor(b),old=by('translations',translationId(a));try{if(old){await setTranslationHidden([old.id],false)}else{let r=await ask('TRANSLATE',{text:a.exact,context:a.exact},ctrl.signal);if(ctrl.signal.aborted)break;await saveTranslation(a,r.result.translation)}done++}catch(e){if(ctrl.signal.aborted)break;fail++;await saveAiTask({kind:'TRANSLATE',bookId:origin,chapterId:chapter,title:ch()?.title||'',done,total:blocks.length,error:errorText(e),updatedAt:Date.now()});if(!key)break}if(status.isConnected)status.textContent=`已完成 ${done}/${blocks.length} · 失败 ${fail}`}if(chapterTask===ctrl)chapterTask=null;if(done>=blocks.length&&!fail)await clearAiTask();if(status.isConnected){status.textContent=`${ctrl.signal.aborted?'已取消':'处理结束'} · 完成 ${done} · 失败 ${fail}（可重试）`;stop.remove();$('#chapterTranslate').disabled=false}refreshReader()}}
 function refreshReader(){if(host.reading())host.refreshReader()}
 // Split only original text nodes at annotation boundaries; preserve text concatenation and offsets.
 let previousAssistMode;
 function translationVisible(t,bilingual){
  return !hiddenTranslations.has(t.id)&&(bilingual||visibleTranslations.has(t.id));
 }
 function decorate({showLearning=true,assistMode}={}){
  if(previousAssistMode!==assistMode)visibleTranslations.clear();
  previousAssistMode=assistMode;
  const bilingual=assistMode==='bilingual';
  let article=$('#article');if(!article||!book()||!ch())return;let marks=data.marks.filter(x=>valid(x.anchor)),learning=data.examples.filter(x=>showLearning&&valid(x.anchor)&&by('senses',x.senseId)?.status==='LEARNING').flatMap(x=>x.context?.phraseRanges?.length?x.context.phraseRanges.map(r=>({...x,anchor:{...x.anchor,start:x.context.start+r.start,end:x.context.start+r.end}})):[x]);for(let p of article.querySelectorAll('[data-block]')){let b=ch().blocks.find(x=>x.id===p.dataset.block);if(!b)continue;let relevant=marks.filter(m=>m.anchor.start<b.end&&m.anchor.end>b.start),learn=learning.filter(e=>e.anchor.start<b.end&&e.anchor.end>b.start);if(relevant.length||learn.length){let walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT,{acceptNode:n=>n.parentElement.closest('rt')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});let nodes=[],n,offset=b.start;while(n=walker.nextNode()){nodes.push({n,start:offset,end:offset+n.length});offset+=n.length}for(let {n,start,end} of nodes){let active=relevant.filter(m=>m.anchor.start<end&&m.anchor.end>start),l=learn.filter(m=>m.anchor.start<end&&m.anchor.end>start);if(!active.length&&!l.length)continue;let cuts=[...new Set([start,end,...[...active,...l].flatMap(m=>[Math.max(start,m.anchor.start),Math.min(end,m.anchor.end)])])].sort((a,b)=>a-b),frag=document.createDocumentFragment();for(let i=0;i<cuts.length-1;i++){let s=cuts[i],e=cuts[i+1],text=n.data.slice(s-start,e-start),span=document.createElement('span'),ms=active.filter(m=>m.anchor.start<e&&m.anchor.end>s),ls=l.filter(m=>m.anchor.start<e&&m.anchor.end>s);span.textContent=text;if(ms.length||ls.length){span.className='marked-segment';if(ls.length)span.classList.add('learning-word');let hi=ms.filter(m=>m.style==='highlight'),line=ms.filter(m=>['underline','wave'].includes(m.style)).at(-1);if(hi.length){span.style.background=hi.length===1?hi[0].color:`linear-gradient(to bottom,${hi.map((m,i)=>`${m.color} ${i/hi.length*100}% ${(i+1)/hi.length*100}%`).join(',')})`}if(line){span.style.textDecorationLine='underline';span.style.textDecorationStyle=line.style==='wave'?'wavy':'solid';span.style.textDecorationColor=line.color}if(ms.some(m=>m.note))span.classList.add('has-note');if(ms.length)span.dataset.markIds=JSON.stringify(ms.map(m=>m.id));frag.append(span)}else frag.append(document.createTextNode(text))}n.replaceWith(frag)}}let ts=data.translations.filter(t=>valid(t.anchor)&&t.anchor.start>=b.start&&t.anchor.start<b.end&&(translationVisible(t,bilingual)));let after=p;for(let t of ts){let d=buildTranslationEl(b,t);after.after(d);after=d}}}

 let dwellTimer;function scheduleDwell(){clearTimeout(dwellTimer);if(!host.reading()||dlg.open)return;const b=book(),c=ch(),reader=$('#reader');if(!b||!c||!reader)return;dwellTimer=setTimeout(async()=>{if(!host.reading()||dlg.open||document.hidden||book()?.id!==b.id||ch()?.id!==c.id||!reader.isConnected||reader.classList.contains("blind"))return;let rect=reader.getBoundingClientRect(),ops=[],seen=new Set(),stages=null;for(let blk of reader.querySelectorAll('[data-block]')){let br=blk.getBoundingClientRect();if(br.bottom<=rect.top||br.top>=rect.bottom||br.right<=rect.left||br.left>=rect.right)continue;for(let el of blk.querySelectorAll('[data-word]')){let box=el.getBoundingClientRect();if(box.bottom<=rect.top||box.top>=rect.bottom||box.right<=rect.left||box.left>=rect.right)continue;const ruby=el.closest('ruby[data-form]');
 if(ruby&&!ruby.dataset.visited){
  const anchor=makeAnchor(b,c,+el.dataset.start,+el.dataset.end);
  if(!by('wordProgress',progressId(anchor))){
   stages??=smartStages(data);
   const form=ruby.dataset.form,item=stages.get(form)||{seen:0,lookup:0,learned:0};
   ruby.dataset.stage=smartStage(item);
   item.seen++;stages.set(form,item);
   ops.push(readEntry(anchor));
  }
  ruby.dataset.visited='1';
 }
 let surface=el.textContent,normalized=normalizeLemma(surface),matches=data.senses.filter(s=>s.kind==='word'&&s.status!=='IGNORED'&&(normalizeLemma(s.lemma)===normalized||data.examples.some(e=>e.senseId===s.id&&normalizeLemma(e.anchor.exact)===normalized)));if(!matches.length)continue;let a=makeAnchor(b,c,Number(el.dataset.start),Number(el.dataset.end)),ak=anchorKey(a),id='pending:'+ak;if(seen.has(id)||by('occurrences',id)||data.examples.some(e=>matches.some(s=>s.id===e.senseId)&&anchorKey(e.anchor)===ak))continue;seen.add(id);ops.push({table:'occurrences',value:{id,anchor:a,context:contextFor(c,a),bookTitle:b.title,candidateIds:matches.map(s=>s.id),status:'pending',createdAt:Date.now(),source:'visible'}});if(ops.length>=25)break}if(ops.length>=25)break}if(ops.length)try{await commit(ops);refreshStages()}catch(e){toast('复现记录保存失败')}} ,2500)}
 function editMarkedAt(e){let el=e.target.closest('[data-mark-ids]');if(!el)return false;let ids=JSON.parse(el.dataset.markIds);if(ids.length===1){let m=by('marks',ids[0]);markEditor(m.anchor,m.id)}else{panel('重叠标注',ids.map(id=>{let m=by('marks',id);return `<button class="item" data-markedit="${esc(id)}">${esc(m.anchor.exact)} · ${esc(m.style)}</button>`}).join(''));dlg.querySelectorAll('[data-markedit]').forEach(b=>b.onclick=()=>markEditor(by('marks',b.dataset.markedit).anchor,b.dataset.markedit))}return true}
 async function generateScenarios(sense,signal){
  const r=await ask('SCENARIOS',{word:sense.lemma,glossZh:sense.glossZh},signal);
  const existing=Array.isArray(sense.scenarios)?sense.scenarios:[];
  const seen=new Set(existing.map(x=>x.sentence.toLowerCase()));
  const added=r.result.scenarios.filter(x=>!seen.has(x.sentence.toLowerCase())).map(x=>({scene:x.scene,sentence:x.sentence,translation:x.translation||'',target:x.target||sense.lemma}));
  const next={...sense,scenarios:[...existing,...added].slice(-12)};
  await commit([{table:'senses',value:next}]);
  return {sense:next,added:added.length,cached:r.cached};
 }
 function lookupStandalone(initial=''){
  const word=String(initial||'').trim();
  panel('查词并加入收藏',`<div class="followup-compose"><input class="search" id="standaloneWord" placeholder="输入英文单词或搭配" value="${esc(word)}"><button class="primary" id="standaloneQueryBtn">查询</button></div>
   <div id="standaloneMeta" class="caption"></div>
   <label>中文释义<input class="search" id="standaloneGloss" placeholder="输入或自动填充中文释义"></label>
   <div class="collection-filters"><select id="standaloneKind"><option value="word">单词</option><option value="phrase">词组</option></select><select id="standaloneState">${Object.entries(STATES).map(([k,v])=>`<option value="${k}" ${k==='LEARNING'?'selected':''}>${v}</option>`).join('')}</select></div>
   <label class="dialogrow">已有义项<select id="standaloneExisting"><option value="">创建新义项</option></select></label>
   <details><summary>附加记忆场景例句（可选，用于复习语境与填空）</summary>
    <input class="search" id="standaloneSceneTag" placeholder="场景标签，如：日常对话" value="自定义场景">
    <textarea class="search" id="standaloneSentence" rows="2" placeholder="输入包含该词的英文例句"></textarea>
    <input class="search" id="standaloneSentenceZh" placeholder="例句中文翻译（可选）">
   </details>
   <div class="m23-actions"><button type="button" id="standaloneAiBtn">AI 释义与场景</button></div>
   <button class="primary" id="standaloneSave">加入收藏</button>`);
  let curIpa='',curPos='',curDesc='',aiScenarios=[];
  const refreshExisting=w=>{
   const kind=$('#standaloneKind').value,opts=candidates(data.senses,kind,w);
   $('#standaloneExisting').innerHTML=`<option value="">创建新义项</option>${opts.map(s=>`<option value="${esc(s.id)}">${esc(s.glossZh)}</option>`).join('')}`;
  };
  const runOffline=async w=>{
   const q=normalizeLemma(w);if(!q){$('#standaloneMeta').textContent='';return}
   $('#standaloneKind').value=/\s/.test(q)?'phrase':'word';
   refreshExisting(q);
   const hit=await offlineGloss(q);
   if(!$('#standaloneWord')?.isConnected)return;
   if(hit){
    curIpa=hit.ipa||'';curPos='';
    $('#standaloneWord').value=hit.lemma;
    if(!$('#standaloneGloss').value.trim())$('#standaloneGloss').value=hit.full;
    $('#standaloneMeta').textContent=['离线词典 · ECDICT',hit.ipa,hit.rank?'词频 '+hit.rank:''].filter(Boolean).join(' · ');
    refreshExisting(hit.lemma);
   }else{
    $('#standaloneMeta').textContent='离线词典未收录，可点击「AI 释义与场景」或手动填写后收藏';
   }
  };
  if(word)runOffline(word);
  $('#standaloneQueryBtn').onclick=()=>runOffline($('#standaloneWord').value);
  $('#standaloneWord').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();runOffline($('#standaloneWord').value)}};
  $('#standaloneKind').onchange=()=>refreshExisting($('#standaloneWord').value);
  $('#standaloneExisting').onchange=()=>{
   const s=by('senses',$('#standaloneExisting').value);
   if(s){$('#standaloneGloss').value=s.glossZh;$('#standaloneState').value=s.status}
  };
  $('#standaloneAiBtn').onclick=async()=>{
   const w=$('#standaloneWord').value.trim();if(!w)return toast('请先输入英文词汇');
   const btn=$('#standaloneAiBtn');btn.disabled=true;btn.textContent='AI 查询中…';
   const ctrl=new AbortController();pending=ctrl;
   try{
    const r=await ask('WORD_LOOKUP',{word:w},ctrl.signal);
    if(!btn.isConnected||!dlg.open)return;
    const res=r.result;
    $('#standaloneWord').value=res.lemma;
    $('#standaloneGloss').value=res.glossZh;
    curIpa=res.ipa||'';curPos=res.pos||'';curDesc=res.senseDescription||'';
    aiScenarios=res.scenarios||[];
    if(aiScenarios[0]&&!$('#standaloneSentence').value.trim()){
     $('#standaloneSceneTag').value=aiScenarios[0].scene;
     $('#standaloneSentence').value=aiScenarios[0].sentence;
     $('#standaloneSentenceZh').value=aiScenarios[0].translation||'';
    }
    $('#standaloneMeta').textContent=[r.cached?'已缓存':'AI 释义',curIpa,curPos,aiScenarios.length?`已生成 ${aiScenarios.length} 个场景`:''].filter(Boolean).join(' · ');
    refreshExisting(res.lemma);
   }catch(e){if(btn.isConnected)toast(errorText(e))}
   finally{if(btn.isConnected){btn.disabled=false;btn.textContent='AI 释义与场景'}}
  };
  $('#standaloneSave').onclick=async()=>{
   const lemma=$('#standaloneWord').value.trim(),gloss=$('#standaloneGloss').value.trim(),kind=$('#standaloneKind').value,status=$('#standaloneState').value;
   if(!lemma||lemma.length>150)return toast('请输入有效英文词汇');
   if(!gloss||gloss.length>300)return toast('请输入中文释义');
   const existingId=$('#standaloneExisting').value,existing=existingId?by('senses',existingId):null;
   const id=existing?.id||uid(),now=Date.now();
   const manualSent=$('#standaloneSentence').value.trim();
   const customList=manualSent?[{scene:$('#standaloneSceneTag').value.trim()||'自定义场景',sentence:manualSent,translation:$('#standaloneSentenceZh').value.trim(),target:lemma}]:[];
   const merged=[...(existing?.scenarios||[]),...aiScenarios,...customList];
   const seen=new Set(),scenarios=merged.filter(x=>{const k=x.sentence.toLowerCase();if(seen.has(k))return false;seen.add(k);return true}).slice(-12);
   const sense=existing?{...existing,glossZh:gloss,status,statusAt:now,scenarios}:{id,kind,lemma,pos:curPos,glossZh:gloss,senseDescription:curDesc,ipa:curIpa,status,statusAt:now,createdAt:now,...(scenarios.length?{scenarios}:{})};
   const ops=[{table:'senses',value:sense}];
   if(!by('favorites',id))ops.push({table:'favorites',value:{id,kind,senseId:id,createdAt:now}});
   await commit(ops);
   dlg.close();host.refreshCollections();toast('已加入收藏');
  };
 }
 function collections(){let kinds=[['word','单词'],['phrase','词组'],['sentence','句子'],['marks','标注'],['history','查询'],['occurrences','复现'],['bookmarks','书签']];let options=host.books();return `<div class="sectiontitle"><h2>我的收藏</h2><span class="caption">${data.favorites.length} 项收藏</span></div><div class="collection-lookup"><input class="search" id="collectionLookupInput" placeholder="输入英文单词或词组，直接查词收藏"><button class="primary" id="collectionLookupBtn">查词收藏</button></div><div class="filters collection-tabs">${kinds.map(([v,n])=>`<button data-kind="${v}" class="${v===filter?'active':''}">${n}</button>`).join('')}</div><input class="search" id="collectionSearch" placeholder="搜索原文、释义、笔记" value="${esc(search)}"><div class="collection-filters"><select id="collectionSource"><option value="">全部书籍</option>${options.map(b=>`<option value="${b.id}" ${source===b.id?'selected':''}>${esc(b.title)}</option>`).join('')}</select><select id="collectionStatus"><option value="">全部状态</option>${Object.entries(STATES).map(([k,v])=>`<option value="${k}" ${statusFilter===k?'selected':''}>${v}</option>`).join('')}</select></div><div id="collectionList"></div>`}
 function bindCollections(){$('#collectionLookupBtn')?.addEventListener('click',()=>lookupStandalone($('#collectionLookupInput')?.value||search));$('#collectionLookupInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();lookupStandalone($('#collectionLookupInput').value)}});document.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{filter=b.dataset.kind;host.refreshCollections()});$('#collectionSearch').oninput=e=>{search=e.target.value;renderCollectionList()};$('#collectionSource').onchange=e=>{source=e.target.value;renderCollectionList()};$('#collectionStatus').onchange=e=>{statusFilter=e.target.value;renderCollectionList()};renderCollectionList()}
 function renderCollectionList(){let list=$('#collectionList');if(!list)return;let rows=[];if(['word','phrase'].includes(filter)){rows=data.senses.filter(s=>s.kind===filter).map(s=>{let ex=data.examples.filter(e=>e.senseId===s.id),sc=s.scenarios?.length||0,f=by('favorites',s.id);return {id:s.id,kind:'sense',title:s.lemma,detail:s.glossZh,anchor:ex[0]?.anchor,bookTitle:ex[0]?.bookTitle||(sc?`拓展 ${sc} 个场景`:'生词本直查'),examples:ex,status:s.status,extra:`${f?'已收藏':'词汇库'} · ${STATES[s.status]} · ${ex.length} 原文${sc?` · ${sc} 场景`:''}`}})}else if(filter==='bookmarks'){rows=host.books().flatMap(b=>(b.bookmarks||[]).map((a,i)=>({id:b.id+':'+i,kind:'bookmark',title:a.exact,anchor:a,bookTitle:b.title,extra:'阅读书签'})))}else if(filter==='marks'){rows=data.marks.map(m=>({id:m.id,kind:'mark',title:m.anchor.exact,detail:m.note,anchor:m.anchor,bookTitle:m.bookTitle,extra:m.style,color:m.color}))}else if(filter==='history'){rows=data.history.map(h=>({id:h.id,kind:'history',title:h.anchor.exact,detail:h.result.glossZh,anchor:h.anchor,bookTitle:h.bookTitle,extra:new Date(h.createdAt).toLocaleDateString('zh-CN')})).reverse()}else if(filter==='occurrences'){rows=data.occurrences.map(o=>({id:o.id,kind:'occurrence',title:o.anchor.exact,detail:o.result?.glossZh||by('senses',o.senseId)?.glossZh||(o.status==='pending'?'词形匹配，尚未确认语境义':''),anchor:o.anchor,bookTitle:o.bookTitle,extra:o.status==='pending'?'待确认义项':'已确认复现'})).reverse()}else rows=data.favorites.filter(x=>x.kind==='sentence').map(x=>({id:x.id,kind:'sentence',title:x.anchor.exact,detail:x.translation,anchor:x.anchor,bookTitle:x.bookTitle,extra:'句子收藏'}));rows=rows.filter(r=>(!source||r.anchor?.bookId===source||r.examples?.some(e=>e.anchor.bookId===source))&&(!statusFilter||r.status===statusFilter)&&`${r.title} ${r.detail||''} ${r.bookTitle||''}`.toLowerCase().includes(search.toLowerCase()));list.innerHTML=rows.map((r,i)=>`<div class="collection-card"><div class="caption">${esc(r.extra)}</div><h3>${r.color?`<span class="mark-dot" style="background:${r.color}"></span>`:''}${esc(r.title)}</h3>${r.detail?`<p>${esc(r.detail)}</p>`:''}<small>${esc(r.bookTitle||'')}</small><div class="m23-actions"><button data-detail="${i}">详情</button>${filter==='word'?`<button data-growth="${i}">成长档案</button>`:''}${r.anchor?`<button data-jump="${i}">回到原文 ›</button>`:''}</div></div>`).join('')||'<div class="empty">暂无匹配内容</div>';list.querySelectorAll('[data-growth]').forEach(btn=>btn.onclick=()=>{const r=rows[+btn.dataset.growth];growth(r.title,by('senses',r.id))});list.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>jump(rows[+b.dataset.jump].anchor));list.querySelectorAll('[data-detail]').forEach(b=>b.onclick=()=>detail(rows[+b.dataset.detail]))}
 async function jump(a){let b=host.books().find(b=>b.id===a.bookId),c=b?.chapters.find(c=>c.id===a.chapterId);if(!b||!c||!resolveAnchor(b,c,a))return toast('原书已删除或原文锚点无法恢复，收藏内容仍保留');if(dlg.open)dlg.close();await host.openBook(b.id,a)}
 function detail(r){if(r.kind==='mark'){markEditor(r.anchor,r.id);return}if(r.kind==='sense'){let s=by('senses',r.id),ex=data.examples.filter(e=>e.senseId===s.id),scenes=s.scenarios||[];panel('义项详情',`<h3>${esc(s.lemma)}</h3><label>释义<input class="search" id="editGloss" value="${esc(s.glossZh)}"></label><label class="dialogrow">掌握度<select id="editState">${Object.entries(STATES).map(([k,v])=>`<option value="${k}" ${s.status===k?'selected':''}>${v}</option>`).join('')}</select></label><button class="primary" id="saveSenseEdit">保存修改</button><button class="item" id="toggleFavorite">${by('favorites',s.id)?'取消收藏（保留掌握度）':'加入收藏'}</button><div class="sectiontitle"><h2>拓展记忆场景 · ${scenes.length}</h2><button id="detailGenScenes">AI 生成多场景</button></div>${scenes.map((sc,i)=>`<div class="collection-card"><div class="caption">${esc(sc.scene)}</div><p>${esc(sc.sentence)}</p>${sc.translation?`<small>${esc(sc.translation)}</small>`:''}<div class="m23-actions"><button data-delscene="${i}">移除场景</button></div></div>`).join('')||'<p class="caption">暂无拓展场景，可点击右上角 AI 生成或在下方手动添加。</p>'}<details><summary>手动添加复习场景</summary><input class="search" id="addSceneTag" placeholder="场景标签（如：日常对话）" value="自定义场景"><textarea class="search" id="addSceneSent" rows="2" placeholder="英文例句（需包含 ${esc(s.lemma)}）"></textarea><input class="search" id="addSceneZh" placeholder="中文翻译（可选）"><button class="primary" id="saveNewScene">保存场景</button></details><h3 class="minorhead">原文语境 · ${ex.length}</h3>${ex.map((e,i)=>`<div class="collection-card"><small>${esc(e.bookTitle)}</small><p>${esc(e.context?.sentence||e.anchor.exact)}</p><button data-exjump="${i}">回到原文 ›</button></div>`).join('')}`);$('#saveSenseEdit').onclick=async()=>{let g=$('#editGloss').value.trim();if(!g)return toast('释义不能为空');await commit([{table:'senses',value:{...s,glossZh:g,status:$('#editState').value,statusAt:Date.now()}}]);dlg.close();host.refreshCollections()};$('#toggleFavorite').onclick=async()=>{await commit([by('favorites',s.id)?{table:'favorites',remove:s.id}:{table:'favorites',value:{id:s.id,kind:s.kind,senseId:s.id,createdAt:Date.now()}}]);dlg.close();host.refreshCollections()};$('#detailGenScenes').onclick=async()=>{const btn=$('#detailGenScenes');btn.disabled=true;btn.textContent='生成中…';const ctrl=new AbortController();pending=ctrl;try{const res=await generateScenarios(s,ctrl.signal);detail(r);toast(`已生成 ${res.added} 个复习场景`)}catch(e){toast(errorText(e));if(btn.isConnected){btn.disabled=false;btn.textContent='AI 生成多场景'}}};$('#saveNewScene').onclick=async()=>{const sent=$('#addSceneSent').value.trim();if(!sent)return toast('请输入英文例句');const next={...s,scenarios:[...scenes,{scene:$('#addSceneTag').value.trim()||'自定义场景',sentence:sent,translation:$('#addSceneZh').value.trim(),target:s.lemma}].slice(-12)};await commit([{table:'senses',value:next}]);detail(r);toast('已添加复习场景')};dlg.querySelectorAll('[data-delscene]').forEach(b=>b.onclick=async()=>{const next={...s,scenarios:scenes.filter((_,idx)=>idx!==+b.dataset.delscene)};await commit([{table:'senses',value:next}]);detail(r)});dlg.querySelectorAll('[data-exjump]').forEach(b=>b.onclick=()=>jump(ex[+b.dataset.exjump].anchor));return}if(r.kind==='occurrence'&&by('occurrences',r.id).status==='pending'){let o=by('occurrences',r.id),opts=data.senses.filter(s=>o.candidateIds.includes(s.id));panel('确认生词复现',`<div class="quote">${esc(o.context.sentence)}</div><p>${esc(o.result?.glossZh||'词形匹配，尚未确认语境义。请先查看原文或人工确认同义项。')}</p><button id="occJump" class="item">回到原文查词</button><select class="search" id="occSense"><option value="">${o.result?'新义项':'请选择已知义项'}</option>${opts.map(s=>`<option value="${esc(s.id)}">${esc(s.glossZh)}</option>`).join('')}</select><button id="confirmOcc" class="primary">确认并保存语境</button><button id="dismissOcc" class="item">忽略本次候选</button>`);$('#occJump').onclick=()=>jump(o.anchor);$('#confirmOcc').onclick=async()=>{let selected=$('#occSense').value;if(!o.result&&!selected)return toast('请先查词或选择已确认的义项');let saved=buildSenseSave({senses:data.senses,existingId:selected,kind:'word',result:o.result||by('senses',selected),anchor:o.anchor,context:o.context,bookTitle:o.bookTitle,favorite:false});await commit([...saved.ops,{table:'occurrences',remove:o.id}]);dlg.close();host.refreshCollections()};$('#dismissOcc').onclick=async()=>{await commit([{table:'occurrences',remove:o.id}]);dlg.close();host.refreshCollections()};return}panel('收藏详情',`<div class="quote">${esc(r.title)}</div>${r.kind==='sentence'?`<textarea id="editSentence" class="search" rows="4">${esc(r.detail||'')}</textarea><button id="saveSentenceEdit" class="primary">保存译文</button>`:`<p class="translationText">${esc(r.detail||'')}</p>`}<button id="detailJump" class="item">回到原文</button>${['sentence','history','occurrence'].includes(r.kind)?'<button id="removeDetail" class="item danger">删除此记录</button>':''}`);$('#detailJump').onclick=()=>jump(r.anchor);$('#saveSentenceEdit')?.addEventListener('click',async()=>{await commit([{table:'favorites',value:{...by('favorites',r.id),translation:$('#editSentence').value.trim()}}]);dlg.close();host.refreshCollections()});$('#removeDetail')?.addEventListener('click',async()=>{let table={sentence:'favorites',history:'history',occurrence:'occurrences'}[r.kind];await commit([{table,remove:r.id}]);dlg.close();host.refreshCollections()})}
 return {quickWord,select,config,markList,translationTools,decorate,editMarkedAt,collections,bindCollections,cancel,data,markEditor,ask,commit,scheduleDwell,offlineGloss,offlineGlossSync,dictReady,loadDict,hasAi,modelName:t=>modelFor(t,cfg),estimateBatchTokens:estimateTokens,chapterReport,followup,generateScenarios,lookupStandalone,saveAiTask,clearAiTask,getAiTask,translateCurrent,grammarCurrent,chapterTranslationStats,toggleChapterTranslations,insertBlockTranslation,analyzeBlockBilingual,cachedIntensive,analyzeBlockIntensive,by,blockAnchor,async reload(){clearTimeout(dwellTimer);cancel();await write.catch(()=>{});for(let t of LEARNING_STORES){let rows=await store.records(t);data[t].length=0;for(let i=0;i<rows.length;i+=5000)data[t].push(...rows.slice(i,i+5000))}const previousBase=cfg.base;cfg={base:'https://api.deepseek.com',model:'',models:{lookup:'',translate:'',report:''},jsonMode:false,...await store.getSetting('aiConfig')};if(cfg.base!==previousBase)key='';lastColor=await store.getSetting('markColor')||MARK_COLORS[0];hiddenTranslations.clear();visibleTranslations.clear();if(host.native)await syncNativeKey();},async flush(){await write;await budgetQueue.catch(()=>{})}};
}
