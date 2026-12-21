"""Shared by all HomeCore modules: storage, time, settings and the signal that the screens need an update."""
import asyncio
import os
import sqlite3
import time
from pathlib import Path

DATA = Path(os.environ.get('STATE_DIRECTORY', Path(__file__).parent / 'data'))
now = time.time                                 # always call core.now(), tests replace it
db: sqlite3.Connection                          # one connection, used only from the event loop, never from a thread
_changed: asyncio.Event


def open_db(path, schemas):
    global db
    db = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.executescript('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;'
                     'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);' + ''.join(schemas))


def transaction():
    """with core.transaction(): ... commits at the end, or rolls everything back on an error."""
    db.execute('BEGIN IMMEDIATE')
    return db


def setting(key, default=None):
    row = db.execute('SELECT value FROM settings WHERE key = ?', (key,)).fetchone()
    return row['value'] if row else default


def save_setting(key, value):
    db.execute('INSERT OR REPLACE INTO settings VALUES (?, ?)', (key, str(value)))


async def tell(message, everyone=False):
    """Sends something that changes many times a second to the TV, without the whole state. homecore.py fills this in. False if no TV is there.
    everyone: also to the TV's extension while a page that does not take the microphone is in front."""
    return False


def changed():
    """Sends the new state to all screens right away."""
    _changed.set()
