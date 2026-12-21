"""Takes WhatsApp's messages on the internet and keeps them until the Pi collects them. Runs on a small public server, never at home.

It needs nothing but Python, and something in front that speaks HTTPS with a real certificate (Caddy: "whatsapp.example.com { reverse_proxy 127.0.0.1:8088 }").
Its settings are in a file that only it can read: {"key": what the Pi says, "verify": what you type at Meta, "secret": the app secret from Meta}
Start:  python3 whatsapp-relay.py SETTINGS DATABASE [PORT]

The sound never comes here. Meta sends only its number, and the Pi fetches the sound from Meta itself.
"""
import hashlib
import hmac
import json
import sqlite3
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

LARGEST, WEEK = 3_000_000, 7 * 24 * 3600         # Meta sends at most 3 MB, and keeps a sound for 7 days


def same(a, b):
    return hmac.compare_digest(str(a or '').encode(), b.encode())


def server(settings, path, port=8088, wait=30):
    def db():
        d = sqlite3.connect(path, isolation_level=None, timeout=10)
        d.execute('CREATE TABLE IF NOT EXISTS events (n INTEGER PRIMARY KEY AUTOINCREMENT, at REAL NOT NULL, body TEXT NOT NULL)')
        return d

    class Relay(BaseHTTPRequestHandler):
        timeout = 60

        def answer(self, status, body=b'', kind='text/plain'):
            self.send_response(status)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            parts = urlsplit(self.path)
            ask = {k: v[0] for k, v in parse_qs(parts.query).items()}
            if parts.path == '/hook' and ask.get('hub.mode') == 'subscribe' and same(ask.get('hub.verify_token'), settings['verify']):
                return self.answer(200, ask.get('hub.challenge', '').encode())
            if parts.path != '/new' or not same(self.headers.get('Authorization'), f'Bearer {settings["key"]}'):
                return self.answer(403)
            after = int(ask['after']) if ask.get('after', '').isdigit() else 0
            d, until = db(), time.time() + wait
            while not (rows := d.execute('SELECT n, body FROM events WHERE n > ? ORDER BY n LIMIT 50', (after,)).fetchall()) and time.time() < until:
                time.sleep(.5)
            d.close()
            self.answer(200, json.dumps({'events': [json.loads(body) for _, body in rows], 'last': rows[-1][0] if rows else after}).encode(), 'application/json')

        def do_POST(self):
            size = self.headers.get('Content-Length', '')
            if self.path != '/hook' or not size.isdigit() or int(size) > LARGEST:
                return self.answer(403)
            body = self.rfile.read(int(size))
            if not same(self.headers.get('X-Hub-Signature-256'), 'sha256=' + hmac.new(settings['secret'].encode(), body, hashlib.sha256).hexdigest()):
                return self.answer(403)
            d = db()
            d.execute('DELETE FROM events WHERE at < ?', (time.time() - WEEK,))
            d.execute('INSERT INTO events (at, body) VALUES (?, ?)', (time.time(), json.dumps(json.loads(body))))
            d.close()
            self.answer(200)

        def log_message(self, *_):
            pass                                # would write numbers and keys into a log
    return ThreadingHTTPServer(('127.0.0.1', port), Relay)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    with open(sys.argv[1]) as f:
        mine = json.load(f)
    if any(len(mine.get(k, '')) < 16 for k in ('key', 'verify', 'secret')):
        sys.exit('key, verify and secret need at least 16 characters each')
    server(mine, sys.argv[2], *map(int, sys.argv[3:4])).serve_forever()
