"""Prepares the family pictures for the TV interface: python3 make-family.py
Run it again after adding pictures to the folder or to a folder in it. It only reads them. Needs a Mac (faces.swift), numpy and Pillow.
Every picture keeps its faces on the right, away from the text. The rest of the screen continues the picture as a
blurred mirror image, so there are no edges. The darkening is the lightest that keeps the text readable.
It also cuts out the faces for the circles in Family voice and for the pairs game. The TV asks which one belongs to whom.
Pictures in the folder portraits are only for that, they are never behind the text."""
import hashlib
import io
import json
import subprocess
from pathlib import Path
import numpy as np
from PIL import Image, ImageCms, ImageFilter, ImageOps
here = Path(__file__).parent
SOURCE, OUT, FACES = Path.home() / 'Desktop/pitv photo', here / 'ui/img/family', here / 'ui/img/faces'
W, H, HEAD = 1920, 1080, 150                                   # HEAD: below the section names
# Pixels to the right for single pictures, by file name, for example past a black doorway at the edge: {"name.jpeg": 45} in private/family-shift.json
SHIFT = json.loads(shift.read_text()) if (shift := here.parents[1] / 'private/family-shift.json').exists() else {}
y, x = np.mgrid[0:H, 0:W]
smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))
noise = np.random.default_rng(1).normal(0, 1.1, (H, W, 1))      # hides banding in dark gradients
lum = lambda p: (lambda v: np.where(v <= .03928, v / 12.92, ((v + .055) / 1.055) ** 2.4) @ [.2126, .7152, .0722])(np.clip(p, 0, 255) / 255)
# Text area: (where it is, how white the text is, where the picture gets darker for it)
AREAS = {
    'tabs': (np.s_[40:120, 96:1824], .72, smooth((340 - y) / 240)),
    'label': (np.s_[970:1020, 96:1824], 1, smooth((y - 480) / 440)),
    'lines': (np.s_[230:1020, 96:720], .7, smooth((1300 - x) / 600)),
}


def contrast(a, box, white):                                    # where the area is brightest, single pixels aside
    l = np.percentile(lum(a[box][::4, ::4]), 99.7); s = l ** (1 / 2.2)
    return ((white + (1 - white) * s) ** 2.2 + .05) / (l + .05)


def place(im, faces, people):
    """Returns the scale, the position of the left top corner on the screen and the distance from there to the first face."""
    faces = np.array(faces or people or [[.4, .3, .6, .5]]); tall = faces[:, 3] - faces[:, 1]
    first, last, chin = faces[:, 0].min(), faces[:, 2].max(), faces[:, 3].max()
    top = max(0, min([b[1] for b in people] + [(faces[:, 1] - .5 * tall).min()]))          # with hair, hats and bodies
    low = min(1, max([b[3] for b in people] + [(faces[:, 3] + tall).max()]))
    right = max([b[2] for b in people] + [last])
    k = max(H / im.height, min(H / im.width, (H - HEAD) / im.height / (low - top)))         # tall pictures may lose sky and floor, never people
    k = min(k, (W - 840) / im.width / (right - first))                                      # wide groups get smaller, so that nobody is behind the text
    w, h = im.width * k, im.height * k
    left = np.clip(1440 - (first + last) / 2 * w, W - w, max(W - w, W - right * w))
    up = max(500 - chin * h, HEAD - top * h) if h < H - 1 else np.clip((H + HEAD - (top + low) * h) / 2, H - h, 0)      # groups: faces above the first line
    return k, round(left), round(up), first * w


def circles(im, faces, name):
    """Squares around everybody in a picture, and around every two neighbours in a group. The name stays the same when pictures are added."""
    faces = sorted(faces); groups = [faces] + ([faces[i:i + 2] for i in range(len(faces) - 1)] if len(faces) > 2 else [])
    for n, group in enumerate(groups if faces else []):
        left, top, right, low = (f(b[i] for b in group) * side for i, f, side in ((0, min, im.width), (1, min, im.height), (2, max, im.width), (3, max, im.height)))
        size = min(max(right - left, low - top) * (1.9 if len(group) == 1 else 1.45), im.width, im.height)
        a = np.clip((left + right - size) / 2, 0, im.width - size); b = np.clip((top + low - size) / 2 - size * .04, 0, im.height - size)
        path = FACES / f'{hashlib.sha256(name.encode()).hexdigest()[:8]}-{n}.jpg'
        im.crop((round(a), round(b), round(a + size), round(b + size))).resize((440, 440), Image.LANCZOS).save(path, quality=88)
        cut.append(path.stem)


def read(file):
    im = ImageOps.exif_transpose(Image.open(file))
    if icc := im.info.get('icc_profile'):
        im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile('sRGB'))
    return im.convert('RGB')


pictures = lambda folder: sorted(p for p in folder.rglob('*') if p.suffix.lower() in ('.jpg', '.jpeg', '.png') and p.name[0] != '.')
find = lambda files: subprocess.run(['swift', here / 'faces.swift', *files], capture_output=True, text=True, check=True).stdout.splitlines() if files else []
files, portraits = pictures(SOURCE), pictures(here / 'portraits')
print('Not a JPEG or PNG, left out:', [p.name for p in SOURCE.rglob('*') if p.is_file() and p not in files and p.name[0] != '.'])
found = find(files)
cut = []
for folder in (OUT, FACES):
    folder.mkdir(exist_ok=True)
    for old in folder.iterdir():
        old.unlink()
for file, boxes in zip(portraits, find(portraits), strict=True):
    circles(read(file), json.loads(boxes)[0], file.name)
for n, (file, boxes) in enumerate(zip(files, found, strict=True), 1):
    im = read(file)
    circles(im, json.loads(boxes)[0], file.name)
    k, left, top, face = place(im, *json.loads(boxes)); left += SHIFT.get(file.name, 0)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    a = np.asarray(im)[max(0, -top):][:H - max(0, top), max(0, -left):][:, :W - max(0, left)]
    a = np.pad(a, ((max(0, top), max(0, H - top - im.height)), (max(0, left), 0), (0, 0)), 'reflect')
    soft = np.asarray(Image.fromarray(a).filter(ImageFilter.GaussianBlur((320, 110))), float)
    sharp = smooth((x - left) / np.clip(face, 120, 420)) if left > 0 else np.ones((H, W))
    if im.height < H:
        sharp = sharp * smooth((y - top) / 160) * smooth((top + im.height - y) / 160)
    a = soft + (a - soft) * sharp[..., None]
    dark = dict.fromkeys(AREAS, .3)
    while True:
        shade = sum((dark[area] * AREAS[area][2]) ** 4 for area in AREAS) ** .25               # the strongest counts where areas meet, without a crease
        out = a * (1 - np.minimum(shade, .95))[..., None] + noise
        got = {area: contrast(out, box, white) for area, (box, white, _) in AREAS.items()}
        if min(got.values()) >= 4.7:
            break
        for area in AREAS:
            dark[area] += .02 * (got[area] < 4.7)
    Image.fromarray(np.clip(out, 0, 255).astype('uint8')).save(OUT / f'{n:02}.jpg', quality=90)
    print(f'{n:02}  scale {k:4.2f} at {left:4},{top:5} ', *(f' {area} {got[area]:4.1f} (-{dark[area]:.0%})' for area in AREAS), f' {file.name}')
(OUT / 'list.json').write_text(json.dumps([f'{n:02}' for n in range(1, len(files) + 1)]))
(FACES / 'list.json').write_text(json.dumps(cut))
