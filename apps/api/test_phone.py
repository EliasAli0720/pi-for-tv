"""Photos and videos from a phone, and words typed for the TV."""
import hashlib
import io
import os
import shutil
import subprocess
from collections import namedtuple

import pytest

import core
import media
import phone as module

JPEG = b'\xff\xd8\xff\xe0 a picture'
Usage = namedtuple('Usage', 'total used free')


@pytest.fixture
def card(monkeypatch):
    """The SD card, with 10 GB free."""
    card = {'free': 10e9}
    monkeypatch.setattr(shutil, 'disk_usage', lambda path: Usage(32e9, 0, card['free']))
    return card


@pytest.fixture
def root(tmp_path_factory, monkeypatch, card):
    """A media folder as deploy.sh makes it."""
    root = tmp_path_factory.mktemp('media')
    for folder in ('Photos/Phone', 'Family videos/Phone', 'Movies'):
        (root / folder).mkdir(parents=True)
    monkeypatch.setattr(media, 'ROOT', root)
    return root


def put(who, name, content=JPEG):
    return who.put('/api/phone/upload', params={'name': name}, content=content)


def files(root):
    """Everything below the media folder, hidden files too."""
    return sorted(str(p.relative_to(root)) for p in root.rglob('*') if p.is_file())


def test_photos_and_videos_go_to_their_folders(api, phone, root):
    assert put(phone, 'IMG_0001.JPG').json() == {'folder': 'Photos/Phone', 'name': 'IMG_0001.JPG'}
    assert put(phone, 'clip.mov', b'a film').json() == {'folder': 'Family videos/Phone', 'name': 'clip.mov'}      # stays a .mov
    assert put(api, '外婆 #1 & 50%?.png').status_code == 201                  # the TV itself may, and any name that is text
    assert files(root) == ['Family videos/Phone/clip.mov', 'Photos/Phone/IMG_0001.JPG', 'Photos/Phone/外婆 #1 & 50%?.png']
    assert (root / 'Photos/Phone/IMG_0001.JPG').read_bytes() == JPEG and (root / 'Family videos/Phone/clip.mov').read_bytes() == b'a film'
    assert (root / 'Photos/Phone/IMG_0001.JPG').stat().st_mode & 0o777 == 0o664      # the family can read and delete it
    assert phone.get('/api/state').json()['phone'] == {'free': 8_000_000_000}


def test_a_name_is_never_used_twice(phone, root):
    (root / 'Photos/Phone/a.jpg').write_bytes(b'was there before')
    assert [put(phone, 'a.jpg', b'new %d' % n).json()['name'] for n in (2, 3, 4)] == ['a 2.jpg', 'a 3.jpg', 'a 4.jpg']
    assert (root / 'Photos/Phone/a.jpg').read_bytes() == b'was there before' and (root / 'Photos/Phone/a 3.jpg').read_bytes() == b'new 3'


def test_files_cannot_leave_their_folders(phone, root):
    for name, kept in (('../../evil.jpg', 'evil.jpg'), ('../Movies/film.mp4', 'film.mp4'), ('..\\..\\back.jpg', 'back.jpg'), ('/etc/cron.d/root.jpg', 'root.jpg'), ('.hidden.jpg', 'hidden.jpg'),
                       ('...jpg.jpg', 'jpg.jpg'), ('a\0b\n.jpg', 'ab.jpg'), ('  . spaced.png ', 'spaced.png'), ('Photos/Phone/../../x.gif', 'x.gif')):
        assert put(phone, name).json()['name'] == kept, name
    assert all(f.startswith(('Photos/Phone/', 'Family videos/Phone/')) for f in files(root)) and len(files(root)) == 9
    assert not [p for p in root.parent.rglob('*') if p.name in ('evil.jpg', 'back.jpg', 'root.jpg') and p.parent.name != 'Phone']
    long = put(phone, '长' * 300 + '.jpeg').json()['name']
    assert len(long.encode()) <= 255 and long.endswith('长.jpeg') and (root / 'Photos/Phone' / long).exists()


def test_a_folder_that_leads_elsewhere_is_not_used(phone, root, tmp_path):
    (root / 'Photos/Phone').rmdir()
    (root / 'Photos/Phone').symlink_to(tmp_path)
    assert put(phone, 'a.jpg').status_code == 503 and not list(tmp_path.glob('*.jpg')) and phone.get('/api/state').json()['phone'] is None


def test_only_photos_and_videos(phone, root):
    for name in ('song.mp3', 'letter.pdf', 'run.sh', 'no type', '', '.jpg', '..', 'a.jpg/', 'picture.jpg.exe'):
        for answer in (put(phone, name), phone.get('/api/phone/upload', params={'name': name, 'size': 5})):
            assert answer.status_code == 415 and answer.json()['detail'] == 'The TV takes only photos and videos', name
    assert put(phone, 'empty.jpg', b'').status_code == 422
    assert files(root) == []


def test_large_files_and_a_full_card_are_refused(phone, root, card, monkeypatch):
    may = lambda size: phone.get('/api/phone/upload', params={'name': 'film.mp4', 'size': size})
    assert may(4_000_000_000).status_code == 200 and may(4_000_000_001).json()['detail'] == 'This file is too large. The TV takes up to 4 GB'
    assert may(4_000_000_001).status_code == 413 and may(-1).status_code == 422
    monkeypatch.setattr(module, 'LARGEST', 20)
    assert put(phone, 'film.mp4', bytes(21)).status_code == 413 and put(phone, 'film.mp4', bytes(20)).status_code == 201
    # 2 GB always stay free.
    card['free'] = 2e9 + 10
    assert may(11).status_code == 507 and may(11).json()['detail'] == 'The TV has no room left for this' and may(10).status_code == 200
    assert put(phone, 'b.jpg', bytes(11)).status_code == 507 and put(phone, 'b.jpg', bytes(10)).status_code == 201
    assert phone.get('/api/state').json()['phone'] == {'free': 10}
    assert files(root) == ['Family videos/Phone/film.mp4', 'Photos/Phone/b.jpg']      # and no pieces of the refused ones


def test_the_card_can_fill_while_a_file_comes(phone, root, monkeypatch):
    """Something else wrote to the card in the meantime: the rule is checked with every piece, not only at the start."""
    monkeypatch.setattr(shutil, 'disk_usage', lambda path: Usage(32e9, 0, 1e9 if list((root / 'Photos/Phone').glob('.*.part')) else 10e9))
    assert put(phone, 'c.jpg').status_code == 507 and files(root) == []


def test_without_the_folders_the_tv_says_so(api, phone, root):
    (root / 'Photos/Phone').rmdir()
    for answer in (put(phone, 'a.jpg'), phone.get('/api/phone/upload', params={'name': 'a.jpg', 'size': 5})):
        assert answer.status_code == 503 and answer.json()['detail'] == 'The TV is not ready for photos from phones'
    assert phone.get('/api/state').json()['phone'] is None
    (root / 'Photos/Phone').mkdir()
    (root / 'Photos/Phone').chmod(0o555)                                    # there, but not for the service
    assert put(phone, 'a.jpg').status_code == 503 and phone.get('/api/state').json()['phone'] is None
    (root / 'Photos/Phone').chmod(0o755)


def test_pieces_are_hidden_and_never_stay(api, phone, root, monkeypatch):
    seen = []
    keep = module.keep
    monkeypatch.setattr(module, 'keep', lambda part, *a: seen.append((part.name, media.look(part.parent, media.IMAGE)[1])) or keep(part, *a))
    assert put(phone, 'a.jpg').status_code == 201
    [(part, listed)] = seen
    assert part.startswith('.') and part.endswith('.part') and listed == []           # the TV does not show a file that is on its way
    monkeypatch.setattr(module, 'keep', lambda *a: 1 / 0)
    with pytest.raises(ZeroDivisionError):
        put(phone, 'b.jpg')
    assert files(root) == ['Photos/Phone/a.jpg']
    (root / 'Family videos/Phone/.0123.part').write_bytes(b'the Pi lost power here')
    api.run(module.setup)
    assert files(root) == ['Photos/Phone/a.jpg']


def test_only_phones_of_the_house_send_files(root, family_phone):
    assert put(family_phone, 'a.jpg').status_code == 403 and files(root) == []


def turned(tmp_path, orientation):
    """A HEIC as an iPhone makes it: in tiles of 512 pixels, lying on its side, with a note how to turn it. Red is in the top left corner of what lies there."""
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=1600x1200,drawbox=x=0:y=0:w=400:h=300:color=red:t=fill', '-frames:v', '1', '-y', tmp_path / 'flat.jpg'], check=True)
    exif = b'Exif\0\0MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0' + bytes([orientation]) + b'\0\0\0\0\0\0'
    flat = (tmp_path / 'flat.jpg').read_bytes()
    (tmp_path / 'turned.jpg').write_bytes(flat[:2] + b'\xff\xe1' + (len(exif) + 2).to_bytes(2) + exif + flat[2:])
    subprocess.run(['sips', '-s', 'format', 'heic', tmp_path / 'turned.jpg', '--out', tmp_path / 'turned.heic'], check=True, capture_output=True)
    return (tmp_path / 'turned.heic').read_bytes()


def look(path):
    """Width, height, and which corner is red."""
    size = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path], check=True, capture_output=True, text=True).stdout.strip()
    w, h = map(int, size.split(','))
    corners = {'top left': (60, 60), 'top right': (w - 60, 60), 'bottom left': (60, h - 60), 'bottom right': (w - 60, h - 60)}
    color = lambda x, y: subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'format=rgb24,crop=1:1:{x}:{y}', '-f', 'rawvideo', '-'], check=True, capture_output=True).stdout
    return w, h, [name for name, at in corners.items() if color(*at)[0] > 200]


@pytest.mark.skipif(not shutil.which('sips') or not shutil.which('ffmpeg'), reason='needs the HEIC writer of a Mac, and ffmpeg')
@pytest.mark.parametrize('orientation, shown', [(1, (1600, 1200, ['top left'])), (6, (1200, 1600, ['top right'])), (3, (1600, 1200, ['bottom right'])), (8, (1200, 1600, ['bottom left']))])
def test_an_iphone_picture_becomes_a_whole_upright_jpeg(phone, root, tmp_path, orientation, shown):
    """ffmpeg alone would make a JPEG of one tile, 512 pixels wide, lying on its side."""
    assert put(phone, 'IMG_2.heic', turned(tmp_path, orientation)).json() == {'folder': 'Photos/Phone', 'name': 'IMG_2.jpg'}
    assert files(root) == ['Photos/Phone/IMG_2.jpg'] and look(root / 'Photos/Phone/IMG_2.jpg') == shown


def test_a_heic_stays_as_it_is_when_it_cannot_become_a_jpeg(phone, root, monkeypatch, tmp_path):
    assert put(phone, 'broken.heic', b'not a picture at all').json()['name'] == 'broken.heic'
    assert put(phone, 'half.heic', b'\0\0\0\x18ftypheic ispe mdat and nothing ffmpeg can read').json()['name'] == 'half.heic'
    monkeypatch.setenv('PATH', str(tmp_path))                               # a Pi without ffmpeg
    assert put(phone, 'IMG_3.HEIC', b'\0\0\0\x18ftypheic ispe mdat').json()['name'] == 'IMG_3.HEIC'
    assert files(root) == ['Photos/Phone/IMG_3.HEIC', 'Photos/Phone/broken.heic', 'Photos/Phone/half.heic']


def test_words_reach_the_tv_and_are_kept_nowhere(api, phone, family_phone, caplog):
    say = lambda who, **words: who.post('/api/phone/type', json=words)
    assert say(phone, text='peppa pig').json() == {'reached': False}        # no TV is listening
    with api.websocket_connect('ws://localhost/api/events') as tv, phone.websocket_connect('ws://192.168.1.5:8000/api/events') as other:
        tv.receive_json(); other.receive_json()
        assert say(phone, text='a secret word', enter=True).json() == {'reached': True}
        while 'typed' not in (m := tv.receive_json()): pass
        assert m == {'typed': {'text': 'a secret word', 'enter': True}}
        assert say(phone, text='', enter=True).json() == {'reached': True} and say(api, text='from the TV itself').status_code == 200
        api.post('/api/focus/tasks', json={'title': 'x'})
        while 'focus' not in (m := other.receive_json()) or not m['focus']['tasks']: pass      # a phone gets the state, and never what another phone types
        assert set(m) == {'focus', 'voice', 'weather', 'agenda', 'phone', 'tvtime'}
    assert say(phone, text='x' * 200).status_code == 200 and say(phone, text='x' * 201).status_code == 422 and say(phone, enter=True).status_code == 422
    assert say(family_phone, text='x').status_code == 403
    kept = api.run(lambda: '\n'.join(core.db.iterdump())) + caplog.text + ''.join(p.read_text(errors='ignore') for p in core.DATA.rglob('*') if p.is_file())
    assert 'a secret word' not in kept and 'peppa' not in kept


def test_a_picture_for_a_contact_is_no_photo(api, phone, root):
    image = pytest.importorskip('PIL.Image')
    (root / 'Contacts').mkdir()
    def picture(size):
        out = io.BytesIO(); image.new('RGB', size, '#28a').save(out, 'PNG'); return out.getvalue()
    send = lambda name, content: phone.put('/api/phone/upload', params={'name': name, 'contact': True}, content=content)
    assert phone.get('/api/phone/upload', params={'name': 'Grandma.png', 'size': 9, 'contact': True}).status_code == 200
    assert send('Grandma.png', picture((900, 1600))).json() == {'folder': 'Contacts', 'name': 'Grandma.png'}
    os.utime(root / 'Contacts/Grandma.png', (1, 1))
    assert send('Portrait.png', picture((1254, 1254))).status_code == 201
    assert send('film.mov', b'x').status_code == 415 and send('broken.jpg', JPEG).status_code == 201
    assert not list((root / 'Photos').rglob('*.png')) and media.count(root / 'Photos', media.IMAGE) == 0
    assert api.get('/api/media/file', params={'path': 'Contacts/Grandma.png'}).status_code == 404      # no category, so no photo of the family's

    newest, oldest = api.get('/api/voice/contacts').json()                                            # the newest first, and not the broken one
    assert newest == hashlib.sha256(b'Portrait.png').hexdigest()[:8] + '-0'
    assert phone.get('/api/voice/contacts').status_code == 403                                        # only the TV chooses
    assert api.put('/api/voice/picture', json={'person': "Mom's side", 'picture': oldest}).status_code == 200
    assert next(p for p in api.state()['voice']['people'] if p['name'] == "Mom's side")['picture'] == f'faces/{oldest}'
    shown = api.get(f'/img/faces/{oldest}.jpg')
    assert image.open(io.BytesIO(shown.content)).size == (440, 440) and shown.headers['cross-origin-resource-policy'] == 'same-origin'
    assert phone.get(f'/img/faces/{oldest}.jpg').status_code in (401, 403)
    (root / 'Contacts/Grandma.png').unlink()
    assert api.get('/api/voice/contacts').json() == [newest] and api.get(f'/img/faces/{oldest}.jpg').status_code == 200      # a circle still uses it
    assert api.get('/img/faces/00000000-0.jpg').status_code == 404 and api.get('/img/faces/..%2f..%2fhomecore.db').status_code == 404


def test_without_the_folder_for_contacts_nothing_is_taken(api, phone, root):
    assert phone.put('/api/phone/upload', params={'name': 'a.png', 'contact': True}, content=JPEG).status_code == 503
    assert api.get('/api/voice/contacts').json() == [] and not files(root)
