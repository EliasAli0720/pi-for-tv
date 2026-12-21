"""How long the TV may still show the streaming apps: a timer that runs out, and a time for each day. watch.py counts what is watched."""
import json
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

import core
import watch

router = APIRouter(prefix='/api/tvtime')


class Limit(BaseModel):
    minutes: Literal[0, 15, 30, 45, 60, 90, 120, 180] | None = None      # each day. 0: off
    scope: Literal['all', 'shelf'] | None = None                        # what counts: everything in the apps, or only what was opened from the children's shelf


class Timer(BaseModel):
    minutes: Literal[0, 10, 15, 20, 30, 45, 60, 90, 120]                # from now. 0: off


class More(BaseModel):
    minutes: Literal[0, 15, 30, 60]                                     # 0: no limit for the rest of today


def today(key):
    """What was decided for today only. Tomorrow it is forgotten: a timer that ran out last night does not close the apps in the morning."""
    value = json.loads(core.setting(key, '{}'))
    return value if value.get('day') == watch.day() else {}


def limit():
    return {'minutes': int(core.setting('watch_allowance', 0)), 'scope': 'all', **json.loads(core.setting('tvtime_limit', '{}'))}


def state():
    total, shelf = watch.today()
    l, extra, end, at = limit(), today('tvtime_extra'), today('tvtime_timer').get('end'), core.now()
    used = total if l['scope'] == 'all' else shelf
    left = (l['minutes'] + extra.get('minutes', 0)) * 60 - used if l['minutes'] and not extra.get('free') else None      # None: no limit
    limited = left is not None and (l['scope'] == 'all' or watch.session())       # the limit is for what is open now
    ends = [s for s in (end and end - at, left if limited else None) if s is not None]
    return {'limit': {**l, 'used_s': round(used), 'extra_min': extra.get('minutes', 0), 'free': bool(extra.get('free')),
                      'left_s': None if left is None else max(0, round(left)), 'over': left is not None and left <= 0},
            'timer': {'end': end, 'left_s': end and max(0, round(end - at)), 'over': bool(end) and at >= end},
            # What the apps and the home screen go by. stop: the apps close now, and why. left_s: how long until then, None: no end in sight.
            'stop': 'timer' if end and at >= end else 'limit' if limited and left <= 0 else None,
            'left_s': max(0, round(min(ends))) if ends else None, 'today_s': round(total)}


def changed():
    core.changed()
    return state()


_told = None


def tick():
    """Once a second: the moment the time runs out, and each of the last ten minutes, goes to the TV at once and not with the next state."""
    global _told
    now = state()
    step = (now['stop'], None if now['left_s'] is None or now['left_s'] > 600 else -(-now['left_s'] // 60))
    if step != _told:
        _told = step
        core.changed()


@router.put('/limit')
async def put_limit(new: Limit):
    """Changes only the parts that are sent."""
    core.save_setting('tvtime_limit', json.dumps(limit() | new.model_dump(exclude_none=True)))
    return changed()


@router.put('/timer')
async def put_timer(new: Timer):
    core.save_setting('tvtime_timer', json.dumps({'day': watch.day(), 'end': core.now() + new.minutes * 60} if new.minutes else {}))
    return changed()


@router.put('/more')
async def put_more(new: More):
    """More time from now, whatever would end it: a timer gets longer, and so does the time of today. If one of them is over, it starts again from now."""
    now, end = state(), today('tvtime_timer').get('end')
    extra, l = today('tvtime_extra'), now['limit']
    if not new.minutes:
        core.save_setting('tvtime_timer', '{}')
        core.save_setting('tvtime_extra', json.dumps({'day': watch.day(), 'minutes': extra.get('minutes', 0), 'free': True}))
    else:
        if end:
            core.save_setting('tvtime_timer', json.dumps({'day': watch.day(), 'end': max(end, core.now()) + new.minutes * 60}))
        if l['minutes'] and not l['free']:
            spent = max(0, -(-l['used_s'] // 60) - l['minutes'])        # minutes over the time of the day: they are given too, so that the new ones are really there
            core.save_setting('tvtime_extra', json.dumps({'day': watch.day(), 'minutes': max(extra.get('minutes', 0), spent) + new.minutes}))
    return changed()
