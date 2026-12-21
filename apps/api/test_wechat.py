"""WeChat with the real box and a pretend wx that takes and answers only what the description of version 4.8.0 says. Never tested here: the real WeChat."""
import base64
import io
import json
import logging
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import wave
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

import pytest

import chats
import core
import door
import voice
import wechat
from conftest import NOON
from test_voice import SOUND

PERSON, GROUP, OTHER = "Mom's side", '111@chatroom', '222@chatroom'
JPEG, PNG, SMALL = b'\xff\xd8\xff\xe0 a picture', b'\x89PNG\r\n\x1a\n another one', b'\xff\xd8\xff\xe0 small'
WX = '''#!/usr/bin/env python3
import base64, json, re, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
assert sys.argv[1:3] == ['serve', '--data-dir']
folder = Path(sys.argv[3]); (folder / 'api-token').write_text('secret\\n')
w = {'account': False, 'connection': 'disconnected', 'login': None, 'threads': [], 'messages': {}, 'media': {}, 'uploads': {}, 'sends': {}, 'sent': [], 'asked': [], 'refuse': False, 'late': 0, 'names': {}, 'pictures': {}}

class Wx(BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def say(self, status, body, kind='application/json'):
        body = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status); self.send_header('Content-Type', kind); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def do(self):
        body = self.rfile.read(int(self.headers.get('Content-Length') or 0))
        if self.path == '/control':
            return self.say(200, eval(body.decode(), {'w': w}) if body[:1] != b'!' else exec(body[1:].decode(), {'w': w}))
        try: self.say(*self.answer(self.command + ' ' + self.path, body))
        except Exception as e: self.say(500, {'error': {'code': f'{type(e).__name__} {e}'}})
    do_GET = do_POST = do_PATCH = do_DELETE = do
    def answer(self, ask, body):
        assert self.headers['Authorization'] == 'Bearer secret'
        if ask != 'GET /v1/accounts' and ask != 'GET /v1/accounts/tv': w['asked'].append(ask)
        is_ = lambda pattern: re.fullmatch(pattern.replace('{a}', '/v1/accounts/tv'), ask)
        if is_('GET /v1/accounts'): return 200, {'items': [{'id': 'tv'}] if w['account'] else []}
        if is_('POST /v1/accounts'):
            assert json.loads(body) == {'id': 'tv'} and not w['account']; w['account'] = True
            return 201, {'id': 'tv'}
        if not w['account']: return 404, {'error': {'code': 'account_not_found'}}
        if is_('GET {a}'): return 200, {'id': 'tv', 'connection': w['connection'], 'authenticated': w['connection'] == 'online'}
        if is_('PATCH {a}/settings'):
            assert json.loads(body) == {'autoDownloadMaxBytes': 0}
            return 200, json.loads(body)
        if is_('POST {a}/auth/login'):
            assert set(json.loads(body)) <= {'strategy', 'allowQr', 'forceQr', 'qrRefresh', 'computerName', 'timeoutSeconds'}
            w['login'] = {'id': 'op1', 'state': 'awaiting_scan', 'result': {'qrGeneration': 1, 'qrAvailable': True}}
            return 202, {'id': 'op1', 'state': 'queued', 'result': None}
        if is_('GET {a}/account-operations/op1'): return 200, w['login']
        if is_('GET {a}/account-operations/op1/qr'): return 200, b'\\x89PNG code', 'image/png'
        if is_('DELETE {a}/account-operations/op1'):
            w['login']['state'] = 'cancelled'; return 200, w['login']
        if w['connection'] != 'online': return 409, {'error': {'code': 'auth_required'}}
        if is_(r'GET {a}/threads\\?limit=200'): return 200, {'items': w['threads'], 'nextCursor': None}
        if m := is_(r'GET {a}/threads/([^/]+)'):
            chat = next((t for t in w['threads'] if t['id'] == m[1].replace('%40', '@')), None)
            return (200, chat) if chat else (404, {'error': {'code': 'not_found'}})
        if m := is_(r'POST {a}/groups/([^/]+)/(members/)?refresh'):           # only now WeChat tells the name and the members
            group = next(g for g in w['threads'] if g['id'] == m[1].replace('%40', '@'))
            name, people = w['names'].get(group['id'], (group['displayName'], group['avatarMembers']))
            group.update({'avatarMembers': people} if m[2] else {'displayName': name})
            return 202, {'id': 'op2', 'state': 'queued', 'result': None}
        if m := is_(r'GET {a}/threads/(.+)/messages\\?limit=100'):
            return 200, {'items': w['messages'].get(m[1].replace('%40', '@'), []), 'nextCursor': None}
        if (m := is_(r'GET {a}/messages/([^/]+)/media')) and m[1] in w['pictures']:        # the copies of a picture. A download that was asked for has ended by now
            for c in w['pictures'][m[1]]:
                if c['state'] == 'pending' and c['asked']:
                    c.update(state='failed', reason='media_download_failed') if c['file'] is None else c.update(state='available', contentType=c['type'], byteLength=len(base64.b64decode(c['file'])))
            still = lambda c: {'contentType': 'image/jpeg', 'byteLength': len(base64.b64decode(c['still']))} if c['still'] and c['state'] == 'available' else None
            return 200, {'items': [{k: v for k, v in c.items() if k not in ('file', 'type', 'still', 'asked')} | {'preview': still(c)} for c in w['pictures'][m[1]]]}
        if (m := is_(r'POST {a}/messages/([^/]+)/media-transfers')) and m[1] in w['pictures']:
            ask = json.loads(body); c = next(c for c in w['pictures'][m[1]] if c['id'] == ask['assetId'])
            assert set(ask) == {'messageId', 'assetId', 'quality'} and ask['messageId'] == m[1]
            if ask['quality'] not in ('best', c['variant']): return 409, {'error': {'code': 'unsupported_media_variant'}}
            if c['state'] in ('expired', 'unsupported'): return 409, {'error': {'code': c['reason']}}
            if c['state'] != 'available': c.update(state='pending', reason=None, asked=c['asked'] + 1)
            return 202, {'id': 'job', 'state': 'queued'}
        if m := is_(r'GET {a}/media/(m\\d+)-(original|standard|thumbnail)/content(\\?representation=preview)?'):
            c = next(c for c in w['pictures'][m[1]] if c['variant'] == m[2]); assert c['state'] == 'available' and (c['still'] or not m[3])
            return 200, base64.b64decode(c['still'] if m[3] else c['file']), 'image/jpeg' if m[3] else c['type']
        if m := is_(r'GET {a}/messages/(.+)/media'):
            w['late'] -= 1
            if w['late'] >= 0: return 200, {'items': []}
            return 200, {'items': [{'id': m[1] + '-encoded', 'kind': 'voice', 'variant': 'encoded', 'state': 'pending', 'reason': None}, w['media'][m[1]]]}
        if m := is_(r'POST {a}/messages/(.+)/media-transfers'):
            media = w['media'][m[1]]
            assert json.loads(body) == {'messageId': m[1], 'assetId': media['id'], 'quality': 'normal'}
            media['state'] = 'failed' if media['sound'] is None else 'available'
            return 202, {'id': 'job', 'state': 'queued'}
        if m := is_(r'GET {a}/media/(.+)-normal/content'):
            return 200, base64.b64decode(w['media'][m[1]]['sound']), 'audio/wav'
        if is_('POST {a}/uploads'):
            edge = self.headers['Content-Type'].split('boundary=')[1].encode()
            head, sound = body.split(b'\\r\\n--' + edge + b'--\\r\\n')[0].split(b'\\r\\n\\r\\n', 1)
            assert head.startswith(b'--' + edge) and b'name="file"; filename=' in head
            w['uploads'][f'up{len(w["uploads"])}'] = base64.b64encode(sound).decode()
            return 201, {'id': f'up{len(w["uploads"]) - 1}'}
        if is_('POST {a}/sends'):
            ask = json.loads(body); assert set(ask) == {'kind', 'sourceId', 'threadId'} and ask['kind'] == 'voice' and self.headers['Idempotency-Key']
            id = f'send{len(w["sends"])}'
            w['sends'][id] = {'id': id, 'state': 'queued', 'reason': None} | ask
            return 202, w['sends'][id]
        if m := is_(r'GET {a}/sends/(send\\d+)'):
            job = w['sends'][m[1]]
            job['state'] = 'failed' if w['refuse'] else 'accepted'
            if job['state'] == 'accepted': w['sent'].append([job['threadId'], w['uploads'][job['sourceId']]])
            return 200, job
        return 404, {'error': {'code': 'route_not_found'}}
ThreadingHTTPServer.allow_reuse_address = True
ThreadingHTTPServer(('127.0.0.1', 6174), Wx).serve_forever()
'''


def wav(seconds):
    f = io.BytesIO()
    with wave.open(f, 'wb') as w:
        w.setparams((1, 2, 16000, 0, 'NONE', ''))
        w.writeframes(bytes(int(seconds * 32000)))
    return f.getvalue()


class Family:
    """What happens on the phones and at WeChat."""
    count = 0

    def control(self, code):
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open('http://127.0.0.1:6174/control', code.encode(), timeout=5) as answer:
            return json.loads(answer.read())

    def set(self, what, value):
        self.control(f'!w[{what!r}] = {value!r}')

    def scan(self):
        self.control("!w['login'].update(state='succeeded', result={}); w['connection'] = 'online'")

    def group(self, id, name, *people):
        self.control(f"!w['threads'].insert(0, {{'id': {id!r}, 'kind': 'group', 'displayName': {name!r}, 'avatarMembers': {[{'id': p, 'displayName': p} for p in people]!r}, 'classification': {{'category': 'group', 'namespace': 'wechat'}}}})")

    def chat(self, id, name, category='unknown', namespace='wechat'):
        """With one person, or with a public account or a program of WeChat."""
        self.control(f"!w['threads'].insert(0, {{'id': {id!r}, 'kind': 'direct', 'displayName': {name!r}, 'avatarMembers': [], 'classification': {{'category': {category!r}, 'namespace': {namespace!r}}}}})")

    def write(self, sound=None, group=GROUP, direction='incoming', at=NOON, **more):
        Family.count += 1
        id = f'm{Family.count}'
        message = {'id': id, 'type': 34 if sound is not None else 1, 'direction': direction, 'createdAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(at)), 'threadId': group} | more
        media = {'id': f'{id}-normal', 'kind': 'voice', 'variant': 'normal', 'state': 'pending', 'reason': None, 'sound': base64.b64encode(sound).decode() if sound else None}
        self.control(f"!w['messages'].setdefault({group!r}, []).insert(0, {message!r}); w['media'][{id!r}] = {media!r}")
        return id

    def photo(self, group=GROUP, direction='incoming', at=NOON, kind='image/jpeg', still=None, size=None, state='pending', **copies):
        """A picture with the copies WeChat offers of it, for example standard=JPEG. None is a copy that cannot be fetched. The small copy is there at once."""
        Family.count += 1
        id, code = f'm{Family.count}', lambda data: data and base64.b64encode(data).decode()
        message = {'id': id, 'type': 3, 'direction': direction, 'createdAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(at)), 'threadId': group}
        files = [{'id': f'{id}-{v}', 'kind': 'image', 'variant': v, 'state': state, 'contentType': None, 'byteLength': None, 'advertisedByteLength': size or len(copies[v] or b''), 'reason': None, 'retryable': True,
                  'file': code(copies[v]), 'type': kind, 'still': code(still), 'asked': 0} for v in ('original', 'standard') if v in copies]
        files.append({'id': f'{id}-thumbnail', 'kind': 'image', 'variant': 'thumbnail', 'state': 'available', 'contentType': 'image/jpeg', 'byteLength': len(SMALL), 'reason': None, 'retryable': False,
                      'file': code(SMALL), 'type': 'image/jpeg', 'still': None, 'asked': 0})
        self.control(f"!w['messages'].setdefault({group!r}, []).insert(0, {message!r}); w['pictures'][{id!r}] = {files!r}")
        return id

    def recall(self, id):
        self.control(f"!next(m for m in w['messages'][{GROUP!r}] if m['id'] == {id!r})['recall'] = {{'observedAt': 'now'}}")

    @property
    def sent(self):
        return [(group, base64.b64decode(sound)) for group, sound in self.control("w['sent']")]

    @property
    def asked(self):
        return self.control("w['asked']")


@pytest.fixture
def tv(tmp_path, monkeypatch):
    program = tmp_path / 'bin' / 'wx'
    program.parent.mkdir()
    program.write_text(WX)
    program.chmod(0o755)
    run = Path(tempfile.mkdtemp(dir='/tmp'))             # the name of a socket must be short
    store = tmp_path / 'wechat'
    store.mkdir()
    box = subprocess.Popen([sys.executable, Path(__file__).parents[2] / 'system' / 'homecore-wechat.py', program], env=os.environ | {'STATE_DIRECTORY': str(store), 'RUNTIME_DIRECTORY': str(run)})
    monkeypatch.setattr(wechat, 'BOX', run / 'box')
    monkeypatch.setattr(wechat, 'ogg', lambda sound: b'OggS\0\4' + ((len(sound) - 44) * 3 // 2).to_bytes(8, 'little') + b'ogg')
    monkeypatch.setattr(wechat, 'now', wechat.OUT)

    @asynccontextmanager
    async def front_door():                              # not on the network of this computer
        yield
    monkeypatch.setattr(door, 'front_door', front_door)
    family = Family()

    def answers():
        try:
            return wechat.ask('state')
        except (OSError, ValueError):
            pass
    until(answers)
    yield family
    subprocess.run(['pkill', '-P', str(box.pid)])
    box.kill()
    box.wait()
    shutil.rmtree(run)


@pytest.fixture
def api(tv, api):
    return api


def until(check):
    for _ in range(300):
        if check():
            return
        time.sleep(.05)
    raise AssertionError('This did not happen within 15 seconds')


ask = lambda api, person=PERSON: api.post('/api/voice/chats/code', json={'person': person}).status_code
code = lambda api: api.get('/api/voice/chats/code').json()
pick = lambda api, group: api.put('/api/voice/chats/code', json={'group': group}).status_code
circle = lambda api, person=PERSON: api.state()['chats'][person]
messages = lambda api: api.get('/api/voice/messages', params={'person': PERSON}).json()
say = lambda api, person=PERSON: api.post('/api/voice/messages', params={'person': person, 'seconds': 3}, content=SOUND)


def sign_in(api, tv):
    assert ask(api) == 204
    until(lambda: code(api)['qr'])
    tv.scan()
    until(lambda: code(api)['status'] == 'groups')


def connect(api, tv):
    tv.group(GROUP, 'Family')
    sign_in(api, tv)
    until(lambda: code(api)['groups'])
    assert pick(api, GROUP) == 204


def test_the_tv_signs_in_then_the_group_is_chosen(api, tv):
    assert circle(api) is None
    tv.group(OTHER, OTHER, 'Aunt', 'Uncle')             # WeChat groups often have no name
    tv.group(GROUP, 'Family')
    assert ask(api) == 204
    until(lambda: code(api)['qr'])
    assert code(api)['own'] and code(api)['status'] == 'wait' and code(api)['qr'].startswith('<img src="data:image/png;base64,')
    tv.control("!w['login']['state'] = 'awaiting_approval'")
    until(lambda: code(api)['status'] == 'scanned')
    tv.scan()
    until(lambda: code(api)['status'] == 'groups')
    assert code(api)['groups'] == [{'id': GROUP, 'name': 'Family', 'kind': 'group'}, {'id': OTHER, 'name': 'Aunt, Uncle', 'kind': 'group'}]
    assert pick(api, '333@chatroom') == 404
    assert pick(api, GROUP) == 204 and code(api)['status'] == 'done'
    assert circle(api) == {'group': 'Family', 'open': True, 'signed_out': False}
    assert ask(api, 'Mom and Dad') == 204               # no second sign-in, and not the same group twice
    assert code(api)['status'] == 'groups' and [g['id'] for g in code(api)['groups']] == [OTHER]
    assert GROUP not in json.dumps(api.state())
    file = next((core.DATA / 'chats').glob('*.json'))
    assert file.stat().st_mode & 0o077 == 0


def test_a_new_group_shows_up_while_the_page_is_open(api, tv):
    sign_in(api, tv)
    assert code(api)['groups'] == []
    tv.group(GROUP, 'Family')
    assert [g['name'] for g in code(api)['groups']] == ['Family']


def test_a_new_group_says_its_name_only_when_asked(api, tv):
    sign_in(api, tv)
    aunt = [{'id': 'Aunt', 'displayName': 'Aunt'}]
    tv.set('names', {GROUP: ('Family', aunt), OTHER: (OTHER, aunt)})
    tv.group(OTHER, OTHER)
    tv.group(GROUP, GROUP)
    assert [g['name'] for g in code(api)['groups']] == ['A group without a name'] * 2
    assert [g['name'] for g in code(api)['groups']] == ['Family', 'Aunt']
    assert len([a for a in tv.asked if 'refresh' in a]) == 4        # once for each


new = lambda api, app='WeChat': api.post('/api/voice/chats/code', json={'app': app})
names = lambda api: [p['name'] for p in api.state()['voice']['people']]
remove = lambda api, person: api.delete('/api/voice/chats/circle', params={'person': person}).status_code


def test_one_more_circle(api, tv):
    connect(api, tv)
    three = names(api)
    tv.chat('wxid_aunt', 'Aunt')
    assert new(api).status_code == 204 and names(api) == three              # nothing is there before a chat is chosen
    assert [g['id'] for g in code(api)['groups']] == ['wxid_aunt']          # the group of the other circle is taken
    assert pick(api, 'wxid_aunt') == 204 and code(api)['person'] == 'Aunt'
    aunt = api.state()['voice']['people'][3]
    assert (aunt['name'], aunt['app'], aunt['added'], aunt['picture'], aunt['unheard']) == ('Aunt', 'WeChat', True, 'circles/someone', 0)
    assert circle(api, 'Aunt') == {'group': 'Aunt', 'open': True, 'signed_out': False}
    tv.write(wav(3), group='wxid_aunt')
    until(lambda: api.state()['voice']['people'][3]['unheard'] == 1)
    assert not messages(api) and say(api, 'Aunt').status_code == 201
    until(lambda: tv.sent)
    assert tv.sent == [('wxid_aunt', SOUND)]


def test_a_removed_circle_comes_back_with_its_messages(api, tv):
    sign_in(api, tv)
    tv.chat('wxid_aunt', 'Aunt')
    tv.chat('wxid_other', 'Aunt')
    tv.chat('wxid_me', 'me')
    for id in ('wxid_aunt', 'wxid_other', 'wxid_me'):                       # people can have the same name, and "me" is the child
        assert new(api).status_code == 204 and code(api) and pick(api, id) == 204
    assert names(api)[3:] == ['Aunt', 'Aunt 2', 'me 2']
    assert new(api).status_code == 409                                      # six fit on the home screen
    say(api, 'Aunt')
    assert remove(api, 'Aunt') == 204 and names(api)[3:] == ['Aunt 2', 'me 2'] and 'Aunt' not in api.state()['chats']
    assert remove(api, 'Aunt') == 404 and remove(api, PERSON) == 404        # the first three stay
    assert say(api, 'Aunt').status_code == 404
    api.wait(1)
    assert new(api).status_code == 204 and code(api) and pick(api, 'wxid_aunt') == 204
    assert names(api)[3:] == ['Aunt 2', 'me 2', 'Aunt']
    assert len(api.get('/api/voice/messages', params={'person': 'Aunt'}).json()) == 1
    assert api.post('/api/voice/chats/code', json={}).status_code == 404 and new(api, 'Other').status_code == 422


def test_one_person_instead_of_a_group(api, tv):
    sign_in(api, tv)
    tv.chat('gh_news', 'News', 'business')
    tv.chat('filehelper', 'File Transfer', 'system')
    tv.chat('work@openim', 'Office', 'openim', 'openim')
    tv.group(GROUP, 'Family')
    tv.chat('wxid_grandma', 'Grandma')
    tv.chat('wxid_aunt', 'Aunt')                        # the latest first, and only groups and people
    assert [(g['name'], g['kind']) for g in code(api)['groups']] == [('Aunt', 'person'), ('Grandma', 'person'), ('Family', 'group')]
    assert pick(api, 'gh_news') == 404 and pick(api, 'wxid_grandma') == 204
    assert circle(api) == {'group': 'Grandma', 'open': True, 'signed_out': False}
    tv.write(wav(2), group='wxid_aunt')
    tv.write(wav(3), group='wxid_grandma')
    tv.write(wav(4), group='wxid_grandma', direction='outgoing')
    until(lambda: messages(api))
    say(api)
    until(lambda: tv.sent)
    time.sleep(2.5)
    assert tv.sent == [('wxid_grandma', SOUND)] and [m['seconds'] for m in messages(api) if not m['from_tv']] == [3]


def test_voice_messages_go_both_ways(api, tv):
    say(api)
    tv.write(wav(2), at=NOON - 9000)                    # long before
    connect(api, tv)
    until(lambda: tv.sent)
    assert tv.sent == [(GROUP, SOUND)]
    tv.write(wav(2), direction='outgoing')
    tv.write(wav(2), group=OTHER)
    tv.write()
    tv.write(wav(3))
    until(lambda: len(messages(api)) == 2)
    tv.write(wav(5))
    until(lambda: len(messages(api)) == 3)
    time.sleep(2.5)
    new = [m for m in messages(api) if not m['from_tv']]
    assert [m['seconds'] for m in new] == [5, 3] and len(messages(api)) == 3
    assert api.get(f'/api/voice/messages/{new[0]["id"]}/sound').headers['content-type'] == 'audio/ogg'
    assert next(m for m in messages(api) if m['from_tv'])['delivered'] and len(tv.sent) == 1


def test_a_message_that_comes_in_pieces(api, tv):
    connect(api, tv)
    tv.set('late', 2)
    tv.write(wav(4))
    until(lambda: len(messages(api)) == 1)
    assert messages(api)[0]['seconds'] == 4


def test_a_sound_that_cannot_be_fetched(api, tv, monkeypatch):
    sleep = chats.asyncio.sleep
    monkeypatch.setattr(chats.asyncio, 'sleep', lambda seconds: sleep(min(seconds, .1)))
    connect(api, tv)
    tv.write(b'')
    until(lambda: chats.links[PERSON]['seen'])              # after three tries the next one has its turn
    tv.write(wav(3))
    until(lambda: len(messages(api)) == 1)


def test_a_message_taken_back_never_comes(api, tv):
    connect(api, tv)
    tv.set('connection', 'reconnecting')
    until(lambda: not circle(api)['open'])
    tv.recall(tv.write(wav(3)))
    tv.set('connection', 'online')
    until(lambda: circle(api)['open'])
    time.sleep(2.5)
    assert not messages(api)


def test_a_message_waits_while_there_is_no_connection(api, tv):
    connect(api, tv)
    tv.set('refuse', True)
    say(api)
    until(lambda: chats.links[PERSON]['later'])
    assert not messages(api)[0]['delivered'] and not tv.sent
    tv.set('refuse', False)
    api.wait(2)
    until(lambda: tv.sent)
    until(lambda: messages(api)[0]['delivered'])


def test_wechat_ends_the_session(api, tv):
    connect(api, tv)
    tv.set('connection', 'disconnected')
    until(lambda: circle(api)['signed_out'])
    ask(api)
    until(lambda: code(api)['qr'])
    tv.scan()
    until(lambda: code(api)['status'] == 'done')        # the group is still known
    assert circle(api) == {'group': 'Family', 'open': True, 'signed_out': False}


def test_closing_the_page_ends_the_sign_in(api, tv):
    ask(api)
    until(lambda: code(api)['qr'])
    assert api.delete('/api/voice/chats/code').status_code == 204
    assert tv.control("w['login']['state']") == 'cancelled' and api.get('/api/voice/chats/code').status_code == 404


def test_nobody_scans_the_code(api, tv):
    ask(api)
    until(lambda: code(api)['qr'])
    tv.control("!w['login'].update(state='expired', result={'reason': 'attempt_deadline'})")
    until(lambda: code(api)['status'] == 'expired')


def test_another_group_takes_its_place(api, tv):
    tv.group(OTHER, 'Cousins')
    connect(api, tv)
    say(api)
    until(lambda: tv.sent)
    until(lambda: messages(api)[0]['delivered'])
    ask(api)
    assert len(code(api)['groups']) == 2
    pick(api, OTHER)
    assert circle(api)['group'] == 'Cousins' and len(list((core.DATA / 'chats').glob('*.json'))) == 1
    time.sleep(2.5)
    assert len(tv.sent) == 1                            # the new group gets only what comes now
    api.wait(1)
    say(api)
    until(lambda: len(tv.sent) == 2)
    assert tv.sent[1][0] == OTHER
    assert api.delete('/api/voice/chats', params={'person': PERSON}).status_code == 204
    assert circle(api) is None and not list((core.DATA / 'chats').glob('*.json'))


def test_the_group_takes_the_place_of_the_official_way(api, tv, monkeypatch):
    monkeypatch.setattr(chats.wechat_bot, 'web', None)
    chats.links[PERSON] = {'id': 'old', 'app': 'WeChat', 'person': PERSON, 'user': 'grandma', 'since': 1, 'context': 'c', 'wrote': NOON, 'upto': 0, 'seen': [], 'signed_out': False, 'later': 10 ** 12}
    chats.keep(chats.links[PERSON])
    assert circle(api) == {'group': None, 'open': True, 'signed_out': False}
    connect(api, tv)
    assert circle(api)['group'] == 'Family' and not (core.DATA / 'chats' / 'old.json').exists()


def test_the_box_does_only_what_it_should(api, tv):
    connect(api, tv)
    tv.chat('filehelper', 'File Transfer', 'system')
    tv.chat('gh_news', 'News', 'business')
    for do, values in (('send', {'group': 'filehelper', 'sound': ''}), ('send', {'group': 'gh_news', 'sound': ''}), ('send', {'group': 'wxid_stranger', 'sound': ''}), ('wx', {'method': 'POST', 'path': '/v1/accounts/tv/moments'}), ('__init__', {}), ('fetch', {'message': '../../moments'})):
        with pytest.raises(OSError):
            wechat.ask(do, **values)
    allowed = ('threads', 'groups', 'messages', 'media', 'uploads', 'sends', 'auth', 'account-operations', 'settings')
    assert not [a for a in tv.asked if a != 'POST /v1/accounts' and a.split('/v1/accounts/tv/')[1].split('/')[0].split('?')[0] not in allowed]


def test_without_the_program(api, monkeypatch):
    monkeypatch.setattr(wechat, 'BOX', Path('/nowhere'))
    assert ask(api) == 409


def test_phones_may_not_connect_others(api, family_phone):
    assert family_phone.post('/api/voice/chats/code', json={'person': PERSON}).status_code == 403
    assert 'chats' not in family_phone.get('/api/state').json()


# Pictures of the group
@pytest.fixture
def family(tmp_path, monkeypatch):
    """Where the pictures of the circles go, and a short wait between two looks. Ask for it before api."""
    monkeypatch.setattr(chats.media, 'ROOT', tmp_path / 'media')
    monkeypatch.setattr(chats, 'PHOTOS', .2)
    monkeypatch.setattr(chats, 'told', set())
    (tmp_path / 'media' / 'Photos').mkdir(parents=True)
    return tmp_path / 'media' / 'Photos' / 'Family'


@pytest.fixture
def photos(family):
    """The folder is there, as system/deploy.sh makes it."""
    family.mkdir()
    return family / PERSON


kept = lambda photos: {f.name: f.read_bytes() for f in photos.iterdir()} if photos.exists() else {}
name = lambda end, at=NOON: f'{datetime.fromtimestamp(at):%Y-%m-%d %H.%M.%S}{end}'
fetched = lambda tv: [a.split('/media/')[1] for a in tv.asked if '/content' in a and '-normal/' not in a]
said = lambda caplog: [r.getMessage() for r in caplog.records if 'icture' in r.getMessage()]


def test_pictures_of_the_group_go_to_photos(photos, api, tv):
    tv.photo(standard=JPEG, at=NOON - 9000)             # long before
    connect(api, tv)
    tv.photo(standard=JPEG, direction='outgoing')
    tv.photo(standard=JPEG, group=OTHER)
    tv.recall(tv.photo(standard=JPEG))
    tv.write()
    ids = [tv.photo(standard=JPEG), tv.photo(standard=JPEG + b' two'), tv.photo(standard=PNG, at=NOON + 1)]         # two were sent together, in the same second
    until(lambda: len(kept(photos)) == 3)
    time.sleep(1)                                       # five more looks
    assert kept(photos) == {name('.jpg'): JPEG, name('_2.jpg'): JPEG + b' two', name('.png', NOON + 1): PNG}
    assert fetched(tv) == [f'{id}-standard/content' for id in ids]                      # each once, and never the small copy
    assert chats.links[PERSON]['photos'] == ids and json.loads(next((core.DATA / 'chats').glob('*.json')).read_text())['photos'] == ids
    assert not tv.sent and not [a for a in tv.asked if '/uploads' in a or '/sends' in a or a.startswith('DELETE')]       # nothing goes back to the group
    path = f'Photos/Family/{PERSON}'
    assert [f['name'] for f in api.get('/api/media/list', params={'path': path}).json()['files']] == [name('.jpg'), name('_2.jpg'), name('.png', NOON + 1)]
    picture = api.get('/api/media/file', params={'path': f'{path}/{name(".jpg")}'})
    assert picture.content == JPEG and picture.headers['content-type'] == 'image/jpeg'
    (photos / name('.jpg')).unlink()                    # the family deletes one: it does not come back
    time.sleep(1)
    assert sorted(kept(photos)) == [name('_2.jpg'), name('.png', NOON + 1)]
    with pytest.raises(OSError):
        wechat.ask('photo', message='../../moments')
    assert not [a for a in tv.asked if a != 'POST /v1/accounts' and a.split('/v1/accounts/tv/')[1].split('/')[0].split('?')[0] not in ('threads', 'messages', 'media', 'auth', 'account-operations', 'settings')]


def test_voice_messages_come_as_before_with_pictures_in_between(photos, api, tv):
    connect(api, tv)
    sent = [tv.write(wav(3)), tv.photo(standard=JPEG), tv.photo(standard=None, at=NOON + 1), tv.write(wav(5)), tv.photo(standard=PNG, at=NOON + 2), tv.write(wav(2))]     # the third cannot be fetched
    until(lambda: len(messages(api)) == 3 and len(chats.links[PERSON].get('photos', [])) == 3)
    say(api)
    until(lambda: tv.sent)
    time.sleep(2.5)
    assert [(m['seconds'], m['from_tv']) for m in messages(api)] == [(3, True), (2, False), (5, False), (3, False)] and tv.sent == [(GROUP, SOUND)]
    assert kept(photos) == {name('.jpg'): JPEG, name('.png', NOON + 2): PNG}
    assert chats.links[PERSON]['seen'] == [sent[0], sent[3], sent[5]] and chats.links[PERSON]['photos'] == [sent[1], sent[4], sent[2]]      # the one that failed three times is left out


def test_a_picture_that_cannot_be_fetched_stops_nothing(photos, api, tv, caplog):
    caplog.set_level(logging.WARNING, 'uvicorn.error')
    connect(api, tv)
    bad = tv.photo(standard=None)
    tv.photo(standard=None, at=NOON + 1)
    until(lambda: len(chats.links[PERSON].get('photos', [])) == 2)
    assert len([a for a in tv.asked if a == f'POST /v1/accounts/tv/messages/{bad}/media-transfers']) == 3       # three looks, then it is left out
    tv.photo(standard=JPEG, at=NOON + 2)
    tv.write(wav(3))
    until(lambda: kept(photos) and messages(api))
    assert kept(photos) == {name('.jpg', NOON + 2): JPEG} and said(caplog) == ['A picture from WeChat was not kept: OSError']      # the log says it once


def test_the_largest_copy_of_a_picture_that_can_be_kept(photos, api, tv):
    connect(api, tv)
    large = JPEG + bytes(100_000)
    tv.photo(original=large, standard=JPEG)                                             # the sender chose "original"
    tv.photo(original=None, standard=JPEG, at=NOON + 1)                                 # WeChat does not hand out the original
    tv.photo(original=large, standard=JPEG, state='expired', at=NOON + 2)               # WeChat has it no more
    tv.photo(standard=b'wxgf of WeChat', kind='image/x-wxgf', still=JPEG + b' still', at=NOON + 3)      # wx makes a still of WeChat's own format
    tv.photo(standard=b'GIF89a moving', kind='image/gif', at=NOON + 4)                  # only JPEG and PNG are kept
    heavy = tv.photo(original=large, standard=JPEG, size=21 * 2 ** 20, at=NOON + 5)     # too large by what the sender says
    tv.photo(standard=JPEG + bytes(21 * 2 ** 20), size=1000, at=NOON + 6)               # too large when it is there
    tv.photo(standard=b'<html>', at=NOON + 7)                                           # wx calls it a JPEG, it is none
    last = tv.photo(standard=PNG, at=NOON + 8)
    until(lambda: len(chats.links[PERSON].get('photos', [])) == 9)
    assert kept(photos) == {name('.jpg'): large, name('.jpg', NOON + 1): JPEG, name('.jpg', NOON + 3): JPEG + b' still', name('.png', NOON + 8): PNG}
    assert not [a for a in tv.asked if f'/{heavy}/media-transfers' in a] and f'{last}-standard/content' in fetched(tv) and not [a for a in fetched(tv) if 'thumbnail' in a]


def test_pictures_wait_for_their_folder(family, api, tv, caplog):
    """Before system/deploy.sh has made Photos/Family: the voice messages come, the log says it once, and no picture is fetched or lost."""
    caplog.set_level(logging.WARNING, 'uvicorn.error')
    connect(api, tv)
    picture = tv.photo(standard=JPEG)
    tv.write(wav(3))
    until(lambda: messages(api))
    time.sleep(1.5)
    assert len(said(caplog)) == 1 and 'HomeCore may not write' in said(caplog)[0] and not [a for a in tv.asked if picture in a]
    family.mkdir()
    until(lambda: kept(family / PERSON) == {name('.jpg'): JPEG})
    assert len(messages(api)) == 1


def test_what_becomes_a_file(photos, tmp_path):
    """Its place comes from the circle and its name from the clock, whatever the group is called and whatever the box hands over."""
    family = photos.parent
    assert chats.album(PERSON) == photos and oct(photos.stat().st_mode & 0o777) == '0o775'
    assert chats.album('../../etc') == family / 'etc' and chats.album('/.hidden\n') == family / 'hidden' and chats.album('..') == family / 'Family'
    chats.save_photo(photos, JPEG, NOON)
    chats.save_photo(photos, JPEG, NOON)                # the same one again
    chats.save_photo(photos, JPEG + b'!', NOON)
    assert kept(photos) == {name('.jpg'): JPEG, name('_2.jpg'): JPEG + b'!'}
    for none in (b'', b'GIF89a', b'<svg>', b'MZ', JPEG + bytes(chats.LARGEST)):
        with pytest.raises(ValueError):
            chats.save_photo(photos, none, NOON)
    for moment in ('../../x', None, 1e30):
        with pytest.raises((TypeError, ValueError, OverflowError, OSError)):
            chats.save_photo(photos, JPEG, moment)
    assert len(kept(photos)) == 2 and not list(tmp_path.rglob('x*'))
    (tmp_path / 'elsewhere').mkdir()
    (family / 'Away').symlink_to(tmp_path / 'elsewhere')
    assert chats.album('Away') is None                  # a link that leads out of Photos
    photos.chmod(0o555)
    assert chats.album(PERSON) is None                  # somebody else's folder
    photos.chmod(0o775)
