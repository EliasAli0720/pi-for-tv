"""Movies, music, photos and family videos stored at home. Files are only read, never changed."""
import asyncio
import contextlib
import os
import re
import subprocess
import unicodedata
from hashlib import sha256
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.requests import ClientDisconnect, Request

import core

router = APIRouter(prefix='/api/media')
ROOT = Path(os.environ.get('HOMECORE_MEDIA', '/srv/homecore'))
# Also types the TV cannot play, so that it can say so instead of hiding the file.
VIDEO = {'.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
         '.wmv': 'video/x-ms-wmv', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg', '.ts': 'video/mp2t', '.m2ts': 'video/mp2t', '.3gp': 'video/3gpp', '.flv': 'video/x-flv'}
AUDIO = {'.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
         '.wav': 'audio/wav', '.wma': 'audio/x-ms-wma', '.aiff': 'audio/aiff', '.ape': 'audio/x-ape'}
IMAGE = {'.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp',
         '.heic': 'image/heic', '.tif': 'image/tiff', '.tiff': 'image/tiff'}
# What ffmpeg takes a file for when it makes a cover. It is named, so that no file can make it read another one.
FORMATS = {'.mp4': 'mov', '.m4v': 'mov', '.mov': 'mov', '.3gp': 'mov', '.webm': 'matroska', '.mkv': 'matroska', '.avi': 'avi', '.wmv': 'asf', '.mpg': 'mpeg', '.mpeg': 'mpeg', '.ts': 'mpegts', '.m2ts': 'mpegts', '.flv': 'flv'}
TYPES = {'Movies': VIDEO, 'Music': AUDIO, 'Photos': IMAGE, 'Family videos': VIDEO}
SCHEMA = '''
CREATE TABLE IF NOT EXISTS video_positions (path TEXT PRIMARY KEY, position_s REAL NOT NULL, duration_s REAL NOT NULL, at REAL NOT NULL DEFAULT 0);
'''
items = {}                                      # number of files per category, None if its folder is missing. Empty until the first count
MOST, WALK = 20, 20_000                         # results of a search, and the names it reads before it gives up: a full disk must not keep the Pi busy


def usable(name):
    """Not hidden, which also rules out '..', and a name that can be sent as text."""
    return name != '' and not name.startswith('.') and not re.search('[\0\ud800-\udfff]', name)


def inside(path):
    """The place of 'Movies/Heat.mp4', or None for anything else than a path below the categories. Symlinks are refused, so nothing leaves ROOT."""
    parts, root = path.split('/'), ROOT.resolve()
    if parts[0] in TYPES and all(map(usable, parts)):
        place = root.joinpath(*parts)
        return place if place.resolve() == place else None


def contacts():
    """The folder with pictures for contacts, None if it is missing. It is no category: voice.py offers them as a circle's picture, and they never show up as photos."""
    place = ROOT.resolve() / 'Contacts'
    return place if place.is_dir() and not place.is_symlink() else None


def look(folder, types):
    """Names of the folders and media files directly in a folder."""
    folders, files = [], []
    with os.scandir(folder) as found:
        for e in found:
            if not usable(e.name) or e.is_symlink():
                continue
            if e.is_dir():
                folders.append(e.name)
            elif e.is_file() and Path(e.name).suffix.lower() in types:
                files.append(e.name)
    return folders, files


def count(folder, types):
    """Number of media files in a folder and everything below it."""
    try:
        folders, files = look(folder, types)
    except OSError:                             # removed in this moment, or not readable
        return 0
    return len(files) + sum(count(folder / f, types) for f in folders)


def count_all():
    places = {name: inside(name) for name in TYPES}
    return {name: count(p, TYPES[name]) if p and os.path.isdir(p) else None for name, p in places.items()} if os.path.isdir(ROOT) else None


async def scan():
    global items
    new = await asyncio.to_thread(count_all)
    if new != items:
        items = new
        core.changed()


async def run():
    while True:
        await scan()
        await asyncio.sleep(15)


def setup():
    if 'at' not in [c['name'] for c in core.db.execute('PRAGMA table_info(video_positions)')]:      # a database from before 2026-12-23
        core.db.execute('ALTER TABLE video_positions ADD COLUMN at REAL NOT NULL DEFAULT 0')


def recent():
    """The videos that somebody began and did not finish, the last one first. Those that are gone from the disk are left out."""
    rows = core.db.execute('SELECT * FROM video_positions WHERE at AND position_s < duration_s * .95 ORDER BY at DESC LIMIT 6').fetchall()
    return [dict(r) for r in rows if (place := inside(r['path'])) and os.path.isfile(place)]


def state():
    return None if items is None else {'folder': str(ROOT), 'items': items, 'recent': recent()}


def natural(name):
    """Sorts 'Part 2' before 'Part 10'."""
    return [int(part) if n % 2 else part.casefold() for n, part in enumerate(re.split(r'(\d+)', name))]


def read_folder(path):
    folder, types = inside(path), TYPES.get(path.split('/')[0])
    if not folder or not os.path.isdir(folder):
        raise HTTPException(404, 'This folder is missing')
    try:
        folders, files = look(folder, types)
    except PermissionError:
        raise HTTPException(403, 'HomeCore may not read this folder')
    return [{'name': f, 'items': count(folder / f, types)} for f in sorted(folders, key=natural)], sorted(files, key=natural)


@router.get('/list')
async def list_folder(path: str):
    """Folders and files of 'Music' or 'Music/Album', with the progress of videos."""
    folders, files = await asyncio.to_thread(read_folder, path)
    seen = {r['path']: r for r in core.db.execute('SELECT * FROM video_positions')}

    def progress(name):
        r = seen.get(f'{path}/{name}')
        if not r:
            return {}
        # The last 5 percent are the credits.
        return {'watched': True} if r['position_s'] >= r['duration_s'] * .95 else {'position_s': r['position_s'], 'left_s': r['duration_s'] - r['position_s']}
    return {'folder': f'{ROOT}/{path}', 'folders': folders, 'files': [{'name': f, **progress(f)} for f in files]}


def plain(text):
    """Without capitals and accents: 'amelie' finds 'Amélie'."""
    return ''.join(c for c in unicodedata.normalize('NFKD', text) if not unicodedata.combining(c)).casefold()


def search(words):
    """Folders and media files whose name has all the words, the upper folders first, each folder in the order of its list."""
    found, left = [], WALK
    todo = [(name, place) for name in TYPES if (place := inside(name)) and os.path.isdir(place)]
    for path, place in todo:                    # grows while it is read: the folders of a folder come after all its neighbours
        if left <= 0 or len(found) >= MOST:
            break
        try:
            folders, files = look(place, TYPES[path.split('/')[0]])
        except OSError:                         # removed in this moment, or not readable
            continue
        names = [(f, True) for f in sorted(folders, key=natural)] + [(f, False) for f in sorted(files, key=natural)]
        for name, folder in names[:left]:
            if all(w in plain(name if folder else Path(name).stem) for w in words):
                found.append({'path': f'{path}/{name}', 'folder': folder})
            if folder:
                todo.append((f'{path}/{name}', place / name))
        left -= len(names)
    return found[:MOST]


@router.get('/search')
async def get_search(q: str):
    """What /list (a folder) or /file (a file) take as path: [{'path': 'Music/Album/2 Second.flac', 'folder': False}]. Under 2 characters nothing is looked for."""
    words = plain(q).split()
    return await asyncio.to_thread(search, words) if len(''.join(words)) > 1 else []


def find_file(path):
    """The file and its type."""
    place, kind = inside(path), TYPES.get(path.split('/')[0], {}).get(Path(path).suffix.lower())
    if not place or not kind or not os.path.isfile(place):
        raise HTTPException(404, 'This file is gone')
    if not os.access(place, os.R_OK):
        raise HTTPException(403, 'HomeCore may not read this file')
    return place, kind


class Stream(FileResponse):
    """FileResponse knows ranges but reads on to the end of the file after the TV has left, so every jump in a film would read gigabytes."""

    async def __call__(self, scope, receive, send):
        tv = Request(scope, receive)

        async def send_or_stop(message):
            if await tv.is_disconnected():
                raise ClientDisconnect
            await send(message)
        with contextlib.suppress(ClientDisconnect):
            await super().__call__(scope, receive, send_or_stop)


@router.get('/file')
async def get_file(path: str):
    place, kind = await asyncio.to_thread(find_file, path)
    # Websites opened on the TV must not be able to show or probe the family's photos.
    return Stream(place, media_type=kind, headers={'cross-origin-resource-policy': 'same-origin'})


making = asyncio.Lock()                         # one cover at a time: the Pi may be playing something


def cover(path):
    """Runs in a thread. The picture next to a video that has its name, otherwise one out of the video, made once. None if there is none."""
    place, _ = find_file(path)
    if TYPES[path.split('/')[0]] is not VIDEO:
        return None
    for suffix in ('.jpg', '.jpeg', '.png', '.webp'):
        if (own := place.with_suffix(suffix)).is_file() and not own.is_symlink():
            return own
    about = place.stat()
    out = core.DATA / 'covers' / (sha256(f'{path}\0{about.st_mtime}\0{about.st_size}'.encode()).hexdigest()[:32] + '.jpg')
    if not out.exists():
        out.parent.mkdir(mode=0o700, exist_ok=True)
        part = out.with_suffix('.part')
        part.write_bytes(b'')
        for at in (120, 8, 0):                  # after the titles, or what a short one has
            with contextlib.suppress(OSError, subprocess.SubprocessError):
                subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-ss', str(at), '-f', FORMATS[place.suffix.lower()], '-i', place, '-map', '0:v:0', '-frames:v', '1',
                                '-vf', 'thumbnail=48,scale=960:-2', '-q:v', '4', '-f', 'mjpeg', '-y', part], capture_output=True, timeout=40)
            if part.stat().st_size:
                break
        part.replace(out)                       # an empty one says that nothing can be made of this video
    return out if out.stat().st_size else None


@router.get('/cover')
async def get_cover(path: str):
    async with making:
        picture = await asyncio.to_thread(cover, path)
    if not picture:
        raise HTTPException(404, 'This video has no picture')
    return FileResponse(picture, headers={'cross-origin-resource-policy': 'same-origin'})


class Position(BaseModel):
    path: str
    position_s: float = Field(ge=0, lt=1e6)
    duration_s: float = Field(gt=0, lt=1e6)


@router.put('/position', status_code=204)
async def put_position(new: Position):
    await asyncio.to_thread(find_file, new.path)
    # A video that was only opened for a moment keeps what was known before.
    if new.position_s >= min(10, new.duration_s * .95):
        core.db.execute('INSERT OR REPLACE INTO video_positions (path, position_s, duration_s, at) VALUES (?, ?, ?, ?)', (new.path, new.position_s, new.duration_s, core.now()))
        core.changed()
