"""WeChat voice messages in the groups of the family, with wx (agent-wechat), which signs in like WeChat for Linux does.
https://github.com/thisnick/agent-wechat, installed by system/wx.sh

This is not an official way. It is against WeChat's terms, and WeChat can block the account. So the TV has an account of its own without
a bank card, never the one of somebody in the family. It is a normal member of the groups.
wx is somebody else's program, so it runs in a box of its own, system/homecore-wechat.py. The sign-in and all messages of that account
stay in there.
Everything here waits: call it from a thread.
"""
import json
import logging
import socket
import time
from base64 import b64decode, b64encode
from pathlib import Path

from whatsapp import length, ogg

BOX = Path('/run/homecore-wechat/box')
MOST = 40_000_000
log = logging.getLogger('uvicorn.error')
OUT = {'signed_in': False, 'connected': False}
now = OUT


def installed():
    return BOX.exists()


def signed_in():
    return now['signed_in']


def ready():
    return now['connected']


def ask(do, **values):
    with socket.socket(socket.AF_UNIX) as box:
        box.settimeout(150)
        box.connect(str(BOX))
        box.sendall(json.dumps({'do': do} | values).encode() + b'\n')
        with box.makefile('rb') as line:
            answer = json.loads(line.readline(MOST))
    if not answer['success']:
        raise OSError(answer['error'])
    return answer['data']


def look():
    """Asks whether the TV's account is signed in. True if that is new."""
    global now
    before = now
    try:
        now = ask('state')
    except (OSError, ValueError):               # the box starts again
        now = OUT
    if now != before:
        log.info('WeChat: %s', now)
    return now != before


def link(tell):
    """Signs the TV's account in: its phone scans a code. Ends when that is over, or when tell answers False."""
    id = ask('sign_in')
    while True:
        step = ask('progress', id=id)
        if step['state'] in ('succeeded', 'failed', 'expired', 'cancelled'):
            break
        code = f'<img src="data:image/png;base64,{b64encode(b64decode(step["code"])).decode()}" alt="">' if step['code'] else None      # nothing else from the box gets onto the page
        if tell('scanned' if step['state'] in ('awaiting_approval', 'authenticating') else 'wait', code) is False:
            return ask('cancel', id=id)
        time.sleep(1)
    if step['state'] != 'succeeded':
        return log.warning('WeChat sign-in: %s %s', step['state'], step['reason'])
    for _ in range(20):
        look()
        if signed_in():
            break
        time.sleep(1)


def groups():
    """Also chats with one person, the latest first."""
    return ask('chats')


def voices(group, since):
    """The voice messages of the others in the group."""
    return ask('voices', group=group, since=since)


def fetch(group, id):
    """The sound of a voice message and how many seconds it has."""
    sound = ogg(b64decode(ask('fetch', message=id)))
    return sound, length(sound)


def photos(group, since):
    """The pictures of the others in the group: [{id, at}], at is the moment it was sent."""
    return ask('photos', group=group, since=since)


def photo(group, id):
    """A picture as the file it is."""
    return b64decode(ask('photo', message=id))


def send(group, sound):
    """As a real voice message."""
    state = ask('send', group=group, sound=b64encode(sound).decode())
    if state == 'needs_review':                 # sending it again could bring it twice
        log.warning('WeChat did not say whether a voice message arrived')
