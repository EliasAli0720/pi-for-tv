"""The Samsung remote paired with the Pi over Bluetooth: buttons, TV volume and the microphone.
The buttons go to the TV over the network, as if the remote were paired with it. The TV keeps them for its own screens and menus.
If HomeCore fills the screen, the TV hands them to the Pi over HDMI (homecore-remote@.service). So nothing here has to know which menu is open.
That way takes about a tenth of a second. While a button that the TV just handed over proves that no menu is open, the next ones go straight to
HomeCore, see straight().

BlueZ shows the remote as a hidraw device. Its buttons are in a report that Linux does not know, so they become normal keys here.
The microphone opens only after a command, while its button is held. Commands and sound format are from
github.com/ngxson/samsung-tv-root, samsung-remote/REMOTE_PROTO.md (Unlicense). The remote also has channels for new firmware. Never write to those.
"""
import asyncio, base64, fcntl, glob, json, math, os, pwd, queue, re, select, ssl, struct, subprocess, threading, time
from array import array
from http.client import HTTPConnection, HTTPException

import dbus
from websockets.asyncio.client import connect        # not the one in websockets.sync: with TLS it hangs in about every fourth call here

NAME = 'Smart Control'                                # what Samsung's remotes call themselves
KEYS = {0x60: 103, 0x61: 108, 0x65: 105, 0x62: 106, 0x68: 28, 0x58: 158, 0x79: 102, 0xB9: 164, 'quick': 67}      # up, down, left, right, OK, Back, Home, Play/Pause, and F9 for Play/Pause held: the quick menu (extension/quick.js).
# Home is the plain key: the browser's own Home key opens Google.
VOLUME = {0x07: 'volume-up', 0x0B: 'volume-down', 0x0F: 'mute'}
TV_KEYS = {0x60: 'KEY_UP', 0x61: 'KEY_DOWN', 0x65: 'KEY_LEFT', 0x62: 'KEY_RIGHT', 0x68: 'KEY_ENTER', 0x58: 'KEY_RETURN', 0x79: 'KEY_HOME',
           0xD2: 'KEY_MORE', 0x6F: 'KEY_MENU', 0x12: 'KEY_CHUP', 0x10: 'KEY_CHDOWN'}        # D2 is the gear with 123 and the colours, 6F the three lines (settings)
STEPS = (0x60, 0x61, 0x65, 0x62)                      # the arrows: holding one moves on
HOME, PLAY, POWER = 0x79, 0xB9, 0x02                            # the TV gets the power button from the remote itself, as infrared light
MIC, START, STOP, GO_ON = 0xA0, (0x31, 0x04), (0x31, 0x02), (0x31, 0x03, 0x10)
LONGEST, SHORT = 60, 1                                # seconds. A short press is not a message: HomeCore plays what is new
SOUND = os.environ.get('RUNTIME_DIRECTORY', '/tmp') + '/message.webm'

def say(*a): print(*a, flush=True)


# ---- normal keys, as if they came from a keyboard
keyboard = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
fcntl.ioctl(keyboard, 0x40045564, 1)                  # UI_SET_EVBIT, EV_KEY
for code in KEYS.values(): fcntl.ioctl(keyboard, 0x40045565, code)
fcntl.ioctl(keyboard, 0x405C5503, struct.pack('HHHH80sI', 5, 0, 0, 1, b'HomeCore remote', 0))        # UI_DEV_SETUP
fcntl.ioctl(keyboard, 0x5501)                         # UI_DEV_CREATE

def key(code, down):
    os.write(keyboard, struct.pack('llHHi', 0, 0, 1, code, down) + struct.pack('llHHi', 0, 0, 0, 0, 0))


# ---- the TV. It takes the volume over HDMI and the other buttons over the network. Over HDMI it says what it shows.
def cec(device, *args):
    try: return subprocess.run(['cec-ctl', '-d' + device, *args], capture_output=True, text=True, timeout=10).stdout
    except subprocess.TimeoutExpired: return ''

def port():
    """The HDMI port with the TV: ('/dev/cec1', '3.0.0.0')."""
    for d in sorted(glob.glob('/dev/cec*')):
        address = re.search(r'Physical Address *: (\S+)', cec(d))
        if address and address[1] != 'f.f.f.f': return d, address[1]

OWN = '0.0.0.0'                                       # the address of the TV itself
here = showing = ''                                   # the address of the Pi, and of what the TV shows, as far as it told
handed = 0                                            # when the TV last handed a button to the Pi
ONCE = ('KEY_UP', 'KEY_DOWN', 'KEY_LEFT', 'KEY_RIGHT', 'KEY_ENTER', 'KEY_RETURN')      # in HomeCore one press of these is one step, however long it lasts
down_name, down_at, taken = None, 0, False            # the button of ONCE that is down on the TV, since when, and whether HomeCore has it
IDLE, CHECK = 30, 120                                 # seconds without a button, and since the last proof, after which the TV is asked again
out = []                                              # when each button of ONCE went to the TV that has not come back yet
proof = menu = last = 0                               # when the last button was pressed that came back, that may have opened a menu of the TV, and any of ONCE
waits, again, quick = [], 0, 0                        # for the journal: how long the way through the TV took, how often the TV said a button twice, and how many went straight. Never which button
def straight(now):
    """No menu of the TV is open, so HomeCore gets the button without asking the TV: a button came back a moment ago, and none since then opens one.
    The TV can also ask something by itself. That happens in a pause, and after a pause the first button goes to the TV again. Not while another
    button is still on its way: it would arrive after this one."""
    global proof
    if out and now - out[0] > 1: out.clear(); proof = 0      # the TV kept it
    return on_homecore() and not out and proof > menu and now - proof < CHECK and now - last < IDLE
def journal():
    global again, quick
    w = sorted(waits) or [0]
    say(f'{len(waits)} buttons came back from the TV after {w[len(w) // 2] * 1000:.0f} ms (middle), {w[-1] * 1000:.0f} ms (slowest), {again} said twice, {quick} went straight to HomeCore')
    waits.clear(); again = quick = 0
def handed_over():
    """The TV gave a button to the Pi over HDMI. If it is still down, the TV lets it go now: a TV that keeps a button says it again every few tenths
    of a second, and HomeCore would take one long press for two. A held arrow goes on from the Pi itself, see main()."""
    global handed, down_name, taken, again, proof
    handed = time.time()
    if taken: again += 1                              # it said the button once more before it heard that it is let go
    elif out:
        proof = out.pop(0)
        if handed - proof < 2: waits.append(handed - proof)
    if name := down_name: send(name, 'Release'); down_name, taken = None, True
    if len(waits) >= 20: journal()
def on_homecore(): return showing in ('', here)       # also while a menu of the TV covers it, and in the preview of its list of devices

def shows(address):
    global showing, menu
    left = on_homecore() and address != here
    if address != showing: say('TV shows', address); menu = time.time()
    showing = address
    if left: threading.Thread(target=pause, daemon=True).start()

USER = pwd.getpwuid(os.stat('/srv/homecore').st_uid)  # whose screen it is: deploy.sh gives the media folder to that user
def pause():
    """Music, films and voice messages wait while the TV shows something else. Chromium has one pause button for all of them, except short sounds."""
    tell('/away', '')
    subprocess.run(['sh', '-c', 'for p in $(busctl --user --acquired --no-legend list | grep -o "^org.mpris.MediaPlayer2[^ ]*"); do busctl --user call $p /org/mpris/MediaPlayer2 org.mpris.MediaPlayer2.Player Pause; done'],
                   user=USER.pw_uid, group=USER.pw_gid, extra_groups=[], env={'PATH': '/usr/bin', 'XDG_RUNTIME_DIR': f'/run/user/{USER.pw_uid}'}, stdout=subprocess.DEVNULL)

def listen():
    """Follows what the TV says about its picture."""
    global here
    while True:
        if not (p := port()): time.sleep(5); continue
        here = p[1]
        if 'phys-addr: ' + OWN in cec(p[0], '--to', '15', '--request-active-source'): shows(OWN)
        about = False
        for l in subprocess.Popen(['cec-ctl', '-d' + p[0], '--monitor'], stdout=subprocess.PIPE, text=True).stdout:
            if l.startswith('Received') and 'USER_CONTROL_PRESSED' in l: handed_over()
            if l[:1].strip(): about = l.startswith('Received') and any(m in l for m in ('ROUTING_CHANGE', 'SET_STREAM_PATH', 'ACTIVE_SOURCE (0x82)'))
            elif about and (a := re.match(r'\s+(?:new-)?phys-addr: (\S+)', l)) and a[1] != showing: shows(a[1])
        time.sleep(1)

STATE = os.environ.get('STATE_DIRECTORY', '/var/lib/homecore-tv')
def saved(name, value=None):
    """The key that the TV gave, its certificate and its address."""
    if value is not None:
        with open(os.open(f'{STATE}/{name}', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f: f.write(value)
    try: return open(f'{STATE}/{name}').read().strip()
    except OSError: return ''

async def call():
    """A connection to the TV. The first time the TV asks whether it may. The key only goes to the TV that gave it."""
    address = saved('address')
    if not saved('certificate'): saved('certificate', await asyncio.to_thread(ssl.get_server_certificate, (address, 8002), timeout=3))
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT); tls.check_hostname = False
    tls.load_verify_locations(cadata=saved('certificate')); tls.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
    c = await connect(f'wss://{address}:8002/api/v2/channels/samsung.remote.control?name={base64.b64encode(b"HomeCore").decode()}&token={saved("token")}',
                ssl=tls, proxy=None, open_timeout=3, close_timeout=1, ping_interval=None)
    try: answer = json.loads(await asyncio.wait_for(c.recv(), 30))      # long enough for somebody to press Allow
    except TimeoutError: answer = {}
    if answer.get('event') != 'ms.channel.connect': await c.close(); raise PermissionError(answer.get('event', 'no answer'))
    if token := answer.get('data', {}).get('token'): saved('token', token)
    return c

not_before = 0                                        # when to try again after the TV did not answer. Much later if it refused, because every try can be a pop-up
line = None                                           # stays open: quick buttons, and a TV that asks every time asks only once
presses = queue.Queue()
async def press():
    """Buttons of the TV, over the network, one after the other: (name, 'Press' or 'Release', when)."""
    global line, not_before
    while True:
        button, how, when = await asyncio.to_thread(presses.get)
        if how == 'hang up':
            if line: await line.close()
            line = None; continue
        late = time.time() - when > 3                 # it waited for the line. Nobody expects it any more
        for again in () if late else (True, False) if line else (False,):
            try:
                if not line and time.time() < not_before: raise ConnectionError('a moment ago')
                line = line or await call()
                if button: await line.send(json.dumps({'method': 'ms.remote.control', 'params': {'Cmd': how, 'DataOfCmd': button, 'Option': 'false', 'TypeOfRemote': 'SendRemoteKey'}}))
                break
            except Exception as e:                    # it is just starting, or off, or it closed the line
                line = None
                if again: continue
                if str(e) != 'a moment ago':
                    refused = isinstance(e, PermissionError); not_before = time.time() + (600 if refused else 3)
                    if button or refused: say('TV does not answer:', type(e).__name__, e if refused else '')
                code = next((KEYS[b] for b, name in TV_KEYS.items() if name == button and b in KEYS), None)
                if code and how == 'Press' and on_homecore(): key(code, 1); key(code, 0)        # then HomeCore works without the TV

def send(button, how): presses.put((button, how, time.time()))
def tap(button): send(button, 'Press'); send(button, 'Release')

def home():
    """HomeCore's home screen if it fills the screen, otherwise the TV's. The TV hands Exit to the Pi only in the first case."""
    global menu
    asked = menu = time.time(); tap('KEY_EXIT')
    while handed < asked and time.time() - asked < .6: time.sleep(.02)
    if handed >= asked or not line: key(KEYS[HOME], 1); key(KEYS[HOME], 0)
    else: tap('KEY_HOME')

def bedtime(p, on):
    """HomeCore knows when it is time. Then everything pauses and the TV goes off."""
    def ask(*request):
        c = HTTPConnection('localhost', 8000, timeout=2); c.request(*request, headers={'Content-Type': 'application/json'}); return json.loads(c.getresponse().read())
    try:
        if not ask('GET', '/api/family/bedtime')['over']: return
        say('bedtime'); pause()
        if on:
            cec(p[0], '--to', '0', '--standby'); time.sleep(6)
            if 'pwr-state: on' in cec(p[0], '--to', '0', '--give-device-power-status'): tap('KEY_POWER')       # it would turn a TV on that is off
        ask('PUT', '/api/family/bedtime', '{"minutes": 0}')
    except (OSError, HTTPException, ValueError, KeyError): pass                      # HomeCore is restarting, next time

def follow():
    """The TV starts with its own screen and does not always say so. And after it was off, the line is dead."""
    global not_before, menu
    was_on, until = True, 0
    while True:
        p = port()
        on = bool(p) and 'pwr-state: on' in cec(p[0], '--to', '0', '--give-device-power-status')
        if on != was_on: say('TV is', 'on' if on else 'off'); menu = time.time(); until = time.time() + 40 if on else 0; not_before = 0; send(None, 'hang up')
        was_on = on
        if on and time.time() < until and 'phys-addr: ' + OWN in cec(p[0], '--to', '15', '--request-active-source'): shows(OWN)
        if on and not line and presses.empty(): send(None, '')       # ready before the first button
        bedtime(p, on)
        time.sleep(2)

sending = None
def volume(command):
    """The held button repeats about 9 times a second. A step that the TV has not taken yet is left out."""
    global sending
    if sending and sending.is_alive(): return
    def step():
        if p := port(): cec(p[0], '--to', '0', '--user-control-pressed', 'ui-cmd=' + command, '--user-control-released')
    sending = threading.Thread(target=step, daemon=True); sending.start()


# ---- the remote
bus, channel = dbus.SystemBus(), None
def command(data):
    """Straight to the command channel (report FB), because BlueZ would put the report number in front and the remote ignores that."""
    global channel
    try:
        if not channel:
            objects = dbus.Interface(bus.get_object('org.bluez', '/'), 'org.freedesktop.DBus.ObjectManager').GetManagedObjects()
            remotes = [p for p, i in objects.items() if (d := i.get('org.bluez.Device1')) and d.get('Connected') and NAME in d.get('Name', '')]
            path = next(p for p, i in objects.items() if (c := i.get('org.bluez.GattCharacteristic1')) and p.startswith(tuple(remotes))
                        and c['UUID'][4:8] == '2a4d' and 'write-without-response' in c['Flags'])
            channel = dbus.Interface(bus.get_object('org.bluez', path), 'org.bluez.GattCharacteristic1')
        channel.WriteValue(dbus.Array(data, signature='y'), {'type': 'request'}, timeout=3)
        return True
    except StopIteration: pass
    except dbus.DBusException as e: say('command refused:', e.get_dbus_message()); channel = None
    return False

def find():
    for h in glob.glob('/sys/class/hidraw/*'):
        try:
            if NAME in open(h + '/device/uevent').read(): return os.open('/dev/' + h.rsplit('/', 1)[1], os.O_RDONLY | os.O_NONBLOCK)
        except OSError: pass                          # it is just going away


# ---- HomeCore
def tell(path, body, kind='application/json'):
    """True if HomeCore wants the message. Without HomeCore on the screen it does not."""
    try:
        c = HTTPConnection('localhost', 8000, timeout=5)
        c.request('POST', '/api/voice/remote' + path, body, {'Content-Type': kind})
        r = c.getresponse()
        if r.status >= 300: say('HomeCore says', r.status, r.read()[:100].decode(errors='replace'))
        return r.status < 300
    except (OSError, HTTPException) as e: say('HomeCore does not answer:', e); return False


class Talk:
    """One message, from pressing the microphone button to letting it go."""

    def __init__(self):
        self.begun, self.last, self.blocks, self.rest, self.told = time.time(), time.time(), 0, b'', 0
        self.wanted = tell('', json.dumps({'start': True}))
        self.ended = None
        # Writes the message, made as loud as normal speech, and gives the plain sound back for the circle on the screen.
        self.ffmpeg = self.wanted and subprocess.Popen(
            ['ffmpeg', '-v', 'error', '-y', '-probesize', '32', '-analyzeduration', '0', '-f', 'sbc', '-i', 'pipe:0',
             '-map', '0:a', '-af', 'highpass=f=90,dynaudnorm=f=200:g=11:p=0.7:m=10', '-c:a', 'libopus', '-b:a', '32k', SOUND,
             '-map', '0:a', '-ar', '8000', '-f', 's16le', '-flush_packets', '1', 'pipe:1'], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        if self.ffmpeg: os.set_blocking(self.ffmpeg.stdout.fileno(), False)

    def sound(self, report):                          # a counter and three mSBC frames, 22.5 ms
        self.blocks += 1; self.last = time.time()
        if self.ffmpeg: self.ffmpeg.stdin.write(report[1:172]); self.ffmpeg.stdin.flush()

    def level(self):
        if not self.ffmpeg: return
        self.rest += self.ffmpeg.stdout.read() or b''
        if time.time() - self.told < .1 or len(self.rest) < 800: return
        part = array('h', self.rest[len(self.rest) % 2:][-1600:]); self.rest, self.told = b'', time.time()
        loud = math.sqrt(sum(x * x for x in part) / len(part))
        tell('', json.dumps({'level': round(min(1, loud / 1500), 2)}))

    def drop(self):
        """It was a short press. HomeCore hears that at once, without waiting for the last sound."""
        if not self.ffmpeg: return
        self.ffmpeg.kill(); self.ffmpeg.communicate(); self.ffmpeg = None
        if os.path.exists(SOUND): os.unlink(SOUND)
        tell('', json.dumps({'level': None}))

    def finish(self):
        seconds = self.blocks * .0225
        say(f'message of {seconds:.1f} s' + ('' if self.wanted else ', not wanted'))
        if not self.ffmpeg: return
        self.ffmpeg.communicate()
        if self.ffmpeg.returncode or seconds < SHORT: tell('', json.dumps({'level': None}))
        else: tell(f'/sound?seconds={seconds:.1f}', open(SOUND, 'rb').read(), 'audio/webm')
        if os.path.exists(SOUND): os.unlink(SOUND)


def main():
    global menu
    remote = talk = held = let_go = None              # held: the button that is down, let_go: what to do when it comes up
    paused = False
    seen = ask = go_on = since = stepped = 0          # times: last button report, when to try the microphone after waking up, next "go on", when the held button went down, the last step of a held arrow
    def release():
        nonlocal held, let_go, since
        if let_go: let_go()
        held = let_go = None; since = 0
    def down(code): key(code, 1); return lambda: key(code, 0)
    def down_tv(name, button):
        global down_name, down_at, taken, last, menu, quick
        once, at = name in ONCE, time.time()
        if once and straight(at):
            down_name, down_at, taken, last = None, at, True, at; quick += 1
            key(KEYS[button], 1); key(KEYS[button], 0)
            if quick >= 200: journal()
            return None
        if once: out.append(at); last = at
        else: menu = at
        send(name, 'Press'); down_name, down_at, taken = name if once else None, at, False
        def up():
            global down_name, taken
            if not once or down_name == name: send(name, 'Release')      # not a second time if the TV already let it go, see handed_over()
            down_name, taken = None, False
        return up
    while True:
        if remote is None:
            remote = find()
            if remote is None: time.sleep(.1); continue
            say('remote connected'); ask = time.time() + .25
        try: report = os.read(remote, 512) if select.select([remote], [], [], .05)[0] else b''
        except OSError:                               # it sleeps after some minutes without a button
            say('remote asleep'); os.close(remote); remote = None; release()
            if talk: talk.ended = talk.ended or time.time()
            report = b''
        now = time.time()

        if report[:1] == b'\xf7':
            ask, seen, button = 0, now, report[1]
            if button == 0:                           # let go
                release()
                if talk and not talk.ended:
                    command(STOP); talk.ended = now
                    if now - talk.begun < SHORT: talk.drop()
            elif button in (POWER, held):
                # A held arrow that HomeCore has goes on from here: one step with each report of the remote, about 9 a second, without the way through the TV
                if taken and button in STEPS and now - down_at > .45 and now - stepped > .09: stepped = now; key(KEYS[button], 1); key(KEYS[button], 0)
            elif button in VOLUME: volume(VOLUME[button])
            elif button == HOME and on_homecore():    # short: home. Held: the TV's home screen, see below
                release(); held, since = button, now; let_go = lambda: threading.Thread(target=home, daemon=True).start()
            elif button in TV_KEYS: release(); held = button; let_go = down_tv(TV_KEYS[button], button)
            elif button == PLAY and not on_homecore():               # the TV has no button for both
                release(); held = button; paused = not paused; tap('KEY_PAUSE' if paused else 'KEY_PLAY')
            elif not on_homecore(): release(); held = button      # the microphone only works in HomeCore
            elif button == MIC:
                if not talk: command(START); talk = Talk(); go_on = now + .25
            elif button == PLAY: release(); held, since = button, now; let_go = lambda: (key(KEYS[PLAY], 1), key(KEYS[PLAY], 0))      # short: when it is let go. Held: see below
            else: say(f'unknown button {button:02x}')
        elif report[:1] == b'\xf6' and len(report) >= 173 and on_homecore():
            if not talk: talk = Talk(); go_on = now + .25
            talk.sound(report[1:])
        # The button that wakes the remote up can get lost. Only the microphone button does not repeat itself, so silence means that one.
        if ask and now > ask:
            ask = 0
            if on_homecore(): command(START)
        if held == HOME and since and now - since > 1: let_go = None; since = 0; menu = now; tap('KEY_HOME')
        if held == PLAY and since and now - since > .55: let_go = None; since = 0; key(KEYS['quick'], 1); key(KEYS['quick'], 0)
        if held and now - seen > .6: release()        # the report about letting go got lost
        if talk:
            talk.level()
            if not talk.ended and now > go_on: go_on = now + 2; command(GO_ON)
            if not talk.ended and (now - talk.begun > LONGEST or now - talk.last > 3): command(STOP); talk.ended = now
            if talk.ended and now - max(talk.last, talk.ended) > .3: talk.finish(); talk = None

for work in (listen, follow, lambda: asyncio.run(press())): threading.Thread(target=work, daemon=True).start()
main()
