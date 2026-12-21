"""The gate, seen by a stranger on the home Wi-Fi, by a website open in the TV's browser, and by a paired phone."""
import asyncio

import pytest
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient

import homecore

PI = 'http://192.168.1.5:8000'
TASK = {'title': 'Buy milk'}


def stranger(ip='192.168.1.66', host='192.168.1.5:8000'):
    return TestClient(homecore.app, base_url=f'http://{host}', client=(ip, 5000))


def raw(api, path, client='192.168.1.66', host='192.168.1.5:8000'):
    """A request exactly as written. The test client tidies '..' away before it sends, an attacker does not."""
    sent, asked = [], []

    async def call():
        async def receive():
            if asked:
                await asyncio.sleep(60)              # nothing more comes, and the asker stays for the answer
            asked.append(1)
            return {'type': 'http.request', 'body': b'', 'more_body': False}

        async def send(message):
            sent.append(message)
        await homecore.app({'type': 'http', 'asgi': {'version': '3.0'}, 'http_version': '1.1', 'method': 'GET', 'scheme': 'http', 'path': path, 'raw_path': path.encode(),
                            'query_string': b'', 'root_path': '', 'headers': [(b'host', host.encode())], 'client': (client, 5000), 'server': ('192.168.1.5', 8000)}, receive, send)
    api.run(call)
    return sent[0]['status'], b''.join(m.get('body', b'') for m in sent[1:])


def test_a_stranger_gets_the_page_for_phones_and_nothing_else(api):
    for path in ('/phone/', '/phone/phone.js', '/phone/phone.css', '/fonts/MonaSans.ttf'):
        assert stranger().get(path).status_code == 200, path
    assert stranger().get('/phone', follow_redirects=False).status_code == 307      # typed by hand without the last stroke
    for path in ('/', '/index.html', '/app.js', '/img/night.jpg', '/img/family/list.json', '/phonebook', '/fontsx', '/api/state', '/api/devices', '/api/phone/upload?name=a.jpg&size=1',
                 '/api/weather/places?q=x', '/api/focus/summary', '/api/media/list?path=Photos', '/api/system', '/api/devices/pairs'):
        assert stranger().get(path).status_code == 401, path
    for call in (lambda c: c.post('/api/phone/type', json={'text': 'x'}), lambda c: c.put('/api/phone/upload?name=a.jpg', content=b'x'),
                 lambda c: c.post('/api/devices/code', json={'role': 'home'}), lambda c: c.delete('/api/devices/x'), lambda c: c.put('/api/agenda/link', json={'url': ''})):
        assert call(stranger()).status_code == 401
    assert not api.state()['devices']


def test_no_way_up_from_the_open_folders(api):
    """The file server follows '..', so '/phone/../app.js' is the TV's own app.js and '/fonts/../img/…' a family picture."""
    assert raw(api, '/phone/phone.js')[0] == 200 and raw(api, '/app.js', client='127.0.0.1', host='localhost')[0] == 200
    for path in ('/phone/../app.js', '/fonts/../app.js', '/phone/../img/family/list.json', '/phone/../../api/state', '/api/devices/pair/../../state', '/phone/..', '/fonts/x/../../index.html'):
        status, body = raw(api, path)
        assert status == 404 and not body, path
    assert raw(api, '/phone/../app.js', client='127.0.0.1', host='localhost')[0] == 404      # nobody needs such a path, the TV neither


def test_a_stranger_cannot_send_much(api):
    pair = lambda **k: stranger().post('/api/devices/pair', **k).status_code
    assert pair(json={'code': '000000', 'name': 'x'}) == 410                # read, and no code is on the TV
    assert pair(json={'code': '000000', 'name': 'x' * 3000}) == 413         # not read at all
    assert pair(content=(part for part in [b'{"code": "000000",', b'"name": "x"}']), headers={'content-type': 'application/json'}) == 413      # no length given


def test_websites_in_the_tvs_browser_cannot_change_anything(api):
    """They can send requests to localhost in the TV's name. The browser adds who asks, and only HomeCore's own page and the TV's extension may."""
    add = lambda origin, **k: api.post('/api/focus/tasks', json=TASK, headers={'origin': origin} if origin else {}, **k).status_code
    for origin in ('https://www.netflix.com', 'http://evil.example', 'http://localhost:9999', 'http://localhost.evil.example', 'https://evil.example/http://localhost', 'null', ''):
        assert api.post('/api/focus/tasks', json=TASK, headers={'origin': origin}).status_code == 403, origin
    for call in (api.put, api.patch, api.delete, api.options):
        assert call('/api/focus/tasks/1', headers={'origin': 'https://evil.example'}).status_code == 403
    assert api.post('/api/network/speed', headers={'origin': 'https://evil.example'}).status_code == 403      # no body, so the browser asks nobody first
    assert api.state()['focus']['tasks'] == []
    assert api.get('/api/state', headers={'origin': 'https://evil.example'}).status_code == 200          # reading changes nothing, and the browser does not show them the answer
    assert add('http://localhost') == 201                                   # HomeCore's own page
    assert add('chrome-extension://abcdefghijklmnopabcdefghijklmnop') == 201 # the TV's extension
    assert add(None) == 201                                                 # the Pi's own services say nothing
    assert len(api.state()['focus']['tasks']) == 3


def test_websites_cannot_show_homecore_inside_themselves(api):
    frame = lambda site, dest='iframe': api.get('/', headers={'sec-fetch-dest': dest, 'sec-fetch-site': site}).status_code
    assert [frame('cross-site'), frame('same-site'), frame('cross-site', 'embed'), frame('cross-site', 'object')] == [403] * 4
    assert frame('same-origin') == 200 and frame('cross-site', 'document') == 200 and frame('none', 'document') == 200      # a link to HomeCore still opens it


def test_websites_in_a_phones_browser_cannot_use_its_pairing(api, phone):
    type_ = lambda origin: phone.post('/api/phone/type', json={'text': 'x'}, headers={'origin': origin} if origin else {}).status_code
    assert type_(PI) == 200 and type_(None) == 200
    # The extension's origin only counts on the TV itself.
    assert [type_('https://evil.example'), type_('http://192.168.1.5'), type_('http://192.168.1.5:8001'), type_('null'), type_('chrome-extension://abcdefghijklmnop')] == [403] * 5
    with pytest.raises(WebSocketDisconnect) as refused:
        with phone.websocket_connect('ws://192.168.1.5:8000/api/events', headers={'origin': 'chrome-extension://abcdefghijklmnop'}) as ws: ws.receive_json()
    assert refused.value.code == 1008
    with api.websocket_connect('ws://localhost/api/events', headers={'origin': 'chrome-extension://abcdefghijklmnop'}) as ws:
        assert 'system' in ws.receive_json()


def test_a_phone_of_the_house_reaches_its_parts_only(api, phone):
    assert set(phone.get('/api/state').json()) == {'focus', 'voice', 'weather', 'agenda', 'phone', 'tvtime'}
    with phone.websocket_connect('ws://192.168.1.5:8000/api/events', headers={'origin': PI}) as ws:
        assert set(ws.receive_json()) == {'focus', 'voice', 'weather', 'agenda', 'phone', 'tvtime'}
    assert phone.post('/api/focus/tasks', json=TASK).status_code == 201 and phone.post('/api/phone/type', json={'text': 'x'}).status_code == 200
    # The gate lets these through, whether their part is built or not.
    for call in (lambda: phone.get('/api/weather/places?q=x'), lambda: phone.put('/api/weather/place', json={}), lambda: phone.put('/api/agenda/link', json={'url': ''}), lambda: phone.get('/api/phone/upload?name=a.jpg&size=1')):
        assert call().status_code not in (401, 403)
    for path in ('/api/system', '/api/watch', '/api/watch/now', '/api/dashboard', '/api/media/list?path=Photos', '/api/media/file?path=Photos/a.jpg', '/api/chats', '/api/devices',
                 '/api/network', '/api/ads', '/api/family/bedtime', '/api/memories/random', '/api/phonebook', '/api/focusx', '/', '/app.js', '/img/night.jpg', '/img/family/list.json'):
        assert phone.get(path).status_code == 403, path
    for call in (lambda: phone.post('/api/devices/code', json={'role': 'home'}), lambda: phone.put('/api/dashboard', json={'family_mode': True}), lambda: phone.post('/api/watch/now', json={}),
                 lambda: phone.post('/api/system/restart', json={'what': 'pi'}), lambda: phone.post('/api/voice/chats/code', json={'app': 'WeChat'})):
        assert call().status_code == 403
    [mine] = api.state()['devices']
    assert phone.delete(f"/api/devices/{mine['id']}").status_code == 403 and len(api.state()['devices']) == 1


def test_a_grandparents_phone_stays_as_it_was(api, family_phone):
    assert set(family_phone.get('/api/state').json()) == {'voice'}
    for call in (lambda: family_phone.post('/api/phone/type', json={'text': 'x'}), lambda: family_phone.put('/api/phone/upload?name=a.jpg', content=b'x'), lambda: family_phone.get('/api/weather/places?q=x'),
                 lambda: family_phone.put('/api/agenda/link', json={'url': ''}), lambda: family_phone.post('/api/focus/tasks', json=TASK), lambda: family_phone.get('/api/system')):
        assert call().status_code == 403
    assert family_phone.get('/phone/').status_code == 200


def test_a_removed_phone_hears_nothing_more(api, phone):
    with phone.websocket_connect('ws://192.168.1.5:8000/api/events', headers={'origin': PI}) as ws:
        assert ws.receive_json()['focus']['tasks'] == []
        api.post('/api/focus/tasks', json=TASK)
        while not (ws.receive_json())['focus']['tasks']: pass
        api.delete(f"/api/devices/{api.state()['devices'][0]['id']}")
        api.post('/api/focus/tasks', json={'title': 'A secret'})
        with pytest.raises(WebSocketDisconnect) as closed:
            while 'A secret' not in str(ws.receive_json()): pass
        assert closed.value.code == 1008
    assert phone.get('/api/state').status_code == 401


def test_the_code_on_the_tv(api):
    c = TestClient(homecore.app, base_url='http://localhost:8113', client=('127.0.0.1', 5000)).post('/api/devices/code', json={'role': 'home'}).json()
    assert c['url'].startswith('http://') and c['url'].endswith(':8113/phone/') and len(c['code']) == 6        # the port the TV itself uses
    assert c['qr'].startswith('<svg viewBox="0 0 ') and 'width=' not in c['qr'] and '<script' not in c['qr']    # goes into the TV's page as it is
    assert stranger().post('/api/devices/pair', json={'code': c['code'], 'name': '   '}).status_code == 200
    assert [d['name'] for d in api.state()['devices']] == ['Phone']


def test_nobody_from_outside_the_home_gets_anything(api):
    """The Pi has no public address. If it ever gets one, the pairing page stays at home."""
    for ip in ('8.8.8.8', '100.72.1.1', '2001:4860:4860::8888', 'not an address'):
        for path in ('/phone/', '/fonts/MonaSans.ttf', '/api/state'):
            assert stranger(ip).get(path).status_code == 403, (ip, path)
        assert stranger(ip).post('/api/devices/pair', json={'code': '000000', 'name': 'x'}).status_code == 403
    assert stranger('10.0.0.7').get('/phone/').status_code == 200
