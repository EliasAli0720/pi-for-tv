from datetime import datetime

import pytest
from fastapi.testclient import TestClient

import core
import homecore

NOON = datetime(2026, 12, 15, 12).timestamp()


@pytest.fixture
def api(tmp_path, monkeypatch):
    """The whole backend with an empty database, as seen by the TV. The clock stands still until api.wait(minutes)."""
    monkeypatch.setattr(core, 'DATA', tmp_path)
    monkeypatch.setattr(homecore.system, 'state', lambda: {'temp_c': 50})
    monkeypatch.setattr(homecore.ads, 'measure', lambda: None)      # there is no DNS filter on this computer
    monkeypatch.delattr(homecore.network, 'run')                    # no test may reach the internet
    clock = {'t': NOON}
    monkeypatch.setattr(core, 'now', lambda: clock['t'])
    with TestClient(homecore.app, base_url='http://localhost', client=('127.0.0.1', 5000)) as c:
        c.clock = clock
        c.wait = lambda minutes: clock.update(t=clock['t'] + minutes * 60)
        c.run = lambda f, *a: c.portal.call(f, *a)        # runs f where the service runs, use it for direct calls
        c.state = lambda: c.get('/api/state').json()
        yield c


def pair(api, role, name, ip):
    code = api.post('/api/devices/code', json={'role': role}).json()['code']
    c = TestClient(homecore.app, base_url='http://192.168.1.5:8000', client=(ip, 5000))
    assert c.post('/api/devices/pair', json={'code': code, 'name': name}).status_code == 200
    return c


@pytest.fixture
def phone(api):
    """The paired phone of someone who lives here."""
    return pair(api, 'home', 'Phone', '192.168.1.9')


@pytest.fixture
def family_phone(api):
    """The paired phone of a grandparent, which only gets voice messages."""
    return pair(api, 'family', 'Grandparent', '192.168.1.10')
