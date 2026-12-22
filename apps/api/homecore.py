"""HomeCore backend. Each module is one file, see docs/MODULE_GUIDE.md."""
import asyncio
import os
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, Request, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles

import ads
import agenda
import chats
import core
import dashboard
import devices
import family
import focus
import media
import memories
import network
import phone
import system
import tvtime
import voice
import watch
import weather

MODULES = {'system': system, 'devices': devices, 'dashboard': dashboard, 'family': family, 'focus': focus,
           'media': media, 'voice': voice, 'chats': chats, 'network': network, 'ads': ads,
           'watch': watch, 'tvtime': tvtime, 'weather': weather, 'agenda': agenda, 'memories': memories, 'phone': phone}
UI = Path(os.environ.get('HOMECORE_UI', Path(__file__).parent.parent / 'tv-ui/ui'))
clients: dict[WebSocket, dict | None] = {}      # screen -> device, None for the TV
deaf = set()                                    # the browser extension, while no page that takes the microphone is on the screen
beating = set()                                 # the browser extension, once it said that the page in front answers


async def state():
    result = {}
    for name, module in MODULES.items():
        value = module.state()
        result[name] = await value if asyncio.iscoroutine(value) else value
    return result


def visible(everything, device):
    return everything if not device else {k: everything[k] for k in devices.STATE[device['role']]}


def backup():
    """One copy per day, the newest 14 are kept."""
    folder = core.DATA / 'backups'
    today = folder / f'homecore-{datetime.fromtimestamp(core.now()):%Y-%m-%d}.db'
    if today.exists():
        return
    folder.mkdir(exist_ok=True)
    part = folder / 'part'
    part.unlink(missing_ok=True)
    core.db.execute('VACUUM INTO ?', (str(part),))
    part.rename(today)                          # an interrupted copy never looks finished
    for old in sorted(folder.glob('homecore-*.db'))[:-14]:
        old.unlink()


async def every_second():
    """Runs the modules once a second and sends the state after every change, or every 10 seconds."""
    for n in range(1 << 62):
        if n % 600 == 0:
            backup()
        for module in MODULES.values():
            if hasattr(module, 'tick'):
                module.tick()
        if core._changed.is_set() or n % 10 == 0:
            core._changed.clear()
            message = await state()
            for ws, device in list(clients.items()):
                try:
                    await ws.send_json(visible(message, device))
                except Exception:               # the screen went away, it reconnects by itself
                    clients.pop(ws, None)
        try:
            await asyncio.wait_for(core._changed.wait(), 1)
        except TimeoutError:
            pass


async def tell(message, everyone=False):
    """To the TV: its page, and its extension while a page that takes the microphone is in front. everyone: the extension always gets it."""
    reached = False
    for ws, device in list(clients.items()):
        if not device and (everyone or ws not in deaf):
            try:
                await ws.send_json(message)
                reached = True
            except Exception:
                clients.pop(ws, None)
    return reached
core.tell = tell


@asynccontextmanager
async def lifespan(app):
    core.DATA.mkdir(parents=True, exist_ok=True)
    core._changed = asyncio.Event()
    core.open_db(core.DATA / 'homecore.db', [getattr(m, 'SCHEMA', '') for m in MODULES.values()])
    for module in MODULES.values():
        if hasattr(module, 'setup'):
            module.setup()
    tasks = [asyncio.create_task(every_second())] + [asyncio.create_task(m.run()) for m in MODULES.values() if hasattr(m, 'run')]
    yield
    for t in tasks:
        t.cancel()


app = FastAPI(title='HomeCore', lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(devices.Gate)
for m in MODULES.values():
    app.include_router(m.router)


@app.get('/api/state')
async def get_state(request: Request):
    return visible(await state(), request.scope['device'])


@app.websocket('/api/events')
async def events(ws: WebSocket):
    await ws.accept()
    clients[ws] = ws.scope['device']
    try:
        await ws.send_json(visible(await state(), ws.scope['device']))
        while True:
            text = await ws.receive_text()
            if text == 'beat':                  # the extension says that the page in front still answers, see system.py
                if not ws.scope['device']:
                    system.beat()
                    beating.add(ws)
            else:
                (deaf.add if text == 'deaf' else deaf.discard)(ws)
    except WebSocketDisconnect:
        clients.pop(ws, None)
        deaf.discard(ws)
        if ws in beating:                       # the browser is gone: closed to show the desktop, or crashed and started again by systemd.
            beating.discard(ws)                 # Neither is a stuck page, so the watchdog waits for the next beat
            system.beat_at = None


class Interface(StaticFiles):
    """The browser must ask for a newer version each time, otherwise the TV keeps an old interface after an update.
    Websites opened on the TV must not show the family pictures."""

    def lookup_path(self, path):
        found = super().lookup_path(path)
        own = None if found[1] else voice.contact(path)      # a picture that was sent for a contact
        return (str(own), own.stat()) if own else found

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers['cache-control'] = 'no-cache'
        response.headers['cross-origin-resource-policy'] = 'same-origin'
        return response


if UI.is_dir():
    app.mount('/', Interface(directory=UI, html=True))
