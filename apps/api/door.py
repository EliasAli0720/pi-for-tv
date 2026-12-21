"""The only ways out for wacli and wx, which run in boxes without network: system/homecore-whatsapp.py and homecore-wechat.py.
One leads to WhatsApp's servers, the other to WeChat's, and nowhere else."""
import asyncio
import logging
import os
import re
import shutil
from contextlib import asynccontextmanager
from functools import partial
from pathlib import Path

import network

SERVERS = {'whatsapp': re.compile(r'([a-z0-9-]+\.)*whatsapp\.(com|net):443'), 'wechat': re.compile(r'([a-z0-9-]+\.)*(weixin\.qq|wechat)\.com:(80|443)')}
PHONE, SIGN_IN = Path('/run/homecore-wechat/phone'), 8050      # where the phone knocks while somebody signs in to WeChat
log = logging.getLogger('uvicorn.error')
refused = set()


async def copy(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except OSError:
        pass


async def reach(app, host, port):
    """WhatsApp goes through the proxy where the TV has one, WeChat never does."""
    through = network.read_proxy() if app == 'whatsapp' else None
    reader, writer = await asyncio.open_connection(*(through or (host, port)))
    if through:
        writer.write(f'CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n\r\n'.encode())
        if b' 200' not in (await reader.readuntil(b'\r\n\r\n')).split(b'\r\n')[0]:
            writer.close()
            raise ConnectionError
    return reader, writer


async def visit(app, reader, writer):
    there = None
    try:
        request = (await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'), 10)).decode('latin-1')
        asked = request.split(' ')[1] if request.startswith('CONNECT ') else 'something without CONNECT'
        if not SERVERS[app].fullmatch(asked):
            if asked not in refused and len(refused) < 100:
                refused.add(asked)
                log.warning('The box of %s wanted to reach %r and was refused', app, asked[:100])
            writer.write(b'HTTP/1.1 403 Forbidden\r\n\r\n')
            return
        in_, there = await asyncio.wait_for(reach(app, *asked.split(':')), 20)
        writer.write(b'HTTP/1.1 200 OK\r\n\r\n')
        await asyncio.wait([asyncio.create_task(copy(reader, there)), asyncio.create_task(copy(in_, writer))], return_when=asyncio.FIRST_COMPLETED)
    except (OSError, TimeoutError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, IndexError):
        pass
    finally:
        writer.close()
        if there:
            there.close()


async def open_doors():
    if 'HOMECORE_DOORS' not in os.environ:              # not on the Pi
        return
    servers = []
    for app in SERVERS:
        door = Path(os.environ['HOMECORE_DOORS'], app, 'door')
        servers.append(await asyncio.start_unix_server(partial(visit, app), door))
        shutil.chown(door, group='homecore')
        door.chmod(0o660)
    return servers


async def let_phone_in(reader, writer):
    try:
        in_, there = await asyncio.open_unix_connection(PHONE)
        await asyncio.wait([asyncio.create_task(copy(reader, there)), asyncio.create_task(copy(in_, writer))], return_when=asyncio.FIRST_COMPLETED)
        there.close()
    except OSError:
        pass
    writer.close()


@asynccontextmanager
async def front_door():
    """Open only while the TV's account signs in: WeChat can want the phone to prove that it is in the same home."""
    async with await asyncio.start_server(let_phone_in, '0.0.0.0', SIGN_IN):
        yield
