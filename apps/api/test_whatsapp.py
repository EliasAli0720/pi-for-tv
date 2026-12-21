"""WhatsApp with the real box and a pretend wacli that has the same commands, events and table as version 0.28.0. Never tested here: the real WhatsApp."""
import json
import logging
import os
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import closing
from datetime import datetime
from pathlib import Path

import pytest

import chats
import door
import whatsapp
from conftest import NOON
from test_voice import SOUND

PERSON, GROUP, OTHER, OWN = "Dad's side", '1203-1@g.us', '1203-2@g.us', '4917000000'
VOICE = b'OggS\0\4' + (3 * 48000).to_bytes(8, 'little') + b'three seconds'
JPEG, PNG = b'\xff\xd8\xff\xe0 a picture', b'\x89PNG\r\n\x1a\n another one'
WACLI = '''#!/usr/bin/env python3
import json, os, shutil, signal, sys, time
from pathlib import Path
store, args = Path(os.environ['WACLI_STORE_DIR']), sys.argv[1:]
option = lambda name: args[args.index(name) + 1]
def tell(event, **data): print(json.dumps({'event': event, 'data': data, 'ts': 1}), file=sys.stderr, flush=True)
def answer(data=None, error=None):
    print(json.dumps({'success': not error, 'data': data, 'error': error}), file=sys.stderr if error else sys.stdout); sys.exit(bool(error))
def stay(until=lambda: False):
    running = store / 'running'
    if running.exists(): tell('error', message='store is locked'); sys.exit(1)
    def end(*_): running.unlink(missing_ok=True); sys.exit(0)
    signal.signal(signal.SIGTERM, end); running.touch()
    while not until(): time.sleep(.02)
    running.unlink()
linked, has = store / 'session.db', lambda *words: all(w in args for w in words)
if has('auth', 'status'):
    assert '--read-only' in args
    answer({'authenticated': True, 'phone': linked.read_text()} if linked.exists() and linked.read_text() else {'authenticated': False})
elif has('auth'):
    tell('auth_starting'); tell('qr_code', code='https://wa.me/settings/linked_devices#secret')
    stay((store / 'scanned').exists)
    (store / 'scanned').unlink(); linked.write_text('4917000000'); tell('connected')
elif has('sync', '--follow'):
    if not linked.exists(): tell('error', message='not authenticated'); sys.exit(1)
    tell('connected'); stay((store / 'ended').exists)
    (store / 'ended').unlink(); linked.write_text(''); tell('logged_out', reason='gone')
elif has('send', 'voice'):
    if (store / 'broken').exists(): answer(error='no connection')
    assert (store / 'running').exists()
    with (store / 'sent').open('a') as f: f.write(json.dumps([option('--to'), Path(option('--file')).read_bytes().decode('latin-1')]) + '\\n')
    answer({'sent': True})
elif has('--read-only', 'media', 'download'):
    file = store / (option('--id') + '.sound')
    with (store / 'fetched').open('a') as f: f.write(option('--id') + '\\n')
    if file.stat().st_size > int(option('--max-size-mb')) * 2 ** 20: answer(error='media too large (%d bytes)' % file.stat().st_size)
    shutil.copy(file, option('--output')); answer({'path': option('--output')})
'''
TABLE = '''CREATE TABLE messages (rowid INTEGER PRIMARY KEY AUTOINCREMENT, chat_jid TEXT NOT NULL, msg_id TEXT NOT NULL, ts INTEGER NOT NULL, from_me INTEGER NOT NULL,
           text TEXT, media_type TEXT, deleted_at INTEGER, UNIQUE(chat_jid, msg_id))'''
GROUPS = '''CREATE TABLE groups (jid TEXT PRIMARY KEY, name TEXT, owner_jid TEXT, created_ts INTEGER, is_parent INTEGER NOT NULL DEFAULT 0, linked_parent_jid TEXT,
           left_at INTEGER, updated_at INTEGER NOT NULL)'''


class Phone:
    """What happens on the phones and at WhatsApp."""

    def __init__(self, store):
        self.store, self.count = store, 0
        store.mkdir()
        self.db(TABLE)
        self.db(GROUPS)

    def db(self, *query):
        with closing(sqlite3.connect(self.store / 'wacli.db')) as db, db:
            db.execute(*query)

    def write(self, text=None, sound=None, chat=GROUP, me=0, at=NOON, picture=None):
        self.count += 1
        if sound or picture:
            (self.store / f'm{self.count}.sound').write_bytes(sound or picture)
        self.db('INSERT INTO messages (chat_jid, msg_id, ts, from_me, text, media_type) VALUES (?, ?, ?, ?, ?, ?)', (chat, f'm{self.count}', int(at), me, text, 'audio' if sound else 'image' if picture else None))
        return f'm{self.count}'

    def group(self, jid=GROUP, name='Family', created=1, parent=0, left=None):
        self.db('INSERT INTO groups VALUES (?, ?, NULL, ?, ?, NULL, ?, 1)', (jid, name, created, parent, left))

    def touch(self, name):
        (self.store / name).touch()

    @property
    def sent(self):
        file = self.store / 'sent'
        return [json.loads(line) for line in file.read_text().splitlines()] if file.exists() else []

    @property
    def fetched(self):
        file = self.store / 'fetched'
        return file.read_text().split() if file.exists() else []


@pytest.fixture
def wa(tmp_path, monkeypatch):
    program = tmp_path / 'bin' / 'wacli'
    program.parent.mkdir()
    program.write_text(WACLI)
    program.chmod(0o755)
    run = Path(tempfile.mkdtemp(dir='/tmp'))             # the name of a socket must be short
    store = tmp_path / 'whatsapp'
    phone = Phone(store)
    box = subprocess.Popen([sys.executable, Path(__file__).parents[2] / 'system' / 'homecore-whatsapp.py', program, run / 'door'], env=os.environ | {'STATE_DIRECTORY': str(store), 'RUNTIME_DIRECTORY': str(run)})
    monkeypatch.setattr(whatsapp, 'BOX', run / 'box')
    until(whatsapp.installed)
    monkeypatch.setattr(whatsapp, 'ogg', lambda sound: b'ogg of ' + sound)
    monkeypatch.setattr(whatsapp, 'number', None)
    yield phone
    whatsapp.stop()
    box.terminate()
    box.wait()
    shutil.rmtree(run)


@pytest.fixture
def api(wa, api):
    return api


def until(check):
    for _ in range(200):
        if check():
            return
        time.sleep(.05)
    raise AssertionError('This did not happen within 10 seconds')


ask = lambda api: api.post('/api/voice/chats/code', json={'person': PERSON}).status_code
code = lambda api: api.get('/api/voice/chats/code').json()
pick = lambda api, group=GROUP: api.put('/api/voice/chats/code', json={'group': group}).status_code
circle = lambda api: api.state()['chats'][PERSON]
messages = lambda api: api.get('/api/voice/messages', params={'person': PERSON}).json()


def sign_in(api, wa):
    """The phone with the spare number scans the code."""
    assert ask(api) == 204
    until(lambda: code(api)['qr'])
    assert code(api)['own'] and code(api)['status'] == 'wait'
    wa.touch('scanned')
    until(lambda: code(api)['status'] == 'groups')


def connect(api, wa):
    wa.group()
    sign_in(api, wa)
    assert code(api)['groups'] == [{'id': GROUP, 'name': 'Family'}] and pick(api) == 204
    until(lambda: circle(api)['open'])


def test_the_spare_number_signs_in_then_the_group_is_chosen(api, wa):
    assert circle(api) is None
    ask(api)
    until(lambda: code(api)['qr'])
    assert '<svg' in code(api)['qr']
    api.delete('/api/voice/chats/code')
    wa.group(name='', created=3)
    wa.group(OTHER, 'Friends', created=5)
    wa.group('9@g.us', 'A community', created=6, parent=1)
    wa.group('8@g.us', 'Left long ago', created=7, left=8)
    sign_in(api, wa)
    assert code(api)['groups'] == [{'id': OTHER, 'name': 'Friends'}, {'id': GROUP, 'name': 'Group without a name'}]
    assert pick(api, '9@g.us') == 404 and pick(api) == 204 and code(api)['status'] == 'done'
    until(lambda: circle(api) == {'group': 'Group without a name', 'open': True, 'signed_out': False})
    assert not any(secret in json.dumps(api.state()) for secret in (GROUP, OWN))


def test_voice_messages_go_both_ways(api, wa):
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    connect(api, wa)
    until(lambda: wa.sent)
    assert wa.sent == [[GROUP, (b'ogg of ' + SOUND).decode('latin-1')]]
    wa.write(sound=b'not in the group', chat='49999@s.whatsapp.net')
    wa.write(sound=b'another group', chat=OTHER)
    wa.write(sound=b'the child', me=1)
    wa.write(sound=b'long ago', at=NOON - 9000)
    wa.write('only text')
    wa.write(sound=VOICE)
    until(lambda: len(messages(api)) == 2)
    time.sleep(2.5)
    new = [m for m in messages(api) if not m['from_tv']]
    assert len(new) == 1 and new[0]['seconds'] == 3
    sound = api.get(f'/api/voice/messages/{new[0]["id"]}/sound')
    assert sound.content == VOICE and sound.headers['content-type'] == 'audio/ogg'
    assert next(m for m in messages(api) if m['from_tv'])['delivered'] and len(wa.sent) == 1


def test_a_message_that_only_became_readable_later(api, wa):
    connect(api, wa)
    wa.write('(message)')
    wa.write(sound=VOICE)
    until(lambda: len(messages(api)) == 1)
    (wa.store / 'm1.sound').write_bytes(VOICE)
    wa.db("UPDATE messages SET text = NULL, media_type = 'audio' WHERE msg_id = 'm1'")
    until(lambda: len(messages(api)) == 2)


def test_a_message_waits_while_there_is_no_connection(api, wa):
    connect(api, wa)
    wa.touch('broken')
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    until(lambda: chats.links[PERSON]['later'])
    assert not messages(api)[0]['delivered']
    (wa.store / 'broken').unlink()
    api.wait(2)
    until(lambda: wa.sent)


def test_whatsapp_ends_the_connection(api, wa):
    connect(api, wa)
    wa.touch('ended')
    until(lambda: circle(api)['signed_out'])
    assert ask(api) == 204
    until(lambda: code(api)['qr'])
    wa.touch('scanned')
    until(lambda: code(api)['status'] == 'done')            # the group is still known
    until(lambda: circle(api)['open'])


def test_closing_the_page_ends_the_sign_in(api, wa):
    for wait in (0, .5):
        ask(api)
        time.sleep(wait)
        api.delete('/api/voice/chats/code')
    time.sleep(1)
    assert not (wa.store / 'running').exists() and not whatsapp.number
    sign_in(api, wa)


def test_a_valid_sign_in_is_never_thrown_away(api, wa):
    (wa.store / 'session.db').write_text(OWN)               # HomeCore could not read it before
    ask(api)
    until(lambda: code(api)['status'] == 'groups')
    assert (wa.store / 'session.db').read_text() == OWN


def test_without_the_program(api, monkeypatch):
    monkeypatch.setattr(whatsapp, 'BOX', Path('/nowhere'))
    assert ask(api) == 409


@pytest.fixture
def way_out(api, monkeypatch):
    """Opens the doors and tells who was reached. The Mac's proxy is pretend, it answers every address with its name."""
    run, reached = tempfile.mkdtemp(dir='/tmp'), []
    proxy = socket.create_server(('127.0.0.1', 0))

    def answers():
        while True:
            try:
                there = proxy.accept()[0]
            except OSError:
                return
            reached.append(there.recv(4096).split()[1].decode())
            there.sendall(b'HTTP/1.1 200 OK\r\n\r\nhello from WhatsApp')
            there.close()
    threading.Thread(target=answers, daemon=True).start()
    for app in door.SERVERS:
        os.mkdir(f'{run}/{app}')
    monkeypatch.setenv('HOMECORE_DOORS', run)
    monkeypatch.setattr(door.shutil, 'chown', lambda *_, **__: None)
    monkeypatch.setattr(door.network, 'read_proxy', proxy.getsockname)
    servers = api.run(door.open_doors)

    def go(request, app='whatsapp'):
        with socket.socket(socket.AF_UNIX) as s:
            s.settimeout(5)
            s.connect(f'{run}/{app}/door')
            s.sendall(request.encode() + b'\r\n\r\n')
            return b''.join(iter(lambda: s.recv(4096), b'')).decode()
    go.reached = reached
    yield go
    for server in servers:
        api.run(server.close)
    proxy.close()
    shutil.rmtree(run)


@pytest.mark.parametrize('host', ['web.whatsapp.com', 'mmg.whatsapp.net', 'media-hkg4-1.cdn.whatsapp.net', 'whatsapp.com'])
def test_the_door_leads_to_whatsapp(way_out, host):
    assert way_out(f'CONNECT {host}:443 HTTP/1.1').endswith('hello from WhatsApp')
    assert way_out.reached == [f'{host}:443']


@pytest.mark.parametrize('request_', ['CONNECT evil.example:443 HTTP/1.1', 'CONNECT evilwhatsapp.com:443 HTTP/1.1', 'CONNECT whatsapp.com.evil.example:443 HTTP/1.1', 'CONNECT web.whatsapp.com:80 HTTP/1.1',
                                      'CONNECT 127.0.0.1:8000 HTTP/1.1', 'CONNECT web.whatsapp.com\r\n@evil.example:443 HTTP/1.1', 'GET http://web.whatsapp.com/ HTTP/1.1', 'nonsense'])
def test_the_door_leads_nowhere_else(way_out, request_):
    assert way_out(request_).startswith('HTTP/1.1 403')
    assert not way_out.reached


@pytest.mark.parametrize('host', ['short.weixin.qq.com:80', 'szlong.weixin.qq.com:443', 'sgshort.wechat.com:80'])
def test_the_other_door_leads_to_wechat_without_the_proxy(way_out, monkeypatch, host):
    reached = []

    async def open_connection(*where):
        reached.append(where)
        raise ConnectionError                   # no test may reach the internet
    monkeypatch.setattr(door.asyncio, 'open_connection', open_connection)
    way_out(f'CONNECT {host} HTTP/1.1', 'wechat')
    assert reached == [tuple(host.split(':'))] and not way_out.reached


@pytest.mark.parametrize('request_', ['CONNECT evil.example:443 HTTP/1.1', 'CONNECT evilweixin.qq.com:443 HTTP/1.1', 'CONNECT weixin.qq.com.evil.example:443 HTTP/1.1', 'CONNECT short.weixin.qq.com:22 HTTP/1.1',
                                      'CONNECT mail.qq.com:443 HTTP/1.1', 'CONNECT web.whatsapp.com:443 HTTP/1.1', 'CONNECT :443 HTTP/1.1', 'CONNECT 127.0.0.1:80 HTTP/1.1', 'CONNECT [::1]:80 HTTP/1.1'])
def test_the_other_door_leads_nowhere_else(way_out, request_):
    assert way_out(request_, 'wechat').startswith('HTTP/1.1 403')


def test_the_phone_comes_in_only_while_somebody_signs_in(api, monkeypatch):
    run, port = tempfile.mkdtemp(dir='/tmp'), 18050
    box = socket.socket(socket.AF_UNIX)
    box.bind(f'{run}/phone')
    box.listen()
    monkeypatch.setattr(door, 'PHONE', f'{run}/phone')
    monkeypatch.setattr(door, 'SIGN_IN', port)
    way = door.front_door()
    api.run(way.__aenter__)
    with socket.create_connection(('127.0.0.1', port), 5) as phone:
        there = box.accept()[0]
        there.sendall(b'token')
        there.close()
        phone.settimeout(5)
        assert phone.recv(100) == b'token'
    api.run(way.__aexit__, None, None, None)
    with pytest.raises(ConnectionError):
        socket.create_connection(('127.0.0.1', port), 5)
    box.close()
    shutil.rmtree(run)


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
said = lambda caplog: [r.getMessage() for r in caplog.records if 'icture' in r.getMessage()]


def test_pictures_of_the_group_go_to_photos(photos, api, wa):
    connect(api, wa)
    wa.write(picture=JPEG, chat='49999@s.whatsapp.net')     # not in the group
    wa.write(picture=JPEG, chat=OTHER)
    wa.write(picture=JPEG, me=1)
    wa.write(picture=JPEG, at=NOON - 9000)                  # long ago
    wa.db('UPDATE messages SET deleted_at = 1 WHERE msg_id = ?', (wa.write(picture=JPEG),))      # taken back
    wa.write('only text')
    ids = [wa.write(picture=JPEG), wa.write(picture=JPEG + b' two'), wa.write('with words', picture=PNG, at=NOON + 1)]      # two were sent together, in the same second
    until(lambda: len(kept(photos)) == 3)
    time.sleep(1)                                           # five more looks
    assert kept(photos) == {name('.jpg'): JPEG, name('_2.jpg'): JPEG + b' two', name('.png', NOON + 1): PNG}
    assert wa.fetched == ids and chats.links[PERSON]['photos'] == ids and not wa.sent      # each once, and nothing goes back to the group
    picture = api.get('/api/media/file', params={'path': f'Photos/Family/{PERSON}/{name(".png", NOON + 1)}'})
    assert picture.content == PNG and picture.headers['content-type'] == 'image/png'


def test_voice_messages_come_as_before_with_pictures_in_between(photos, api, wa, caplog):
    caplog.set_level(logging.WARNING, 'uvicorn.error')
    connect(api, wa)
    wa.write(sound=VOICE)
    wa.write(picture=JPEG)
    gone = wa.write(picture=JPEG, at=NOON + 1)
    (wa.store / f'{gone}.sound').unlink()                   # WhatsApp has it no more
    wa.write(picture=b'<html>', at=NOON + 2)                # no picture
    wa.write(picture=JPEG + bytes(21 * 2 ** 20), at=NOON + 3)       # too large
    wa.write(sound=VOICE)
    wa.write(picture=PNG, at=NOON + 4)
    until(lambda: len(messages(api)) == 2 and len(chats.links[PERSON].get('photos', [])) == 5)
    assert [m['seconds'] for m in messages(api)] == [3, 3] and sorted(chats.links[PERSON]['seen']) == ['m1', 'm6']
    assert kept(photos) == {name('.jpg'): JPEG, name('.png', NOON + 4): PNG} and wa.fetched.count(gone) == 3       # three looks, then it is left out
    assert sorted(said(caplog)) == ['A picture from WhatsApp was not kept: OSError', 'A picture from WhatsApp was not kept: ValueError']       # the log says each once
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    until(lambda: wa.sent)


def test_pictures_wait_for_their_folder(family, api, wa, caplog):
    """Before system/deploy.sh has made Photos/Family: the voice messages come, the log says it once, and no picture is fetched or lost."""
    caplog.set_level(logging.WARNING, 'uvicorn.error')
    connect(api, wa)
    picture = wa.write(picture=JPEG)
    wa.write(sound=VOICE)
    until(lambda: messages(api))
    time.sleep(1.5)
    assert len(said(caplog)) == 1 and 'HomeCore may not write' in said(caplog)[0] and picture not in wa.fetched
    family.mkdir()
    until(lambda: kept(family / PERSON) == {name('.jpg'): JPEG})
    assert len(messages(api)) == 1
