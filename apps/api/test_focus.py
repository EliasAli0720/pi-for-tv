import sqlite3
import time
import uuid
from datetime import date, datetime

import pytest

import core
import focus
from conftest import NOON


@pytest.fixture
def api(api):
    api.focus = lambda: api.state()['focus']
    api.start = lambda minutes=50, **k: api.post('/api/focus/sessions', json={'category': 'Reading', 'planned_min': minutes, **k})
    api.do = lambda action: api.patch(f"/api/focus/sessions/{api.focus()['session']['id']}", json={'action': action})
    return api


def test_paused_time_does_not_count(api):
    assert api.start().status_code == 201
    api.wait(10); assert api.do('pause').status_code == 200
    api.wait(30); assert api.focus()['session']['elapsed_s'] == 600
    api.do('resume'); api.wait(5); api.do('complete')
    f = api.focus()
    assert f['today_min'] == 15 and f['session'] is None


def test_session_ends_at_its_planned_time_even_after_a_long_gap(api):
    api.start(25); api.wait(300)
    api.run(focus.tick)
    f = api.focus()
    assert f['session'] is None and f['today_min'] == 25


def test_only_one_open_session_and_repeats_are_ignored(api):
    same = str(uuid.uuid4())
    assert api.start(id=same).status_code == 201
    assert api.start(id=same).status_code == 201
    assert api.start().status_code == 409
    api.do('pause'); assert api.start().status_code == 409
    assert core.db.execute('SELECT COUNT(*) FROM sessions').fetchone()[0] == 1


def test_cancelled_sessions_do_not_count(api):
    api.start(); api.wait(20); api.do('cancel')
    assert api.focus()['today_min'] == 0


def test_wrong_actions_are_refused(api):
    api.start()
    assert api.do('resume').status_code == 409
    assert api.do('explode').status_code == 422
    assert api.patch(f'/api/focus/sessions/{uuid.uuid4()}', json={'action': 'pause'}).status_code == 409
    api.do('complete')
    assert api.start(0).status_code == 422 and api.start(category='Nope').status_code == 422


def test_session_over_midnight_is_split_between_days(api):
    api.clock['t'] = datetime(2026, 12, 15, 23, 40).timestamp()
    api.start(60); api.wait(50); api.do('complete')
    a, b = api.get('/api/focus/summary?days=2').json()
    assert (a['date'], a['categories'], b['date'], b['categories']) == ('2026-12-15', {'Reading': 20}, '2026-12-16', {'Reading': 30})
    assert api.focus()['today_min'] == 30 and api.focus()['week_min'] == 50


def test_goal_and_categories_are_saved(api):
    assert api.focus()['goal_min'] is None
    assert api.put('/api/focus/settings', json={'goal_min': 180}).json()['goal_min'] == 180
    assert api.put('/api/focus/categories', json={'names': ['学中文', ' Reading ', 'Reading']}).json()['categories'] == ['学中文', 'Reading']


def test_summary_counts_completed_sessions_and_finished_tasks_per_day(api):
    api.start(25); api.wait(25); api.run(focus.tick)
    api.start(); api.wait(5); api.do('cancel')
    api.post('/api/focus/tasks', json={'title': 'Mix the song'}); api.patch('/api/focus/tasks/1', json={'done': True})
    api.wait(24 * 60); api.start(); api.wait(10); api.do('complete')
    a, b = api.get('/api/focus/summary?days=2').json()
    assert (a['sessions'], a['tasks'], a['categories']) == (1, 1, {'Reading': 25}) and (b['sessions'], b['tasks']) == (1, 0)
    assert api.focus()['week'][-2:] == [a, b] and len(api.focus()['week']) == 7


def test_recent_sessions_are_completed_ones_newest_first(api):
    api.start(); api.wait(10); api.do('complete')
    api.start(category='Business'); api.wait(5); api.do('cancel')
    api.start(category='Exercise'); api.wait(20); api.do('pause'); api.wait(5); api.do('complete')
    api.start()
    r = api.get('/api/focus/sessions').json()
    assert [(s['category'], s['minutes'], s['task']) for s in r] == [('Exercise', 20, None), ('Reading', 10, None)]
    assert r[0]['ended'] == api.clock['t'] - 300                        # the pause before it was completed is not work
    assert len(api.get('/api/focus/sessions?limit=1').json()) == 1


@pytest.mark.parametrize('minutes, rest', [(25, 5), (50, 10), (90, 18)])
def test_break_is_offered_after_a_session_and_ends_by_itself(api, minutes, rest):
    assert api.focus()['break'] is None and api.post('/api/focus/break').status_code == 409
    api.start(minutes); assert api.focus()['break'] is None
    api.wait(minutes); api.run(focus.tick)
    assert api.focus()['break'] == {'total_s': rest * 60, 'elapsed_s': 0, 'running': False}
    api.post('/api/focus/break'); api.wait(2); api.post('/api/focus/break')         # the second one changes nothing
    assert api.focus()['break'] == {'total_s': rest * 60, 'elapsed_s': 120, 'running': True}
    api.wait(rest - 2)
    assert api.focus()['break'] is None and api.focus()['today_min'] == minutes     # no focus time, and not offered again


def test_break_can_end_early_and_a_new_session_ends_it(api):
    api.start(); api.wait(50); api.run(focus.tick)
    api.post('/api/focus/break'); api.wait(1)
    assert api.delete('/api/focus/break').json()['break'] is None
    api.start(); api.wait(50); api.run(focus.tick); api.post('/api/focus/break'); api.wait(1)
    api.start(); assert api.focus()['break'] is None and api.post('/api/focus/break').status_code == 409
    api.do('cancel'); assert api.focus()['break'] is None                           # the old break does not come back


def test_no_break_after_cancelled_very_short_or_long_gone_sessions(api):
    api.start(); api.wait(30); api.do('cancel'); assert api.focus()['break'] is None
    api.start(); api.wait(2); api.do('complete'); assert api.focus()['break'] is None
    api.start(); api.wait(30); api.do('complete'); api.wait(14); assert api.focus()['break']
    api.wait(1); assert api.focus()['break'] is None


def test_end_of_a_break_is_sent_to_the_screens(api):
    api.start(); api.wait(50); api.run(focus.tick); api.post('/api/focus/break')
    with api.websocket_connect('ws://localhost/api/events') as ws:
        while not ws.receive_json()['focus']['break']: pass
        api.wait(10); began = time.monotonic()
        while ws.receive_json()['focus']['break']: pass
        assert time.monotonic() - began < 5                              # not only with the update every 10 seconds


def test_tasks_collect_minutes_and_finish(api):
    add = lambda title, **k: api.post('/api/focus/tasks', json={'title': title, **k})
    change = lambda id, **k: api.patch(f'/api/focus/tasks/{id}', json=k)
    add(' Mix the song ', category='Music production'); add('Call the bank')
    assert add('  ').status_code == 422 and add('x', category='Nope').status_code == 422
    assert [(t['id'], t['title'], t['category'], t['current'], t['done']) for t in api.focus()['tasks']] == \
        [(1, 'Mix the song', 'Music production', False, False), (2, 'Call the bank', None, False, False)]
    change(1, current=True); change(2, current=True)
    assert [(t['id'], t['current']) for t in api.focus()['tasks']] == [(2, True), (1, False)]       # only one, and it is on top
    api.start(task_id=2); api.wait(10); assert api.focus()['session']['task'] == 'Call the bank'
    api.do('complete'); api.start(task_id=2); api.wait(5); api.do('cancel'); api.start(); api.wait(7); api.do('complete')
    assert [t['min'] for t in api.focus()['tasks']] == [10, 0]
    assert [s['task'] for s in api.get('/api/focus/sessions').json()] == [None, 'Call the bank']
    change(2, done=True)
    assert [(t['id'], t['current'], t['done']) for t in api.focus()['tasks']] == [(1, False, False), (2, False, True)]
    assert api.start(task_id=2).status_code == 422 and api.start(task_id=99).status_code == 422 and change(2, current=True).status_code == 409
    change(2, done=False); assert not any(t['done'] for t in api.focus()['tasks'])
    change(2, done=True); api.wait(24 * 60); assert [t['id'] for t in api.focus()['tasks']] == [1]  # yesterday's are out of the way
    assert change(99, done=True).status_code == 404


def test_deleting_a_task_keeps_its_time_and_an_open_session(api):
    api.post('/api/focus/tasks', json={'title': 'Mix the song'}); api.start(task_id=1); api.wait(10)
    assert api.delete('/api/focus/tasks/1').json()['tasks'] == []
    api.wait(10); api.do('complete')
    assert api.focus()['today_min'] == 20


def test_task_loses_a_category_that_is_removed(api):
    api.post('/api/focus/tasks', json={'title': 'Run', 'category': 'Exercise'})
    assert api.put('/api/focus/categories', json={'names': ['Reading']}).json()['tasks'][0]['category'] is None


@pytest.mark.parametrize('days, ticked, today, expected', [
    ('0123456', [], '2026-12-15', 0),
    ('0123456', ['2026-12-13', '2026-12-14', '2026-12-15'], '2026-12-15', 3),       # Sunday to Tuesday, across the week boundary
    ('0123456', ['2026-12-13', '2026-12-14'], '2026-12-15', 2),                     # today is not ticked yet, nothing is broken
    ('0123456', ['2026-12-13'], '2026-12-15', 0),                                   # yesterday was missed
    ('0123456', ['2026-12-13', '2026-12-15'], '2026-12-15', 1),
    ('01234', ['2026-12-10', '2026-12-11', '2026-12-14'], '2026-12-14', 3),         # Thursday, Friday, Monday: the weekend does not count
    ('01234', ['2026-12-10', '2026-12-11'], '2026-12-13', 2),                       # on Sunday it still stands
    ('01234', ['2026-12-10'], '2026-12-14', 0),                                     # Friday was missed
    ('2', ['2026-12-02', '2026-12-09'], '2026-12-15', 2),                           # once a week
])
def test_streak(days, ticked, today, expected):
    assert focus.streak(days, set(ticked), date.fromisoformat(today)) == expected


def test_habits_are_ticked_per_day(api):
    habit = lambda: api.focus()['habits'][0]
    tick = lambda day, id=1, f=api.put: f(f'/api/focus/habits/{id}/days/{day}')
    assert api.post('/api/focus/habits', json={'name': ' Exercise ', 'days': [4, 1, 0, 1]}).status_code == 201     # Monday, Tuesday, Friday
    assert habit() == {'id': 1, 'name': 'Exercise', 'days': [0, 1, 4], 'due': True, 'done': False, 'streak': 0}
    for day in ('2026-12-11', '2026-12-14', '2026-12-15', '2026-12-15'): assert tick(day).status_code == 200
    assert habit()['done'] and habit()['streak'] == 3
    assert tick('2026-12-16').status_code == 422 and tick('2026-12-13').status_code == 409 and tick('2026-12-15', 9).status_code == 404
    tick('2026-12-15', f=api.delete); assert not habit()['done'] and habit()['streak'] == 2
    api.wait(24 * 60); assert not habit()['due'] and habit()['streak'] == 0         # Tuesday was missed
    for bad in ({'name': 'x', 'days': []}, {'name': 'x', 'days': [7]}, {'name': ' ', 'days': [0]}):
        assert api.post('/api/focus/habits', json=bad).status_code == 422
    assert api.delete('/api/focus/habits/1').json()['habits'] == []
    assert core.db.execute('SELECT COUNT(*) FROM habit_days').fetchone()[0] == 0


# The tables as they were before tasks, habits and breaks, copied from the version that runs on the Pi.
OLD_SCHEMA = '''
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS categories (name TEXT PRIMARY KEY, position INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, category TEXT NOT NULL, planned_min INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('running', 'paused', 'completed', 'cancelled')));
-- Only one session can be open at a time.
CREATE UNIQUE INDEX IF NOT EXISTS one_open ON sessions ((1)) WHERE state IN ('running', 'paused');
-- Every pause closes a segment, so time worked is the sum of the segments.
CREATE TABLE IF NOT EXISTS segments (
    session_id TEXT NOT NULL REFERENCES sessions (id), start REAL NOT NULL, end REAL);
'''


@pytest.fixture
def old_database(tmp_path):
    db = sqlite3.connect(tmp_path / 'homecore.db')
    db.executescript(OLD_SCHEMA)
    db.execute("INSERT INTO categories VALUES ('Chess', 0)")
    db.execute("INSERT INTO settings VALUES ('goal_min', '120')")
    db.execute("INSERT INTO sessions VALUES ('a', 'Chess', 25, 'completed')")
    db.execute("INSERT INTO segments VALUES ('a', ?, ?)", (NOON - 1500, NOON))
    db.commit(); db.close()


def test_database_from_before_tasks_still_works(old_database, api):        # in this order: api opens the old file
    f = api.focus()
    assert (f['today_min'], f['goal_min'], f['categories'], f['break']['total_s']) == (25, 120, ['Chess'], 300)
    api.run(focus.setup)                                                # the next start finds the column already there
    api.post('/api/focus/tasks', json={'title': 'Openings'})
    assert api.start(category='Chess', task_id=1).json()['session']['task'] == 'Openings'
    api.wait(5); api.do('complete'); api.delete('/api/focus/tasks/1')
    assert [(s['task'], s['minutes']) for s in api.get('/api/focus/sessions').json()] == [(None, 5), (None, 25)]
