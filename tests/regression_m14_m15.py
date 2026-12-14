"""Exercise M14 (AI follow-up, chapter report, cost preflight, model routing) and M15 (overview, xx 词/min speed, heatmap, trends, book outcomes)."""
import json, os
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
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.route('https://mock-ai.example/**', lambda route: None)

    page.goto(f'http://127.0.0.1:{server.server_port}/')
    page.wait_for_selector('#sample')
    page.evaluate("""() => {
      window.aiCalls = [];
      const fetchOriginal = window.fetch.bind(window);
      window.fetch = async (url, opts) => {
        if (!String(url).startsWith('https://')) return fetchOriginal(url, opts);
        const body = JSON.parse(opts.body);
        const input = JSON.parse(body.messages[1].content);
        window.aiCalls.push({model: body.model, input});
        let r;
        if (input.test) r = {ok: true};
        else if (input.question) r = {answer: '这是过去完成时，表示动作发生在过去的动作之前。', keyPoint: 'had + 过去分词', simpleEnglish: 'It happened before that moment.'};
        else if (input.text && input.title) r = {
          summary: '本章描写主人公在清晨做出重要决定。',
          vocab: [{word: 'reluctant', pos: 'adj.', glossZh: '不情愿的', note: '常见心理描写'}],
          idioms: [{expression: 'in vain', glossZh: '徒劳无功', example: 'She tried in vain.'}],
          longSentences: [{sentence: 'Though she had hesitated all night, she opened the letter at dawn.', analysis: 'Though 引导让步状语从句', translation: '尽管犹豫了一整夜，她在黎明时打开了信。'}],
          quotes: [{sentence: 'She opened the letter at dawn.', translation: '她在黎明时打开了信。', reason: '简洁有力'}],
          questions: [
            {question: 'When did she open the letter?', options: ['At night', 'At dawn', 'At noon', 'In winter'], answerIndex: 1, explanation: '原文明确提到 at dawn。'},
            {question: 'How did she feel?', options: ['Reluctant', 'Joyful', 'Angry', 'Sleepy'], answerIndex: 0, explanation: '开头说明 she was reluctant。'},
            {question: 'Was her effort successful?', options: ['Yes', 'No', 'Unknown', 'Always'], answerIndex: 1, explanation: 'She tried in vain 说明没有成功。'}
          ]
        };
        else r = {translation: '模拟段落译文。'};
        return new Response(JSON.stringify({choices: [{message: {content: JSON.stringify(r)}}], usage: {total_tokens: 120, prompt_tokens: 80, completion_tokens: 40}}), {status: 200});
      };
    }""")

    # Configure per-feature models
    page.click('[data-tab=profile]')
    page.click('#openAIConfig')
    page.fill('#aiBase', 'https://mock-ai.example')
    page.fill('#aiModel', 'base-model')
    page.locator('dialog details summary').click()
    page.fill('#aiModelLookup', 'fast-model')
    page.fill('#aiModelTranslate', 'trans-model')
    page.fill('#aiModelReport', 'smart-model')
    page.fill('#aiKey', 'test-secret')
    page.check('#aiConsent')
    page.click('#saveAi')
    page.wait_for_selector('dialog', state='hidden')

    # Import sample book
    page.click('[data-tab=library]')
    page.locator('#files').set_input_files({'name': 'Dawn.txt', 'mimeType': 'text/plain',
        'buffer': b'Chapter 1\n\nShe was reluctant and tried in vain. Though she had hesitated all night, she opened the letter at dawn.\n\nA new day began.'})
    page.click('[data-open]')
    page.wait_for_selector('#reader')

    # M14: AI follow-up with paragraph context & model routing
    page.locator('[data-word]').filter(has_text='hesitated').first.click()
    page.click('#quickDetails')
    page.click('#doFollowup')
    page.wait_for_selector('.followup-presets button')
    assert '已自动携带当前段落上下文' in page.locator('dialog').inner_text()
    page.click('[data-fpreset="0"]')
    page.wait_for_selector('.followup-a')
    assert '过去完成时' in page.locator('#followupThread').inner_text()
    assert page.evaluate("aiCalls.at(-1).model === 'fast-model'")
    # Follow-up second question carries prior Q&A history
    page.click('[data-fpreset="1"]')
    page.locator('#followupThread .followup-a').nth(1).wait_for()
    assert page.evaluate("aiCalls.at(-1).input.history?.length === 1")
    page.click('dialog .close')
    # Reopen and repeat first question -> hits cache (0 extra AI calls)
    before_calls = page.evaluate('aiCalls.filter(c=>c.input.question).length')
    page.locator('[data-word]').filter(has_text='hesitated').first.click()
    page.click('#quickDetails')
    page.click('#doFollowup')
    page.click('[data-fpreset="0"]')
    page.wait_for_selector('.followup-a')
    assert '已缓存' in page.locator('#followupThread').inner_text()
    assert page.evaluate('aiCalls.filter(c=>c.input.question).length') == before_calls
    page.click('dialog .close')

    # M14: Chapter report pre-flight estimate, quiz & cache
    page.click('#chapterReport')
    page.wait_for_selector('#genReport')
    assert 'smart-model' in page.locator('dialog').inner_text() and '预计消耗' in page.locator('dialog').inner_text()
    page.click('#genReport')
    page.wait_for_selector('.quiz-card')
    assert page.evaluate("aiCalls.at(-1).model === 'smart-model'")
    page.click('[data-quiz="0:1"]')
    assert '已答 1/3 · 正确 1 题' in page.locator('#quizScore').inner_text()
    page.click('dialog .close')
    # Reopen hits cache without extra AI call
    calls_before_report = page.evaluate('aiCalls.length')
    page.click('#chapterReport')
    page.wait_for_selector('.quiz-card')
    assert '已命中缓存' in page.locator('dialog').inner_text()
    assert page.evaluate('aiCalls.length') == calls_before_report
    page.click('dialog .close')

    # M14: Batch preflight cost estimate before chapter AI hints run
    page.select_option('#assistLevelQuick', 'A1')
    page.wait_for_selector('#assistGenAi')
    page.click('#assistGenAi')
    page.wait_for_selector('#confirmBatchGo')
    assert '预估消耗' in page.locator('dialog').inner_text() and 'trans-model' in page.locator('dialog').inner_text()
    page.click('#confirmBatchCancel')

    # M15 + Reading speed xx 词/min: seed 2 days of activityDays & check shelf overview + report
    page.evaluate("""async () => {
      const {localDay} = await import('./insights.js');
      const bookId = BetweenM23.data.senses, id = (await import('./storage.js')).store;
      const books = await id.all();
      const b = books[0];
      const now = Date.now(), d0 = localDay(now), d1 = localDay(now - 86400000);
      await BetweenM23.data;
      await id.batch([
        {table: 'activityDays', value: {id: d0 + ':' + b.id, day: d0, bookId: b.id, readMs: 60000, listenMs: 12000, lookups: 1, translations: 0, ranges: {[b.chapters[0].id]: [[0, 150]]}, modes: {smart: 60000}}},
        {table: 'activityDays', value: {id: d1 + ':' + b.id, day: d1, bookId: b.id, readMs: 60000, listenMs: 0, lookups: 2, translations: 0, ranges: {[b.chapters[0].id]: [[150, 270]]}, modes: {smart: 60000}}}
      ]);
    }""")
    page.reload()
    page.wait_for_selector('#shelfOverview')
    overview_text = page.locator('#shelfOverview').inner_text()
    assert '今天也在进步' in overview_text and '150 词/min' in overview_text and '连续学习 2 天' in overview_text

    # Open M15 Learning Report from shelf overview card
    page.click('#openStatsCard')
    page.wait_for_selector('#statsSpeed')
    assert '135 词/min' in page.locator('#statsSpeed').inner_text()
    assert page.locator('#statsHeatmap button').count() == 364
    page.locator('#statsHeatmap button').last.click()
    assert '阅读 1.0 分钟' in page.locator('#heatmapDetail').inner_text()
    assert page.locator('.spark-svg').count() >= 2
    assert '135 词/min' in page.locator('dialog').inner_text()
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not errors, errors
    print('PASS M14 follow-up/report/cost/models + M15 overview/xx 词/min/heatmap/trends/book outcomes')
    browser.close()
server.shutdown()
