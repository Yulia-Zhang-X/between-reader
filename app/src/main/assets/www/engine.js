/* Between normalized publication adapter, v1. No network dependencies. */
export const MAX_FILE=32*1024*1024, MAX_EXPANDED=96*1024*1024;
export const VERSION=1;
const fail=m=>{throw new Error(m)};
const clean=s=>s.replace(/\s+/g,' ').trim();
const xml=s=>{let d=new DOMParser().parseFromString(s,'application/xml');if(d.querySelector('parsererror'))fail('XML 文件损坏');return d};
const nodes=(d,n)=>[...d.getElementsByTagNameNS('*',n)];
const first=(d,n)=>nodes(d,n)[0];
export function decode(b,encoding='auto') {if(encoding!=='auto')return new TextDecoder(encoding,{fatal:true}).decode(b);if(b[0]===255&&b[1]===254)return new TextDecoder('utf-16le').decode(b);if(b[0]===254&&b[1]===255)return new TextDecoder('utf-16be').decode(b);try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{try{return new TextDecoder('gb18030',{fatal:true}).decode(b)}catch{fail('无法识别文本编码')}}}
const titleFrom=n=>n.replace(/\.[^.]+$/,'');
// Parse HTML in a template: detached content is inert, and resource URLs are never inserted into the live document.
function inertHTML(text){const t=document.createElement('template');t.innerHTML=text;return t.content}
const strip=d=>{d.querySelectorAll('script,style,iframe,object,embed,form,template,noscript,svg,math,link,meta,head,title').forEach(e=>e.remove());return d};
const blockTags='h1,h2,h3,h4,h5,h6,p,li,blockquote,pre,dt,dd';
function blocksFrom(d,elements=null){
 strip(d);const root=d.body||d.documentElement||d;
 let arr=[];
 for(const e of root.querySelectorAll(blockTags)){
  if(e.querySelector(blockTags))continue;
  const text=clean(e.textContent);
  if(!text)continue;
  elements?.push(e);
  arr.push({kind:/^h[1-6]$/i.test(e.localName)?'heading':'p',text});
 }
 if(!arr.length){let t=clean(root.textContent);if(t)arr=[{kind:'p',text:t}]}return arr}
function chapter(id,title,blocks){if(!blocks.length)return null;let start=0;const bs=blocks.map((b,i)=>{let a={...b,id:`p${i}`,start,end:start+b.text.length};start=a.end+1;return a});return {id,title,blocks:bs,text:bs.map(x=>x.text).join('\n'),length:start-1}}
function textChapters(text,md=false){const lines=text.replace(/\r\n?/g,'\n').split('\n');let out=[],bs=[],name='正文',buf=[];let flush=()=>{let t=clean(buf.join(' '));if(t)bs.push({kind:'p',text:t});buf=[]};let finish=()=>{flush();let c=chapter('ch'+out.length,name,bs);if(c)out.push(c);bs=[]};for(let line of lines){let t=line.trim();if(!t){flush();continue}if((md&&/^#{1,6}\s+/.test(t))||/^chapter\s+([\divxlc]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(t)){finish();name=t.replace(/^#+\s*/,'');bs.push({kind:'heading',text:name});continue}if(md)t=t.replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_`~]/g,'');buf.push(t)}finish();return out}
function pathSafe(path){if(path.includes('\\')||path.startsWith('/')||path.split('/').includes('..')||path.includes('\0'))fail('不安全的压缩包路径');return path}
function resolve(base,ref){let raw=ref.split('#')[0];try{raw=decodeURIComponent(raw)}catch{}if(/^[a-z]+:|^\/\//i.test(raw))fail('外部书籍资源不支持');let a=base.split('/');a.pop();for(let p of raw.split('/')){if(p==='..'){if(!a.length)fail('路径越界');a.pop()}else if(p&&p!=='.')a.push(p)}return pathSafe(a.join('/'))}
export async function unzip(bytes){let v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=p=>v.getUint16(p,true),u32=p=>v.getUint32(p,true);let e=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===bytes.length){e=i;break}if(e<0)fail('ZIP 目录损坏');let n=u16(e+10),p=u32(e+16),dirEnd=p+u32(e+12);if(n>4096||p>=e||dirEnd>e||u16(e+4)||u16(e+6))fail('ZIP 目录不受支持');let m=new Map(),total=0;for(let i=0;i<n;i++){if(p+46>dirEnd||u32(p)!==0x02014b50)fail('ZIP 条目损坏');let flags=u16(p+8),method=u16(p+10),compressed=u32(p+20),size=u32(p+24),nl=u16(p+28),xl=u16(p+30),cl=u16(p+32),local=u32(p+42);if(p+46+nl+xl+cl>dirEnd)fail('ZIP 目录越界');let name=pathSafe(decode(bytes.subarray(p+46,p+46+nl),'auto'));p+=46+nl+xl+cl;total+=size;if(flags&1)fail('不支持加密 ZIP / DRM');if(total>MAX_EXPANDED||size>32*1024*1024)fail('解压体积超限');if(m.has(name)||local+30>bytes.length||u32(local)!==0x04034b50)fail('ZIP 条目无效');let from=local+30+u16(local+26)+u16(local+28);if(from+compressed>bytes.length)fail('ZIP 数据越界');m.set(name,{method,size,from,compressed,crc:u32(p-(46+nl+xl+cl)+16)})}const findEntry=n=>{if(m.has(n))return n;const low=n.toLowerCase();for(const k of m.keys())if(k.toLowerCase()===low)return k;return null};return {names:()=>[...m.keys()],has:n=>Boolean(findEntry(n)),async get(n){let key=findEntry(n),x=key&&m.get(key);if(!x)fail('缺少 EPUB 资源：'+n);let out;if(x.size===0){out=new Uint8Array(0)}else{let src=bytes.subarray(x.from,x.from+x.compressed);if(x.method===0)out=src;else if(x.method===8){if(!globalThis.DecompressionStream)fail('请更新系统 WebView');let reader=new Blob([src]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),parts=[],len=0;try{while(true){let {done,value}=await reader.read();if(done)break;len+=value.length;if(len>x.size)fail('解压长度异常');parts.push(value)}}finally{await reader.cancel().catch(()=>{})}out=new Uint8Array(len);let pos=0;for(let a of parts){out.set(a,pos);pos+=a.length}}else fail('不支持的压缩方式')}if(out.length!==x.size||crc32(out)!==x.crc)fail('ZIP 数据校验失败');return out}}}
const zipCRC=Uint32Array.from({length:256},(_,c)=>{for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);return c>>>0});
function crc32(a){let c=0xffffffff;for(let b of a)c=(c>>>8)^zipCRC[(c^b)&255];return (c^0xffffffff)>>>0}
async function safeImage(z,path,media){if(!['image/jpeg','image/png','image/gif','image/webp'].includes(media))return null;const b=await z.get(path);if(b.length>3*1024*1024)return null;let ok=media==='image/png'?b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71:media==='image/jpeg'?b[0]===255&&b[1]===216:media==='image/gif'?String.fromCharCode(...b.slice(0,3))==='GIF':String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';if(!ok)return null;let out='';for(let i=0;i<b.length;i+=16384)out+=String.fromCharCode(...b.subarray(i,i+16384));return 'data:'+media+';base64,'+btoa(out)}
// Attach media alongside normalized text, leaving v1 offsets and IDs unchanged.
function epubExtras(doc,path,elements,bs,images,notes,refs){
 let index=0;
 for(const image of doc.querySelectorAll('img[src]')){
  if(!elements.length)break;
  while(index+1<elements.length&&(elements[index].compareDocumentPosition(image)&4)&&!elements[index].contains(image))index++;
  let src;
  try{src=resolve(path,image.getAttribute('src'))}catch{continue}
  if(!images.has(src))continue;
  (bs[index].images??=[]).push({src,media:images.get(src),alt:(image.getAttribute('alt')||'').slice(0,200)});
 }
 for(const e of doc.querySelectorAll('[id]')){
  if(!e.matches('aside,li,p,div,section'))continue;
  if(e.childElementCount>40)continue;
  const text=clean(e.textContent);
  if(text&&text.length<=3000)notes.set(path+'#'+e.id,text);
 }
 for(const [i,e] of elements.entries())for(const link of e.querySelectorAll('a[href]')){
  const href=link.getAttribute('href'),[base,id]=href.split('#');
  if(!id||!(link.getAttribute('epub:type')==='noteref'||link.closest('sup')||link.getAttribute('role')==='doc-noteref'||/^fn|^note/i.test(id)))continue;
  try{refs.push({notes:bs[i].notes??=[], label:clean(link.textContent).slice(0,35),key:(base?resolve(path,base):path)+'#'+decodeURIComponent(id)})}catch{}
 }
}
export async function loadIllustrations(file,article){
 const zip=await unzip(new Uint8Array(await file.arrayBuffer()));
 for(const img of article.querySelectorAll('img[data-src]')){
  if(!article.isConnected)return;
  try{
   const src=await safeImage(zip,img.dataset.src,img.dataset.media);
   if(src)img.src=src;
  }catch{img.alt=img.alt||'插图不可用'}
 }
}
async function epub(bytes){let z=await unzip(bytes);if(z.has('mimetype')&&decode(await z.get('mimetype')).replace(/^\uFEFF/,'').trim().toLowerCase()!=='application/epub+zip')fail('不是有效 EPUB');if(!z.has('META-INF/container.xml'))fail('不是有效 EPUB');if(z.has('META-INF/encryption.xml'))fail('本阶段不支持含加密资源的 EPUB');let c=xml(decode(await z.get('META-INF/container.xml'))),root=pathSafe(first(c,'rootfile')?.getAttribute('full-path')||'');let opf=xml(decode(await z.get(root))),map=new Map(nodes(opf,'item').map(e=>[e.getAttribute('id'),e]));const images=new Map(),notes=new Map(),refs=[];
 for(const item of map.values()){
  const type=item.getAttribute('media-type')||'';
  if(type.startsWith('image/'))try{images.set(resolve(root,item.getAttribute('href')||''),type)}catch{}
 }
 let chapters=[],tocLabels=new Map(),cover=null;let coverId=nodes(opf,'meta').find(e=>e.getAttribute('name')==='cover')?.getAttribute('content');let coverItem=[...map.values()].find(e=>(e.getAttribute('properties')||'').split(/\s+/).includes('cover-image'))||map.get(coverId);if(coverItem){try{cover=await safeImage(z,resolve(root,coverItem.getAttribute('href')||''),coverItem.getAttribute('media-type'))}catch{}}let nav=[...map.values()].find(e=>(e.getAttribute('properties')||'').split(/\s+/).includes('nav'));if(nav){try{let np=resolve(root,nav.getAttribute('href')||''),nd=inertHTML(decode(await z.get(np)));for(let a of nd.querySelectorAll('nav a[href]'))tocLabels.set(resolve(np,a.getAttribute('href')||''),clean(a.textContent))}catch{}}if(!tocLabels.size){
  const ncx=map.get(first(opf,'spine')?.getAttribute('toc'));
  if(ncx)try{
   const np=resolve(root,ncx.getAttribute('href')||''),nd=xml(decode(await z.get(np)));
   for(const point of nodes(nd,'navPoint')){
    const href=first(point,'content')?.getAttribute('src');
    if(!href)continue;
    const src=resolve(np,href),lbl=clean(first(point,'text')?.textContent||'');
    if(lbl&&!tocLabels.has(src))tocLabels.set(src,lbl);
   }
  }catch{}
 }
 for(let i of nodes(opf,'itemref')){if(i.getAttribute('linear')==='no')continue;let item=map.get(i.getAttribute('idref'));if(!item)fail('EPUB spine 无效');let path=resolve(root,item.getAttribute('href')||''),doc=inertHTML(decode(await z.get(path)));const elements=[],bs=blocksFrom(doc,elements);
 epubExtras(doc,path,elements,bs,images,notes,refs);
 let ch=chapter(path,tocLabels.get(path)||bs.find(b=>b.kind==='heading')?.text||`第 ${chapters.length+1} 章`,bs);if(ch)chapters.push(ch);if(chapters.length%15===0)await new Promise(r=>setTimeout(r,0))}
 for(const {notes:target,key,label} of refs){
  const text=notes.get(key);
  if(text)target.push({label,text});
 }
 return {title:first(opf,'title')?.textContent,author:first(opf,'creator')?.textContent,cover,chapters}}
function fb2(text){let doc=xml(text);if(doc.documentElement.localName!=='FictionBook')fail('不是有效 FB2');let info=first(doc,'title-info'),body=nodes(doc,'body').find(e=>!e.getAttribute('name'))||first(doc,'body');if(!body)fail('FB2 无正文');let secs=[...body.children].filter(e=>e.localName==='section');if(!secs.length)secs=[body];let chapters=secs.map((s,i)=>chapter('fb'+i,clean([...s.children].find(e=>e.localName==='title')?.textContent||`第 ${i+1} 章`),blocksFrom(s))).filter(Boolean);let a=info&&first(info,'author');return {title:info&&first(info,'book-title')?.textContent,author:a&&['first-name','middle-name','last-name'].map(n=>first(a,n)?.textContent||'').join(' ').trim(),chapters}}
export async function parsePublication(file,encoding='auto'){if(!file.size||file.size>MAX_FILE)fail('文件为空或超过 32MB 阶段限制');let bytes=new Uint8Array(await file.arrayBuffer()),ext=file.name.includes('.')?file.name.split('.').pop().toLowerCase():'',p;if(!ext){if(bytes[0]===80&&bytes[1]===75)ext='epub';else if(bytes.length>=68&&['BOOKMOBI','TEXtREAd'].includes(String.fromCharCode(...bytes.subarray(60,68))))ext='mobi';else{let head=new TextDecoder('utf-8',{fatal:false}).decode(bytes.subarray(0,512)).toLowerCase();ext=head.includes('<fictionbook')?'fb2':head.includes('<html')||head.includes('<!doctype html')?'html':'txt'}}if(ext==='epub'){if(bytes[0]!==80||bytes[1]!==75)fail('EPUB 文件头不正确');p=await epub(bytes)}else if(['txt','md','markdown','html','htm','fb2'].includes(ext)){if(bytes[0]===80&&bytes[1]===75||bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70)fail('文件扩展名与内容不符');let t=decode(bytes,encoding);if(t.includes('\0'))fail('文本包含非法空字符');if(ext==='fb2')p=fb2(t);else if(['html','htm'].includes(ext)){let d=inertHTML(t),title=d.querySelector('title')?.textContent,bs=blocksFrom(d),chapters=[],name=title||'正文',buf=[];for(let b of bs){if(b.kind==='heading'&&buf.length){chapters.push(chapter('html'+chapters.length,name,buf));buf=[]}if(b.kind==='heading')name=b.text;buf.push(b)}if(buf.length)chapters.push(chapter('html'+chapters.length,name,buf));p={title,chapters}}else p={chapters:textChapters(t,['md','markdown'].includes(ext))}}else if(['mobi','azw3','azw'].includes(ext)){p=await parseFoliate(file)}else fail('当前阶段不支持此格式（不含 PDF）');if(!p?.chapters?.length)fail('书籍无可阅读文本');let id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');return {id,title:clean(p.title||titleFrom(file.name)),author:clean(p.author||''),format:ext,filename:file.name,cover:p.cover||null,chapters:p.chapters,version:VERSION,added:Date.now(),lastRead:0,position:{chapterId:p.chapters[0].id,offset:0},preferences:{},bookmarks:[]}}
async function parseFoliate(file){let book;try{
 const {MOBI,isMOBI}=await import('./vendor/foliate-js/mobi.js');
 if(!await isMOBI(file))fail('文件头无效');
 // Only extract text. No external resources, fonts or links are loaded.
 book=await new MOBI({}).open(file);
 if(!book?.sections)fail('Foliate 未返回章节');let chapters=[];for(let [i,s] of book.sections.entries()){if(s.linear==='no'||!s.createDocument)continue;let d=await s.createDocument(),bs=blocksFrom(d),ch=chapter(String(s.id??i),bs.find(b=>b.kind==='heading')?.text||`第 ${i+1} 章`,bs);if(ch)chapters.push(ch)}let name=v=>typeof v==='string'?v: Array.isArray(v)?v.map(name).join(', '):v?.name?name(v.name):Object.values(v||{}).filter(x=>typeof x==='string')[0]||'';return {title:name(book.metadata?.title),author:name(book.metadata?.author),chapters}}catch(e){fail('MOBI/AZW3 引擎未就绪或文件不受支持：'+e.message)}finally{book?.destroy?.()}}
export function makeAnchor(book,ch,start,end){const t=ch.text;return {bookId:book.id,contentHash:book.id,chapterId:ch.id,textVersion:VERSION,start,end,exact:t.slice(start,end),prefix:t.slice(Math.max(0,start-32),start),suffix:t.slice(end,end+32)}}
export function resolveAnchor(book,ch,a){if(a.bookId!==book.id||a.chapterId!==ch.id||a.textVersion!==VERSION)return null;let t=ch.text;if(a.start>=0&&a.end>=a.start&&a.end<=t.length&&t.slice(a.start,a.end)===a.exact)return [a.start,a.end];if(!a.exact)return null;let hits=[],at=-1;while((at=t.indexOf(a.exact,at+1))!==-1){if(t.slice(Math.max(0,at-a.prefix.length),at)===a.prefix&&t.slice(at+a.exact.length,at+a.exact.length+a.suffix.length)===a.suffix)hits.push(at)}return hits.length===1?[hits[0],hits[0]+a.exact.length]:null}
const wordSegmenter=globalThis.Intl?.Segmenter?new Intl.Segmenter('en',{granularity:'word'}):null;
export function tokenize(text){if(wordSegmenter){const out=[];for(const s of wordSegmenter.segment(text))if(s.isWordLike)out.push({text:s.segment,start:s.index,end:s.index+s.segment.length});return out}return [...text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}]+)*/gu)].map(m=>({text:m[0],start:m.index,end:m.index+m[0].length}))}
