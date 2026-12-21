"""Crops and darkens the NASA photos for the TV interface: python3 make-photos.py
Text sits on the left, the app row at the bottom and the tabs at the top, so those areas are darkened here
once instead of with gradient layers that the Pi would have to draw on every frame."""
from pathlib import Path
import numpy as np
from PIL import Image
here = Path(__file__).parent
W, H = 1920, 1080
# name: (NASA image id, zoom, horizontal crop 0..1, vertical crop 0..1, brightness). A crop outside 0..1 moves the
# photo further and fills the gap with its mirrored edge, which lies in a darkened area.
PHOTOS = {
    'home-dawn': ('iss066e091822', 1.08, .5, 2.85, .95), 'home-day': ('iss067e139457', 1.5, .12, .5, .95),
    'home-dusk': ('iss061e123466', 1.0, .5, .75, 1.1), 'home-night': ('iss062e103874', 1.0, .5, 1, 1.25),
    'entertainment': ('iss072e159172', 1.0, .5, .6, 1.1), 'homecore': ('iss040e089021', 1.15, .5, .75, 1.0),
    'focus': ('iss072e094988', 1.12, -1.49, .47, .95), 'network': ('iss062e082060', 1.25, .0, .4, 1.1),
    'settings': ('iss061e123468', 1.0, .5, .5, .8),
}
x, y = np.linspace(0, 1, W)[None, :], np.linspace(0, 1, H)[:, None]
smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))
shade = (1 - .84 * smooth((.74 - x) / .46)) * (1 - .62 * smooth((y - .6) / .3)) * (1 - .7 * smooth((.22 - y) / .18))
noise = np.random.default_rng(1).normal(0, 1.1, (H, W, 1))      # hides banding in dark gradients
for name, (src, zoom, cx, cy, gain) in PHOTOS.items():
    im = Image.open(here / 'photos-src' / f'{src}.jpg').convert('RGB')
    k = max(W / im.width, H / im.height) * zoom
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    left, top = round((im.width - W) * cx), round((im.height - H) * cy)
    gap, low = max(0, -left), max(0, top + H - im.height)
    a = np.asarray(im.crop((left + gap, top, left + W, top + H - low)), float)
    a = np.pad(a, ((0, low), (gap, 0), (0, 0)), 'reflect') * gain * shade[..., None] + noise
    Image.fromarray(np.clip(a, 0, 255).astype('uint8')).save(here / 'ui/img' / f'{name}.jpg', quality=90)
    lum = lambda p: (lambda v: np.where(v <= .03928, v / 12.92, ((v + .055) / 1.055) ** 2.4) @ [.2126, .7152, .0722])(np.clip(p, 0, 255) / 255)
    # Contrast of 70% white text over the brightest 1% of each text area (4.5 is the readable minimum)
    def contrast(box):
        l = np.percentile(lum(a[box]), 99); s = l ** (1 / 2.2); t = (.7 + .3 * s) ** 2.2
        return (t + .05) / (l + .05)
    print(f'{name:14} lines {contrast(np.s_[280:740, 96:900]):5.1f}  tabs {contrast(np.s_[40:120, 96:1824]):5.1f}  label {contrast(np.s_[970:1020, 96:1824]):5.1f}')
