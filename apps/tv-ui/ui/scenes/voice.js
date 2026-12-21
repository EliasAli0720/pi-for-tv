// Voice messages between the child at the TV and the family. The child cannot read yet, so this page is made of pictures: the messages are
// bubbles, the newest is close and big, the older ones are further away, and the one to press next is already selected. Words are only for the parents, behind the gear.
import { $, esc, line, sample, send, state, ui } from '../core.js';
import { control, music } from '../music.js';
import { play } from '../sound.js';
import { add, label, open as phones, summary, waits } from './chats.js';
import { choose } from './faces.js';
import { command, searching } from './search.js';

const LONGEST = 60, SAMPLE = [["Mom's side", 'WeChat', 'moms-side'], ["Dad's side", 'WhatsApp', 'dads-side'], ['Mom and Dad', 'WeChat', 'mom-and-dad']];
const said = (hours, seconds, own, more) => ({ id: `s${hours}`, from_tv: own, seconds, sent: Date.now() / 1000 - hours * 3600, heard: 1, delivered: 1, kept: false, ...more });
const TALK = [said(.1, 22, false, { heard: null }), said(.2, 6, false, { heard: null }), said(1, 4, true, { delivered: null }), said(2, 9, true), said(26, 48, false, { kept: true }), said(27, 3, true), said(28, 14, false), said(50, 31, false), said(51, 5, true), said(52, 8, false), said(70, 60, false), said(71, 12, true, { kept: false })];
const people = () => sample ? SAMPLE.map(([name, app, file], i) => ({ name, app, unheard: [2, 0, 1][i], picture: `circles/${file}`, original: `circles/${file}` })) : state.voice?.people || [];
const find = name => people().find(p => p.name === name);
const when = t => {
  const d = new Date(t * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return `${days ? days === 1 ? 'yesterday' : d.toLocaleDateString('en', { day: 'numeric', month: 'long' }) : 'today'} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const me = () => state.voice?.me ? `<img src="img/${state.voice.me}.jpg" alt="">` : ICON.me;      // the child's picture, a smiley until one is chosen
const face = p => `<img src="img/${p.picture}.jpg" alt="">`;
// A circle that has no picture of its own yet shows the drawing of somebody (an error does not bubble, so it is caught on its way down)
addEventListener('error', e => { const i = e.target; if (i.tagName === 'IMG' && /img\/circles\/(?!someone)/.test(i.src)) i.src = 'img/circles/someone.jpg'; }, true);

// Drawn here, so that everything looks alike.
const svg = inside => `<svg viewBox="0 0 24 24" aria-hidden="true">${inside}</svg>`, shape = d => svg(`<path d="${d}"/>`);
const ICON = {
  play: shape('M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z'),
  star: shape('M12 2.2l3 6.2 6.8.9-5 4.7 1.3 6.8L12 17.5l-6.1 3.3 1.3-6.8-5-4.7 6.8-.9z'),
  check: shape('M9.4 19 3 12.6l2.4-2.4 4 4L18.6 5 21 7.4z'),
  dots: svg('<circle cx="4" cy="12" r="2.6"/><circle cx="12" cy="12" r="2.6"/><circle cx="20" cy="12" r="2.6"/>'),
  up: shape('M12 6l8.5 11h-17z'),
  mic: shape('M12 15.5a4 4 0 0 0 4-4v-6a4 4 0 0 0-8 0v6a4 4 0 0 0 4 4zm6.2-4a6.2 6.2 0 0 1-12.4 0H3.6a8.4 8.4 0 0 0 7.3 8.3V23h2.2v-3.2a8.4 8.4 0 0 0 7.3-8.3z'),
  gear: svg('<g fill="none" stroke="currentColor"><circle cx="12" cy="12" r="5.6" stroke-width="3.6"/><circle cx="12" cy="12" r="9" stroke-width="3.6" stroke-dasharray="3.534"/></g>'),
  me: svg('<circle cx="8.3" cy="10" r="1.5"/><circle cx="15.7" cy="10" r="1.5"/><path d="M7 14c2 3.6 8 3.6 10 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'),
};
// One message. How long it is shows in its length, the bars are only a drawing. The words are for screen readers.
const BARS = [.45, .8, 1, .6, .9, .5, .75];
function bubble(m, p, size, ok) {
  const own = m.from_tv, fresh = !own && !m.heard, n = 4 + Math.round(Math.min(60, m.seconds) / 3);
  const bars = Array.from({ length: n }, (_, i) => { const h = BARS[i % BARS.length] * 56; return `<rect x="${i * 18}" y="${30 - h / 2}" width="9" height="${h}" rx="4.5"/>`; }).join('');
  const says = [own ? 'You' : 'Family', when(m.sent), `${Math.ceil(m.seconds)} seconds`, fresh && 'new', m.kept && 'kept', own && (m.delivered ? 'sent' : waits(p.name))].filter(Boolean).join(', ');
  return {
    id: m.id, ok,
    html: `<button style="--s:${size.toFixed(3)}" class="${own ? 'own' : ''}${fresh ? ' fresh' : ''}" aria-label="${esc(says)}"><i>${own ? me() : face(p)}</i><span${fresh ? '' : ' class="glass"'}>${ICON.play}<svg class="bars" viewBox="0 0 ${n * 18 - 9} 60" style="width:${n * 1.8 - .9}em" aria-hidden="true">${bars}</svg>${m.kept ? ICON.star : ''}${own ? m.delivered ? ICON.check : ICON.dots : ''}</span></button>`,
  };
}
const SHOWN = 10;                                    // older ones leave the screen, only the stars keep them
// From far to close. However many stars there are, they end before the top of the screen.
const road = (list, p, ok) => list.map((m, i) => bubble(m, p, (list.length > SHOWN ? .84 : .87) ** (list.length - 1 - i), () => ok(m, i)));
const tool = (icon, says, ok) => ({ ok, html: `<button class="glass" aria-label="${says}">${icon}</button>` });
const who = (p, beside = '') => `<i class="glass face" data-person="${esc(p.name)}">${face(p)}</i>${beside}`;

// The circles on the home screen. The picture says who it is, the number how many messages are new.
export const circles = () => people().map(p => ({ ...p, count: p.unheard, ok: () => person(p.name) }));

const messagesOf = name => sample ? TALK : send('GET', `/voice/messages?person=${encodeURIComponent(name)}`);
const unheard = messages => messages.filter(m => !m.from_tv && !m.heard).reverse();      // in the order they were said

let refresh;                                         // loads the open person's messages again
async function person(name) {
  let messages = [], version; last = name;
  const load = async () => { version = state.voice?.version; messages = await messagesOf(name); };
  const after = async () => { await load(); ui.render(); };
  await load(); refresh = () => after().catch(() => { });
  ui.show(() => {
    const p = find(name), said = messages.slice(0, SHOWN).reverse(), fresh = unheard(messages), first = said.find(m => fresh.includes(m));
    if (!p) return { lines: [line('Family voice', 'HomeCore is not running')] };
    if (state.voice && version !== state.voice.version) { version = state.voice.version; refresh(); }      // a message came in, or went out
    return {
      aside: who(p), lines: [],
      bubbles: road(said, p, m => listen(m === first ? fresh : fresh.includes(m) ? fresh.slice(fresh.indexOf(m)) : [m], p, after)),      // the first new one also plays new ones that did not fit
      start: first ? said.indexOf(first) : Math.max(0, said.length - 1),
      tools: [...(messages.some(m => m.kept) ? [tool(ICON.star, 'Stories', () => stories(p, () => messages, after))] : []), tool(ICON.gear, 'For parents', () => parents(p))],
    };
  });
}

const theirPicture = (p, after) => choose('Their picture', `<img src="img/${p.original}.jpg" alt="">`, p.picture, async picture => { await send('PUT', '/voice/picture', { person: p.name, picture }); after?.(); });
const parents = ({ name }, title = 'For parents') => ui.show(() => {
  const p = find(name);
  return {
    title,
    lines: p ? [line(p.app, summary(p), () => phones(p)),
      line('Their picture', 'The face in this circle', () => theirPicture(p)),
      line("Your child's picture", 'Next to what your child says, in every circle', () => choose("Your child's picture", ICON.me, state.voice?.me, picture => send('PUT', '/voice/picture', { person: 'me', picture }))),
      ...(p.added ? [line('Remove this circle', 'From the home screen', () => remove(name))] : [])]
      : [line('Family voice', 'HomeCore is not running')],
  };
});

const remove = name => ui.show(() => ({
  title: 'Remove this circle',
  lines: [line('Keep', 'Changes nothing', ui.close), line('Remove', 'Its messages come back if you add the same chat again', async () => {
    await send('DELETE', `/voice/chats/circle?person=${encodeURIComponent(name)}`); ui.open('Home');
  })],
}));

// In Settings: everybody on the home screen, and one more. A new circle gets its chat first, then its picture.
export const family = () => ({
  title: 'Family circles',
  lines: people().length ? [...people().map(p => ({ ...line(label(p), p.app, () => parents(p, label(p))), id: p.name })), line('Add a circle', 'One more person or group', () => ui.show(adding))]
    : [line('Family voice', 'HomeCore is not running')],
});
const adding = () => ({ title: 'Add a circle', lines: [line('WeChat', 'One person or a group', () => add('WeChat', added)), line('WhatsApp', 'A group', () => add('WhatsApp', added))] });
async function added(name) {
  Object.assign(state, await send('GET', '/state'));      // the live connection may be a moment later
  theirPicture(find(name), () => ui.open('Home'));
}

// Messages with a star, which the child wants to hear again, for example at bedtime. They go on one after the other, because a long story comes in parts.
const stories = (p, messages, after) => ui.show(() => {
  const kept = messages().filter(m => m.kept).reverse();
  const done = async () => { await after(); if (!messages().some(m => m.kept)) ui.close(); };
  return { aside: who(p, `<div class="sign">${ICON.star}</div>`), lines: [], bubbles: road(kept, p, (m, i) => listen(kept.slice(i), p, done)), start: 0 };
});

// The TV went to another input. Films, songs and websites are paused by the Pi itself (system/homecore-bluetooth-remote.py).
let hush = () => { }, paused = false;                // paused: music that goes on afterwards
const goOn = () => { if (paused) { paused = false; control('toggle'); } };
export const away = () => hush();

// The person in the middle. The light around the picture grows with the voice, the ring shows the time. Without a person it is a microphone, for a command.
function circle(p, own) {
  document.body.insertAdjacentHTML('beforeend', `<div id="voice"${p ? '' : ' class="words"'}><div><svg class="time" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="49"/><circle cx="50" cy="50" r="49" pathLength="100"/></svg><b>${p ? '' : ICON.mic}</b>${p ? `<i>${own ? me() : face(p)}</i>` : ''}</div><p role="status"></p></div>`);
  const el = $('#voice'), dot = el.querySelector('b'), ring = el.querySelector('circle + circle');
  if (music.playing) { paused = true; control('pause'); }
  hush = () => paused = false;                       // so that the music does not start again there
  return {
    level: v => dot.style.transform = `scale(${.7 + Math.min(1, v) * .3})`,
    time: part => ring.style.strokeDasharray = `${Math.min(1, part) * 100} 100`,
    sign: (...icons) => el.querySelector('p').innerHTML = icons.join(''),
    close(more) { hush = () => { }; el.remove(); ui.overlay(null); if (!more) goOn(); },      // more: another circle follows
  };
}
// Calls draw(level 0 to 1) several times a second until the returned function is called.
function loudness(audio, source, draw) {
  const meter = audio.createAnalyser(), data = new Float32Array(meter.fftSize = 1024);
  source.connect(meter);
  const timer = setInterval(() => { meter.getFloatTimeDomainData(data); draw(Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length) * 5); }, 80);
  return () => { clearInterval(timer); audio.close(); };
}

// The microphone button of the remote. Held, it records for the person on the screen. Pressed shortly, it plays what is new.
// The sound goes from the remote to HomeCore, this screen only says for whom and shows the circle.
// In the app row and on the search screen the words are a command: HomeCore writes them down, and command() of search.js does what they say.
const HELD = 400;                                    // milliseconds. Before that it may be a short press, which should not look like a recording
let last, talking, player;                           // who was opened last, the button that is down, and the messages that are playing
export function talk(news) {
  if (news.start) {
    talking?.end();
    if (document.hidden || ui.busy() && !player) return;      // music or a film is on the screen
    const p = player?.p || find($('#aside [data-person], #people .on')?.dataset.person) || find(last) || people()[0];
    if (!p) return;
    const words = !player && (ui.zone() === 'rail' || searching());
    if (!words) last = p.name;
    send('PUT', '/voice/to' + (words ? '' : `?person=${encodeURIComponent(p.name)}`)).catch(() => { });
    const begun = performance.now();
    let view, timer, open, quiet;                    // open: the sign is up and the child heard that the TV listens
    const show = () => {
      player?.stop(true);                            // an answer, while the message still plays
      view = circle(words ? null : p); if (!words) view.sign(ICON.mic);
      timer = setInterval(() => view.time((performance.now() - begun) / 1000 / LONGEST), 200);
      ui.overlay(key => { if (key === 'Escape') talking?.end(); });
    };
    const held = setTimeout(() => { show(); open = true; play('listen'); }, HELD);
    let over = setTimeout(() => talking?.end(), (LONGEST + 10) * 1000);      // in case the end never arrives
    const stop = () => { clearTimeout(held); clearTimeout(over); clearInterval(timer); clearTimeout(quiet); };
    const shut = () => { if (open) { open = false; play('heard'); } };      // always last, so that the sign leaves even without the sound
    talking = {
      // Writing the words down takes seconds, and nothing says that the button came up: the loudness just ends.
      p, level(v) { view?.level(v); if (words && open) { clearTimeout(quiet); quiet = setTimeout(() => { view.level(0); view.sign(ICON.dots); shut(); }, 600); } },
      end(more) { stop(); talking = null; view?.close(more); shut(); },
      later(...signs) { stop(); if (!view) { show(); clearInterval(timer); } view.level(0); view.sign(...signs); over = setTimeout(() => talking?.end(), 1800); shut(); },
    };
  } else if (!talking) return;
  else if (news.saved) { talking.later(ICON.check); refresh?.(); }
  else if (news.text) { talking.end(); command(news.text); }
  else if ('text' in news || news.problem) talking.later(esc(news.problem || 'Hold the button, talk, then let go'));
  else if (news.level === null) short();
  else talking.level(news.level);
}
async function short() {
  if (player) return talking.end();                  // it plays already
  const p = [talking.p, ...people()].find(p => p.unheard);
  if (!p) return talking.later(ICON.mic, 'Hold longer');
  talking.end(true);
  // On this person's page, so that an answer goes to the right family.
  if ($('#aside [data-person]')?.dataset.person !== p.name) { ui.open('Home'); await person(p.name); }
  const fresh = unheard(await messagesOf(p.name));
  if (fresh.length && !ui.busy()) listen(fresh, p, refresh); else goOn();
}

// Plays one message after the other.
async function listen(queue, p, after) {
  const own = queue[0].from_tv, view = circle(p, own);
  const sound = new Audio(), audio = new AudioContext(), source = audio.createMediaElementSource(sound);
  source.connect(audio.destination);
  const quiet = loudness(audio, source, view.level);
  let message, over = false, waiting = false;
  const hint = () => own ? view.sign() : view.sign(ICON.up, `<i${message.kept ? ' class="kept"' : ''}>${ICON.star}</i>`);      // Up gives it a star
  hush = () => { waiting = true; sound.pause(); view.sign(ICON.play); };
  const heard = async () => { if (!message.from_tv) await send('PUT', `/voice/messages/${message.id}/heard`).catch(() => { }); };
  const keep = async () => {
    const m = message, turn = () => { m.kept = !m.kept; hint(); };
    turn();
    await Promise.all([heard(), send(m.kept ? 'PUT' : 'DELETE', `/voice/messages/${m.id}/kept`).catch(turn)]);
  };
  const next = () => { message = queue.shift(); hint(); sound.src = `/api/voice/messages/${message.id}/sound`; sound.play().catch(() => { }); };
  const stop = async more => {
    if (over) return;
    over = true; player = null; sound.pause(); quiet(); view.close(more);
    if (sound.currentTime > message.seconds / 2) await heard();
    await after().catch(() => { });
  };
  player = { p, stop };
  sound.ontimeupdate = () => view.time(sound.currentTime / message.seconds);
  sound.onended = async () => { if (!queue.length) return stop(); await heard(); if (!over) next(); };
  sound.onerror = () => { view.sign('Does not play'); };
  ui.overlay(key => {
    if (key === 'Enter' && waiting) { waiting = false; hint(); sound.play().catch(() => { }); }
    else if (key === 'Enter' || key === 'Escape') stop();
    else if (key === 'ArrowUp' && !own && !waiting) keep();
  });
  next();
}
