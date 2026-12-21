"""The box around wx (agent-wechat), a program from GitHub that nobody here has checked line by line. It runs only here: wechat.py <wx> [<door>]

The service has its own user and no network, and sees nothing of HomeCore but this file. wx signs in to WeChat with an account that
belongs to the TV. It could also pay, post and write to anybody, so nobody else gets the key to it: only the commands below do.
HomeCore connects to `box` for every request and sends one line of JSON, for example {"do": "voices", "group": "...", "since": 0}.

Way out: in here every server name gets an address of its own that leads to this file, and from here through HomeCore's door, which
opens only for WeChat's servers, see apps/api/door.py. Addresses without a name lead nowhere.
Way in: while somebody signs in, WeChat can want the phone to reach this computer at home. HomeCore passes it on to `phone`.
"""
import asyncio
import json
import os
import socket
import sys
import time
from base64 import b64decode, b64encode
from datetime import datetime
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

WX, *DOOR = sys.argv[1:]
FOLDER, SOCKETS = Path(os.environ['STATE_DIRECTORY']), Path(os.environ['RUNTIME_DIRECTORY'])
MOST = 40_000_000
TV = '/v1/accounts/tv'
VOICE, PICTURE = 34, 3
LARGEST = 20 * 1024 * 1024                      # of one picture
KEPT = ('image/jpeg', 'image/png')
asked = set()                                   # groups whose name was asked for
names = []                                      # the name at place n has the address 127.1.x.y


def wx(method, path, body=None, **headers):
    if isinstance(body, dict):
        body, headers = json.dumps(body), headers | {'Content-Type': 'application/json'}
    line = HTTPConnection('127.0.0.1', 6174, timeout=60)
    try:
        line.request(method, path, body, headers | {'Authorization': f'Bearer {(FOLDER / "api-token").read_text().strip()}'})
        answer = line.getresponse()
        data = answer.read(MOST)
    finally:
        line.close()
    if answer.status >= 400:
        raise OSError(f'{answer.status} {data[:200].decode(errors="replace")}')
    return json.loads(data) if 'json' in answer.getheader('Content-Type', '') else data


def state():
    """signed_in stays true while there is no internet, connected does not."""
    if not any(a['id'] == 'tv' for a in wx('GET', '/v1/accounts')['items']):
        return {'signed_in': False, 'connected': False}
    now = wx('GET', TV)['connection']
    return {'signed_in': now != 'disconnected', 'connected': now == 'online'}


def sign_in():
    if not any(a['id'] == 'tv' for a in wx('GET', '/v1/accounts')['items']):
        wx('POST', '/v1/accounts', {'id': 'tv'})
        wx('PATCH', f'{TV}/settings', {'autoDownloadMaxBytes': 0})        # by itself wx fetches only voice messages, a picture when photo asks, never a film
    return wx('POST', f'{TV}/auth/login', {'strategy': 'qr', 'computerName': 'HomeCore', 'timeoutSeconds': 600})['id']


def progress(id):
    """What the sign-in waits for, and the picture of the code."""
    now = wx('GET', f'{TV}/account-operations/{quote(id, safe="")}')
    result = now['result'] or {}
    code = wx('GET', f'{TV}/account-operations/{quote(id, safe="")}/qr') if now['state'] == 'awaiting_scan' and result.get('qrAvailable') else b''
    return {'state': now['state'], 'code': b64encode(code).decode(), 'reason': result.get('code') or result.get('reason')}


def cancel(id):
    wx('DELETE', f'{TV}/account-operations/{quote(id, safe="")}')


def person(chat):
    """Not a group, a public account or one of WeChat's own."""
    return chat['kind'] == 'direct' and chat['classification']['category'] == 'unknown' and chat['classification']['namespace'] == 'wechat'


def chats():
    """The groups and people who wrote lately, the latest first. A new group comes without its name. WeChat tells that and who is in it only
    when asked, so it is there a moment later."""
    found = []
    for g in wx('GET', f'{TV}/threads?limit=200')['items']:
        if person(g):
            found.append({'id': g['id'], 'name': g['displayName'] or 'Somebody without a name', 'kind': 'person'})
        if g['kind'] != 'group':
            continue
        name = g['displayName'] if g['displayName'] not in (None, '', g['id']) else ', '.join(m['displayName'] for m in g.get('avatarMembers') or [])
        if not name and g['id'] not in asked:
            asked.add(g['id'])
            for what in ('refresh', 'members/refresh'):
                wx('POST', f'{TV}/groups/{quote(g["id"], safe="")}/{what}')
        found.append({'id': g['id'], 'name': name or 'A group without a name', 'kind': 'group'})
    return found


def voices(group, since):
    """The voice messages the others sent, oldest first."""
    found = wx('GET', f'{TV}/threads/{quote(group, safe="")}/messages?limit=100')['items']
    return [m['id'] for m in reversed(found) if m.get('type') == VOICE and m['direction'] == 'incoming' and not m.get('recall')
            and m['createdAt'] and datetime.fromisoformat(m['createdAt']).timestamp() >= since]


def fetch(message):
    """The sound as WAV."""
    place, asked = f'{TV}/messages/{quote(message, safe="")}', False
    for _ in range(60):
        sound = next((a for a in wx('GET', f'{place}/media')['items'] if a['kind'] == 'voice' and a['variant'] == 'normal'), None)
        if sound and sound['state'] == 'available':
            return b64encode(wx('GET', f'{TV}/media/{quote(sound["id"], safe="")}/content')).decode()
        if sound and not asked:                 # there is none while the message still comes in pieces
            wx('POST', f'{place}/media-transfers', {'messageId': message, 'assetId': sound['id'], 'quality': 'normal'})
            asked = True
        elif sound and sound['state'] != 'pending':
            raise OSError(f'{sound["state"]} {sound["reason"]}')
        time.sleep(1)
    raise TimeoutError


def photos(group, since):
    """The pictures the others sent, oldest first, each with the moment it was sent."""
    found = wx('GET', f'{TV}/threads/{quote(group, safe="")}/messages?limit=100')['items']
    return [{'id': m['id'], 'at': at} for m in reversed(found) if m.get('type') == PICTURE and m['direction'] == 'incoming' and not m.get('recall')
            and m['createdAt'] and (at := datetime.fromisoformat(m['createdAt']).timestamp()) >= since]


def photo(message):
    """The picture as JPEG or PNG: the original if WeChat offers one, else the standard copy, never the small one that is there at once.
    A picture in WeChat's own format (WXGF) comes as the still that wx makes of it."""
    place, asked, end = f'{TV}/messages/{quote(message, safe="")}', set(), time.monotonic() + 100
    while time.monotonic() < end:
        copies = {a['variant']: a for a in wx('GET', f'{place}/media')['items'] if a['kind'] == 'image'}
        for copy in (copies[v] for v in ('original', 'standard') if v in copies):
            if copy['state'] == 'available':
                file = copy if copy['contentType'] in KEPT else copy.get('preview') or copy
                if file['contentType'] in KEPT and file['byteLength'] <= LARGEST:
                    return b64encode(wx('GET', f'{TV}/media/{quote(copy["id"], safe="")}/content' + ('' if file is copy else '?representation=preview'))).decode()
            elif copy['state'] not in ('expired', 'unsupported') and (copy.get('advertisedByteLength') or 0) <= LARGEST:
                if copy['id'] not in asked:     # also after a download that failed: asking again starts a new one
                    wx('POST', f'{place}/media-transfers', {'messageId': message, 'assetId': copy['id'], 'quality': copy['variant']})
                    asked.add(copy['id'])
                    break
                if copy['state'] == 'pending':
                    break
        else:
            raise OSError('WeChat has no copy of this picture that can be kept')
        time.sleep(1)
    raise TimeoutError


def send(group, sound):
    """As a real voice message, only to a group or to a person there is a chat with."""
    if not group.endswith('@chatroom') and not person(wx('GET', f'{TV}/threads/{quote(group, safe="")}')):
        raise ValueError('This is neither a group nor a person')
    edge = uuid4().hex
    body = f'--{edge}\r\nContent-Disposition: form-data; name="file"; filename="voice.webm"\r\nContent-Type: audio/webm\r\n\r\n'.encode() + b64decode(sound) + f'\r\n--{edge}--\r\n'.encode()
    source = wx('POST', f'{TV}/uploads', body, **{'Content-Type': f'multipart/form-data; boundary={edge}'})['id']
    job = wx('POST', f'{TV}/sends', {'kind': 'voice', 'sourceId': source, 'threadId': group}, **{'Idempotency-Key': edge})
    for _ in range(60):
        if job['state'] not in ('queued', 'running', 'submitting'):
            break
        time.sleep(1)
        job = wx('GET', f'{TV}/sends/{quote(job["id"], safe="")}')
    else:
        wx('POST', f'{TV}/sends/{quote(job["id"], safe="")}/cancel')       # otherwise it goes out later, a second time
        raise TimeoutError
    if job['state'] in ('failed', 'cancelled', 'expired', 'unsupported'):
        raise OSError(f'{job["state"]} {job.get("reason")}')
    return job['state']


ASK = {f.__name__: f for f in (state, sign_in, progress, cancel, chats, voices, fetch, send, photos, photo)}


async def serve(reader, writer):
    try:
        request = json.loads(await reader.readline())
        answer = {'success': True, 'data': await asyncio.to_thread(ASK[request.pop('do')], **request)}
    except Exception as e:
        answer = {'success': False, 'error': f'{type(e).__name__}: {e}'}
    writer.write(json.dumps(answer).encode() + b'\n')
    writer.close()


async def copy(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except OSError:
        pass


async def join(reader, writer, in_, out):
    await asyncio.wait([asyncio.create_task(copy(reader, out)), asyncio.create_task(copy(in_, writer))], return_when=asyncio.FIRST_COMPLETED)
    out.close()
    writer.close()


class Names(asyncio.DatagramProtocol):
    """Answers the question for the address of a name (RFC 1035)."""

    def connection_made(self, transport):
        self.transport = transport

    def datagram_received(self, data, sender):
        parts, at = [], 12
        while data[at]:
            parts.append(data[at + 1:at + 1 + data[at]].decode('latin-1'))
            at += 1 + data[at]
        question, name, answer = data[12:at + 5], '.'.join(parts).lower(), b''
        if question[-4:] == b'\0\1\0\1' and (name in names or len(names) < 65000):      # IPv4
            if name not in names:
                names.append(name)
            answer = b'\xc0\x0c\0\1\0\1\0\0\0\x3c\0\4' + bytes([127, 1, *divmod(names.index(name), 256)])
        self.transport.sendto(data[:2] + b'\x81\x80\0\1\0' + bytes([bool(answer)]) + bytes(4) + question + answer, sender)


async def way_out(reader, writer):
    (address, port), name = writer.get_extra_info('sockname'), ''
    try:
        here = socket.inet_aton(address)
        if here[:2] == b'\x7f\1':
            name = names[here[2] * 256 + here[3]]
        in_, out = await asyncio.open_unix_connection(DOOR[0])
        out.write(f'CONNECT {name}:{port} HTTP/1.1\r\n\r\n'.encode())
        if b' 200' in (await in_.readuntil(b'\r\n\r\n')).split(b'\r\n')[0]:
            return await join(reader, writer, in_, out)
        out.close()
    except (OSError, IndexError, asyncio.IncompleteReadError):
        pass
    writer.close()


async def way_in(reader, writer):
    for port in range(8050, 8053):
        try:
            return await join(reader, writer, *await asyncio.open_connection('127.0.0.1', port))
        except OSError:
            pass
    writer.close()


async def main():
    if DOOR:
        await asyncio.get_running_loop().create_datagram_endpoint(Names, ('127.0.0.1', 53))
        for port in (80, 443):
            await asyncio.start_server(way_out, '0.0.0.0', port)
    program = await asyncio.create_subprocess_exec(WX, 'serve', '--data-dir', FOLDER, env={'PATH': os.environ['PATH'], 'HOME': str(FOLDER)}, stdin=asyncio.subprocess.DEVNULL)
    for name, do in (('box', serve), ('phone', way_in)):
        await asyncio.start_unix_server(do, SOCKETS / name, limit=MOST)
        (SOCKETS / name).chmod(0o660)
    sys.exit(await program.wait() or 1)


asyncio.run(main())
