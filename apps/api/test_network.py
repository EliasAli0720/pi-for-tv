import asyncio
import socket
import time
from concurrent.futures import ThreadPoolExecutor

import pytest

import core
import network

ROUTES = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n'
HOME = ROUTES + 'wlan0\t00000000\t0100007F\t0003\t0\t0\t600\t00000000\t0\t0\t0\n'       # the router is this computer, which answers
OK, LOGIN = b'HTTP/1.1 204 No Content\r\n\r\n', b'HTTP/1.1 200 OK\r\n\r\n<html>Please log in</html>'
ERROR = b'HTTP/1.1 502 Bad Gateway\r\n\r\n'


def trace(country):
    return f'HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\nfl=1\nip=203.0.113.7\nloc={country}\ntls=off\n'.encode()


async def hang(writer):
    await asyncio.sleep(3600)


async def drip(writer):
    """Sends something all the time, but never finishes a line."""
    while True:
        writer.write(b'H'); await writer.drain(); await asyncio.sleep(.02)


async def endless_line(writer):
    while True:
        writer.write(b'x' * 65536); await writer.drain()


@pytest.fixture(autouse=True)
def quiet(monkeypatch, tmp_path):
    """No check starts by itself, nothing is left from the test before, and no address leads to the internet."""
    for name, value in {'FIRST_CHECK': 3600, 'TIMEOUT': .3, 'measured': None, 'checked': None, 'outage': None, 'testing': None,
                        'ENVIRONMENT': tmp_path / 'environment', 'ROUTES': tmp_path / 'route',
                        'DOMESTIC': ('http://127.0.0.1:1/',), 'FOREIGN': ('http://foreign.test/',), 'TRACE': 'http://trace.test/',
                        'DOWNLOAD': 'http://download.test/'}.items():
        monkeypatch.setattr(network, name, value)
    connect = asyncio.open_connection

    async def local_only(host, port):
        if host != '127.0.0.1':
            await asyncio.sleep(3600)           # like a computer that sleeps or is not there
        return await connect(host, port)
    monkeypatch.setattr(asyncio, 'open_connection', local_only)


@pytest.fixture
def net(api, monkeypatch, tmp_path):
    """Fake servers. An answer is what a server sends back, or a function that writes it."""
    def server(answer_to):
        async def handle(reader, writer):
            try:
                target = (await reader.readline()).split()[1].decode()
                net.asked.append(target)
                answer = answer_to(target)
                if isinstance(answer, bytes):
                    writer.write(answer)
                else:
                    await answer(writer)
            except (ConnectionError, IndexError):
                pass
            finally:
                writer.close()
        return api.run(lambda: asyncio.start_server(handle, '127.0.0.1', 0)).sockets[0].getsockname()[1]

    class net:
        asked = []

        def domestic(*answers):
            ports = [server(lambda target, a=a: a) for a in answers]
            monkeypatch.setattr(network, 'DOMESTIC', tuple(f'http://127.0.0.1:{p}/generate_204' for p in ports))

        def proxy(foreign=OK, exit=trace('JP'), download=ERROR, host='127.0.0.1', port=None):
            port = port or server(lambda target: foreign if 'foreign' in target else exit if 'trace' in target else download)
            (tmp_path / 'environment').write_text(f'LANG=C\n# BEGIN pitv-proxy\nhttp_proxy=http://{host}:{port}\nhttps_proxy=http://x:1\n# END pitv-proxy\n')

        def no_proxy():
            (tmp_path / 'environment').write_text('LANG=C\n')

        def routes(text):
            (tmp_path / 'route').write_text(text)

        def check():
            api.run(network.check)
            return api.state()['network']
    net.server = server
    net.routes(HOME)
    net.domestic(OK)
    return net


def closed_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def test_nothing_is_claimed_before_the_first_check(api):
    n = api.state()['network']
    assert n['verdict'] is None and n['checked'] is None and n['speed'] is None and n['outages'] == []


def test_foreign_sites_work_and_the_exit_is_abroad(api, net, monkeypatch):
    net.proxy()
    monkeypatch.setattr(network, 'TRACE', f'http://127.0.0.1:{net.server(lambda target: trace("CN"))}/trace')
    n = net.check()
    assert (n['verdict'], n['domestic'], n['foreign'], n['link'], n['checked']) == ('ok', 'yes', 'yes', 'wifi', core.now())
    assert (n['country'], n['exit']) == ('CN', 'JP')
    assert '203.0.113.7' not in str(n) and '127.0.0.1' not in str(n)              # addresses are neither shown nor kept


def test_exit_country_is_unknown_when_the_page_is_wrong(net):
    net.proxy(exit=LOGIN); assert net.check()['exit'] is None
    net.proxy(exit=hang); assert net.check()['exit'] is None


@pytest.mark.parametrize('verdict, setup', [
    ('mac_off', lambda net: net.proxy(host='192.0.2.1', port=7891)),
    ('clashx_off', lambda net: net.proxy(port=closed_port())),
    ('vpn_down', lambda net: net.proxy(foreign=ERROR)),
    ('vpn_down', lambda net: net.proxy(foreign=hang)),
    ('vpn_down', lambda net: net.proxy(foreign=drip)),
    ('vpn_down', lambda net: net.proxy(foreign=endless_line)),
    ('vpn_down', lambda net: net.proxy(foreign=LOGIN)),
    ('domestic_only', lambda net: net.no_proxy()),
    ('login', lambda net: (net.domestic(LOGIN, LOGIN), net.no_proxy())),
    ('login', lambda net: (net.domestic(LOGIN), net.proxy(foreign=hang))),
    ('no_internet', lambda net: (net.domestic(hang, hang), net.proxy(host='192.0.2.1', port=7891))),
    ('no_internet', lambda net: (net.domestic(hang), net.routes(ROUTES), net.proxy(foreign=ERROR))),      # the Mac answers
    ('no_network', lambda net: (net.domestic(hang), net.routes(ROUTES), net.no_proxy())),
    ('no_network', lambda net: (net.domestic(hang), net.routes(HOME.replace('0100007F', '010200C0')), net.no_proxy())),
])
def test_every_failure_has_its_own_verdict_and_takes_limited_time(net, verdict, setup):
    setup(net)
    start = time.monotonic()
    assert net.check()['verdict'] == verdict
    assert time.monotonic() - start < 1.5


def test_one_broken_check_address_is_not_an_outage(net, monkeypatch):
    net.domestic(hang, OK); net.no_proxy()
    assert net.check()['domestic'] == 'yes'
    net.proxy(); monkeypatch.setattr(network, 'FOREIGN', ('http://trace.test/', 'http://foreign.test/'))
    assert net.check()['verdict'] == 'ok'


def test_proxy_is_read_again_for_every_check(net):
    net.proxy(); assert net.check()['verdict'] == 'ok'
    net.no_proxy(); assert net.check()['verdict'] == 'domestic_only'


def test_router_is_found_in_the_routing_table(net):
    net.routes(ROUTES + 'eth0\t00000000\t0101A8C0\t0003\t0\t0\t700\t00000000\t0\t0\t0\n'
               'wlan0\t00000000\t0132A8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0\nwlan0\t0032A8C0\t00000000\t0001\t0\t0\t600\t00FFFFFF\t0\t0\t0\n')
    assert network.read_gateway() == ('wlan0', '192.168.50.1')
    net.routes(ROUTES); assert network.read_gateway() is None
    network.ROUTES.unlink(); assert network.read_gateway() is None


def test_screens_are_told_only_about_changes(api, net, monkeypatch):
    told = []
    monkeypatch.setattr(core, 'changed', lambda: told.append(1))
    net.proxy(); net.check(); api.wait(1); n = net.check()
    assert len(told) == 1 and n['checked'] == core.now()
    net.proxy(foreign=ERROR); net.check()
    assert len(told) == 2


def test_outages_are_kept_with_their_first_cause(api, net):
    net.proxy(foreign=ERROR); assert net.check()['outages'] == []                 # never worked since the start, so it did not go down
    net.proxy(); net.check(); api.wait(1)
    net.proxy(port=closed_port()); start = core.now(); assert net.check()['since'] == start
    api.wait(10); net.proxy(foreign=ERROR); net.check(); api.wait(2)
    net.proxy(); n = net.check()
    assert n['outages'] == [{'start': start, 'end': start + 720, 'verdict': 'clashx_off'}] and n['since'] is None


def test_only_the_newest_outages_are_kept(api, net):
    def many():
        for _ in range(25):
            network.remember('ok', 'mac_off'); api.wait(1); network.remember('mac_off', 'ok'); api.wait(1)
    api.run(many)
    outages = api.state()['network']['outages']
    assert len(outages) == 20 and outages[0]['end'] == core.now() - 60


def test_an_old_check_proves_nothing(api, net):
    net.proxy(); net.check(); api.wait(6)
    assert api.state()['network']['verdict'] is None


def test_checks_repeat_sooner_after_a_failure_and_stop_when_cancelled(monkeypatch):
    waits, results = [], iter(['ok', 'mac_off', 'ok'])
    sleep = asyncio.sleep

    async def fake_check(): network.measured = {'verdict': next(results)}

    async def fake_sleep(seconds):
        waits.append(seconds)
        await sleep(3600 if len(waits) == 4 else 0)

    async def main():
        task = asyncio.create_task(network.run())
        while len(waits) < 4: await sleep(0)
        task.cancel()
        with pytest.raises(asyncio.CancelledError): await task
    monkeypatch.setattr(network, 'check', fake_check); monkeypatch.setattr(asyncio, 'sleep', fake_sleep)
    asyncio.run(main())
    assert waits == [network.FIRST_CHECK, 60, 15, 60]


def test_a_check_can_be_cancelled_while_servers_hang(net):
    net.domestic(hang); net.proxy(foreign=hang, exit=hang)

    async def main():
        task = asyncio.create_task(network.check())
        await asyncio.sleep(.1); task.cancel()
        with pytest.raises(asyncio.CancelledError): await task
    asyncio.run(main())
    assert network.measured is None


def download(size=1000, pause=.01):
    """Sends data until the other side has enough. download.sent counts it."""
    async def send(writer):
        writer.write(b'HTTP/1.1 200 OK\r\n\r\n')
        while True:
            writer.write(b'x' * size); await writer.drain(); send.sent += size
            await asyncio.sleep(pause)
    send.sent = 0
    return send


def test_speed_test_stops_at_the_time_limit(api, net, monkeypatch):
    monkeypatch.setattr(network, 'SPEED_SECONDS', 1.3)
    slow = download(); net.proxy(download=slow); net.check()
    start = time.monotonic()
    n = api.post('/api/network/speed').json()
    assert 1.2 < time.monotonic() - start < 2
    assert n['testing'] is None and n['speed']['at'] == core.now() and 0 < n['speed']['mbit'] <= slow.sent * 8 / 1e6
    assert n['verdict'] == 'slow'                                                # foreign sites answer, but not fast enough for video


def test_speed_test_stops_at_the_size_limit(api, net, monkeypatch):
    monkeypatch.setattr(network, 'SPEED_BYTES', 300_000)
    fast = download(65536, 0); net.proxy(download=fast); net.check()
    start = time.monotonic()
    n = api.post('/api/network/speed').json()
    assert time.monotonic() - start < 2 and 300_000 <= fast.sent < 10_000_000     # more than the limit only in the buffers of the system
    assert n['speed']['mbit'] > 5 and n['verdict'] == 'ok'


def test_speed_test_counts_a_stalled_download_to_the_end(api, net, monkeypatch):
    async def stall(writer):
        writer.write(b'HTTP/1.1 200 OK\r\n\r\n' + b'x' * 125_000); await hang(writer)
    monkeypatch.setattr(network, 'SPEED_SECONDS', 1)
    net.proxy(download=stall); net.check()
    assert .9 < api.post('/api/network/speed').json()['speed']['mbit'] < 1.1     # 1 Mbit in 1 s, not in the first instant


@pytest.mark.parametrize('answer', [ERROR, hang, b''])
def test_no_speed_is_claimed_without_data(api, net, monkeypatch, answer):
    monkeypatch.setattr(network, 'SPEED_SECONDS', .3)
    net.proxy(download=answer); net.check()
    n = api.post('/api/network/speed').json()
    assert n['speed'] == {'mbit': None, 'at': core.now()} and n['verdict'] == 'ok'


def test_only_one_speed_test_at_a_time_with_progress(api, net, monkeypatch):
    monkeypatch.setattr(network, 'SPEED_SECONDS', 1.5)
    net.proxy(download=download()); net.check()
    with ThreadPoolExecutor() as pool:
        first = pool.submit(api.post, '/api/network/speed')
        while not (api.state()['network']['testing'] or {}).get('elapsed_s'): time.sleep(.05)
        assert api.state()['network']['testing']['mbit'] > 0
        second = api.post('/api/network/speed')
        assert second.status_code == 409 and 'already' in second.json()['detail']
        net.proxy(foreign=ERROR); assert net.check()['verdict'] == 'ok'          # the test fills the line, so this is no outage
        assert first.result().status_code == 200
    assert api.state()['network']['testing'] is None


def test_speed_test_needs_a_working_route(api, net):
    assert api.post('/api/network/speed').status_code == 409
    net.proxy(foreign=ERROR); net.check()
    assert api.post('/api/network/speed').status_code == 409 and 'http://download.test/' not in net.asked


def test_speed_is_kept_after_a_restart_but_judged_only_for_an_hour(api, net):
    net.proxy(); net.check()
    api.run(core.save_setting, 'network_speed', f'{{"mbit": 1.2, "at": {core.now()}}}')
    api.run(core.open_db, core.DATA / 'homecore.db', [])
    assert api.state()['network']['verdict'] == 'slow'
    api.wait(61); n = net.check()
    assert n['verdict'] == 'ok' and n['speed']['mbit'] == 1.2


def test_only_the_tv_sees_the_network(phone):
    assert 'network' not in phone.get('/api/state').json() and phone.post('/api/network/speed').status_code == 403
