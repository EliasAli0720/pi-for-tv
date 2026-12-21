"""The remote's buttons on their way through the TV (system/homecore-bluetooth-remote.py), with a stand-in remote, TV and keyboard."""
import fcntl, os, pwd, sys, threading, time, types
from pathlib import Path

import pytest

UP, OK, MENU, LET_GO = 0x60, 0x68, 0x6F, 0x00


@pytest.fixture
def remote(monkeypatch):
    for name in ('dbus', 'websockets', 'websockets.asyncio', 'websockets.asyncio.client'):
        monkeypatch.setitem(sys.modules, name, types.SimpleNamespace(SystemBus=lambda: None, connect=None, DBusException=Exception))
    source = Path(__file__).parents[2].joinpath('system/homecore-bluetooth-remote.py').read_text()
    source = source[:source.index('for work in (listen, follow')]            # without the threads for the TV, and without starting
    there, here = os.pipe()                                                 # the remote's reports
    real = os.open
    real_stat = os.stat
    monkeypatch.setattr(os, 'open', lambda path, *a, **k: os.dup(here) if path == '/dev/uinput' else real(path, *a, **k))
    monkeypatch.setattr(fcntl, 'ioctl', lambda *a: 0)
    monkeypatch.setattr(pwd, 'getpwuid', lambda uid: types.SimpleNamespace(pw_uid=0, pw_gid=0))
    monkeypatch.setattr(os, 'stat', lambda path, *a, **k: types.SimpleNamespace(st_uid=0) if path == '/srv/homecore' else real_stat(path, *a, **k))
    r = {}
    exec(compile(source, 'homecore-bluetooth-remote.py', 'exec'), r)
    r['keys'], r['said'] = [], []
    r.update(key=lambda code, down: r['keys'].append((code, down)), find=lambda: there, say=lambda *a: r['said'].append(' '.join(map(str, a))),
             tell=lambda *a, **k: False, command=lambda data: False)
    threading.Thread(target=r['main'], daemon=True).start()

    def report(button, seconds=.06):
        os.write(here, bytes([0xF7, button])); time.sleep(seconds)
    def hold(button, seconds, handed_after=None):
        """The remote says a held button about 9 times a second."""
        start = time.time()
        while time.time() - start < seconds:
            report(button, .11)
            if handed_after is not None and time.time() - start >= handed_after: r['handed_over'](); handed_after = None
        report(LET_GO)
    def to_tv():
        sent = []
        while not r['presses'].empty(): sent.append(r['presses'].get()[:2])
        return sent
    r.update(report=report, hold=hold, to_tv=to_tv)
    return r


def test_a_short_press_goes_to_the_tv_and_comes_up_once(remote):
    remote['report'](UP); remote['report'](LET_GO)
    remote['handed_over']()                                 # the TV hands it over after the finger is gone
    assert remote['to_tv']() == [('KEY_UP', 'Press'), ('KEY_UP', 'Release')] and remote['keys'] == []


def test_a_long_ok_is_one_ok(remote):
    remote['hold'](OK, .9, handed_after=.15)
    assert remote['to_tv']() == [('KEY_ENTER', 'Press'), ('KEY_ENTER', 'Release')]      # let go on the TV at once, and not a second time
    assert remote['keys'] == []                             # OK does not repeat


def test_a_held_arrow_goes_on_from_the_pi(remote):
    remote['hold'](UP, 1.3, handed_after=.15)
    assert remote['to_tv']() == [('KEY_UP', 'Press'), ('KEY_UP', 'Release')]
    steps = [k for k in remote['keys'] if k == (103, 1)]
    assert 5 <= len(steps) <= 9 and len(remote['keys']) == 2 * len(steps)      # after about half a second, about 9 a second, each one let go
    before = len(remote['keys']); time.sleep(.3)
    assert len(remote['keys']) == before                    # and no more after the finger is gone


def test_a_menu_of_the_tv_keeps_the_held_button(remote):
    remote['hold'](UP, 1.0)                                 # nothing is handed over: the TV's own menu has it
    assert remote['to_tv']() == [('KEY_UP', 'Press'), ('KEY_UP', 'Release')] and remote['keys'] == []
    remote['hold'](MENU, .5, handed_after=.1)               # a button of the TV stays down as long as the finger
    sent = remote['to_tv']()
    assert sent == [('KEY_MENU', 'Press'), ('KEY_MENU', 'Release')] and remote['keys'] == []


def test_the_journal_gets_the_times_and_never_the_buttons(remote):
    for _ in range(20):
        remote['report'](UP, .03); remote['handed_over'](); remote['report'](LET_GO, .03)
    remote['handed_over']()                                 # the TV says one twice: nothing is down any more, so it is not counted as a wait
    said = [line for line in remote['said'] if line != 'remote connected']
    assert len(said) == 1 and said[0].startswith('20 buttons came back from the TV after ') and said[0].endswith('0 said twice') and 'KEY' not in said[0]
