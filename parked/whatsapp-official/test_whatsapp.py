"""WhatsApp with the real relay on this computer and a pretend Meta. Never tested here: the real WhatsApp."""
import hashlib
import hmac
import importlib.util
import io
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import pytest

import whatsapp
from test_voice import SOUND

PERSON, GRANDPA = "Dad's side", '4915112345678'
SECRETS = {'key': 'the key of the relay', 'verify': 'typed in at Meta', 'secret': 'the secret of the app'}
VOICE = b'OggS\0\4' + (3 * 48000).to_bytes(8, 'little') + b'three seconds'
spec = importlib.util.spec_from_file_location('relay', Path(__file__).parents[2] / 'system/whatsapp-relay.py')
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


class Meta:
    """Answers like graph.facebook.com, and delivers to the relay like Meta does."""

    def __init__(self, address):
        self.address, self.sounds, self.uploads, self.sent, self.error, self.count = address, {}, [], [], None, 0

    def call(self, url, token, data=None, kind='application/json', timeout=30):
        if url.startswith(self.address):
            return real(url, token, data, kind, timeout)
        assert token == 'token' and url.startswith('https://')
        if url.startswith('https://lookaside.fbsbx.com/'):
            return self.sounds[url.rsplit('/', 1)[1]]
        assert url.startswith('https://graph.facebook.com/v27.0/')
        do = url.rsplit('/', 1)[1]
        if do == 'media':
            assert kind.startswith('multipart/form-data; boundary=') and b'name="messaging_product"\r\n\r\nwhatsapp' in data and b'audio/ogg; codecs=opus' in data
            self.uploads.append(data)
            return json.dumps({'id': f'media{len(self.uploads)}'}).encode()
        if do == 'messages':
            if self.error:
                raise self.error
            self.sent.append(json.loads(data))
            return b'{"messages": [{"id": "wamid.1"}]}'
        return json.dumps({'url': f'https://lookaside.fbsbx.com/{do}'}).encode()

    def deliver(self, secret=SECRETS['secret'], number='111', **message):
        self.count += 1
        message = {'from': GRANDPA, 'id': f'wamid.in{self.count}', 'timestamp': '1797367279'} | message
        body = json.dumps({'object': 'whatsapp_business_account', 'entry': [{'changes': [{'field': 'messages', 'value': {'metadata': {'phone_number_id': number}, 'messages': [message]}}]}]}).encode()
        sign = 'sha256=' + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        with urllib.request.urlopen(urllib.request.Request(f'{self.address}/hook', body, {'X-Hub-Signature-256': sign})) as answer:
            return answer.status

    def say(self, words, **more):
        self.deliver(type='text', text={'body': words}, **more)

    def talk(self, sound=VOICE, **more):
        self.sounds['sound'] = sound
        self.deliver(type='audio', audio={'id': 'sound', 'voice': True}, **more)


real = whatsapp.call


@pytest.fixture
def meta(tmp_path, monkeypatch):
    server = relay.server(SECRETS, tmp_path / 'relay.db', 0, wait=.3)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    m = Meta(f'http://127.0.0.1:{server.server_port}')
    (tmp_path / 'settings').write_text(json.dumps({'token': 'token', 'number_id': '111', 'number': '15550001', 'relay': m.address, 'key': SECRETS['key']}))
    monkeypatch.setenv('SETTINGS', str(tmp_path / 'settings'))
    monkeypatch.setattr(whatsapp, 'call', m.call)
    monkeypatch.setattr(whatsapp, 'ogg', lambda sound: b'ogg of ' + sound)
    yield m
    server.shutdown()
    server.server_close()


@pytest.fixture
def api(meta, api):                             # the settings have to be there before the service starts
    return api


def until(check):
    for _ in range(200):
        if check():
            return
        time.sleep(.05)
    raise AssertionError('This did not happen within 10 seconds')


def connect(api, meta, **who):
    assert api.post('/api/voice/chats/code', json={'person': PERSON}).status_code == 204
    import chats
    meta.say(chats.code['word'], **who)
    until(lambda: api.get('/api/voice/chats/code').json()['status'] == 'done')


phones = lambda api: api.state()['chats']['phones'][PERSON]
messages = lambda api: api.get('/api/voice/messages', params={'person': PERSON}).json()


def test_a_phone_is_connected_by_writing_the_word(api, meta):
    meta.say('HomeCore 00000000')               # nobody asked for a code
    api.post('/api/voice/chats/code', json={'person': PERSON})
    assert '<svg' in api.get('/api/voice/chats/code').json()['qr']
    meta.say('HomeCore 1234')
    time.sleep(.8)
    assert api.get('/api/voice/chats/code').json()['status'] == 'wait' and not phones(api)
    connect(api, meta)
    assert [(p['app'], p['open']) for p in phones(api)] == [('WhatsApp', True)]
    assert GRANDPA not in json.dumps(api.state()) and api.state()['chats']['whatsapp']
    connect(api, meta)                          # the same phone again
    assert len(phones(api)) == 1


def test_the_word_is_valid_for_ten_minutes(api, meta):
    api.post('/api/voice/chats/code', json={'person': PERSON})
    import chats
    word = chats.code['word']
    api.wait(11)
    meta.say(word)
    time.sleep(.8)
    assert api.get('/api/voice/chats/code').json()['status'] == 'expired' and not phones(api)


def test_voice_messages_go_both_ways(api, meta):
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    connect(api, meta)
    until(lambda: meta.sent)
    assert meta.sent[0] == {'messaging_product': 'whatsapp', 'recipient_type': 'individual', 'to': GRANDPA, 'type': 'audio', 'audio': {'id': 'media1', 'voice': True}}
    assert b'ogg of ' + SOUND in meta.uploads[0]
    meta.talk(**{'from': '49999'})              # a stranger
    meta.talk(number='222')                     # for another number of the same account
    meta.talk(id='wamid.twice')
    meta.talk(id='wamid.twice')
    until(lambda: len(messages(api)) == 2)
    time.sleep(.8)
    new = [m for m in messages(api) if not m['from_tv']]
    assert len(new) == 1 and new[0]['seconds'] == 3
    sound = api.get(f'/api/voice/messages/{new[0]["id"]}/sound')
    assert sound.content == VOICE and sound.headers['content-type'] == 'audio/ogg'
    assert next(m for m in messages(api) if m['from_tv'])['delivered']


def test_after_a_day_it_waits(api, meta):
    connect(api, meta)
    meta.error = whatsapp.Closed()
    api.post('/api/voice/messages', params={'person': PERSON, 'seconds': 3}, content=SOUND)
    until(lambda: not phones(api)[0]['open'])
    assert not messages(api)[0]['delivered']
    meta.error = None
    meta.say('hello')
    until(lambda: meta.sent)


def test_not_set_up(api, meta, monkeypatch):
    monkeypatch.setenv('SETTINGS', '/nowhere')
    assert not api.state()['chats']['whatsapp']
    assert api.post('/api/voice/chats/code', json={'person': PERSON}).status_code == 409


def test_what_meta_answers(monkeypatch):
    def fail(code):
        def open(self, request, timeout):
            raise urllib.error.HTTPError(request.full_url, 400, 'Bad', {}, io.BytesIO(json.dumps({'error': {'code': code}}).encode()))
        monkeypatch.setattr(urllib.request.OpenerDirector, 'open', open)
        whatsapp.call('https://graph.facebook.com/v27.0/x', 'token')
    for code, error in ((131047, whatsapp.Closed), (190, whatsapp.SignedOut), (1, OSError)):
        with pytest.raises(error):
            fail(code)


def test_the_sound_comes_only_from_meta(monkeypatch):
    monkeypatch.setattr(whatsapp, 'call', lambda url, token, **_: b'{"url": "https://fbsbx.com.example.com/x"}')
    with pytest.raises(ValueError):
        whatsapp.fetch({'token': 'token'}, {'audio': {'id': 'x'}})


def test_the_relay_lets_nobody_else_in(meta):
    def status(path, body=None, **headers):
        try:
            with urllib.request.urlopen(urllib.request.Request(meta.address + path, body, headers)) as answer:
                return answer.status, answer.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()
    ask = lambda word: '/hook?' + urllib.parse.urlencode({'hub.mode': 'subscribe', 'hub.challenge': '42', 'hub.verify_token': word})
    assert status(ask(SECRETS['verify'])) == (200, b'42')
    assert status(ask('wrong'))[0] == 403
    assert status('/new?after=0')[0] == 403
    assert status('/new?after=0', Authorization='Bearer wrong')[0] == 403
    assert status('/hook', b'{}')[0] == 403
    with pytest.raises(urllib.error.HTTPError):
        meta.deliver(secret='not the secret of the app')
    assert json.loads(status('/new?after=0', Authorization=f'Bearer {SECRETS["key"]}')[1]) == {'events': [], 'last': 0}


def test_the_command_line_tool(meta, tmp_path, monkeypatch, capsys):
    monkeypatch.chdir(tmp_path)
    answers = json.loads((tmp_path / 'settings').read_text())
    monkeypatch.setenv('SETTINGS', str(tmp_path / 'new'))
    ask = lambda question: next(answers[name] for name, q in whatsapp.NEEDED.items() if question.startswith(q))
    monkeypatch.setattr('builtins.input', ask)
    monkeypatch.setattr('getpass.getpass', ask)
    whatsapp.main('setup')
    assert whatsapp.settings() == answers and (tmp_path / 'new').stat().st_mode & 0o077 == 0
    assert 'token' not in capsys.readouterr().out
    (tmp_path / 'sound.webm').write_bytes(SOUND)
    whatsapp.main('send', GRANDPA, 'sound.webm')
    assert meta.sent[0]['to'] == GRANDPA
    meta.talk()
    real_updates, calls = whatsapp.updates, []

    def once(*args):
        calls.append(1)
        if len(calls) > 1:
            raise KeyboardInterrupt
        return real_updates(*args)
    monkeypatch.setattr(whatsapp, 'updates', once)
    with pytest.raises(KeyboardInterrupt):
        whatsapp.main('listen')
    assert '3 s' in capsys.readouterr().out and next(tmp_path.glob('whatsapp-*.ogg')).read_bytes() == VOICE
