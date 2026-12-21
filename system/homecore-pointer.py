"""Keeps the mouse pointer off the TV screen. It shows only while a mouse moves, and 3 seconds longer.
CSS is not enough: on every new page Chromium shows an arrow until the first mouse event. The compositor can hide it for everything and put it
into a corner, but only on a key press. So this presses Eject, which the TV remote does not have (labwc.xml): at the start, after a mouse
moved, and every 5 seconds in between, in case something showed the pointer again."""
import glob, select, struct
mice = open('/dev/input/mice', 'rb', buffering=0)                                        # every mouse, also one plugged in later
# The keys of the first HDMI port, always there. By name: the link in /dev/input/by-path can also lead to the port's plug sensor, which has no keys.
port = next(d for d in glob.glob('/sys/class/input/event*') if open(d + '/device/name').read().strip() == 'vc4-hdmi-0')
keys = open('/dev/input/' + port.rsplit('/', 1)[1], 'wb', buffering=0)
while True:
    for down in 1, 0: keys.write(struct.pack('llHHillHHi', 0, 0, 1, 161, down, 0, 0, 0, 0, 0))
    if select.select([mice], [], [], 5)[0]:
        while select.select([mice], [], [], 3)[0]: mice.read(64)
