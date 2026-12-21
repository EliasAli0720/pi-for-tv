"""WeChat voice messages through Tencent's official channel for bots (iLink), the one behind "ClawBot".
Protocol: https://github.com/Tencent/openclaw-weixin/blob/main/docs/protocol.md

Everything here waits for the network: call it from a thread. An account is a dict: token, base, user, cursor, context.
Limits set by Tencent: one WeChat account per sign-in, and answers only reach someone who wrote here in the last 24 hours.

As a command line tool:  python3 wechat.py ACCOUNT.json login | listen | send SOUND
"""
import base64
import hashlib
import json
import secrets
import socket
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request

SIGN_IN, FILES = 'https://ilinkai.weixin.qq.com', 'https://novac2c.cdn.weixin.qq.com/c2c'
TRUSTED = ('.weixin.qq.com', '.wechat.com')      # the answers name other servers, the sign-in goes nowhere else
PROTOCOL = '2.4.10'                              # the version of Tencent's client this was written after
LARGEST = 20_000_000
USER, VOICE, FILE = 1, 3, 4
OPUS = b'#!OPUS_RAW_V1'                          # sound since November 2026, https://github.com/Tencent/openclaw-weixin/issues/404
SILK = b'#!SILK_V3'                              # sound from older phones
SILK_BOX = '/run/homecore-silk/box'              # plays it, see system/silk.sh
web = urllib.request.build_opener(urllib.request.ProxyHandler({}))      # WeChat never goes through the proxy


class SignedOut(Exception):
    """WeChat ended the connection, the QR code has to be scanned again."""


class Closed(Exception):
    """WeChat takes nothing more until this person writes again."""


def trusted(url):
    parts = urllib.parse.urlsplit(url)
    if parts.scheme != 'https' or not (parts.hostname or '').endswith(TRUSTED):
        raise ValueError('WeChat named a server that is not its own')
    return url


def call(url, body=None, token=None, timeout=20):
    """Sends JSON, or asks with GET if there is no body."""
    numbers = [int(n) for n in PROTOCOL.split('.')]
    headers = {'iLink-App-Id': 'bot', 'iLink-App-ClientVersion': str(numbers[0] << 16 | numbers[1] << 8 | numbers[2])}
    if body is not None:
        headers |= {'Content-Type': 'application/json', 'AuthorizationType': 'ilink_bot_token',
                    'X-WECHAT-UIN': base64.b64encode(str(secrets.randbits(32)).encode()).decode()}
    if token:
        headers['Authorization'] = f'Bearer {token}'
        body = body | {'base_info': {'channel_version': f'{PROTOCOL} homecore', 'bot_agent': 'HomeCore/1.0'}}
    request = urllib.request.Request(trusted(url), None if body is None else json.dumps(body).encode(), headers)
    with web.open(request, timeout=timeout) as answer:
        result = json.loads(answer.read(LARGEST))
    if -14 in (result.get('ret'), result.get('errcode')):
        raise SignedOut
    return result


# Signing in: show the code, then ask for the status until it is "confirmed".
def code():
    """The key to ask with, and the text of the QR code."""
    answer = call(f'{SIGN_IN}/ilink/bot/get_bot_qrcode?bot_type=3', {'local_token_list': []})
    return answer['qrcode'], answer['qrcode_img_content']


def status(key, pin=None, base=SIGN_IN):
    """Waits up to 35 seconds for something to happen."""
    ask = urllib.parse.urlencode({'qrcode': key} | ({'verify_code': pin} if pin else {}))
    try:
        return call(f'{base}/ilink/bot/get_qrcode_status?{ask}', timeout=40)
    except OSError:
        return {'status': 'wait'}


def account(answer):
    return {'token': answer['bot_token'], 'base': trusted(answer.get('baseurl') or SIGN_IN), 'user': answer.get('ilink_user_id'), 'cursor': '', 'context': None}


# Messages
def started(a):
    call(f'{a["base"]}/ilink/bot/msg/notifystart', {}, a['token'])


def updates(a):
    """Waits up to 35 seconds. The messages that came in, and where to go on next time."""
    try:
        answer = call(f'{a["base"]}/ilink/bot/getupdates', {'get_updates_buf': a['cursor']}, a['token'], timeout=45)
    except TimeoutError:
        return [], a['cursor']
    if answer.get('ret') or answer.get('errcode'):
        raise OSError(f'WeChat answered {answer.get("ret")} {answer.get("errcode")}')
    return answer.get('msgs') or [], answer.get('get_updates_buf') or a['cursor']


def cipher(key):
    from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    return Cipher(algorithms.AES(key), modes.ECB())


def voices(message):
    """The voice messages in one message, as (what to fetch, seconds)."""
    return [(i['voice_item']['media'], (i['voice_item'].get('playtime') or 0) / 1000) for i in message.get('item_list') or []
            if i.get('type') == VOICE and (i.get('voice_item') or {}).get('media')]


def fetch(media):
    """The sound as Ogg, which the TV plays."""
    key = base64.b64decode(media['aes_key'])
    if len(key) == 32:                           # written as text
        key = bytes.fromhex(key.decode())
    url = media.get('full_url') or f'{FILES}/download?' + urllib.parse.urlencode({'encrypted_query_param': media['encrypt_query_param']})
    with web.open(trusted(url), timeout=60) as answer:
        locked = answer.read(LARGEST)
    d = cipher(key).decryptor()
    sound = d.update(locked) + d.finalize()
    if not sound or not 1 <= sound[-1] <= 16 or sound[-sound[-1]:] != sound[-1:] * sound[-1]:
        raise ValueError('The sound from WeChat is damaged')
    return playable(sound[:-sound[-1]])


def playable(sound):
    if sound.startswith(OPUS):
        return ogg(sound)
    if SILK in sound[:10]:
        with socket.socket(socket.AF_UNIX) as box:
            box.settimeout(60)
            box.connect(SILK_BOX)
            box.sendall(sound)
            box.shutdown(socket.SHUT_WR)
            samples = b''.join(iter(lambda: box.recv(65536), b''))
        return subprocess.run(['ffmpeg', '-v', 'error', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg', 'pipe:1'],
                              input=samples, capture_output=True, check=True, timeout=120).stdout
    raise ValueError('WeChat sent sound that is neither Opus nor SILK')


def checksum(page):
    crc = 0
    for byte in page:
        crc ^= byte << 24
        for _ in range(8):
            crc = (crc << 1 ^ 0x04c11db7 if crc >> 31 else crc << 1) & 0xffffffff
    return crc


def samples(packet):
    """How long an Opus packet plays, at 48 kHz (RFC 6716, 3.1)."""
    kind, count = packet[0] >> 3, packet[0] & 3
    frame = (480, 960, 1920, 2880)[kind & 3] if kind < 12 else (480, 960)[kind & 1] if kind < 16 else (120, 240, 480, 960)[kind & 3]
    return frame * (1 if count == 0 else 2 if count < 3 else packet[1] & 63 if len(packet) > 1 else 1)


def ogg(sound):
    """Puts WeChat's bare Opus packets into a normal file (RFC 3533 and 7845): 16 bytes header, then the length and the packet each time."""
    rate, channels = (8000, 12000, 16000, 24000, 48000)[sound[13]], sound[14] or 1
    packets, at = [], 16
    while at + 2 <= len(sound):
        size = int.from_bytes(sound[at:at + 2], 'little')
        packets.append(sound[at + 2:at + 2 + size] or bytes([packets[-1][0] & 0xfc] if packets else []))      # nothing: this piece was lost on the way
        at += 2 + size
    skip, played, pages, packets = 312, 0, [], [p for p in packets if p]
    for n, packet in enumerate([b'OpusHead' + struct.pack('<BBHIhB', 1, channels, skip, rate, 0, 0), b'OpusTags' + struct.pack('<I8sI', 8, b'HomeCore', 0), *packets]):
        if n > 1:
            played += samples(packet)
        sizes = bytes([255] * (len(packet) // 255) + [len(packet) % 255])
        head = struct.pack('<4sBBqII', b'OggS', 0, 2 if n == 0 else 4 if n == len(packets) + 1 else 0, played, 1, n)
        crc = checksum(head + bytes(4) + bytes([len(sizes)]) + sizes + packet)
        pages.append(head + struct.pack('<I', crc) + bytes([len(sizes)]) + sizes + packet)
    return b''.join(pages)


def send_sound(a, sound, name):
    """Arrives as a sound file that plays with one tap. WeChat does not let bots send real voice messages."""
    if not a['context']:
        raise Closed
    key, size = secrets.token_bytes(16), 16 - len(sound) % 16
    e = cipher(key).encryptor()
    locked = e.update(sound + bytes([size]) * size) + e.finalize()
    file = secrets.token_hex(16)
    place = call(f'{a["base"]}/ilink/bot/getuploadurl', {
        'filekey': file, 'media_type': 3, 'to_user_id': a['user'], 'rawsize': len(sound), 'rawfilemd5': hashlib.md5(sound).hexdigest(),
        'filesize': len(locked), 'no_need_thumb': True, 'aeskey': key.hex()}, a['token'])
    url = place.get('upload_full_url') or f'{FILES}/upload?' + urllib.parse.urlencode({'encrypted_query_param': place['upload_param'], 'filekey': file})
    with web.open(urllib.request.Request(trusted(url), locked, {'Content-Type': 'application/octet-stream'}), timeout=60) as answer:
        uploaded = answer.headers['x-encrypted-param']
    if not uploaded:
        raise OSError('WeChat did not keep the sound')
    answer = call(f'{a["base"]}/ilink/bot/sendmessage', {'msg': {
        'from_user_id': '', 'to_user_id': a['user'], 'client_id': f'homecore-{secrets.token_hex(8)}', 'message_type': 2, 'message_state': 2, 'context_token': a['context'],
        'item_list': [{'type': FILE, 'file_item': {'file_name': name, 'len': str(len(sound)), 'media': {
            'encrypt_query_param': uploaded, 'aes_key': base64.b64encode(key.hex().encode()).decode(), 'encrypt_type': 1}}}]}}, a['token'])
    if answer.get('ret') == -2:
        raise Closed
    if answer.get('ret'):
        raise OSError(f'WeChat answered {answer["ret"]}')


def mp3(sound):
    """What every phone plays."""
    return subprocess.run(['ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', '-f', 'mp3', 'pipe:1'],
                          input=sound, capture_output=True, check=True, timeout=120).stdout


def main(path, do, sound=None):
    from pathlib import Path
    path = Path(path)
    keep = lambda a: (path.touch(0o600), path.write_text(json.dumps(a)))
    if do == 'login':
        import segno
        key, text = code()
        segno.make(text).terminal(compact=True)
        pin, base = None, SIGN_IN
        while (answer := status(key, pin, base))['status'] != 'confirmed':
            pin = None
            if answer['status'] in ('expired', 'verify_code_blocked', 'binded_redirect'):
                sys.exit(f'WeChat: {answer["status"]}')
            if 'need_verifycode' in answer['status']:
                pin = input('The number on the phone: ')
            if answer.get('redirect_host'):
                base = trusted(f'https://{answer["redirect_host"]}')
            time.sleep(1)
        keep(account(answer))
        return print('Connected. Now write something to the new chat in WeChat, then use listen.')
    a = json.loads(path.read_text())
    if do == 'send':
        return send_sound(a, mp3(Path(sound).read_bytes()), 'Voice message.mp3')
    while True:
        messages, a['cursor'] = updates(a)
        for m in messages:
            a['context'] = m.get('context_token') or a['context']
            for media, seconds in voices(m):
                sound = fetch(media)
                name = Path(f'wechat-{int(time.time() * 1000)}.ogg')
                name.write_bytes(sound)
                print(f'{name}, {seconds:.0f} s')
        keep(a)


if __name__ == '__main__':
    if len(sys.argv) < 3 or sys.argv[2] not in ('login', 'listen', 'send'):
        sys.exit(__doc__)
    main(*sys.argv[1:])
