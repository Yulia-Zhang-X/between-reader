"""Run in ordinary Chromium with localhost navigation enabled. Real IndexedDB only, no memory fallback."""
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
import json,os,sys
R=Path(__file__).resolve().parents[1];WWW=R/'app/src/main/assets/www';O=R/'tests/m89_persistent';O.mkdir(exist_ok=True);results=[]
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(WWW)));Thread(target=server.serve_forever,daemon=True).start();url=f'http://127.0.0.1:{server.server_port}/'
def check(n,c,d=''):
 results.append({'name':n,'pass':bool(c),'detail':str(d)});print(n,c,d,flush=True)
 if not c:raise AssertionError(n)
try:
 with sync_playwright() as p:
  opts={'headless':True,'args':['--no-sandbox']};path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium')
  if Path(path).exists():opts['executable_path']=path
  b=p.chromium.launch(**opts);ctx=b.new_context();pg=ctx.new_page()
  # Serve a blank same-origin document to seed an actual v4 database before loading production v6.
  pg.route(url+'seed.html',lambda r:r.fulfill(status=200,content_type='text/html',body='<html></html>'));pg.goto(url+'seed.html',timeout=8000)
  pg.evaluate('''async()=>{await new Promise((resolve,reject)=>{let r=indexedDB.open('between-m01',4);r.onupgradeneeded=()=>{let db=r.result;for(let n of ['books','files','settings','senses','examples','favorites','marks','history','aiCache','occurrences','translations','reviewCards','reviewLogs','reviewSessions','assistHints','activityDays'])db.createObjectStore(n,['files','settings'].includes(n)?undefined:{keyPath:'id'})};r.onsuccess=()=>{let db=r.result,t=db.transaction(['settings','senses'],'readwrite');t.objectStore('settings').put({size:23},'prefs');t.objectStore('senses').put({id:'migrated',kind:'word',lemma:'sample',glossZh:'样本',status:'KNOWN'});t.oncomplete=()=>{db.close();resolve()};t.onabort=reject};r.onerror=reject})}''')
  pg.goto(url,timeout=8000);pg.wait_for_selector('#sample');check('v4 to v6 migration preserves data',pg.evaluate("async()=>{let {store}=await import('./storage.js');return (await store.pref()).size===23&&(await store.records('senses'))[0].id==='migrated'&&(await store.records('wordProgress')).length===0}"))
  pg.locator('#files').set_input_files(str(R/'fixtures/test.epub'));pg.locator('.book').wait_for();check('real IndexedDB original EPUB persisted',pg.evaluate("async()=>{let {store}=await import('./storage.js');let s=await store.snapshot();return s.books.length===1&&s.files[0][1] instanceof Blob&&s.files[0][1].size>0}"))
  pg.reload();pg.locator('.book').wait_for();check('reload uses persistent database',pg.locator('.book').count()==1)
  check('write failure aborts full replacement including checkpoint',pg.evaluate("""async()=>{let {store}=await import('./storage.js');let old=await store.snapshot(),failed=false;let corrupt={...old,books:[{bad:'missing keyPath'}]};try{await store.replaceSnapshot(corrupt)}catch{failed=true}let after=await store.snapshot();return failed&&after.books[0].id===old.books[0].id&&after.files.length===1&&await store.checkpoint()===null}"""))
  check('atomic checkpoint and rollback',pg.evaluate("""async()=>{let {store}=await import('./storage.js');let old=await store.snapshot();await store.replaceSnapshot({...old,books:[],files:[]});let empty=await store.all();let checkpoint=await store.checkpoint();await store.rollbackSnapshot();let restored=await store.snapshot();return !empty.length&&!!checkpoint&&restored.books[0].id===old.books[0].id&&restored.files.length===1}"""))
  pg.reload();pg.locator('.book').wait_for();check('restored data survives reload',pg.locator('.book').count()==1);b.close()
except Exception as e:
 results.append({'name':'persistent execution','pass':False,'detail':repr(e)});print(repr(e),flush=True)
finally:server.shutdown();(O/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
sys.exit(0 if all(r['pass'] for r in results) else 1)
