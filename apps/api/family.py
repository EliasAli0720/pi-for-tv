"""Small things for the family: how many sleeps until a special day, and bedtime, which turns the TV off."""
import json

from fastapi import APIRouter
from pydantic import BaseModel, Field

import core

router = APIRouter(prefix='/api/family')
LATE = 600                                      # if the TV could not be turned off for 10 minutes, it is not tried any more


class Day(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    shown: bool
    month: int | None = Field(default=None, ge=1, le=12)        # only birthdays have a date here. The screen knows the festivals
    day: int | None = Field(default=None, ge=1, le=31)


class Bedtime(BaseModel):
    minutes: int = Field(ge=0, le=180)          # 0: off


def bedtime():
    """When the TV goes off, or None."""
    end = float(core.setting('bedtime', 0))
    return end if end and core.now() < end + LATE else None


def state():
    return {'days': json.loads(core.setting('days', 'null')), 'bedtime': bedtime(), 'now': core.now()}


@router.put('/days')
async def put_days(days: list[Day]):
    core.save_setting('days', json.dumps([d.model_dump(exclude_none=True) for d in days[:40]]))
    core.changed()
    return state()


@router.put('/bedtime')
async def put_bedtime(new: Bedtime):
    core.save_setting('bedtime', core.now() + new.minutes * 60 if new.minutes else 0)
    core.changed()
    return state()


# system/homecore-bluetooth-remote.py asks every two seconds, because only it can turn the TV off. It sets bedtime to 0 afterwards.
@router.get('/bedtime')
async def get_bedtime():
    end = bedtime()
    return {'over': bool(end) and core.now() >= end}
