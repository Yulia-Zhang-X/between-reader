"""M10/M11 browser checks. Run tools/build_preview.py first. Speech callbacks are simulated."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as tools:
    browser = tools.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'), headless=True)
    page = browser.new_page(viewport={'width': 360, 'height': 780})
    page.set_default_timeout(4500)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.set_content((root / 'Between_M09_preview.html').read_text(encoding='utf-8'))
    page.wait_for_selector('#sample')
    page.evaluate("""() => {
      window.speech = [];
      const set = window.setTimeout;
      window.setTimeout = (fn, ms, ...args) => {
        if (ms === 900000) window.expireSleep = fn;
        return set(fn, ms, ...args);
      };
      Object.defineProperty(window,'speechSynthesis',{value:{
        getVoices:()=>['en-US','zh-CN'].map(lang=>({lang,localService:true})),
        cancel(){}, speak(u){speech.push(u); u.onstart?.()}
      }});
      window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
    }""")
    page.locator('#files').set_input_files({'name':'Practice.txt','mimeType':'text/plain',
        'buffer': b'Chapter 1\n\nThe morning is beautiful. The sun is shining. Birds sing.'})
    page.click('[data-open]')
    page.wait_for_selector('#reader')
    page.click('#focusReader')
    assert not page.is_visible('#tool-listen')
    page.locator('[data-word]').filter(has_text='morning').first.click()
    assert page.is_visible('#quickSave') and page.evaluate("speech.at(-1).text==='morning'")
    assert page.locator('dialog').bounding_box()['height'] > 100
    page.mouse.click(3, 5)
    page.wait_for_selector('dialog', state='hidden')
    page.evaluate("document.querySelector('#focusReader').click()")
    page.click('#tool-listen')

    def check(expr):
        page.wait_for_function('()=>{const p=BetweenM67.player;return '+expr+'}')
        print('PASS', expr)

    def settings(mode, count='1', gap='0', sleep='0'):
        page.click('#listenSettings')
        for key, value in [('training',mode),('sentenceCount',count),('sentenceGap',gap),('sleepMinutes',sleep)]:
            page.select_option('#'+key,value)
        page.click('#listenSave')
        page.wait_for_selector('dialog', state='hidden')

    def end():
        page.evaluate("speech.at(-1).onend()")

    page.click('#listenJump')
    page.locator('[data-word]').filter(has_text='morning').first.click()
    check("p.spoken==='The morning is beautiful.'")
    page.click('#listenA')
    page.click('#listenNext')
    page.click('#listenB')
    check('p.index===p.begin && p.end===p.begin+1')
    end()
    check('p.index===p.end')
    end()
    check('p.index===p.begin')
    page.click('#listenB')
    settings('normal','2','1')
    end()
    check("p.round===2 && p.state==='playing'")
    end()
    check("p.state==='waiting'")
    page.click('#listenPlay')
    page.wait_for_timeout(1100)
    check("p.state==='paused'")
    page.click('#listenPlay')
    settings('shadow')
    end()
    check("p.state==='waiting'")
    check("p.phase==='replay'")
    settings('blind')
    assert not page.is_visible('#article')
    page.click('#listenReveal')
    assert page.is_visible('#article')
    page.evaluate("""() => {
      const p=BetweenM67.player,s=p.segments[p.index];
      BetweenM23.data.translations.push({anchor:BetweenDebug.makeAnchor(s.start,s.end),translation:'早晨很美。'});
    }""")
    settings('dual')
    end()
    check("p.phase==='zh' && speech.at(-1).lang==='zh-CN'")
    end()
    check("p.phase==='replay' && speech.at(-1).lang==='en-US'")
    page.click('#listenClose')
    page.click('#resumeListening')
    check("p.spoken==='The morning is beautiful.'")
    settings('normal',sleep='15')
    page.evaluate('expireSleep()')
    check('p===null')
    assert not errors, errors
    browser.close()
