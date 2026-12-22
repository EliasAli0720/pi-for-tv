import asyncio
import os
import shutil
import subprocess
from urllib.parse import quote

import pytest

import core
import media


@pytest.fixture
def root(tmp_path_factory, monkeypatch):
    """A media folder with files whose content is their own name, and a secret next to it."""
    home = tmp_path_factory.mktemp('home')
    for name in ('media/Movies/Heat.mp4', 'media/Movies/Part 10.mkv', 'media/Movies/part 2.MP4', 'media/Movies/.hidden.mp4', 'media/Movies/Heat.srt',
                 'media/Music/Album/10 Last.mp3', 'media/Music/Album/2 Second.flac', 'media/Music/Album/cover.jpg', 'media/Music/.Trash/x.mp3',
                 'media/Photos/2024/Rome #1 & 50%?.jpg', 'media/Photos/2024/外婆.png', 'media/Photos/one.JPG', 'secret/secret.mp4'):
        f = home / name
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(f.name.encode())
    monkeypatch.setattr(media, 'ROOT', home / 'media')
    monkeypatch.setattr(media, 'items', {})
    return home / 'media'


@pytest.fixture
def api(root, api):
    api.run(media.scan)
    api.list = lambda path: api.get('/api/media/list', params={'path': path})
    api.file = lambda path, **k: api.get('/api/media/file', params={'path': path}, **k)
    api.save = lambda path, at, of: api.put('/api/media/position', json={'path': path, 'position_s': at, 'duration_s': of})
    return api


def test_items_are_counted_with_subfolders(api, root):
    assert api.state()['media'] == {'folder': str(root), 'items': {'Movies': 3, 'Music': 2, 'Photos': 3, 'Family videos': None}, 'recent': []}
    (root / 'Family videos').mkdir(); (root / 'Movies/Heat.mp4').unlink()
    api.run(media.scan)
    assert api.state()['media']['items'] == {'Movies': 2, 'Music': 2, 'Photos': 3, 'Family videos': 0}


def test_not_counted_yet_is_not_missing(root):
    assert media.state() == {'folder': str(root), 'items': {}, 'recent': []}


def test_missing_folder(api, root, monkeypatch):
    monkeypatch.setattr(media, 'ROOT', root / 'nope')
    api.run(media.scan)
    assert api.state()['media'] is None and api.list('Movies').status_code == 404


def test_counting_does_not_block(api, monkeypatch):
    async def ticks_while_counting():
        done = asyncio.create_task(media.scan())
        n = 0
        while not done.done():
            await asyncio.sleep(.01); n += 1
        return n
    count_all = media.count_all
    monkeypatch.setattr(media, 'count_all', lambda: (__import__('time').sleep(.3), count_all())[1])
    assert api.run(ticks_while_counting) > 10


def test_lists_are_sorted_like_people_do(api, root):
    names = lambda path: [f['name'] for f in api.list(path).json()['files']]
    assert names('Movies') == ['Heat.mp4', 'part 2.MP4', 'Part 10.mkv']
    assert names('Music/Album') == ['2 Second.flac', '10 Last.mp3']
    assert api.list('Music').json() == {'folder': f'{root}/Music', 'folders': [{'name': 'Album', 'items': 2}], 'files': []}
    assert api.list('Photos').json() == {'folder': f'{root}/Photos', 'folders': [{'name': '2024', 'items': 2}], 'files': [{'name': 'one.JPG'}]}
    assert api.list('Family videos').status_code == 404


def test_names_that_are_not_text_are_left_out():
    # An old USB stick can hold names in another encoding. macOS refuses to create one, so this checks the rule itself.
    assert not media.usable(os.fsdecode(b'\xcd\xe2\xc6\xc5.mp4')) and media.usable('外婆.mp4')


def test_files_are_sent_whole_or_in_parts(api):
    r = api.file('Movies/Heat.mp4')
    assert (r.status_code, r.text, r.headers['content-type'], r.headers['accept-ranges']) == (200, 'Heat.mp4', 'video/mp4', 'bytes')
    assert r.headers['cross-origin-resource-policy'] == 'same-origin'
    r = api.file('Movies/Heat.mp4', headers={'range': 'bytes=2-4'})
    assert (r.status_code, r.text, r.headers['content-range']) == (206, 'at.', 'bytes 2-4/8')
    assert api.file('Movies/Heat.mp4', headers={'range': 'bytes=5-'}).text == 'mp4'
    assert api.file('Movies/Heat.mp4', headers={'range': 'bytes=99-'}).status_code == 416
    for path in ('Photos/2024/Rome #1 & 50%?.jpg', 'Photos/2024/外婆.png'):
        assert api.file(path).text == path.split('/')[-1]


def test_only_media_files_are_sent(api, root):
    for path in ('Movies/Heat.srt', 'Movies/.hidden.mp4', 'Music/Album/cover.jpg', 'Music/.Trash/x.mp3', 'Movies', 'Movies/', 'Movies/Nope.mp4', ''):
        assert api.file(path).status_code == 404, path
    (root / 'Photos/folder.jpg').mkdir()
    assert api.file('Photos/folder.jpg').status_code == 404


OUTSIDE = ['../secret/secret.mp4', 'Movies/../../secret/secret.mp4', 'Movies/../Music/Album/10 Last.mp3', './Movies/Heat.mp4', 'Movies/./Heat.mp4', 'Movies//Heat.mp4',
           '..', '.', '/', 'Movies/..', '/etc/passwd', '//etc/passwd', 'Movies//etc/passwd', '..\\secret\\secret.mp4', 'Movies/..\\..\\secret\\secret.mp4',
           'Movies/Heat.mp4\0', 'Movies/\0/../Heat.mp4', '\0', 'Movies/%2e%2e/%2e%2e/secret/secret.mp4', 'Movies/' + 'x' * 5000 + '.mp4', 'Movies/Heat.mp4/', 'Movies/Heat.mp4/..']


@pytest.mark.parametrize('path', OUTSIDE)
def test_paths_cannot_leave_the_folder(api, root, path):
    once, twice = quote(path, safe=''), quote(quote(path, safe=''), safe='')
    dots = once.replace('.', '%2e')
    for sent in (once, twice, dots, dots.replace('%2e', '%252e'), once.replace('%2F', '/'), dots.replace('%2F', '%c0%af'), once.replace('.', '%uff0e')):
        for what in ('file', 'list'):
            r = api.get(f'/api/media/{what}?path={sent}')
            assert r.status_code == 404 and 'secret' not in r.text, (what, sent)
    assert api.save(path, 60, 100).status_code == 404


def test_symlinks_are_refused(api, root):
    secret = root.parent / 'secret'
    (root / 'Movies/link.mp4').symlink_to(secret / 'secret.mp4')
    (root / 'Movies/folder').symlink_to(secret)
    (root / 'Movies/inside.mp4').symlink_to(root / 'Movies/Heat.mp4')
    (root / 'Movies/loop').symlink_to(root / 'Movies')
    (root / 'Family videos').symlink_to(secret)
    for path in ('Movies/link.mp4', 'Movies/folder/secret.mp4', 'Movies/inside.mp4', 'Movies/loop/Heat.mp4', 'Family videos/secret.mp4'):
        assert api.file(path).status_code == 404, path
    assert api.list('Movies/folder').status_code == api.list('Family videos').status_code == 404
    assert [f['name'] for f in api.list('Movies').json()['files']] == ['Heat.mp4', 'part 2.MP4', 'Part 10.mkv'] and api.list('Movies').json()['folders'] == []
    api.run(media.scan)
    assert api.state()['media']['items'] == {'Movies': 3, 'Music': 2, 'Photos': 3, 'Family videos': None}


def test_root_itself_may_be_a_symlink(api, root, monkeypatch):
    (root.parent / 'disk').symlink_to(root)
    monkeypatch.setattr(media, 'ROOT', root.parent / 'disk')
    assert api.file('Movies/Heat.mp4').text == 'Heat.mp4' and len(api.list('Movies').json()['files']) == 3


@pytest.mark.skipif(os.geteuid() == 0, reason='root may read everything')
def test_files_without_permission_say_so(api, root):
    (root / 'Movies/Heat.mp4').chmod(0); (root / 'Music/Album').chmod(0)
    r, folder = api.file('Movies/Heat.mp4'), api.list('Music/Album')
    (root / 'Music/Album').chmod(0o755)
    assert (r.status_code, r.json()['detail']) == (403, 'HomeCore may not read this file')
    assert (folder.status_code, folder.json()['detail']) == (403, 'HomeCore may not read this folder')


def test_position_is_remembered_until_the_video_is_watched(api):
    heat = lambda: api.list('Movies').json()['files'][0]
    assert heat() == {'name': 'Heat.mp4'}
    api.save('Movies/Heat.mp4', 5, 6000); assert heat() == {'name': 'Heat.mp4'}
    assert api.save('Movies/Heat.mp4', 600, 6000).status_code == 204
    assert heat() == {'name': 'Heat.mp4', 'position_s': 600, 'left_s': 5400}
    api.save('Movies/Heat.mp4', 3, 6000); assert heat()['position_s'] == 600                  # opened by mistake
    api.run(core.open_db, core.DATA / 'homecore.db', []); assert heat()['position_s'] == 600    # restart
    api.save('Movies/Heat.mp4', 5750, 6000); assert heat() == {'name': 'Heat.mp4', 'watched': True}
    api.save('Movies/Heat.mp4', 900, 6000); assert heat()['left_s'] == 5100                    # watched again
    api.save('Movies/part 2.MP4', 8, 8); assert api.list('Movies').json()['files'][1]['watched']    # a very short clip


def test_wrong_positions_are_refused(api):
    for at, of in ((-1, 100), (5, 0), (5, 1e9)):
        assert api.save('Movies/Heat.mp4', at, of).status_code == 422
    assert api.save('Movies/Nope.mp4', 50, 100).status_code == 404


def test_phones_do_not_get_the_files(api, phone, family_phone):
    for p in (phone, family_phone):
        assert p.get('/api/media/file?path=Movies/Heat.mp4').status_code == 403 and 'media' not in p.get('/api/state').json()


def test_reading_stops_when_the_tv_leaves(api, root):
    (root / 'Movies/Long.mp4').write_bytes(bytes(20 * 2 ** 20))
    sent = []

    async def jump():
        async def receive():
            if len(sent) < 4:
                await asyncio.sleep(60)
            return {'type': 'http.disconnect'}

        async def send(message):
            sent.append(message)
        response = await media.get_file('Movies/Long.mp4')
        await response({'type': 'http', 'method': 'GET', 'headers': []}, receive, send)
    api.run(jump)
    assert len(sent) == 4


def test_a_search_finds_names_in_all_folders(api, root):
    found = lambda q: [(f['path'], f['folder']) for f in api.get('/api/media/search', params={'q': q}).json()]
    assert found('heat') == [('Movies/Heat.mp4', False)]
    assert found('PART') == [('Movies/part 2.MP4', False), ('Movies/Part 10.mkv', False)]             # in the order of the list
    assert found('10  part') == [('Movies/Part 10.mkv', False)]                                         # all the words, in any order
    assert found('album') == [('Music/Album', True)] and found('second') == [('Music/Album/2 Second.flac', False)]
    assert found('20') == [('Photos/2024', True)] and found('外婆') == [('Photos/2024/外婆.png', False)]
    assert found('rome 50%') == [('Photos/2024/Rome #1 & 50%?.jpg', False)]
    assert found('a') == found(' h ') == found('') == []                                                # too short
    for nothing in ('mp4', 'hidden', 'trash', 'cover', 'srt', 'secret', 'movies', 'heat part'):         # not the ending, nothing hidden, only media, not the four folders themselves
        assert found(nothing) == [], nothing
    for path in api.get('/api/media/search', params={'q': 'ea'}).json():                                # each one opens with /list or /file
        assert (api.list if path['folder'] else api.file)(path['path']).status_code == 200


def test_a_search_ignores_capitals_and_accents(api, root):
    for name in ('Amélie.mp4', 'Ame\u0301lie 2.mp4', 'ÉTÉ.mkv'):      # the second one as macOS writes it: e and the accent apart
        (root / 'Movies' / name).write_bytes(b'')
    found = lambda q: sorted(media.plain(f['path']) for f in api.get('/api/media/search', params={'q': q}).json())
    assert found('amelie') == found('AMÉLIE') == found('ame\u0301lie') == ['movies/amelie 2.mp4', 'movies/amelie.mp4'] and found('ete') == ['movies/ete.mkv']


def test_a_search_ends_after_20_results_or_too_many_names(api, root, monkeypatch):
    found = lambda q: [f['path'] for f in api.get('/api/media/search', params={'q': q}).json()]
    (root / 'Family videos/2025').mkdir(parents=True)
    for n in range(1, 31):
        (root / f'Family videos/2025/Clip {n}.mp4').write_bytes(b'')
    (root / 'Family videos/Clip 0.mov').write_bytes(b'')
    assert found('clip') == ['Family videos/Clip 0.mov'] + [f'Family videos/2025/Clip {n}.mp4' for n in range(1, 20)]      # the upper folder first
    assert found('one') == ['Photos/one.JPG']
    monkeypatch.setattr(media, 'WALK', 5)                   # Heat, part 2, Part 10, Album, 2024, and no further
    assert found('one') == found('second') == found('clip') == [] and found('part') == ['Movies/part 2.MP4', 'Movies/Part 10.mkv'] and found('2024') == ['Photos/2024']


def test_a_search_stays_inside_and_away_from_phones(api, root, phone, family_phone):
    (root / 'Movies/secret link.mp4').symlink_to(root.parent / 'secret/secret.mp4')
    (root / 'Movies/secret folder').symlink_to(root.parent / 'secret')
    (root / 'Family videos').symlink_to(root.parent / 'secret')
    for q in ('secret', '..', '../secret', '/etc', 'se\0cret'):
        assert api.get('/api/media/search', params={'q': q}).json() == [], q
    assert api.get('/api/media/search').status_code == 422
    for p in (phone, family_phone):
        assert p.get('/api/media/search?q=heat').status_code == 403


def test_a_search_does_not_block(api, monkeypatch):
    async def ticks_while_searching():
        done = asyncio.create_task(media.get_search('heat'))
        n = 0
        while not done.done():
            await asyncio.sleep(.01); n += 1
        return n, done.result()
    search = media.search
    monkeypatch.setattr(media, 'search', lambda words: (__import__('time').sleep(.3), search(words))[1])
    n, found = api.run(ticks_while_searching)
    assert n > 10 and found == [{'path': 'Movies/Heat.mp4', 'folder': False}]


def test_videos_to_go_on_with(api, root):
    assert api.state()['media']['recent'] == []
    api.save('Movies/Heat.mp4', 600, 6000); api.wait(1); api.save('Movies/part 2.MP4', 50, 1000)
    assert [(r['path'], r['position_s'], r['duration_s']) for r in api.state()['media']['recent']] == [('Movies/part 2.MP4', 50, 1000), ('Movies/Heat.mp4', 600, 6000)]
    api.save('Movies/part 2.MP4', 990, 1000); assert [r['path'] for r in api.state()['media']['recent']] == ['Movies/Heat.mp4']      # watched
    (root / 'Movies/Heat.mp4').unlink(); assert api.state()['media']['recent'] == []


def test_positions_from_before_their_time_was_kept(api):
    api.save('Movies/Heat.mp4', 600, 6000)
    core.db.execute('ALTER TABLE video_positions DROP COLUMN at')
    api.run(media.setup); api.run(media.setup)
    assert api.list('Movies').json()['files'][0]['position_s'] == 600 and api.state()['media']['recent'] == []


def test_covers(api, root, tmp_path):
    get = lambda path: api.get('/api/media/cover', params={'path': path})
    assert get('Movies/Heat.mp4').status_code == 404 and get('Music/Album/2 Second.flac').status_code == 404 and get('../secret/secret.mp4').status_code == 404      # its content is no film
    if not shutil.which('ffmpeg'):
        pytest.skip('needs ffmpeg')
    made = root / 'Movies/Short one.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=5:duration=3', '-pix_fmt', 'yuv420p', made], check=True)
    r = get('Movies/Short one.mp4')
    assert r.status_code == 200 and r.content[:3] == b'\xff\xd8\xff' and r.headers['cross-origin-resource-policy'] == 'same-origin'
    assert len(list((core.DATA / 'covers').glob('*.part'))) == 0
    (root / 'Movies/Short one.jpg').write_bytes(b'a poster'); assert get('Movies/Short one.mp4').content == b'a poster'
    playlist = root / 'Movies/list.ts'; playlist.write_text(f'#EXTM3U\n#EXTINF:1,\n{made}\n'); assert get('Movies/list.ts').status_code == 404                    # a file that points to another one gets nothing
