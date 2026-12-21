"""WhatsApp voice messages through Meta's official Cloud API, as real voice messages.
Documents: https://developers.facebook.com/docs/whatsapp/cloud-api/messages/audio-messages

The house has one WhatsApp number of its own. Meta delivers what arrives there only to an address on the internet:
system/whatsapp-relay.py takes it there, and the Pi collects it. Everything here waits for the network: call it from a thread.
Like WeChat, a message can only be sent within 24 hours after the person wrote.

As a command line tool:  python3 whatsapp.py setup | listen | send NUMBER SOUND      (SETTINGS=file for another place than /etc/credstore)
"""
import json
import os
import secrets
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from wechat import Closed, SignedOut

META = 'https://graph.facebook.com/v27.0'
TRUSTED = ('.facebook.com', '.fbsbx.com', '.fbcdn.net')      # the token goes nowhere else
LARGEST = 20_000_000
NEEDED = {'token': 'Access token of the system user', 'number_id': 'Phone number ID', 'number': 'The phone number, digits only with country code',
          'relay': 'Address of the relay, https://…', 'key': 'Key of the relay'}


def place():
    """systemd hands the service its own copy of the file in /etc/credstore."""
    return Path(os.environ.get('SETTINGS') or Path(os.environ.get('CREDENTIALS_DIRECTORY', '/etc/credstore')) / 'homecore.whatsapp')


def settings():
    """None until somebody ran setup."""
    try:
        s = json.loads(place().read_text())
    except (OSError, ValueError):
        return None
    return s if all(s.get(k) for k in NEEDED) else None


def proxy():
    """Meta may only be reachable through the proxy. chats.py replaces this."""
    return os.environ.get('https_proxy')


def call(url, token, data=None, kind='application/json', timeout=30):
    headers = {'Authorization': f'Bearer {token}'} | ({'Content-Type': kind} if data is not None else {})
    through = proxy()
    web = urllib.request.build_opener(urllib.request.ProxyHandler({'https': through} if through else {}))
    try:
        with web.open(urllib.request.Request(url, data, headers), timeout=timeout) as answer:
            return answer.read(LARGEST)
    except urllib.error.HTTPError as e:
        try:
            code = json.loads(e.read(10_000))['error']['code']
        except (ValueError, KeyError, TypeError):
            code = e.code
        if code == 131047:
            raise Closed
        if code == 190:
            raise SignedOut
        raise OSError(f'WhatsApp answered {code}')


def updates(s, after):
    """Waits up to 30 seconds. What came in since the number `after`, and the number to go on with."""
    answer = json.loads(call(f'{s["relay"].rstrip("/")}/new?after={after}', s['key'], timeout=45))
    values = [c['value'] for e in answer['events'] for entry in e.get('entry', []) for c in entry.get('changes', []) if c.get('field') == 'messages']
    return [m for v in values if v.get('metadata', {}).get('phone_number_id') == s['number_id'] for m in v.get('messages', [])], answer['last']


def sender(message):
    """The phone number, or an ID for people who hide it."""
    return message.get('from') or message.get('from_user_id')


def text(message):
    return message.get('text', {}).get('body', '') if message.get('type') == 'text' else ''


def fetch(s, message):
    """The sound of a voice message and how many seconds it has."""
    place = json.loads(call(f'{META}/{urllib.parse.quote(message["audio"]["id"], safe="")}', s['token']))['url']
    parts = urllib.parse.urlsplit(place)
    if parts.scheme != 'https' or not (parts.hostname or '').endswith(TRUSTED):
        raise ValueError('WhatsApp named a server that is not its own')
    sound = call(place, s['token'], timeout=60)
    last = sound.rfind(b'OggS')
    return sound, int.from_bytes(sound[last + 6:last + 14], 'little') / 48000 if last >= 0 else 0


def send_sound(s, to, sound):
    """sound: Ogg with Opus, one channel. Up to 512 KB it plays by itself in the chat, that is about 2.5 minutes."""
    line = secrets.token_hex(16)
    part = lambda name, more='': f'--{line}\r\nContent-Disposition: form-data; name="{name}"{more}\r\n'.encode()
    form = (part('messaging_product') + b'\r\nwhatsapp\r\n' + part('type') + b'\r\naudio/ogg\r\n'
            + part('file', '; filename="voice.ogg"\r\nContent-Type: audio/ogg; codecs=opus') + b'\r\n' + sound + f'\r\n--{line}--\r\n'.encode())
    id = json.loads(call(f'{META}/{s["number_id"]}/media', s['token'], form, f'multipart/form-data; boundary={line}', 60))['id']
    body = {'messaging_product': 'whatsapp', 'recipient_type': 'individual', 'to' if to.isdigit() else 'recipient': to, 'type': 'audio', 'audio': {'id': id, 'voice': True}}
    call(f'{META}/{s["number_id"]}/messages', s['token'], json.dumps(body).encode())


def ogg(sound):
    return subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-c:a', 'libopus', '-b:a', '24k', '-application', 'voip', '-f', 'ogg', 'pipe:1'],
                          input=sound, capture_output=True, check=True, timeout=120).stdout


def main(do, *more):
    if do == 'setup':
        from getpass import getpass
        new = {name: (getpass if name in ('token', 'key') else input)(f'{question}: ').strip() for name, question in NEEDED.items()}
        place().parent.mkdir(mode=0o700, exist_ok=True)
        place().unlink(missing_ok=True)
        place().touch(0o600)
        place().write_text(json.dumps(new))
        return print('Saved. Now: sudo systemctl restart homecore-api')
    s = settings() or sys.exit('WhatsApp is not set up: python3 whatsapp.py setup')
    if do == 'send':
        return send_sound(s, more[0], ogg(Path(more[1]).read_bytes()))
    after = 0
    while True:
        messages, after = updates(s, after)
        for m in messages:
            print(sender(m), m['type'], text(m), flush=True)
            if m['type'] == 'audio':
                sound, seconds = fetch(s, m)
                name = Path(f'whatsapp-{m["timestamp"]}.ogg')
                name.write_bytes(sound)
                print(f'{name}, {seconds:.0f} s', flush=True)


if __name__ == '__main__':
    if len(sys.argv) != {'setup': 2, 'listen': 2, 'send': 4}.get(sys.argv[1] if len(sys.argv) > 1 else ''):
        sys.exit(__doc__)
    main(*sys.argv[1:])
