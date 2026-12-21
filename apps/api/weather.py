"""The weather of the place the family chose, from Open-Meteo. It gets the coordinates of the place, rounded to about a kilometre, and nothing else."""
import asyncio
import json
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

import agenda
import core

router = APIRouter(prefix='/api/weather')
FORECAST = ('https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,weather_code,is_day'
            '&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto')
PLACES = 'https://geocoding-api.open-meteo.com/v1/search?name={}&count=8&language=en'
EVERY, RETRY, FRESH = 1200, 120, 3 * 3600       # seconds: between two answers, after a missing one, and how long an answer counts as now
# The weather codes of the WMO, as Open-Meteo sends them. Two texts: by day, at night.
WORDS = {0: ('sunny', 'clear'), 1: ('mostly sunny', 'mostly clear'), 2: 'partly cloudy', 3: 'cloudy', 45: 'foggy', 48: 'freezing fog',
         51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 56: 'freezing drizzle', 57: 'freezing drizzle',
         61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
         71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'light snow',
         80: 'light rain showers', 81: 'rain showers', 82: 'heavy rain showers', 85: 'snow showers', 86: 'heavy snow showers',
         95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail'}
# The picture for each code: the screen draws a sign instead of the words. 'clear' is the sun by day and the moon at night.
ICONS = {0: 'clear', 1: 'clear', 2: 'partly', 3: 'cloudy', 45: 'fog', 48: 'fog', **dict.fromkeys((51, 53, 55, 56, 57), 'drizzle'),
         **dict.fromkeys((61, 63, 65, 66, 67, 80, 81, 82), 'rain'), **dict.fromkeys((71, 73, 75, 77, 85, 86), 'snow'), **dict.fromkeys((95, 96, 99), 'storm')}
MISSING = (agenda.Refused, *agenda.FAILED, KeyError, IndexError, TypeError, AttributeError)      # no answer, or not the one that was asked for
values = None                                   # {'now', 'today', 'tomorrow'} of the last answer
updated = problem = None


def words(code, day=True):
    text = WORDS.get(code, '')
    return text if isinstance(text, str) else text[not day]


def saved():
    return json.loads(core.setting('weather_place', 'null'))


async def ask(url):
    """Open-Meteo's answer. agenda.py has the way to the web: https, directly or through the Mac."""
    return json.loads(await asyncio.to_thread(agenda.download, url))


def read(answer):
    now, days = answer['current'], answer['daily']
    day = lambda i: {'high_c': round(days['temperature_2m_max'][i]), 'low_c': round(days['temperature_2m_min'][i]), 'text': words(days['weather_code'][i])}
    return {'now': {'temp_c': round(now['temperature_2m']), 'text': words(now['weather_code'], now['is_day']), 'icon': ICONS.get(now['weather_code'], ''), 'day': bool(now['is_day'])},
            'today': day(0), 'tomorrow': day(1)}


async def refresh():
    """A missing answer keeps the last weather and says what is wrong."""
    global values, updated, problem
    place = saved()
    if not place:
        return
    try:
        new = read(await ask(FORECAST.format(**place)))
    except MISSING:
        new = None
    if saved() != place:                        # the family chose another place in the meantime
        return
    if new:
        values, updated, problem = new, core.now(), None
    else:
        problem = 'The weather service does not answer'
    core.changed()


async def run():
    while True:
        await refresh()
        await asyncio.sleep(RETRY if problem else EVERY)


def state():
    place = saved()
    if not place:
        return None
    # Old weather is not the weather now.
    current = values if values and core.now() - updated < FRESH else dict.fromkeys(('now', 'today', 'tomorrow'))
    return {'place': place, **current, 'updated': updated, 'problem': problem}


@router.get('/places')
async def places(q: str = Query(min_length=1, max_length=60)):
    """Places with this name, for somebody who types on a phone. Open-Meteo gets the name that was typed, HomeCore does not keep it."""
    try:
        found = (await ask(PLACES.format(quote(q.strip())))).get('results', [])
        return [{'name': p['name'], 'region': p.get('admin1', ''), 'country': p.get('country', ''),
                 'lat': round(p['latitude'], 2), 'lon': round(p['longitude'], 2)} for p in found]
    except MISSING:
        raise HTTPException(502, 'The search for places does not answer')


class Place(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    region: str = Field(default='', max_length=80)
    country: str = Field(default='', max_length=80)
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


@router.put('/place')
async def put_place(new: Place):
    global values, updated, problem
    core.save_setting('weather_place', json.dumps(new.model_dump() | {'lat': round(new.lat, 2), 'lon': round(new.lon, 2)}))
    values = updated = problem = None           # the weather of the place before is not the weather here
    await refresh()
    return state()


@router.delete('/place')
async def delete_place():
    core.save_setting('weather_place', 'null')
    core.changed()
    return state()
