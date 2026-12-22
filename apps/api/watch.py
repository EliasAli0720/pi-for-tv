"""What was watched in the streaming apps and for how long, the picture shelf of the children, and the choices for streaming. tvtime.py decides when it is enough."""
import json
from datetime import datetime, timedelta
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field, model_validator

import core

router = APIRouter(prefix='/api/watch')
HOSTS = {'Netflix': 'www.netflix.com', 'YouTube': 'www.youtube.com', 'Disney+': 'www.disneyplus.com',
         'Prime Video': 'www.primevideo.com', 'Apple TV': 'tv.apple.com'}       # where the screen of each app runs. The TV opens these addresses
RECENT, SHELF = 12, 8                           # titles to continue, pictures on the shelf
GAP = 30                                        # a report adds at most so many seconds: one lost report is made up for, a page that closed without a word is not
SCHEMA = '''
CREATE TABLE IF NOT EXISTS watch_recent (
    url TEXT PRIMARY KEY, app TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL, picture TEXT NOT NULL, left_s REAL NOT NULL, at REAL NOT NULL,
    length_s REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS watch_shelf (
    id INTEGER PRIMARY KEY, app TEXT NOT NULL, title TEXT NOT NULL, picture TEXT NOT NULL, url TEXT NOT NULL UNIQUE, position INTEGER NOT NULL);
-- A day ends at 04:00. shelf_s is the part that was opened from the shelf: the children's time.
CREATE TABLE IF NOT EXISTS watch_days (day TEXT PRIMARY KEY, total_s REAL NOT NULL, shelf_s REAL NOT NULL);
'''
App = Literal['Netflix', 'YouTube', 'Disney+', 'Prime Video', 'Apple TV']
# Only a plain host after https://, so that no browser reads another host out of it than this code does.
Address = Annotated[str, Field(max_length=500, pattern=r'^https://[A-Za-z0-9.-]+([/?#][^\s\\]*)?$')]
Language = Annotated[str, Field(pattern='^([a-z]{2,3})?$')]


class Pin(BaseModel):
    app: App
    title: str = Field(min_length=1, max_length=200)
    picture: Address
    url: Address

    @model_validator(mode='after')
    def own_host(self):
        if urlsplit(self.url).netloc != HOSTS[self.app]:
            raise ValueError(f'This is not an address of {self.app}')
        return self


class Now(Pin):
    picture: Address | Literal['']              # without a picture the time still counts, the title is only not offered again
    detail: str = Field(max_length=200)         # 'Season 2, episode 4', '' for a film
    position_s: float = Field(ge=0, le=1e6)
    duration_s: float = Field(ge=0, le=1e6)
    playing: bool


class Move(BaseModel):
    dx: Literal[-1, 1]


class Session(BaseModel):
    shelf: bool


class Prefs(BaseModel):
    audio: Language | None = None               # '': what the app chooses
    subtitles: Language | None = None           # also 'off'
    skip_intro: bool | None = None


class Health(BaseModel):
    app: App
    ok: bool
    signed_in: bool
    reason: str = Field(max_length=200)


def setup():
    if 'length_s' not in [c['name'] for c in core.db.execute('PRAGMA table_info(watch_recent)')]:      # a database from before 2026-12-22
        core.db.execute('ALTER TABLE watch_recent ADD COLUMN length_s REAL NOT NULL DEFAULT 0')


def day():
    return f'{datetime.fromtimestamp(core.now()) - timedelta(hours=4):%Y-%m-%d}'


def prefs():
    return {'audio': '', 'subtitles': '', 'skip_intro': False, **json.loads(core.setting('watch_prefs', '{}'))}


def today():
    """Seconds watched today: in all, and of that what was opened from the shelf."""
    return tuple(core.db.execute('SELECT total_s, shelf_s FROM watch_days WHERE day = ?', (day(),)).fetchone() or (0, 0))


def session():
    """What is open now came from the children's shelf."""
    return core.setting('watch_session') == '1'


def state():
    total, checked = today()[0], core.setting('watch_checked')
    return {'recent': [dict(r) for r in core.db.execute('SELECT app, title, detail, picture, url, left_s, length_s, at FROM watch_recent ORDER BY at DESC, rowid DESC')],
            'shelf': [dict(r) for r in core.db.execute('SELECT id, app, title, picture, url FROM watch_shelf ORDER BY position')],
            'today_s': round(total), 'session': {'shelf': session()}, 'prefs': prefs(),
            'health': json.loads(core.setting('watch_health', '{}')), 'checked': checked and float(checked)}


def changed():
    core.changed()
    return state()


@router.post('/now')
async def now(new: Now):
    """A screen says what plays, every 15 seconds and when it stops."""
    at, since = core.now(), float(core.setting('watch_playing', 0))     # when the report before this one said that something plays, else 0
    with core.transaction() as db:
        if since:                               # only time between two reports counts, and only if the first one said that it plays
            seconds = max(0, min(at - since, GAP))
            db.execute('''INSERT INTO watch_days VALUES (?, ?, ?)
                          ON CONFLICT (day) DO UPDATE SET total_s = total_s + excluded.total_s, shelf_s = shelf_s + excluded.shelf_s''',
                       (day(), seconds, seconds if session() else 0))
        core.save_setting('watch_playing', at if new.playing else 0)
        db.execute('DELETE FROM watch_recent WHERE url = ?', (new.url,))
        series = new.detail and new.app != 'YouTube'                    # on YouTube the detail is the channel
        if new.picture and (series or not new.duration_s or new.position_s < .95 * new.duration_s):      # a film that is over leaves, a series goes on with the next episode
            db.execute('INSERT INTO watch_recent (url, app, title, detail, picture, left_s, at, length_s) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                       (new.url, new.app, new.title, new.detail, new.picture, max(0, new.duration_s - new.position_s), at, new.duration_s))
            db.execute('DELETE FROM watch_recent WHERE url NOT IN (SELECT url FROM watch_recent ORDER BY at DESC, rowid DESC LIMIT ?)', (RECENT,))
    return changed()


@router.put('/shelf')
async def pin(new: Pin):
    """On the shelf if it is not there, off if it is."""
    with core.transaction() as db:
        if not db.execute('DELETE FROM watch_shelf WHERE url = ?', (new.url,)).rowcount:
            count, last = db.execute('SELECT COUNT(*), COALESCE(MAX(position), 0) FROM watch_shelf').fetchone()
            if count >= SHELF:
                raise HTTPException(409, f'The shelf is full with {SHELF} pictures. Take one off first')
            db.execute('INSERT INTO watch_shelf (app, title, picture, url, position) VALUES (?, ?, ?, ?, ?)',
                       (new.app, new.title, new.picture, new.url, last + 1))
    return changed()


@router.delete('/shelf/{pin_id}')
async def unpin(pin_id: int):
    core.db.execute('DELETE FROM watch_shelf WHERE id = ?', (pin_id,))
    return changed()


@router.put('/shelf/{pin_id}/move')
async def move(pin_id: int, new: Move):
    """One place to the left or right. At the ends it stays."""
    ids = [r['id'] for r in core.db.execute('SELECT id FROM watch_shelf ORDER BY position')]
    if pin_id not in ids:
        raise HTTPException(404, 'This picture is not on the shelf any more')
    i = ids.index(pin_id)
    j = max(0, min(len(ids) - 1, i + new.dx))
    ids[i], ids[j] = ids[j], ids[i]
    with core.transaction() as db:
        db.executemany('UPDATE watch_shelf SET position = ? WHERE id = ?', list(enumerate(ids)))
    return changed()


@router.put('/session')
async def put_session(new: Session):
    """The TV says that what it opens now comes from the shelf, or that nothing does. Time on the shelf is the children's time."""
    core.save_setting('watch_session', int(new.shelf))
    return changed()


@router.put('/prefs')
async def put_prefs(new: Prefs):
    """Changes only the parts that are sent."""
    if new.audio == 'off':
        raise HTTPException(422, 'Only subtitles can be off')
    core.save_setting('watch_prefs', json.dumps(prefs() | new.model_dump(exclude_none=True)))
    return changed()


@router.post('/health')
async def health(new: Health):
    """A screen says whether its first page came, once after every start."""
    core.save_setting('watch_health', json.dumps(json.loads(core.setting('watch_health', '{}')) | {new.app: new.model_dump(exclude={'app'}) | {'at': core.now()}}))
    return changed()


@router.post('/checked')
async def checked():
    """The nightly check of all apps ran now."""
    core.save_setting('watch_checked', core.now())
    return changed()
