"""Plays a whole conversation with a pretend WeChat server that checks what Tencent's protocol asks for. Never tested here: the real WeChat."""
import base64
import hashlib
import io
import json
import socketserver
import threading
import time
import urllib.parse
from pathlib import Path

import pytest

import chats
import core
import wechat
from test_voice import SOUND

pytest.importorskip('cryptography')
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

PERSON = "Mom's side"


class WeChat:
    """Answers like ilinkai.weixin.qq.com and its file server."""

    def __init__(self):
        self.status, self.inbox, self.sent, self.files, self.asked = [], [], [], {}, []
        self.full = self.ended = False

    def aes(self, key):
        return Cipher(algorithms.AES(key), modes.ECB())

    def open(self, request, timeout):
        url, body = (request, None) if isinstance(request, str) else (request.full_url, request.data)
        parts = urllib.parse.urlsplit(url)
        ask, do = dict(urllib.parse.parse_qsl(parts.query)), parts.path.rsplit('/', 1)[1]
        headers = {} if isinstance(request, str) else {k.lower(): v for k, v in request.header_items()}
        self.asked.append((do, ask, headers))
        answer, reply = self.answer(do, ask, headers, body), {}
        if do == 'upload':
            reply, answer = {'x-encrypted-param': answer}, b''
        result = io.BytesIO(answer if isinstance(answer, bytes) else json.dumps(answer).encode())
        result.headers = reply
        return result

    def answer(self, do, ask, headers, body):
        if do == 'download':
            return self.files[ask['encrypted_query_param']]
        if do == 'upload':
            self.files[ask['filekey']] = body
            return ask['filekey']
        if do == 'get_bot_qrcode':
            assert ask == {'bot_type': '3'} and json.loads(body) == {'local_token_list': []} and 'authorization' not in headers
            return {'qrcode': 'key', 'qrcode_img_content': 'https://liteapp.weixin.qq.com/q/pretend'}
        if do == 'get_qrcode_status':
            assert ask['qrcode'] == 'key' and 'authorization' not in headers
            return self.status.pop(0) if self.status else {'status': 'wait'}
        assert headers['authorization'] == 'Bearer secret' and headers['authorizationtype'] == 'ilink_bot_token' and headers['ilink-app-clientversion'] == '132106'
        body = json.loads(body)
        assert body.pop('base_info')['channel_version'].startswith('2.4.10')
        if do == 'getupdates':
            if self.ended:
                return {'ret': -14}
            time.sleep(.02)
            new, self.inbox = self.inbox, []
            return {'ret': 0, 'msgs': new, 'get_updates_buf': body['get_updates_buf'] + 'x' * len(new)}
        if do == 'getuploadurl':
            self.upload = body
            return {'upload_param': 'param'}
        if do == 'sendmessage':
            if self.full:
                return {'ret': -2}
            self.sent.append(body['msg'])
        return {'ret': 0}

    def write(self, *items, id, user='grandma', type=1):
        self.inbox.append({'message_id': id, 'message_type': type, 'from_user_id': user, 'context_token': f'context {id}', 'item_list': items})

    def voice(self, sound):
        key, name, pad = b'0123456789abcdef', f'file{len(self.files)}', 16 - len(sound) % 16
        e = self.aes(key).encryptor()
        self.files[name] = e.update(sound + bytes([pad]) * pad) + e.finalize()
        return {'type': 3, 'voice_item': {'playtime': 4200, 'media': {'encrypt_query_param': name, 'aes_key': base64.b64encode(key.hex().encode()).decode()}}}


class Player(socketserver.StreamRequestHandler):
    """Pretends to be the SILK player in its box: half a second of silence for every message."""
    def handle(self):
        assert self.rfile.read() == SILK
        self.wfile.write(bytes(24000))


SILK = b'\x02#!SILK_V3 hello'


@pytest.fixture
def phone(monkeypatch, tmp_path_factory):
    server = WeChat()
    box = f'/tmp/{tmp_path_factory.mktemp("silk").name}-{time.time_ns()}'          # the name of a socket has to be short
    player = socketserver.ThreadingUnixStreamServer(box, Player)
    threading.Thread(target=player.serve_forever, args=(.05,), daemon=True).start()
    monkeypatch.setattr(wechat, 'SILK_BOX', box)
    monkeypatch.setattr(wechat, 'web', server)
    monkeypatch.setattr(wechat, 'mp3', lambda sound: b'mp3 of ' + sound)
    yield server
    player.shutdown()
    player.server_close()
    Path(box).unlink()


def until(check):
    for _ in range(200):
        if check():
            return
        time.sleep(.05)
    raise AssertionError('This did not happen within 10 seconds')


def connect(api, server, status=()):
    server.status = [*status, {'status': 'scaned'}, {'status': 'confirmed', 'bot_token': 'secret', 'ilink_bot_id': 'bot', 'baseurl': 'https://ilinkai.weixin.qq.com', 'ilink_user_id': 'grandma'}]
    assert api.post('/api/voice/chats/code', json={'person': PERSON}).status_code == 204
    until(lambda: api.get('/api/voice/chats/code').json()['status'] == 'done')


def people(api):
    return next(p for p in api.state()['voice']['people'] if p['name'] == PERSON)


def test_a_phone_is_connected_by_its_code(api, phone):
    api.post('/api/voice/chats/code', json={'person': PERSON})
    until(lambda: api.get('/api/voice/chats/code').json()['qr'])
    assert api.get('/api/voice/chats/code').json()['status'] == 'wait'
    assert '<svg' in api.get('/api/voice/chats/code').json()['qr']
    connect(api, phone)
    mine = api.state()['chats']['phones'][PERSON]
    assert len(mine) == 1 and not mine[0]['open'] and not mine[0]['signed_out']
    assert 'secret' not in json.dumps(api.state())
    file = core.DATA / 'chats' / f'{mine[0]["id"]}.json'
    assert file.stat().st_mode & 0o077 == 0
    assert api.delete(f'/api/voice/chats/{mine[0]["id"]}').status_code == 204
    assert not api.state()['chats']['phones'][PERSON] and not file.exists()


def test_the_number_from_the_phone(api, phone):
    phone.status = [{'status': 'need_verifycode'}]
    api.post('/api/voice/chats/code', json={'person': PERSON})
    until(lambda: api.get('/api/voice/chats/code').json()['status'] == 'pin')
    assert api.put('/api/voice/chats/code', json={'pin': 'abc'}).status_code == 422
    phone.status = [{'status': 'confirmed', 'bot_token': 'secret', 'ilink_user_id': 'grandma'}]
    api.put('/api/voice/chats/code', json={'pin': '1234'})
    until(lambda: api.get('/api/voice/chats/code').json()['status'] == 'done')
    assert phone.asked[-1][1].get('verify_code') == '1234' or any(a[1].get('verify_code') == '1234' for a in phone.asked)


def test_voice_messages_go_both_ways(api, phone):
    waiting = api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND).json()['id']
    connect(api, phone)
    time.sleep(.3)
    assert not phone.sent                       # WeChat allows nothing before they wrote
    phone.write(phone.voice(SILK), id=1)
    phone.write(phone.voice(b'from a stranger'), id=2, user='someone')
    phone.write({'type': 1, 'text_item': {'text': 'my own answer'}}, id=3, type=2)
    until(lambda: people(api)['unheard'] == 1)
    message = next(m for m in api.get('/api/voice/messages', params={'person': PERSON}).json() if not m['from_tv'])
    assert message['seconds'] == 4.2
    sound = api.get(f'/api/voice/messages/{message["id"]}/sound')
    assert sound.headers['content-type'] == 'audio/ogg' and b'OpusHead' in sound.content      # what the TV plays

    until(lambda: phone.sent)
    sent, item = phone.sent[0], phone.sent[0]['item_list'][0]
    assert sent['to_user_id'] == 'grandma' and sent['context_token'] == 'context 1' and item['type'] == 4
    sound, file = b'mp3 of ' + SOUND, item['file_item']
    assert file['file_name'].endswith('.mp3') and file['len'] == str(len(sound))
    assert phone.upload['rawfilemd5'] == hashlib.md5(sound).hexdigest() and phone.upload['rawsize'] == len(sound)
    d = phone.aes(bytes.fromhex(base64.b64decode(file['media']['aes_key']).decode())).decryptor()
    locked = phone.files[file['media']['encrypt_query_param']]
    assert len(locked) == phone.upload['filesize'] and (d.update(locked) + d.finalize()).startswith(sound)
    until(lambda: next(m for m in api.get('/api/voice/messages', params={'person': PERSON}).json() if m['id'] == waiting)['delivered'])
    time.sleep(2.2)
    assert len(phone.sent) == 1                 # never twice


def test_a_day_without_a_word_from_them(api, phone):
    connect(api, phone)
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=1)
    until(lambda: api.state()['chats']['phones'][PERSON][0]['open'])
    api.wait(25 * 60)
    assert not api.state()['chats']['phones'][PERSON][0]['open']
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    time.sleep(2.2)
    assert not phone.sent
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=2)
    until(lambda: len(phone.sent) == 1)


def test_wechat_takes_no_more(api, phone):
    connect(api, phone)
    phone.full = True
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=1)
    until(lambda: api.state()['chats']['phones'][PERSON][0]['open'])
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    until(lambda: not api.state()['chats']['phones'][PERSON][0]['open'])
    assert not api.get('/api/voice/messages', params={'person': PERSON}).json()[0]['delivered']
    phone.full = False
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=2)
    until(lambda: len(phone.sent) == 1)


def test_wechat_ends_the_connection(api, phone):
    connect(api, phone)
    phone.ended = True
    until(lambda: api.state()['chats']['phones'][PERSON][0]['signed_out'])


def test_the_sign_in_goes_only_to_wechat():
    for url in ('http://ilinkai.weixin.qq.com', 'https://weixin.qq.com.example.com', 'https://example.com/.weixin.qq.com'):
        with pytest.raises(ValueError):
            wechat.trusted(url)


def test_a_damaged_sound(phone):
    phone.files['bad'] = phone.files.get('x', b'0' * 32)
    with pytest.raises(ValueError):
        wechat.fetch({'encrypt_query_param': 'bad', 'aes_key': base64.b64encode(b'0' * 16).decode()})


def test_sound_nobody_knows():
    with pytest.raises(ValueError):             # never a message on the TV that does not play
        wechat.playable(b'something new')


def test_bare_opus_becomes_ogg():
    packet = bytes([0x48, 1, 2, 3])             # 20 ms
    sound = wechat.ogg(wechat.OPUS + bytes([2, 1, 0]) + b'\x04\x00' + packet + b'\x00\x00' + b'\x04\x00' + packet)
    assert sound.count(b'OggS') == 5 and b'OpusHead' in sound
    assert int.from_bytes(sound[sound.rindex(b'OggS') + 6:][:8], 'little') == 3 * 960      # a lost piece keeps its time


def test_phones_may_not_connect_others(phone, family_phone):
    assert family_phone.post('/api/voice/chats/code', json={'person': PERSON}).status_code == 403
    assert 'chats' not in family_phone.get('/api/state').json()


def test_the_command_line_tool(phone, tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(wechat.time, 'sleep', lambda seconds: None)
    monkeypatch.setattr('builtins.input', lambda question: '1234')
    phone.status = [{'status': 'need_verifycode'}, {'status': 'confirmed', 'bot_token': 'secret', 'ilink_user_id': 'grandma'}]
    wechat.main('account.json', 'login')
    assert 'Connected' in capsys.readouterr().out and any(a[1].get('verify_code') == '1234' for a in phone.asked)
    assert (tmp_path / 'account.json').stat().st_mode & 0o077 == 0

    def stop(a):                                # after the first answer, as Ctrl+C would
        stop.calls += 1
        if stop.calls > 1:
            raise KeyboardInterrupt
        return updates(a)
    stop.calls, updates = 0, wechat.updates
    monkeypatch.setattr(wechat, 'updates', stop)
    phone.write(phone.voice(SILK), id=1)
    with pytest.raises(KeyboardInterrupt):
        wechat.main('account.json', 'listen')
    assert '4 s' in capsys.readouterr().out and b'OpusHead' in next(tmp_path.glob('wechat-*.ogg')).read_bytes()

    (tmp_path / 'sound.webm').write_bytes(SOUND)
    wechat.main('account.json', 'send', 'sound.webm')
    assert phone.sent[0]['context_token'] == 'context 1'


def test_the_code_stays_until_wechat_says_it_is_old(api, phone, monkeypatch):
    phone.status = [{'status': 'wait'}] * 1000
    assert api.post('/api/voice/chats/code', json={'person': PERSON}).status_code == 204
    clock = iter(range(int(core.now()), 10 ** 11))
    monkeypatch.setattr(core, 'now', lambda: float(next(clock)))        # a real clock never stands still
    assert [api.get('/api/voice/chats/code').json()['status'] for _ in range(3)] == ['wait'] * 3
