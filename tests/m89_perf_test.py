import os
"""Synthetic multi-chapter browser smoke benchmark; not an Android performance acceptance test."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from time import perf_counter
import json
R=Path(__file__).resolve().parents[1];O=R/'tests/m89';results={}
# ~0.4 MB total, one chapter rendered at a time; no PDF or full-fidelity layout claims.
text='\n\n'.join(f'Chapter {i}\n\n'+('\n\n'.join(f'The reader opened another page. This is a sample paragraph with a unique marker {i}-{j}.' for j in range(100))) for i in range(1,51));raw=text.encode();results['bytes']=len(raw);results['chapters']=50;results['synthetic']=True
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox']);pg=b.new_page(viewport={'width':390,'height':844});pg.set_default_timeout(15000);pg.set_content((R/'Between_M09_preview.html').read_text());pg.wait_for_selector('#sample');results['temporary_storage']=pg.evaluate('BetweenPreview.temporary');t=perf_counter();pg.locator('#files').set_input_files({'name':'Synthetic chapters.txt','mimeType':'text/plain','buffer':raw});pg.locator('.book').wait_for();results['import_wall_ms']=round((perf_counter()-t)*1000);t=perf_counter();pg.locator('.book [data-open]').click();pg.locator('#article [data-word]').first.wait_for();pg.wait_for_function("()=>document.querySelector('#position').textContent.includes('%')");results['first_render_wall_ms']=round((perf_counter()-t)*1000);results['rendered_word_nodes']=pg.locator('#article [data-word]').count();results['actual_chapters']=pg.evaluate('BetweenDebug.book.chapters.length');pg.locator('#tool-search').click();t=perf_counter();pg.locator('#find').fill('unique marker 50-99');pg.locator('[data-result]').first.wait_for();results['full_text_search_wall_ms']=round((perf_counter()-t)*1000);pg.locator('[data-result]').first.click();pg.wait_for_function("()=>BetweenDebug.chapter.title==='Chapter 50'");results['last_chapter_jump']=True;results['viewport_overflow']=pg.evaluate('document.documentElement.scrollWidth>innerWidth');b.close()
(O/'performance.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));print(json.dumps(results,ensure_ascii=False))
