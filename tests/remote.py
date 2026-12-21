"""Presses Samsung remote buttons on the Pi, at the point where they arrive from the TV, and takes pictures.
ssh <your Pi> "sudo python3 - <prefix> up down ok back hold-back wait:5 shot:name" < tests/remote.py"""
import glob, os, pwd, struct, subprocess, sys, time
USER = pwd.getpwuid(os.stat('/srv/homecore').st_uid)      # whose screen it is
KEYS = dict(up=103, down=108, left=105, right=106, ok=28, back=158)
dev = next(d for d in glob.glob('/sys/class/input/event*') if open(d + '/device/name').read().strip() == 'vc4-hdmi-1')
f = open('/dev/input/' + dev.split('/')[-1], 'wb', buffering=0)
def send(code, value):
    f.write(struct.pack('llHHi', 0, 0, 1, code, value) + struct.pack('llHHi', 0, 0, 0, 0, 0))
prefix = sys.argv[1]
for step in sys.argv[2:]:
    name, _, arg = step.partition(':')
    if name == 'wait': time.sleep(float(arg))
    elif name == 'shot':
        subprocess.run(['sudo', '-u', USER.pw_name, 'env', f'XDG_RUNTIME_DIR=/run/user/{USER.pw_uid}', 'WAYLAND_DISPLAY=wayland-0', 'grim', '-s', '0.4', f'/tmp/{prefix}-{arg}.png'], check=True)
    else:
        code = KEYS[name.removeprefix('hold-')]
        send(code, 1); time.sleep(1.6 if name.startswith('hold-') else 0.08); send(code, 0); time.sleep(0.45)
