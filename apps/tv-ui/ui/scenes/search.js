// One search for everything: the Pi's own films, music and photos, and each app's search. The words come from the remote's microphone,
// held in the app row or on this screen (talk() in voice.js), or from a phone.
import { $, line, sample, send, span, state, ui } from '../core.js';
import { apps, arrange } from '../apps.js';
import { music, photos, title, video } from './player.js';

// What a spoken sentence means. Dictation splits and bends names. They are compared without spaces ("net flix", "you tube", "disney plus"),
// so only other spellings stand here.
const HEARD = {
  Netflix: 'netflicks, netflex, net fix, next flicks', YouTube: 'u tube, you tub, youtube tv', 'Disney+': 'disney, disney pass, dizzy plus',
  'Prime Video': 'prime, amazon, amazon prime, amazon prime video, amazon video, prime videos', 'Apple TV': 'apple tv plus, apple tee vee, apple television',
  Spotify: 'spotty fi, spot a fi', 'Apple Music': 'apple musics',
};
const LOOSE = ['disney', 'prime', 'amazon'];         // an app only alone or after "on": "prime suspect" is a film
const SECTIONS = { Home: 'home screen, go home', Entertainment: 'entertainments', HomeCore: '', Focus: '', Network: 'networks', Settings: 'setting' };
const OPEN = /^(open|go to|start|launch|switch to|show me) (.+)/, FIND = /^(play|find|search for|search|watch|look for|put on) (.+)/;
const ON = ['on', 'in', 'from', 'at', 'with', 'using'];
// Small letters without accents and signs. Only the accents of Latin letters go, so that other scripts stay whole.
const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().replace(/['’]/g, '').replace(/\+/g, ' plus ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const squash = s => plain(s).replace(/^(on |in )?(the )?| app$/g, '').replace(/ /g, '');      // "the netflix app", "on you tube"
const table = (names, heard) => new Map(names.flatMap(n => [n, ...(heard[n] || '').split(', ')].filter(Boolean).map(h => [squash(h), n])));
const SECTION = table(Object.keys(SECTIONS), SECTIONS);

// apps: [{ name, hidden }], also the hidden ones. Answers { section }, { app, words, hidden } with words only for a search in that app, or { words } for the search of everything.
export function parse(text, apps) {
  const known = table(apps.map(a => a.name), HEARD), named = words => known.get(squash(words.join(' ')));
  const out = (app, words) => ({ app, ...words && { words }, ...apps.find(a => a.name === app).hidden && { hidden: true } });
  const said = plain(text).replace(/^(please |can you |could you |i want to )+/, '').replace(/ please$/, '');
  const find = said.match(FIND), words = (find || said.match(OPEN) || [0, 0, said])[2].split(' ');
  if (!find && SECTION.has(squash(said.replace(OPEN, '$2')))) return { section: SECTION.get(squash(said.replace(OPEN, '$2'))) };      // "watch home" is a film
  if (named(words)) return out(named(words));
  for (let i = words.length - 2; i > 0; i--)         // "bluey on netflix"
    if (ON.includes(words[i]) && named(words.slice(i + 1))) return out(named(words.slice(i + 1)), words.slice(0, i).join(' '));
  for (let i = words.length - 1; i > 0; i--)         // "netflix bluey", "you tube for wheels on the bus": the longest name first
    if (named(words.slice(0, i)) && !LOOSE.includes(squash(words.slice(0, i).join(' ')))) return out(named(words.slice(0, i)), words.slice(i).join(' ').replace(/^(search for|search|for|play|find|watch)( |$)/, ''));
  return { words: said === 'search' ? '' : words.join(' ') };
}

// The address of an app's own search. The screens of the extension read the words after #homecore-search, YouTube has its own way, Spotify has none.
const there = (a, words) => a.name === 'YouTube' ? `https://www.youtube.com/tv#/search?q=${encodeURIComponent(words)}` : a.name === 'Spotify' ? '' : `${a.url}#homecore-search=${encodeURIComponent(words)}`;

const last = () => JSON.parse(localStorage.searches || '[]');      // the last five that led somewhere, the newest first
const keep = words => localStorage.searches = JSON.stringify([words, ...last().filter(w => w !== words)].slice(0, 5));
export const searching = () => !!$('#aside .search');              // this screen is open

// A file of the Pi plays among the others in its folder, a film asks where to start, as in media.js.
async function start(path) {
  const at = path.lastIndexOf('/'), folder = path.slice(0, at), kind = path.split('/')[0];
  const { files } = await send('GET', `/media/list?path=${encodeURIComponent(folder)}`), i = files.findIndex(f => f.name === path.slice(at + 1)), f = files[i];
  if (!f) throw new Error('This file is gone');
  if (kind === 'Music' || kind === 'Photos') return (kind === 'Music' ? music : photos)(folder, files.map(f => f.name), i);
  const play = from => video(path, from, () => ui.render());
  if (!f.left_s) return play(0);
  ui.show(() => ({
    photo: 'entertainment', title: title(f.name), aside: '<i class="media"></i>',
    lines: [line('Continue', f.left_s < 60 ? 'Less than a minute left' : `${span(Math.round(f.left_s / 60))} left`, () => { ui.close(); play(f.position_s); }), line('Start again', '', () => { ui.close(); play(0); })],
  }));
}
async function browse(path) {
  const { folders, files } = await send('GET', `/media/list?path=${encodeURIComponent(path)}`);
  const lines = [...folders.map(f => line(f.name, '', () => browse(`${path}/${f.name}`))), ...files.map(f => line(title(f.name), '', () => start(`${path}/${f.name}`)))];
  ui.show(() => ({ photo: 'entertainment', title: path.split('/').pop(), aside: '<i class="media"></i>', lines: lines.length ? lines : [line('Nothing here yet')] }));
}

let asked = 0;                                       // only the newest words open the screen, however long the Pi looks through its files
async function open(words, spoken) {
  const mine = ++asked, used = () => { if (spoken) keep(words); };      // what somebody typed is never kept
  const found = words && !sample ? await send('GET', `/media/search?q=${encodeURIComponent(words)}`).catch(() => []) : [];
  if (mine !== asked || ui.busy()) return;
  if ($('#aside .search.words')) ui.close();         // new words take the place of the old ones
  ui.show(() => {
    if (!words) return {
      photo: 'entertainment', title: 'Search', aside: '<i class="search"></i>',
      lines: [line('Say it', 'Hold the microphone button and say a name'), line('Type it on a phone', 'Settings, Phones', async () => ui.show((await import('./phone.js')).phones)),
        ...last().map(w => line(w, 'Search again', () => open(w, true)))],
    };
    const lines = [
      ...found.map(({ path, folder }) => line(folder ? path.split('/').pop() : title(path.split('/').pop()), `${folder ? 'Folder in' : 'In'} ${path.split('/').slice(0, -1).join(', ')}`, () => { used(); return folder ? browse(path) : start(path); })),
      ...apps().filter(a => there(a, words)).map(a => line(a.name, `Search there for ${words}`, () => { used(); ui.launch({ name: a.name, url: there(a, words) }); })),
    ];
    return { photo: 'entertainment', title: words, aside: '<i class="search words"></i>', lines: lines.length ? lines : [line('Nothing to search in', 'All apps are hidden. Settings, Apps shows them again')] };
  });
}

// { text, enter } from a phone, see apps/api/phone.py. Not over a film, photos or a voice message. The Pi's own music ends as with Back.
export function typed({ text }) {
  const words = String(text ?? '').trim().slice(0, 80);
  if (!words) return;
  if ($('#player.music')) dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  if (!ui.busy()) open(words);
}

// What somebody said into the remote.
export function command(text) {
  const { section, app, words, hidden } = parse(text, [...apps(), ...(state.dashboard?.apps || []).filter(a => a.hidden)]);
  if (section) return ui.open(section);
  if (!app) return open(words.slice(0, 80), true);
  if (hidden) return ui.show(() => ({ photo: 'entertainment', title: `${app} is hidden`, lines: [line('Show it again', 'In the list of apps', () => { ui.close(); ui.show(arrange); })] }));
  const a = apps().find(a => a.name === app), url = words && there(a, words);
  if (url) keep(words);
  ui.launch(url ? { name: app, url } : a);           // Spotify has no search from here, so it just opens
}

export const entry = () => [line('Search', 'In every app and in your own films, music and photos', () => open(''))];      // the line in Entertainment
