import socket
import threading

import pytest

import ads
import core


@pytest.fixture
def server(monkeypatch):
    """A DNS server that answers with the addresses in the returned dict."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(('127.0.0.1', 0))
    monkeypatch.setattr(ads, 'DNS', s.getsockname())
    names = {}

    def serve():
        while True:
            try:
                q, who = s.recvfrom(512)
            except OSError:
                return
            name, at = [], 12
            while q[at]:
                name.append(q[at + 1:at + 1 + q[at]].decode()); at += q[at] + 1
            ip = names.get('.'.join(name))
            answer = b'\xc0\x0c\0\1\0\1\0\0\0\x0a\0\4' + socket.inet_aton(ip) if ip else b''
            s.sendto(q[:2] + b'\x81\x80\0\1' + (b'\0\1' if ip else b'\0\0') + b'\0\0\0\0' + q[12:] + answer, who)
    threading.Thread(target=serve, daemon=True).start()
    yield names
    s.close()


def test_filter_is_measured(server):
    assert ads.measure() is None                                    # answers, but knows no site
    server.update({ads.NORMAL: '1.2.3.4', ads.BLOCKED: '5.6.7.8'})
    assert ads.measure() == 'open'
    server[ads.BLOCKED] = '0.0.0.0'
    assert ads.measure() == 'filtering'


def test_no_server(monkeypatch):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.bind(('127.0.0.1', 0))
        free = s.getsockname()
    monkeypatch.setattr(ads, 'DNS', free)
    assert ads.measure() is None


def test_switch(api):
    assert api.state()['ads']['on'] is True
    api.put('/api/ads', json={'on': False})
    assert api.state()['ads']['on'] is False and (core.DATA / 'ads-filter').read_text() == 'off'
    api.put('/api/ads', json={'on': True})
    assert (core.DATA / 'ads-filter').read_text() == 'on'


def test_counts_per_day(api, tmp_path, monkeypatch):
    monkeypatch.setattr(ads, 'LOG', tmp_path / 'blocked.log')
    api.run(ads.read_log)                                           # no file yet
    ads.LOG.write_text('[d]\t192.168.1.9\ta.com\ta.com\n[d]\t127.0.0.1\tdoubleclick.net\tdoubleclick.net\n[d]\t192.168.1.9\tb.com\tb.com\n'); api.run(ads.read_log); api.run(ads.read_log)
    with ads.LOG.open('a') as f: f.write('c\n')
    api.run(ads.read_log)
    api.post('/api/ads/blocked', json={'count': 5}); api.post('/api/ads/blocked', json={'count': 2})
    assert api.post('/api/ads/blocked', json={'count': -1}).status_code == 422
    assert (api.state()['ads']['home'], api.state()['ads']['tv']) == (3, 7)
    ads.LOG.rename(tmp_path / 'old'); ads.LOG.write_text('d\n'); api.run(ads.read_log)      # a new file after rotation
    assert api.state()['ads']['home'] == 4
    api.wait(24 * 60)
    assert (api.state()['ads']['home'], api.state()['ads']['tv']) == (0, 0)
