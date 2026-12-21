"""Connects every circle of Family Voice to one group in WeChat or WhatsApp. The TV is a member of the group with an account of its own:
voice messages in the group come to the TV, the child's go to the group. In WeChat a "group" can also be the chat with one person.
Pictures in the group go to Photos/Family/<circle>, and nothing but the child's voice ever goes to the group.
See wechat.py and whatsapp.py.

Every circle has one file in DATA/chats. An old one can hold a sign-in (wechat_bot.py), so they stay out of the backups.
"""
import asyncio
import json
import logging
import os
import re
import threading
from contextlib import nullcontext
from datetime import datetime
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import core
import door
import media
import voice
import wechat
import wechat_bot
import whatsapp

router = APIRouter(prefix='/api/voice/chats', dependencies=[Depends(voice.tv_only)])
log = logging.getLogger('uvicorn.error')
APPS = {'WeChat': wechat, 'WhatsApp': whatsapp}
DAY = 24 * 3600                                 # the official way of WeChat takes answers only this long after someone wrote
links = {}                                      # circle -> what is in its file. With "group", or a phone of wechat_bot.py
code = None                                     # what the TV shows right now: {person (None: a new circle), app, own (the TV's account signs in), status, qr, groups}
tasks = set()
PHOTOS = 10                                     # seconds between two looks for new pictures, which hurry less than a voice
LARGEST = 20 * 1024 * 1024                      # of one picture
KINDS = {b'\xff\xd8\xff': '.jpg', b'\x89PNG\r\n\x1a\n': '.png'}       # how the files begin that are kept. Their name never comes from a message
told = set()                                    # what the log said about pictures: once is enough


class Person(BaseModel):
    person: str | None = None                   # a circle that is there, or
    app: Literal['WeChat', 'WhatsApp'] | None = None      # the app of a new one


class Group(BaseModel):
    group: str


def file(link):
    return core.DATA / 'chats' / f'{link["id"]}.json'


def keep(link):
    file(link).parent.mkdir(mode=0o700, exist_ok=True)
    part = file(link).with_suffix('.part')
    part.touch(mode=0o600)
    part.write_text(json.dumps(link))
    part.rename(file(link))


def setup():
    global code
    code = None
    links.clear()
    for path in (core.DATA / 'chats').glob('*.json'):
        link = {'app': 'WeChat'} | json.loads(path.read_text())
        links[link['person']] = link


def is_open(link):
    """Does a message get through right now?"""
    if 'group' in link:
        return APPS[link['app']].ready()
    return bool(link['context']) and core.now() - link['wrote'] < DAY


def state():
    """Which circle is connected. The sign-ins themselves never leave this file."""
    return {name: {'group': link.get('name'), 'open': is_open(link), 'signed_out': not APPS[link['app']].signed_in() if 'group' in link else link['signed_out']}
            if (link := links.get(name)) else None for name in voice.circles()}


def thread(f, *args):
    """Runs f without holding up a restart: the usual pool would wait for its 35 second requests."""
    loop = asyncio.get_running_loop()
    answer = loop.create_future()

    def finish(result, error):
        if not answer.done():
            answer.set_exception(error) if error else answer.set_result(result)

    def work():
        result = error = None
        try:
            result = f(*args)
        except Exception as e:
            error = e
        try:
            loop.call_soon_threadsafe(finish, result, error)
        except RuntimeError:                    # HomeCore stopped meanwhile
            pass
    threading.Thread(target=work, daemon=True).start()
    return answer


def background(work):
    task = asyncio.create_task(work)
    tasks.add(task)
    task.add_done_callback(tasks.discard)
    return task


# Choosing the group of a circle
@router.post('/code', status_code=204)
async def post_code(p: Person):
    """First the TV's own account signs in with a QR code, unless it is already. Then the groups it is in come. The TV looks at GET /code until it is "done"."""
    global code
    app = voice.circles().get(p.person) if p.person else p.app
    if not app:
        raise HTTPException(404, 'This person is not in Family voice')
    if not p.person and len(voice.circles()) >= voice.MOST:
        raise HTTPException(409, f'There is room for {voice.MOST} circles')
    if not APPS[app].installed():
        raise HTTPException(409, f'{app} is not installed yet')
    await end_link()
    own = not APPS[app].signed_in()
    code = {'person': p.person, 'app': app, 'own': own, 'status': 'wait' if own else 'groups', 'qr': None, 'groups': []}
    if own:
        code['task'] = background(sign_in(code))


async def sign_in(mine):
    def tell(status, qr):
        if code is not mine:                    # the page was closed
            return False
        mine.update(status=status, qr=qr)
    app = APPS[mine['app']]
    try:
        async with door.front_door() if app is wechat else nullcontext():
            await thread(app.link, tell)
    except Exception as e:
        log.warning('%s sign-in: %s', mine['app'], type(e).__name__)
    core.changed()
    if not app.signed_in():
        mine['status'] = 'expired' if mine['qr'] else 'failed'
    else:                                       # with a group it was only signed out
        mine.update(own=False, status='done' if 'group' in links.get(mine['person'], {}) else 'groups')


async def end_link():
    global code
    old, code = code, None
    if old and 'task' in old:
        if old['app'] == 'WhatsApp' and old['own']:
            await asyncio.to_thread(whatsapp.stop)
        await old['task']


@router.get('/code')
async def get_code():
    mine = code
    if not mine:
        raise HTTPException(404, 'No group is being chosen')
    if mine['status'] == 'groups':
        taken = {link.get('group') for person, link in links.items() if person != mine['person']}
        try:
            mine['groups'] = [g for g in await thread(APPS[mine['app']].groups) if g['id'] not in taken]
        except Exception as e:
            log.warning('The groups of %s: %s', mine['app'], type(e).__name__)
    return {k: mine[k] for k in ('person', 'app', 'own', 'status', 'qr', 'groups')}


@router.put('/code', status_code=204)
async def put_code(p: Group):
    """The group for this circle. A new circle comes to the home screen only now."""
    group = next((g for g in (code or {}).get('groups', []) if g['id'] == p.group), None)
    if not group:
        raise HTTPException(404, 'The TV is not in this group')
    code['person'] = code['person'] or voice.add_circle(group['name'], code['app'], group['id'])
    core.db.execute('UPDATE voice_circles SET chat = ? WHERE name = ?', (group['id'], code['person']))
    if code['person'] in links:
        await delete_chat(code['person'])
    add(code['person'], {'app': code['app'], 'group': group['id'], 'name': group['name']})
    code['status'] = 'done'


@router.delete('/code', status_code=204)
async def delete_code():
    await end_link()


def add(person, chat):
    """What the child said before and nobody got yet goes there too."""
    last = core.db.execute('SELECT MAX(sent) FROM voice_messages WHERE person = ? AND delivered IS NOT NULL', (person,)).fetchone()[0]
    links[person] = chat | {'id': uuid4().hex, 'person': person, 'since': core.now(), 'upto': last or 0, 'seen': [], 'later': 0}
    keep(links[person])
    core.changed()


@router.delete('', status_code=204)
async def delete_chat(person: str):
    """The circle has no group any more. The TV stays a member of it."""
    link = links.pop(person, None)
    if not link:
        raise HTTPException(404, 'This circle is not connected')
    file(link).unlink(missing_ok=True)
    core.changed()


@router.delete('/circle', status_code=204)
async def delete_circle(person: str):
    """Takes a circle that was added on the TV from the home screen. Its messages come back when the same chat is added again."""
    if not voice.remove_circle(person):
        raise HTTPException(404, 'Only circles that were added can be removed')
    if person in links:
        await delete_chat(person)
    core.changed()


# From the group to the TV
async def follow_wechat():
    while True:
        if wechat.installed() and await thread(wechat.look):
            core.changed()
        await asyncio.sleep(5)


async def follow_whatsapp():
    known = False
    while True:
        if not known and whatsapp.installed():
            try:
                await thread(whatsapp.look_up)
                known = True
                core.changed()
            except Exception as e:
                log.warning('WhatsApp: %s', type(e).__name__)
                await asyncio.sleep(60)
        if whatsapp.number:
            try:
                await thread(whatsapp.follow)
            except Exception as e:
                log.warning('WhatsApp: %s', type(e).__name__)
            core.changed()
            if whatsapp.number:                 # no internet, or it changed
                await asyncio.sleep(30)
        await asyncio.sleep(2)


async def read_groups():
    while True:
        await asyncio.sleep(2)
        for link in list(links.values()):
            if 'group' in link and APPS[link['app']].signed_in():
                try:
                    await take(link)
                except Exception as e:
                    log.warning('%s messages: %s', link['app'], type(e).__name__)


async def take(link):
    app = APPS[link['app']]
    for id in await thread(app.voices, link['group'], link['since'] - 60):
        if id not in link['seen'] and links.get(link['person']) is link:
            await receive(link, app.fetch, link['group'], id)
            link['seen'] = [*link['seen'][-200:], id]
            keep(link)


async def receive(link, fetch, *args):
    for attempt in range(3):
        try:
            sound, seconds = await thread(fetch, *args)
            return await voice.save(link['person'], sound, min(600, max(1, seconds)), False)
        except Exception as e:
            log.warning('A voice message from %s did not arrive: %s', link['app'], type(e).__name__)
            await asyncio.sleep(attempt * 5)


# Pictures of the group go to Photos. On their own, so that a voice message never waits for a picture or fails with one.
def once(text, *values):
    if (text, values) not in told and len(told) < 100:
        told.add((text, values))
        log.warning(text, *values)


def album(person):
    """The folder for the pictures of a circle, None if HomeCore may not write there: system/deploy.sh makes Photos/Family for it."""
    name = re.sub('[\0-\x1f/\ud800-\udfff]', ' ', person).strip(' .') or 'Family'       # one name that media.py takes, whatever the group is called
    folder = media.inside(f'Photos/Family/{name}')
    try:
        if not folder.is_dir():
            folder.mkdir()
            folder.chmod(0o775)                 # so that the family can tidy up in there
        if os.access(folder, os.W_OK):
            return folder
    except (OSError, AttributeError):           # Photos/Family is missing or not for HomeCore, or a link leads away from it
        pass
    once('Pictures from the groups are not kept: HomeCore may not write in %s', media.ROOT / 'Photos' / 'Family')


def save_photo(folder, picture, at):
    """Keeps a picture under the moment it was sent. The same picture of the same moment is there already."""
    end = next((end for start, end in KINDS.items() if picture.startswith(start)), None)
    if not end or len(picture) > LARGEST:
        raise ValueError('This is not a picture that can be kept')
    for n in range(1, 100):                     # pictures that were sent together have the same second. "_2" comes after the first one in media.py
        file = folder / f'{datetime.fromtimestamp(at):%Y-%m-%d %H.%M.%S}{f"_{n}" if n > 1 else ""}{end}'
        if not file.exists():
            part = folder / f'.{file.name}.part'                # media.py shows nothing that starts with a dot
            part.write_bytes(picture)
            return part.rename(file)
        if file.stat().st_size == len(picture) and file.read_bytes() == picture:
            return
    raise FileExistsError


async def read_photos():
    tries = {}                                  # picture -> how often it failed
    while True:
        await asyncio.sleep(PHOTOS)
        for link in list(links.values()):
            if 'group' in link and APPS[link['app']].ready():
                try:
                    await take_photos(link, tries)
                except Exception as e:
                    once('%s pictures: %s', link['app'], type(e).__name__)


async def take_photos(link, tries):
    app, folder = APPS[link['app']], await asyncio.to_thread(album, link['person'])
    if not folder:                              # nothing is fetched then, and nothing is lost: it comes when the folder is there
        return
    for m in await thread(app.photos, link['group'], link['since'] - 60):
        id = m['id']
        if id in link.get('photos', ()) or links.get(link['person']) is not link:
            continue
        try:
            await asyncio.to_thread(save_photo, folder, await thread(app.photo, link['group'], id), m['at'])
        except Exception as e:
            once('A picture from %s was not kept: %s', link['app'], type(e).__name__)
            tries[id] = tries.get(id, 0) + 1
            if tries[id] < 3:                   # the next round tries again
                continue
        tries.pop(id, None)
        link['photos'] = [*link.get('photos', [])[-200:], id]
        if links.get(link['person']) is link:
            keep(link)


async def follow_bot(link):
    """A phone that was connected the official way, see wechat_bot.py."""
    here = lambda: links.get(link['person']) is link
    while here() and not link['signed_out']:
        try:
            messages, cursor = await thread(wechat_bot.updates, link)
            for m in messages:
                if here() and m.get('message_type') == wechat_bot.USER and m.get('from_user_id') == link['user'] and m.get('message_id') not in link['seen']:
                    for media, seconds in wechat_bot.voices(m):
                        await receive(link, lambda: (wechat_bot.fetch(media), seconds))
                    link |= {'context': m.get('context_token') or link['context'], 'wrote': core.now(), 'seen': [*link['seen'][-200:], m.get('message_id')]}
                    if here():
                        keep(link)
                    core.changed()
            if here() and cursor != link['cursor']:
                link['cursor'] = cursor
                keep(link)
        except wechat_bot.SignedOut:
            log.warning('WeChat ended the connection of a phone')
            if here():
                link['signed_out'] = True
                keep(link)
                core.changed()
        except Exception as e:                  # no internet, or WeChat has a problem
            log.warning('WeChat: %s', type(e).__name__)
            await asyncio.sleep(30)


# From the TV to the group
async def run():
    ways_out = await door.open_doors()
    for link in links.values():
        if 'group' not in link:
            background(follow_bot(link))
    for work in (follow_wechat, follow_whatsapp, read_groups, read_photos):
        background(work())
    while True:
        for link in list(links.values()):
            await deliver(link)
        await asyncio.sleep(2)


def send(link, row):
    sound = voice.sound(row['id']).read_bytes()
    if 'group' in link:
        APPS[link['app']].send(link['group'], sound)
    else:
        wechat_bot.send_sound(link, wechat_bot.mp3(sound), f'Voice message {datetime.fromtimestamp(row["sent"]):%d.%m. %H.%M}.mp3')


async def deliver(link):
    """Sends the oldest message that did not go out yet, if the app takes one now."""
    if not is_open(link) or link['later'] > core.now() or link.get('signed_out'):
        return
    row = core.db.execute('SELECT id, sent FROM voice_messages WHERE person = ? AND from_tv AND sent > ? ORDER BY sent LIMIT 1', (link['person'], link['upto'])).fetchone()
    if not row:
        return
    try:
        await thread(send, link, row)
    except wechat_bot.Closed:
        link['context'] = None                  # until they write again
        keep(link)
        return core.changed()
    except FileNotFoundError:                   # the sound is gone, go on with the next one
        pass
    except Exception as e:
        log.warning('A voice message did not reach %s: %s', link['app'], type(e).__name__)
        link['later'] = core.now() + 60
        return
    else:
        core.db.execute('UPDATE voice_messages SET delivered = COALESCE(delivered, ?) WHERE id = ?', (core.now(), row['id']))
    link['upto'] = row['sent']
    if links.get(link['person']) is link:
        keep(link)
    core.changed()
