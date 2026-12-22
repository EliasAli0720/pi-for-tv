// Family photos and the clock while nobody uses the TV, and the choices for them and for the sounds of the remote.
// After some minutes without a key the screen drifts into the photos, one at a time. Any key brings HomeCore back and does nothing else.
import { $, esc, line, next, sample, send, state } from '../core.js';
import { music } from '../music.js';
import { fileUrl } from './player.js';

const EVERY = 20000, WAITS = [5, 10, 20, 0];
const EARTH = ['home-dawn', 'home-day', 'home-dusk', 'home-night', 'entertainment', 'homecore', 'focus', 'network', 'settings'];      // without family pictures
const wait = () => state.dashboard?.ambient_min ?? 5;
const list = url => fetch(url).then(r => r.ok ? r.json() : []).then(l => Array.isArray(l) ? l : [], () => []);      // HomeCore may be away, or have no photos
let idle = performance.now(), el, photos, left = [], turned, turns = 0, corner = 0, showing, time;

export const settings = () => [
  line('Sounds', state.dashboard?.sounds === false ? 'Off' : 'On', () => send('PUT', '/dashboard', { sounds: state.dashboard?.sounds === false })),
  { ...line('Evening light', state.dashboard?.evening === false ? 'Off' : 'On, a darker picture and quiet sounds from 21:00 to 6:00', () => send('PUT', '/dashboard', { evening: state.dashboard?.evening === false })), sign: 'moon' },
  line('Photos when idle', wait() ? `After ${wait()} minutes` : 'Off', () => send('PUT', '/dashboard', { ambient_min: next(WAITS, wait()) })),
];

// Not over a film, a photo or a voice message, and not behind the music page. The small player's music is fine.
const may = () => !document.hidden && !$('#player:not(.music), #voice');
const song = () => music.playing && music.title ? `${music.title}\n${music.artist}` : '';
function clock() {
  const d = new Date();
  return `<b>${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}</b><span>${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>`;
}

async function start() {
  document.body.insertAdjacentHTML('beforeend', '<div id="ambient"></div>');
  const box = el = $('#ambient'); photos = null;
  const [family, more] = await Promise.all([list('img/family/list.json'), sample ? [] : list('/api/memories/random?n=30')]);
  photos = [...family.map(f => `img/family/${f}.jpg`), ...more.map(fileUrl)];
  if (!photos.length) photos = EARTH.map(f => `img/${f}.jpg`);
  left = [];
  if (box === el) turn();
}

// The next photo, or the cover of the song that plays. It lies over the one before and fades in, with the clock in another corner, so nothing stays in one place.
function turn() {
  if (!left.length) left = [...photos];
  const playing = song(), src = playing ? music.art : left.splice(Math.floor(Math.random() * left.length), 1)[0], slide = document.createElement('figure'), box = el, n = ++turns, before = corner;
  turned = performance.now(); showing = playing; time = clock();
  corner = (corner + 1 + Math.floor(Math.random() * 3)) % 4;
  slide.className = `c${corner}${playing ? ' song' : ''}`;
  slide.innerHTML = `<img src="${esc(src)}" alt="">${playing ? `<section><img src="${esc(src)}" alt=""><p><b>${esc(music.title)}</b><span>${esc(music.artist)}</span></p></section>` : ''}<div>${time}</div>`;
  const show = () => {
    if (box !== el || n !== turns) return;           // a key ended it, or the song changed while the photo loaded
    box.append(slide); slide.offsetWidth; slide.classList.add('show');
    setTimeout(() => { while (slide.previousSibling) slide.previousSibling.remove(); }, 2100);
  };
  const img = slide.firstChild;
  if (playing) show();
  else img.decode().then(() => { slide.classList.toggle('tall', img.naturalWidth < img.naturalHeight * 1.2); show(); }, () => { turned = 0; corner = before; });      // a photo the TV cannot show: the next one, a second later
}

// A key, or something that calls for attention: the wait begins again and the photos go. True if they were on the screen.
export function wake() {
  idle = performance.now();
  if (!el) return false;
  const box = el; el = null;
  box.className = 'out'; setTimeout(() => box.remove(), 700);
  return true;
}

setInterval(() => {
  const now = performance.now();
  if (!may()) return wake();                         // after a film the wait begins again too
  if (!el) return wait() && now - idle > wait() * 60000 && start();
  if (!photos) return;
  if (time !== (time = clock())) for (const d of el.querySelectorAll('figure > div')) d.innerHTML = time;
  if (now - turned > EVERY || song() !== showing) turn();
}, 1000);
