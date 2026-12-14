from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
from xml.sax.saxutils import escape
p=Path(__file__).resolve().parents[1]/'fixtures'; p.mkdir(exist_ok=True)
sample=(p.parent/'app/src/main/assets/www/sample.txt').read_text()
(p/'The Quiet Hours.txt').write_text(sample)
(p/'test.md').write_text('# The morning\n\nA **quiet** morning. She hesitated.\n\n# The evening\n\nThe sky was clear.')
(p/'test.html').write_text('<html><head><title>Test HTML</title></head><body><h1>First chapter</h1><p>A quiet morning.</p><script>window.__bookRan=1</script><img src="https://example.com/evil" onerror="window.__bookRan=2"><h1>Second chapter</h1><p>She hesitated.</p></body></html>')
(p/'test.fb2').write_text('<?xml version="1.0" encoding="UTF-8"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><author><first-name>Test</first-name><last-name>Author</last-name></author><book-title>Test FB2</book-title></title-info></description><body><section><title><p>First</p></title><p>A quiet morning.</p></section><section><title><p>Second</p></title><p>She hesitated.</p></section></body></FictionBook>')
(p/'bad.epub').write_text('broken file')
(p/'gb18030.txt').write_bytes('Chapter 1\n\n这是编码测试。 She hesitated.'.encode('gb18030'))
alice="Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, ‘and what is the use of a book,’ thought Alice ‘without pictures or conversations?’"
(p/'alice_excerpt.txt').write_text(alice)
for name,encrypted in [('test.epub',False),('encrypted.epub',True)]:
 with ZipFile(p/name,'w') as z:
  z.writestr('mimetype','application/epub+zip',compress_type=ZIP_STORED)
  z.writestr('META-INF/container.xml','<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',compress_type=ZIP_DEFLATED)
  z.writestr('OEBPS/content.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:test:between</dc:identifier><dc:title>Between EPUB Test</dc:title><dc:creator>Between Test</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-13T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',compress_type=ZIP_DEFLATED)
  z.writestr('OEBPS/nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><nav><ol><li><a href="a.xhtml">A small beginning</a></li><li><a href="b.xhtml">Second chapter</a></li></ol></nav></body></html>',compress_type=ZIP_DEFLATED)
  for ch,body in [('a','<h1>A small beginning</h1>'+''.join('<p>'+escape(s)+'</p>' for s in sample.split('\n\n')[1:5])*9),('b','<h1>Second chapter</h1><p>'+escape(alice)+'</p><p>She hesitated.</p>')]:z.writestr('OEBPS/'+ch+'.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter</title></head><body>'+body+'</body></html>',compress_type=ZIP_DEFLATED)
  if encrypted:z.writestr('META-INF/encryption.xml','<encryption/>')
with ZipFile(p/'unsafe.epub','w') as z:z.writestr('../outside.txt','bad')
