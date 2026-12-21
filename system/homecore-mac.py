"""Keeps the Mac's address in /etc/hosts, because foreign sites go through it: homecore-mac.py proxy.local

The router sometimes gives the Mac a new address, and it does not always pass on the question "who is proxy.local?" to the
other devices on the Wi-Fi. Asked directly the Mac always answers. So this asks the last known address, and only when nobody
is there, everybody in the home network, one small packet each.
"""
import os
import socket
import struct
import sys
import time
from pathlib import Path

NAME, HOSTS, MARK = sys.argv[1], Path('/etc/hosts'), '# homecore-mac'
NAMED = b''.join(bytes([len(p)]) + p.encode() for p in NAME.split('.')) + b'\0'
QUESTION = struct.pack('!6H', 0, 0, 1, 0, 0, 0) + NAMED + struct.pack('!2H', 1, 1)


def ask(addresses, wait):
    """The address that says it has this name."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        for a in addresses:
            try:
                s.sendto(QUESTION, (a, 5353))
            except OSError:                 # no network right now
                pass
        end = time.monotonic() + wait
        while (left := end - time.monotonic()) > 0:
            s.settimeout(left)
            try:
                answer, (sender, _) = s.recvfrom(1500)
            except OSError:
                continue
            if len(answer) > 12 and answer[2] & 0x80 and struct.unpack('!H', answer[6:8])[0] and NAMED in answer:
                return sender


def neighbours():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(('192.0.2.1', 9))     # sends nothing, only finds our own address
        except OSError:
            return []
        net = s.getsockname()[0].rsplit('.', 1)[0]
    return [f'{net}.{n}' for n in range(1, 255)]


def known():
    return next((line.split()[0] for line in HOSTS.read_text().splitlines() if line.endswith(MARK)), None)


def write(address):
    lines = [line for line in HOSTS.read_text().splitlines() if not line.endswith(MARK)]
    new = HOSTS.with_name('hosts.homecore')
    new.write_text('\n'.join([*lines, f'{address} {NAME} {MARK}']) + '\n')
    new.chmod(0o644)
    os.replace(new, HOSTS)
    print(f'{NAME} is at {address}', flush=True)


if __name__ == '__main__':
    searched = -300
    while True:
        here = known()
        if not (here and (ask([here], 2) or ask([here], 3))) and time.monotonic() - searched >= 300:
            searched = time.monotonic()
            if (found := ask(neighbours(), 4)) and found != here:
                write(found)
        time.sleep(30)
