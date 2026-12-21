"""Ad and tracker filtering in two places: the TV browser (apps/tv-ui/extension) and the home's DNS (homecore-dns.service)."""
import asyncio
import os
import socket
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter
from pydantic import BaseModel, Field

import core

router = APIRouter(prefix='/api/ads')
SCHEMA = '''
CREATE TABLE IF NOT EXISTS ads_blocked (
    day TEXT NOT NULL, place TEXT NOT NULL CHECK (place IN ('tv', 'home')), count INTEGER NOT NULL, PRIMARY KEY (day, place));
'''
LOG = Path('/run/homecore-dns/blocked.log')     # one line per blocked name, kept in memory only
DNS = (os.environ.get('HOMECORE_DNS', '127.0.0.1'), 53)
BLOCKED, NORMAL = 'doubleclick.net', 'www.baidu.com'
dns = None                                      # measured: 'filtering', 'open' (answers without a filter) or None (no answer)


def lookup(name):
    """The IPv4 address that the DNS filter gives for a name, or None."""
    question = b''.join(bytes([len(p)]) + p.encode() for p in name.split('.')) + b'\0\0\1\0\1'
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(5)
        try:
            s.connect(DNS)
            s.send(b'HC\1\0\0\1\0\0\0\0\0\0' + question)
            answer = s.recv(4096)
        except OSError:
            return None
    # The first IPv4 record: type A, class IN, 4 bytes TTL, length 4.
    at = answer.find(b'\0\1\0\1', 12 + len(question))
    return socket.inet_ntoa(answer[at + 10:at + 14]) if at > 0 and answer[at + 8:at + 10] == b'\0\4' else None


def measure():
    if lookup(NORMAL) in (None, '0.0.0.0'):
        return None
    return 'filtering' if lookup(BLOCKED) == '0.0.0.0' else 'open'


def count(place, n):
    core.db.execute('INSERT INTO ads_blocked VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET count = count + excluded.count',
                    (f'{datetime.fromtimestamp(core.now()):%Y-%m-%d}', place, n))


def read_log():
    """Counts the lines added since the last time. The file starts again when it gets too big."""
    try:
        with LOG.open('rb') as f:
            inode = str(os.fstat(f.fileno()).st_ino)
            seen, _, at = core.setting('ads_log', '').partition(':')
            f.seek(int(at) if seen == inode else 0)
            n = sum(b'\t127.0.0.1\t' not in line for line in f.read().splitlines())      # the Pi's own check does not count
            core.save_setting('ads_log', f'{inode}:{f.tell()}')
    except OSError:
        return
    if n:
        count('home', n)


async def run():
    global dns
    while True:
        new = await asyncio.to_thread(measure)
        if new != dns:
            dns = new
            core.changed()
        for _ in range(6 if dns else 1):        # right after a start the DNS filter needs a few seconds
            read_log()
            await asyncio.sleep(10)


def is_on():
    return core.setting('ads', 'on') == 'on'


def state():
    today = dict(core.db.execute('SELECT place, count FROM ads_blocked WHERE day = ?',
                                 (f'{datetime.fromtimestamp(core.now()):%Y-%m-%d}',)).fetchall())
    return {'on': is_on(), 'dns': dns, 'tv': today.get('tv', 0), 'home': today.get('home', 0)}


class Switch(BaseModel):
    on: bool


class Blocked(BaseModel):
    count: int = Field(ge=1, le=100_000)


@router.get('')
async def get():
    return state()


@router.put('')
async def put(new: Switch):
    value = 'on' if new.on else 'off'
    core.save_setting('ads', value)
    (core.DATA / 'ads-filter').write_text(value)     # homecore-dns-switch.path restarts the DNS filter
    core.changed()
    return state()


@router.post('/blocked', status_code=204)
async def blocked(new: Blocked):
    """The TV browser reports how many requests it stopped, never which site was open."""
    count('tv', new.count)
