"""Turns a few spoken words into text, on the Pi itself.

The engine and its model are not in Debian, system/dictation.sh installs them. It is somebody else's program, so it runs in a box of its
own without network, system/homecore-dictation.py. Without it this uses PocketSphinx from Debian, which often gets words wrong.
"""
import asyncio
import re
import shutil
import socket
import subprocess
from pathlib import Path

BOX = Path('/run/homecore-dictation/box')
BASIC = 'pocketsphinx_continuous'
COMMANDS = re.compile(r'^(please |can you |could you )*(play|put on|search for|search|find|look for|i want to hear|listen to)( me)?( the song| some)?,? ', re.I)


class Problem(Exception):
    """Shown to the user."""


def hear(pcm=b''):
    """What the engine understands. Without a sound it only loads its model."""
    try:
        with socket.socket(socket.AF_UNIX) as box:
            box.settimeout(60)
            box.connect(str(BOX))
            box.sendall(pcm)
            box.shutdown(socket.SHUT_WR)
            return b''.join(iter(lambda: box.recv(65536), b'')).decode()
    except OSError:
        raise Problem('Dictation does not answer')


def load():
    if BOX.exists():
        hear()
    elif not shutil.which(BASIC):
        raise Problem('Dictation is not installed yet')


def warm():
    """Loads the model while the person is still talking."""
    async def quietly():
        try:
            await asyncio.to_thread(load)
        except Problem:
            pass
    warm.task = asyncio.get_running_loop().create_task(quietly())


def recognize(sound):
    load()
    pcm = subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ar', '16000', '-ac', '1', '-f', 's16le', 'pipe:1'], input=sound, capture_output=True, check=True).stdout
    if BOX.exists():
        return hear(pcm)
    done = subprocess.run([BASIC, '-infile', '/dev/stdin', '-logfn', '/dev/null'], input=pcm, capture_output=True, check=True, timeout=30)
    return ' '.join(done.stdout.decode().split())


async def words(sound):
    if getattr(warm, 'task', None):
        await warm.task
    return clean(await asyncio.to_thread(recognize, sound))


def clean(text):
    """"Play Yellow by Coldplay." -> "Yellow by Coldplay"."""
    text = text.strip().rstrip('.!?,').strip()
    return COMMANDS.sub('', text) or text
