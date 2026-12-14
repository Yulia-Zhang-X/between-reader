import assert from 'node:assert/strict';
import {FSRS_VERSION,FSRS_WEIGHTS,DAY,memory5,nextReview,reviewQueue,exactCloze,dayKey} from '../app/src/main/assets/www/fsrs.js';
import {ASSIST_DEFAULT,BUILTIN_LEXICON,parseLevelList,levelFor,decideHint,validateHints} from '../app/src/main/assets/www/assistance.js';
import {ADVANCED_LEXICON} from '../app/src/main/assets/www/advanced-levels.js';
import {writeFileSync} from 'node:fs';
let results=[];const check=(name,f)=>{try{f();results.push({name,pass:true});console.log('PASS',name)}catch(e){results.push({name,pass:false,detail:String(e)});console.error('FAIL',name,e.message)}};const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);let now=Date.UTC(2026,11,13,10);let fresh={id:'1'};
check('19 published weights and exact initial S values',()=>{assert.equal(FSRS_WEIGHTS.length,19);[.40255,1.18385,3.173,15.69105].forEach((v,i)=>near(memory5(fresh,i+1,now).stability,v))});
check('initial difficulty and retention interval',()=>{let x=nextReview(fresh,3,now);near(x.difficulty,5.282434422319005);assert.equal(x.due-now,3*DAY);assert.equal(x.version,FSRS_VERSION)});
check('learning steps and easy',()=>{assert.equal(nextReview(fresh,1,now).due-now,60000);assert.equal(nextReview(fresh,2,now).due-now,600000);assert.equal(nextReview(fresh,4,now).due-now,16*DAY)});
check('same-day S update',()=>{let a=nextReview(fresh,1,now),b=memory5(a,3,now+60000);near(b.stability,.40255*Math.exp(.51655*.6621));assert.equal(b.elapsedDays,0)});
check('later successful review increases S and tracks time',()=>{let c=nextReview(fresh,3,now);let r=memory5(c,3,c.due);assert.ok(r.stability>c.stability);assert.equal(r.elapsedDays,3);near(r.retrievability,Math.pow(1+19*3/(81*3.173),-.5))});
check('lapse memory cap and relearning',()=>{let c=nextReview(fresh,4,now),r=nextReview(c,1,c.due);assert.ok(r.stability<c.stability);assert.equal(r.state,'relearning');assert.equal(r.lapses,1);assert.equal(r.due-c.due,60000)});
check('retention increases frequency',()=>{assert.ok(nextReview(fresh,4,now,.95).due<nextReview(fresh,4,now,.85).due)});
check('reject invalid or backward timestamps',()=>{assert.throws(()=>memory5(fresh,0,now));assert.throws(()=>memory5(nextReview(fresh,3,now),3,now-1));assert.throws(()=>nextReview(fresh,3,now,.99))});
let data={senses:[{id:'a',status:'LEARNING'},{id:'b',status:'LEARNING'},{id:'c',status:'DEFERRED'},{id:'d',status:'KNOWN'},{id:'e',status:'LEARNING'}],favorites:['a','b','c','d','e'].map((id,i)=>({id,kind:'word',senseId:id,createdAt:i})),examples:[{senseId:'a',anchor:{bookId:'X'}},{senseId:'e',anchor:{bookId:'Y'}}],reviewCards:[{id:'b',due:now-1000}],reviewLogs:[]};
check('due first and new limit, known/deferred excluded from new',()=>{let q=reviewQueue(data,{newLimit:1},now);assert.deepEqual(q.due,['b']);assert.deepEqual(q.fresh,['a'])});
check('daily new limit counts active logs only and undo frees quota',()=>{let log={cardId:'x',at:now,before:null};data.reviewLogs=[log];assert.deepEqual(reviewQueue(data,{newLimit:1},now).fresh,[]);log.undone=true;assert.deepEqual(reviewQueue(data,{newLimit:1},now).fresh,['a']);data.reviewLogs=[]});
check('filter by source, exclude deleted favorites',()=>{assert.deepEqual(reviewQueue(data,{newLimit:5},now,'Y').fresh,['e']);let d={...data,favorites:data.favorites.filter(f=>f.id!=='b')};assert.deepEqual(reviewQueue(d,{newLimit:5},now).due,[])});
check('single cloze exact position, not all repeated words',()=>{assert.equal(exactCloze({anchor:{start:104,end:108,exact:'word'},context:{start:100,sentence:'the word word'}}),'the ________ word')});
check('discontinuous cloze preserves gap and rejects bad offset',()=>{let ex={anchor:{start:0,end:17,exact:'took it for granted'},context:{start:0,sentence:'took it for granted',phraseRanges:[{start:0,end:4,text:'took'},{start:8,end:19,text:'for granted'}]}};assert.equal(exactCloze(ex),'________ it ________');ex.context.phraseRanges[1].end=50;assert.equal(exactCloze(ex),null)});
check('real advanced data checksums',()=>{let h=s=>{let a=2166136261;for(let c of s)a=Math.imul(a^c.charCodeAt(0),16777619);return (a>>>0).toString(16)};for(let [l,n,hash] of [['C1',925,'f8ceb18'],['C2',889,'f89677be']]){let a=Object.keys(ADVANCED_LEXICON).filter(w=>ADVANCED_LEXICON[w]===l);assert.equal(a.length,n);assert.equal(h(a.join('|')),hash)}assert.equal(ADVANCED_LEXICON.house,undefined)});
check('CSV, CEFR-J headers, slash variants, lowest grade',()=>{let a=parseLevelList('headword,pos,CEFR,notes\ncharge,verb,A2,"x,y"\ncharge,noun,C1,\nacknowledgment/acknowledgement,noun,B1,');assert.equal(a.charge,'A2');assert.equal(a.acknowledgement,'B1');assert.throws(()=>parseLevelList('word,level\nbad,Z9'));assert.equal(parseLevelList('word\tlevel\nbook\tA1').book,'A1')});
check('inflection conservative and missing grade unknown',()=>{assert.equal(levelFor('hesitated',BUILTIN_LEXICON),'B1');assert.equal(levelFor('absolutelyunknownword',BUILTIN_LEXICON),null)});
check('learning state overrides level; deferred explicit; unknown not C2',()=>{const f=(level,state,mode='smart',proper=false)=>decideHint({word:'word',level,state,settings:{...ASSIST_DEFAULT,mode},proper});assert.ok(f('C1'));assert.ok(!f('B2'));assert.ok(!f('C2','KNOWN'));assert.ok(!f('C2','LEARNING'));assert.ok(!f('C2','IGNORED'));assert.ok(f(null,'DEFERRED'));assert.ok(!f(null));assert.ok(!f('C2',null,'plain'));assert.ok(!f('C1',null,'light'));assert.ok(!f('C2',null,'smart',true))});
check('batch hints require valid ID, surface, Chinese and confidence',()=>{let input={items:[{id:'0',target:{text:'bank'}},{id:'1',target:{text:'word'}}]};let r=validateHints({hints:[{id:'0',surface:'bank',confidence:'high',glossZh:'河岸'},{id:'0',surface:'bank',confidence:'high',glossZh:'错误重复'},{id:'1',surface:'other',confidence:'high',glossZh:'错误'},{id:'99',surface:'bank',confidence:'high',glossZh:'错误'}]},input);assert.equal(r.hints.length,1);assert.equal(r.hints[0].glossZh,'河岸')});
check('FSRS-5 reference vectors from ts-fsrs 4.7.1 next_state',()=>{
 const card={version:FSRS_VERSION,reps:1,lastReview:0,stability:3.173,difficulty:5.28};
 const difficulty=[6.79529577,6.03292024,5.27054471,4.50816917];
 for(const [days,values] of [[0,[1.58976351,2.66481668,4.46685806,7.48750228]],[1,[0.92064891,3.79742259,5.87028981,11.23735707]],[10,[1.47183703,7.97238821,23.90469855,65.15663233]]]){
  values.forEach((s,i)=>{const r=memory5(card,i+1,days*DAY);near(r.difficulty,difficulty[i]);assert.ok(Math.abs(s-r.stability)<0.000002)});
 }
});
check('a second Again in learning is not a lapse',()=>{
 const first=nextReview(fresh,1,now),second=nextReview(first,1,first.due);
 assert.equal(second.state,'learning');assert.equal(second.lapses,0);
});
check('CEFR-J and irregular forms',()=>{
 assert.equal(BUILTIN_LEXICON.remarkable,'B1');assert.equal(BUILTIN_LEXICON.exceptional,'B2');
 assert.equal(levelFor('took',BUILTIN_LEXICON),BUILTIN_LEXICON.take);
});
writeFileSync(new URL('./m45_domain_results.json',import.meta.url),JSON.stringify(results,null,2));if(results.some(r=>!r.pass))process.exit(1)
