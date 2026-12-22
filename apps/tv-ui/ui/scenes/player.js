// Full-screen players for videos, music and photos. Each one takes all keys until Back.
import { $, send, state, ui } from '../core.js';

export const fileUrl = path => `/api/media/file?path=${encodeURIComponent(path)}`;
export const coverUrl = path => `/api/media/cover?path=${encodeURIComponent(path)}`;      // the picture of a video
export const title = file => file.replace(/\.[^.]+$/, '');
const two = n => String(Math.floor(n)).padStart(2, '0');
const clock = s => s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(s / 60 % 60)}:${two(s % 60)}`;
const PLAY = ['Enter', 'MediaPlayPause', 'MediaPlay', 'MediaPause'];      // OK and the Play/Pause button of the remote do the same

// What all three share: the picture or sound, and above it a small text, a title and the progress.
function stage(kind, tag) {
  document.body.insertAdjacentHTML('beforeend', `<div id="player" class="${kind}"><${tag}></${tag}><section><small></small><h1></h1><div><i></i></div><p><span></span><span></span></p></section></div>`);
  const el = $('#player'), media = el.firstChild, [from, to] = el.querySelectorAll('span');
  let hide, texts = 0;
  const p = {
    media,
    show(stay) { el.classList.add('info'); clearTimeout(hide); if (!stay) hide = setTimeout(() => el.classList.remove('info'), 4000); },
    text(small, big) {
      texts++;
      el.querySelector('small').textContent = small; el.querySelector('h1').textContent = big;
      if (el.classList.contains('failed')) { el.classList.remove('failed'); p.show(); }
    },
    progress(at, of) {
      if (!(of < 1e6)) return;                       // the length is not known yet
      from.textContent = clock(at) + (media.paused ? ', paused' : ''); to.textContent = clock(of);
      el.querySelector('i').style.transform = `translateX(${(at / of - 1) * 100}%)`;
    },
    // The browser only knows that a file failed. HomeCore knows whether it is still there.
    async fail(path, small, sentence, tip) {
      const now = texts, r = await fetch(fileUrl(path), { headers: { Range: 'bytes=0-0' } }).catch(() => null);
      const reason = !r ? 'HomeCore is not running' : !r.ok && (await r.json().catch(() => ({}))).detail;
      if (texts !== now) return;                     // the next song or photo is already here
      p.text(small, reason || sentence);
      from.textContent = reason ? '' : tip; to.textContent = '';
      el.classList.add('failed'); p.show(true);
    },
    close() { clearTimeout(hide); media.removeAttribute('src'); media.load?.(); el.remove(); ui.overlay(null); },   // without load() the sound and the decoder would live on
  };
  return p;
}

export function video(path, start, closed) {
  const p = stage('video', 'video'), v = p.media, name = title(path.split('/').pop());
  let saved = start, failed = false, silent = false;
  let goal, sent;                                    // where the viewer wants to be, while the video is still catching up
  const draw = () => p.progress(goal ?? v.currentTime, v.duration);
  const go = to => { goal = to; if (!v.seeking) v.currentTime = sent = goal; };
  const save = async () => {
    saved = v.currentTime;
    if (!failed && v.duration < 1e6) await send('PUT', '/media/position', { path, position_s: v.currentTime, duration_s: v.duration }).catch(() => {});
  };
  const stop = async () => { const done = save(); p.close(); await done; closed(); };
  const fail = () => {
    failed = true; v.pause();
    if (v.error?.code === MediaError.MEDIA_ERR_NETWORK) p.fail(path, name, 'The video was interrupted', 'Go back and open it again');
    else p.fail(path, name, 'The TV cannot play this video', 'MP4 files with H.264 work best');
  };
  v.onloadedmetadata = () => { if (!v.videoWidth) return fail(); if (start) go(start); };     // without a picture only the sound can be played
  v.onseeked = () => { if (goal !== sent) v.currentTime = sent = goal; else goal = undefined; };
  v.ontimeupdate = () => {
    draw();
    if (Math.abs(v.currentTime - saved) > 10) save();
    if (!silent && v.webkitDecodedFrameCount > 75 && !v.webkitAudioDecodedByteCount) { silent = true; p.text('There is no sound, or the TV cannot play its format', name); p.show(); }
  };
  v.onplay = () => { p.show(); draw(); };
  v.onpause = () => { if (failed) return; p.show(true); draw(); save(); };
  v.onended = stop;
  v.onerror = fail;
  // TV time (tvtime.js): the film warns like the apps do (WARN in extension/background.js) and then ends as with Back. It goes on there next time.
  let warned;
  const time = () => {
    const t = state.tvtime, left = t?.left_s != null ? Math.ceil(t.left_s / 60) : null, step = left > 0 ? [10, 5, 1].findLast(m => left <= m) : undefined;
    if (t?.stop) return stop().then(() => ui.open('Home'));      // its first line says why
    if (step && step !== warned && !failed) { p.text(left === 1 ? 'TV time ends in 1 minute' : `TV time ends in ${left} minutes`, name); p.show(v.paused); setTimeout(() => { if (!failed) p.text('', name); }, 8000); }
    warned = step;
  };
  ui.overlay((key, e) => {
    if (key === 'Escape' || failed && key === 'Enter' && !e.repeat) return stop();
    if (failed || !v.duration) return;
    const at = goal ?? v.currentTime;
    if (PLAY.includes(key) && !e.repeat) v.paused ? v.play().catch(() => {}) : v.pause();
    if (key === 'ArrowLeft') go(Math.max(0, at - 10));
    if (key === 'ArrowRight') go(Math.max(at, Math.min(v.duration - 5, at + 10)));             // a key held too long does not end the film
    p.show(v.paused); draw();
  }, time);
  p.text('', name); p.show();
  v.autoplay = true; v.src = fileUrl(path);
}

// The music belongs to this screen: Back stops it.
export function music(folder, files, i) {
  const p = stage('music', 'audio'), a = p.media;
  const start = n => {
    i = n;
    p.text(`${folder.split('/').pop()}, song ${i + 1} of ${files.length}. Back stops the music`, title(files[i]));
    a.src = fileUrl(`${folder}/${files[i]}`);
  };
  a.autoplay = true;
  a.ontimeupdate = a.onplay = a.onpause = a.onloadedmetadata = () => p.progress(a.currentTime, a.duration);
  a.onended = () => i + 1 < files.length ? start(i + 1) : p.close();
  a.onerror = () => p.fail(`${folder}/${files[i]}`, `${title(files[i])}, song ${i + 1} of ${files.length}`, 'The TV cannot play this song', 'MP3, M4A and FLAC files work best');
  ui.overlay((key, e) => {
    if (key === 'Escape') return p.close();
    if (PLAY.includes(key) && !e.repeat) a.paused ? a.play().catch(() => {}) : a.pause();
    if (key === 'ArrowLeft') start(Math.max(0, i - 1));
    if (key === 'ArrowRight' && i + 1 < files.length) start(i + 1);
  });
  start(i);
}

export function photos(folder, files, i) {
  const p = stage('photos', 'figure');
  let slideshow, loading, broken, ahead = {};        // ahead: the next photo is loaded early
  const load = n => { const img = new Image(); img.src = fileUrl(`${folder}/${files[n]}`); return { n, img, ready: img.decode().then(() => true, () => false) }; };
  const text = () => p.text(`${title(files[i])}, ${i + 1} of ${files.length}${slideshow ? ', slideshow' : ''}`, '');
  const go = async n => {
    i = (n + files.length) % files.length; loading = true; broken = false;
    text();
    const photo = ahead.n === i ? ahead : load(i), fine = await photo.ready;
    if (photo.n !== i) return;                       // moved on in the meantime
    loading = false; broken = !fine;
    const old = p.media.lastChild;
    if (old) old.className = 'out';
    p.media.replaceChildren(...[old, fine && photo.img].filter(Boolean));
    if (broken) p.fail(`${folder}/${files[i]}`, `${title(files[i])}, ${i + 1} of ${files.length}`, 'The TV cannot show this photo', 'JPEG and PNG files work best');
    ahead = load((i + 1) % files.length);
  };
  ui.overlay((key, e) => {
    if (key === 'Escape') { clearInterval(slideshow); return p.close(); }
    if (PLAY.includes(key) && !e.repeat) { slideshow = slideshow ? clearInterval(slideshow) : setInterval(() => go(i + 1), 7000); if (!broken) text(); }
    const step = { ArrowLeft: -1, ArrowRight: 1 }[key];
    if (step && !(e.repeat && loading)) go(i + step);                                          // a held key waits for each photo
    p.show(broken);
  });
  go(i); p.show();
}
