"""Brings Family Voice to the phones of the family: their voice messages come to the TV, the child's go to them. See wechat.py and whatsapp.py.

Every phone is connected by its own QR code and is one file in DATA/chats. A file can hold a sign-in, so it stays out of the backups.
"""
import asyncio
import json
import logging
import secrets
import threading
from datetime import datetime
from urllib.parse import quote
from uuid import uuid4

import segno
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import core
import network
import voice
import wechat
import whatsapp

router = APIRouter(prefix='/api/voice/chats', dependencies=[Depends(voice.tv_only)])
log = logging.getLogger('uvicorn.error')
DAY = 24 * 3600                                 # both apps take answers only this long after someone wrote
phones = {}                                     # id -> what is in its file
code = None                                     # the QR code on the screen: {person, app, status, qr, pin}, for WhatsApp also the word to write
tasks = set()


class Person(BaseModel):
    person: str


class Pin(BaseModel):
    pin: str = Field(pattern=r'^\d{1,8}$')


def keep(phone):
    path = core.DATA / 'chats' / f'{phone["id"]}.json'
    path.parent.mkdir(mode=0o700, exist_ok=True)
    part = path.with_suffix('.part')
    part.touch(mode=0o600)
    part.write_text(json.dumps(phone))
    part.rename(path)


def setup():
    global code
    code = None
    phones.clear()
    for path in (core.DATA / 'chats').glob('*.json'):
        phones[path.stem] = {'app': 'WeChat'} | json.loads(path.read_text())
    whatsapp.proxy = lambda: 'http://{}:{}'.format(*found) if (found := network.read_proxy()) else None


def is_open(phone):
    return bool(phone['context']) and core.now() - phone['wrote'] < DAY


def state():
    """Who is connected. The sign-ins themselves never leave this file."""
    result = {name: [] for name in voice.CIRCLES}
    for p in sorted(phones.values(), key=lambda p: p['since']):
        result[p['person']].append({'id': p['id'], 'app': p['app'], 'since': p['since'], 'open': is_open(p), 'signed_out': p['signed_out']})
    return {'phones': result, 'whatsapp': bool(whatsapp.settings())}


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


# Connecting a phone
@router.post('/code', status_code=204)
async def post_code(p: Person):
    """Makes a QR code. The TV shows it and looks at GET /code until it is "done"."""
    global code
    if p.person not in voice.CIRCLES:
        raise HTTPException(404, 'This person is not in Family voice')
    app = voice.CIRCLES[p.person]
    if app == 'WhatsApp' and not whatsapp.settings():
        raise HTTPException(409, 'WhatsApp is not set up yet')
    code = {'person': p.person, 'app': app, 'status': 'wait', 'qr': None, 'pin': None}
    if app == 'WeChat':
        background(connect(code))
    else:                                       # opens the chat on the phone with the word already written, see take_whatsapp
        code |= {'word': f'HomeCore {secrets.randbelow(10 ** 8):08}', 'until': core.now() + 600}
        code['qr'] = picture(f'https://wa.me/{whatsapp.settings()["number"]}?text={quote(code["word"])}')


@router.get('/code')
async def get_code():
    if not code:
        raise HTTPException(404, 'No phone is being connected')
    if code['status'] == 'wait' and code.get('until', float('inf')) < core.now():
        code['status'] = 'expired'
    return {k: code[k] for k in ('person', 'app', 'status', 'qr')}


@router.put('/code', status_code=204)
async def put_code(p: Pin):
    """WeChat sometimes shows a number on the phone that has to be entered here."""
    if not code:
        raise HTTPException(404, 'No phone is being connected')
    code['pin'] = p.pin


@router.delete('/code', status_code=204)
async def delete_code():
    global code
    code = None


def picture(text):
    return segno.make(text, error='m').svg_inline(border=0, omitsize=True)


async def connect(mine):
    try:
        for _ in range(3):                      # a code is valid for a few minutes
            key, text = await thread(wechat.code)
            mine |= {'status': 'wait', 'qr': picture(text)}
            base = wechat.SIGN_IN
            while code is mine:
                pin, mine['pin'] = mine['pin'], None
                answer = await thread(wechat.status, key, pin, base)
                status = answer['status']
                if status == 'confirmed':
                    if code is mine:
                        background(follow(add(mine['person'], wechat.account(answer) | {'app': 'WeChat'})))
                        mine['status'] = 'done'
                    return
                if status in ('expired', 'verify_code_blocked'):
                    break
                if 'need_verifycode' in status:
                    mine['status'] = 'pin'
                    while code is mine and not mine['pin']:
                        await asyncio.sleep(.2)
                elif status == 'scaned':
                    mine['status'] = 'scanned'
                elif status == 'scaned_but_redirect':
                    base = wechat.trusted(f'https://{answer["redirect_host"]}')
                elif status == 'binded_redirect':
                    raise ValueError('WeChat says this phone is connected already')
                await asyncio.sleep(.5)
            if code is not mine:
                return
        mine['status'] = 'expired'
    except Exception as e:
        log.warning('WeChat sign-in: %s', type(e).__name__)
        mine['status'] = 'failed'


def add(person, account):
    """What waits for this circle goes to the first phone as soon as it writes, a second phone gets only what comes after."""
    last = core.db.execute('SELECT MAX(sent) FROM voice_messages WHERE person = ? AND delivered IS NOT NULL', (person,)).fetchone()[0]
    phone = account | {'id': uuid4().hex, 'person': person, 'since': core.now(), 'wrote': 0, 'upto': last or 0, 'seen': [], 'signed_out': False, 'later': 0}
    phones[phone['id']] = phone
    keep(phone)
    core.changed()
    return phone


@router.delete('/{id}', status_code=204)
async def delete_phone(id: str):
    if not phones.pop(id, None):
        raise HTTPException(404, 'This phone is not connected')
    (core.DATA / 'chats' / f'{id}.json').unlink(missing_ok=True)
    core.changed()


# From the phone to the TV
async def follow(phone):
    here = lambda: phones.get(phone['id']) is phone
    try:
        await thread(wechat.started, phone)
    except Exception:
        pass                                    # only a greeting
    while here() and not phone['signed_out']:
        try:
            messages, cursor = await thread(wechat.updates, phone)
            for m in messages:
                if here():
                    await take(phone, m)
            if here() and cursor != phone['cursor']:
                phone['cursor'] = cursor
                keep(phone)
        except wechat.SignedOut:
            log.warning('WeChat ended the connection of a phone')
            if here():
                phone['signed_out'] = True
                keep(phone)
                core.changed()
        except Exception as e:                  # no internet, or WeChat has a problem
            log.warning('WeChat: %s', type(e).__name__)
            await asyncio.sleep(30)


async def take(phone, message):
    if message.get('message_type') != wechat.USER or message.get('from_user_id') != phone['user'] or message.get('message_id') in phone['seen']:
        return
    for media, seconds in wechat.voices(message):
        await receive(phone, lambda: (wechat.fetch(media), seconds))
    arrived(phone, message.get('message_id'), message.get('context_token') or phone['context'])


async def receive(phone, fetch, *args):
    for attempt in range(3):
        try:
            sound, seconds = await thread(fetch, *args)
            return await voice.save(phone['person'], sound, min(600, max(1, seconds)), False)
        except Exception as e:
            log.warning('A voice message from %s did not arrive: %s', phone['app'], type(e).__name__)
            await asyncio.sleep(attempt * 5)


def arrived(phone, id, context):
    phone |= {'context': context, 'wrote': core.now(), 'seen': [*phone['seen'][-50:], id]}
    keep(phone)
    core.changed()


async def follow_whatsapp():
    """One number for the whole house, so one connection for all phones."""
    while True:
        if not (s := whatsapp.settings()):
            return
        try:
            messages, last = await thread(whatsapp.updates, s, int(core.setting('whatsapp_last', 0)))
            for m in messages:
                await take_whatsapp(s, m)
            core.save_setting('whatsapp_last', last)
        except Exception as e:
            log.warning('WhatsApp: %s', type(e).__name__)
            await asyncio.sleep(30)


async def take_whatsapp(s, message):
    user = whatsapp.sender(message)
    phone = next((p for p in phones.values() if p['app'] == 'WhatsApp' and p['user'] == user), None)
    if code and code['app'] == 'WhatsApp' and code['status'] == 'wait' and core.now() <= code['until'] and code['word'] in whatsapp.text(message):
        if phone:                               # connected before
            await delete_phone(phone['id'])
        phone = add(code['person'], {'app': 'WhatsApp', 'user': user, 'context': None})
        code['status'] = 'done'
    if not phone or message['id'] in phone['seen']:
        return                                  # strangers can write to the number, but nothing of theirs reaches the child
    if message.get('type') == 'audio':
        await receive(phone, whatsapp.fetch, s, message)
    arrived(phone, message['id'], True)


# From the TV to the phone
async def run():
    for phone in list(phones.values()):
        if phone['app'] == 'WeChat':
            background(follow(phone))
    background(follow_whatsapp())
    while True:
        for phone in list(phones.values()):
            await deliver(phone)
        await asyncio.sleep(2)


def send(phone, row):
    sound = voice.sound(row['id']).read_bytes()
    if phone['app'] == 'WhatsApp':
        whatsapp.send_sound(whatsapp.settings(), phone['user'], whatsapp.ogg(sound))
    else:
        wechat.send_sound(phone, wechat.mp3(sound), f'Voice message {datetime.fromtimestamp(row["sent"]):%d.%m. %H.%M}.mp3')


async def deliver(phone):
    """Sends the oldest message this phone does not have yet, if its app takes one now."""
    if phone['signed_out'] or not is_open(phone) or phone['later'] > core.now():
        return
    row = core.db.execute('SELECT id, sent FROM voice_messages WHERE person = ? AND from_tv AND sent > ? ORDER BY sent LIMIT 1', (phone['person'], phone['upto'])).fetchone()
    if not row:
        return
    try:
        await thread(send, phone, row)
    except wechat.Closed:
        phone['context'] = None                 # until they write again
        keep(phone)
        return core.changed()
    except FileNotFoundError:                   # the sound is gone, go on with the next one
        pass
    except Exception as e:
        log.warning('A voice message did not reach %s: %s', phone['app'], type(e).__name__)
        phone['later'] = core.now() + 60
        return
    else:
        core.db.execute('UPDATE voice_messages SET delivered = COALESCE(delivered, ?) WHERE id = ?', (core.now(), row['id']))
    phone['upto'] = row['sent']
    if phone['id'] in phones:
        keep(phone)
    core.changed()
