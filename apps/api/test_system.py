import json
import os
import shutil
import subprocess
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import core
import homecore
import system
from conftest import NOON

STATE = system.state                                # conftest.py puts a short one in its place
SCRIPT = Path(__file__).parents[2] / 'system' / 'homecore-repair.sh'
SHELLS = [s for s in ('dash', 'sh') if shutil.which(s)]          # dash is the sh of the Pi
FAMILY, HOMECORE = {'why': 'asked', 'by': 'family'}, {'why': 'silent', 'by': 'homecore'}


@pytest.fixture
def tv(api, tmp_path, monkeypatch):
    """The TV with the real state of this module, invented health, a doors folder and no beat so far."""
    monkeypatch.setattr(system, 'state', STATE)
    monkeypatch.setattr(system, 'health', lambda: {'temp_c': 50})
    monkeypatch.setattr(system, 'beat_at', None)
    monkeypatch.setattr(system, 'tick_at', NOON)
    doors = tmp_path / 'doors'
    doors.mkdir()
    monkeypatch.setenv('HOMECORE_DOORS', str(doors))

    def wish():
        """Lets the watchdog look, and takes the word out of the file like the root service does. None: nobody asked."""
        api.run(system.tick)
        word = (doors / 'repair').read_text() if (doors / 'repair').exists() else None
        (doors / 'repair').unlink(missing_ok=True)
        assert not list(doors.iterdir())
        return word

    def passes(seconds):
        """Time goes by while the watchdog looks every few seconds, as it does. api.wait() alone is a clock that was set."""
        while seconds > 0:
            api.clock['t'] += min(seconds, 20)
            seconds -= 20
            api.run(system.tick)
    api.wish, api.passes, api.system = wish, passes, lambda: api.state()['system']
    return api


def restart(c, what):
    return c.post('/api/system/restart', json={'what': what})


def silent(tv):
    """A beat, then nothing until the watchdog acts, 151 seconds later. Answers what it asks for."""
    tv.run(system.beat)
    tv.passes(150)
    tv.passes(1)
    return tv.wish()


def test_restart_leaves_one_word_for_the_root_service(tv):
    assert tv.system() == {'temp_c': 50, 'repair': None, 'gave_up': False}
    for minutes, what in enumerate(('screen', 'pi')):
        tv.wait(minutes)
        assert restart(tv, what).status_code == 200 and tv.wish() == what
        assert tv.system() == {'temp_c': 50, 'repair': {'at': NOON + minutes * 60, 'what': what} | FAMILY, 'gave_up': False}
    assert tv.get('/api/system').json() == tv.system()                         # homecore-ui waits for this address before it starts
    assert json.loads(tv.run(core.setting, 'system_repair'))['last']['what'] == 'pi'       # in the settings table: still known after the restart


def test_restart_takes_only_the_two_words(tv):
    for body in ({'what': 'reboot'}, {'what': 'pi; reboot'}, {'what': 'Pi'}, {'what': 'screen\n'}, {'what': ['pi']}, {'what': ''}, {}):
        assert tv.post('/api/system/restart', json=body).status_code == 422
    # A website on the TV can send text to HomeCore without asking, but not JSON: text is not taken.
    assert tv.post('/api/system/restart', content='{"what": "pi"}', headers={'content-type': 'text/plain'}).status_code == 422
    assert tv.wish() is None and tv.system()['repair'] is None


def test_only_the_tv_restarts(tv, phone, family_phone):
    stranger = TestClient(homecore.app, base_url='http://192.168.1.5:8000', client=('192.168.1.77', 5000))
    website = TestClient(homecore.app, base_url='http://tv.example', client=('127.0.0.1', 5000))        # its own name, pointed at the Pi
    assert [restart(c, 'pi').status_code for c in (phone, family_phone, stranger, website)] == [403, 403, 401, 401]
    assert tv.wish() is None and tv.system()['repair'] is None


def test_without_the_doors_folder_it_says_so(tv, monkeypatch):
    monkeypatch.setenv('HOMECORE_DOORS', '/nowhere/at/all')
    r = restart(tv, 'screen')
    assert r.status_code == 503 and r.json()['detail'] == 'HomeCore cannot restart anything on this computer'
    assert silent(tv) is None                       # the watchdog asks once and leaves it
    monkeypatch.delenv('HOMECORE_DOORS')            # as on the Mac
    assert restart(tv, 'pi').status_code == 503 and silent(tv) is None and tv.system()['repair'] is None


def test_beats_come_from_the_tv_only(tv, phone):
    def heard(c, address):
        with c.websocket_connect(address + '/api/events') as ws:
            ws.receive_json()
            ws.send_text('beat')
            ws.send_text('deaf')                    # one after the other: when this one is through, the beat is too
            for _ in range(500):
                if homecore.deaf: break
                time.sleep(.01)
            return system.beat_at                   # while it is connected: a browser that goes away is forgotten, see below
    assert heard(phone, 'ws://192.168.1.5:8000') is None and heard(tv, 'ws://localhost') == NOON


def test_watchdog_waits_for_the_first_beat(tv):
    tv.passes(24 * 3600)
    assert tv.wish() is None                        # no screen said anything since the start: it may be the desktop that is shown


def test_watchdog_restarts_a_silent_screen(tv):
    tv.run(system.beat)
    tv.passes(150); assert tv.wish() is None        # not yet older than 150 seconds
    tv.passes(1); assert tv.wish() == 'screen'
    assert tv.system() == {'temp_c': 50, 'repair': {'at': NOON + 151, 'what': 'screen'} | HOMECORE, 'gave_up': False}


def test_beats_keep_the_watchdog_quiet(tv):
    for _ in range(100):
        tv.run(system.beat)
        tv.passes(150)
    assert tv.wish() is None and tv.system()['repair'] is None


def test_a_clock_that_was_set_is_not_silence(tv):
    tv.run(system.beat)
    tv.wait(8 * 60); assert tv.wish() is None       # the Pi was off for the night and the network sets its clock a minute after the start
    tv.passes(150); assert tv.wish() is None
    tv.passes(1); assert tv.wish() == 'screen'      # from there on it counts as before
    tv.run(system.beat)
    tv.wait(-8 * 60); tv.passes(150); assert tv.wish() is None                 # set back: no silence either


def test_watchdog_waits_for_a_new_beat_after_every_restart(tv):
    assert silent(tv) == 'screen'
    tv.passes(3600); assert tv.wish() is None       # the new screen never said anything: one more restart would not help
    tv.run(system.beat)
    assert restart(tv, 'screen').status_code == 200 and tv.wish() == 'screen'
    tv.passes(3600); assert tv.wish() is None       # the same after the family's restart


def test_watchdog_restarts_once_in_15_minutes(tv):
    assert silent(tv) == 'screen'                   # 151 seconds after noon
    tv.passes(60)
    assert silent(tv) is None                       # stuck again, 211 seconds after the first one
    tv.passes(688); assert tv.wish() is None
    tv.passes(1); assert tv.wish() == 'screen' and tv.system()['repair']['at'] == NOON + 151 + 900


def test_watchdog_gives_up_after_3_restarts_in_24_hours(tv):
    for _ in range(3):                              # 151 seconds after 12:00, 13:00 and 14:00
        assert silent(tv) == 'screen'
        tv.passes(3600 - 151)
    last = tv.system()['repair']
    assert last == {'at': NOON + 7200 + 151, 'what': 'screen'} | HOMECORE and not tv.system()['gave_up']
    assert silent(tv) is None                       # 15:00
    assert tv.system() == {'temp_c': 50, 'repair': last, 'gave_up': True}
    tv.passes(3600); assert tv.wish() is None       # it does not try again by itself
    tv.passes(NOON + 86400 - tv.clock['t'] - 1)
    assert silent(tv) is None and tv.system()['gave_up']                        # one second before the first one is 24 hours ago
    tv.passes(1)
    assert not tv.system()['gave_up']
    assert silent(tv) == 'screen' and tv.system() == {'temp_c': 50, 'repair': {'at': NOON + 86400 + 151 + 151, 'what': 'screen'} | HOMECORE, 'gave_up': False}
    tv.passes(20 * 60)
    assert silent(tv) is None and tv.system()['gave_up']                        # that was the third one again


def test_restarts_of_the_family_do_not_count(tv):
    for _ in range(5):
        assert restart(tv, 'screen').status_code == 200 and tv.wish() == 'screen'
    assert silent(tv) == 'screen'                   # at once, and it is the first of three
    for _ in range(2):
        tv.passes(20 * 60)
        assert silent(tv) == 'screen'
    tv.passes(20 * 60)
    assert silent(tv) is None and tv.system()['gave_up']
    assert restart(tv, 'pi').status_code == 200 and tv.wish() == 'pi'
    assert tv.system() == {'temp_c': 50, 'repair': {'at': tv.clock['t'], 'what': 'pi'} | FAMILY, 'gave_up': False}
    assert silent(tv) is None and tv.system()['gave_up']                        # the Pi was restarted and it is stuck again: still no more tries


def test_what_the_watchdog_did_survives_a_restart_of_the_backend(tv, monkeypatch):
    for _ in range(3):
        assert silent(tv) == 'screen'
        tv.passes(20 * 60)
    monkeypatch.setattr(system, 'beat_at', None)    # all that a new backend does not know
    assert silent(tv) is None and tv.system()['gave_up']


def repair(folder, content):
    """Runs the script of the root service on a file with this content, with tools that only write down how they were called. Answers these calls."""
    wish, log, tools = folder / 'repair', folder / 'log', folder / 'bin'
    if not tools.exists():
        tools.mkdir()
        for name, does in {'systemctl': f'echo "$XDG_RUNTIME_DIR systemctl $*" >> {log}', 'setpriv': f'echo "setpriv $1 $2 $3 $4 $5" >> {log}; shift 5; exec "$@"',
                           'id': 'echo 1000', 'stat': 'echo ea', 'timeout': '''shift; exec perl -e 'alarm 1; exec @ARGV' "$@"'''}.items():
            (tools / name).write_text(f'#!/bin/sh\n{does}\n')
            (tools / name).chmod(0o755)
    calls = set()
    for shell in SHELLS:
        if callable(content): content(wish)
        else: wish.write_bytes(content)
        log.write_text('')
        subprocess.run([shell, '-c', SCRIPT.read_text().replace('/run/homecore/repair', str(wish))], env={'PATH': f'{tools}:/usr/bin:/bin'}, timeout=20)
        assert not wish.exists() and not wish.is_symlink()                      # taken, whatever it was
        calls.add(tuple(log.read_text().splitlines()))
    [same] = calls
    return list(same)


def test_the_script_does_two_things_and_nothing_else(tmp_path):
    screen = ['setpriv --reuid ea --regid ea --init-groups', '/run/user/1000 systemctl --user --no-block try-restart homecore-ui.service']
    assert repair(tmp_path, b'screen') == repair(tmp_path, b'screen\n') == repair(tmp_path, b'screen and more') == screen
    assert repair(tmp_path, b'pi') == repair(tmp_path, b'pi\nscreen\n') == [' systemctl reboot']
    for other in (b'', b'\n', b' pi', b'Pi', b'PI', b'pix', b'screens', b'screenpi', b'reboot', b'pi;reboot', b'screen;reboot', b'pi&&reboot', b'$(reboot)', b'`reboot`',
                  b'-pi', b'"pi"', b"'pi'", b'*', b'p*', b'../pi', b'pi/', b'\xff\xfe', bytes(range(256)), b'a' * 5_000_000):
        assert repair(tmp_path, other) == [], other[:20]


def test_the_script_takes_whatever_lies_there(tmp_path):
    (tmp_path / 'secret').write_text('pi')
    assert repair(tmp_path, lambda wish: wish.symlink_to(tmp_path / 'secret')) == [' systemctl reboot'] and (tmp_path / 'secret').exists()     # only the link is gone
    assert repair(tmp_path, lambda wish: wish.symlink_to('/dev/zero')) == []
    assert repair(tmp_path, lambda wish: (wish / 'pi').mkdir(parents=True)) == []
    assert repair(tmp_path, os.mkfifo) == []        # nobody writes into it: the script goes on after its time limit


def test_a_browser_that_goes_away_is_not_a_stuck_page(tv):
    """Somebody stops the screen to see the desktop: the beats end because the browser is gone, and nothing is restarted."""
    with tv.websocket_connect('ws://localhost/api/events') as ws:
        ws.receive_json()
        ws.send_text('beat')
        ws.send_text('deaf')
        for _ in range(500):
            if homecore.deaf: break
            time.sleep(.01)
        assert system.beat_at == NOON
    for _ in range(500):
        if system.beat_at is None: break
        time.sleep(.01)
    assert system.beat_at is None
