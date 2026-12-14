import {tokenize} from './engine.js';
import {LEVELS,levelFor} from './assistance.js';
import {normalizeLemma,practiceStats} from './learning.js';
// All offsets refer to immutable chapter.text, never displayed text or ruby annotations.
const insightsSentenceSegmenter=globalThis.Intl?.Segmenter?new Intl.Segmenter('en',{granularity:'sentence'}):null;
export function speechSegments(ch,max=900){const out=[];for(const b of ch.blocks){const parts=insightsSentenceSegmenter?[...insightsSentenceSegmenter.segment(b.text)].map(s=>[s.index,s.segment]):[...b.text.matchAll(/[^.!?]+[.!?]*/g)].map(s=>[s.index,s[0]]);for(const [i,t] of parts){let a=0;while(a<t.length){let z=Math.min(t.length,a+max);if(z<t.length){let k=t.lastIndexOf(' ',z);if(k>a)z=k;else if(/[\uD800-\uDBFF]/.test(t[z-1]))z--}let raw=t.slice(a,z),lead=raw.length-raw.trimStart().length,txt=raw.trim();if(txt&&/\p{L}/u.test(txt)){let start=b.start+i+a+lead;out.push({start,end:start+txt.length,text:txt})}a=z}}}return out}
export function segmentIndex(list,offset){let i=list.findIndex(s=>s.end>offset);return i<0?Math.max(0,list.length-1):i}
const english=t=>/^[A-Za-z]+(?:['’-][A-Za-z]+)*$/.test(t);
export function analyzeBook(book, data, lex, settings, chapterId=null, limit=100000){const counts={confirmed:0,estimated:0,learn:0,deferred:0,unknown:0,excluded:0},levels=Object.fromEntries(LEVELS.map(l=>[l,0])),candidates=new Map();let n=0,truncated=false;const sense=new Map(data.senses.map(s=>[s.id,s]));const exact=new Map();for(const e of data.examples){let a=e.anchor,s=sense.get(e.senseId);if(a?.bookId!==book.id||s?.kind!=='word')continue;let k=`${a.chapterId}:${a.start}:${a.end}`,old=exact.get(k);exact.set(k,old===undefined?s.status:old===s.status?old:null)}const target=LEVELS.indexOf(settings.level);outer:for(const ch of book.chapters){if(chapterId&&ch.id!==chapterId)continue;for(const b of ch.blocks){if(b.kind!=='p'){counts.excluded+=tokenize(b.text).length;continue}for(const t of tokenize(b.text)){if(n>=limit){truncated=true;break outer}if(!english(t.text)){counts.excluded++;continue}const start=b.start+t.start,end=b.start+t.end,w=normalizeLemma(t.text),state=exact.get(`${ch.id}:${start}:${end}`),level=levelFor(w,lex),li=LEVELS.indexOf(level);if(!state&&/^[A-Z]/.test(t.text)&&t.start>0&&/[a-z]$/.test(b.text.slice(0,t.start).trim())){counts.excluded++;continue}n++;if(li>=0)levels[level]++;let category=state==='KNOWN'?'confirmed':state==='IGNORED'||state==='DEFERRED'?'deferred':state==='LEARNING'||state==='UNKNOWN'?'learn':li<0?'unknown':li<=target?'estimated':li<=target+1?'learn':'deferred';counts[category]++;if(category==='learn'&&li>=0&&li<=target+1){let entry=candidates.get(w)||{word:w,level,count:0,chapterId:ch.id,start,end};entry.count++;candidates.set(w,entry)}}}}return {n,counts,levels,truncated,coverage:n?(counts.confirmed+counts.estimated)/n:null,classified:n?1-counts.unknown/n:null,previews:[...candidates.values()].filter(x=>x.count>=2).sort((a,b)=>b.count-a.count||a.word.localeCompare(b.word)).slice(0,8)}}
export function localDay(ms){let d=new Date(ms);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
export function mergeRanges(ranges){const out=[];for(const r of ranges.filter(x=>Number.isInteger(x[0])&&Number.isInteger(x[1])&&x[1]>x[0]).sort((a,b)=>a[0]-b[0])){let p=out.at(-1);if(p&&r[0]<=p[1])p[1]=Math.max(p[1],r[1]);else out.push([...r])}return out}
export const readingSpeed=(words,readMs)=>readMs>=6000&&words>0?Math.round(words/(readMs/60000)):null;
export function summarizeActivity(records,data,days=7,now=Date.now()){let start=new Date(now);start.setHours(0,0,0,0);start.setDate(start.getDate()-days+1);const selected=records.filter(r=>r.day>=localDay(+start)&&r.day<=localDay(now));let readMs=0,listenMs=0,words=0,lookups=0,translations=0,modeMs={};const daily=new Map(),seen=new Map(),daySeen=new Map();for(const r of selected){readMs+=r.readMs||0;listenMs+=r.listenMs||0;lookups+=r.lookups||0;translations+=r.translations||0;for(const [k,v] of Object.entries(r.modes||{}))modeMs[k]=(modeMs[k]||0)+v;let d=daily.get(r.day)||{day:r.day,readMs:0,listenMs:0,lookups:0};d.readMs+=r.readMs||0;d.listenMs+=r.listenMs||0;d.lookups+=r.lookups||0;daily.set(r.day,d);for(const [chapter,rs] of Object.entries(r.ranges||{})){let key=JSON.stringify([r.bookId,chapter]);seen.set(key,[...(seen.get(key)||[]),...rs]);let dkey=r.day+':'+key;daySeen.set(dkey,[...(daySeen.get(dkey)||[]),...rs])}}for(const rs of seen.values())for(const [a,b] of mergeRanges(rs))words+=b-a;const dayWords=new Map();for(const [dkey,rs] of daySeen.entries()){let day=dkey.slice(0,10),n=0;for(const [a,b] of mergeRanges(rs))n+=b-a;dayWords.set(day,(dayWords.get(day)||0)+n)}const logs=data.reviewLogs.filter(l=>!l.undone&&l.at>=+start&&l.at<=now),ratings=logs.length,again=logs.filter(l=>l.rating===1).length;let out=[];for(let i=0;i<days;i++){let d=new Date(start);d.setDate(d.getDate()+i);let k=localDay(+d),row=daily.get(k)||{day:k,readMs:0,listenMs:0,lookups:0},w=dayWords.get(k)||0;out.push({...row,words:w,lookupRate:w?row.lookups*1000/w:null,readingSpeed:readingSpeed(w,row.readMs)})}return {readMs,listenMs,words,lookups,translations,modeMs,ratings,again,reviewed:new Set(logs.map(l=>l.cardId)).size,lookupRate:words?lookups*1000/words:null,readingSpeed:readingSpeed(words,readMs),daily:out}}
function bookProgress(b){if(b.completed)return 100;let ix=(b.chapters||[]).findIndex(c=>c.id===b.position?.chapterId),all=(b.chapters||[]).reduce((n,c)=>n+c.length,0),at=(b.chapters||[]).slice(0,Math.max(ix,0)).reduce((n,c)=>n+c.length,0)+(b.position?.offset||0);return Math.min(100,Math.max(0,Math.round(at/Math.max(1,all)*100)))}
export function learningOverview(records,data,books=[],now=Date.now()){
 const todayDay=localDay(now),today=summarizeActivity(records,data,1,now),week=summarizeActivity(records,data,7,now),month=summarizeActivity(records,data,30,now);
 const senses=data.senses||[],logs=(data.reviewLogs||[]).filter(l=>!l.undone),cards=new Map((data.reviewCards||[]).map(c=>[c.id,c])),stats=practiceStats({senses,reviewLogs:logs,wordProgress:data.wordProgress||[]});
 const newWordsToday=senses.filter(s=>s.createdAt&&localDay(s.createdAt)===todayDay).length;
 // Streak across reading, listening, lookups, reviews, or saved words.
 const active=new Set();
 const heatMap=new Map();
 const bump=(day,patch)=>{const cur=heatMap.get(day)||{readMs:0,listenMs:0,reviews:0,lookups:0};cur.readMs+=patch.readMs||0;cur.listenMs+=patch.listenMs||0;cur.reviews+=patch.reviews||0;cur.lookups+=patch.lookups||0;heatMap.set(day,cur)};
 const allSeen=new Map();let allReadMs=0,allListenMs=0,allLookups=0;
 for(const r of records){
  allReadMs+=r.readMs||0;allListenMs+=r.listenMs||0;allLookups+=r.lookups||0;
  if(r.readMs>0||r.listenMs>0||r.lookups>0){active.add(r.day);bump(r.day,r)}
  for(const [ch,rs] of Object.entries(r.ranges||{})){const key=JSON.stringify([r.bookId,ch]);allSeen.set(key,[...(allSeen.get(key)||[]),...rs])}
 }
 for(const l of logs){const d=localDay(l.at);active.add(d);bump(d,{reviews:1})}
 for(const s of senses)if(s.createdAt)active.add(localDay(s.createdAt));
 for(const p of data.wordProgress||[])if(p.at)active.add(localDay(p.at));
 let allWords=0;for(const rs of allSeen.values())for(const [a,b] of mergeRanges(rs))allWords+=b-a;
 let streak=0,cur=new Date(now);cur.setHours(0,0,0,0);
 if(!active.has(todayDay))cur.setDate(cur.getDate()-1);
 while(active.has(localDay(+cur))){streak++;cur.setDate(cur.getDate()-1)}
 // Annual heatmap (364 days = 52 weeks, aligned through today).
 const heatmap=[];let start=new Date(now);start.setHours(0,0,0,0);start.setDate(start.getDate()-363);
 for(let i=0;i<364;i++){
  const d=new Date(start);d.setDate(d.getDate()+i);const day=localDay(+d),h=heatMap.get(day)||{readMs:0,listenMs:0,reviews:0,lookups:0};
  const score=(h.readMs+h.listenMs)/60000+h.reviews*0.8;
  const level=score<=0?0:score<5?1:score<15?2:score<30?3:4;
  heatmap.push({day,readMs:h.readMs,listenMs:h.listenMs,reviews:h.reviews,level});
 }
 // Estimated mastered vocabulary + cumulative growth curve.
 const knownLemmas=new Set(),masteredLemmas=new Set(),allLemmas=new Set();
 const isMastered=s=>s.status==='KNOWN'||(s.status==='LEARNING'&&((cards.get(s.id)?.stability||0)>=7||(stats.get(s.id)?.successes||0)>=2));
 for(const s of senses){
  if(s.kind!=='word')continue;const w=normalizeLemma(s.lemma);allLemmas.add(w);
  if(s.status==='KNOWN')knownLemmas.add(w);
  if(isMastered(s))masteredLemmas.add(w);
 }
 const sortedSenses=[...senses].filter(s=>s.kind==='word'&&s.createdAt).sort((a,b)=>a.createdAt-b.createdAt);
 const curveMap=new Map(),cumSaved=new Set(),cumMastered=new Set();
 for(const s of sortedSenses){
  const day=localDay(s.createdAt),w=normalizeLemma(s.lemma);
  cumSaved.add(w);if(isMastered(s))cumMastered.add(w);
  curveMap.set(day,{day,saved:cumSaved.size,mastered:cumMastered.size});
 }
 const curve=[...curveMap.values()].slice(-14);
 // Book outcomes.
 const exBook=new Map();
 for(const e of data.examples||[]){if(!e.anchor?.bookId)continue;const set=exBook.get(e.anchor.bookId)||new Set();set.add(e.senseId);exBook.set(e.anchor.bookId,set)}
 const bookOutcomes=books.map(b=>{
  const recs=records.filter(r=>r.bookId===b.id),bSeen=new Map();let bRead=0,bListen=0,bLook=0;
  for(const r of recs){bRead+=r.readMs||0;bListen+=r.listenMs||0;bLook+=r.lookups||0;for(const [ch,rs] of Object.entries(r.ranges||{}))bSeen.set(ch,[...(bSeen.get(ch)||[]),...rs])}
  let bWords=0;for(const rs of bSeen.values())for(const [a,c] of mergeRanges(rs))bWords+=c-a;
  const pct=bookProgress(b);
  return {id:b.id,title:b.title,completed:Boolean(b.completed||pct===100),progressPct:pct,readMs:bRead,listenMs:bListen,words:bWords,speed:readingSpeed(bWords,bRead),lookups:bLook,savedWords:(exBook.get(b.id)||new Set()).size,savedSentences:(data.favorites||[]).filter(f=>f.kind==='sentence'&&f.anchor?.bookId===b.id).length,marks:(data.marks||[]).filter(m=>m.anchor?.bookId===b.id).length};
 });
 const trends={lookupRates:month.daily.filter(d=>d.words>0),speeds:month.daily.filter(d=>d.readingSpeed!==null)};
 return {today:{...today,newWords:newWordsToday},streak,week,month,totals:{allWords,allReadMs,allListenMs,allSpeed:readingSpeed(allWords,allReadMs),allLookups,allLookupRate:allWords?allLookups*1000/allWords:null,knownCount:knownLemmas.size,estimatedMastered:masteredLemmas.size,totalSenses:allLemmas.size,finishedBooks:bookOutcomes.filter(x=>x.completed).length},heatmap,curve,trends,bookOutcomes};
}
