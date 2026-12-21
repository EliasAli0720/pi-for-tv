import gzip
import os
import socket
import threading
import time
from datetime import datetime
from urllib.parse import urlsplit

import pytest

import agenda
import core

NOW = datetime(2026, 12, 21, 10)                # a Monday
rules = pytest.mark.skipif(not agenda.rrulestr, reason='repeating events need python-dateutil')


@pytest.fixture(autouse=True)
def home(monkeypatch):
    """The Pi's clock is eight hours ahead of UTC, nothing is left from the test before, and the calendar is not read unless a test asks."""
    before = os.environ.get('TZ')
    os.environ['TZ'] = 'Asia/Shanghai'; time.tzset()
    for name, value in {'calendar': [], 'events': [], 'updated': None, 'problem': agenda.LEFT_OUT, 'unread': 0}.items():
        monkeypatch.setattr(agenda, name, value)
    monkeypatch.delattr(agenda, 'run')
    yield
    os.environ.pop('TZ') if before is None else os.environ.update(TZ=before); time.tzset()


def ics(*events):
    return '\r\n'.join(['BEGIN:VCALENDAR', 'VERSION:2.0', *(line for e in events for line in ('BEGIN:VEVENT', *e, 'END:VEVENT')), 'END:VCALENDAR', ''])


def soon(*events, now=NOW):
    """What the state would show: 'start end title', without the year."""
    return [f"{e['start'][5:]} {e['end'][5:]} {e['title']}" for e in agenda.coming(agenda.read(ics(*events)), now)]


def test_a_time_a_day_a_zone_and_utc():
    assert soon(['SUMMARY:Dentist', 'DTSTART:20261221T150000', 'DTEND:20261221T154500'],
                ["SUMMARY:Grandma's birthday", 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261225'],
                ['SUMMARY:Call with Paris', 'DTSTART;TZID=Europe/Paris:20261222T093000', 'DURATION:PT1H30M'],
                ['SUMMARY:Flight lands', 'DTSTART:20261223T010000Z', 'DTEND:20261223T020000Z'],
                ['SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261226', 'DURATION:P3D'],
                ['SUMMARY:Bins', 'DTSTART:20261222T070000']) == [
        '12-21T15:00 12-21T15:45 Dentist', '12-22T07:00 12-22T07:00 Bins', '12-22T16:30 12-22T18:00 Call with Paris',
        '12-23T09:00 12-23T10:00 Flight lands', "12-24 12-25 Grandma's birthday", '12-26 12-29 Trip']
    found = agenda.coming(agenda.read(ics(['SUMMARY:A day', 'DTSTART;VALUE=DATE:20261224'], ['SUMMARY:An hour', 'DTSTART:20261224T080000', 'DURATION:PT1H'])), NOW)
    assert found == [{'title': 'A day', 'start': '2026-12-24', 'end': '2026-12-25', 'all_day': True},            # the day before its hours
                     {'title': 'An hour', 'start': '2026-12-24T08:00', 'end': '2026-12-24T09:00', 'all_day': False}]


def test_only_what_is_not_over_and_comes_within_seven_days():
    assert soon(['SUMMARY:Yesterday', 'DTSTART:20261220T150000', 'DTEND:20261220T160000'],
                ['SUMMARY:This morning', 'DTSTART:20261221T080000', 'DTEND:20261221T090000'],
                ['SUMMARY:Now', 'DTSTART:20261221T093000', 'DTEND:20261221T110000'],
                ['SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261219', 'DTEND;VALUE=DATE:20261222'],
                ['SUMMARY:Day before', 'DTSTART;VALUE=DATE:20261220'],
                ['SUMMARY:Sunday night', 'DTSTART:20261227T233000', 'DTEND:20261228T003000'],
                ['SUMMARY:Next Monday', 'DTSTART:20261228T000000', 'DTEND:20261228T010000']) == [
        '12-19 12-22 Holiday', '12-21T09:30 12-21T11:00 Now', '12-27T23:30 12-28T00:30 Sunday night']


def test_folded_lines_escaped_text_cancelled_and_alarms():
    assert soon(['SUMMARY:Lunch\\, with An', ' na\\; bring\\ncake \\\\ candles', 'DTSTART:20261222T120000'],
                ['SUMMARY:Called off', 'STATUS:CANCELLED', 'DTSTART:20261222T130000'],
                ['DTSTART:20261222T140000', 'BEGIN:VALARM', 'ACTION:DISPLAY', 'SUMMARY:Alarm', 'TRIGGER:-PT15M', 'END:VALARM', 'summary;LANGUAGE=en:School: play'],
                ['DTSTART:20261222T150000'], ['SUMMARY:  ', 'DTSTART:20261222T160000'],
                ['SUMMARY:' + 'Long ' * 30, 'DTSTART:20261222T170000']) == [
        '12-22T12:00 12-22T12:00 Lunch, with Anna; bring cake \\ candles', '12-22T14:00 12-22T14:00 School: play',
        '12-22T17:00 12-22T17:00 ' + ('Long ' * 30)[:80]]
    # A calendar from a Unix program has bare line ends, and a text file may start with a mark.
    assert len(agenda.read('\ufeffBEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:A\n\tB\nDTSTART:20261222\nEND:VEVENT\nBEGIN:VTODO\nSUMMARY:Not an event\nEND:VTODO\nEND:VCALENDAR\n')) == 1


def test_an_unknown_zone_is_taken_as_the_familys_own():
    assert soon(['SUMMARY:Outlook', 'DTSTART;TZID=China Standard Time:20261222T090000', 'DTEND;TZID=China Standard Time:20261222T100000'],
                ['SUMMARY:Day with a zone', 'DTSTART;TZID=America/New_York;VALUE=DATE:20261223']) == ['12-22T09:00 12-22T10:00 Outlook', '12-23 12-24 Day with a zone']


def test_one_unreadable_event_does_not_hide_the_others(caplog):
    assert soon(['SUMMARY:Secret plan', 'DTSTART:tomorrow'], ['SUMMARY:No start'], ['SUMMARY:Bad length', 'DTSTART:20261222T090000', 'DURATION:soon'],
                ['SUMMARY:Fine', 'DTSTART:20261222T090000']) == ['12-22T09:00 12-22T09:00 Fine']
    assert '3 events' in caplog.text and 'Secret' not in caplog.text           # titles are private


def test_at_most_twenty_in_the_order_they_come():
    found = soon(*(['SUMMARY:%02d' % n, f'DTSTART:202612{27 - n // 4}T{10 + n % 4}0000'] for n in range(28)))
    assert len(found) == 20 and found == sorted(found) and found[0].startswith('12-21T10:00')


@rules
def test_every_day_with_a_step_and_a_count():
    assert soon(['SUMMARY:Medicine', 'DTSTART:20261218T070000', 'DURATION:PT5M', 'RRULE:FREQ=DAILY;INTERVAL=2;COUNT=4']) == [
        '12-22T07:00 12-22T07:05 Medicine', '12-24T07:00 12-24T07:05 Medicine']


@rules
def test_every_week_on_some_days_with_an_exception_and_a_changed_date():
    swimming = ['UID:swim', 'SUMMARY:Swimming', 'DTSTART;TZID=Asia/Shanghai:20261102T173000', 'DTEND;TZID=Asia/Shanghai:20261102T183000', 'RRULE:FREQ=WEEKLY;BYDAY=MO,TH,SA']
    assert soon(swimming) == ['12-21T17:30 12-21T18:30 Swimming', '12-24T17:30 12-24T18:30 Swimming', '12-26T17:30 12-26T18:30 Swimming']
    # Not on Thursday, Monday's lesson is on Tuesday this time, and Saturday's was called off. The exception is written in another zone.
    assert soon(swimming + ['EXDATE:20261224T093000Z'],
                ['UID:swim', 'RECURRENCE-ID;TZID=Asia/Shanghai:20261221T173000', 'SUMMARY:Swimming, other pool', 'DTSTART;TZID=Asia/Shanghai:20261222T180000', 'DURATION:PT1H'],
                ['UID:swim', 'RECURRENCE-ID;TZID=Asia/Shanghai:20261226T173000', 'SUMMARY:Swimming', 'STATUS:CANCELLED', 'DTSTART;TZID=Asia/Shanghai:20261226T173000'],
                ['UID:other', 'SUMMARY:Piano', 'DTSTART:20261221T173000']) == ['12-21T17:30 12-21T17:30 Piano', '12-22T18:00 12-22T19:00 Swimming, other pool']
    assert soon(['SUMMARY:Two', 'DTSTART;VALUE=DATE:20261201', 'RRULE:FREQ=WEEKLY', 'EXDATE;VALUE=DATE:20261215,20261222']) == []


@rules
def test_every_month_and_every_year():
    assert soon(['SUMMARY:Rent', 'DTSTART;VALUE=DATE:20260125', 'RRULE:FREQ=MONTHLY'],
                ['SUMMARY:Every second month', 'DTSTART;VALUE=DATE:20261123', 'RRULE:FREQ=MONTHLY;INTERVAL=2'],
                ["SUMMARY:Grandpa's birthday", 'DTSTART;VALUE=DATE:19521226', 'RRULE:FREQ=YEARLY'],
                ['SUMMARY:Book club', 'DTSTART:20260122T193000', 'DURATION:PT2H', 'RRULE:FREQ=MONTHLY;BYDAY=4TH'],
                ['SUMMARY:The 31st', 'DTSTART;VALUE=DATE:20261031', 'RRULE:FREQ=MONTHLY'],
                ['SUMMARY:Every hour', 'DTSTART:20261221T000000', 'RRULE:FREQ=HOURLY']) == [
        '12-24T19:30 12-24T21:30 Book club', '12-25 12-26 Rent', "12-26 12-27 Grandpa's birthday"]
    assert soon(['SUMMARY:The 31st', 'DTSTART;VALUE=DATE:20261031', 'RRULE:FREQ=MONTHLY'], now=datetime(2026, 12, 28, 10)) == ['12-31 01-01 The 31st']


@rules
def test_a_rule_ends_on_its_last_day():
    daily = lambda until: soon(['SUMMARY:Course', 'DTSTART:20261201T200000', 'DURATION:PT1H', f'RRULE:FREQ=DAILY;UNTIL={until}'])
    assert daily('20261223') == [f'12-{d}T20:00 12-{d}T21:00 Course' for d in (21, 22, 23)]                # a day counts to its end
    assert daily('20261222T120000Z') == daily('20261222T200000') == [f'12-{d}T20:00 12-{d}T21:00 Course' for d in (21, 22)]       # 12:00 in London is 20:00 here
    assert daily('20261222T115959Z') == ['12-21T20:00 12-21T21:00 Course'] and daily('20261130') == []
    assert soon(['SUMMARY:Advent', 'DTSTART;VALUE=DATE:20261129', 'RRULE:FREQ=DAILY;UNTIL=20261222T155959Z']) == ['12-21 12-22 Advent', '12-22 12-23 Advent']      # as Apple writes it
    assert soon(['SUMMARY:Paris', 'DTSTART;TZID=Europe/Paris:20261201T090000', 'RRULE:FREQ=DAILY;UNTIL=20261222T080000Z']) == [
        '12-21T16:00 12-21T16:00 Paris', '12-22T16:00 12-22T16:00 Paris']


@rules
def test_a_rule_that_never_gets_here_does_not_keep_the_pi_busy():
    every_second = ';'.join(f"{name}={','.join(map(str, range(n)))}" for name, n in (('BYHOUR', 24), ('BYMINUTE', 60), ('BYSECOND', 60)))
    began = time.monotonic()
    assert soon(['SUMMARY:Spam', 'DTSTART:20000101T000000', f'RRULE:FREQ=DAILY;{every_second}'],
                ['SUMMARY:Since 1990', 'DTSTART:19900101T200000', 'RRULE:FREQ=DAILY']) == [f'12-{d}T20:00 12-{d}T20:00 Since 1990' for d in range(21, 28)]
    assert time.monotonic() - began < 5


@rules
def test_a_repeating_time_keeps_its_hour_when_the_clocks_change_there():
    paris = ['SUMMARY:Call', 'DTSTART;TZID=Europe/Paris:20261005T100000', 'RRULE:FREQ=WEEKLY']             # a Monday in summer time
    assert soon(paris, now=datetime(2026, 10, 19, 10)) == ['10-19T16:00 10-19T16:00 Call'] and soon(paris) == ['12-21T17:00 12-21T17:00 Call']


def test_without_dateutil_repeating_events_are_left_out(monkeypatch):
    monkeypatch.setattr(agenda, 'rrulestr', None)
    assert soon(['SUMMARY:Each day', 'DTSTART:20261221T200000', 'RRULE:FREQ=DAILY'], ['SUMMARY:Once', 'DTSTART:20261221T210000']) == ['12-21T21:00 12-21T21:00 Once']


# The link, with canned answers instead of the web.

CALENDAR = ics(['SUMMARY:Dentist', 'DTSTART:20261221T150000', 'DTEND:20261221T154500'], ["SUMMARY:Grandma's birthday", 'DTSTART;VALUE=DATE:20261222'],
               ['SUMMARY:Next week', 'DTSTART:20261229T090000'])


@pytest.fixture
def web(monkeypatch, api):
    """What the web answers: bytes, or an error to raise. web.asked has the addresses."""
    api.clock['t'] = NOW.timestamp()

    class Web:
        answer, asked = CALENDAR.encode(), []

    def download(url):
        Web.asked.append(url)
        if isinstance(Web.answer, Exception):
            raise Web.answer
        return Web.answer
    monkeypatch.setattr(agenda, 'download', download)
    Web.put = lambda url: api.put('/api/agenda/link', json={'url': url})
    return Web


def test_a_link_is_checked_before_it_is_kept(api, web):
    assert api.state()['agenda'] is None
    r = web.put(' webcal://p01-caldav.example.com/published/2/abc ')
    assert web.asked == ['https://p01-caldav.example.com/published/2/abc'] and r.status_code == 200
    assert r.json() == api.state()['agenda'] == {'updated': NOW.timestamp(), 'problem': agenda.LEFT_OUT, 'events': [
        {'title': 'Dentist', 'start': '2026-12-21T15:00', 'end': '2026-12-21T15:45', 'all_day': False},
        {'title': "Grandma's birthday", 'start': '2026-12-22', 'end': '2026-12-23', 'all_day': True}]}
    for answer, status, sentence in ((b'<html>Sign in</html>', 400, 'This link does not lead to a calendar'), (agenda.Refused('Too much'), 400, 'Too much'),
                                     (TimeoutError(), 502, 'The calendar does not answer. Check the link, and that the internet works')):
        web.answer = answer
        r = web.put('https://other.example.com/x.ics')
        assert (r.status_code, r.json()['detail']) == (status, sentence)
    assert len(api.state()['agenda']['events']) == 2 and core.setting('agenda_link') == 'https://p01-caldav.example.com/published/2/abc'      # the one before stays
    assert web.put('').json() is None and api.state()['agenda'] is None and agenda.calendar == []
    assert web.put('x' * 2001).status_code == 422


def test_an_address_at_home_is_never_asked(api, monkeypatch):
    monkeypatch.setattr(agenda, 'ask', lambda *a: pytest.fail('asked'))
    for url in ('http://example.com/cal.ics', 'ftp://example.com/cal.ics', 'cal.ics', 'https://127.0.0.1:8000/api/state', 'https://192.168.1.1/cal.ics',
                'https://localhost/cal.ics', 'https://10.0.0.7/', 'https://169.254.1.1/', 'https://0.0.0.0/', 'https://[::1]/', 'https://100.64.0.1/'):
        assert api.put('/api/agenda/link', json={'url': url}).status_code in (400, 502), url
    assert api.put('/api/agenda/link', json={'url': 'https://192.168.1.1/cal.ics'}).json() == {'detail': 'This link leads into the home, not to the internet'}
    assert api.state()['agenda'] is None


def test_what_ended_drops_out_between_two_readings(api, web):
    web.put('https://example.com/cal.ics')
    titles = lambda: [e['title'] for e in api.state()['agenda']['events']]
    api.wait(5 * 60 + 44); assert titles() == ['Dentist', "Grandma's birthday"]
    api.wait(1); assert titles() == ["Grandma's birthday"]
    api.wait(32 * 60); assert titles() == ["Grandma's birthday"]                # 23:45 of its day
    api.wait(15); assert titles() == []


def test_a_missing_answer_keeps_the_calendar_and_says_so(api, web):
    web.put('https://example.com/cal.ics')
    api.wait(6 * 60)
    web.answer = ConnectionResetError()
    assert api.run(agenda.refresh) is False                         # nothing answered, so it is asked again soon
    assert api.state()['agenda'] == {'updated': NOW.timestamp(), 'problem': 'The calendar does not answer', 'events': [
        {'title': "Grandma's birthday", 'start': '2026-12-22', 'end': '2026-12-23', 'all_day': True}]}
    api.wait(2 * 24 * 60)                                           # what was read is counted from now: next week has come closer
    web.answer = agenda.Refused('The site of this link answers with error 404')
    assert api.run(agenda.refresh) is True
    a = api.state()['agenda']
    assert (a['problem'], [e['title'] for e in a['events']]) == ('The site of this link answers with error 404', ['Next week'])
    web.answer = ics(['SUMMARY:New', 'DTSTART:20261224T120000']).encode()
    assert api.run(agenda.refresh) is True
    assert api.state()['agenda'] == {'updated': core.now(), 'problem': agenda.LEFT_OUT, 'events': [{'title': 'New', 'start': '2026-12-24T12:00', 'end': '2026-12-24T12:00', 'all_day': False}]}


def test_an_answer_for_a_link_that_was_removed_is_dropped(api, web, monkeypatch):
    web.put('https://example.com/cal.ics')
    coming = agenda.coming

    def meanwhile(*a):
        api.portal.call(core.save_setting, 'agenda_link', '')     # somebody removes the calendar while it is read
        return coming(*a)
    monkeypatch.setattr(agenda, 'coming', meanwhile)
    web.answer = ics(['SUMMARY:Late', 'DTSTART:20261224T120000']).encode()
    api.run(agenda.refresh)
    assert api.state()['agenda'] is None and [e['title'] for e in agenda.events] == ['Dentist', "Grandma's birthday"]


# The way to the web itself.

def test_only_https_and_only_public_addresses(monkeypatch):
    calls, answers = [], []
    monkeypatch.setattr(agenda, 'ask', lambda parts, address, proxy: (calls.append((parts.geturl(), address, proxy)), answers.pop(0))[1])
    monkeypatch.setattr(agenda.network, 'read_proxy', lambda: None)
    names = {'calendar.example.com': ['93.184.216.34'], 'moved.example.com': ['93.184.216.35'], 'inside.example.com': ['93.184.216.34', '192.168.1.20'],
             '127.0.0.1': ['127.0.0.1']}
    monkeypatch.setattr(agenda.socket, 'getaddrinfo', lambda host, port, *a: [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (ip, port)) for ip in names[host]])
    answers[:] = [(200, None, b'calendar')]
    assert agenda.download('https://calendar.example.com/a?b=1') == b'calendar' and calls == [('https://calendar.example.com/a?b=1', '93.184.216.34', None)]
    answers[:] = [(302, 'https://moved.example.com/b', b''), (301, '/c', b''), (200, None, b'there')]
    assert agenda.download('https://calendar.example.com/a') == b'there' and [c[0] for c in calls[1:]] == [
        'https://calendar.example.com/a', 'https://moved.example.com/b', 'https://moved.example.com/c']
    for answer, sentence in (((302, 'https://inside.example.com/', b''), 'into the home'), ((302, 'http://calendar.example.com/', b''), 'https'),
                             ((302, 'https://127.0.0.1:8000/api/state', b''), 'into the home'), ((404, None, b''), 'error 404'),
                             ((200, None, b'x' * (agenda.LIMIT + 1)), '5 MB')):
        answers[:] = [answer]
        with pytest.raises(agenda.Refused, match=sentence):
            agenda.download('https://calendar.example.com/a')
    answers[:] = [(302, '/again', b'')] * 4
    with pytest.raises(agenda.Refused, match='circles'):
        agenda.download('https://calendar.example.com/a')
    with pytest.raises(agenda.Refused, match='into the home'):      # one private address among public ones is enough
        agenda.download('https://inside.example.com/a')
    with pytest.raises(KeyError):                                   # the lookup failed: nothing is asked
        agenda.download('https://unknown.example.com/a')
    assert not answers


def test_foreign_sites_are_asked_through_the_mac(monkeypatch, tmp_path):
    calls = []

    def ask(parts, address, proxy):
        calls.append((address, proxy))
        if not proxy:
            raise TimeoutError
        return 200, None, b'through the proxy'
    monkeypatch.setattr(agenda, 'ask', ask)
    monkeypatch.setattr(agenda.socket, 'getaddrinfo', lambda host, port, *a: [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('93.184.216.34', port))])
    monkeypatch.setattr(agenda.network, 'ENVIRONMENT', tmp_path / 'environment')
    with pytest.raises(TimeoutError):                               # no proxy on this Wi-Fi
        agenda.download('https://calendar.example.com/a')
    (tmp_path / 'environment').write_text('http_proxy="http://proxy.local:7891"\n')
    assert agenda.download('https://calendar.example.com/a') == b'through the proxy'
    assert calls == [('93.184.216.34', None), ('93.184.216.34', None), (None, ('proxy.local', 7891))]


@pytest.fixture
def server(monkeypatch):
    """A web server on this computer. It answers every question with server.answer and keeps what was asked. TLS is left out."""
    class Plain:
        def wrap_socket(self, sock, server_hostname):
            server.names.append(server_hostname)
            return sock
    monkeypatch.setattr(agenda, 'TLS', Plain())
    listener = socket.create_server(('127.0.0.1', 0))

    def serve():
        while True:
            try:
                peer, _ = listener.accept()
            except OSError:
                return
            with peer, peer.makefile('rb') as lines:
                for answer in server.answers:
                    asked = [line.decode().strip() for line in iter(lines.readline, b'\r\n')]
                    server.asked.append(asked)
                    try:
                        for part in answer:
                            peer.sendall(part); time.sleep(.01)
                    except OSError:
                        break
    server.answers, server.asked, server.names, server.port = [], [], [], listener.getsockname()[1]
    threading.Thread(target=serve, daemon=True).start()
    yield server
    listener.close()


def test_one_question_is_limited_in_size_and_time(server, monkeypatch):
    address = urlsplit(f'https://calendar.example.com:{server.port}/a/b.ics?key=1')
    server.answers = [[b'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n', b'5\r\nBEGIN\r\n', b'4\r\n:CAL\r\n0\r\n\r\n']]
    assert agenda.ask(address, '127.0.0.1', None) == (200, None, b'BEGIN:CAL')
    assert server.asked[-1][:2] == ['GET /a/b.ics?key=1 HTTP/1.1', f'Host: calendar.example.com:{server.port}'] and server.names == ['calendar.example.com']
    assert not any(line.lower().startswith(('user-agent', 'cookie', 'referer')) for line in server.asked[-1])          # nothing about this home
    packed = lambda body: [b'HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\n\r\n', gzip.compress(body)]
    server.answers = [packed(b'BEGIN:VCALENDAR')]                 # Apple's calendars come packed
    assert agenda.ask(address, '127.0.0.1', None) == (200, None, b'BEGIN:VCALENDAR') and 'Accept-Encoding: gzip' in server.asked[-1]
    server.answers = [[b'HTTP/1.1 200 OK\r\nContent-Encoding: gzip\r\n\r\n', b'not packed at all']]
    with pytest.raises(agenda.FAILED):
        agenda.ask(address, '127.0.0.1', None)
    server.answers = [[b'HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 4\r\n\r\nmove']]
    assert agenda.ask(address, '127.0.0.1', None) == (302, '/other', b'')
    monkeypatch.setattr(agenda, 'LIMIT', 1000)
    server.answers = [[b'HTTP/1.1 200 OK\r\n\r\n'] + [b'x' * 300] * 50]
    assert 1000 < len(agenda.ask(address, '127.0.0.1', None)[2]) < 2000                                    # stops reading, download() refuses it
    server.answers = [packed(bytes(50_000_000))]                    # 50 MB of nothing are a few thousand bytes on the way
    assert len(agenda.ask(address, '127.0.0.1', None)[2]) == 1001
    monkeypatch.setattr(agenda, 'PATIENCE', .1)
    server.answers = [[b'HTTP/1.1 200 OK\r\n\r\n'] + [b'x'] * 200]
    with pytest.raises(TimeoutError):                               # a server that sends a little all the time
        agenda.ask(address, '127.0.0.1', None)
    monkeypatch.setattr(agenda, 'TIMEOUT', .2)
    server.answers = [[]]
    with pytest.raises(agenda.FAILED):                              # a server that says nothing
        agenda.ask(address, '127.0.0.1', None)


def test_through_the_proxy_the_site_is_named_not_its_address(server):
    server.answers = [[b'HTTP/1.1 200 Connection established\r\n\r\n'], [b'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok']]
    assert agenda.ask(urlsplit('https://calendar.example.com/a'), None, ('127.0.0.1', server.port)) == (200, None, b'ok')
    assert server.asked[0][0] == 'CONNECT calendar.example.com:443 HTTP/1.1' and server.asked[1][:2] == ['GET /a HTTP/1.1', 'Host: calendar.example.com']
    assert server.names == ['calendar.example.com']
    server.answers = [[b'HTTP/1.1 502 Bad Gateway\r\n\r\n']]
    with pytest.raises(agenda.FAILED):
        agenda.ask(urlsplit('https://calendar.example.com/a'), None, ('127.0.0.1', server.port))
