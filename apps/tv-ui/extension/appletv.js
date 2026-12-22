// Apple TV for the remote, laid out like Apple's own TV app. Apple's page is made for a mouse, so it stays hidden.
// Tabs, rows, pages and search come from the service Apple's page asks itself (tv.apple.com/api/uts), with that page's settings and account.
// Films play in Apple's own player (MusicKit) on a full screen of ours. Signed out, Apple's page shows, to sign in.
// What it tells HomeCore and hears from it: "What a streaming screen tells HomeCore" in docs/MODULE_GUIDE.md.
(() => {          // nothing here may replace the page's own names, such as window.open
const root = document.documentElement, APP = 'Apple TV';
// HomeCore's wish at the end of the address: #homecore-watch plays the series or film of this address at once, #homecore-search=words searches,
// #homecore-check is the nightly check in a hidden tab, where nothing may play: not our film, not a preview of Apple's page.
let [, wish, words] = location.hash.match(/#homecore-(watch|search|check)(?:=(.*))?$/) ?? [];
const wished = location.pathname.match(/\/(show|movie)\/(?:.*\/)?(umc\.[\w.]+)/);
if (wish === 'check') addEventListener('play', e => e.target.pause(), true);
const tell = (name, detail) => dispatchEvent(new CustomEvent('homecore-' + name, { detail: JSON.stringify(detail) }));
let prefs = {}, well;          // the family's choices, and what HomeCore last heard about this screen
const know = p => { try { prefs = JSON.parse(p); } catch { } };
know(root.dataset.homecorePrefs); addEventListener('homecore-prefs', e => know(e.detail));
const health = (ok, signed_in, reason = '') => { const now = [ok, signed_in, reason].join(); if (now !== well) { well = now; tell('health', { app: APP, ok, signed_in, reason }); } };
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const art = (image, w, h, f = 'jpg') => image?.url?.replace('{w}', w).replace('{h}', h).replace('{c}', 'sr').replace('{f}', f) ?? '';
// Apple sends posters and wide pictures under changing names: the first one of the right shape is taken.
const WIDE = ['shelfImageBackground', 'contentImage16X9', 'contentImage', 'transitionImage', 'shelfItemImage', 'coverArt16X9', 'posterArt'], TALL = ['posterArt', 'shelfItemImage', 'contentImageTall'];
function picture(item, w = 384, h = 216) {
  const i = item?.images ?? {}, all = (item?.type === 'Episode' ? ['contentImage', 'shelfItemImage', ...WIDE] : w > h ? WIDE : TALL).map(k => i[k]).filter(p => p?.url);
  return art(all.find(p => p.width > p.height === w > h) ?? all[0], w, h);
}
const clock = s => { s = Math.floor(s || 0); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const span = s => !s ? '' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const year = item => item?.releaseDate ? new Date(item.releaseDate).getFullYear() : '';
// Where watching stopped: Apple's player starts a video where its playEvent says, so "from the beginning" leaves it out.
const watched = v => { const e = v?.playEvent; return e && !e.isDone && e.playCursorInSeconds > 0 ? Math.min(1, e.playCursorInSeconds / (e.mediaLengthInSeconds || v.duration || 1)) : 0; };
const left = v => `${span((v.playEvent.mediaLengthInSeconds || v.duration) - v.playEvent.playCursorInSeconds)} left`;

// Apple's page sends its settings with every question; the newest are kept, to ask the same way (one of them changes every 2 hours).
// Until the page has asked something, they come from the data Apple puts in the page itself. Apple's script takes that data out once it has
// read it, and the page of a series or a film asks nothing by itself, so it is read as soon as the page is all there.
const SETTINGS = ['caller', 'locale', 'pfm', 'sf', 'utscf', 'utsk', 'v'];
const pageFetch = window.fetch;
let asked, learn; const learned = new Promise(r => learn = r);
window.fetch = function (input, init) {
  let url; try { url = new URL(String(input?.url ?? input), location.href); } catch { }
  const at = url?.pathname.indexOf('/uts/v3/') ?? -1;
  if (at >= 0 && url.searchParams.has('utsk')) learn(asked = { base: url.origin + url.pathname.slice(0, at + 8), params: SETTINGS.filter(k => url.searchParams.has(k)).map(k => [k, url.searchParams.get(k)]),
    init: { headers: init?.headers ?? input?.headers, credentials: init?.credentials ?? input?.credentials } });
  return pageFetch.apply(this, arguments);
};
function fromPage() {
  const data = document.getElementById('serialized-server-data')?.textContent ?? '', found = data.match(/"Default":(\{[^{}]*\})/);
  if (!found) return;
  const params = Object.entries(JSON.parse(found[1])), key = data.match(/"utskProps":\{[^{}]*"utsk":"([^"]+)"/)?.[1];
  if (key) params.forEach(p => { if (p[0] === 'utsk') p[1] = key; });
  return { base: location.origin + '/api/uts/v3/', params, init: { credentials: 'include' } };
}
document.addEventListener('readystatechange', () => { const p = !asked && fromPage(); if (p) learn(asked = p); });
async function get(path, params = {}) {
  if (!asked) await Promise.race([learned, new Promise(r => setTimeout(r, 15000))]);
  const { base, params: settings, init } = asked ?? fromPage() ?? {};
  if (!base) throw new Error('Apple TV settings not found');
  const url = new URL(base + path);
  for (const [k, v] of [...settings, ...Object.entries(params)]) url.searchParams.set(k, v);
  const r = await pageFetch(url, init);
  if (!r.ok) throw new Error(`Apple TV answered ${r.status}`);
  return (await r.json()).data;
}

// The tabs at the top, like Apple's app. Home is the Apple TV channel, the others are Apple's own rooms.
const HOME = 'canvases/channels/tvs.sbd.4000';
const TABS = [['Search'], ['Home', HOME], ['TV Shows', 'canvases/rooms/edt.item.690d376a-3d01-4c9f-825e-79e3f8ba78ea'],
  ['Movies', 'canvases/rooms/edt.item.6454f7d8-98d5-4c09-95a6-b4606de32cc2'], ['Kids', 'canvases/rooms/uts.room.kids-tv-plus']];
const back = el('img', { id: 'back' }), shots = [el('img', { alt: '' }), el('img', { alt: '' })], stage = el('div', { id: 'stage' }, ...shots, el('i'));
const tabSign = name => `sign ${name === 'Search' ? 'search' : name === 'Home' ? 'home' : /^(tv shows|shows|series)$/i.test(name) ? 'tv' : /^movies$/i.test(name) ? 'trailer' : /^(new|live)/i.test(name) ? 'star' : name === 'My List' ? 'bookmark' : name === 'Kids' ? 'child' : 'people'}`;      // the sign of a tab (player.css); the last tab is who watches
const tabs = TABS.map(([name]) => el('button', { textContent: name, className: tabSign(name) })), view = el('div', { id: 'view' }), video = el('div', { id: 'video' });
const screen = el('div', { id: 'homecore', className: 'atv' }, back, stage, el('header', {}, el('b', { textContent: 'Apple TV' }), el('nav', {}, ...tabs)), view, video);
root.append(screen);

// A large picture behind the page. Two layers, so a new one fades in over the old one once it is loaded.
let wanted = '', shot = 0;
function backdrop(src = '') {
  wanted = src; stage.classList.toggle('shown', !!src);
  const now = shots[shot], next = shots[1 - shot];
  if (!src || now.getAttribute('src') === src) return;
  const swap = () => { if (wanted !== src) return; next.classList.add('seen'); now.classList.remove('seen'); shot = 1 - shot; };
  next.onload = swap;
  if (next.getAttribute('src') === src && next.complete) swap(); else next.src = src;
}

// A page is { node, move(dx, dy), ok(), shown() }. Back returns to the page before, on a tab first to the tabs, then to HomeCore.
// move() answers 'up' when Up leaves the top of the page: the tabs get the focus.
let kit, page, pages = [], tab = 1, onTabs = false, roots = [], lit, switching;
const mark = e => { if (lit !== e) lit?.classList.remove('on'); (lit = e)?.classList.add('on'); };
const focus = e => mark(onTabs ? tabs[tab] : e);
const signs = label => `sign ${/^(Restart|From the beginning|Play from beginning)$/.test(label) ? 'restart quiet' : label === 'Trailer' ? 'trailer quiet' : /^(More info|Details)$/.test(label) ? 'info' : 'play'}`;      // the sign of a button on a page (player.css)
const say = text => { const line = lit?.querySelector?.('span') ?? page?.note; if (line) line.textContent = text; };      // in the line of what was chosen
function show(p) { page = p; view.replaceChildren(p.node); screen.classList.toggle('root', !!p.root); screen.classList.remove('deep'); stage.classList.remove('dim'); backdrop(); p.shown?.(); }
function open(p) { if (page) pages.push(page); onTabs = false; show(p); }
function goTab(i) {
  clearTimeout(switching); tab = i; tabs.forEach((b, n) => b.classList.toggle('sel', n === i));
  pages = []; show(roots[i] ??= TABS[i][1] ? browse(i === 1 ? home : () => canvas(TABS[i][1]), true) : search(true));
}
const toTabs = () => { onTabs = true; page.top?.(); mark(tabs[tab]); };
const message = (text, className = 'message') => ({ node: el('p', { className, textContent: text }), move() { }, ok() { } });

// Rows from Apple: a shelf becomes a row of wide pictures, posters with their place (Top 10), people, what is being watched,
// or tall pictures: Apple's showcase (epicShowcase) of several titles has only those, and cut to a wide card a chest is all that is left of a person.
const KINDS = { Show: 'TV Show', Movie: 'Movie', Episode: 'Episode', Preview: 'Trailer', Extra: 'Extra', Bonus: 'Extra' };
const LOOKS = { chart: 'chart', upNextLockup: 'next', personLockup: 'people' };
const isTitle = i => KINDS[i?.type] && i.title;
const upright = s => { const p = s.displayType === 'epicShowcase' && s.items?.[0]?.images?.shelfItemImage; return p?.height > p?.width; };
const rowOf = s => ({ id: s.id, title: s.header?.title ?? s.title ?? '', look: LOOKS[s.displayType] ?? (upright(s) ? 'showcase' : 'wide'), next: s.nextToken,
  items: (s.items ?? []).filter(i => s.displayType === 'personLockup' ? i.type === 'Person' && i.title : isTitle(i)) });
async function canvas(path) {
  const d = await get(path), shelves = d.canvas?.shelves ?? [], epic = shelves.find(s => /^epicStage/.test(s.displayType) && s.items?.some(isTitle));
  return { head: d.person, hero: (epic?.items ?? []).filter(i => i.type === 'Show' || i.type === 'Movie'), rows: shelves.filter(s => s !== epic).map(rowOf).filter(r => r.items.length) };
}
// Home: Apple's featured titles and rows, Up Next of the account first, two more of Apple's lists at the end.
async function home() {
  const [c, next, ...more] = await Promise.all([canvas(HOME).catch(() => ({ hero: [], rows: [] })), get('shelves/continue-watching').catch(() => null),
    ...['mcp/trending', 'mcp/apple-tv-must-see-hits'].map(p => get(p).catch(() => null))]);
  const up = (next?.shelf?.items ?? []).filter(isTitle);
  if (up.length) c.rows = [{ title: 'Up Next', look: 'next', items: up }, ...c.rows.filter(r => r.look !== 'next')];
  for (const m of more) if (m?.shelf && !c.rows.some(r => r.title === (m.shelf.header?.title ?? m.shelf.title))) c.rows.push(rowOf(m.shelf));
  if (!c.hero.length && !c.rows.some(r => r.items.length)) throw new Error('nothing');
  return c;
}

const playable = item => { const p = item?.playables, v = Array.isArray(p) ? p[0] : p?.id ? p : Object.values(p ?? {})[0]; return v && { ...v, playEvent: v.playEvent ?? item.playEvent }; };
const about = (item, v) => item.type === 'Episode' ? [`S${item.seasonNumber}, E${item.episodeNumber}`, watched(v) ? left(v) : span(item.duration)].filter(Boolean).join(' · ')
  : [item.localizedType ?? KINDS[item.type], item.genres?.[0]?.name, item.type === 'Show' ? '' : span(item.duration ?? v?.duration)].filter(Boolean).join(' · ');
const meter = part => el('i', { className: 'meter' }, el('i', { style: `transform: scaleX(${part})` }));
function card(item, look, n) {
  if (look === 'people') return el('button', {}, el('img', { src: art(item.images?.shelfItemImage, 180, 180), loading: 'lazy', alt: '' }), el('b', { textContent: item.title }), el('span', { textContent: item.characterName || item.roleTitle || '' }));
  if (look === 'pills') return el('button', { textContent: item.title });
  const v = playable(item), part = watched(v), name = look === 'next' && item.showTitle || item.title;
  if (look === 'chart') return el('button', {}, el('em', { textContent: n + 1 }), el('img', { src: picture(item, 210, 315), loading: 'lazy', alt: '' }), el('b', { textContent: name }));
  const src = look === 'showcase' ? art(item.images?.shelfItemImage, 210, 455) || picture(item, 210, 455) : picture(item);
  return el('button', {}, el('img', { src, loading: 'lazy', alt: '' }), ...(part ? [meter(part)] : []), el('b', { textContent: name }), el('span', { textContent: about(item, v) }));
}

// Rows of pictures below each other. Each row remembers its place; rows Apple sends in parts get the next part near their end.
function lanes(rows, box) {
  const at = rows.map(() => 0), lines = rows.map(r => box.appendChild(el('section', { className: r.look }, ...(r.title ? [el('h2', { textContent: r.title })] : []),
    el('div', {}, ...r.items.map((it, n) => r.make?.(it, n) ?? card(it, r.look, n))))));
  const cards = i => lines[i].lastChild.children;
  const scroll = i => { const c = cards(i); lines[i].lastChild.style.transform = `translateX(${-(c[Math.max(0, at[i] - 2)]?.offsetLeft ?? 0)}px)`; };
  async function more(i) {
    const r = rows[i];
    if (!r.next || r.loading || at[i] < r.items.length - 6) return;
    r.loading = true;
    const s = (await get('shelves/' + r.id, { nextToken: r.next }).catch(() => null))?.shelf;
    r.loading = false;
    if (!s) return;
    const add = (s.items ?? []).filter(isTitle), n = r.items.length;
    r.next = s.nextToken; r.items.push(...add);
    lines[i].lastChild.append(...add.map((it, k) => card(it, r.look, n + k)));
  }
  return {
    at, lines, scroll, item: i => rows[i].items[at[i]],
    draw(i) { focus(cards(i)[at[i]]); scroll(i); lines.forEach((l, n) => l.classList.toggle('past', n < i)); },
    slide(i, dx) { at[i] = Math.max(0, Math.min(rows[i].items.length - 1, at[i] + dx)); more(i); },
  };
}
const lift = (box, line) => box.style.transform = `translateY(calc(14rem - ${line.offsetTop}px))`;      // the row with the focus goes up under the top

// Home, the other tabs, a person: Apple's featured titles large at the top (left and right change them), rows below.
function browse(load, isRoot) {
  const node = el('div', { id: 'browse' }), box = el('div', { className: 'lanes' }), logo = el('img', { alt: '' }), name = el('h1'), line = el('p', { className: 'line' });
  const meta = el('p', { className: 'meta' }), text = el('p', { className: 'text' }), go = el('button', { textContent: 'Details', className: signs('Details') }), dots = el('div', { className: 'dots' });
  const hero = el('div', { className: 'hero' }, line, logo, name, meta, text, el('div', { className: 'buttons' }, go), dots);
  let d, rl, y = 0, h = 0, first = 0, busy;                          // y = 0: the featured title, 1 and more: the rows
  logo.onerror = () => { logo.hidden = true; name.hidden = false; name.textContent = d.hero[h].title; };
  const drawHero = () => {
    const it = d.hero[h], src = art(it.images?.contentLogo, 720, 240, 'png');
    logo.hidden = !src; name.hidden = !!src; name.textContent = it.title; if (src) logo.src = src;
    line.textContent = it.explainabilityLine || it.badge || '';
    meta.textContent = [it.localizedType ?? KINDS[it.type], it.genres?.slice(0, 2).map(g => g.name).join(', '), year(it), it.rating?.displayName].filter(Boolean).join(' · ');
    text.textContent = it.heroDescription || it.description || '';
    [...dots.children].forEach((e, n) => e.classList.toggle('sel', n === h));
    backdrop(art(it.images?.shelfImageBackground ?? it.images?.transitionImage, 1600, 900) || picture(it, 1600, 900));
  };
  const draw = () => {
    screen.classList.toggle('deep', y > first);
    if (y === 0) { drawHero(); focus(go); box.style.transform = ''; return; }
    rl.draw(y - 1); backdrop();
    if (y === first) box.style.transform = ''; else lift(box, rl.lines[y - 1]);
    back.src = picture(rl.item(y - 1), 64, 36);
  };
  async function fill(again) {                                                          // again: after watching, Up Next has changed
    if (busy) return;
    busy = true; if (!again) node.replaceChildren(el('p', { className: 'message', textContent: 'Loading…' }));
    const got = await load().catch(() => null), keep = again && d && { y, h, at: rl.at };
    busy = false;
    if (load === home && !again) health(!!got, true, got ? '' : 'Apple TV did not answer');          // home() answers only with something to show
    if (!got?.rows.length && !got?.hero.length) { if (!again) { d = null; node.replaceChildren(el('p', { className: 'message', textContent: 'Apple TV did not answer. Press OK to try again.' })); } return; }
    d = got; box.replaceChildren(); dots.replaceChildren(...d.hero.map(() => el('i')));
    if (d.head) box.append(el('div', { className: 'head' }, el('img', { src: art(d.head.images?.headshot, 240, 240), alt: '' }), el('div', {}, el('h1', { textContent: d.head.title ?? d.head.name ?? '' }), el('p', { textContent: d.head.bio ?? '' }))));
    rl = lanes(d.rows, box); y = first = d.hero.length ? 0 : 1;
    if (keep) {
      y = Math.max(first, Math.min(keep.y, d.rows.length)); h = Math.max(0, Math.min(keep.h, d.hero.length - 1));
      d.rows.forEach((r, i) => rl.at[i] = r.look === 'next' ? 0 : Math.min(keep.at[i] ?? 0, r.items.length - 1));
    }
    node.replaceChildren(...(d.hero.length ? [hero] : []), box);
    if (page === self) { draw(); rl.lines.forEach((_, i) => rl.scroll(i)); }
  }
  const self = {
    node, root: isRoot, refresh: () => load === home && fill(true),
    shown() { if (d) draw(); else { focus(); fill(); } },                                // a tab that did not load tries again
    top() { y = first; if (d) draw(); },
    tick() { if (d && y === 0 && d.hero.length > 1) { h = (h + 1) % d.hero.length; drawHero(); } },
    move(dx, dy) {
      if (!d) return dy < 0 ? 'up' : undefined;
      if (dy) { if (y + dy < first) return 'up'; y = Math.min(d.rows.length, y + dy); }
      else if (y === 0) h = (h + dx + d.hero.length) % d.hero.length;
      else rl.slide(y - 1, dx);
      draw();
    },
    ok() { if (!d) return fill(); choose(y === 0 ? d.hero[h] : rl.item(y - 1)); },
  };
  fill();
  return self;
}

// What OK does with a picture: series and films get their page, people theirs. What is already a video plays at once;
// an episode of Up Next plays with the following episodes behind it.
function choose(item) {
  if (item.type === 'Show' || item.type === 'Movie') return open(product(item));
  if (item.type === 'Person') return open(browse(() => canvas('canvases/persons/' + item.id), false));
  const v = playable(item);
  if (item.type === 'Episode' && item.showId) return v ? binge(item, v) : open(product({ id: item.showId, type: 'Show', title: item.showTitle }));
  if (v) return play([v], 0, [{ title: item.title, line: KINDS[item.type] }]);
  say('This cannot be played here');
}
const seen = new Map();          // the episodes of a series, asked once
const episodesOf = id => {
  if (!seen.has(id)) seen.set(id, get(`shows/${id}/episodes`, { nextToken: '0:300' }).then(e => ({ eps: e.episodes ?? [], info: e.episodesContentPersonalizedInfo ?? {},
    vids: (e.episodes ?? []).map(ep => e.playables?.[e.episodesPlayables?.[ep.id]?.[0]?.playableId]) })).catch(x => { seen.delete(id); throw x; }));
  return seen.get(id);
};
// What the player says about an episode. For HomeCore: the address of its series, so that the next episode comes, and a wide picture of the series.
const caption = ep => ({ title: ep.showTitle || ep.title, line: ep.type === 'Episode' ? `S${ep.seasonNumber}, E${ep.episodeNumber} · ${ep.title}` : KINDS[ep.type], ep,
  url: ep.showUrl, picture: art(ep.images?.showPosterArt, 640, 360) || picture(ep, 640, 360) });
async function binge(item, v) {
  const e = await episodesOf(item.showId).catch(() => null), i = e?.eps.findIndex(ep => ep.id === item.id) ?? -1;
  if (i < 0) return play([v], 0, [caption(item)]);
  play([...e.vids.slice(0, i), v, ...e.vids.slice(i + 1)], i, e.eps.map(caption));
}

// A series or a film, like Apple's page: the large picture, title, Play, then seasons and episodes, trailers, related titles, cast.
// now: HomeCore's address asked for it. It plays at once where it was left, and the page only shows if it cannot, to say why.
function product(item, now) {
  const isShow = item.type === 'Show', node = el('div', { id: 'product' }), logo = el('img', { className: 'logo', alt: '' }), name = el('h1', { textContent: item.title });
  const meta = el('p', { className: 'meta' }), text = el('p', { className: 'text' }), buttons = el('div', { className: 'buttons' }), note = el('p', { className: 'note', textContent: 'Loading…' });
  const box = el('div', { className: 'lanes' }), top = el('div', { className: 'top' }, logo, name, meta, text, buttons, note);
  node.append(top, box);
  let acts = [], rows = [], rl, y = 0, bx = 0, wide = picture(item, 1600, 900), eps = [], from, failed, start;          // start: plays the title itself
  logo.hidden = true; logo.onerror = () => { logo.hidden = true; name.hidden = false; };
  const pills = () => rows.findIndex(r => r.look === 'pills'), list = () => rows.findIndex(r => r.look === 'episodes');
  const sync = i => {          // the season pills follow the episode with the focus, and the other way round
    const p = pills(), q = list();
    if (p < 0) return;
    if (i === p) { rl.at[q] = Math.max(0, eps.findIndex(ep => ep.seasonNumber === rows[p].items[rl.at[p]].n)); rl.scroll(q); }
    else if (i === q) rl.at[p] = Math.max(0, rows[p].items.findIndex(s => s.n === eps[rl.at[q]]?.seasonNumber));
    [...rl.lines[p].lastChild.children].forEach((b, n) => b.classList.toggle('sel', n === rl.at[p]));
  };
  const draw = () => {
    screen.classList.toggle('deep', y > 0); stage.classList.toggle('dim', y > 0);
    if (y === 0) { focus(buttons.children[bx]); box.style.transform = ''; return; }
    const p = pills(), both = y - 1 === list() && p >= 0;                                   // the seasons stay in sight above their episodes
    rl.draw(y - 1); if (both) rl.lines[p].classList.remove('past');
    lift(box, rl.lines[both ? p : y - 1]);
  };
  function build(d, e) {
    const c = d.content ?? item, shelves = d.canvas?.shelves ?? [], seasons = Object.values(d.seasons ?? {}).sort((a, b) => a.seasonNumber - b.seasonNumber);
    const trailers = shelves.find(s => /Trailers/.test(s.id))?.items?.filter(isTitle) ?? [], keep = rl && { y, bx, at: [...rl.at] };
    wide = art(c.images?.contentImage, 1600, 900) || picture(c, 1600, 900) || wide;
    const src = art(c.images?.contentLogo, 720, 240, 'png'); logo.hidden = !src; name.hidden = !!src; if (src) logo.src = src;
    name.textContent = c.title;
    meta.textContent = [isShow ? 'TV Show' : 'Movie', c.genres?.slice(0, 2).map(g => g.name).join(', '), year(c), c.rating?.displayName,
      isShow ? seasons.length > 1 && `${seasons.length} Seasons` : span(c.duration), d.badges?.hasClosedCaptions && 'CC', d.badges?.hasAudioDescriptions && 'AD'].filter(Boolean).join(' · ');
    text.textContent = c.description ?? '';
    acts = []; rows = []; note.textContent = ''; start = null;
    if (isShow) {
      eps = e.eps;
      from = (i, v, again) => play([...e.vids.slice(0, i), v ?? e.vids[i], ...e.vids.slice(i + 1)], i, eps.map(caption), again);
      const si = Math.max(0, eps.findIndex(ep => ep.id === d.smartEpisode?.id)), ep = eps[si], v = d.playables?.[d.smartEpisodePlayables?.[0]?.playableId] ?? e.vids[si];
      if (ep) {
        const part = watched(v), code = `S${ep.seasonNumber}, E${ep.episodeNumber}`;
        acts.push([part ? `Resume ${code}` : `Play ${code}`, start = () => from(si, v)]);
        if (part) acts.push(['From the beginning', () => from(si, v, true)]);
        note.textContent = [ep.title, part && left(v)].filter(Boolean).join(' · ');
      }
      if (seasons.length > 1) rows.push({ look: 'pills', items: seasons.map(s => ({ title: s.title || `Season ${s.seasonNumber}`, n: s.seasonNumber })) });
      rows.push({ title: seasons.length > 1 ? '' : 'Episodes', look: 'episodes', items: eps, make: (ep, n) => {
        const v = e.vids[n], part = watched(v);
        return el('button', {}, el('img', { src: picture(ep), loading: 'lazy', alt: '' }), ...(part ? [meter(part)] : []),
          el('span', { textContent: [`Episode ${ep.episodeNumber}`, part ? left(v) : e.info[ep.id]?.isWatched ? 'Watched' : span(ep.duration)].filter(Boolean).join(' · ') }),
          el('b', { textContent: ep.title }), el('p', { textContent: ep.description ?? '' }));
      } });
    } else {
      const all = (d.smartPlayables ?? []).map(p => d.playables?.[p.playableId]).filter(Boolean), v = all.find(p => p.isEntitledToPlay) ?? all[0] ?? Object.values(d.playables ?? {})[0];
      const part = watched(v), one = { title: c.title, line: '', url: c.url, picture: picture(c, 640, 360) };
      if (v) acts.push([part ? 'Resume' : 'Play', start = () => play([v], 0, [one])]);
      if (part) { acts.push(['From the beginning', () => play([v], 0, [one], true)]); note.textContent = left(v); }
    }
    if (trailers.length) acts.push(['Trailer', () => play([playable(trailers[0])], 0, [{ title: c.title, line: trailers[0].title }])]);
    for (const s of shelves) { const r = rowOf(s); if (r.items.length) rows.push(/ContentRelated/.test(s.id) ? { ...r, title: 'You may also like' } : r); }
    if (!acts.length && !note.textContent) note.textContent = 'Nothing here can be played.';
    buttons.replaceChildren(...acts.map(([label]) => el('button', { textContent: label, className: signs(label) })));
    box.replaceChildren(); rl = lanes(rows, box);
    const q = list(); if (q >= 0) { rl.at[q] = Math.max(0, eps.findIndex(ep => ep.id === d.smartEpisode?.id)); sync(q); }
    if (keep && keep.at.length === rl.at.length) { ({ y, bx } = keep); keep.at.forEach((x, i) => rl.at[i] = Math.min(x, rows[i].items.length - 1)); }
    y = Math.min(Math.max(y, acts.length ? 0 : 1), rows.length); bx = Math.min(bx, acts.length - 1);
    if (page === self) { backdrop(wide); draw(); rl.lines.forEach((_, i) => rl.scroll(i)); }
  }
  async function load(again) {
    failed = false;
    if (again && isShow) seen.delete(item.id);
    let gone;
    try { const [d, e] = await Promise.all([get((isShow ? 'shows/' : 'movies/') + item.id), isShow ? episodesOf(item.id) : null]); build(d, e); }
    catch (x) { failed = !rl; gone = / 404$/.test(x.message); if (failed) note.textContent = gone ? 'This is not on Apple TV any more.' : 'Apple TV did not answer. Press OK to try again.'; console.error('HomeCore Apple TV:', x); }
    if (!now) return;
    now = false; health(!failed || gone, true, failed && !gone ? 'Apple TV did not answer' : ''); pages = []; show(self);
    if (failed) return;
    if (start) start(); else note.textContent ||= 'This cannot be played here';
    direct = root.hasAttribute('watching');
  }
  const self = {
    node, note, refresh: () => load(true),
    shown() { backdrop(wide); if (!rl) return focus(); rl.lines.forEach((_, i) => rl.scroll(i)); draw(); },
    move(dx, dy) {
      if (!rl) return;
      if (dy) y = Math.max(acts.length ? 0 : 1, Math.min(rows.length, y + dy));
      else if (y === 0) bx = Math.max(0, Math.min(acts.length - 1, bx + dx));
      else { rl.slide(y - 1, dx); sync(y - 1); }
      draw();
    },
    ok() {
      if (failed) { note.textContent = 'Loading…'; return load(); }
      if (!rl) return;
      if (y === 0) return acts[bx]?.[1]();
      const i = y - 1, r = rows[i];
      if (r.look === 'pills') { y++; return draw(); }                                     // OK on a season goes to its episodes
      if (r.look === 'episodes') return from(rl.at[i]);                                  // this episode, the following ones behind it
      choose(rl.item(i));
    },
  };
  load();
  return self;
}

// Search: letters on the left, a grid of what Apple finds on the right. Before any letter: the last searches and Apple's suggestions.
// Holding the microphone button writes the words.
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'Space', 'Delete', 'Clear'];
const recent = () => JSON.parse(localStorage.homecoreSearches || '[]');
function search(isRoot) {
  const mic = el('i'), text = el('b'), field = el('div', { id: 'field' }, mic, text), hint = el('p');
  const keys = LETTERS.map(t => el('button', { textContent: t })), found = el('div', { id: 'found' });
  mic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6.2-3.8a.9.9 0 0 0-1.8 0 4.4 4.4 0 0 1-8.8 0 .9.9 0 0 0-1.8 0 6.2 6.2 0 0 0 5.3 6.130V20H8.7a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8h-2.4v-2.670a6.2 6.2 0 0 0 5.3-6.130z"/></svg>';
  const node = el('div', { id: 'search' }, el('div', {}, field, el('div', { className: 'keys' }, ...keys), hint), el('div', { id: 'frame' }, found));
  let term = '', lines = [], key = 0, y = -1, x = 0, timer, quiet, ideas = [];          // y = -1: the letters, else a line of three in the grid
  const tile = it => it.words ? el('button', { className: 'words' }, el('b', { textContent: it.words }))
    : el('button', {}, el('img', { src: picture(it, 336, 189), loading: 'lazy', alt: '' }), el('b', { textContent: it.type === 'Episode' && it.showTitle ? `${it.showTitle}: ${it.title}` : it.title }),
      el('span', { textContent: [KINDS[it.type], year(it)].filter(Boolean).join(' · ') }));
  const fill = (groups, empty) => {
    lines = []; found.style.transform = '';
    found.replaceChildren(...groups.filter(g => g.items.length).flatMap(g => {
      const tiles = g.items.map(tile);
      for (let i = 0; i < tiles.length; i += 3) lines.push(g.items.slice(i, i + 3).map((it, n) => ({ it, e: tiles[i + n] })));
      return [...(g.title ? [el('h2', { textContent: g.title })] : []), el('div', {}, ...tiles)];
    }));
    if (!lines.length) found.append(el('p', { textContent: empty }));
    y = Math.min(y, lines.length - 1);
  };
  const draw = () => {
    text.textContent = term || 'Search'; text.scrollLeft = text.scrollWidth; field.classList.toggle('empty', !term);
    if (y < 0) return focus(keys[key]);
    x = Math.min(x, lines[y].length - 1); const t = lines[y][x].e;
    focus(t); found.style.transform = `translateY(min(0px, calc(24rem - ${t.offsetTop}px)))`;
  };
  const before = () => fill([{ title: 'Recent searches', items: recent().map(words => ({ words })) }, { title: 'Suggestions', items: ideas }],
    'Choose letters, or hold the microphone button and say a series or a film.');
  get('search/landing').then(r => {
    ideas = (r?.canvas?.shelves ?? []).flatMap(s => s.items ?? []).filter(i => i.type === 'Show' || i.type === 'Movie').slice(0, 12);
    if (!term.trim()) { before(); if (page === self) draw(); }
  }, () => { });
  const look = async () => {
    const asked = term.trim();
    if (!asked) { before(); if (page === self) draw(); return; }
    const r = await get('search', { searchTerm: asked }).catch(() => null);
    if (r) health(true, true);                                                            // opened by HomeCore to search, Home was never drawn
    if (asked !== term.trim()) return;                                                    // more letters came in the meantime
    const all = (r?.canvas?.shelves ?? []).flatMap(s => s.items ?? []).filter(isTitle), items = all.filter((f, i) => all.findIndex(o => o.id === f.id) === i).slice(0, 30);
    fill([{ items }], r ? `Nothing found for “${asked}”. Try fewer letters.` : 'Apple TV did not answer. Try again in a moment.');
    back.src = picture(items[0], 64, 36) || back.src;
    if (page === self) draw();
  };
  const say = (words, now) => { hint.textContent = words; field.classList.toggle('hears', !!now); if (!now) mic.style.transform = ''; };
  before(); say('Or hold the microphone button and talk');
  const self = {
    node, root: isRoot, shown: draw, top: draw,
    hear(news) {                                                                          // from the remote's microphone, see music.js
      clearTimeout(quiet);
      if (news.start) say('Listening', true);
      else if (news.level >= 0) { mic.style.transform = `scale(${1 + Math.min(1, news.level) * .7})`; quiet = setTimeout(() => say('One moment', true), 700); }
      else { say(news.problem || (news.text ? 'Or hold the microphone button and talk' : 'Hold the button, talk, then let go')); if (news.text) { term = news.text; y = -1; draw(); look().then(() => { if (lines.length && page === self) { y = 0; x = 0; draw(); } }); } }
    },
    move(dx, dy) {
      if (y >= 0) {
        if (dx < 0 && x === 0) y = -1;
        else if (dx) x = Math.max(0, Math.min(lines[y].length - 1, x + dx));
        else y = Math.max(0, Math.min(lines.length - 1, y + dy));
        return draw();
      }
      const wide = key >= 36, column = wide ? (key - 36) * 2 : key % 6;                    // six letters in a row, the last row has three wide keys
      if (dx > 0 && (wide ? key === 38 : column === 5)) { if (lines.length) { y = 0; x = 0; } }
      else if (dx) key = Math.max(wide ? 36 : key - column, key + dx);
      else if (dy > 0 && !wide) key = key >= 30 ? 36 + Math.floor(column / 2) : key + 6;
      else if (dy < 0) { if (!wide && key < 6) return isRoot ? 'up' : undefined; key = wide ? 30 + column : key - 6; }
      draw();
    },
    ok() {
      if (y >= 0) {
        const it = lines[y][x].it;
        if (it.words) { term = it.words; y = -1; draw(); return look(); }
        if (term.trim()) localStorage.homecoreSearches = JSON.stringify([term.trim(), ...recent().filter(t => t.toLowerCase() !== term.trim().toLowerCase())].slice(0, 6));
        return choose(it);
      }
      const k = LETTERS[key];
      term = k === 'Clear' ? '' : k === 'Delete' ? term.slice(0, -1) : term + (k === 'Space' ? ' ' : term && !term.endsWith(' ') ? k.toLowerCase() : k);
      draw(); clearTimeout(timer); timer = setTimeout(look, 400);
    },
  };
  return self;
}
function listen(news) {
  if (!root.hasAttribute('homecore') || root.hasAttribute('watching')) return;
  if (news.start || news.text) { onTabs = false; if (!page.hear) { if (page.root) goTab(0); else open(search(false)); } }
  page.hear?.(news);
}
addEventListener('homecore-talk', e => listen(JSON.parse(e.detail)));
addEventListener('homecore-typed', e => { const { text } = JSON.parse(e.detail); if (text) listen({ text }); });          // words typed on a phone search like spoken ones

// Watching: the picture fills the screen. A key shows the title and the time for a few seconds. OK pauses, left and right jump 10 s.
// Up or Down opens the bar of player.css: Pause, Back 10 s, Forward 10 s, Start over, Next episode, Episodes, Audio, Subtitles, More
// (speed, sleep timer, HomeCore's shelf). Back closes what is open, then stops.
const title = el('h1'), sub = el('p', { className: 'sub' }), bar = el('i'), time = el('p', { className: 'time' }), strip = el('div', { className: 'strip' }), controls = el('div', { className: 'controls' });
const info = el('div', { className: 'info' }, title, sub, el('div', { className: 'bar' }, bar), time, strip, controls), choices = el('div', { className: 'choices' }, el('div'));
const skipper = el('button', { className: 'atv-skip' }), overlay = el('div', { id: 'homecore-player' }, info, choices, skipper);
let hide, problem = '', films = [], queue = [], base = 0, fresh, at = -1, acts = [], choice, row_;    // films and queue: what play() got, base: where it began. at: the button of the bar, -1 when closed. row_: the episodes, when open
let offer, said = '', saying, sleep, tuned, again, direct, told;   // offer: the skip Apple offers now. said: words in place of the time, for a moment. sleep: the sleep timer chosen here.
                                                               // tuned: the title that got the family's languages, again: the look whether they held. direct: HomeCore's address started it. told: the last report
const quality = () => { const v = [...document.querySelectorAll('video')].find(v => v.videoWidth), w = v?.videoWidth; return !w ? '' : w >= 3800 ? '4K' : w >= 1900 ? '1080p' : w >= 1260 ? '720p' : `${v.videoHeight}p`; };   // what the Pi receives
const film = () => video.querySelector('video'), paused = () => film()?.paused ?? true;       // the picture itself: Apple's player also says "not playing" while it jumps or waits for more
const here = () => base + (fresh ? 0 : Math.max(0, kit?.nowPlayingItemIndex));                // the place in films and queue of what plays. fresh: Apple's player still counts in the list before
const SPEEDS = [.75, 1, 1.25, 1.5].map(rate => ({ rate, label: rate === 1 ? 'Normal' : `${rate}×` }));
const SLEEPS = [{ label: 'Off', minutes: 0 }, { label: 'When this ends' }, ...[15, 30, 45, 60, 90].map(minutes => ({ label: `${minutes} minutes`, minutes }))];
function update() {
  const now = kit?.nowPlayingItem, m = queue[here()] ?? {}, t = kit?.currentPlaybackTime, d = kit?.currentPlaybackDuration;
  title.textContent = problem || m.title || now?.title || now?.attributes?.title || 'Starting…';
  sub.textContent = problem ? '' : m.line ?? '';
  bar.style.transform = `scaleX(${d ? t / d : 0})`;
  time.textContent = said || (d ? [`${clock(t)} of ${clock(d)}${paused() ? ', paused' : ''}`, quality()].filter(Boolean).join(' · ') : '');
  if (offer && (t > offer.target || t < offer.start)) passed();                                // Apple's own page takes its button away like this
  const key = m.url ?? now?.id;
  if (d && !paused() && kit.audioTracks.length && key !== tuned) { tuned = key; tune(); }
}
// Sound and subtitles are the tracks Apple's player names. Its own first subtitle entry (id -2) switches them off, and is the one in use then.
const tracks = all => [...(all ?? [])].filter((t, i, a) => t?.label && a.findIndex(o => o?.label === t.label) === i);
const called = t => t.id === -2 ? 'Off' : `${t.label.trim()}${t.kind === 'captions' ? ' [CC]' : t.kind === 'description' ? ' [audio description]' : ''}`;   // Apple lists a language twice
// The family's languages from HomeCore, once when a series or a film starts, if it has them: prefs.audio for the sound, prefs.subtitles for the
// words ('off': none). The language code decides, never a label: zh is also zh-Hans and cmn, simplified before traditional, and the plain track
// before audio description and closed captions. What the family chooses in the bar afterwards stays.
// Apple's player sometimes drops a choice made while it is still getting ready, so after 3 s it is looked at again, twice at most.
const tongue = l => l.toLowerCase().split('-')[0].replace('cmn', 'zh');
function pick(all, want, plain) {
  const rank = t => (t.language.toLowerCase() === want.toLowerCase()) * 4 + (t.kind === plain) * 2 + /hans|cn$/i.test(t.language);
  return [...all].filter(t => t.language && tongue(t.language) === tongue(want)).sort((a, b) => rank(b) - rank(a))[0];
}
function tune(n = 0) {
  const sound = prefs.audio && pick(kit.audioTracks, prefs.audio, 'main');
  const words = prefs.subtitles === 'off' ? [...kit.textTracks].find(t => t.id === -2) : prefs.subtitles && pick(kit.textTracks, prefs.subtitles, 'subtitles');
  let asked;
  if (sound && sound !== kit.currentAudioTrack) asked = kit.currentAudioTrack = sound;
  if (words && words !== kit.currentTextTrack) asked = kit.currentTextTrack = words;
  clearTimeout(again); if (asked && n < 2) again = setTimeout(tune, 3000, n + 1);
}
function drawBar() {
  acts = [];
  if (at >= 0) {
    const words = tracks(kit.textTracks), sound = tracks(kit.audioTracks), heard = kit.currentAudioTrack ?? sound.find(t => t.enabled);
    const v = film(), n = here(), m = queue[n], ep = m?.ep;                                  // the season of the episode, what of it can be played
    const season = ep ? queue.flatMap((c, i) => c.ep?.seasonNumber === ep.seasonNumber && films[i]?.isEntitledToPlay ? [i] : []) : [];
    acts.push([paused() ? 'Play' : 'Pause', toggle], ['Back 10 s', () => jump(-10)], ['Forward 10 s', () => jump(10)], ['Start over', () => kit.seekToTime(0)]);
    if (kit.nowPlayingItemIndex < kit.queue.length - 1) acts.push(['Next episode', () => kit.skipToNextItem()]);
    if (season.length > 1) acts.push(['Episodes', () => row_ = { list: season, x: season.indexOf(n) }]);
    if (sound.length > 1) acts.push(['Audio', () => choice = { options: sound, now: heard, set: t => kit.currentAudioTrack = t }]);
    if (words.length > 1) acts.push(['Subtitles', () => choice = { options: words, now: kit.currentTextTrack, set: t => kit.currentTextTrack = t }]);
    if (v) acts.push(['More', () => choice = { set: o => o.run(), options: [                  // a line of More opens its own list, or does its work
      { label: 'Speed', run: () => ({ options: SPEEDS, now: SPEEDS.find(s => s.rate === v.playbackRate), set: s => v.playbackRate = s.rate }) },
      { label: 'Sleep timer', run: () => ({ options: SLEEPS, now: sleep ?? SLEEPS[0], set: nap }) },
      ...(m?.url ? [{ label: prefs.shelf?.includes(m.url) ? 'Take off the shelf' : 'Put on the shelf', run: () => pin(m) }] : [])] }]);
    at = Math.min(at, acts.length - 1);
    if (choice && choice.y === undefined) choice.y = Math.max(0, choice.options.indexOf(choice.now));
  }
  controls.replaceChildren(...acts.map(([label], i) => el('button', { textContent: label, ariaLabel: label, className: i === at && !choice && !row_ ? 'on' : '' })));
  const on = controls.children[at];                                                         // a long row moves, so that the chosen button shows
  controls.style.transform = on ? `translateX(${-Math.max(0, on.getBoundingClientRect().right - controls.getBoundingClientRect().left - controls.clientWidth)}px)` : '';
  choices.firstChild.replaceChildren(...(choice?.options ?? []).map((t, i) => el('button', { textContent: called(t), className: `${i === choice.y ? 'on' : ''} ${t === choice.now ? 'sel' : ''}` })));
  choices.firstChild.style.transform = `translateY(calc(var(--u) * ${-6.4 * Math.max(0, (choice?.y ?? 0) - 6)}))`;
  info.classList.toggle('open', at >= 0);
  if (!row_) return strip.replaceChildren();
  if (!strip.firstChild) strip.append(el('div', {}, ...row_.list.map(i => queue[i].ep).map(ep => el('button', {}, el('img', { src: picture(ep), loading: 'lazy', alt: '' }),
    el('span', { textContent: [`Episode ${ep.episodeNumber}`, span(ep.duration)].filter(Boolean).join(' · ') }), el('b', { textContent: ep.title })))));
  const all = strip.firstChild.children;
  [...all].forEach((c, i) => c.classList.toggle('on', i === row_.x));
  strip.firstChild.style.transform = `translateX(${-((all[Math.max(0, row_.x - 2)]?.offsetLeft ?? 0) - all[0].offsetLeft)}px)`;
}
function reveal() {
  info.classList.add('shown'); update(); clearTimeout(hide);
  hide = setTimeout(() => { if (!problem && !paused()) { info.classList.remove('shown'); at = -1; choice = row_ = null; drawBar(); } }, at >= 0 ? 8000 : 4000);
}
const flash = text => { said = text; clearTimeout(saying); saying = setTimeout(() => { said = ''; update(); }, 4000); reveal(); };      // in the line of the time
// The sleep timer is HomeCore's: it warns and turns the TV off after the minutes. "When this ends": Apple's player is told not to go on to the
// next episode (continuous), and at the end HomeCore gets one minute, see playbackStateDidChange.
function nap(o) {
  if (o.minutes !== undefined || sleep?.minutes) tell('sleep', { minutes: o.minutes ?? 0 });   // "When this ends" also ends a timer set before
  sleep = o; kit.continuous = o !== SLEEPS[1];
  flash(o.minutes === 0 ? 'The sleep timer is off' : o.minutes ? `The TV turns off in ${o.minutes} minutes` : 'The TV turns off when this ends');
}
// HomeCore puts the title on its shelf, or takes it off if it is there, and sends the new shelf with the prefs. Until then this is the guess.
function pin(m) {
  const on = prefs.shelf?.includes(m.url);
  tell('pin', { app: APP, title: m.title, picture: m.picture, url: m.url });
  prefs.shelf = on ? prefs.shelf.filter(u => u !== m.url) : [...prefs.shelf ?? [], m.url];
  flash(on ? 'This is off the shelf now' : 'This is on the shelf now');
}
// What HomeCore hears about a film or an episode: every 15 s while it plays, and once when it pauses, ends or is stopped. A trailer is not told:
// it is no title to continue. The address is the film's or the series' own, the picture a wide one of it.
function report(playing = !paused()) {
  const m = queue[here()], d = kit?.currentPlaybackDuration;
  if (!m?.url || !d) return;
  const now = JSON.stringify({ app: APP, title: m.title, detail: m.ep?.episodeNumber ? `Season ${m.ep.seasonNumber}, episode ${m.ep.episodeNumber}` : '', picture: m.picture, url: m.url,
    position_s: Math.round(kit.currentPlaybackTime), duration_s: Math.round(d), playing });
  if (now !== told) dispatchEvent(new CustomEvent('homecore-watch', { detail: told = now }));
}
setInterval(() => { if (root.hasAttribute('watching') && !paused()) report(); }, 15000);
// How loud a film is belongs to the TV. A player that was made silent once stays silent for the next films, and the remote has nothing to change that.
const loud = v => { if (v && (v.muted || v.volume < 1)) { v.muted = false; v.volume = 1; } };
setInterval(() => { if (!kit || !root.hasAttribute('watching')) return; if (kit.volume < 1) kit.volume = 1; loud(video.querySelector('video')); }, 1000);
// Skip Intro and Skip Recap. Apple's player says when the film offers one (mediaSkipAvailable): the words of Apple's own button, where it begins
// and where it leads, from the film's stream list (skip.0.start, skip.0.target, skip.0.label). Apple's button is on its hidden page, so ours
// shows its words and OK presses it. With HomeCore's "skip intros" it is pressed at once, but only what ends in the first half of the film and
// is no promotion of another title: never credits, never the next episode.
function offered(s) {
  if (!root.hasAttribute('watching') || !s?.label || !(s.target - kit.currentPlaybackTime > 1)) return;
  offer = s;
  if (prefs.skip_intro && !s.promo && s.target < kit.currentPlaybackDuration / 2) skip(); else skipper.textContent = s.label;
}
const passed = () => { offer = null; skipper.textContent = ''; };
function skip() { const { target } = offer; passed(); kit.seekToTime(target, MusicKit.SeekReasonType.SkipIntro); reveal(); }      // what Apple's button does
async function play(videos, start = 0, captions = [], again = false) {
  const first = videos[start];
  if (!first?.isEntitledToPlay) return say(first ? 'Not in your subscription' : 'This cannot be played here');
  const list = []; films = videos; queue = captions; base = start; fresh = true;
  for (let i = start; i < videos.length && list.length < 40 && videos[i]?.isEntitledToPlay; i++) list.push(videos[i].playEvent?.isDone ? { ...videos[i], playEvent: undefined } : videos[i]);
  problem = ''; at = -1; choice = row_ = null; passed(); drawBar(); root.setAttribute('watching', ''); root.append(overlay); reveal();
  try {
    kit.videoContainerElement = video;
    await kit.enqueuePlayables(list, again ? { startTime: 0 } : undefined);                    // startTime 0 overrides where watching stopped
    fresh = false;
    await kit.changeToMediaAtIndex(0);
  } catch (e) { problem = 'This did not play. Press Back and try another one.'; console.error('HomeCore Apple TV:', e); reveal(); }
}
function stop() {
  report(false); kit.stop(); root.removeAttribute('watching'); clearTimeout(hide); clearTimeout(again); overlay.remove(); info.classList.remove('shown'); at = -1; choice = row_ = tuned = direct = null; passed(); drawBar();
  if (sleep === SLEEPS[1]) { sleep = null; kit.continuous = true; }                           // "When this ends" was about this one
  const p = page; setTimeout(() => { p.refresh?.(); if (roots[1] !== p) roots[1]?.refresh?.(); }, 2000);      // Resume, progress and Up Next change
}
const toggle = () => { paused() ? kit.play() : kit.pause(); reveal(); };
const jump = s => { kit.seekToTime(Math.max(0, Math.min(kit.currentPlaybackDuration - 1, kit.currentPlaybackTime + s))); reveal(); };
const goHome = () => { if (kit?.isPlaying) kit.pause(); dispatchEvent(new Event('homecore-home')); };
const leave = () => { report(false); goHome(); };          // what HomeCore's address started goes back to HomeCore, not to the pages here

// The remote
const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const MEDIA = { MediaPlayPause: toggle, MediaPlay: toggle, MediaPause: toggle, MediaStop: () => kit.pause(), MediaTrackNext: () => kit.skipToNextItem(), MediaTrackPrevious: () => kit.seekToTime(0) };
let pressed = 0;
function watching(key, goBack) {
  const [dx, dy] = KEYS[key] ?? [0, 0];
  if (MEDIA[key]) return MEDIA[key]();
  if (choice) {
    if (dy) choice.y = Math.max(0, Math.min(choice.options.length - 1, choice.y + dy));
    else if (key === 'Enter') { clearTimeout(again); const next = choice.set(choice.options[choice.y]); choice = next?.options ? Object.assign(next, { up: choice }) : null; }
    else if (goBack || dx) choice = choice.up ?? null;                                     // out of a list of More: More again
  }
  else if (row_) {
    if (dx) row_.x = Math.max(0, Math.min(row_.list.length - 1, row_.x + dx));
    else if (key === 'Enter') return play(films, row_.list[row_.x], queue);
    else if (goBack || dy > 0) row_ = null;
  }
  else if (at >= 0) {
    if (dx) at = Math.max(0, Math.min(acts.length - 1, at + dx));
    else if (key === 'Enter') acts[at][1]();
    else if (goBack || dy > 0) at = -1;
  }
  else if (goBack) return direct ? leave() : stop();
  else if (key === 'Enter') return offer ? skip() : toggle();
  else if (dx) return jump(dx * 10);
  else at = 0;
  drawBar(); reveal();
}
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  const goBack = ['BrowserBack', 'GoBack', 'Escape'].includes(e.key);
  if (!root.hasAttribute('homecore') || !(goBack || e.key === 'Enter' || KEYS[e.key] || MEDIA[e.key])) return;
  e.preventDefault();
  if (!goBack) e.stopImmediatePropagation();          // content.js must see a held Back
  if (type === 'keyup' || (e.repeat && !KEYS[e.key])) return;
  pressed = Date.now();
  if (root.hasAttribute('watching')) return watching(e.key, goBack);
  if (MEDIA[e.key]) { if (kit) MEDIA[e.key](); return; }
  const [dx, dy] = KEYS[e.key] ?? [];
  if (onTabs) {
    if (goBack) return goHome();
    if (dx) { tab = Math.max(0, Math.min(tabs.length - 1, tab + dx)); mark(tabs[tab]); clearTimeout(switching); switching = setTimeout(() => goTab(tab), 400); }       // a tab opens when the focus rests on it
    else if (dy > 0 || e.key === 'Enter') { if (page !== roots[tab]) goTab(tab); onTabs = false; page.shown?.(); }
  }
  else if (dx || dy) { if (page.move(dx, dy) === 'up' && page.root) toTabs(); }
  else if (e.key === 'Enter') page.ok();
  else if (pages.length) show(pages.pop());
  else if (page.root) toTabs();
  else goHome();
}, true);
// Apple's featured titles change by themselves while nobody presses a key, for some minutes.
setInterval(() => { const idle = Date.now() - pressed; if (idle > 7000 && idle < 300000 && root.hasAttribute('homecore') && !root.hasAttribute('watching')) page?.tick?.(); }, 8000);

// Waits for Apple's player. While Apple shows a window of its own (sign in, its welcome and privacy notice), Apple's page is on the screen.
const apple = () => document.querySelector('dialog[open]:not(.playback-view)');      // its video window (a live preview on its home page) is no question
// If somebody was signed in the last time, our words stand there from the first moment, and Apple's page comes to the front only when Apple says that nobody is.
let asking, trusting = !!localStorage.homecoreSignedIn;
if (trusting) root.setAttribute('homecore', '');
setTimeout(() => { if (trusting && kit && !kit.isAuthorized) { trusting = false; begin(); } }, 12000);
function begin() {
  asking = !!apple();
  const wait = trusting && !kit.isAuthorized && !asking;
  overlay.hidden = !root.toggleAttribute('homecore', wait || kit.isAuthorized && !asking);          // the bar of the player goes with our screen
  if (!kit.isAuthorized) kit.whenReflectionComplete().then(() => {                          // Apple's other pages may still hand over the account
    if (kit.isAuthorized) return;
    if (wait && trusting) { trusting = false; return begin(); }
    localStorage.removeItem('homecoreSignedIn'); health(true, false, 'Nobody is signed in');
  });
  if (!kit.isAuthorized || asking) return;
  localStorage.homecoreSignedIn = '1';
  roots = []; onTabs = false; pressed = Date.now();
  const w = wish; wish = '';                                                                 // HomeCore's wish counts once
  if (w === 'watch' && wished) product({ id: wished[2], type: wished[1] === 'show' ? 'Show' : 'Movie', title: '' }, true);
  else { goTab(w === 'search' ? 0 : 1); if (w === 'search' && words) page.hear({ text: decodeURIComponent(words) }); }
}
show(message('Opening Apple TV…', 'message opening'));
setInterval(() => { if (kit && !!apple() !== asking) begin(); }, 1000);
const waiting = setInterval(() => {
  try { kit = window.MusicKit?.getInstance(); } catch { }
  if (!kit) return;
  clearInterval(waiting);
  kit.addEventListener('authorizationStatusDidChange', begin);
  kit.addEventListener('playbackStateDidChange', () => {
    const S = MusicKit.PlaybackStates, over = root.hasAttribute('watching') && [S.completed, S.ended].includes(kit.playbackState), last = sleep === SLEEPS[1];
    if (kit.playbackState === S.paused && paused()) report();                                 // a pause or the end; a jump pauses Apple's player only for a moment
    if (over && (last || kit.nowPlayingItemIndex >= kit.queue.length - 1)) {
      const home = direct && !last;
      if (last) tell('sleep', { minutes: 1 });                                                // "When this ends": HomeCore turns the TV off
      stop(); if (home) goHome();                                                             // what HomeCore's address started ends in HomeCore
    }
    else { update(); if (at >= 0) drawBar(); }                                                // Pause becomes Play
  });
  kit.addEventListener('mediaSkipAvailable', offered);
  kit.addEventListener('nowPlayingItemDidChange', () => { if (root.hasAttribute('watching')) { drawBar(); reveal(); } });      // the next episode began
  kit.addEventListener('playbackTimeDidChange', update);
  kit.addEventListener('mediaPlaybackError', () => { problem = 'This did not play. Press Back and try another one.'; reveal(); });
  begin();
}, 200);
setTimeout(() => { if (kit) return; show(message('Apple TV does not answer. Press Back and try again.')); health(false, true, 'Apple TV did not open'); }, 60000);      // signed in or not: unknown
})();
