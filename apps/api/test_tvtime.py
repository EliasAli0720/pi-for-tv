import core
from test_watch import now, play

OFF = {'end': None, 'left_s': None, 'over': False}


def time(api):
    return api.state()['tvtime']


def test_nothing_ends_at_first(api):
    assert time(api) == {'limit': {'minutes': 0, 'scope': 'all', 'used_s': 0, 'extra_min': 0, 'free': False, 'left_s': None, 'over': False},
                         'timer': OFF, 'stop': None, 'left_s': None, 'today_s': 0, 'locked': False}


def test_a_timer_runs_out_and_more_time_starts_it_again(api):
    t = api.put('/api/tvtime/timer', json={'minutes': 30}).json()
    assert (t['timer']['left_s'], t['left_s'], t['stop']) == (1800, 1800, None)
    api.wait(29)
    assert (time(api)['left_s'], time(api)['stop']) == (60, None)
    api.wait(1)
    t = time(api)
    assert (t['stop'], t['left_s'], t['timer']['left_s'], t['timer']['over']) == ('timer', 0, 0, True)
    api.wait(20)                                                                          # nobody was there for a while
    t = api.put('/api/tvtime/more', json={'minutes': 15}).json()
    assert (t['stop'], t['left_s']) == (None, 900)                                        # from now, not from when it ran out
    assert api.put('/api/tvtime/more', json={'minutes': 15}).json()['left_s'] == 1800     # a running one gets longer
    assert api.put('/api/tvtime/timer', json={'minutes': 0}).json()['timer'] == OFF
    assert api.put('/api/tvtime/more', json={'minutes': 15}).json()['left_s'] is None     # nothing to make longer
    for minutes in (-5, 7, 500, '30 min'):
        assert api.put('/api/tvtime/timer', json={'minutes': minutes}).status_code == 422
    assert api.put('/api/tvtime/more', json={'minutes': 20}).status_code == 422


def test_a_timer_of_last_night_does_not_close_the_apps_in_the_morning(api):
    api.put('/api/tvtime/timer', json={'minutes': 30})
    api.wait(31)
    assert time(api)['stop'] == 'timer'
    api.wait(16 * 60)                                                                     # 04:31
    assert time(api)['stop'] is None and time(api)['timer'] == OFF


def test_the_time_of_a_day_counts_everything_in_the_apps(api):
    assert api.put('/api/tvtime/limit', json={'minutes': 30}).json()['limit']['scope'] == 'all'
    play(api, 29 * 60 + 45)
    t = time(api)
    assert (t['limit']['used_s'], t['left_s'], t['stop'], t['today_s']) == (1785, 15, None, 1785)
    api.wait(.25); now(api)
    t = time(api)
    assert (t['limit']['over'], t['stop'], t['left_s']) == (True, 'limit', 0)
    play(api, 120)                                                                        # the apps did not close in time
    t = api.put('/api/tvtime/more', json={'minutes': 15}).json()
    assert (t['stop'], t['left_s'], t['limit']['extra_min']) == (None, 900, 17)           # the two minutes over are given too
    assert api.put('/api/tvtime/more', json={'minutes': 30}).json()['left_s'] == 2700
    assert api.put('/api/tvtime/limit', json={'minutes': 60}).json()['limit'] == {'minutes': 60, 'scope': 'all', 'used_s': 1920, 'extra_min': 47, 'free': False, 'left_s': 4500, 'over': False}
    t = api.put('/api/tvtime/more', json={'minutes': 0}).json()                           # no limit today
    assert (t['limit']['free'], t['limit']['left_s'], t['left_s'], t['stop']) == (True, None, None, None)
    api.wait(16 * 60)                                                                     # the next day has its own time again
    assert time(api)['limit'] == {'minutes': 60, 'scope': 'all', 'used_s': 0, 'extra_min': 0, 'free': False, 'left_s': 3600, 'over': False}
    assert api.put('/api/tvtime/limit', json={'minutes': 0}).json()['left_s'] is None     # off
    for minutes in (-30, 20, 240, '30 min'):
        assert api.put('/api/tvtime/limit', json={'minutes': minutes}).status_code == 422
    assert api.put('/api/tvtime/limit', json={'scope': 'films'}).status_code == 422


def test_only_the_shelf_counts_if_the_family_says_so(api):
    api.put('/api/tvtime/limit', json={'minutes': 30, 'scope': 'shelf'})
    play(api, 60)                                                                         # the parents
    t = time(api)
    assert (t['limit']['used_s'], t['limit']['left_s'], t['left_s'], t['today_s']) == (0, 1800, None, 60)      # nothing from the shelf is open: no end in sight
    api.put('/api/watch/session', json={'shelf': True})
    assert time(api)['left_s'] == 1800
    play(api, 1800)
    assert time(api)['stop'] == 'limit'
    api.put('/api/watch/session', json={'shelf': False})                                  # the parents go on
    t = time(api)
    assert (t['stop'], t['limit']['over'], t['left_s']) == (None, True, None)
    assert api.put('/api/tvtime/timer', json={'minutes': 10}).json()['left_s'] == 600     # a timer is for everybody


def test_the_nearer_end_counts(api):
    api.put('/api/tvtime/limit', json={'minutes': 30})
    assert api.put('/api/tvtime/timer', json={'minutes': 45}).json()['left_s'] == 1800
    assert api.put('/api/tvtime/timer', json={'minutes': 10}).json()['left_s'] == 600
    t = api.put('/api/tvtime/more', json={'minutes': 15}).json()                          # both get longer
    assert (t['timer']['left_s'], t['limit']['left_s'], t['left_s']) == (1500, 2700, 1500)
    t = api.put('/api/tvtime/more', json={'minutes': 0}).json()
    assert (t['timer'], t['left_s']) == (OFF, None)


def test_the_time_that_was_set_before_this_page_existed_still_counts(api):
    api.run(core.save_setting, 'watch_allowance', 45)
    assert time(api)['limit']['minutes'] == 45 and time(api)['limit']['scope'] == 'all'
    assert api.put('/api/tvtime/limit', json={'scope': 'shelf'}).json()['limit']['minutes'] == 45


def test_a_phone_of_the_house_sets_it_and_a_grandparents_phone_does_not(api, phone, family_phone):
    assert phone.put('/api/tvtime/timer', json={'minutes': 30}).json()['left_s'] == 1800
    assert phone.put('/api/tvtime/more', json={'minutes': 15}).status_code == 200
    assert phone.get('/api/state').json()['tvtime']['left_s'] == 2700
    assert family_phone.put('/api/tvtime/timer', json={'minutes': 0}).status_code == 403
    assert time(api)['left_s'] == 2700


def test_the_tv_hears_at_once_when_the_time_runs_out(api):
    import tvtime
    api.put('/api/tvtime/timer', json={'minutes': 15})
    tvtime.tick(); core._changed.clear()
    tvtime.tick()
    assert not core._changed.is_set()                       # far from the end nothing is new from one second to the next
    api.wait(6); tvtime.tick()
    assert core._changed.is_set()                           # 9 minutes left: each minute goes to the TV for its notices
    core._changed.clear(); api.wait(9); tvtime.tick()
    assert core._changed.is_set() and time(api)['stop'] == 'timer'


def test_the_parents_code(api, phone):
    ask = lambda code: api.post('/api/tvtime/open', json={'code': code}).status_code
    assert api.put('/api/tvtime/code', json={'code': 'UULR'}).json()['locked'] is True
    assert 'UULR' not in api.get('/api/state').text                                       # no screen and no phone learns it
    assert [ask('UULL'), ask(''), ask('UULR')] == [403, 403, 200]
    assert [ask('DDDD') for _ in range(5)] == [403] * 5 and ask('UULR') == 429            # guessing does not get far
    api.wait(1)
    assert ask('UULR') == 200
    for code in ('UUL', 'UULRR', 'uulr', '1234'):
        assert api.put('/api/tvtime/code', json={'code': code}).status_code == 422
    assert phone.put('/api/tvtime/code', json={'code': ''}).json()['locked'] is False     # the way back for who forgot it
