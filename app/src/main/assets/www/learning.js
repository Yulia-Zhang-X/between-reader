import {INFLECTIONS} from './advanced-levels.js';
import {validateHints} from './assistance.js';
// M2/M3 domain model. No dependencies on UI or provider. Coordinates are UTF-16.
export const LEARNING_STORES=['senses','examples','favorites','marks','history','aiCache','occurrences','translations','reviewCards','reviewLogs','reviewSessions','assistHints','activityDays','wordProgress'];
// Group observed forms without merging mastery or scheduling across different senses.
export function wordForm(text){
 const w=normalizeLemma(text).replace(/’/g,"'");
 return Object.hasOwn(INFLECTIONS,w)?INFLECTIONS[w]:w;
}
export function spellingKey(text){
 return normalizeLemma(text).replace(/’/g,"'").replace(/\s*(?:…|\.\.\.)\s*/g,' ');
}
export function practiceStats(data){
 const stats=new Map();
 const events=[
  ...data.reviewLogs.filter(l=>!l.undone).map(l=>({cardId:l.cardId,at:l.at,spell:typeof l.spelling==='boolean',review:true,correct:l.spelling,good:l.rating>=3&&l.spelling!==false,miss:l.rating===1||l.spelling===false})),
  ...data.wordProgress.filter(p=>p.kind==='spell').map(p=>({cardId:p.cardId,at:p.at,good:p.correct,correct:p.correct,miss:!p.correct,spell:true}))
 ].sort((a,b)=>a.at-b.at);
 for(const e of events){
  const s=stats.get(e.cardId)||{reviews:0,attempts:0,errors:0,misses:0,successes:0,difficult:false,lastSuccess:0};
  if(e.spell){s.attempts++;if(!e.correct)s.errors++}if(e.review)s.reviews++;
  s.misses=e.miss?s.misses+1:0;s.successes=e.good?s.successes+1:0;
  if(s.misses>=2)s.difficult=true;
  if(s.successes>=2){s.difficult=false;s.lastSuccess=e.at}
  stats.set(e.cardId,s);
 }
 return stats;
}
export function smartStages(data){
 const stages=new Map(),stats=practiceStats(data);
 function entry(form){
  if(!stages.has(form))stages.set(form,{seen:0,lookup:0,learned:0});
  return stages.get(form);
 }
 for(const s of data.senses){
  if(s.kind!=='word')continue;
  const item=entry(wordForm(s.lemma)),stat=stats.get(s.id);
  if(s.status==='KNOWN'||s.status==='IGNORED')item.manual=Math.max(item.manual||0,s.statusAt||s.createdAt||1);
  if(stat?.difficult)item.difficult=true;
  if(stat?.successes>=2)item.learned=Math.max(item.learned,stat.lastSuccess);
 }
 for(const p of data.wordProgress){
  if(p.kind!=='read')continue;
  const item=entry(p.form);
  item.lookup=Math.max(item.lookup,p.lastLookup);
 }
 for(const p of data.wordProgress){
  if(p.kind!=='read')continue;
  const item=entry(p.form);
  if(p.at>item.lookup)item.seen++;
 }
 return stages;
}
export function smartStage(item){
 if(!item)return 'full';
 if(item.manual>item.lookup)return 'hidden';
 if(item.difficult)return 'full';
 if(item.learned>item.lookup||item.seen>=2)return 'hidden';
 return item.seen?'light':'full';
}
export const STATES={UNKNOWN:'未掌握',LEARNING:'学习中',KNOWN:'已掌握',DEFERRED:'暂不学习',IGNORED:'忽略'};
export const MARK_COLORS=['#f5df84','#efb5cb','#cdbbed','#afd9f0','#c3e1af'];
export const uid=()=>globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const anchorKey=a=>JSON.stringify([a.bookId,a.chapterId,a.textVersion,a.start,a.end,a.exact]);
export const normalizeLemma=s=>String(s).trim().normalize('NFKC').toLowerCase().replace(/\s+/g,' ');
const sentenceSegmenter=globalThis.Intl?.Segmenter?new Intl.Segmenter('en',{granularity:'sentence'}):null;
const sentenceCache=new WeakMap();
export function contextFor(ch,a){
  const block=ch.blocks.find(b=>a.start>=b.start&&a.start<b.end);if(!block)throw Error('无法定位原文');
  const text=block.text,relative=a.start-block.start;
  let segments=sentenceCache.get(block);
  if(!segments){
    if(sentenceSegmenter){segments=[];for(const x of sentenceSegmenter.segment(text))segments.push({start:x.index,text:x.segment})}
    else segments=[...text.matchAll(/[^.!?]+[.!?]*/g)].map(x=>({start:x.index,text:x[0]}));
    sentenceCache.set(block,segments);
  }
  let i=segments.findIndex(s=>relative>=s.start&&relative<s.start+s.text.length);if(i<0)i=0;
  let s=segments[i]||{start:0,text},start=block.start+s.start,end=start+s.text.length;
  if(a.end>end){start=a.start;end=a.end;s={text:ch.text.slice(start,end)}}
  const sentence=ch.text.slice(start,end);return {sentence,start,end,target:{text:a.exact,start:a.start-start,end:a.end-start},previousSentence:segments[i-1]?.text?.slice(-600)||null,nextSentence:segments[i+1]?.text?.slice(0,600)||null};
}
export function checkedText(v,name,max=2000,required=true){if(typeof v!=='string'||v.length>max||(required&&!v.trim()))throw Error('AI 返回字段无效：'+name);return v.trim()}
export function validateAI(task,r,input){
 if(!r||typeof r!=='object'||Array.isArray(r))throw Error('AI 未返回有效 JSON 对象');
 const str=(k,max=1000,required=true)=>checkedText(r[k]??'',k,max,required);
 if(task==='HINTS')return validateHints(r,input);
 if(task==='TEST'){if(r.ok!==true)throw Error('连接测试响应结构不正确');return {ok:true}};
 if(task==='TRANSLATE')return {translation:str('translation',12000)};
 if(task==='ASK'){
  const answer=str('answer',4000),keyPoint=str('keyPoint',600,false),simpleEnglish=str('simpleEnglish',1500,false);
  return {answer,...(keyPoint?{keyPoint}:{}),...(simpleEnglish?{simpleEnglish}:{})};
 }
 const cleanScenarios=(arr,fallbackWord='')=>(Array.isArray(arr)?arr.slice(0,6):[]).map(x=>{
  try{
   const scene=checkedText(x?.scene??'','scene',80),sentence=checkedText(x?.sentence??'','sentence',600),translation=checkedText(x?.translation??'','translation',600,false);
   let target=checkedText(x?.target??fallbackWord,'target',120,false)||fallbackWord;
   if(target&&!sentence.toLowerCase().includes(target.toLowerCase()))target=fallbackWord&&sentence.toLowerCase().includes(fallbackWord.toLowerCase())?fallbackWord:'';
   if(!target)return null;
   return {scene,sentence,translation,target};
  }catch{return null}
 }).filter(Boolean);
 if(task==='SCENARIOS'){
  const scenarios=cleanScenarios(r.scenarios,input.word);
  if(!scenarios.length)throw Error('AI 未返回包含目标词的有效例句');
  return {scenarios};
 }
 if(task==='WORD_LOOKUP'){
  const lemma=str('lemma',150),glossZh=str('glossZh',300),pos=str('pos',80,false),ipa=str('ipa',150,false),senseDescription=str('senseDescription',500,false);
  return {lemma,glossZh,pos,ipa,senseDescription,scenarios:cleanScenarios(r.scenarios,lemma||input.word)};
 }
 if(task==='REPORT'){
  const take=(arr,n,fn)=>Array.isArray(arr)?arr.slice(0,n).map(x=>{try{return x&&typeof x==='object'?fn(x):null}catch{return null}}).filter(Boolean):[];
  const summary=str('summary',4000);
  const vocab=take(r.vocab,12,x=>({word:checkedText(x.word??'','word',120),pos:checkedText(x.pos??'','pos',60,false),glossZh:checkedText(x.glossZh??'','glossZh',250),note:checkedText(x.note??'','note',500,false)}));
  const idioms=take(r.idioms,10,x=>({expression:checkedText(x.expression??'','expression',200),glossZh:checkedText(x.glossZh??'','glossZh',300),example:checkedText(x.example??'','example',600,false)}));
  const longSentences=take(r.longSentences,8,x=>({sentence:checkedText(x.sentence??'','sentence',1500),analysis:checkedText(x.analysis??'','analysis',1500),translation:checkedText(x.translation??'','translation',1500,false)}));
  const quotes=take(r.quotes,8,x=>({sentence:checkedText(x.sentence??'','sentence',1500),translation:checkedText(x.translation??'','translation',1500,false),reason:checkedText(x.reason??'','reason',500,false)}));
  const questions=take(r.questions,8,x=>{
   const q=checkedText(x.question??'','question',1000);
   const options=Array.isArray(x.options)?x.options.slice(0,6).map(o=>checkedText(o??'','option',400)):[];
   if(options.length<2||!Number.isInteger(x.answerIndex)||x.answerIndex<0||x.answerIndex>=options.length)throw Error('invalid question');
   return {question:q,options,answerIndex:x.answerIndex,explanation:checkedText(x.explanation??'','explanation',1000,false)};
  });
  return {summary,vocab,idioms,longSentences,quotes,questions};
 }
 if(task==='GRAMMAR'){
  const parts=Array.isArray(r.parts)?r.parts.slice(0,20).map(p=>({quote:checkedText(p.quote,'quote',1000),role:checkedText(p.role,'role',200),explanation:checkedText(p.explanation,'explanation',800)})).filter(p=>input.text.includes(p.quote)):[];
  return {translation:str('translation',12000),main:str('main',2000),parts};
 }
 const lemma=str('lemma',150),pos=str('pos',80),glossZh=str('glossZh',300),senseDescription=str('senseDescription',500),sentenceZh=str('sentenceZh',4000);
 const roots=text=>normalizeLemma(text).match(/[a-z]+(?:['-][a-z]+)*/g)?.map(word=>Object.hasOwn(INFLECTIONS,word)?INFLECTIONS[word]:word).join(' ');
 const source=normalizeLemma(input.target.text);
 const verifiedLemma=roots(source)&&roots(source)===roots(lemma)?lemma:source;
 const phrases=[];for(const p of Array.isArray(r.phrases)?r.phrases.slice(0,8):[]){try{
   const display=checkedText(p.display,'display',150),gloss=checkedText(p.glossZh,'glossZh',300),ranges=p.ranges;if(!Array.isArray(ranges)||!ranges.length||ranges.length>8)continue;
   let last=-1;const exact=[];for(const range of ranges){let {start,end}=range;if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||end>input.sentence.length||start<last)throw Error('invalid range');last=end;exact.push({start,end,text:input.sentence.slice(start,end)})}
   if(!exact.some(x=>x.start<input.target.end&&x.end>input.target.start))continue;
   const phraseText=exact.map(x=>x.text).join(' ');
   if(!roots(phraseText)||roots(phraseText)!==roots(display))continue;
   phrases.push({display,glossZh:gloss,ranges:exact});
 }catch{}}
 const extras={};
 for(const field of ['morphology','contrast','example']){
  if(typeof r[field]==='string'&&r[field].trim()&&r[field].length<=400)extras[field]=r[field].trim();
 }
 return {...extras,surface:input.target.text,lemma:verifiedLemma,pos,glossZh,senseDescription,sentenceZh,ipa:str('ipa',150,false),confidence:['high','medium','low','ambiguous'].includes(r.confidence)?r.confidence:'ambiguous',otherGlosses:Array.isArray(r.otherGlosses)?r.otherGlosses.filter(x=>typeof x==='string').slice(0,8).map(x=>x.slice(0,200)):[],phrases};
}
export function validateMark(m){if(!MARK_COLORS.includes(m.color)||!['highlight','underline','wave','note'].includes(m.style)||typeof m.note!=='string'||m.note.length>4000||!m.anchor?.exact)throw Error('标注内容无效');return m}
export function candidates(senses,kind,lemma){return senses.filter(s=>s.kind===kind&&normalizeLemma(s.lemma)===normalizeLemma(lemma))}
// No automatic semantic merging based on model output strings. User chooses existing sense explicitly.
export function buildSenseSave({senses,existingId,kind,result,anchor,context,bookTitle,favorite=true}){
 const existing=existingId?senses.find(s=>s.id===existingId):null;if(existingId&&(!existing||existing.kind!==kind||normalizeLemma(existing.lemma)!==normalizeLemma(result.lemma)))throw Error('义项不匹配');
 const id=existing?.id||uid(),now=Date.now();const sense=existing||{id,kind,lemma:result.lemma,pos:result.pos||'',glossZh:result.glossZh,senseDescription:result.senseDescription||'',ipa:result.ipa||'',status:favorite?'LEARNING':'UNKNOWN',createdAt:now};
 const ex={id:JSON.stringify([id,anchorKey(anchor)]),senseId:id,anchor,context,bookTitle,createdAt:now};
 const occurrence={id:JSON.stringify([id,anchorKey(anchor)]),senseId:id,anchor,bookTitle,status:'confirmed',createdAt:now};
 const ops=[{table:'senses',value:sense},{table:'examples',value:ex},{table:'occurrences',value:occurrence}];if(favorite)ops.push({table:'favorites',value:{id,kind,senseId:id,createdAt:now}});return {id,ops};
}
