from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from functools import partial
root=Path(__file__).resolve().parents[1]/'app/src/main/assets/www'
print('Between preview: http://localhost:8765/',flush=True)
ThreadingHTTPServer(('127.0.0.1',8765),partial(SimpleHTTPRequestHandler,directory=str(root))).serve_forever()
