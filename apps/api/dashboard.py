"""What the home screen shows: app order, hidden apps, family mode, the sounds of the remote, the darker picture in the evening and the photos while nobody uses the TV."""
import json
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

import core

router = APIRouter(prefix='/api/dashboard')


class App(BaseModel):
    name: str = Field(max_length=40)
    hidden: bool = False


class Dashboard(BaseModel):
    apps: list[App] | None = Field(default=None, max_length=60)
    family_mode: bool | None = None
    sounds: bool | None = None
    evening: bool | None = None                                  # from 21:00 to 6:00 a darker picture and quieter sounds
    ambient_min: Literal[0, 5, 10, 20] | None = None             # minutes without a key until the photos come, 0 is never


def state():
    return {'apps': [], 'family_mode': False, 'sounds': True, 'evening': True, 'ambient_min': 5, **json.loads(core.setting('dashboard', '{}'))}


@router.put('')
async def put(new: Dashboard):
    """Changes only the parts that are sent."""
    core.save_setting('dashboard', json.dumps(state() | new.model_dump(exclude_none=True)))
    core.changed()
    return state()
