"""Exercise collection lookup, multi-scenario review, M16 auto/incremental backup, CSV/Anki export, and progress recovery."""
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
    page = browser.new_page(viewport={'width': 360, 'height': 780}, accept_downloads=True)
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.route('https://mock-ai.example/**', lambda route: None)

    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.wait_for_selector('#sample')
    page.evaluate("""() => {
      const fetchOriginal = window.fetch.bind(window);
      window.fetch = async (url, opts) => {
        if (!String(url).startsWith('https://')) return fetchOriginal(url, opts);
        const body = JSON.parse(opts.body), input = JSON.parse(body.messages[1].content);
        let r;
        if (input.glossZh && input.word) r = {scenarios: [
          {scene: '日常对话', sentence: 'He was reluctant to leave early.', translation: '他不情愿提前离开。', target: 'reluctant'},
          {scene: '职场沟通', sentence: 'Clients felt reluctant about the price.', translation: '客户对价格心存犹豫。', target: 'reluctant'},
          {scene: '新闻阅读', sentence: 'Many remained reluctant to comment.', translation: '许多人仍不愿置评。', target: 'reluctant'}
        ]};
        else if (input.word) r = {lemma: input.word, pos: 'adj.', ipa: '/rɪˈlʌktənt/', glossZh: '不情愿的，勉强的', senseDescription: 'unwilling', scenarios: [
          {scene: '故事叙述', sentence: 'She gave a reluctant smile.', translation: '她勉强笑了笑。', target: 'reluctant'}
        ]};
        else r = {ok: true};
        return new Response(JSON.stringify({choices: [{message: {content: JSON.stringify(r)}}], usage: {total_tokens: 90}}), {status: 200});
      };
    }""")

    # Configure AI
    page.click('[data-tab=profile]')
    page.click('#openAIConfig')
    page.fill('#aiBase', 'https://mock-ai.example')
    page.fill('#aiModel', 'mock-model')
    page.fill('#aiKey', 'k')
    page.check('#aiConsent')
    page.click('#saveAi')
    page.wait_for_selector('dialog', state='hidden')

    # 1. Collection direct word lookup + save to favorites (no book open!)
    page.click('[data-tab=bookmark]')
    page.fill('#collectionLookupInput', 'reluctant')
    page.click('#collectionLookupBtn')
    page.wait_for_selector('#standaloneSave')
    page.click('#standaloneAiBtn')
    page.wait_for_function("() => document.querySelector('#standaloneGloss')?.value.includes('不情愿')")
    page.click('#standaloneSave')
    page.wait_for_selector('dialog', state='hidden')
    assert 'reluctant' in page.locator('#collectionList').inner_text()

    # 2. Multi-scenario generation & switching in flashcard review (cloze & context)
    page.click('[data-tab=review]')
    page.click('[data-rmode=cloze]')
    page.click('#startReview')
    page.wait_for_selector('#genCardScenes')
    page.click('#genCardScenes')
    page.wait_for_selector('#switchScene')
    first_cloze = page.locator('.flash-context').inner_text()
    assert '________' in first_cloze
    page.click('#switchScene')
    second_cloze = page.locator('.flash-context').inner_text()
    assert '________' in second_cloze and second_cloze != first_cloze
    page.fill('#clozeAnswer', 'reluctant')
    page.click('#flipCard')
    page.wait_for_selector('.spelling-result.correct')
    page.click('[data-rating="3"]')
    page.click('[data-tab=library]')

    # 3. Import book & verify reading progress crash recovery
    page.locator('#files').set_input_files({'name': 'LongTest.txt', 'mimeType': 'text/plain',
        'buffer': b'Chapter 1\n\nFirst chapter text.\n\nChapter 2\n\nSecond chapter destination text.'})
    page.click('[data-open]')
    page.wait_for_selector('#reader')
    page.click('#back')
    page.evaluate("""async () => {
      const {store} = await import('./storage.js');
      const books = await store.all(), b = books[0];
      localStorage.setItem('between:pos:' + b.id, JSON.stringify({chapterId: b.chapters[1].id, offset: 5, at: Date.now() + 5000}));
    }""")
    page.click('[data-open]')
    page.wait_for_selector('#reader')
    assert '2/2' in page.locator('#position').inner_text()
    page.click('#back')

    # 4. M16: Auto backup (keep max 5), full vs incremental ZIP, CSV/Anki exports
    page.click('[data-tab=profile]')
    page.click('#backupSettings')
    page.wait_for_selector('#autoBackupNow')
    for _ in range(6):
        page.click('#autoBackupNow')
        page.wait_for_timeout(40)
    assert page.locator('[data-autorestore]').count() == 5

    with page.expect_download() as dl_full:
        page.click('#backupExport')
    full_bytes = Path(dl_full.value.path()).read_bytes()
    with page.expect_download() as dl_inc:
        page.click('#backupIncremental')
    inc_bytes = Path(dl_inc.value.path()).read_bytes()
    assert len(inc_bytes) < len(full_bytes)

    with page.expect_download() as dl_csv:
        page.click('#exportCsv')
    csv_text = Path(dl_csv.value.path()).read_text(encoding='utf-8-sig')
    assert 'reluctant' in csv_text

    with page.expect_download() as dl_anki:
        page.click('#exportAnki')
    anki_text = Path(dl_anki.value.path()).read_text(encoding='utf-8')
    assert '#separator:tab' in anki_text and 'reluctant' in anki_text

    # Restore incremental ZIP
    page.locator('#backupFile').set_input_files({'name': 'inc.zip', 'mimeType': 'application/zip', 'buffer': inc_bytes})
    page.wait_for_selector('#restoreConsent')
    assert '增量备份' in page.locator('dialog').inner_text()
    page.check('#restoreConsent')
    page.click('#restoreConfirm')
    page.wait_for_selector('#backupUndo')
    assert not errors, errors
    print('PASS collection lookup, multi-scenario review, auto/incremental backup, CSV/Anki export, and progress recovery')
    browser.close()
server.shutdown()
