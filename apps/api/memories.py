"""New photos, and photos of this day in other years. Looks through Photos in the media folder and never changes anything there."""
import asyncio
import os
from datetime import datetime

from fastapi import APIRouter, Query

import core
import media

try:
    from PIL import Image                       # python3-pil on the Pi: a camera writes the day into the photo
except ImportError:
    Image = None                                # the time of the file has to do then

router = APIRouter(prefix='/api/memories')
SCHEMA = '''
-- One line per photo, so each file is opened once. taken: the day, like 2024-08-17. found: when HomeCore saw the file first.
CREATE TABLE IF NOT EXISTS memories (path TEXT PRIMARY KEY, mtime REAL NOT NULL, size INTEGER NOT NULL, taken TEXT NOT NULL, found REAL NOT NULL);
'''
SHOWN = ('.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif')        # what the TV can show. media.IMAGE has more
EVERY = 600
found = {'new': None, 'on_this_day': None}      # what state() says, counted after every look


def taken(place, mtime):
    """The day a photo was taken, if the camera wrote it into the file. Else the day of the file."""
    try:
        with Image.open(place) as photo:
            return f"{datetime.strptime(photo.getexif().get_ifd(0x8769)[0x9003][:10], '%Y:%m:%d'):%Y-%m-%d}"       # DateTimeOriginal
    except Exception:                           # no day inside, no Pillow, or a file that is broken or still being copied
        return f'{datetime.fromtimestamp(mtime):%Y-%m-%d}'


def look(known):
    """Runs in a thread. Every photo below Photos: {path: (time of the file, size, day taken)}, the day only if the file is new or changed.
    None if the folder is missing."""
    if not (root := media.inside('Photos')) or not os.path.isdir(root):
        return None
    photos, folders = {}, ['Photos']
    while folders:
        folder = folders.pop()
        try:
            below, files = media.look(root.parent / folder, SHOWN)
        except OSError:                         # removed in this moment, or not readable
            continue
        folders += [f'{folder}/{name}' for name in below]
        for path in (f'{folder}/{name}' for name in files):
            try:
                file = os.stat(root.parent / path)
            except OSError:
                continue
            same = known.get(path) == (file.st_mtime, file.st_size)
            photos[path] = (file.st_mtime, file.st_size, None if same else taken(root.parent / path, file.st_mtime))
    return photos


def count():
    """Counts what state() says. After every look, so a new day shows at most ten minutes late."""
    global found
    seen, now = float(core.setting('memories_seen', 'inf')), datetime.fromtimestamp(core.now())      # before the first look nothing is new
    news = core.db.execute('SELECT COUNT(*) AS count, MIN(found) AS since FROM memories WHERE found > ?', (seen,)).fetchone()
    newest = core.db.execute('SELECT path FROM memories WHERE found > ? ORDER BY found DESC, path LIMIT 3', (seen,)).fetchall()
    # Of the earlier years, the one with the most photos of this day. The year itself is no memory yet.
    best = core.db.execute('''SELECT substr(taken, 1, 4) AS year, COUNT(*) AS count FROM memories WHERE substr(taken, 6) = ? AND taken < ?
                              GROUP BY year ORDER BY count DESC, year DESC LIMIT 1''', (f'{now:%m-%d}', f'{now:%Y}')).fetchone()
    paths = best and [r['path'] for r in core.db.execute('SELECT path FROM memories WHERE taken = ? ORDER BY path LIMIT 60', (f"{best['year']}-{now:%m-%d}",))]
    new = {'new': {**news, 'paths': [r['path'] for r in newest]} if newest else None,
           'on_this_day': {'years': now.year - int(best['year']), 'count': best['count'], 'paths': paths} if best else None}
    if new != found:
        found = new
        core.changed()


async def scan():
    known = {r['path']: (r['mtime'], r['size']) for r in core.db.execute('SELECT path, mtime, size FROM memories')}
    photos = await asyncio.to_thread(look, known)
    if photos is None:                          # the folder may only be away for now: what is known stays
        return
    now = core.now()
    with core.transaction() as db:
        db.executemany('DELETE FROM memories WHERE path = ?', [(p,) for p in known.keys() - photos.keys()])
        db.executemany('''INSERT INTO memories VALUES (?, ?, ?, ?, ?)
                          ON CONFLICT (path) DO UPDATE SET mtime = excluded.mtime, size = excluded.size, taken = excluded.taken''',
                       [(path, mtime, size, day, now) for path, (mtime, size, day) in photos.items() if day])
        if core.setting('memories_seen') is None:                   # the first look: the photos that were always here are no news
            core.save_setting('memories_seen', now)
    count()


async def run():
    while True:
        await scan()
        await asyncio.sleep(EVERY)


def state():
    return found


@router.get('/random')
async def random(n: int = Query(30, ge=1, le=200)):
    """Photos in no order, for the pictures the TV shows while nobody uses it. Paths as /api/media/file takes them."""
    return [r['path'] for r in core.db.execute('SELECT path FROM memories ORDER BY random() LIMIT ?', (n,))]


@router.get('/new')
async def new():
    seen = float(core.setting('memories_seen', 'inf'))
    return [r['path'] for r in core.db.execute('SELECT path FROM memories WHERE found > ? ORDER BY found, path', (seen,))]


@router.put('/seen')
async def put_seen():
    """The family looked at the new photos."""
    core.save_setting('memories_seen', core.now())
    count()
    return state()
