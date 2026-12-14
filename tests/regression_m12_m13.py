"""Exercise smart hints, growth and spelling in an isolated browser database."""
import os
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

assets = Path(__file__).resolve().parents[1] / 'app/src/main/assets/www'
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(assets)))
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as tool:
    browser = tool.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), headless=True)
    page = browser.new_page(viewport={'width': 360, 'height': 780})
    page.set_default_timeout(6000)
    def wait_until(condition):
        for _ in range(60):
            if page.evaluate(condition):
                return
            page.wait_for_timeout(100)
        raise AssertionError((condition,errors))

    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.add_init_script("""window.spoken=[];
      window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>[{lang:'en-US',localService:true}],cancel(){},
        speak(u){spoken.push(u.text);setTimeout(()=>u.onend?.(),10)}
      }});""")
    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.wait_for_selector('#sample')
    page.locator('#files').set_input_files({'name':'Study.txt','mimeType':'text/plain',
        'buffer':b'Chapter 1\n\nOne ephemeral day. An ephemeral feeling. Another ephemeral day.'})
    page.click('[data-open]')
    page.wait_for_selector('#reader')
    page.select_option('#assistLevelQuick','A1')
    words = page.locator('[data-word]').filter(has_text='ephemeral')
    wait_until("BetweenM23.data.wordProgress.filter(p=>p.form==='ephemeral').length===3")
    assert words.evaluate_all("words=>words.map(w=>w.closest('ruby').dataset.stage)")==['full','light','hidden']
    words.last.click()
    wait_until("BetweenM23.data.wordProgress.some(p=>p.lookups===1)")
    assert words.last.evaluate("w=>w.closest('ruby').dataset.stage")== 'full'
    page.click('#quickGrowth')
    assert page.locator('.growth-metrics b').all_text_contents()[:3]==['3','1','1']
    page.click('dialog .close')
    words.first.click()
    page.click('#quickSave')
    page.click('#confirmSense')
    page.wait_for_selector('dialog', state='hidden')
    page.click('#back')
    page.click('[data-tab=review]')
    page.click('[data-rmode=translate]')
    page.evaluate('spoken.length=0')
    page.click('#startFreeStudy')
    assert not page.locator('.flash-word').count() and page.evaluate('spoken.length')==0
    for i in range(2):
        page.fill('#clozeAnswer','error')
        page.press('#clozeAnswer','Enter')
        page.wait_for_selector('.spelling-result.incorrect')
        if not i:
            page.click('#freeNext')
    page.click('#freeExit')
    assert page.is_enabled('#difficultStudy')
    page.reload()
    page.click('[data-tab=review]')
    page.click('#difficultStudy')
    assert page.evaluate("spoken.at(-1)==='ephemeral'") and not page.locator('.flash-word').count()
    for i in range(2):
        page.fill('#clozeAnswer','  EPHEMERAL ')
        page.click('#flipFree')
        page.wait_for_selector('.spelling-result.correct')
        if not i:
            page.click('#freeNext')
    page.click('#freeExit')
    assert page.is_disabled('#difficultStudy')
    assert page.evaluate('BetweenM23.data.reviewLogs.length===0 && BetweenM23.data.reviewCards.length===0')
    page.click('[data-rmode=dictation]')
    page.click('#startReview')
    page.fill('#clozeAnswer','ephemeral')
    page.click('#flipCard')
    page.click('[data-rating="3"]')
    wait_until('BetweenM23.data.reviewLogs[0]?.spelling===true')
    page.click('[data-tab=bookmark]')
    page.click('[data-growth]')
    assert page.locator('.growth-metrics b').all_text_contents()==['3','2','1','1','5','2']
    assert page.evaluate("""async()=>{
      const {store}=await import('./storage.js'),{buildBackup,readBackup}=await import('./backup.js');
      const before=await store.snapshot(), restored=await readBackup(await buildBackup(before));
      return JSON.stringify(before.wordProgress)===JSON.stringify(restored.rows.wordProgress);
    }""")
    assert not errors, errors
    print('PASS smart hints, growth, word drills, difficult practice, FSRS isolation, persistence and backup')
    browser.close()
server.shutdown()
