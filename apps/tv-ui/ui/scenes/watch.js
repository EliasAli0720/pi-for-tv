// What was watched, the picture shelf of the children and the choices for streaming. Backend: apps/api/watch.py.
// The shelf is for a child who cannot read: pictures and signs, no words. The words are in Settings, for the parents.
import { deck, esc, line, sample, send, span, state, ui } from '../core.js';
import { sign } from '../signs.js';
import { coverUrl, title, video } from './player.js';
import { over, tvtime } from './tvtime.js';

const MOST = 8, FRESH = 14 * 24;                     // pictures on the shelf, and for how many hours the home screen offers to go on with a title
const ICONS = { Netflix: ['netflix', 3.2], YouTube: ['youtube', 3.6], 'Prime Video': ['primevideo', 8.4], 'Apple TV': ['appletv', 5] };      // files in ui/icons and how wide they are drawn: two are words. Disney+ has none
const svg = inside => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${inside}</svg>`)}`;
const ago = hours => Date.now() / 1000 - hours * 3600;

// Invented titles with drawn pictures, only for "?sample". They open nothing.
const INVENTED = [['Disney+', 'The little fox', 'Season 1, episode 4', 720, '#5b7fb8', '#2c4a3a'], ['Netflix', 'Moon bakery', '', 2880, '#3a2f5e', '#7a4a6a'],
  ['YouTube', 'Trains at the harbour', '', 300, '#c98b5a', '#5a3a2a'], ['Apple TV', 'Ocean friends', 'Season 2, episode 1', 1260, '#2f7f9a', '#1d3f5a'],
  ['Prime Video', 'Space school', 'Season 1, episode 9', 40, '#20264a', '#4a5a8a'], ['Netflix', 'The paper dragon', '', 5400, '#b85b5b', '#4a2030']]
  .map(([app, title, detail, left_s, sky, hill], i) => ({ id: i + 1, app, title, detail, left_s, length_s: left_s * [1.4, 2.5, 3, 1.2, 60, 1.1][i], url: `sample-${i}`, at: ago(1 + i * 30),
    picture: svg(`viewBox="0 0 16 9"><path d="M0 0h16v9H0z" fill="${sky}"/><circle cx="12" cy="3" r="1.4" fill="#fff" opacity=".8"/><path d="M0 9V7c3-2.4 5-2.4 8-.6s5 1.6 8-.8V9z" fill="${hill}"/>`) }));
const fine = { ok: true, signed_in: true, reason: '', at: ago(9) };
const SAMPLE = {
  recent: INVENTED.slice(0, 5), shelf: INVENTED, today_s: 4380, prefs: { audio: '', subtitles: 'en', skip_intro: true },
  health: { Netflix: fine, YouTube: fine, 'Disney+': { ...fine, ok: false, signed_in: false }, 'Prime Video': { ...fine, ok: false, reason: 'Prime Video did not answer' }, 'Apple TV': fine },
};
const watch = () => sample ? SAMPLE : state.watch;
const page = (title, lines) => ({ photo: 'settings', title, lines: watch() ? lines() : [line(title, 'HomeCore is not running')] });

// Back on HomeCore's page: what is opened from now on does not come from the shelf, so it is not the children's time. Not while the page only waits behind an app.
const seen = () => document.hidden || send('PUT', '/watch/session', { shelf: false }).catch(() => { });
if (!sample) { seen(); document.addEventListener('visibilitychange', seen); }

const minutes = s => span(Math.floor(s / 60));
// A line is one row. A long title gives way, so that the words after it stay on the screen. The canvas measures without laying the page out again.
const pen = document.createElement('canvas').getContext('2d'), ROOM = 172.8 - 3;      // rem between the safe sides, without the gap in the line
document.fonts.load('650 1rem "Mona Sans"').then(() => ui.render?.());      // what was measured before the font came is measured again
function wide(text, big) {
  const rem = innerWidth / 192;
  Object.assign(pen, { font: `${big ? 650 : 500} ${(big ? 6.4 : 3.2) * rem}px "Mona Sans", "Noto Sans CJK SC", sans-serif`, fontStretch: big ? 'expanded' : 'normal', letterSpacing: `${big ? -.128 * rem : 0}px` });
  return pen.measureText(text).width / rem;          // 'expanded' is a little wider than the 116% of the page: the safe side
}
function row(before, title, detail, most = ROOM) {
  const room = most - wide(detail) - wide(before, true), all = wide(title, true), cut = n => title.slice(0, n).trimEnd() + '…';
  if (all <= room) return before + title;
  let n = Math.floor(title.length * room / all);
  while (n > 0 && wide(cut(n), true) > room) n--;
  return before + cut(n);
}
// With #homecore-watch the screen of the app starts playing at once. YouTube's own address says that already.
const open = (r, child) => sample || ui.launch({ name: r.app, url: r.app === 'YouTube' ? r.url : r.url + '#homecore-watch', ...(child ? { picture: r.picture } : {}) });      // child: the opening moment is the picture, without words

// On the home screen: going on with what was watched last. Its picture stands on the right with the next ones behind it, left and right go through them.
const BESIDE = 98;                                   // rem for the words next to the picture
const chip = app => `<i>${!app ? sign('film') : ICONS[app] ? `<img src="icons/${ICONS[app][0]}.svg" style="width:${ICONS[app][1]}rem" alt="">` : esc(app)}</i>`;
let at = 0, side = 1, newest;
// The family's own films and videos are among them (apps/api/media.py).
const own = () => (state.media?.recent || []).map(r => ({ app: '', title: title(r.path.split('/').pop()), detail: '', picture: coverUrl(r.path), left_s: r.duration_s - r.position_s, length_s: r.duration_s, at: r.at,
  play() { if (over()) throw new Error(over().join('. ')); video(r.path, r.position_s, () => ui.render()); } }));
export function lines() {
  const list = [...watch()?.recent || [], ...own()].filter(r => r.at > ago(FRESH)).sort((a, b) => b.at - a.at), n = list.length;
  if (newest !== (newest = list[0]?.at)) at = 0;     // something was watched: it comes first again
  const r = list[at % n];
  if (!r) return [];
  const words = [r.detail, r.left_s >= 60 && `${minutes(r.left_s)} left`].filter(Boolean).join(', '), done = r.length_s > 0 && 1 - r.left_s / r.length_s;
  const pictures = [...new Set([0, 1, 2].slice(0, n).map(i => list[(at + i) % n].picture))];
  return [{ ...line(row('Continue ', r.title, '', BESIDE), '', () => r.play ? r.play() : open(r), n > 1 ? dx => { at = (at + dx + n) % n; side = dx; ui.render(); } : undefined), id: 'watch',
    aside: deck(pictures, words, chip(r.app) + (done > .01 ? `<b style="--done:${Math.min(1, done).toFixed(3)}"></b>` : ''), side) }];
}

// The way to the shelf, before the family circles: the child's own picture, a smiley until one is chosen. Without pictures on the shelf there is none.
const SMILEY = svg('viewBox="0 0 24 24"><path d="M0 0h24v24H0z" fill="#5a6068"/><g fill="#fff"><circle cx="8.3" cy="10" r="1.5"/><circle cx="15.7" cy="10" r="1.5"/></g><path d="M7 14c2 3.6 8 3.6 10 0" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>');
let begun = false;                                   // a picture of the shelf was opened. If the home screen shows again, that did not happen after all
export function face() {
  if (begun) { begun = false; send('PUT', '/watch/session', { shelf: false }).catch(() => { }); }
  return watch()?.shelf.length ? [{ name: 'shelf', ...(state.voice?.me ? { picture: state.voice.me } : { src: SMILEY }), ok: () => ui.show(shelf) }] : [];
}

// The shelf. The ring fills up with the time of today (tvtime.js). When it is full or the timer ran out, the moon is in it, the pictures are dim and OK does nothing:
// watch.css turns its press into a shake of the head.
const MOON = '<path transform="translate(23.6 23.6) scale(2.2)" d="M21 12.9A9 9 0 1 1 11.1 3a7 7 0 0 0 9.9 9.9z"/>';
function shelf() {
  const { shelf = [] } = watch() || {}, t = tvtime(), a = t?.limit.minutes && !t.limit.free ? t.limit : null, over = !!t && (t.timer.over || t.limit.over);
  return {
    lines: [], columns: 4,
    aside: a || over ? `<svg class="allowance" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/><circle cx="50" cy="50" r="46" pathLength="100" transform="rotate(-90 50 50)" stroke-dasharray="${a ? Math.min(100, a.used_s / (a.minutes + a.extra_min) / .6).toFixed(1) : 100} 100"/>${over ? MOON : ''}</svg>` : '',
    grid: shelf.map(p => ({
      html: `<button${over ? ' class="over"' : ''} aria-label="${esc(p.title)}"><img src="${esc(p.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">${ICONS[p.app] ? `<i><img src="icons/${ICONS[p.app][0]}.svg" style="width:${ICONS[p.app][1]}rem" alt=""></i>` : ''}</button>`,
      ...(over ? {} : { ok: async () => { await send('PUT', '/watch/session', { shelf: true }); begun = true; open(p, true); } }),
    })),
  };
}

// Settings, Children
const words = (title, detail, ok, side) => line(row('', title, detail), detail, ok, side);
let sure;                                            // the picture that a second OK takes off the shelf
export const children = () => page('Children', () => {
  const { shelf } = watch();
  return [
    line('Pictures on the shelf', shelf.length ? `${shelf.length} of ${MOST}. Take one off or change the order` : 'None yet, so the home screen does not show the shelf', () => { sure = null; ui.show(pictures); }),
    line('Put on the shelf', shelf.length < MOST ? 'Choose from what was watched' : 'The shelf is full. Take a picture off first', () => ui.show(choose)),
    line('Time each day', 'It is in Settings, TV time'),
  ];
});
const pictures = () => page('Pictures on the shelf', () => {
  const list = watch().shelf;
  if (!list.length) return [line('The shelf is empty', 'Put a picture on it in Settings, or with More while something plays')];
  return list.map((p, i) => ({
    ...words(p.title, sure === p.id ? 'OK again takes it off the shelf' : `${p.app}. OK takes it off, left and right move it`,
      () => { if (sure !== p.id) { sure = p.id; return ui.render(); } sure = null; return send('DELETE', `/watch/shelf/${p.id}`); },
      dx => { if (list[i + dx]) send('PUT', `/watch/shelf/${p.id}/move`, { dx }); }), id: p.id,      // the selection stays on its line, which moves when the answer comes
  }));
});
const choose = () => page('Put on the shelf', () => {
  const { recent, shelf } = watch(), on = shelf.map(p => p.url);
  if (!recent.length) return [line('Nothing was watched yet', 'What is watched in the apps comes here')];
  return recent.map(r => ({
    ...words(r.title, on.includes(r.url) ? `${r.app}. On the shelf, OK takes it off` : on.length < MOST ? `${r.app}. OK puts it on the shelf` : 'The shelf is full. Take a picture off first',
      () => send('PUT', '/watch/shelf', { app: r.app, title: r.title, picture: r.picture, url: r.url })), id: r.url,
  }));
});

// Settings, Streaming
const LANGUAGES = [['', 'As each app decides'], ['en', 'English'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German']];
const SUBTITLES = [LANGUAGES[0], ['off', 'Off'], ...LANGUAGES.slice(1)];
function choice(text, key, list) {
  const now = watch().prefs[key], i = list.findIndex(l => l[0] === now), turn = dx => send('PUT', '/watch/prefs', { [key]: list[(i + dx + list.length) % list.length][0] });
  return line(text, list[i]?.[1] ?? now, () => turn(1), dx => { turn(dx); });
}
function when(t) {
  const d = new Date(t * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  const day = days > 1 ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : days ? d.getHours() < 20 ? 'yesterday' : 'last night' : d.getHours() < 6 ? 'last night' : 'today';
  return `${day} at ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}
export const streaming = () => page('Streaming', () => {
  const { prefs, health } = watch(), skip = () => send('PUT', '/watch/prefs', { skip_intro: !prefs.skip_intro });
  const apps = ['Netflix', 'YouTube', 'Disney+', 'Prime Video', 'Apple TV'].filter(app => health[app]);
  return [
    choice('Sound', 'audio', LANGUAGES), choice('Subtitles', 'subtitles', SUBTITLES),
    line('Skip intros', prefs.skip_intro ? 'On, recaps too' : 'Off', skip, () => { skip(); }),
    ...apps.map(app => { const h = health[app]; return line(app, !h.signed_in ? `Not signed in, ${when(h.at)}` : h.ok ? `Fine, checked ${when(h.at)}` : `${h.reason || 'It did not open'}, ${when(h.at)}`); }),
    ...(apps.length ? [] : [line('Not checked yet', 'HomeCore checks at night when the TV is idle')]),
  ];
});
