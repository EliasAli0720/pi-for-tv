"""Pairing of phones and ESP32 devices, and the gate that decides who may call what.

The TV is the browser on the Pi itself. Everything else needs a token, which it gets by entering the code shown on the TV.
The service listens on the whole home network for the phones' page (ui/phone), so this gate is all that stands between that network and the family's data.
"""
import hashlib
import hmac
import ipaddress
import secrets
import socket
from http.cookies import SimpleCookie
from typing import Literal
from uuid import uuid4

import segno
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

import core

router = APIRouter(prefix='/api/devices')
SCHEMA = '''
CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, paired REAL NOT NULL);
'''
OPEN = ('/phone', '/fonts/', '/api/devices/pair')                                      # works before pairing, for anybody on the home network
FAMILY = OPEN + ('/api/state', '/api/events', '/api/voice')
PATHS = {'home': FAMILY + ('/api/focus', '/api/phone', '/api/weather', '/api/agenda', '/api/tvtime'), 'family': FAMILY}      # what each kind of device may call
STATE = {'home': ('focus', 'voice', 'weather', 'agenda', 'phone', 'tvtime'), 'family': ('voice',)}                     # what each kind of device sees
FRAMES = ('iframe', 'frame', 'embed', 'object', 'fencedframe')
code = None                                     # {'digits', 'role', 'expires', 'tries'}, only in memory


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def under(path, prefixes):
    return any(path == p or path.startswith(p if p.endswith('/') else p + '/') for p in prefixes)


class Gate:
    """Refuses requests before they reach any module, for HTTP and WebSocket.

    scope['device'] tells the modules who is calling: {'id', 'name', 'role'}, or None for the TV.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] not in ('http', 'websocket'):
            return await self.app(scope, receive, send)
        status = self.check(scope, {k.decode('latin-1'): v.decode('latin-1') for k, v in scope['headers']})
        if not status:
            return await self.app(scope, receive, self.while_paired(scope['device'], send) if scope['type'] == 'websocket' and scope['device'] else send)
        if scope['type'] == 'websocket':
            await receive()
            return await send({'type': 'websocket.close', 'code': 1008})
        await Response(status_code=status)(scope, receive, send)

    def check(self, scope, headers):
        scope['device'] = None
        path, host, origin = scope['path'], headers.get('host', ''), headers.get('origin')
        # '/phone/../img/…' begins like an open path, and the file server would follow it up into the TV's own files.
        if '..' in path.split('/'):
            return 404
        # Only machines at home. The Pi has no public address, and if it ever gets one, nobody out there reaches even the pairing page.
        try:
            near = ipaddress.ip_address(scope['client'][0]).is_private
        except ValueError:
            near = False
        if not near:
            return 403
        # The host name must match too. A website that points its own name at the Pi does not count as the TV.
        tv = scope['client'][0] in ('127.0.0.1', '::1') and host.rsplit(':', 1)[0] in ('localhost', '127.0.0.1')
        # A website in a browser can send requests in that browser's name: as the TV, or with a phone's cookie. The browser says who asks (Origin)
        # with every WebSocket and with everything that changes something. Only HomeCore's own pages pass, and the TV's extension: no website can use its origin.
        if (scope['type'] == 'websocket' or scope['method'] not in ('GET', 'HEAD')) and origin is not None \
                and origin != 'http://' + host and not (tv and origin.startswith('chrome-extension://')):
            return 403
        # Nor may a website show HomeCore inside itself and lead the keys of the remote there.
        if headers.get('sec-fetch-dest') in FRAMES and headers.get('sec-fetch-site') != 'same-origin':
            return 403
        if tv:
            return None
        if under(path, OPEN) and scope['type'] == 'http':
            # Anybody on the home network gets this far. A code and a name are short, more than that is not read.
            length = headers.get('content-length', '0')
            return 413 if 'transfer-encoding' in headers or not length.isdecimal() or int(length) > 2000 else None
        cookie = SimpleCookie(headers.get('cookie', '')).get('homecore')
        token = cookie.value if cookie else headers.get('authorization', '').removeprefix('Bearer ')
        device = token and core.db.execute('SELECT id, name, role FROM devices WHERE token_hash = ?', (digest(token),)).fetchone()
        if not device:
            return 401
        scope['device'] = dict(device)
        return None if under(path, PATHS[device['role']]) else 403

    def while_paired(self, device, send):
        """A phone that was removed on the TV hears nothing more, also on a connection that is still open."""
        async def checked(message):
            paired = core.db.execute('SELECT 1 FROM devices WHERE id = ?', (device['id'],)).fetchone()
            await send(message if paired else {'type': 'websocket.close', 'code': 1008})
        return checked


class NewCode(BaseModel):
    role: Literal['home', 'family']


class Pair(BaseModel):
    code: str
    name: str = Field(min_length=1, max_length=40)


def own_address():
    """The Pi's address on the home network. Nothing is sent, the system only picks the route."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(('192.0.2.1', 9))
            return s.getsockname()[0]
        except OSError:
            raise HTTPException(503, 'The Pi has no network')


def state():
    return [dict(r) for r in core.db.execute('SELECT id, name, role, paired FROM devices ORDER BY paired')]


@router.post('/code')
async def new_code(new: NewCode, request: Request):
    """Shown on the TV. Valid for five minutes, one device and five tries."""
    global code
    code = {'digits': f'{secrets.randbelow(10 ** 6):06}', 'role': new.role, 'expires': core.now() + 300, 'tries': 5}
    url = f'http://{own_address()}:{request.url.port or 80}/phone/'
    # Without a size: the TV puts it into a white box (class qr), as it is. As a picture of its own it does not load, because it has no xmlns.
    return {'code': code['digits'], 'expires': code['expires'], 'url': url,
            'qr': segno.make(f"{url}#{code['digits']}", error='m').svg_inline(border=2, omitsize=True)}


@router.post('/pair')
async def pair(new: Pair, request: Request, response: Response):
    global code
    if not code or code['expires'] < core.now() or not code['tries']:
        raise HTTPException(410, 'Ask for a new code on the TV')
    if not hmac.compare_digest(new.code.strip().encode(), code['digits'].encode()):
        code['tries'] -= 1
        raise HTTPException(403, 'Wrong code')
    role, code = code['role'], None
    token = secrets.token_urlsafe(32)
    core.db.execute('INSERT INTO devices VALUES (?, ?, ?, ?, ?)', (str(uuid4()), new.name.strip() or 'Phone', role, digest(token), core.now()))
    core.changed()
    # Browsers keep it in a cookie that scripts and other sites cannot use. Devices without cookies read it from the answer.
    response.set_cookie('homecore', token, max_age=365 * 86400, httponly=True, samesite='strict', secure=request.url.scheme == 'https')
    return {'token': token}


@router.delete('/{device_id}', status_code=204)
async def remove(device_id: str):
    core.db.execute('DELETE FROM devices WHERE id = ?', (device_id,))
    core.changed()
