// A light Apple Music for the remote. Apple's own page is made for a mouse and heavy for the Pi, so it stays hidden and only plays the music.
// Everything here goes through the player of that page (MusicKit) and the account that is signed in there. Signed out, Apple's page shows, to sign in.
(() => {          // nothing here may replace the page's own names, such as window.open
const root = document.documentElement;
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const art = (a, size) => a?.url?.replace('{w}', size).replace('{h}', size).replace('{f}', 'jpg').replace('{c}', 'bb') ?? '';
const clock = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;

const back = el('img', { id: 'back' }), find = el('button', { id: 'find', textContent: 'Search' }), playing = el('button', { id: 'playing' }), view = el('div', { id: 'view' });
const screen = el('div', { id: 'homecore' }, back, el('header', {}, el('b', { textContent: 'Apple Music' }), find, playing), view);
root.append(screen); root.setAttribute('homecore', '');

let kit, page, pages = [];          // a page is { node, move(x, y), ok(), shown() }. Back returns to the one before.
function open(p) { if (page) pages.push(page); show(p); }
function show(p) { for (const b of [find, playing]) b.classList.remove('on'); page = p; view.replaceChildren(p.node); p.shown?.(); }
const message = text => ({ node: el('p', { className: 'message', textContent: text }), move() { }, ok() { } });
show(message('Opening Apple Music…'));

const get = async (path, params = {}) => (await kit.api.music(path, { l: 'en-US', ...params })).data;
const kind = item => item.type.replace('library-', '').replace(/s$/, '');
const playable = item => item?.attributes?.name && ['album', 'playlist', 'station'].includes(kind(item));

// Start: rows of covers
async function start() {
  const row = (title, items) => ({ title, items: (items || []).filter(playable) }), none = () => ({ data: [] });
  const [recent, forYou, playlists, added] = await Promise.all([get('/v1/me/recent/played', { limit: 10 }).catch(none), get('/v1/me/recommendations', { limit: 8 }).catch(none),
    get('/v1/me/library/playlists', { limit: 50 }).catch(none), get('/v1/me/library/recently-added', { limit: 25 }).catch(none)]);
  const rows = [row('Recently played', recent.data), row('Your playlists', playlists.data), row('Recently added', added.data),
    ...forYou.data.map(r => row(r.attributes.title?.stringForDisplay || 'For you', r.relationships?.contents?.data))].filter(r => r.items.length);
  if (!rows.length) return message('Apple Music sent no music. Press Back and open it again.');
  const cover = item => el('button', {}, el('img', { src: art(item.attributes.artwork, 300), loading: 'lazy', alt: '' }), el('span', { textContent: item.attributes.name }));
  const lines = rows.map(r => el('section', {}, el('h2', { textContent: r.title }), el('div', {}, ...r.items.map(cover))));
  const at = rows.map(() => 0); let y = 0, top = 0;                                       // y = -1 is the line at the top: search and the playing song
  const list = el('div', { id: 'rows' }, ...lines);
  const draw = () => {
    screen.querySelectorAll('.on').forEach(e => e.classList.remove('on'));
    if (y < 0) return [find, playing][top].classList.add('on');
    const x = at[y], covers = lines[y].lastChild;
    covers.children[x].classList.add('on');
    covers.style.transform = `translateX(${-29 * Math.max(0, x - 4)}rem)`;
    list.style.transform = `translateY(${-43 * y}rem)`;
    lines.forEach((l, i) => l.classList.toggle('past', i < y));
    back.src = art(rows[y].items[x].attributes.artwork, 60);
  };
  return {
    node: list, shown: draw,
    move(dx, dy) {
      y = Math.max(-1, Math.min(rows.length - 1, y + dy));
      if (y < 0) top = playing.textContent ? Math.max(0, Math.min(1, top + dx)) : 0;
      else if (dx) at[y] = Math.max(0, Math.min(rows[y].items.length - 1, at[y] + dx));
      draw();
    },
    ok() {
      if (y < 0) return open(top ? player() : search());
      const item = rows[y].items[at[y]];
      if (kind(item) === 'station') play(item); else open(songs(item));
    },
  };
}

// One album, playlist or artist: cover on the left, songs on the right
function songs(item) {
  const a = item.attributes, list = el('div', { id: 'songs' }), frame = el('div', { id: 'frame' }, list);
  const artist = kind(item) === 'artist'; let ids;                                       // an artist is played as the list of the best-known songs
  const node = el('div', { id: 'detail' }, el('div', {}, el('img', { src: art(a.artwork, 600), alt: '', className: kind(item) }), el('h1', { textContent: a.name }), el('p', { textContent: a.artistName || a.curatorName || (artist ? 'Best-known songs' : '') })), frame);
  let y = 0, actions = [];
  const line = (name, detail, run) => { actions.push(run); list.append(el('button', {}, el('b', { textContent: name }), el('span', { textContent: detail }))); };
  const draw = () => {
    [...list.children].forEach((e, i) => e.classList.toggle('on', i === y));
    list.style.transform = `translateY(${-8.8 * Math.max(0, Math.min(y - 4, actions.length - 9))}rem)`;
  };
  const what = () => artist ? { id: item.id, type: 'artists', ids } : item;
  line('Play', '', () => play(what())); line('Shuffle', '', () => play(what(), 0, true));
  get(item.href.split('?')[0] + (artist ? '/view/top-songs' : '/tracks'), { limit: artist ? 30 : 100 }).then(
    r => { ids = r.data.map(t => t.id); r.data.forEach((t, i) => line(t.attributes.name, (artist ? t.attributes.albumName : t.attributes.artistName) || '', () => play(what(), i))); },
    () => list.append(el('p', { textContent: 'The songs did not load. Play still works.' })));
  return {
    node, move(_, dy) { y = Math.max(0, Math.min(actions.length - 1, y + dy)); draw(); }, ok() { actions[y](); },
    shown() { back.src = art(a.artwork, 60); draw(); },
  };
}

// Search: letters on the left, what Apple finds on the right. Holding the microphone button writes the words, from any page here.
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'Space', 'Delete', 'Clear'], KINDS = { song: 'Song', album: 'Album', playlist: 'Playlist', artist: 'Artist' };
const recent = () => JSON.parse(localStorage.homecoreSearches || '[]');
function search() {
  const mic = el('i'), text = el('b'), field = el('div', { id: 'field' }, mic, text), hint = el('p');
  const keys = LETTERS.map(t => el('button', { textContent: t })), list = el('div', { id: 'results' });
  mic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6.2-3.8a.9.9 0 0 0-1.8 0 4.4 4.4 0 0 1-8.8 0 .9.9 0 0 0-1.8 0 6.2 6.2 0 0 0 5.3 6.130V20H8.7a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8h-2.4v-2.670a6.2 6.2 0 0 0 5.3-6.130z"/></svg>';
  const node = el('div', { id: 'search' }, el('div', {}, field, el('div', { className: 'keys' }, ...keys), hint), el('div', { id: 'frame' }, list));
  let term = '', found = [], key = 0, y = -1, timer, quiet, loud;                         // y = -1: the letters are selected
  const draw = () => {
    text.textContent = term || 'Search'; text.scrollLeft = text.scrollWidth; field.classList.toggle('empty', !term);
    keys.forEach((e, i) => e.classList.toggle('on', y < 0 && i === key));
    list.querySelectorAll('button').forEach((e, i) => e.classList.toggle('on', i === y));
    list.style.transform = `translateY(${-11.6 * Math.max(0, Math.min(y - 3, found.length - 7))}rem)`;
  };
  // With no letters: the last searches. They are found again with OK.
  const before = () => {
    found = recent().map(words => ({ words }));
    list.replaceChildren(...(found.length ? [el('h2', { textContent: 'Last searches' }), ...found.map(f => el('button', {}, el('b', { textContent: f.words })))]
      : [el('p', { textContent: 'Hold the microphone button and say a song, for example Yellow by Coldplay.' })]));
  };
  const look = async () => {
    const asked = term.trim();
    if (!asked) { before(); y = Math.min(y, -1); return draw(); }
    const r = (await get(`/v1/catalog/${kit.storefrontCountryCode}/search`, { term: asked, types: 'songs,artists,albums,playlists', with: 'topResults', limit: 6 }).catch(() => ({}))).results;
    if (asked !== term.trim()) return;                                                    // more letters came in the meantime
    const all = ['topResults', 'top', 'songs', 'artists', 'albums', 'playlists'].flatMap(t => r?.[t]?.data ?? []).filter(f => KINDS[kind(f)] && f.attributes?.name);
    found = all.filter((f, i) => all.findIndex(o => o.id === f.id) === i);
    list.replaceChildren(...found.map(f => el('button', {}, el('img', { src: art(f.attributes.artwork, 180), alt: '', className: kind(f) }),
      el('span', {}, el('b', { textContent: f.attributes.name }), el('i', { textContent: [KINDS[kind(f)], f.attributes.artistName || f.attributes.curatorName].filter(Boolean).join(', ') })))));
    if (!found.length) list.append(el('p', { textContent: r ? 'Nothing found.' : 'Apple Music does not answer.' }));
    back.src = art(found[0]?.attributes.artwork, 60) || back.src;
    draw();
  };
  const write = words => { term = words; y = -1; draw(); return look(); };
  // A word at the end that was understood wrong finds no song, so it goes away.
  // The name after "by" is understood wrong more often than the title, so a song with this title goes first.
  const plain = words => words.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim();
  const song = title => found.findIndex(f => kind(f) === 'song' && !/karaoke|originally|tribute|made famous/i.test(f.attributes.name) && `${plain(f.attributes.name)} `.startsWith(`${plain(title)} `));
  const spoken = async said => {
    let words = said;
    await write(words);
    const title = said.slice(0, Math.max(0, said.lastIndexOf(' by ')));
    if (title && song(said) < 0 && song(title) < 0 && term === said) {
      await write(words = title);
      if (song(title) < 0 && term === title) await write(words = said);
    }
    while (!found.some(f => kind(f) === 'song') && term === words && words.includes(' ')) await write(words = words.slice(0, words.lastIndexOf(' ')));
    if (!found.length || term !== words) return;
    const i = title && song(said) < 0 ? song(title) : 0;
    if (i > 0) { found.unshift(...found.splice(i, 1)); list.prepend(list.children[i]); back.src = art(found[0].attributes.artwork, 60); }
    y = 0; draw();
  };
  const say = (words, now) => { hint.textContent = words; field.classList.toggle('hears', !!now); if (!now) mic.style.transform = ''; };
  const volume = v => { if (v === undefined ? loud !== undefined : loud === undefined) { const before = kit.volume; kit.volume = v ?? loud; loud = v === undefined ? undefined : before; } };
  before(); say('Or hold the microphone button and talk');
  return {
    node, shown: draw,
    // The microphone button: start, how loud it is, then the words. The sound goes from the remote to HomeCore, only the words come here.
    hear(news) {
      clearTimeout(quiet);
      if (news.start) { volume(.1); say('Listening', true); }
      else if (news.level > 0 || news.level === 0) { mic.style.transform = `scale(${1 + Math.min(1, news.level) * .7})`; quiet = setTimeout(() => say('One moment', true), 700); }
      else {
        volume(); say(news.problem || (news.text ? 'Or hold the microphone button and talk' : 'Hold the button, talk, then let go'));
        if (news.text) spoken(news.text);
      }
    },
    move(dx, dy) {
      const wide = key >= 36, column = wide ? (key - 36) * 2 : key % 6;                    // six letters in a row, the last row has three wide keys
      if (y >= 0) y = dx < 0 ? -1 : Math.max(0, Math.min(found.length - 1, y + dy));
      else if (dx > 0 && (wide ? key === 38 : column === 5)) { if (found.length) y = 0; }
      else if (dx) key = Math.max(wide ? 36 : key - column, key + dx);
      else if (dy > 0 && !wide) key = key >= 30 ? 36 + Math.floor(column / 2) : key + 6;
      else if (dy < 0) key = wide ? 30 + column : Math.max(column, key - 6);
      draw();
    },
    ok() {
      if (y >= 0) {
        if (found[y].words) return write(found[y].words);
        localStorage.homecoreSearches = JSON.stringify([term.trim(), ...recent().filter(t => t.toLowerCase() !== term.trim().toLowerCase())].slice(0, 6));
        return kind(found[y]) === 'song' ? play(found[y]) : open(songs(found[y]));
      }
      const k = LETTERS[key];
      term = k === 'Clear' ? '' : k === 'Delete' ? term.slice(0, -1) : term + (k === 'Space' ? ' ' : term && !term.endsWith(' ') ? k.toLowerCase() : k);
      draw(); clearTimeout(timer); timer = setTimeout(look, 400);
    },
  };
}
addEventListener('homecore-talk', e => {
  const news = JSON.parse(e.detail);
  if (!kit?.isAuthorized) return;
  if (news.start && !page.hear) open(search());
  page.hear?.(news);
});

// The playing song
let problem = '';
function player() {
  const cover = el('img', { alt: '' }), title = el('h1'), artist = el('p'), bar = el('i'), time = el('p', { className: 'time' });
  const buttons = ['Previous', 'Pause', 'Next'].map(t => el('button', { textContent: t }));
  const node = el('div', { id: 'player' }, cover, el('div', {}, title, artist, el('div', { className: 'bar' }, bar), time, el('div', { className: 'buttons' }, ...buttons)));
  let x = 1;
  const self = {
    node, update() {
      const now = kit.nowPlayingItem, a = now?.attributes ?? {}, src = art(a.artwork, 800);
      if (cover.src !== src) { cover.src = src; back.src = art(a.artwork, 60); }
      title.textContent = problem || a.name || 'Starting…'; artist.textContent = problem ? '' : [a.artistName, a.albumName].filter(Boolean).join(', ');
      bar.style.transform = `scaleX(${kit.currentPlaybackDuration ? kit.currentPlaybackTime / kit.currentPlaybackDuration : 0})`;
      time.textContent = kit.currentPlaybackDuration ? `${clock(kit.currentPlaybackTime)} of ${clock(kit.currentPlaybackDuration)}` : '';
      buttons[1].textContent = kit.isPlaying ? 'Pause' : 'Play';
      buttons.forEach((b, i) => b.classList.toggle('on', i === x));
    },
    shown() { self.update(); },
    move(dx) { x = Math.max(0, Math.min(2, x + dx)); self.update(); },
    ok() { [() => kit.skipToPreviousItem(), toggle, () => kit.skipToNextItem()][x](); },
  };
  return self;
}
const toggle = () => kit.isPlaying ? kit.pause() : kit.play();

async function play(item, startWith = 0, shuffle = false, behind) {                        // behind: { seconds }, started from HomeCore
  problem = ''; open(player());
  try {
    localStorage.homecore = JSON.stringify({ item: { id: item.id, type: item.type, ids: item.ids }, shuffle });
    kit.storefrontId = kit.storefrontCountryCode; kit.previewOnly = false;      // Apple's page can show the store of the country it is opened in, where an account of another store gets only previews
    kit.shuffleMode = shuffle ? 1 : 0;
    await kit.setQueue(item.ids ? { songs: item.ids, startWith } : { [kind(item)]: item.id, startWith });
    if (behind) dispatchEvent(new Event('homecore-show'));                                // Chromium loads the first sound only while the page is visible
    await kit.play();
    if (behind?.seconds) await kit.seekToTime(behind.seconds);
  } catch (e) { problem = 'This did not play. Press Back and try another one.'; console.error('HomeCore music:', e); }
  page.update?.(); tell(true);
  if (behind) goHome();
}

// The small player in HomeCore: it gets the song, and its buttons arrive here. The place in the song is remembered for the next start.
let last;
function tell(always) {
  const a = kit?.nowPlayingItem?.attributes;
  if (problem) return dispatchEvent(new CustomEvent('homecore-state', { detail: JSON.stringify({ failed: true }) }));
  if (!a) return;
  const state = JSON.stringify({ app: 'Apple Music', title: a.name, artist: a.artistName, art: art(a.artwork, 300), playing: kit.isPlaying });
  if (state !== last || always) dispatchEvent(new CustomEvent('homecore-state', { detail: last = state }));
}
function remember() {
  const saved = JSON.parse(localStorage.homecore || 'null');
  if (saved && kit.isPlaying) localStorage.homecore = JSON.stringify({ ...saved, index: kit.nowPlayingItemIndex, seconds: Math.floor(kit.currentPlaybackTime) });
}
function resume() {
  const saved = JSON.parse(localStorage.homecore || 'null');
  if (saved) play(saved.item, saved.shuffle ? 0 : saved.index, saved.shuffle, { seconds: saved.shuffle ? 0 : saved.seconds });
  else { problem = 'Choose some music first.'; tell(); problem = ''; }
}
const COMMANDS = { state: () => tell(true), toggle: () => kit.nowPlayingItem ? toggle() : resume(), pause: () => kit.isPlaying && kit.pause(), next: () => kit.skipToNextItem(), previous: () => kit.skipToPreviousItem() };
addEventListener('homecore-do', e => { if (kit) COMMANDS[e.detail]?.(); });
const goHome = () => dispatchEvent(new Event('homecore-home'));
let resuming = location.hash === '#homecore-play';   // started by Play in HomeCore, behind its screen
let wanted = location.hash.match(/^#homecore-search=(.+)/)?.[1];      // opened by HomeCore's search, with these words

// The remote
const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const MEDIA = { MediaPlayPause: toggle, MediaPlay: toggle, MediaPause: toggle, MediaStop: () => kit.pause(), MediaTrackNext: () => kit.skipToNextItem(), MediaTrackPrevious: () => kit.skipToPreviousItem() };
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  const goBack = ['BrowserBack', 'GoBack', 'Escape'].includes(e.key);
  if (!root.hasAttribute('homecore') || !(goBack || e.key === 'Enter' || KEYS[e.key] || MEDIA[e.key])) return;
  e.preventDefault();
  if (!goBack) e.stopImmediatePropagation();          // content.js must see a held Back
  if (type === 'keyup' || (e.repeat && !KEYS[e.key])) return;
  if (KEYS[e.key]) page.move(...KEYS[e.key]);
  else if (e.key === 'Enter') page.ok();
  else if (!goBack) { if (kit) MEDIA[e.key](); }
  else if (pages.length) show(pages.pop());
  else goHome();
}, true);

// Waits for Apple's player
async function begin() {
  root.toggleAttribute('homecore', kit.isAuthorized);
  if (!kit.isAuthorized) { if (resuming) dispatchEvent(new Event('homecore-show')); return resuming = false; }
  pages = []; page = undefined; show(message('Opening Apple Music…')); show(await start());
  if (resuming) resume();
  resuming = false;
  if (wanted) { open(search()); page.hear({ text: decodeURIComponent(wanted) }); wanted = ''; }      // found like spoken words
}
const waiting = setInterval(() => {
  try { kit = window.MusicKit?.getInstance(); } catch { }
  if (!kit) return;
  clearInterval(waiting);
  kit.addEventListener('authorizationStatusDidChange', begin);
  for (const event of ['nowPlayingItemDidChange', 'playbackStateDidChange', 'playbackTimeDidChange']) kit.addEventListener(event, () => {
    const a = kit.nowPlayingItem?.attributes;
    playing.textContent = a ? `${a.name}, ${a.artistName}` : '';
    page.update?.(); tell();
  });
  setInterval(remember, 5000);
  begin();
}, 200);
setTimeout(() => { if (!kit) show(message('Apple Music does not answer. Press Back and try again.')); }, 60000);
})();
