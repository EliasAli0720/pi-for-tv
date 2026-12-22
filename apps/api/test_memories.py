import os
from datetime import datetime

import pytest

import core
import media
import memories

TODAY = datetime(2026, 12, 15, 12)              # the clock of the tests, see conftest.py


def photo(root, path, taken=datetime(2020, 5, 1, 9), content=None):
    """A file whose time is the day the photo was taken, like a camera without its own note in the file."""
    f = root / path
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_bytes(content or f.name.encode())
    os.utime(f, (taken.timestamp(),) * 2)
    return f


@pytest.fixture
def root(tmp_path_factory, monkeypatch):
    """A media folder with photos the TV can show, others it cannot, and things that are no photos of the family."""
    home = tmp_path_factory.mktemp('home') / 'media'
    for path in ('Photos/one.jpg', 'Photos/2024/Rome #1 & 50%.JPEG', 'Photos/2024/外婆.png', 'Photos/2024/deep/er/x.webp', 'Photos/move.gif', 'Photos/new.avif',
                 'Photos/phone.heic', 'Photos/scan.tiff', 'Photos/old.bmp', 'Photos/notes.txt', 'Photos/.hidden.jpg', 'Photos/.Trash/gone.jpg',
                 'Movies/poster.jpg', 'Music/Album/cover.jpg', 'secret.jpg'):
        photo(home, path)
    (home / 'Photos/link.jpg').symlink_to(home / 'secret.jpg')
    monkeypatch.setattr(media, 'ROOT', home)
    monkeypatch.setattr(memories, 'found', {'new': None, 'on_this_day': None})
    monkeypatch.delattr(memories, 'run')
    return home


@pytest.fixture
def api(root, api):
    api.look = lambda: api.run(memories.scan)
    api.memories = lambda: api.state()['memories']
    api.look()
    return api


SHOWN = ['Photos/2024/Rome #1 & 50%.JPEG', 'Photos/2024/deep/er/x.webp', 'Photos/2024/外婆.png', 'Photos/move.gif', 'Photos/new.avif', 'Photos/one.jpg']


def test_random_photos_are_ones_the_tv_can_show(api):
    assert sorted(api.get('/api/memories/random').json()) == SHOWN
    for path in SHOWN:
        assert api.get('/api/media/file', params={'path': path}).status_code == 200
    two = api.get('/api/memories/random', params={'n': 2}).json()
    assert len(set(two)) == 2 and set(two) < set(SHOWN)
    assert {tuple(api.get('/api/memories/random').json()) for _ in range(12)} != {tuple(SHOWN)}       # in no order
    assert api.get('/api/memories/random', params={'n': 0}).status_code == 422 and api.get('/api/memories/random', params={'n': 201}).status_code == 422


def test_photos_that_were_always_here_are_no_news(api, root):
    assert api.memories() == {'new': None, 'on_this_day': None} and api.get('/api/memories/new').json() == []
    api.wait(60)
    photo(root, 'Photos/Saturday/b.jpg'); photo(root, 'Photos/Saturday/a.jpg'); photo(root, 'Photos/Saturday/raw.heic')
    api.look()
    first = core.now()
    api.wait(24 * 60)
    photo(root, 'Photos/c.png')
    api.look(); api.look()
    assert api.memories()['new'] == {'count': 3, 'since': first, 'paths': ['Photos/c.png', 'Photos/Saturday/a.jpg', 'Photos/Saturday/b.jpg']}      # since the first of them, the newest picture first
    assert api.get('/api/memories/new').json() == ['Photos/Saturday/a.jpg', 'Photos/Saturday/b.jpg', 'Photos/c.png']
    assert api.put('/api/memories/seen').json() == api.memories() == {'new': None, 'on_this_day': None}
    assert api.get('/api/memories/new').json() == [] and len(api.get('/api/memories/random').json()) == 9
    api.wait(1)
    photo(root, 'Photos/d.jpg')
    api.look()
    assert api.memories()['new'] == {'count': 1, 'since': core.now(), 'paths': ['Photos/d.jpg']}


def test_this_day_in_the_year_with_the_most_photos(api, root):
    day = lambda year, hour=9: datetime(year, 12, 15, hour)
    photo(root, 'Photos/now/a.jpg', day(2026)); photo(root, 'Photos/now/b.jpg', day(2026)); photo(root, 'Photos/now/c.jpg', day(2026)); photo(root, 'Photos/now/d.jpg', day(2026))
    photo(root, 'Photos/2021/z.jpg', day(2021)); photo(root, 'Photos/other/day.jpg', datetime(2023, 12, 14, 23)); photo(root, 'Photos/other/month.jpg', datetime(2023, 11, 15))
    api.look()
    assert api.memories()['on_this_day'] == {'years': 5, 'count': 1, 'paths': ['Photos/2021/z.jpg']}        # this year is no memory yet
    for name in ('b', 'a', 'c'):
        photo(root, f'Photos/2023/{name}.jpg', day(2023, 23))
    photo(root, 'Photos/2019/x.jpg', day(2019, 0)); photo(root, 'Photos/2019/y.jpg', day(2019)); photo(root, 'Photos/2019/z.jpg', day(2019))
    api.look()
    assert api.memories()['on_this_day'] == {'years': 3, 'count': 3, 'paths': ['Photos/2023/a.jpg', 'Photos/2023/b.jpg', 'Photos/2023/c.jpg']}     # as many as 2019: the closer year
    photo(root, 'Photos/2019/more.jpg', day(2019))
    api.look()
    assert (api.memories()['on_this_day']['years'], api.memories()['on_this_day']['count']) == (7, 4)
    api.wait(24 * 60)                                               # the next day has no memories
    api.look()
    assert api.memories()['on_this_day'] is None


def test_at_most_sixty_photos_of_a_day_are_named(api, root):
    for n in range(70):
        photo(root, f'Photos/party/{n:02}.jpg', datetime(2022, 12, 15, 18))
    api.look()
    day = api.memories()['on_this_day']
    assert (day['years'], day['count'], day['paths']) == (4, 70, [f'Photos/party/{n:02}.jpg' for n in range(60)])


def test_every_file_is_opened_once(api, root, monkeypatch):
    opened = []
    monkeypatch.setattr(memories, 'taken', lambda place, mtime: (opened.append(place.name), '2020-05-01')[1])
    api.look()
    assert opened == []                                             # the look of the fixture knew them all
    photo(root, 'Photos/fresh.jpg')
    api.look(); api.look()
    assert opened == ['fresh.jpg']
    photo(root, 'Photos/fresh.jpg', content=b'edited on the Mac'); photo(root, 'Photos/one.jpg', datetime(2020, 5, 2))
    api.look(); api.look()
    assert sorted(opened[1:]) == ['fresh.jpg', 'one.jpg']
    assert api.memories()['new'] is None                            # a changed photo is not a new one


def test_removed_photos_go_and_a_missing_folder_changes_nothing(api, root):
    (root / 'Photos/one.jpg').unlink()
    api.look()
    assert sorted(api.get('/api/memories/random').json()) == SHOWN[:-1]
    (root / 'Photos').rename(root / 'away')                         # the disk is not there for a moment
    api.wait(60); api.look()
    assert sorted(api.get('/api/memories/random').json()) == SHOWN[:-1]
    (root / 'away').rename(root / 'Photos')
    api.wait(60); api.look()
    assert api.memories()['new'] is None and sorted(api.get('/api/memories/random').json()) == SHOWN[:-1]


def test_looking_never_writes_into_the_media_folder(api, root):
    files = lambda: sorted((str(p), p.lstat().st_mtime_ns, p.lstat().st_size) for p in root.rglob('*'))
    before = files()
    api.wait(60); api.look(); api.put('/api/memories/seen'); api.get('/api/memories/random')
    assert files() == before


def test_the_day_comes_from_the_camera_if_it_wrote_one(root):
    Image = pytest.importorskip('PIL.Image')

    def shot(path, note):
        f = root / path
        exif = Image.Exif()
        if note:
            exif.get_ifd(0x8769)[0x9003] = note
        Image.new('RGB', (8, 8)).save(f, exif=exif)
        os.utime(f, (datetime(2026, 3, 3, 9).timestamp(),) * 2)     # the day it was copied
        return memories.taken(f, f.stat().st_mtime)
    assert shot('Photos/camera.jpg', '2019:12:15 18:30:00') == '2019-12-15'
    assert shot('Photos/plain.jpg', None) == shot('Photos/unset.jpg', '0000:00:00 00:00:00') == shot('Photos/drawing.png', None) == '2026-03-03'
    assert memories.taken(root / 'Photos/one.jpg', datetime(2020, 5, 1, 9).timestamp()) == '2020-05-01'    # not a picture at all


def test_without_pillow_the_day_of_the_file_counts(root, monkeypatch):
    monkeypatch.setattr(memories, 'Image', None)
    assert memories.taken(root / 'Photos/one.jpg', datetime(2020, 5, 1, 9).timestamp()) == '2020-05-01'
