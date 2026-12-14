import os
from pathlib import Path
from playwright.sync_api import sync_playwright
import io,zipfile,json,hashlib,sys
R=Path(__file__).resolve().parents[1];O=R/'tests/m89';O.mkdir(exist_ok=True);results=[];errors=[]
def check(n,c,d=''):
 results.append({'name':n,'pass':bool(c),'detail':str(d)});print(n,c,d,flush=True)
 if not c:raise AssertionError(n)
def rewrite(raw,change):
 with zipfile.ZipFile(io.BytesIO(raw)) as z: files={n:z.read(n) for n in z.namelist()}
 change(files);out=io.BytesIO()
 with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_STORED) as z:
  for n,b in files.items():z.writestr(n,b)
 return out.getvalue()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox']);pg=b.new_page(viewport={'width':390,'height':844},accept_downloads=True);pg.set_default_timeout(6000);pg.on('pageerror',lambda e:errors.append(str(e)))
 def wait(text):pg.locator('dialog').get_by_text(text,exact=False).first.wait_for()
 def profile():pg.locator('[data-tab=profile]').click()
 def shelf():pg.locator('[data-tab=library]').click()
 def backup():pg.locator('#backupSettings').click();pg.locator('#backupExport').wait_for()
 def importbook(name,data):pg.locator('#files').set_input_files({'name':name,'mimeType':'text/plain','buffer':data});pg.locator('.hero').wait_for();pg.wait_for_timeout(400)
 def upload(raw):pg.locator('#backupFile').set_input_files({'name':'test.zip','mimeType':'application/zip','buffer':raw})
 def close():pg.locator('dialog .close').click()
 def download():
  with pg.expect_download() as dl:pg.locator('#backupExport').click()
  raw=Path(dl.value.path()).read_bytes();pg.wait_for_timeout(350);return raw
 try:
  pg.set_content((R/'Between_M09_preview.html').read_text());pg.wait_for_selector('#sample');check('preview starts',True,pg.evaluate('BetweenPreview.temporary'))
  importbook('Original.txt',b'Chapter 1\n\nShe reads an interesting book. The sunlight filled the room.');pg.locator('[data-open]').first.click();pg.locator('#article').wait_for();pg.wait_for_timeout(350);pg.locator('#mark').click();pg.locator('#tool-type').click();pg.locator('[data-pref=size]').fill('24');pg.locator('#apply').click();pg.wait_for_timeout(350);pg.locator('#back').click();profile();backup();pg.screenshot(path=str(O/'backup.png'));check('backup summary actual book','1 本书' in pg.locator('dialog').inner_text())
  raw=download();check('download ZIP valid',zipfile.is_zipfile(io.BytesIO(raw)))
  with zipfile.ZipFile(io.BytesIO(raw)) as z:
   m=json.loads(z.read('manifest.json'));s=json.loads(z.read('state.json'));check('manifest SHA256 matches all entries',all(hashlib.sha256(z.read(e['path'])).hexdigest()==e['sha256'] and len(z.read(e['path']))==e['size'] for e in m['files']));check('original and reading bookmark/settings preserved',len(s['books'])==1 and len(s['books'][0]['bookmarks'])==1 and s['books'][0]['preferences']['size']==24);check('no AI settings or caches in portable archive',not any(k in ['aiConfig','aiUsage','apiKey'] for k,v in s['settings']) and 'aiCache' not in s['records'] and 'assistHints' not in s['records'])
  close();shelf();importbook('Second.txt',b'Another beautiful story.');profile();backup();check('two books before restore','2 本书' in pg.locator('dialog').inner_text())
  upload(b'bad zip data');wait('拒绝恢复');check('invalid archive leaves existing books','2 本书' in pg.locator('dialog').inner_text())
  bad=rewrite(raw,lambda f:f.__setitem__('state.json',f['state.json']+b' '));upload(bad);wait('拒绝恢复');check('SHA mismatch rejected','2 本书' in pg.locator('dialog').inner_text())
  bad=rewrite(raw,lambda f:f.__setitem__('../escape.txt',b'evil'));upload(bad);wait('拒绝恢复');check('path traversal rejected','2 本书' in pg.locator('dialog').inner_text())
  def future(f):
   m=json.loads(f['manifest.json']);m['schemaVersion']=999;f['manifest.json']=json.dumps(m).encode()
  upload(rewrite(raw,future));wait('拒绝恢复');check('future schema rejected','2 本书' in pg.locator('dialog').inner_text())
  def invalid(f):
   s=json.loads(f['state.json']);s['books'][0]['preferences']['family']='invalid';f['state.json']=json.dumps(s).encode();m=json.loads(f['manifest.json']);e=next(e for e in m['files'] if e['path']=='state.json');e['size']=len(f['state.json']);e['sha256']=hashlib.sha256(f['state.json']).hexdigest();f['manifest.json']=json.dumps(m).encode()
  upload(rewrite(raw,invalid));wait('拒绝恢复');check('invalid preferences with valid checksum rejected','2 本书' in pg.locator('dialog').inner_text())
  upload(raw);pg.locator('#restoreConsent').wait_for();check('preview requires explicit consent',pg.locator('#restoreConfirm').is_disabled());pg.screenshot(path=str(O/'restore.png'));pg.locator('#backupBack').click();pg.locator('#backupExport').wait_for();check('cancel preview preserves current data','2 本书' in pg.locator('dialog').inner_text())
  upload(raw);pg.locator('#restoreConsent').check();pg.locator('#restoreConfirm').click();pg.locator('#backupUndo').wait_for();check('valid restore replaces archive and checkpoint exists','1 本书' in pg.locator('dialog').inner_text() and pg.locator('#backupUndo').is_enabled());pg.screenshot(path=str(O/'restored.png'));close();shelf();pg.locator('[data-open]').first.click();pg.locator('#article').wait_for();pg.wait_for_timeout(400);check('restored original and preferences render','She reads' in pg.locator('#article').inner_text() and pg.locator('#reader').evaluate("e=>e.style.getPropertyValue('--size')")=='24px');pg.locator('#back').click();profile();backup();pg.locator('#backupUndo').click();pg.locator('#undoConfirm').click();pg.locator('#backupExport').wait_for();check('undo restores two previous books','2 本书' in pg.locator('dialog').inner_text());pg.locator('#backupClear').click();pg.locator('#clearConfirm').click();pg.locator('#backupUndo').wait_for();check('clear checkpoint leaves data intact',pg.locator('#backupUndo').is_disabled() and '2 本书' in pg.locator('dialog').inner_text());close()
  pg.locator('#privacySettings').click();pg.locator('#budgetLimit').fill('1');pg.locator('#budgetSave').click();pg.locator('#privacySettings').click();check('budget limit stored',pg.locator('#budgetLimit').input_value()=='1');pg.screenshot(path=str(O/'privacy.png'));close();pg.locator('#openAIConfig').click();pg.locator('#aiBase').fill('https://api.example.com');pg.locator('#aiModel').fill('test-model');pg.locator('#aiKey').fill('TEST_SECRET_NOT_REAL');pg.locator('#aiConsent').check();pg.evaluate('''()=>{window.aiCalls=0;window.fetch=async()=>{aiCalls++;return new Response(JSON.stringify({choices:[{message:{content:'{"ok":true}'}}],usage:{total_tokens:17}}),{status:200})}}''');pg.locator('#testAi').click();pg.wait_for_function("document.querySelector('#aiStatus').textContent.includes('连接测试通过')");pg.locator('#testAi').click();pg.wait_for_function("document.querySelector('#aiStatus').textContent.includes('每日 AI 请求上限')");check('daily budget actually blocks second request',pg.evaluate('aiCalls')==1);close();pg.locator('#privacySettings').click();check('actual request and token count displayed','1 次' in pg.locator('dialog').inner_text() and '17' in pg.locator('dialog').inner_text())
  pg.locator('#budgetLimit').fill('2');pg.locator('#tokenLimit').fill('17');pg.locator('#budgetSave').click()
  pg.locator('#openAIConfig').click();pg.locator('#aiConsent').check();pg.locator('#testAi').click()
  pg.wait_for_function("document.querySelector('#aiStatus').textContent.includes('每日 Token 上限')")
  check('reported token cap prevents another request',pg.evaluate('aiCalls')==1);close();backup()
  data=download();with_zip=zipfile.ZipFile(io.BytesIO(data));check('secret never in any exported entry',all(b'TEST_SECRET_NOT_REAL' not in with_zip.read(n) for n in with_zip.namelist()));close();pg.locator('#privacySettings').click();pg.locator('#cacheClear').click();pg.locator('#cacheConfirm').click();pg.locator('#budgetSave').wait_for();check('cache cleanup still shows usage and budget','17' in pg.locator('dialog').inner_text());check('no horizontal overflow',pg.evaluate('document.documentElement.scrollWidth<=innerWidth'));check('no uncaught page errors',not errors,errors)
 except Exception as e:
  results.append({'name':'execution','pass':False,'detail':repr(e)});print(repr(e),flush=True);pg.screenshot(path=str(O/'failure.png'))
 finally:b.close()
(O/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));sys.exit(0 if all(x['pass'] for x in results) else 1)
