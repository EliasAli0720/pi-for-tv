"""Measured state of the internet connection and the VPN route.

Domestic sites work directly. Foreign sites need the HTTP proxy that the Pi gets on the home Wi-Fi (system/50-pitv-proxy).
Nothing is called connected because a program runs, only because an answer came back.
"""
import asyncio
import json
import os
import re
import socket
import struct
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException

import core

router = APIRouter(prefix='/api/network')
SCHEMA = '''
-- From the first failed check until foreign sites answered again. No end: HomeCore stopped before that.
CREATE TABLE IF NOT EXISTS outages (start REAL NOT NULL, end REAL, verdict TEXT NOT NULL);
'''
ENVIRONMENT = Path(os.environ.get('PITV_ENVFILE', '/etc/environment'))
ROUTES = Path('/proc/net/route')

# All answer 204 without content. The second address is asked only if the first one fails.
DOMESTIC = ('http://connect.rom.miui.com/generate_204', 'http://connectivitycheck.platform.hicloud.com/generate_204')
FOREIGN = ('http://www.google.com/generate_204', 'http://www.youtube.com/generate_204')    # sites that need the route where it is needed, unlike gstatic.com
TRACE = 'http://speed.cloudflare.com/cdn-cgi/trace'                                        # has a line like loc=CN
SPEED_SECONDS, SPEED_BYTES = 10, 8_000_000
DOWNLOAD = f'http://speed.cloudflare.com/__down?bytes={SPEED_BYTES}'                       # same host, so the same route as TRACE

TIMEOUT = 5                                     # seconds for one answer
FIRST_CHECK, EVERY, EVERY_WHEN_DOWN = 5, 60, 15
VIDEO_MBIT = 5                                  # smooth 1080p

measured = None                                 # the last check
checked = None                                  # its time
outage = None                                   # start of the current outage
testing = None                                  # the running speed test: {'elapsed_s', 'mbit'}


def read_proxy():
    """(host, port) or None. Read every time, because it changes with the Wi-Fi."""
    try:
        found = re.search(r'^http_proxy="?http://([^:/"\s]+):(\d{1,5})', ENVIRONMENT.read_text(), re.M)
    except OSError:
        return None
    return found and (found[1], int(found[2]))


def read_gateway():
    """(network card, router address) of the default route, or None."""
    try:
        rows = [line.split() for line in ROUTES.read_text().splitlines()[1:]]
    except OSError:
        return None
    routes = [(int(r[6]), r[0], socket.inet_ntoa(struct.pack('<L', int(r[2], 16)))) for r in rows if r[1] == r[7] == '00000000']
    return min(routes)[1:] if routes else None


@asynccontextmanager
async def get(url, proxy=None, seconds=None):
    """Gives the status and the body to read from. One time limit covers everything, also a server that sends very slowly."""
    parts = urlsplit(url)
    host, port = proxy or (parts.hostname, parts.port or 80)
    async with asyncio.timeout(seconds or TIMEOUT):
        reader, writer = await asyncio.open_connection(host, port)
        try:
            target = url if proxy else url.split(parts.netloc, 1)[1]
            writer.write(f'GET {target} HTTP/1.0\r\nHost: {parts.netloc}\r\n\r\n'.encode())
            first = await reader.readline()
            if not first:
                raise ConnectionError('Closed without an answer')
            status = re.match(rb'HTTP/1\.\d (\d{3})', first)
            while (await reader.readline()).strip():
                pass
            yield status and int(status[1]), reader
        finally:
            writer.close()


async def knock(address):
    """'open', 'closed' (the machine answers, but nothing listens there) or 'silent'. None without an address."""
    if not address:
        return None
    try:
        async with asyncio.timeout(TIMEOUT):
            _, writer = await asyncio.open_connection(*address)
        writer.close()
        return 'open'
    except ConnectionRefusedError:
        return 'closed'
    except OSError:
        return 'silent'


async def answers(urls, proxy=None):
    """'yes', 'wrong' if something else answers in their place (a login page, an error from the proxy), or 'no'."""
    result = 'no'
    for url in urls:
        try:
            async with get(url, proxy) as (status, _):
                if status == 204:
                    return 'yes'
                result = 'wrong'
        except (OSError, ValueError):           # ValueError: an endless line, so not a web server
            pass
    return result


async def country(proxy=None):
    """Where foreign sites see us. The page also contains the IP address, which is not kept."""
    try:
        async with get(TRACE, proxy) as (_, body):
            async for text in body:
                if found := re.match(rb'loc=([A-Z]{2})\s*$', text):
                    return found[1].decode()
    except (OSError, ValueError):
        pass
    return None


async def router_answers(gateway):
    for port in (80, 53) if gateway else ():
        if await knock((gateway[1], port)) != 'silent':
            return True
    return False


def judge(m):
    """One verdict for all measurements. The TV has a sentence for each."""
    if m['foreign'] == 'yes':
        return 'ok'
    if m['domestic'] == 'wrong':
        return 'login'
    if m['domestic'] == 'no':
        return 'no_internet' if m['router'] or m['proxy'] in ('open', 'closed') else 'no_network'
    return {None: 'domestic_only', 'silent': 'mac_off', 'closed': 'clashx_off', 'open': 'vpn_down'}[m['proxy']]


def remember(before, verdict):
    """Keeps when foreign sites stopped working and came back. An outage counts only if they worked before."""
    global outage
    if before == 'ok' and verdict != 'ok':
        outage = core.now()
        with core.transaction() as db:
            db.execute('INSERT INTO outages VALUES (?, NULL, ?)', (outage, verdict))
            db.execute('DELETE FROM outages WHERE start NOT IN (SELECT start FROM outages ORDER BY start DESC LIMIT 20)')
    elif outage and verdict == 'ok':
        core.db.execute('UPDATE outages SET end = ? WHERE start = ?', (core.now(), outage))
        outage = None


async def check():
    global measured, checked
    proxy, gateway = read_proxy(), read_gateway()
    names = ('router', 'domestic', 'proxy', 'foreign', 'country', 'exit')
    m = dict(zip(names, await asyncio.gather(router_answers(gateway), answers(DOMESTIC), knock(proxy),
                                             answers(FOREIGN, proxy), country(), country(proxy))))
    if testing:                                 # the speed test fills the line, so a missing answer proves nothing
        return
    m |= {'link': gateway and ('wifi' if gateway[0].startswith('wl') else 'cable'), 'verdict': judge(m)}
    remember(measured and measured['verdict'], m['verdict'])
    before, measured, checked = measured, m, core.now()
    if m != before:
        core.changed()


async def run():
    await asyncio.sleep(FIRST_CHECK)            # the Wi-Fi may still be connecting
    while True:
        await check()
        await asyncio.sleep(EVERY if measured['verdict'] == 'ok' else EVERY_WHEN_DOWN)


def state():
    speed = json.loads(core.setting('network_speed', 'null'))
    # An old check proves nothing, so without a recent one there is no verdict.
    result = measured if measured and abs(core.now() - checked) < 300 else {'verdict': None}
    if result['verdict'] == 'ok' and speed and speed['mbit'] is not None and speed['mbit'] < VIDEO_MBIT and core.now() - speed['at'] < 3600:
        result = result | {'verdict': 'slow'}
    return result | {'checked': checked, 'since': outage, 'speed': speed, 'testing': testing,
                     'outages': [dict(r) for r in core.db.execute('SELECT * FROM outages ORDER BY start DESC')]}


@router.post('/speed')
async def measure_speed():
    """Downloads on the route to foreign sites until the time or the size limit. Answers when it is finished."""
    global testing
    if testing:
        raise HTTPException(409, 'The speed is being measured already')
    if not measured or measured['verdict'] != 'ok':
        raise HTTPException(409, 'Foreign sites do not answer, so there is no speed to measure')
    testing = {'elapsed_s': 0, 'mbit': 0}
    core.changed()
    received = elapsed = 0
    try:
        async with get(DOWNLOAD, read_proxy(), SPEED_SECONDS) as (status, body):
            start = time.monotonic()
            while status == 200 and received < SPEED_BYTES and (data := await body.read(65536)):
                received += len(data)
                elapsed = time.monotonic() - start
                if elapsed >= testing['elapsed_s'] + 1:
                    testing = {'elapsed_s': int(elapsed), 'mbit': mbit(received, elapsed)}
                    core.changed()
    except (OSError, ValueError):               # usually the time limit, what arrived until then counts
        elapsed = received and time.monotonic() - start
    finally:
        testing = None
    core.save_setting('network_speed', json.dumps({'mbit': mbit(received, elapsed), 'at': core.now()}))
    core.changed()
    return state()


def mbit(size, seconds):
    return round(size * 8 / 1e6 / seconds, 2) if size else None             # None: the test server gave nothing, so no speed is known
