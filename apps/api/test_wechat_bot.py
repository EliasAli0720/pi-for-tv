"""The official way. Plays a whole conversation with a pretend WeChat server that checks what Tencent's protocol asks for. Never tested here: the real WeChat."""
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
import wechat_bot
from conftest import NOON
from test_voice import SOUND

pytest.importorskip('cryptography')
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

PERSON = "Mom's side"


class WeChat:
    """Answers like ilinkai.weixin.qq.com and its file server."""

    def __init__(self):
        self.inbox, self.sent, self.files = [], [], {}
        self.full = self.ended = False

    def aes(self, key):
        return Cipher(algorithms.AES(key), modes.ECB())

    def open(self, request, timeout):
        url, body = (request, None) if isinstance(request, str) else (request.full_url, request.data)
        parts = urllib.parse.urlsplit(url)
        ask, do = dict(urllib.parse.parse_qsl(parts.query)), parts.path.rsplit('/', 1)[1]
        headers = {} if isinstance(request, str) else {k.lower(): v for k, v in request.header_items()}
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
    monkeypatch.setattr(wechat_bot, 'SILK_BOX', box)
    monkeypatch.setattr(wechat_bot, 'web', server)
    monkeypatch.setattr(wechat_bot, 'mp3', lambda sound: b'mp3 of ' + sound)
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


@pytest.fixture
def connected(phone, tmp_path):
    """A phone that was connected before there were groups. HomeCore finds its file when it starts."""
    (tmp_path / 'chats').mkdir()
    (tmp_path / 'chats/old.json').write_text(json.dumps({
        'id': 'old', 'app': 'WeChat', 'person': PERSON, 'token': 'secret', 'base': 'https://ilinkai.weixin.qq.com', 'user': 'grandma', 'cursor': '', 'context': None,
        'since': NOON, 'wrote': 0, 'upto': 0, 'seen': [], 'signed_out': False, 'later': 0}))
    return phone


@pytest.fixture
def api(connected, api):
    return api


circle = lambda api: api.state()['chats'][PERSON]


def people(api):
    return next(p for p in api.state()['voice']['people'] if p['name'] == PERSON)


def test_it_is_still_connected(api):
    assert circle(api) == {'group': None, 'open': False, 'signed_out': False}
    assert 'secret' not in json.dumps(api.state())
    assert api.delete('/api/voice/chats', params={'person': PERSON}).status_code == 204
    assert circle(api) is None and not (core.DATA / 'chats/old.json').exists()


def test_voice_messages_go_both_ways(api, phone):
    waiting = api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND).json()['id']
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
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=1)
    until(lambda: circle(api)['open'])
    api.wait(25 * 60)
    assert not circle(api)['open']
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    time.sleep(2.2)
    assert not phone.sent
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=2)
    until(lambda: len(phone.sent) == 1)


def test_wechat_takes_no_more(api, phone):
    phone.full = True
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=1)
    until(lambda: circle(api)['open'])
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    until(lambda: not circle(api)['open'])
    assert not api.get('/api/voice/messages', params={'person': PERSON}).json()[0]['delivered']
    phone.full = False
    phone.write({'type': 1, 'text_item': {'text': 'hello'}}, id=2)
    until(lambda: len(phone.sent) == 1)


def test_wechat_ends_the_connection(api, phone):
    phone.ended = True
    until(lambda: circle(api)['signed_out'])


def test_the_sign_in_goes_only_to_wechat():
    for url in ('http://ilinkai.weixin.qq.com', 'https://weixin.qq.com.example.com', 'https://example.com/.weixin.qq.com'):
        with pytest.raises(ValueError):
            wechat_bot.trusted(url)


def test_a_damaged_sound(phone):
    phone.files['bad'] = phone.files.get('x', b'0' * 32)
    with pytest.raises(ValueError):
        wechat_bot.fetch({'encrypt_query_param': 'bad', 'aes_key': base64.b64encode(b'0' * 16).decode()})


def test_sound_nobody_knows():
    with pytest.raises(ValueError):             # never a message on the TV that does not play
        wechat_bot.playable(b'something new')


def test_bare_opus_becomes_ogg():
    packet = bytes([0x48, 1, 2, 3])             # 20 ms
    sound = wechat_bot.ogg(wechat_bot.OPUS + bytes([2, 1, 0]) + b'\x04\x00' + packet + b'\x00\x00' + b'\x04\x00' + packet)
    assert sound.count(b'OggS') == 5 and b'OpusHead' in sound
    assert int.from_bytes(sound[sound.rindex(b'OggS') + 6:][:8], 'little') == 3 * 960      # a lost piece keeps its time
