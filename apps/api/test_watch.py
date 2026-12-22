from datetime import datetime

import pytest

import core
import homecore

SERIES = {'app': 'Disney+', 'title': 'Bluey', 'detail': 'Season 2, episode 4', 'picture': 'https://img.example.com/bluey.jpg',
          'url': 'https://www.disneyplus.com/browse/entity-1', 'position_s': 120, 'duration_s': 420, 'playing': True}
FILM = {'app': 'Netflix', 'title': 'Totoro', 'detail': '', 'picture': 'https://img.example.com/totoro.jpg',
        'url': 'https://www.netflix.com/title/60032294', 'position_s': 600, 'duration_s': 5200, 'playing': True}


def watch(api):
    return api.state()['watch']


def now(api, report=SERIES, **more):
    return api.post('/api/watch/now', json=report | more)


def pin(api, n=1, **more):
    return api.put('/api/watch/shelf', json={'app': 'Netflix', 'title': f'Film {n}', 'picture': f'https://img.example.com/{n}.jpg', 'url': f'https://www.netflix.com/title/{n}'} | more)


def play(api, seconds, report=SERIES):
    """Reports every 15 seconds, as the screens do."""
    now(api, report)
    for _ in range(seconds // 15):
        api.wait(.25)
        now(api, report)


def test_empty(api, phone):
    assert watch(api) == {'recent': [], 'shelf': [], 'today_s': 0, 'session': {'shelf': False},
                          'prefs': {'audio': '', 'subtitles': '', 'skip_intro': False}, 'health': {}, 'checked': None}
    assert phone.put('/api/watch/session', json={'shelf': True}).status_code == 403         # only the TV
    assert 'watch' not in phone.get('/api/state').json()


def test_the_newest_report_of_each_title_is_kept(api):
    assert now(api).status_code == 200
    api.wait(1)
    now(api, FILM)
    api.wait(1)
    now(api, detail='Season 2, episode 5', position_s=30, playing=False)
    recent = watch(api)['recent']
    assert [r['title'] for r in recent] == ['Bluey', 'Totoro']                           # the newest first, each once
    assert recent[0] == {'app': 'Disney+', 'title': 'Bluey', 'detail': 'Season 2, episode 5', 'picture': SERIES['picture'], 'url': SERIES['url'], 'left_s': 390, 'length_s': SERIES['duration_s'], 'at': api.clock['t']}
    assert recent[1]['left_s'] == 4600 and recent[1]['at'] == api.clock['t'] - 60


def test_twelve_titles_at_most(api):
    for n in range(14):
        now(api, FILM, url=f'https://www.netflix.com/title/{n}', title=f'Film {n}')
        api.wait(1)
    assert [r['title'] for r in watch(api)['recent']] == [f'Film {n}' for n in range(13, 1, -1)]
    now(api, FILM, url='https://www.netflix.com/title/2', title='Film 2')              # an old one again does not push anything out
    assert [r['title'] for r in watch(api)['recent']] == ['Film 2'] + [f'Film {n}' for n in range(13, 2, -1)]


def test_a_finished_film_leaves_and_a_series_stays(api):
    now(api, FILM, position_s=4939)
    assert len(watch(api)['recent']) == 1                                                 # 94.98 percent
    now(api, FILM, position_s=4940, playing=False)
    assert watch(api)['recent'] == []
    now(api, position_s=419, playing=False)
    assert watch(api)['recent'][0]['left_s'] == 1                                         # the next episode comes
    now(api, FILM, position_s=50, duration_s=0)
    assert watch(api)['recent'][0]['title'] == 'Totoro' and watch(api)['recent'][0]['left_s'] == 0      # no length, so no end


def test_seconds_of_today(api):
    now(api)
    assert watch(api)['today_s'] == 0                                                     # the first report only starts the clock
    api.wait(.25); now(api)
    api.wait(.25); now(api, FILM)                                                         # all apps together
    assert watch(api)['today_s'] == 30
    api.wait(.1); now(api, playing=False)
    assert watch(api)['today_s'] == 36
    api.wait(10); now(api)                                                                # paused in between
    assert watch(api)['today_s'] == 36
    api.wait(10); now(api)                                                                # the page was closed without a word: 30 seconds at most
    assert watch(api)['today_s'] == 66


def test_a_day_ends_at_four(api):
    api.put('/api/watch/session', json={'shelf': True})
    play(api, 1800)
    assert datetime.fromtimestamp(api.clock['t']).hour == 12
    api.wait(15 * 60 + 29)                                                                # 03:59 at night
    assert watch(api)['today_s'] == 1800
    api.wait(1)
    w = watch(api)
    assert w['today_s'] == 0 and len(w['recent']) == 1                                    # what was watched stays


@pytest.mark.parametrize('wrong', [
    {'app': 'Hulu'}, {'app': 'Netflix'},                                                  # an unknown app, and Disney's address under another name
    {'url': 'http://www.disneyplus.com/browse/1'}, {'url': 'https://disneyplus.com.example.com/1'}, {'url': 'https://example.com/www.disneyplus.com'},
    {'url': 'https://www.disneyplus.com@example.com/'}, {'url': 'https://example.com\\@www.disneyplus.com/'}, {'url': 'https://www.disneyplus.com:8443/'},
    {'url': 'https://WWW.DISNEYPLUS.COM/'}, {'url': 'javascript:alert(1)'}, {'url': 'https://www.disneyplus.com/a b'}, {'url': 'https://www.disneyplus.com/a\n'},
    {'url': 'https://www.disneyplus.com/' + 'a' * 480}, {'url': ''},
    {'picture': 'http://img.example.com/1.jpg'}, {'picture': 'data:image/png;base64,AAAA'}, {'picture': '/api/media/file?path=1.jpg'},
    {'picture': 'https://img.example.com/' + 'a' * 480}, {'title': ''}, {'title': 'a' * 201}, {'detail': None}, {'playing': None},
    {'position_s': -1}, {'duration_s': None}, {'duration_s': 1e9}])
def test_only_addresses_of_the_app_itself(api, wrong):
    assert now(api, **wrong).status_code == 422
    if not {'detail', 'playing', 'position_s', 'duration_s'} & set(wrong):
        assert pin(api, **{'app': 'Disney+', 'url': SERIES['url']} | wrong).status_code == 422
    assert watch(api)['recent'] == [] and watch(api)['shelf'] == []


def test_every_app_has_its_host(api):
    for app, url in {'Netflix': 'https://www.netflix.com/title/1', 'YouTube': 'https://www.youtube.com/tv#/watch?v=abc', 'Disney+': 'https://www.disneyplus.com/browse/1',
                     'Prime Video': 'https://www.primevideo.com/detail/1', 'Apple TV': 'https://tv.apple.com/show/1?l=en'}.items():
        assert now(api, app=app, url=url).status_code == 200
        assert now(api, app=app, url=url.replace('://', '://m.')).status_code == 422
    assert len(watch(api)['recent']) == 5
    assert now(api, picture='https://M.media-amazon.com/images/I/1._UR1920,1080_.jpg?a=b&c=d').status_code == 200      # pictures come from any https host


def test_shelf(api):
    assert pin(api, 1).json()['shelf'] == [{'id': 1, 'app': 'Netflix', 'title': 'Film 1', 'picture': 'https://img.example.com/1.jpg', 'url': 'https://www.netflix.com/title/1'}]
    for n in range(2, 9):
        assert pin(api, n).status_code == 200
    full = pin(api, 9)
    assert full.status_code == 409 and full.json()['detail'] == 'The shelf is full with 8 pictures. Take one off first'
    titles = lambda: [p['title'] for p in watch(api)['shelf']]
    assert titles() == [f'Film {n}' for n in range(1, 9)]
    assert pin(api, 3, title='The same address under another name').status_code == 200    # it was there: off, also when the shelf is full
    assert titles() == ['Film 1', 'Film 2', 'Film 4', 'Film 5', 'Film 6', 'Film 7', 'Film 8']
    pin(api, 9)
    assert titles()[-1] == 'Film 9'
    first = watch(api)['shelf'][0]['id']
    assert api.delete(f'/api/watch/shelf/{first}').status_code == 200 and api.delete(f'/api/watch/shelf/{first}').status_code == 200
    assert titles() == ['Film 2', 'Film 4', 'Film 5', 'Film 6', 'Film 7', 'Film 8', 'Film 9']


def test_shelf_order(api):
    for n in range(1, 4):
        pin(api, n)
    ids = {p['title']: p['id'] for p in watch(api)['shelf']}
    move = lambda title, dx: api.put(f"/api/watch/shelf/{ids[title]}/move", json={'dx': dx})
    titles = lambda: [p['title'] for p in watch(api)['shelf']]
    assert move('Film 1', 1).status_code == 200 and titles() == ['Film 2', 'Film 1', 'Film 3']
    move('Film 1', 1); move('Film 1', 1)                                                  # at the end it stays
    assert titles() == ['Film 2', 'Film 3', 'Film 1']
    move('Film 3', -1); move('Film 3', -1)
    assert titles() == ['Film 3', 'Film 2', 'Film 1']
    assert move('Film 1', 2).status_code == 422 and move('Film 1', 0).status_code == 422
    assert api.put('/api/watch/shelf/99/move', json={'dx': 1}).status_code == 404
    pin(api, 4)                                                                           # a new one goes to the end
    assert titles() == ['Film 3', 'Film 2', 'Film 1', 'Film 4']


def test_session(api):
    assert api.put('/api/watch/session', json={'shelf': True}).status_code == 200 and watch(api)['session'] == {'shelf': True}
    assert api.put('/api/watch/session', json={'shelf': False}).status_code == 200 and watch(api)['session'] == {'shelf': False}
    assert api.put('/api/watch/session', json={}).status_code == 422


def test_prefs(api):
    put = lambda **parts: api.put('/api/watch/prefs', json=parts)
    assert put(audio='en').json()['prefs'] == {'audio': 'en', 'subtitles': '', 'skip_intro': False}
    put(subtitles='off'); put(skip_intro=True)                                            # only the parts that are sent
    assert watch(api)['prefs'] == {'audio': 'en', 'subtitles': 'off', 'skip_intro': True}
    assert put(audio='', subtitles='zho').json()['prefs'] == {'audio': '', 'subtitles': 'zho', 'skip_intro': True}
    for wrong in ({'audio': 'off'}, {'audio': 'English'}, {'audio': 'e'}, {'audio': 'EN'}, {'audio': 'en-US'}, {'subtitles': 'none'}, {'subtitles': 'zh-Hans'}, {'skip_intro': 'sometimes'}):
        assert put(**wrong).status_code == 422
    assert watch(api)['prefs'] == {'audio': '', 'subtitles': 'zho', 'skip_intro': True}


def test_health_and_the_nightly_check(api):
    post = lambda **report: api.post('/api/watch/health', json=report)
    assert post(app='Netflix', ok=True, signed_in=True, reason='').status_code == 200
    api.wait(5)
    post(app='Disney+', ok=False, signed_in=False, reason='Disney+ asks to sign in')
    assert watch(api)['health'] == {'Netflix': {'ok': True, 'signed_in': True, 'reason': '', 'at': api.clock['t'] - 300},
                                    'Disney+': {'ok': False, 'signed_in': False, 'reason': 'Disney+ asks to sign in', 'at': api.clock['t']}}
    post(app='Disney+', ok=True, signed_in=True, reason='')                               # the newest answer of each app
    assert watch(api)['health']['Disney+']['ok'] and len(watch(api)['health']) == 2
    assert post(app='Hulu', ok=True, signed_in=True, reason='').status_code == 422 and post(app='Netflix', ok=True).status_code == 422
    assert post(app='Netflix', ok=False, signed_in=True, reason='a' * 201).status_code == 422
    assert watch(api)['checked'] is None
    assert api.post('/api/watch/checked').status_code == 200 and watch(api)['checked'] == api.clock['t']


def test_a_report_without_a_picture_counts_but_is_not_offered(api):
    now(api, picture='')
    api.wait(.25)
    assert now(api, picture='').status_code == 200
    assert watch(api)['today_s'] == 15 and watch(api)['recent'] == []
    assert pin(api, picture='').status_code == 422           # the shelf is pictures only


def test_a_youtube_video_that_is_over_leaves_like_a_film(api):
    video = {'app': 'YouTube', 'title': 'Cats', 'detail': 'A channel', 'picture': 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
             'url': 'https://www.youtube.com/tv#/watch?v=abc', 'position_s': 100, 'duration_s': 300, 'playing': True}
    now(api, video)
    assert [r['title'] for r in watch(api)['recent']] == ['Cats']
    now(api, video, position_s=299, playing=False)
    assert watch(api)['recent'] == []
    now(api, position_s=419, playing=False)                 # an episode that is over stays: the next one comes
    assert [r['title'] for r in watch(api)['recent']] == ['Bluey']


def test_a_database_from_before_the_length_was_kept(api):
    now(api, **FILM)
    core.db.execute('ALTER TABLE watch_recent DROP COLUMN length_s')
    api.run(homecore.watch.setup); api.run(homecore.watch.setup)
    assert [(r['title'], r['left_s'], r['length_s']) for r in watch(api)['recent']] == [('Totoro', 4600, 0)]      # nothing is lost
    now(api, **FILM)
    assert watch(api)['recent'][0]['length_s'] == 5200
