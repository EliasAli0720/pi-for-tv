import pytest
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient

import core
import homecore

START = {'category': 'Reading', 'planned_min': 50}


def test_the_tv_never_keeps_an_old_interface(api):
    first = api.get('/app.js')
    assert first.headers['cache-control'] == 'no-cache'
    assert first.headers['cross-origin-resource-policy'] == 'same-origin'
    assert api.get('/app.js', headers={'if-none-match': first.headers['etag']}).status_code == 304


def test_data_survives_a_restart(api):
    api.post('/api/focus/sessions', json=START); api.wait(10)
    api.run(core.open_db, core.DATA / 'homecore.db', [])
    assert api.state()['focus']['session']['elapsed_s'] == 600


def test_live_updates(api):
    with api.websocket_connect('ws://localhost/api/events', headers={'origin': 'http://localhost'}) as ws:
        assert ws.receive_json()['focus']['session'] is None
        api.post('/api/focus/sessions', json=START)
        while not (m := ws.receive_json())['focus']['session']: pass
        assert m['focus']['session']['category'] == 'Reading'


def test_other_websites_cannot_use_the_service(api):
    assert api.get('/api/state', headers={'host': 'evil.example'}).status_code == 401
    with pytest.raises(WebSocketDisconnect) as refused:
        with api.websocket_connect('ws://localhost/api/events', headers={'origin': 'https://evil.example'}) as ws: ws.receive_json()
    assert refused.value.code == 1008
    r = api.post('/api/focus/sessions', content='{"category":"Reading","planned_min":5}', headers={'content-type': 'text/plain'})
    assert r.status_code == 422 and api.state()['focus']['session'] is None


def test_daily_backup_can_be_restored_and_old_ones_go(api):
    api.post('/api/focus/sessions', json=START); api.wait(10)
    for _ in range(20):
        api.wait(24 * 60); api.run(homecore.focus.tick); api.run(homecore.backup); api.run(homecore.backup)      # tick: the loop does it once a second
    copies = sorted((core.DATA / 'backups').iterdir())
    assert len(copies) == 14 and copies[-1].name == 'homecore-2027-01-04.db'
    api.run(core.open_db, copies[-1], [])
    assert api.get('/api/focus/summary?days=30').json()[-21]['categories'] == {'Reading': 50}


def stranger(ip='192.168.1.66', host='192.168.1.5:8000'):
    return TestClient(homecore.app, base_url=f'http://{host}', client=(ip, 5000))


def test_unpaired_devices_get_nothing(api):
    for path in ('/api/state', '/api/focus/summary', '/api/devices', '/', '/app.js', '/phone/../app.js', '/api/nonsense'):
        assert stranger().get(path).status_code == 401, path
    # Claiming to be the TV does not help.
    assert stranger(host='localhost').get('/api/state').status_code == 401
    assert stranger().get('/api/state', headers={'x-forwarded-for': '127.0.0.1', 'authorization': 'Bearer x'}).status_code == 401
    assert stranger().post('/api/devices/code', json={'role': 'home'}).status_code == 401
    with pytest.raises(WebSocketDisconnect):
        with stranger().websocket_connect('/api/events') as ws: ws.receive_json()


def test_paired_phone_is_limited_and_can_be_removed(api, phone):
    assert phone.get('/api/state').status_code == 200
    assert phone.post('/api/focus/sessions', json=START).status_code == 201
    assert phone.get('/api/system').status_code == 403 and phone.post('/api/devices/code', json={'role': 'home'}).status_code == 403
    [d] = api.state()['devices']
    assert d['name'] == 'Phone' and 'token' not in str(d)
    api.delete(f"/api/devices/{d['id']}")
    assert phone.get('/api/state').status_code == 401


def test_a_grandparent_only_reaches_voice_messages(api, family_phone):
    assert set(family_phone.get('/api/state').json()) == {'voice'}
    with family_phone.websocket_connect('ws://192.168.1.5:8000/api/events') as ws:
        assert set(ws.receive_json()) == {'voice'}
    assert family_phone.get('/api/focus/summary').status_code == 403
    assert family_phone.post('/api/focus/sessions', json=START).status_code == 403


def test_code_is_limited(api):
    pair = lambda code: stranger().post('/api/devices/pair', json={'code': code, 'name': 'x'}).status_code
    assert pair('000000') == 410
    code = api.post('/api/devices/code', json={'role': 'home'}).json()['code']
    wrong = f'{(int(code) + 1) % 10 ** 6:06}'
    assert [pair(wrong) for _ in range(5)] == [403] * 5 and pair(code) == 410      # blocked after five tries
    code = api.post('/api/devices/code', json={'role': 'home'}).json()['code']
    api.wait(6); assert pair(code) == 410                                          # too old
    code = api.post('/api/devices/code', json={'role': 'home'}).json()['code']
    assert pair(code) == 200 and pair(code) == 410                                 # works once
