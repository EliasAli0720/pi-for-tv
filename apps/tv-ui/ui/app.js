// Draws one section at a time and handles the remote control.
import { $, esc, evening, sample, state, ui } from './core.js';
import Home from './scenes/home.js';
import Entertainment from './scenes/entertainment.js';
import HomeCore from './scenes/homecore.js';
import Focus, { sampleState as focusSample } from './scenes/focus.js';
import Network, { status, summary } from './scenes/network.js';
import Settings from './scenes/settings.js';
import { BUTTONS, bar, control, music } from './music.js';
import { behind, glass } from './glass.js';
import { away, talk } from './scenes/voice.js';
import { typed } from './scenes/search.js';
import { wake } from './scenes/ambient.js';
import { about } from './apps.js';
import { play } from './sound.js';
import { sign as weather } from './scenes/weather.js';
import { stopped } from './scenes/tvtime.js';
import { sign, signOf, TABS } from './signs.js';

const SCENES = { Home, Entertainment, HomeCore, Focus, Network, Settings };
const FAMILY = ['Home', 'Entertainment', 'HomeCore', 'Settings'];
const tabs = () => Object.keys(SCENES).filter(t => !state.dashboard?.family_mode || FAMILY.includes(t));
if (sample) Object.assign(state, { focus: focusSample });
// What the screen showed when an app was opened from here. Coming back it stands there at once, and the backend's answer changes only what is new.
const kept = sample ? null : JSON.parse(localStorage.kept || 'null'), away_ms = kept ? Date.now() - kept.at : Infinity;
if (away_ms > 0 && away_ms < 12 * 3600e3) Object.assign(state, kept.state, { received: performance.now() - away_ms });      // received: a countdown went on in between
addEventListener('pagehide', () => { if (state.system) localStorage.kept = JSON.stringify({ at: Date.now(), picture, state }); });

const returning = JSON.parse(localStorage.app || 'null');     // set when an app was opened from here. The page that waits behind the app reads it too
let tab = localStorage.tab in SCENES ? localStorage.tab : 'Home', zone = returning ? 'rail' : 'people', scene;
const at = returning || {};                          // last position in each tab, so coming back lands on the same item
let stack = [];                                      // sub-screens opened on top of the tab: { scene, lines }
let overlay = null, heard;                           // a player or picture that takes all keys, and what it does when news come
let notice = '';                                     // replaces the name under the selected app
let opening = null, slow;                            // { app, asked }: the whole screen says that this app opens, or (asked) why it cannot
// The family pictures in random order. Each one comes once before any comes again, also when an app was open in between.
const family = await fetch('img/family/list.json').then(r => r.json()).catch(() => []);
let left = JSON.parse(sessionStorage.pictures || '[]'), picture;
function turn() {
  if (!left.length) left = [...family];
  let i; do i = Math.floor(Math.random() * left.length); while (left[i] === picture && left.length > 1);
  picture = left.splice(i, 1)[0];
  sessionStorage.pictures = JSON.stringify(left);
}
if (family.length) {
  if (family.includes(kept?.picture)) picture = kept.picture; else turn();
  setInterval(() => { if (!document.hidden && !$('#player:not(.music)')) { turn(); sky(); } }, 60000);               // not behind an app, a film or a photo
}
const ROWS = ['people', 'tools', 'rail'], COLUMNS = ['lines', 'bubbles'];      // left and right move in a row, up and down in a column. A grid (scene.grid, scene.columns wide) does both
const fill = (el, html) => { if ((el.shown ?? '') !== html) el.innerHTML = el.shown = html; };      // what is already there stays, also its glass
// The same for a row of buttons, one by one. The backend sends its state every 10 seconds: a button that says the same as before keeps its element,
// and with it its glass, its picture and a movement that is under way. words: the text in the last part of each button, which changes in its place.
// all: a new screen, nothing of the old one stays.
const mould = document.createElement('template');
function draw(box, list, words, all) {
  if (all) box.replaceChildren();
  list.forEach((html, i) => {
    let el = box.children[i];
    if (el?.shown !== html) {
      const old = el;
      mould.innerHTML = html; el = mould.content.firstElementChild; el.shown = html;
      if (old) old.replaceWith(el); else box.append(el);
    }
    const place = words && el.lastElementChild, text = words && String(words[i] ?? '');
    if (place && place.shown !== text) place.textContent = place.shown = text;
  });
  while (box.children.length > list.length) box.lastElementChild.remove();
}
const pos = () => stack.at(-1) || (at[tab] ??= { lines: 0, people: 0, rail: 0 });
const hasMusic = () => !!scene.rail?.length && !!music.title;      // the small player sits above the apps
if (sample) document.body.insertAdjacentHTML('beforeend', '<div id="sample">Sample data</div>');
// Foreign sites need the Mac and its VPN. When HomeCore has measured that an app cannot load, its tile says why: [the cause, what to do].
// The verdicts are those of apps/api/network.py: the first four stop foreign sites, the others everything.
const FOREIGN = ['mac_off', 'clashx_off', 'vpn_down', 'domestic_only'], ALL = ['login', 'no_internet', 'no_network'];
const why = app => [...(about(app.name).direct ? [] : FOREIGN), ...ALL].includes(state.network?.verdict) ? summary() : null;

// A family picture, or the Earth photo of the section if there are none. It fades in when it is completely loaded.
let named = 'homecore';                               // a page that names no photo keeps the one of its section
const photo = () => picture ? `family/${picture}` : named = scene.photo ?? named;
function sky() {
  const show = $('#sky img.show');
  if (show?.dataset.photo === photo()) return glass();
  const img = [...document.querySelectorAll('#sky img')].find(i => i !== show);
  img.src = `img/${photo()}.jpg`; img.dataset.photo = photo();
  img.decode().then(() => { if (photo() !== img.dataset.photo) return; show?.classList.remove('show'); img.classList.add('show'); behind(img); }).catch(() => {});
}

function render() {
  if (!tabs().includes(tab)) { tab = 'Home'; stack = []; }
  scene = (stack.at(-1)?.scene || SCENES[tab])();
  const same = scene.lines.findIndex(l => l.id && l.id === pos().line);                  // lines with an id can change places, the selection stays on its line
  pos().lines = same < 0 ? Math.max(0, Math.min(pos().lines, scene.lines.length - 1)) : same; pos().line = scene.lines[pos().lines]?.id;
  if (scene.rail) pos().rail = Math.max(0, Math.min(pos().rail, scene.rail.length - 1));
  if (scene.people?.length) pos().people = Math.min(pos().people, scene.people.length - 1);
  if (scene.tools) pos().tools = Math.max(0, Math.min(pos().tools ?? 0, scene.tools.length - 1));
  if (scene.grid) pos().grid = Math.max(0, Math.min(pos().grid ?? 0, scene.grid.length - 1));
  if (scene.bubbles) { const i = scene.bubbles.findIndex(b => b.id === pos().id); pos().bubbles = i < 0 ? scene.start : i; pos().id = scene.bubbles[pos().bubbles]?.id; }      // a new one does not move the selection
  if (!zones().includes(zone)) zone = zones()[1] ?? 'tabs';
  $('#sky').classList.toggle('quiet', !!picture && !scene.rail);
  fresh = last.screen !== screen();
  fill($('nav'), '<i id="pill"></i>' + tabs().map(t => `<button data-t="${t}">${sign(TABS[t])}${t}</button>`).join(''));
  for (const b of $('nav').querySelectorAll('button')) b.ariaCurrent = b.dataset.t === tab ? 'page' : null;
  fill($('#figure'), scene.figure ? `<b>${esc(scene.figure[0])}</b><span>${esc(scene.figure[1])}</span>` : scene.title ? `<h1>${esc(scene.title)}</h1>` : '');
  $('#figure').hidden = !scene.figure && !scene.title;
  $('#ring').classList.toggle('show', 'ring' in scene);
  $('#ring circle + circle').style.strokeDasharray = `${Math.min(1, scene.ring || 0) * 100} 100`;
  $('#lines').className = scene.people ? hasMusic() ? 'two' : 'three' : scene.rail ? 'short' : scene.figure || scene.title ? 'medium' : '';      // Home has the circles below its lines too
  const own = signOf(scene.title) ?? TABS[tab];      // a line without a sign of its own has the one of its page, or of its tab (signs.js)
  draw($('#lines'), scene.lines.map(l => `<button><b>${sign(l.sign ?? signOf(l.text) ?? own)}${esc(l.text)}</b><span></span></button>`), scene.lines.map(l => l.detail), fresh);
  for (const row of ['bubbles', 'tools', 'grid']) fill($('#' + row), (scene[row] || []).map(b => b.html).join(''));
  draw($('#people'), (scene.people || []).map(p => `<button data-person="${esc(p.name)}" aria-label="${esc(p.name)}"><i class="glass"><img src="${p.src ? esc(p.src) : `img/${p.picture}.jpg`}" alt=""></i>${p.count ? `<em>${p.count}</em>` : ''}</button>`));
  fill($('#now'), hasMusic() ? bar() : ''); $('#now').className = hasMusic() ? 'glass dark' : '';
  draw($('#rail'), (scene.rail || []).map(a => `<button class="glass" style="--brand:${a.brand};--size:${a.size}rem;--icon:url(icons/${a.icon}.svg)">${a.icon ? '<i></i>' : `<em>${esc(a.name)}</em>`}<span></span></button>`), scene.rail?.map(a => notice || why(a)?.[0] || a.name));
  mark(); sky(); countdown(true); tick(); slide();      // sky() measures the page: a line marked after that would grow again each time
  fresh = false;
}

// A new tab or sub-screen: its lines fade in from the side it lies on. Deeper and to the right is right.
const screen = () => stack.at(-1)?.scene || tab;
let last = { screen: '', depth: 0, place: 0 }, fresh;      // fresh: this drawing shows another screen than the one before
function slide() {
  const now = { screen: screen(), depth: stack.length, place: tabs().indexOf(tab) }, body = document.body;
  if (last.screen && now.screen !== last.screen) {
    body.style.setProperty('--from', `${Math.sign(now.depth - last.depth || now.place - last.place) * 4}rem`);
    body.classList.remove('turn'); body.offsetWidth; body.classList.add('turn');      // starts the animation again
  }
  last = now;
}

// A circle with a new message jumps. Over other apps it is the same picture and the same jump, see extension/notice.js.
const JUMP = { translate: ['0 0', '0 -3.2rem', '0 0', '0 -1.2rem', '0 0', '0 0'], offset: [0, .25, .5, .66, .82, 1] };

// From top to bottom, only what this screen has. The circles keep the selection while they load, but without circles no key stops there.
const zones = () => ['tabs', scene.lines.length && 'lines', scene.bubbles?.length && 'bubbles', scene.tools && 'tools', scene.grid?.length && 'grid', scene.people && (scene.people.length || zone === 'people') && 'people', hasMusic() && 'now', scene.rail?.length && 'rail'].filter(Boolean);
const items = () => [...$(zone === 'tabs' ? 'nav' : '#' + zone).children].filter(e => e.tagName === 'BUTTON');
const index = () => zone === 'tabs' ? tabs().indexOf(tab) : zone === 'now' ? pos().now ?? 2 : pos()[zone] ?? 0;      // 2 is Play
function mark() {
  document.querySelectorAll('.on').forEach(e => e.classList.remove('on'));
  const el = items()[index()] || $('nav button');
  el.classList.add('on');
  if (!overlay) el.focus({ preventScroll: true });
  pill(el); glide(); beside();
  // The picture leans a little towards the selection, which gives depth for almost no work.
  const x = ['lines', 'bubbles', 'tools'].includes(zone) ? 1 : 1 - index() * .4, y = { tabs: 1, bubbles: 0, tools: -1, lines: Math.max(-1, .6 - index() * .4), people: .2, now: -.6, rail: -1 }[zone];
  document.querySelectorAll('#sky img').forEach(i => i.style.transform = `translate(${x}rem, ${y}rem)`);
}

// The white shape under the chosen tab slides from tab to tab. It starts from where it is seen, so a held key does not make it jump.
const EASE = 'cubic-bezier(.2, .7, .2, 1)';          // --ease in style.css
let sliding;
function pill(el) {
  const p = $('#pill'), on = zone === 'tabs', from = on && p.className && p.getBoundingClientRect();
  p.className = on ? 'show' : '';
  if (!on) return;
  sliding?.cancel();
  p.style.left = `${el.offsetLeft}px`; p.style.width = `${el.offsetWidth}px`;
  const to = p.getBoundingClientRect();
  if (from && Math.abs(from.x - to.x) > 1) sliding = p.animate({ transform: [`translateX(${from.x - to.x}px) scaleX(${from.width / to.width})`, 'none'] }, { duration: 220, easing: EASE });
}
// A list longer than its place moves on by itself. The lines are put where they belong at once and come there from where they were.
// add: the next step of a held key starts while this one still moves, and both add up.
function glide() {
  const box = $('#lines'), i = pos().lines, before = box.scrollTop;
  box.children[i]?.scrollIntoView({ block: 'nearest' });
  const by = box.scrollTop - before;
  if (by && !fresh) for (const l of [...box.children].slice(Math.max(0, i - 11), i + 12)) l.animate({ translate: [`0 ${by}px`, '0 0'] }, { duration: 220, easing: EASE, composite: 'add' });
}
// What stands on the right: what the screen puts there, or what the chosen line is about (line.aside, for example the picture of a film). That one goes softly.
let leaving;
function beside() {
  const box = $('#aside'), html = (zone === 'lines' && scene.lines[pos().lines]?.aside) || scene.aside || '';
  clearTimeout(leaving);
  box.classList.toggle('gone', !html && !fresh);
  if (html && !box.shown && !fresh) box.animate({ opacity: [0, 1] }, { duration: 320, easing: EASE });
  if (html || fresh || !box.shown) fill(box, html); else leaving = setTimeout(() => fill(box, ''), 200);
}

Object.assign(ui, {
  render,
  open(t) { tab = localStorage.tab = t; stack = []; if (zone !== 'tabs') zone = t === 'Home' ? 'people' : 'lines'; render(); },
  show(scene) { stack.push({ scene, lines: 0, people: 0, rail: 0, from: zone }); zone = 'lines'; render(); },     // Back closes it again
  close() { if (stack.length) zone = stack.pop().from; render(); },      // an answer can come after Back or Home already closed it
  busy: () => !!overlay,
  zone: () => zone,                                  // 'tabs', 'lines', 'people', 'rail', …: where the selection is
  launch: app => launch(app),                        // opens { name, url } like an app tile does
  overlay(handler, news) { overlay = handler; heard = news; if (!handler) render(); },     // handler(key, event) gets every key, null gives them back. news(): the backend sent something
});

function move(dx, dy) {
  delete localStorage.app;
  if (opening || notice) cancel();
  const p = pos();
  if (zone === 'tabs') {
    if (dx) return ui.open(tabs()[Math.max(0, Math.min(tabs().length - 1, index() + dx))]);
    if (dy > 0) zone = zones()[1];
  } else if (dx) {
    if (zone === 'bubbles') { if (dx > 0 && scene.tools) zone = 'tools'; }                  // the tools are on the right of the bubbles
    else if (zone === 'tools' && dx < 0 && !index()) { if (scene.bubbles.length) zone = 'bubbles'; }
    else if (ROWS.includes(zone) || zone === 'grid') p[zone] = Math.max(0, Math.min(scene[zone].length - 1, index() + dx));
    else if (zone === 'now') p.now = Math.max(0, Math.min(BUTTONS.length - 1, index() + dx));
    else p.lines = scene.lines[p.lines]?.side?.(dx) ?? p.lines;                            // side may return the new position
  } else if (COLUMNS.includes(zone) && scene[zone][p[zone] + dy]) p[zone] += dy;
  else if (zone === 'grid' && scene.grid[p.grid + dy * (scene.columns || 4)]) p.grid += dy * (scene.columns || 4);
  else { const next = zones()[zones().indexOf(zone) + dy]; if (next && !(next === 'tabs' && stack.length)) zone = next; }
  if (scene.bubbles) p.id = scene.bubbles[p.bubbles]?.id;
  p.line = scene.lines[p.lines]?.id;
  mark();
}
async function ok() {
  if (opening) return opening.asked && launch(opening.app, true);      // the second OK tries anyway
  if (zone === 'tabs') return move(0, 1);
  if (zone === 'now') return control(BUTTONS[index()]);
  const el = items()[index()], l = scene[zone][index()];
  if (!l) return;
  el.classList.remove('press'); el.offsetWidth; el.classList.add('press');
  if (l.url) return launch(l);
  // A refused action says why in its own line.
  try { await l.ok?.(); } catch (e) { const s = items()[index()]?.querySelector('span'); if (s) { s.textContent = e.message; s.shown = null; } }
}
// Opening an app is a calm moment: everything but the photo steps back, and one sentence says what happens. Back cancels it.
// An app that cannot load now gets its reason there instead, and only the second OK tries.
// From the shelf of the children comes a picture (app.picture): then the picture stands there without any words, and a clock on it says "not yet" or "not now".
const CLOCK = '<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46"/><path d="M50 25v25l16 11"/></svg>';
function moment(text, detail = '', wait = false) {
  const { app } = opening, { icon, size } = about(app.name);
  if (!$('#opening')) document.body.insertAdjacentHTML('beforeend', app.picture
    ? `<div id="opening" role="status"><figure><img src="${esc(app.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">${CLOCK}</figure></div>`
    : `<div id="opening">${icon ? `<i style="--icon:url(icons/${icon}.svg);--size:${size}rem"></i>` : ''}<h1></h1><p></p></div>`);
  $('#opening').classList.toggle('wait', wait);
  if (app.picture) $('#opening').ariaLabel = text;      // the words only for screen readers
  else { $('#opening h1').textContent = text; $('#opening p').textContent = detail; }
}
function launch(app, anyway) {
  if (opening && !anyway) return;
  if (music.open && music.app === app.name && !app.url.includes('#homecore-search=')) return control('show');      // it is still open behind this screen. A search loads its address: the tab behind closes then
  const over = stopped(app), reason = !anyway && why(app);
  if (over) { opening = { app: { ...app, picture: '' }, asked: false }; notice = ''; return moment(...over, true); }      // TV time is over: said in words, and OK does not open it
  if (!reason && document.documentElement.dataset.ready === app.name && app.url === about(app.name).url) {      // it is still loaded behind this page (extension/background.js)
    dispatchEvent(new CustomEvent('homecore-do', { detail: 'open' }));
    return setTimeout(() => { if (!document.hidden) { document.documentElement.dataset.ready = ''; launch(app, anyway); } }, 1500);      // it was not there after all
  }
  opening = { app, asked: !!reason }; notice = '';
  if (reason) return moment(reason[0], `${reason[1]}. OK tries anyway`, true);
  localStorage.app = JSON.stringify(at);
  moment(`Opening ${app.name}…`);                     // the same words, sign and place as the first moment of the app's own screen (.opening in extension/player.css)
  slow = setTimeout(() => moment(`${app.name} does not answer yet`, 'Wait, or press Back to return', true), 20000);
  location.href = app.url;                           // this screen stays until the site answers
}
function cancel() { window.stop(); clearTimeout(slow); opening = null; $('#opening')?.remove(); notice = ''; render(); }
function back() {
  if (opening || notice) return cancel();
  if (stack.length) return ui.close();
  if (zone !== 'tabs') { zone = 'tabs'; mark(); } else if (tab !== 'Home') ui.open('Home');
}
// What a key changed, to hear it: a soft tick when the selection moved, a duller one when it could not.
const where = () => [tab, stack.length, zone, index(), !!opening, notice].join();
const acts = () => opening ? opening.asked : ['tabs', 'now'].includes(zone) || !!(scene[zone]?.[index()]?.ok || scene[zone]?.[index()]?.url);      // OK does something here
const BACK = ['Escape', 'Backspace', 'GoBack', 'BrowserBack'];
const MEDIA = { MediaPlayPause: 'toggle', MediaPlay: 'toggle', MediaPause: 'toggle', MediaStop: 'pause', MediaTrackNext: 'next', MediaTrackPrevious: 'previous' };
addEventListener('keydown', e => {
  if (wake()) return e.preventDefault();             // the photos were on the screen: the key brings HomeCore back and does nothing else
  if (e.key === 'Home') { e.preventDefault(); overlay?.('Escape', e); if (opening) cancel(); return ui.open('Home'); }
  if (overlay) {                                     // a player or a game moves its own selection, so every arrow ticks there
    const key = BACK.includes(e.key) ? 'Escape' : e.key, sound = key.startsWith('Arrow') ? 'move' : { Enter: 'select', Escape: 'back' }[key];
    if (sound && !(e.repeat && sound !== 'move')) play(sound);
    e.preventDefault(); return overlay(key, e);
  }
  if (!items().length) zone = 'tabs';               // HomeCore is not running and the circles are gone: the first tab is marked, so the keys start there
  const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], from = where();
  if (k) { const side = zone === 'lines' && k[0] && scene.lines[pos().lines]?.side; move(...k); play(side || where() !== from ? 'move' : 'edge'); }      // a line with left and right changes its own value
  else if (e.key === 'Enter') { if (!e.repeat) { play(acts() ? 'select' : 'edge'); ok(); } }
  else if (MEDIA[e.key] && music.title) e.repeat || control(MEDIA[e.key]);
  else if (BACK.includes(e.key)) { if (!e.repeat) { back(); play(where() !== from ? 'back' : 'edge'); } }   // a held Back may still come from the app that was just left
  else return;
  e.preventDefault();
});

// While an app is open this page waits behind it (extension/background.js): it hears the news and draws nothing. Then it stands there at once.
document.addEventListener('visibilitychange', () => { if (!document.hidden) { wake(); if (opening) cancel(); else overlay || render(); } });

// Back from a website shows this page as it was left, with "Opening…" and without live updates.
addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

function tick() {
  const d = new Date();
  document.body.classList.toggle('evening', evening());
  $('time').textContent = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  // The corner has room for one thing: what is wrong, if anything, else the weather. "Online" is only said while there is no weather.
  const word = !navigator.onLine ? 'No network' : lost ? 'HomeCore is off' : !sample && !state.system ? '' : status() || 'Online', well = !word || word === 'Online', sky = well ? weather() : '';
  $('#status').textContent = well && sky ? '' : word;
  if ($('#weather').dataset.now !== sky) { $('#weather').dataset.now = sky; $('#weather').innerHTML = sky; }
}

// The screen counts down by itself between updates, the backend keeps the real time. The ring is drawn again only when the second changes.
let second;
function countdown(again) {
  const t = scene.timer;                             // { total_s, elapsed_s, running }
  if (!t) return;
  const left = Math.max(0, Math.ceil(t.total_s - t.elapsed_s - (t.running ? (performance.now() - state.received) / 1000 : 0)));
  if (left === second && !again) return;             // again: the figure was written new
  second = left;
  if (t.running) wake();                             // somebody watches a running countdown: the photos stay away from it
  $('#figure b').innerHTML = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`.replace(/\d/g, '<i>$&</i>');
  $('#ring circle + circle').style.strokeDasharray = `${((1 - left / t.total_s) * 100).toFixed(1)} 100`;
}
setInterval(countdown, 250);

// A backend that restarts is back after some seconds: until then the screen stays as it is. Only then it says so.
const PATIENCE = 6000;
let gone, lost = false, first = true;
function connect() {
  const ws = new WebSocket(`ws://${location.host}/api/events`);
  ws.onmessage = e => {
    const news = JSON.parse(e.data), old = state.focus?.session?.id, before = first ? null : state.voice?.people;      // what came while an app was open was told there
    if (news.talk) { wake(); return talk(news.talk); }      // the microphone ends the photos too
    if (news.away) return away();
    if (news.typed) return document.hidden || (wake(), typed(news.typed));      // words from a phone
    Object.assign(state, news, { received: performance.now() }); clearTimeout(gone); gone = undefined; lost = first = false;
    if (document.hidden) return;
    if (state.focus.session?.id !== old) (at.Focus ??= { lines: 0, rail: 0 }).lines = 0;   // a session started or ended, so its list is new
    if (overlay) heard?.(); else render();           // nobody sees the page behind a playing film
    const more = before && state.voice.people.filter(p => p.unheard > before.find(b => b.name === p.name)?.unheard).map(p => p.name);
    if (more?.length) { wake(); play('notice'); }      // a new voice message ends the photos, and is heard
    more && [...$('#people').children].forEach(b => more.includes(b.dataset.person) && b.animate(JUMP, { duration: 900, iterations: 2, easing: 'ease-in-out' }));
  };
  ws.onclose = () => {
    setTimeout(connect, 2000);
    gone ??= setTimeout(() => { lost = true; for (const k in state) delete state[k]; overlay || render(); }, PATIENCE);
  };
}
if (!sample) connect();

if (new URLSearchParams(location.search).has('failed')) {
  notice = 'Could not open it. Is the Mac awake and ClashX on?';
  history.replaceState(null, '', '/');
}
setInterval(tick, 5000); addEventListener('online', tick); addEventListener('offline', tick);
render();
