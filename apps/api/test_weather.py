import json

import pytest

import agenda
import core
import weather

PARIS = {'name': 'Paris', 'region': 'Île-de-France', 'country': 'France', 'lat': 48.85341, 'lon': 2.3488}
SAVED = PARIS | {'lat': 48.85, 'lon': 2.35}


def forecast(temp=4.3, code=71, day=1, highs=(6.4, 8.0), lows=(-0.6, 2.1), codes=(71, 0)):
    """An answer as Open-Meteo gives it."""
    return json.dumps({'latitude': 48.86, 'longitude': 2.34, 'utc_offset_seconds': 3600, 'timezone': 'Europe/Paris',
                       'current': {'time': '2026-12-15T12:00', 'interval': 900, 'temperature_2m': temp, 'weather_code': code, 'is_day': day},
                       'daily': {'time': ['2026-12-15', '2026-12-16'], 'weather_code': list(codes), 'temperature_2m_max': list(highs), 'temperature_2m_min': list(lows)}}).encode()


@pytest.fixture(autouse=True)
def web(monkeypatch):
    """What Open-Meteo answers: bytes, or an error to raise. web.asked has the addresses. Nothing is asked unless a test does."""
    class Web:
        answer, asked = forecast(), []

    def download(url):
        Web.asked.append(url)
        if isinstance(Web.answer, Exception):
            raise Web.answer
        return Web.answer
    monkeypatch.setattr(agenda, 'download', download)
    monkeypatch.delattr(weather, 'run')
    for name in ('values', 'updated', 'problem'):
        monkeypatch.setattr(weather, name, None)
    return Web


def put(api, place=PARIS):
    return api.put('/api/weather/place', json=place)


def test_the_weather_of_the_chosen_place(api, web):
    assert api.state()['weather'] is None and not web.asked                     # without a place nothing is asked
    r = put(api)
    assert r.status_code == 200 and r.json() == api.state()['weather'] == {
        'place': SAVED, 'now': {'temp_c': 4, 'text': 'light snow', 'icon': 'snow', 'day': True}, 'today': {'high_c': 6, 'low_c': -1, 'text': 'light snow'},
        'tomorrow': {'high_c': 8, 'low_c': 2, 'text': 'sunny'}, 'updated': core.now(), 'problem': None}
    # Only the rounded coordinates leave the Pi, not the name of the place.
    assert web.asked == ['https://api.open-meteo.com/v1/forecast?latitude=48.85&longitude=2.35&current=temperature_2m,weather_code,is_day'
                         '&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=2&timezone=auto']
    assert api.delete('/api/weather/place').json() is None and api.state()['weather'] is None
    assert put(api, PARIS | {'lat': 91}).status_code == 422 and put(api, {'name': 'Nowhere'}).status_code == 422


def test_words_for_day_and_night(api, web):
    web.answer = forecast(code=0, day=0, codes=(1, 95))
    w = put(api).json()
    assert (w['now'], w['today']['text'], w['tomorrow']['text']) == ({'temp_c': 4, 'text': 'clear', 'icon': 'clear', 'day': False}, 'mostly sunny', 'thunderstorms')
    assert [weather.words(c, day) for c in (0, 1, 2) for day in (1, 0)] == ['sunny', 'clear', 'mostly sunny', 'mostly clear', 'partly cloudy', 'partly cloudy']
    assert weather.words(81) == 'rain showers' and weather.words(1234) == ''   # a code nobody knows has no words, the temperature is still right
    assert all(isinstance(t, str) and t == t.lower() for text in weather.WORDS.values() for t in ([text] if isinstance(text, str) else text))
    assert weather.ICONS.keys() == weather.WORDS.keys()          # every kind of weather has its sign


def test_a_missing_answer_keeps_the_weather_for_three_hours(api, web):
    put(api)
    first = core.now()
    for answer in (TimeoutError(), agenda.Refused('The site of this link answers with error 429'), b'<html>Sign in to this Wi-Fi</html>', b'{"error": true}',
                   forecast(temp=None), forecast(highs=(6.4,))):
        api.wait(20)
        web.answer = answer
        api.run(weather.refresh)
        w = api.state()['weather']
        assert (w['now']['temp_c'], w['updated'], w['problem']) == (4, first, 'The weather service does not answer')
    api.wait(59)
    assert api.state()['weather']['now']
    api.wait(1)                                                     # three hours old: not the weather now
    assert api.state()['weather'] == {'place': SAVED, 'now': None, 'today': None, 'tomorrow': None, 'updated': first, 'problem': 'The weather service does not answer'}
    web.answer = forecast(temp=-3.5, code=3)
    api.run(weather.refresh)
    w = api.state()['weather']
    assert (w['now'], w['updated'], w['problem']) == ({'temp_c': -4, 'text': 'cloudy', 'icon': 'cloudy', 'day': True}, core.now(), None)


def test_a_new_place_never_shows_the_weather_of_the_one_before(api, web):
    put(api)
    web.answer = TimeoutError()
    w = put(api, {'name': 'Berlin', 'country': 'Germany', 'lat': 52.52, 'lon': 13.405}).json()
    assert (w['place'], w['now'], w['problem']) == ({'name': 'Berlin', 'region': '', 'country': 'Germany', 'lat': 52.52, 'lon': 13.4}, None, 'The weather service does not answer')
    assert 'latitude=52.52&longitude=13.4&' in web.asked[-1]


def test_an_answer_for_the_place_before_is_dropped(api, web, monkeypatch):
    put(api)
    ask = weather.ask

    async def meanwhile(url):
        answer = await ask(url)
        core.save_setting('weather_place', json.dumps({'name': 'Berlin', 'region': '', 'country': 'Germany', 'lat': 52.52, 'lon': 13.4}))
        return answer
    monkeypatch.setattr(weather, 'ask', meanwhile)
    web.answer = forecast(temp=30)
    api.run(weather.refresh)
    assert weather.values['now']['temp_c'] == 4


def test_places_are_found_by_name(api, web):
    web.answer = json.dumps({'results': [
        {'id': 2988507, 'name': 'Paris', 'latitude': 48.85341, 'longitude': 2.3488, 'country_code': 'FR', 'country': 'France', 'admin1': 'Île-de-France', 'population': 2138551},
        {'id': 4717560, 'name': 'Paris', 'latitude': 33.66094, 'longitude': -95.55551, 'country': 'United States', 'admin1': 'Texas', 'admin2': 'Lamar'},
        {'id': 1, 'name': 'Paris', 'latitude': -0.5, 'longitude': 0.004}], 'generationtime_ms': 0.5}).encode()
    found = api.get('/api/weather/places', params={'q': ' São Paulo '})
    assert found.json() == [{'name': 'Paris', 'region': 'Île-de-France', 'country': 'France', 'lat': 48.85, 'lon': 2.35},
                            {'name': 'Paris', 'region': 'Texas', 'country': 'United States', 'lat': 33.66, 'lon': -95.56},
                            {'name': 'Paris', 'region': '', 'country': '', 'lat': -0.5, 'lon': 0.0}]
    assert web.asked == ['https://geocoding-api.open-meteo.com/v1/search?name=S%C3%A3o%20Paulo&count=8&language=en']
    assert put(api, found.json()[1]).json()['place'] == found.json()[1]         # what the list gives is what a place takes
    web.answer = b'{"generationtime_ms": 0.3}'
    assert api.get('/api/weather/places', params={'q': 'Xyzzy'}).json() == []
    web.answer = TimeoutError()
    r = api.get('/api/weather/places', params={'q': 'Paris'})
    assert (r.status_code, r.json()['detail']) == (502, 'The search for places does not answer')
    assert api.get('/api/weather/places', params={'q': ''}).status_code == 422 and api.get('/api/weather/places').status_code == 422
