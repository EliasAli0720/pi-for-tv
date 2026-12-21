import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import pytest

import core
import dictation
import voice

SOUND = voice.WEBM + b'hello'
MOMS = "Mom's side"


def talk(api, person=MOMS, sound=SOUND, seconds=3):
    return api.post('/api/voice/messages', params={'person': person, 'seconds': seconds}, content=sound)


def messages(api, person=MOMS):
    return api.get('/api/voice/messages', params={'person': person}).json()


def test_three_circles_and_their_pictures(api):
    circles = api.state()['voice']['people']
    assert [(c['name'], c['app'], c['picture']) for c in circles] == [(MOMS, 'WeChat', 'circles/moms-side'), ("Dad's side", 'WhatsApp', 'circles/dads-side'), ('Mom and Dad', 'WeChat', 'circles/mom-and-dad')]
    assert {c['unheard'] for c in circles} == {0}
    put = lambda person, picture: api.put('/api/voice/picture', json={'person': person, 'picture': picture}).status_code
    assert put(MOMS, '0123abcd-0') == 200 and put('Mom and Dad', '0123abcd-1') == 200
    assert [c['picture'] for c in api.state()['voice']['people']] == ['faces/0123abcd-0', 'circles/dads-side', 'faces/0123abcd-1']
    assert put('Stranger', '0123abcd-0') == 404 and put(MOMS, '../../secret') == 422


def test_the_first_picture_comes_back_and_the_child_has_one(api):
    put = lambda person, picture: api.put('/api/voice/picture', json={'person': person, 'picture': picture}).status_code
    assert api.state()['voice']['me'] is None
    assert put('Mom and Dad', '0123abcd-1') == 200 and put('me', '0123abcd-2') == 200
    assert api.state()['voice']['me'] == 'faces/0123abcd-2'
    assert put('Mom and Dad', None) == 200
    parents = api.state()['voice']['people'][2]
    assert parents['picture'] == parents['original'] == 'circles/mom-and-dad' and api.state()['voice']['me'] == 'faces/0123abcd-2'
    assert put('me', None) == 200 and api.state()['voice']['me'] is None


def test_a_message_from_the_tv_is_kept_and_waits_for_delivery(api):
    id = talk(api, seconds=4.2).json()['id']
    [m] = messages(api)
    assert (m['id'], m['from_tv'], m['seconds'], m['delivered']) == (id, True, 4.2, None)
    assert api.state()['voice']['people'][0]['unheard'] == 0
    r = api.get(f'/api/voice/messages/{id}/sound')
    assert r.content == SOUND and r.headers['content-type'] == 'audio/webm'


def test_an_answer_is_new_until_it_is_heard(api):
    id = api.run(voice.save, MOMS, SOUND, 5, False)
    assert api.state()['voice']['people'][0]['unheard'] == 1
    assert api.put(f'/api/voice/messages/{id}/heard').status_code == 200
    first = messages(api)[0]['heard']
    api.wait(5)
    api.put(f'/api/voice/messages/{id}/heard')
    assert messages(api)[0]['heard'] == first
    assert api.state()['voice']['people'][0]['unheard'] == 0


def test_the_newest_message_comes_first(api):
    a = talk(api).json()['id']
    api.wait(1)
    b = talk(api).json()['id']
    assert [m['id'] for m in messages(api)] == [b, a]


def test_wrong_messages_are_refused_and_leave_nothing(api, monkeypatch):
    assert talk(api, person='Stranger').status_code == 404
    assert talk(api, sound=b'<html>').status_code == 415
    assert talk(api, sound=b'').status_code == 415
    assert talk(api, seconds=0).status_code == 422
    monkeypatch.setattr(voice, 'LARGEST', 5)
    assert talk(api).status_code == 413
    assert messages(api) == []
    assert not (core.DATA / 'voice').exists()


def test_missing_message_and_missing_sound(api):
    assert api.get('/api/voice/messages/nothing/sound').status_code == 404
    assert api.put('/api/voice/messages/nothing/heard').status_code == 404
    id = talk(api).json()['id']
    (core.DATA / 'voice' / f'{id}.webm').unlink()
    assert api.get(f'/api/voice/messages/{id}/sound').json()['detail'] == 'The sound of this message is missing'


def test_talking_with_the_remote(api):
    start = lambda: api.post('/api/voice/remote', json={'start': True}).status_code
    level = lambda v: api.post('/api/voice/remote', json={'level': v}).status_code
    sound = lambda: api.post('/api/voice/remote/sound', params={'seconds': 2.5}, content=SOUND)
    assert start() == 409                                   # another app is on the screen
    with api.websocket_connect('ws://localhost/api/events') as tv:
        tv.receive_json()
        next_talk = lambda: next(m['talk'] for m in iter(tv.receive_json, None) if 'talk' in m)
        assert start() == 204 and next_talk() == {'start': True}
        assert sound().status_code == 409                   # the TV did not say for whom
        api.put('/api/voice/to', params={'person': MOMS})
        assert level(.4) == 204 and next_talk() == {'level': .4}
        assert level(0) == 204 and next_talk() == {'level': 0}        # a pause while talking
        assert sound().status_code == 201 and next_talk() == {'saved': MOMS}
        assert level(None) == 204 and next_talk() == {'level': None}
        start()                                             # the next message does not go to the last person by itself
        assert sound().status_code == 409
    assert [m['seconds'] for m in messages(api)] == [2.5]


def test_phones_do_not_reach_the_messages_yet(api, phone, family_phone):
    for p in (phone, family_phone):
        assert p.get('/api/voice/messages', params={'person': MOMS}).status_code == 403
        assert p.put('/api/voice/picture', json={'person': MOMS, 'picture': '0123abcd-0'}).status_code == 403


def test_leaving_homecore_on_the_tv_reaches_the_screen(api):
    with api.websocket_connect('ws://localhost/api/events') as tv:
        tv.receive_json()
        assert api.post('/api/voice/remote/away').status_code == 204
        assert tv.receive_json() == {'away': True}
    assert api.post('/api/voice/remote/away').status_code == 204       # a website is on the screen


def test_words_for_a_search(api, monkeypatch):
    """The browser extension listens for the music page, and only while that page is on the screen."""
    start = lambda: api.post('/api/voice/remote', json={'start': True}).status_code
    say = lambda: api.post('/api/voice/remote/sound', params={'seconds': 2}, content=SOUND).status_code
    with api.websocket_connect('ws://localhost/api/events', headers={'origin': 'chrome-extension://abc'}) as extension:
        extension.receive_json()
        next_talk = lambda: next(m['talk'] for m in iter(extension.receive_json, None) if 'talk' in m)
        extension.send_text('deaf'); extension.send_text('deaf')
        while start() != 409:
            pass
        extension.send_text('hears')
        while start() != 204:
            pass
        assert next_talk() == {'start': True}
        assert api.put('/api/voice/to').status_code == 204
        monkeypatch.setattr(dictation.shutil, 'which', lambda name: None)
        assert say() == 201 and next_talk() == {'problem': 'Dictation is not installed yet'}
        monkeypatch.setattr(dictation, 'recognize', lambda sound: 'Play Yellow by Coldplay.')
        assert say() == 201 and next_talk() == {'text': 'Yellow by Coldplay'}
    assert all(messages(api, c['name']) == [] for c in api.state()['voice']['people'])       # nothing is kept


@pytest.mark.parametrize('said, searched', [('Play.', 'Play'), ('Play, let it go.', 'let it go'), ('Put on some jazz', 'jazz'), ('Play me the song Hello', 'Hello'), ('Player', 'Player'), (' The wheels on the bus. ', 'The wheels on the bus'), ('', '')])
def test_command_words_are_not_searched(said, searched):
    assert dictation.clean(said) == searched


def test_debians_engine_until_the_good_one_is_installed(tmp_path, monkeypatch):
    tool = tmp_path / dictation.BASIC
    tool.write_text('#!/bin/sh\ncat > /dev/null\necho play yellow\necho by coldplay\n')
    tool.chmod(0o755)
    (tmp_path / 'ffmpeg').write_text('#!/bin/sh\ncat\n')
    (tmp_path / 'ffmpeg').chmod(0o755)
    monkeypatch.setenv('PATH', f'{tmp_path}:/usr/bin:/bin')
    assert dictation.recognize(SOUND) == 'play yellow by coldplay'


def test_the_engine_in_its_box(tmp_path, monkeypatch):
    """A pretend engine: the box gets the sound and nothing else, the first visit only loads the model."""
    folder, run = tmp_path / 'engine', tempfile.mkdtemp(dir='/tmp')
    (folder / 'python').mkdir(parents=True)
    (folder / 'python' / 'numpy.py').write_text('int16 = float32 = None\nclass Sound(bytes):\n    astype = lambda self, kind: self\n    __truediv__ = lambda self, n: self\nfrombuffer = lambda sound, kind: Sound(sound)')
    (folder / 'python' / 'sherpa_onnx.py').write_text('''
class Stream:
    def accept_waveform(self, rate, sound): self.result = type('Result', (), {'text': f'{len(sound)} bytes at {rate}'})
class OfflineRecognizer:
    from_transducer = classmethod(lambda cls, **parts: cls())
    create_stream = lambda self: Stream()
    decode_stream = lambda self, stream: None
''')
    box = subprocess.Popen([sys.executable, '-S', Path(__file__).parents[2] / 'system' / 'homecore-dictation.py', folder], env={'RUNTIME_DIRECTORY': run})
    monkeypatch.setattr(dictation, 'BOX', Path(run, 'box'))
    while not dictation.BOX.exists():
        time.sleep(.02)
    time.sleep(.1)
    assert dictation.hear() == '' and dictation.hear(b'1234') == '4 bytes at 16000'
    box.terminate()
    box.wait()
    with pytest.raises(dictation.Problem):
        dictation.hear(b'1234')
    shutil.rmtree(run)


def test_a_kept_message_stays_after_50_newer_ones(api):
    new = lambda: api.post('/api/voice/messages', params={'person': MOMS, 'seconds': 3}, content=SOUND).json()['id']
    story, forgotten = new(), new()
    version = api.state()['voice']['version']
    assert api.put(f'/api/voice/messages/{story}/kept').status_code == api.put(f'/api/voice/messages/{story}/kept').status_code == 204
    assert api.state()['voice']['version'] != version
    for _ in range(50):
        new()
    found = messages(api, MOMS)
    assert len(found) == 51 and found[-1]['id'] == story and [m['id'] for m in found if m['kept']] == [story]
    assert forgotten not in [m['id'] for m in found]
    assert api.put('/api/voice/messages/nothing/kept').status_code == 404
    assert api.delete(f'/api/voice/messages/{story}/kept').status_code == 204
    assert len(messages(api, MOMS)) == 50


def test_an_open_page_learns_of_every_change(api):
    version = lambda: api.state()['voice']['version']
    seen = [version()]
    id = api.post('/api/voice/messages', params={'person': "Mom's side", 'seconds': 3}, content=SOUND).json()['id']
    seen.append(version())
    api.put(f'/api/voice/messages/{id}/heard')
    seen.append(version())
    assert len(set(seen)) == 3
