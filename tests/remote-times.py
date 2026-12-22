"""How long a button takes from the remote to HomeCore, on the Pi with the TV on and HomeCore on the screen. Nobody has to press anything: the real program
(bluetooth-remote.py) runs with a stand-in for the remote, everything behind it is real, the TV too. Only arrows are pressed, on HomeCore's own page.
The remote does not work meanwhile, about a minute. With "alone" it measures only the way without the TV, and the TV may be off.
ssh <your Pi> "sudo python3 - [alone]" < tests/remote-times.py"""
import glob, os, select, struct, subprocess, sys, threading, time
SERVICE, PROGRAM, ALONE = 'homecore-bluetooth-remote', '/opt/homecore/bluetooth-remote.py', 'alone' in sys.argv
UP, DOWN, LEFT, RIGHT, MENU, LET_GO = 0x60, 0x61, 0x65, 0x62, 0x6F, 0x00
CODES = {103: UP, 108: DOWN, 105: LEFT, 106: RIGHT}
run = lambda *a: subprocess.run(a, capture_output=True, text=True).stdout
os.environ['STATE_DIRECTORY'], os.environ['RUNTIME_DIRECTORY'] = '/var/lib/homecore-tv', '/tmp'

source = open(PROGRAM).read(); source = source[:source.index('for work in (listen, follow')]
run('systemctl', 'stop', SERVICE)
there, here = os.pipe()
try:
    r = {'__name__': 'remote'}
    exec(compile(source, PROGRAM, 'exec'), r)
    said = []
    r.update(find=lambda: there, say=lambda *a: said.append(' '.join(map(str, a))), command=lambda data: False, tell=lambda *a, **k: False, bedtime=lambda *a: None)
    import asyncio
    for work in () if ALONE else (r['listen'], r['follow'], lambda: asyncio.run(r['press']())): threading.Thread(target=work, daemon=True).start()
    threading.Thread(target=r['main'], daemon=True).start()
    time.sleep(1 if ALONE else 5)
    if ALONE: r['proof'] = r['last'] = time.time()          # as if a button had just come back from the TV

    # Where HomeCore's buttons arrive: from the TV over HDMI, or from this program's own keyboard
    inputs = {}
    for d in glob.glob('/sys/class/input/event*'):
        name = open(d + '/device/name').read().strip()
        if name.startswith('vc4-hdmi-') and 'Jack' not in name or name == 'HomeCore remote': inputs[os.open('/dev/input/' + os.path.basename(d), os.O_RDONLY | os.O_NONBLOCK)] = 'TV' if 'hdmi' in name else 'straight'
    came = []
    def watch():
        while True:
            for f in select.select(list(inputs), [], [])[0]:
                data = os.read(f, 24 * 64); at = time.time()
                for i in range(0, len(data), 24):
                    _, _, kind, code, value = struct.unpack('llHHi', data[i:i + 24])
                    if kind == 1 and value == 1 and code in CODES: came.append((at, CODES[code], inputs[f]))
    threading.Thread(target=watch, daemon=True).start()

    def press(button, wait=.35, down=.07):
        """Presses, waits until it came and says after how many ms and which way."""
        n, start = len(came), time.time()
        os.write(here, bytes([0xF7, button])); time.sleep(down); os.write(here, bytes([0xF7, LET_GO]))
        while time.time() - start < 1.2 and len(came) == n: time.sleep(.002)
        time.sleep(max(0, wait - (time.time() - start)))
        if len(came) == n: return None
        at, got, way = came[n]
        return round((at - start) * 1000), way, got == button and len(came) == n + 1
    print('TV shows', r['showing'] or 'nothing it told', '| the Pi is', r['here'], '| line to the TV', 'open' if r['line'] else 'closed')
    walk = [RIGHT, LEFT] * 12
    results = [press(b) for b in walk]
    print('24 presses, one after the other:', ' '.join('lost' if x is None else f'{x[0]}{"" if x[1] == "straight" else "(TV)"}{"" if x[2] else "!"}' for x in results))
    if not ALONE:
        r['last'] -= 40; print('after a pause:', press(RIGHT), 'then', press(LEFT))
    quick = len(came); order = [RIGHT, RIGHT, LEFT, LEFT, RIGHT, LEFT]
    if not ALONE: r['last'] -= 40
    for b in order: os.write(here, bytes([0xF7, b])); time.sleep(.04); os.write(here, bytes([0xF7, LET_GO])); time.sleep(.04)
    time.sleep(1.5); got = [b for _, b, _ in came[quick:]]
    print('6 very quick presses after a pause:', 'in order' if got == order else f'NOT in order: {got}', [w for _, _, w in came[quick:]])
    n, start = len(came), time.time()
    while time.time() - start < 1.6: os.write(here, bytes([0xF7, RIGHT])); time.sleep(.11)
    os.write(here, bytes([0xF7, LET_GO])); time.sleep(.6)
    print('an arrow held for 1.6 s:', len(came) - n, 'steps, and', sum(1 for t, _, _ in came[n:] if t > start + 1.75), 'after letting go')
    for _ in range(9): press(LEFT, .15)
    print('\n'.join(said))
finally:
    run('systemctl', 'start', SERVICE)
    print(SERVICE, run('systemctl', 'is-active', SERVICE).strip())
sys.stdout.flush(); os._exit(0)
