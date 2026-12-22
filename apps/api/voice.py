"""Voice messages between the child at the TV and the family. The sound stays on the Pi as files, the table knows who, when and how long."""
import asyncio
import json
import re
from hashlib import sha256
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

import core
import dictation
import media

try:
    from PIL import Image, ImageOps             # python3-pil on the Pi
except ImportError:
    Image = None                                # then the pictures sent for contacts are not offered


def tv_only(request: Request):
    """Phones are let in when each one is limited to the messages of its own person."""
    if request.scope['device']:
        raise HTTPException(403, 'Only the TV can do this for now')


router = APIRouter(prefix='/api/voice', dependencies=[Depends(tv_only)])
SCHEMA = '''
CREATE TABLE IF NOT EXISTS voice_people (name TEXT PRIMARY KEY, shown INTEGER NOT NULL, added REAL NOT NULL);
CREATE TABLE IF NOT EXISTS voice_messages (id TEXT PRIMARY KEY, person TEXT NOT NULL REFERENCES voice_people(name), from_tv INTEGER NOT NULL,
  seconds REAL NOT NULL, sent REAL NOT NULL, heard REAL, delivered REAL);
CREATE TABLE IF NOT EXISTS voice_kept (id TEXT PRIMARY KEY REFERENCES voice_messages(id));
CREATE TABLE IF NOT EXISTS voice_circles (name TEXT PRIMARY KEY REFERENCES voice_people(name), app TEXT NOT NULL, chat TEXT NOT NULL);
'''
# The circles on the home screen, in this order, and the app each family uses. The TV shows only the picture, never the name.
# Each has a picture in the interface's img/circles, for example moms-side.jpg. More are added on the TV, they are in voice_circles.
CIRCLES = {"Mom's side": 'WeChat', "Dad's side": 'WhatsApp', 'Mom and Dad': 'WeChat'}
MOST = 6                                        # so many fit on the home screen
ME = 'me'                                       # the child at the TV, who has a picture too
SEARCH = object()                               # instead of a person: the words go into the search of Apple Music
LARGEST = 5_000_000                             # about 20 minutes of speech
WEBM = b'\x1a\x45\xdf\xa3'                      # what Chromium records


to = None                                       # who the child is talking to right now, the TV says it when the microphone button is held


class News(BaseModel):
    start: bool = False                         # the button was just pressed
    level: float | None = Field(default=None, ge=0, le=1)      # how loud right now, None when nothing was said


class Picture(BaseModel):
    person: str                                 # or ME
    picture: str | None = Field(pattern=r'^[0-9a-f]{8}-[0-9]$')     # a file in the interface's img/faces, None is the first one again


def setup():
    for name in CIRCLES:
        core.db.execute('INSERT OR IGNORE INTO voice_people VALUES (?, 1, ?)', (name, core.now()))


def circles():
    """Name and app of everybody on the home screen."""
    return CIRCLES | dict(core.db.execute('SELECT name, app FROM voice_circles JOIN voice_people USING (name) WHERE shown ORDER BY added').fetchall())


def add_circle(name, app, chat):
    """Returns its name, which no other circle has or had. If the same chat was removed before, it comes back with its messages."""
    old = core.db.execute('SELECT name FROM voice_circles JOIN voice_people USING (name) WHERE chat = ? AND NOT shown', (chat,)).fetchone()
    if old:
        core.db.execute('UPDATE voice_people SET shown = 1, added = ? WHERE name = ?', (core.now(), old['name']))
        return old['name']
    names, first, n = {ME} | {r['name'] for r in core.db.execute('SELECT name FROM voice_people')}, name, 2
    while name in names:
        name, n = f'{first} {n}', n + 1
    core.db.execute('INSERT INTO voice_people VALUES (?, 1, ?)', (name, core.now()))
    core.db.execute('INSERT INTO voice_circles VALUES (?, ?, ?)', (name, app, chat))
    return name


def remove_circle(name):
    """Only one that was added on the TV. Its messages stay."""
    return core.db.execute('UPDATE voice_people SET shown = 0 WHERE shown AND name = ? AND name IN (SELECT name FROM voice_circles)', (name,)).rowcount > 0


def pictures():
    """Files in the interface's img: the one chosen on the TV, otherwise the circle's own."""
    return originals() | {name: f'faces/{face}' for name, face in chosen().items()}


def originals():
    return {name: 'circles/' + (name.lower().replace("'", '').replace(' ', '-') if name in CIRCLES else 'someone') for name in circles()} | {ME: None}


def contacts():
    """Runs in a thread. The pictures that were sent for contacts, the newest first: each one as a small square like those of make-family.py, under a name
    that put_picture() takes. The square stays when the picture is deleted: a circle may use it."""
    place, out, found = media.contacts(), core.DATA / 'contacts', []
    if not place or not Image:
        return found
    out.mkdir(mode=0o700, exist_ok=True)
    for file in sorted((f for f in place.iterdir() if media.usable(f.name) and f.suffix.lower() in media.IMAGE and f.is_file() and not f.is_symlink()), key=lambda f: -f.stat().st_mtime):
        name = f'{sha256(file.name.encode()).hexdigest()[:8]}-0'
        small = out / f'{name}.jpg'
        try:
            if not small.exists() or small.stat().st_mtime < file.stat().st_mtime:
                with Image.open(file) as picture:
                    ImageOps.fit(ImageOps.exif_transpose(picture).convert('RGB'), (440, 440), centering=(.5, .35)).save(out / 'part', 'JPEG', quality=88)
                (out / 'part').replace(small)
            found.append(name)
        except Exception:                       # broken, or a kind that Pillow cannot read
            pass
    return found


def contact(path):
    """The file behind img/faces/<name>.jpg if it is one of those, for homecore.Interface."""
    name = re.fullmatch(r'img/faces/([0-9a-f]{8}-[0-9])\.jpg', path)
    file = name and core.DATA / 'contacts' / f'{name[1]}.jpg'
    return file if file and file.is_file() else None


def chosen():
    return json.loads(core.setting('voice_pictures', '{}'))


def state():
    new = dict(core.db.execute('SELECT person, COUNT(*) FROM voice_messages WHERE NOT from_tv AND heard IS NULL GROUP BY person').fetchall())
    version = '.'.join(map(str, core.db.execute('SELECT COUNT(*), COUNT(heard), COUNT(delivered), (SELECT COUNT(*) FROM voice_kept) FROM voice_messages').fetchone()))      # an open page asks for the messages again
    return {'version': version, 'me': pictures()[ME], 'people': [{'name': name, 'app': app, 'unheard': new.get(name, 0), 'picture': pictures()[name], 'original': originals()[name], 'added': name not in CIRCLES} for name, app in circles().items()]}


async def save(person, sound, seconds, from_tv):
    """Keeps one message, from the TV or from chats.py."""
    if person not in circles():
        raise HTTPException(404, 'This person is not in Family voice')
    folder, name = core.DATA / 'voice', uuid4().hex

    def write():
        folder.mkdir(mode=0o700, exist_ok=True)
        (folder / f'{name}.part').write_bytes(sound)
        (folder / f'{name}.part').rename(folder / f'{name}.webm')      # an interrupted message never looks finished
    await asyncio.to_thread(write)
    core.db.execute('INSERT INTO voice_messages VALUES (?, ?, ?, ?, ?, NULL, NULL)', (name, person, from_tv, seconds, core.now()))
    core.changed()
    return name


def sound(id):
    return core.DATA / 'voice' / f'{id}.webm'


def find(id):
    row = core.db.execute('SELECT * FROM voice_messages WHERE id = ?', (id,)).fetchone()
    if not row:
        raise HTTPException(404, 'This message is gone')
    return row


@router.get('/contacts')
async def get_contacts():
    return await asyncio.to_thread(contacts)


@router.put('/picture')
async def put_picture(p: Picture):
    """The picture in someone's circle, or next to the child's own messages."""
    if p.person not in originals():
        raise HTTPException(404, 'This person is not in Family voice')
    core.save_setting('voice_pictures', json.dumps({name: face for name, face in (chosen() | {p.person: p.picture}).items() if face}))
    core.changed()
    return state()


@router.get('/messages')
async def get_messages(person: str):
    """The last 50, and all that were kept."""
    rows = core.db.execute('''SELECT id, from_tv, seconds, sent, heard, delivered, id IN (SELECT id FROM voice_kept) AS kept FROM voice_messages WHERE person = :p
      AND (kept OR rowid IN (SELECT rowid FROM voice_messages WHERE person = :p ORDER BY sent DESC, rowid DESC LIMIT 50)) ORDER BY sent DESC, rowid DESC''', {'p': person})
    return [dict(r) | {'from_tv': bool(r['from_tv']), 'kept': bool(r['kept'])} for r in rows]


@router.post('/messages', status_code=201)
async def post_message(request: Request, person: str, seconds: float = Query(gt=0, le=600)):
    sound = bytearray()
    async for part in request.stream():
        sound += part
        if len(sound) > LARGEST:
            raise HTTPException(413, 'The message is too long')
    if not sound.startswith(WEBM):
        raise HTTPException(415, 'This is not a voice message')
    return {'id': await save(person, bytes(sound), seconds, True)}


# The remote's microphone: system/homecore-bluetooth-remote.py calls these, the TV answers with the person.
@router.post('/remote', status_code=204)
async def post_remote(new: News):
    global to
    if new.start:
        to = None
    if not await core.tell({'talk': {'start': True} if new.start else {'level': new.level}}):
        raise HTTPException(409, 'HomeCore is not on the screen')


@router.post('/remote/away', status_code=204)
async def post_remote_away():
    """The TV shows something else than HomeCore."""
    await core.tell({'away': True})


@router.put('/to', status_code=204)
async def put_to(person: str | None = None):
    """Without a person the words are for a search, see dictation.py."""
    global to
    to = person or SEARCH
    if to is SEARCH:
        dictation.warm()


@router.post('/remote/sound', status_code=201)
async def post_remote_sound(request: Request, seconds: float = Query(gt=0, le=600)):
    if not to:
        raise HTTPException(409, 'Nobody was chosen')
    if to is SEARCH:
        try:
            await core.tell({'talk': {'text': await dictation.words(await request.body())}})
        except dictation.Problem as e:
            await core.tell({'talk': {'problem': str(e)}})
        return {}
    answer = await post_message(request, to, seconds)
    await core.tell({'talk': {'saved': to}})
    return answer


@router.get('/messages/{id}/sound')
async def get_sound(id: str):
    path = sound(find(id)['id'])
    if not path.exists():
        raise HTTPException(404, 'The sound of this message is missing')
    with path.open('rb') as f:
        kind = 'audio/ogg' if f.read(4) == b'OggS' else 'audio/webm'      # WeChat's are Ogg
    return FileResponse(path, media_type=kind)


@router.put('/messages/{id}/heard')
async def put_heard(id: str):
    find(id)
    core.db.execute('UPDATE voice_messages SET heard = ? WHERE id = ? AND heard IS NULL', (core.now(), id))
    core.changed()


@router.put('/messages/{id}/kept', status_code=204)
async def put_kept(id: str):
    """Stories: messages the child wants to hear again."""
    core.db.execute('INSERT OR IGNORE INTO voice_kept VALUES (?)', (find(id)['id'],))
    core.changed()


@router.delete('/messages/{id}/kept', status_code=204)
async def delete_kept(id: str):
    core.db.execute('DELETE FROM voice_kept WHERE id = ?', (id,))
    core.changed()
