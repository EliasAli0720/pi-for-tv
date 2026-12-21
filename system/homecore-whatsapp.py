"""The box around wacli, a program from GitHub that nobody here has checked line by line. It runs only here: whatsapp.py <wacli> <door>

The service has its own user and no network, and sees nothing of HomeCore but this file. The only way out is the door, where HomeCore
lets wacli reach WhatsApp and nobody else, see apps/api/door.py.
HomeCore connects for every request and sends one line of JSON:
{"ask": [...], "timeout": 90}   a command that ends. "{place}" in it is a new folder. "sound" (base64) is put there as voice.ogg, and the sound that wacli puts there comes back
{"run": [...], "fresh": false}  "auth" or "sync", one at a time. Every event is a line, until wacli ends or HomeCore hangs up. fresh: throw the old sign-in away first
{"read": "SELECT ...", "values": [...]}  wacli writes into its database meanwhile, its documentation allows that
"""
import asyncio
import json
import os
import sqlite3
import sys
from base64 import b64decode, b64encode
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory

WACLI, DOOR = sys.argv[1:]
FOLDER, BOX = Path(os.environ['STATE_DIRECTORY']), Path(os.environ['RUNTIME_DIRECTORY'], 'box')
MOST = 40_000_000
env = {'PATH': os.environ['PATH'], 'HOME': str(FOLDER), 'WACLI_STORE_DIR': str(FOLDER)}
busy = asyncio.Lock()


async def copy(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except OSError:
        pass


async def way_out(reader, writer):
    try:
        in_, out = await asyncio.open_unix_connection(DOOR)
    except OSError:
        return writer.close()
    ways = [asyncio.create_task(copy(reader, out)), asyncio.create_task(copy(in_, writer))]
    await asyncio.wait(ways, return_when=asyncio.FIRST_COMPLETED)
    out.close()
    writer.close()


async def start(*command, **where):
    return await asyncio.create_subprocess_exec(WACLI, *command, env=env, stdin=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.PIPE, **where)


async def ask(command, timeout, sound=None):
    with TemporaryDirectory(dir=FOLDER) as place:
        if sound:
            Path(place, 'voice.ogg').write_bytes(b64decode(sound))
        wacli = await start('--json', '--timeout', f'{timeout}s', *(c.replace('{place}', place) for c in command), stdout=asyncio.subprocess.PIPE)
        try:
            out, problem = await asyncio.wait_for(wacli.communicate(), timeout + 10)
        except TimeoutError:
            wacli.kill()
            raise
        answer = json.loads(out.strip() or problem.strip().splitlines()[-1])
        files = [] if sound else [f for f in Path(place).iterdir() if f.is_file() and not f.is_symlink()]
        return answer | ({'sound': b64encode(files[0].read_bytes()).decode()} if files else {})


async def run(command, fresh, reader, writer):
    hung_up = asyncio.create_task(reader.read())
    async with busy:
        if hung_up.done():
            return
        if fresh:
            for old in FOLDER.glob('session.db*'):
                old.unlink()
        wacli = await start('--events', '--lock-wait', '15s', *command, stdout=asyncio.subprocess.DEVNULL)
        ends = [hung_up, asyncio.create_task(copy(wacli.stderr, writer))]
        await asyncio.wait(ends, return_when=asyncio.FIRST_COMPLETED)
        if wacli.returncode is None:
            wacli.terminate()
        try:
            await asyncio.wait_for(wacli.wait(), 10)
        except TimeoutError:
            wacli.kill()
            await wacli.wait()


def read(query, values):
    with closing(sqlite3.connect(f'file:{FOLDER / "wacli.db"}?mode=ro', uri=True, timeout=5)) as db:
        db.row_factory = sqlite3.Row
        return [dict(row) for row in db.execute(query, values)]


async def serve(reader, writer):
    answer = None
    try:
        request = json.loads(await reader.readline())
        if 'run' in request:
            await run(request['run'], request['fresh'], reader, writer)
        elif 'read' in request:
            answer = {'success': True, 'data': await asyncio.to_thread(read, request['read'], request['values'])}
        else:
            answer = await ask(request['ask'], request['timeout'], request.get('sound'))
    except Exception as e:
        answer = {'success': False, 'error': f'{type(e).__name__}: {e}'}
    if answer:
        writer.write(json.dumps(answer).encode() + b'\n')
    writer.close()


async def main():
    out = await asyncio.start_server(way_out, '127.0.0.1')
    env['HTTPS_PROXY'] = f'http://127.0.0.1:{out.sockets[0].getsockname()[1]}'
    box = await asyncio.start_unix_server(serve, BOX, limit=MOST)
    BOX.chmod(0o660)
    await box.serve_forever()


asyncio.run(main())
