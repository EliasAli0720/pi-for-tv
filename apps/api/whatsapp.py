"""WhatsApp voice messages with wacli, which links to a phone like WhatsApp Web does. https://wacli.sh, installed by system/wacli.sh

This is not an official way. It is against WhatsApp's terms, and WhatsApp can block the number. So the TV has a spare number of its own,
never the one of somebody in the family. It is a normal member of the groups.
wacli is somebody else's program, so it runs in a box of its own, system/homecore-whatsapp.py. The sign-in and all messages of that
number stay in there.
Everything here waits: call it from a thread.
"""
import json
import logging
import re
import socket
import subprocess
from base64 import b64decode, b64encode
from pathlib import Path

import segno

BOX = Path('/run/homecore-whatsapp/box')
MOST = 40_000_000
log = logging.getLogger('uvicorn.error')
number = None                                   # the TV's own, None until a phone is linked
connected = False
line = None                                     # to the wacli that runs all the time, either "auth" or "sync"


def installed():
    return BOX.exists()


def signed_in():
    return bool(number)


def ready():
    return connected


def call(**request):
    box = socket.socket(socket.AF_UNIX)
    try:
        box.connect(str(BOX))
        box.sendall(json.dumps(request).encode() + b'\n')
    except OSError:
        box.close()
        raise
    return box


def answer(**request):
    with call(**request) as box, box.makefile('rb') as lines:
        box.settimeout(request.get('timeout', 10) + 20)
        result = json.loads(lines.readline(MOST))
    if not result['success']:
        raise OSError(result['error'])
    return result


def look_up():
    """Finds out the TV's own number again."""
    global number
    number = answer(ask=['--read-only', 'auth', 'status'], timeout=90)['data'].get('phone')


def run(*command, fresh=False, tell=lambda what, data: True):
    """Runs wacli until it ends and tells what happens there. It also ends when tell answers False."""
    global line, connected
    with call(run=command, fresh=fresh) as mine, mine.makefile('rb') as events:
        line = mine
        try:
            while event := events.readline(MOST):
                try:
                    event = json.loads(event)
                except ValueError:
                    continue
                what, data = event.get('event'), event.get('data') or {}
                if what in ('connected', 'disconnected', 'logged_out'):
                    connected = what == 'connected'
                if what in ('error', 'logged_out'):
                    log.warning('WhatsApp: %s %s', what, re.sub(r'\d{5,}', '…', str(data.get('message') or data.get('reason')))[:200])
                if tell(what, data) is False:
                    break
        finally:
            stop(mine)
            connected = False
            look_up()


def stop(which=None):
    """Hangs up and waits until wacli has ended."""
    which = which or line
    try:
        which.shutdown(socket.SHUT_WR)
        while which.recv(65536):
            pass
    except (OSError, AttributeError):           # it has ended before, or never ran
        pass


def link(tell):
    """Signs the TV's number in: its phone scans a code, like for WhatsApp Web. Ends when that is over, or when tell answers False."""
    news = {'qr_code': lambda data: tell('wait', segno.make(data['code'], error='m').svg_inline(border=0, omitsize=True)), 'connected': lambda data: tell('scanned', None)}
    look_up()
    if not number and tell('wait', None) is not False:          # so an old sign-in is one that WhatsApp has ended
        run('auth', '--qr-format', 'text', '--history-days', '1', '--history-max-per-chat', '1', '--idle-exit', '5s', fresh=True, tell=lambda what, data: news.get(what, lambda data: True)(data))


def follow():
    run('sync', '--follow', '--presence-mode', 'quiet')


def read(query, *values):
    return answer(read=query, values=values)['data']


def groups():
    return read("SELECT jid AS id, COALESCE(NULLIF(name, ''), 'Group without a name') AS name FROM groups WHERE left_at IS NULL AND NOT is_parent ORDER BY created_ts DESC")


def voices(group, since):
    """The voice messages of the others in the group."""
    found = read("SELECT msg_id AS id FROM messages WHERE chat_jid = ? AND NOT from_me AND ts >= ? AND media_type = 'audio' AND deleted_at IS NULL ORDER BY ts DESC LIMIT 50", group, since)
    return [m['id'] for m in reversed(found)]


def fetch(group, id):
    """The sound of a voice message and how many seconds it has."""
    sound = b64decode(answer(ask=['--read-only', 'media', 'download', '--max-size-mb', '20', '--chat', group, '--id', id, '--output', '{place}/sound.ogg'], timeout=90)['sound'])
    return sound, length(sound)


def photos(group, since):
    """The pictures of the others in the group: [{id, at}], at is the moment it was sent. Those of one second stay in the order they came in."""
    return read("SELECT msg_id AS id, ts AS at FROM messages WHERE chat_jid = ? AND NOT from_me AND ts >= ? AND media_type = 'image' AND deleted_at IS NULL ORDER BY ts DESC, rowid DESC LIMIT 50", group, since)[::-1]


def photo(group, id):
    """A picture as the file it is, 20 MB at most. The box calls every file that it hands back "sound"."""
    return b64decode(answer(ask=['--read-only', 'media', 'download', '--max-size-mb', '20', '--chat', group, '--id', id, '--output', '{place}/photo.jpg'], timeout=90)['sound'])


def send(group, sound):
    """As a real voice message. The running wacli sends it."""
    answer(ask=['send', 'voice', '--to', group, '--file', '{place}/voice.ogg'], timeout=90, sound=b64encode(ogg(sound)).decode())


def length(sound):
    """Seconds. The last page of an Ogg file knows how many samples there were."""
    last = sound.rfind(b'OggS')
    return int.from_bytes(sound[last + 6:last + 14], 'little') / 48000 if last >= 0 else 0


def ogg(sound):
    return subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-c:a', 'libopus', '-b:a', '24k', '-application', 'voip', '-f', 'ogg', 'pipe:1'],
                          input=sound, capture_output=True, check=True, timeout=120).stdout
