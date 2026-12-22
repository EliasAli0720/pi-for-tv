"""What a paired phone may do: send photos and videos, and type for the TV. Its page is ui/phone."""
import asyncio
import json
import os
import re
import shutil
import subprocess
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from starlette.requests import ClientDisconnect, Request

import core
import media

router = APIRouter(prefix='/api/phone')
KINDS = {'Photos': media.IMAGE, 'Family videos': media.VIDEO}      # each has a folder 'Phone' that this service may write to, see system/deploy.sh
LARGEST, KEEP = 4e9, 2e9                        # bytes: the largest file, and what always stays free on the card
NOT_READY = 'The TV is not ready for photos from phones'
TURN = ['', ',transpose=2', ',hflip,vflip', ',transpose=1']        # a quarter turn to the left, a half turn, a quarter turn to the right


def folder(kind):
    """Where the phones' files of this kind go, None if the folder is missing or cannot be written. A link to somewhere else does not count."""
    place = media.inside(f'{kind}/Phone')
    return place if place and os.path.isdir(place) and os.access(place, os.W_OK | os.X_OK) else None


def state():
    """How many bytes the phones may still send, None while the TV has no folders for them."""
    places = [folder(kind) for kind in KINDS]
    return {'free': max(0, int(shutil.disk_usage(places[0]).free - KEEP))} if all(places) else None


def setup():
    """Removes the pieces of files that were on their way when the service stopped."""
    for place in filter(None, [*map(folder, KINDS), media.contacts()]):
        for part in place.glob('.*.part'):
            part.unlink(missing_ok=True)


def room(place, coming, got=0):
    """Refuses a file that is too large, or that would fill the card. coming: bytes that are not written yet."""
    if got + coming > LARGEST:
        raise HTTPException(413, 'This file is too large. The TV takes up to 4 GB')
    if shutil.disk_usage(place).free - coming < KEEP:
        raise HTTPException(507, 'The TV has no room left for this')


def place(name, coming, contact=False):
    """The folder and the name for a file from a phone. contact: a picture for a contact, which is no photo of the family's. Only the last part of its name counts and it never starts with a dot, so nothing leaves the folder."""
    name = re.sub(r'[\0-\x1f\x7f\ud800-\udfff]', '', re.split(r'[/\\]', name)[-1]).strip().lstrip('. ')
    stem, suffix = os.path.splitext(name)
    kind = next((k for k, types in KINDS.items() if suffix.lower() in types), None)
    if not kind or contact and kind != 'Photos' or not media.usable(stem):
        raise HTTPException(415, 'A contact takes only a picture' if contact else 'The TV takes only photos and videos')
    where = media.contacts() if contact else folder(kind)
    if not where:
        raise HTTPException(503, NOT_READY)
    room(where, coming)
    return where, stem.encode()[:180].decode(errors='ignore'), suffix      # the longest name of a file is 255 bytes


def write(f, piece, where, got):
    f.write(piece)
    room(where, 0, got)


def jpeg(heic, out):
    """A picture the TV's browser can show, from an iPhone's HEIC. False if ffmpeg is missing or anything is unclear: the file then stays as it is.

    ffmpeg alone takes one tile of 512 pixels for the whole picture. So the tiles go where ffprobe finds them, are cut to the picture's size
    and turned the way the file asks ('irot': quarter turns to the left). The format is named, so a file cannot make ffmpeg read anything else.
    """
    try:
        with open(heic, 'rb') as f:
            head = f.read(1 << 18)
        head = head[:head.find(b'mdat')]            # what is known about the picture stands before the picture itself
        turns = {m[1][0] & 3 for m in re.finditer(rb'\0\0\0\x09irot(.)', head, re.S)}
        if b'ispe' not in head or len(turns) > 1 or b'imir' in head:      # nothing is known, the small picture inside is turned another way, or it is mirrored
            return False
        found = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-f', 'mov', '-show_streams', '-show_stream_groups', '-of', 'json', heic],
                                          capture_output=True, timeout=20, check=True).stdout)
        best = lambda of, size: (of.get('disposition', {}).get('default', 0), size['width'] * size['height'])      # the picture itself, not what comes with it
        grids = [g for g in found.get('stream_groups', []) if g.get('type') == 'Tile Grid']
        if grids:
            g = max(grids, key=lambda g: best(g, g['components'][0]))['components'][0]
            tiles = g['subcomponents']
            graph = ''.join(f"[0:{t['stream_index']}]" for t in tiles) + (f'xstack=inputs={len(tiles)}:layout=' + '|'.join(
                f"{t['tile_horizontal_offset']}_{t['tile_vertical_offset']}" for t in tiles) + ',' if len(tiles) > 1 else '') \
                + f"crop={g['width']}:{g['height']}:{g['horizontal_offset']}:{g['vertical_offset']}"
        else:
            graph = f"[0:{max(found['streams'], key=lambda s: best(s, s))['index']}]null"
        subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-noautorotate', '-f', 'mov', '-i', heic, '-filter_complex', graph + TURN[turns.pop() if turns else 0],
                        '-frames:v', '1', '-q:v', '2', '-f', 'mjpeg', '-y', out], capture_output=True, timeout=120, check=True)
        return os.path.getsize(out) > 0
    except (OSError, subprocess.SubprocessError, ValueError, LookupError):
        return False


def keep(part, where, stem, suffix):
    """Under its own name, or with ' 2', ' 3' behind it. A link never replaces a file that is there, a rename would."""
    os.chmod(part, 0o664)                           # the folder's group may read and delete it, see system/deploy.sh
    for n in range(1, 1000):
        name = f'{stem}{suffix}' if n == 1 else f'{stem} {n}{suffix}'
        try:
            os.link(part, where / name)
            return name
        except FileExistsError:
            pass
    raise HTTPException(409, 'The TV has too many files of this name')


@router.get('/upload')
async def may_upload(name: str, size: int = Query(ge=0), contact: bool = False):
    """Asked before a file is sent: a refusal during sending only arrives when all of it has been sent."""
    await asyncio.to_thread(place, name, size, contact)
    return {}


@router.put('/upload', status_code=201)
async def upload(request: Request, name: str, contact: bool = False):
    """The body is the file. It is written to a hidden file next to its place and gets its name when it is complete."""
    size, got = request.headers.get('content-length', ''), 0
    where, stem, suffix = await asyncio.to_thread(place, name, int(size) if size.isdecimal() else 0, contact)
    parts = [where / f'.{uuid4().hex}.part', where / f'.{uuid4().hex}.part']      # the file, and its JPEG if it is a HEIC
    try:
        with await asyncio.to_thread(open, parts[0], 'xb') as f:
            async for piece in request.stream():
                got += len(piece)
                await asyncio.to_thread(write, f, piece, where, got)
            await asyncio.to_thread(os.fsync, f.fileno())      # on the card before it gets its name: the Pi may lose power
        if not got:
            raise HTTPException(422, 'This file is empty')
        if suffix.lower() == '.heic' and await asyncio.to_thread(jpeg, parts[0], parts[1]):
            parts.reverse()
            suffix = '.jpg'
        name = await asyncio.to_thread(keep, parts[0], where, stem, suffix)
    except ClientDisconnect:
        raise HTTPException(400, 'The phone left before the file was complete')
    except OSError:
        raise HTTPException(503, NOT_READY)
    finally:
        for part in parts:
            part.unlink(missing_ok=True)
    return {'folder': 'Contacts' if contact else f'{where.parent.name}/Phone', 'name': name}


class Typed(BaseModel):
    text: str = Field(max_length=200)
    enter: bool = False


@router.post('/type')
async def type_words(new: Typed):
    """Words for the search or the text box that is open on the TV. They are passed on and kept nowhere, not in a log either."""
    return {'reached': await core.tell({'typed': {'text': new.text, 'enter': new.enter}}, everyone=True)}
