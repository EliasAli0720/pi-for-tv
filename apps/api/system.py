"""Health of the Pi, and the way out when the screen is stuck: a restart, asked by the family in Settings or by the watchdog here."""
import json
import os
import shutil
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import core

router = APIRouter(prefix='/api/system')
SILENT, GAP, DAY, TRIES = 150, 900, 86400, 3    # the watchdog restarts a screen that was silent for 150 s, at most every 15 minutes and 3 times in 24 hours
beat_at = None                                  # when the page in front last answered. None: not watching, until the next beat
tick_at = 0                                     # when the watchdog last looked


class Restart(BaseModel):
    what: Literal['screen', 'pi']


def health():
    memory = {k: int(v.split()[0]) for k, v in (l.split(':') for l in Path('/proc/meminfo').read_text().splitlines())}
    return {'temp_c': round(int(Path('/sys/class/thermal/thermal_zone0/temp').read_text()) / 1000),
            'memory_used_pct': round(100 - 100 * memory['MemAvailable'] / memory['MemTotal']),
            'disk_free_gb': round(shutil.disk_usage(core.DATA).free / 1e9, 1),
            'uptime_s': int(float(Path('/proc/uptime').read_text().split()[0]))}


def past():
    """last: the last repair, {'at', 'what': 'screen' or 'pi', 'why': 'silent' or 'asked', 'by': 'homecore' or 'family'}.
    tries: when the watchdog restarted the screen in the last 24 hours. gave_up: it wanted one more."""
    p = {'last': None, 'tries': [], 'gave_up': False} | json.loads(core.setting('system_repair', '{}'))
    return p | {'tries': [t for t in p['tries'] if t > core.now() - DAY]}


@router.get('')
async def state():
    p = past()
    return health() | {'repair': p['last'], 'gave_up': p['gave_up'] and len(p['tries']) >= TRIES}      # a day later it tries again


def beat():
    """The TV's extension sends one every 15 seconds while the page in front answers, see homecore.py."""
    global beat_at
    beat_at = core.now()


def ask(what, why, by):
    """Hands the wish to the root service homecore-repair, because this service may restart nothing. False where there is none: not on the Pi."""
    global beat_at
    beat_at = None                                  # the new screen is watched after its first beat
    try:
        part = Path(os.environ['HOMECORE_DOORS'], 'repair.part')
        part.write_text(what)
        part.replace(part.with_name('repair'))      # the service starts the moment the file is there, so it arrives with its word in it
    except (KeyError, OSError):                     # no doors folder
        return False
    now = core.now()
    core.save_setting('system_repair', json.dumps({'last': {'at': now, 'what': what, 'why': why, 'by': by},
                                                   'tries': past()['tries'] + [now] * (by == 'homecore'), 'gave_up': False}))
    core.changed()
    return True


def tick():
    """The watchdog. A page that sent beats and then stays silent is stuck, and a new screen gets the family out of it."""
    global beat_at, tick_at
    stood, tick_at = core.now() - tick_at, core.now()
    if beat_at is not None and stood > 30:          # the Pi has no clock while it is off: the network sets it some time after the start. That is not silence
        beat_at = tick_at
    if beat_at is None or tick_at - beat_at <= SILENT:
        return
    p = past()
    if len(p['tries']) >= TRIES:                    # it keeps getting stuck, so restarting does not help: Settings says so
        beat_at = None
        core.save_setting('system_repair', json.dumps(p | {'gave_up': True}))
        core.changed()
    elif not p['tries'] or core.now() - p['tries'][-1] >= GAP:
        ask('screen', 'silent', 'homecore')


@router.post('/restart')
async def restart(new: Restart):
    if not ask(new.what, 'asked', 'family'):
        raise HTTPException(503, 'HomeCore cannot restart anything on this computer')
    return {}
