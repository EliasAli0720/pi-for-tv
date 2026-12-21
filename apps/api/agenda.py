"""What is in the family calendar today and in the next days. The calendar is a shared one, read from its public address."""
import asyncio
import contextlib
import http.client
import ipaddress
import logging
import re
import socket
import ssl
import time
import zlib
from datetime import datetime, timedelta, timezone
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

import core
import network

try:
    from dateutil.rrule import rrulestr         # python3-dateutil on the Pi
except ImportError:
    rrulestr = None                             # repeating events are left out then, and the state says so

router = APIRouter(prefix='/api/agenda')
log = logging.getLogger('uvicorn.error')
EVERY, RETRY = 900, 120                         # seconds until the calendar is read again, and after no answer at all
DAYS, MOST = 7, 20                              # today and the six days after it, so every weekday comes once
TIMES = 20_000                                  # every day for 54 years. A rule with more is an invitation written to keep the Pi busy
LIMIT = 5_000_000
TIMEOUT, PATIENCE = 8, 30                       # seconds for one step of a download, and for all of it
TLS = ssl.create_default_context()
FAILED = (OSError, http.client.HTTPException, ValueError, zlib.error)       # no answer, not a web server, or an address no server can be asked for
SILENT = 'The calendar does not answer'
LEFT_OUT = None if rrulestr else 'Repeating events are left out, python3-dateutil is missing on the Pi'
calendar = []                                   # the events of the last answer, as they are written there
events, updated, problem = [], None, LEFT_OUT      # what state() shows
unread = 0                                      # events of the last answer that could not be read


class Refused(Exception):
    """An address HomeCore does not ask, or an answer it cannot use. The text is a sentence for the family."""


def ask(parts, address, proxy):
    """One question: the status, where the site sends us instead, and the body of a good answer."""
    port, end = parts.port or 443, time.monotonic() + PATIENCE
    if proxy:
        web = http.client.HTTPSConnection(*proxy, timeout=TIMEOUT, context=TLS)
        web.set_tunnel(parts.hostname, port)
    else:                                       # to the address that was checked: a second lookup could name another one
        web = http.client.HTTPSConnection(parts.hostname, port, timeout=TIMEOUT, context=TLS)
        web.sock = TLS.wrap_socket(socket.create_connection((address, port), TIMEOUT), server_hostname=parts.hostname)
    try:
        web.request('GET', (parts.path or '/') + ('?' + parts.query if parts.query else ''), headers={'Accept-Encoding': 'gzip'})
        answer, body = web.getresponse(), b''
        while answer.status == 200 and len(body) <= LIMIT and (part := answer.read1(65536)):
            if time.monotonic() > end:
                raise TimeoutError('The answer comes too slowly')
            body += part
        if answer.getheader('content-encoding', '').lower() in ('gzip', 'deflate'):
            body = zlib.decompressobj(47).decompress(body, LIMIT + 1)       # unpacked it must not be larger either
        return answer.status, answer.getheader('location'), body
    finally:
        web.close()


def download(url):
    """Runs in a thread. What an https address answers: asked directly, and if that fails through the Mac's proxy, which foreign sites need.
    Only public addresses, so a link can never read something inside the home or on the Pi. weather.py uses it too."""
    for _ in range(4):                          # the address itself and three redirects
        parts = urlsplit(url)
        if parts.scheme != 'https' or not parts.hostname:
            raise Refused('The link must start with https')
        # Only IPv4: there every machine at home has a private address.
        addresses = [found[4][0] for found in socket.getaddrinfo(parts.hostname, parts.port or 443, socket.AF_INET, socket.SOCK_STREAM)]
        if not all(ipaddress.ip_address(a).is_global for a in addresses):
            raise Refused('This link leads into the home, not to the internet')
        try:
            status, location, body = ask(parts, addresses[0], None)
        except FAILED:
            proxy = network.read_proxy()
            if not proxy:
                raise
            status, location, body = ask(parts, None, proxy)
        if status in (301, 302, 303, 307, 308) and location:
            url = urljoin(url, location)
        elif status != 200:
            raise Refused(f'The site of this link answers with error {status}')
        elif len(body) > LIMIT:
            raise Refused('What this link gives is larger than 5 MB')
        else:
            return body
    raise Refused('This link leads round in circles')


def lines(text):
    """(name, parameters, value) of every line. A line that starts with a space continues the one before it."""
    for line in re.split(r'\r?\n', re.sub(r'\r?\n[ \t]', '', text)):
        if found := re.match(r'([\w-]+)((?:;(?:"[^"]*"|[^":])*)?):(.*)', line):
            yield found[1].upper(), {k.upper(): v.strip('"') for k, _, v in (p.partition('=') for p in found[2].split(';')[1:])}, found[3].strip()


def read(text):
    """The events of a calendar, each one as its lines: name -> [(parameters, value)]. An alarm inside an event has lines of its own."""
    found, depth = [], 0
    for name, parameters, value in lines(text):
        if name == 'BEGIN' and (depth or value.upper() == 'VEVENT'):
            depth += 1
            if depth == 1:
                found.append({})
        elif name == 'END' and depth:
            depth -= 1
        elif depth == 1:
            found[-1].setdefault(name, []).append((parameters, value))
    return found


def fetch(url):
    """Runs in a thread. The events behind a link, as they are written."""
    text = download(url).decode(errors='replace').lstrip('\ufeff \r\n')
    if not text[:15].upper().startswith('BEGIN:VCALENDAR'):
        raise Refused('This link does not lead to a calendar')
    return read(text)


def moment(parameters, value):
    """A time as it is written, and its zone. None: the Pi's own time, which also holds for a day without a time."""
    if 'T' not in value:
        return datetime.strptime(value, '%Y%m%d'), None
    if value.endswith('Z'):
        return datetime.strptime(value, '%Y%m%dT%H%M%SZ'), timezone.utc
    try:
        zone = ZoneInfo(parameters['TZID'])
    except (KeyError, ValueError, OSError):     # no zone, or one of Outlook's own names. The family's own zone is the best guess
        zone = None
    return datetime.strptime(value, '%Y%m%dT%H%M%S'), zone


def local(t, zone):
    """In the Pi's own time."""
    return t.replace(tzinfo=zone).astimezone().replace(tzinfo=None) if zone else t


def duration(text):
    weeks, days, hours, minutes, seconds = (int(n or 0) for n in re.fullmatch(r'P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?', text.upper()).groups())
    return timedelta(weeks=weeks, days=days, hours=hours, minutes=minutes, seconds=seconds)


def happens(e, now, until, moved):
    """When one event takes place between now and until, as the state shows it. A rule repeats it."""
    first = lambda name: e[name][0][1] if name in e else ''
    title = re.sub(r'\\(.)', lambda m: ' ' if m[1] in 'nN' else m[1], first('SUMMARY')).strip()[:80]
    if not title or first('STATUS').upper() == 'CANCELLED':
        return []
    start, zone = moment(*e['DTSTART'][0])
    all_day, single = 'T' not in first('DTSTART'), 'RECURRENCE-ID' in e      # single: one date of a repeating event, changed
    length = local(*moment(*e['DTEND'][0])) - local(start, zone) if 'DTEND' in e else duration(first('DURATION')) if 'DURATION' in e else timedelta()
    if all_day:
        length = max(length, timedelta(days=1))
    starts = [start]
    if 'RRULE' in e and not single:
        rule = dict(p.split('=', 1) for p in first('RRULE').upper().split(';') if '=' in p)
        if not rrulestr or rule.get('FREQ') not in ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'):      # every hour or minute is not a family's calendar
            return []
        if 'UNTIL' in rule:                     # dateutil wants it written like the start: in the zone of the event, without naming it
            last, utc = moment({}, rule['UNTIL'])
            last = last.replace(tzinfo=utc).astimezone(zone).replace(tzinfo=None) if utc else last if 'T' in rule['UNTIL'] else last + timedelta(days=1, seconds=-1)
            rule['UNTIL'] = f'{last:%Y%m%dT%H%M%S}'
        margin, starts = timedelta(days=2), []  # zones are up to 26 hours apart
        for n, t in enumerate(rrulestr(';'.join(f'{k}={v}' for k, v in rule.items()), dtstart=start)):
            if t > until + margin or n == TIMES:
                break
            if t >= now - length - margin:
                starts.append(t)
    gone, uid, found = {local(*moment(p, v)) for p, values in e.get('EXDATE', ()) for v in values.split(',')}, first('UID'), []
    text = (lambda t: f'{t:%Y-%m-%d}') if all_day else (lambda t: f'{t:%Y-%m-%dT%H:%M}')
    for start in starts:
        start = local(start, zone)
        if not (start in gone or not single and (uid, start) in moved or start >= until or start < now and start + length <= now):
            found.append({'title': title, 'start': text(start), 'end': text(start + length), 'all_day': all_day})
    return found


def coming(found, now):
    """Runs in a thread. What takes place from now until today and the six days after it are over, in the Pi's time."""
    global unread
    until, moved, soon, failed = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=DAYS), set(), [], 0
    for e in found:                             # (event, time) of the single dates that have a changed copy
        with contextlib.suppress(Exception):
            moved.add((e['UID'][0][1], local(*moment(*e['RECURRENCE-ID'][0]))))
    for e in found:
        try:
            soon += happens(e, now, until, moved)
        except Exception:                       # calendars are written by many programs: one event the TV cannot read must not hide the others
            failed += 1
    if failed != unread:
        unread = failed
        log.warning('%d events of the calendar could not be read', failed)       # never their titles
    return sorted(soon, key=lambda e: e['start'])[:MOST]


def state():
    if not core.setting('agenda_link'):
        return None
    now = f'{datetime.fromtimestamp(core.now()):%Y-%m-%dT%H:%M}'
    # What ended since the calendar was read is left out. An all-day event ends when the day after it starts.
    return {'events': [e for e in events if e['end'] > now[:len(e['end'])]], 'updated': updated, 'problem': problem}


async def refresh():
    """Reads the calendar again. False if nothing answered at all. The events of the last answer stay then, counted from now."""
    global calendar, events, updated, problem
    url, new, said = core.setting('agenda_link'), None, None
    if not url:
        return True
    try:
        new = await asyncio.to_thread(fetch, url)
    except Refused as e:
        said = str(e)
    except FAILED:
        said = SILENT
    soon = await asyncio.to_thread(coming, calendar if new is None else new, datetime.fromtimestamp(core.now()))
    if core.setting('agenda_link') == url:      # not removed or changed in the meantime
        if new is not None:
            calendar, updated = new, core.now()
        events, problem = soon, said or LEFT_OUT
        core.changed()
    return said != SILENT


async def run():
    while True:
        await asyncio.sleep(EVERY if await refresh() else RETRY)


class Link(BaseModel):
    url: str = Field(max_length=2000)


@router.put('/link')
async def put_link(new: Link):
    """A link must work before it is kept, so whoever puts it in sees at once what is wrong with it. '' takes the calendar away."""
    global calendar, events, updated, problem
    url, found = re.sub('^webcal:', 'https:', new.url.strip(), flags=re.I), []
    if url:
        try:
            found = await asyncio.to_thread(fetch, url)
        except Refused as e:
            raise HTTPException(400, str(e))
        except FAILED:
            raise HTTPException(502, f'{SILENT}. Check the link, and that the internet works')
    soon = await asyncio.to_thread(coming, found, datetime.fromtimestamp(core.now()))
    core.save_setting('agenda_link', url)
    calendar, events, updated, problem = found, soon, core.now() if url else None, LEFT_OUT
    core.changed()
    return state()
