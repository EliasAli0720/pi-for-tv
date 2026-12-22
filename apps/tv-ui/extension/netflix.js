// Netflix with the remote, laid out like Netflix's own TV app and like appletv.js, so the services feel like one product: who is watching,
// Home with Netflix's billboard and rows, Shows, Movies, New & Popular, My List, a page per title (seasons, episodes, More Like This,
// trailers) and search. Netflix's own page stays alive behind our screen, drawn invisible. Every question here is one that page asks
// itself (its GraphQL), sent again with other variables, so nothing is invented. The first rows are the data Netflix puts into its page.
// Films play in Netflix's own player (/watch) with the keys of a TV and a bar of ours. If Netflix's page has no rows, Netflix's page shows.
// The keyboard for signing in is keys.js.
(() => {          // nothing here may replace the page's own names, such as window.open

// The Pi plays H.264 in hardware. Other formats would stutter, so Netflix should not send them. It is not told to be another device.
const slow = /av01|vp0?[89]|hev1|hvc1|dvh/i;
const supported = MediaSource.isTypeSupported.bind(MediaSource), canPlay = HTMLMediaElement.prototype.canPlayType, decoding = MediaCapabilities.prototype.decodingInfo;
MediaSource.isTypeSupported = type => !slow.test(type) && supported(type);
HTMLMediaElement.prototype.canPlayType = function (type) { return slow.test(type) ? '' : canPlay.call(this, type); };
MediaCapabilities.prototype.decodingInfo = async function (c) {
  return slow.test(c.video?.contentType) ? { supported: false, smooth: false, powerEfficient: false } : decoding.call(this, c);
};
const access = navigator.requestMediaKeySystemAccess.bind(navigator);
navigator.requestMediaKeySystemAccess = (system, configs) => {
  const fast = configs.map(c => ({ ...c, videoCapabilities: c.videoCapabilities?.filter(v => !slow.test(v.contentType)) }))
    .filter((c, i) => !configs[i].videoCapabilities?.length || c.videoCapabilities.length);           // a list of only slow formats is no list
  return fast.length ? access(system, fast) : Promise.reject(new DOMException('No such format here', 'NotSupportedError'));
};

const root = document.documentElement, watching = () => location.pathname.startsWith('/watch');
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms) => { for (const end = Date.now() + ms; !test() && Date.now() < end;) await sleep(200); return !!test(); };
const hours = s => !s ? '' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const clock = s => { s = Math.floor(s || 0); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const words = x => typeof x === 'string' ? x : typeof x?.text === 'string' ? x.text : '';
const session = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k)); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { } };

// HomeCore and this screen, see "What a streaming screen tells HomeCore" in docs/MODULE_GUIDE.md. In the address: #homecore-watch behind the
// address of a title plays it at once, #homecore-search=<words> opens the search with them, #homecore-check is the nightly check in a hidden tab.
// content.js brings the family's choices at the start and after every change.
const tell = (name, detail) => dispatchEvent(new CustomEvent('homecore-' + name, { detail: JSON.stringify(detail) }));
const hash = location.hash, checking = hash === '#homecore-check', straight = hash === '#homecore-watch' && +(location.pathname.match(/\/title\/(\d+)/)?.[1] ?? new URLSearchParams(location.search).get('jbv'));
let sought = hash.startsWith('#homecore-search=') ? decodeURIComponent(hash.slice(17)) : session('homecoreSought') ?? '';
session('homecoreSought', null);
let prefs = {}, health;                                              // health: what HomeCore heard about this start
const choices_ = p => { try { prefs = JSON.parse(p) ?? {}; } catch { } };
choices_(root.dataset.homecorePrefs ?? '{}');
const well = (ok, signed_in = true, reason = '') => { const now = JSON.stringify({ app: 'Netflix', ok, signed_in, reason }); if (now !== health) dispatchEvent(new CustomEvent('homecore-health', { detail: health = now })); };

// Netflix's questions. Its page asks with POST /graphql: a name, variables and the id of a query Netflix keeps. The shape of each question
// (body and x-netflix headers, never cookies) is remembered, also for later starts of the same Netflix version, and asked again with other
// variables. Every answer, the page's own and ours, adds what it says about titles to `known`.
const STORE = 'homecoreNetflixOps', PER_ASK = /^x-netflix\.(request\.id|request\.attempt|request\.originating\.url|context\.operation-name)$/;
const kept = (() => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } })();
const templates = kept.ops ?? {}, known = new Map(), listeners = new Set();
let version = kept.version, latest = {}, saving, lastError = '', kind = 'start';
const fail = e => { lastError = String(e?.message ?? e).slice(0, 160); console.warn('HomeCore Netflix:', lastError); return null; };
// For the test on the Pi: which questions are known, the last problem and the page on the screen. No data, no ids.
Object.defineProperty(window, '__homecoreNetflix', { configurable: true, get: () => ({ templates: Object.keys(templates).sort(), lastError, page: kind }) });
const save = () => { clearTimeout(saving); saving = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify({ version, ops: templates })); } catch { } }, 1000); };
function remember(url, headers, text) {
  let body; try { body = JSON.parse(text); } catch { return; }
  if (typeof body?.operationName !== 'string') return;
  const h = {};
  headers.forEach((v, k) => { if (/^(x-netflix\.|content-type$)/.test(k) && !/token|auth|cookie|csrf/.test(k)) h[k] = v; });
  latest = h;
  const v = h['x-netflix.context.app-version'];
  if (v && v !== version) { for (const k in templates) delete templates[k]; version = v; save(); }        // a new Netflix: its own shapes
  if (!templates[body.operationName]) { templates[body.operationName] = { url: String(url), headers: h, body: { ...body, variables: body.variables ?? {} } }; save(); }
  return body;
}
const VIDEO = /^(Show|Movie|Episode|Season|Supplemental)$/;
function absorb(op, vars, data, ours) {
  (function walk(o, d) {
    if (!o || typeof o !== 'object' || d > 16) return;
    if (Array.isArray(o)) { for (const v of o) walk(v, d + 1); return; }
    if (o.videoId && VIDEO.test(o.__typename ?? '')) { const k = known.get(+o.videoId) ?? {}; for (const key in o) if (o[key] != null) k[key] = o[key]; known.set(+o.videoId, k); }
    for (const key in o) if (o[key] && typeof o[key] === 'object') walk(o[key], d + 1);
  })(data, 0);
  for (const l of listeners) l(op, vars ?? {}, data, ours);
}
async function during(lesson, op, test) {                          // the page's own answer to op while a lesson runs, or null
  let got = null;
  const l = (o, vars, data, ours) => { if (o === op && !ours && test(vars)) got ??= data; };
  listeners.add(l); await lesson(); listeners.delete(l);
  return got;
}
const isGraph = u => { try { return /\/graphql$/.test(new URL(u, location.href).pathname); } catch { return false; } };
const pageFetch = window.fetch;
window.fetch = function (input, init) {
  let asked;
  try {
    const url = input instanceof Request ? input.url : String(input);
    if (isGraph(url)) asked = { url, headers: new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)), text: typeof init?.body === 'string' ? init.body : input instanceof Request && !init?.body ? input.clone().text() : null };
  } catch { }
  const answer = pageFetch.apply(this, arguments);
  if (asked?.text) answer.then(r => {
    const copy = r.clone();                            // before the page reads it
    return Promise.all([asked.text, copy.json()]).then(([text, j]) => { const b = remember(asked.url, asked.headers, text); if (b && j?.data) absorb(b.operationName, b.variables, j.data, false); });
  }).catch(() => { });
  return answer;
};
const xhrs = new WeakMap(), P = XMLHttpRequest.prototype, open_ = P.open, header_ = P.setRequestHeader, send_ = P.send;
P.open = function (method, url) { if (isGraph(url)) xhrs.set(this, { url: String(url), headers: new Headers() }); else xhrs.delete(this); return open_.apply(this, arguments); };
P.setRequestHeader = function (k, v) { try { xhrs.get(this)?.headers.append(k, v); } catch { } return header_.apply(this, arguments); };
P.send = function (body) {
  const a = xhrs.get(this), b = a && typeof body === 'string' ? remember(a.url, a.headers, body) : null;
  if (b) this.addEventListener('load', () => { try { absorb(b.operationName, b.variables, (this.responseType === 'json' ? this.response : JSON.parse(this.responseText))?.data, false); } catch { } });
  return send_.apply(this, arguments);
};
const fresh = id => id.replace(/[0-9a-f]/g, () => '0123456789abcdef'[Math.random() * 16 | 0]);
async function ask(op, vars = {}, wait = 0) {
  if (!templates[op] && wait) await until(() => templates[op], wait);
  const t = templates[op];
  if (!t) throw new Error(`${op}: Netflix's page has not asked it yet`);
  const headers = { ...t.headers };
  for (const [k, v] of Object.entries(latest)) if (!PER_ASK.test(k)) headers[k] = v;
  if (headers['x-netflix.request.id']) headers['x-netflix.request.id'] = fresh(headers['x-netflix.request.id']);
  if (headers['x-netflix.context.operation-name']) headers['x-netflix.context.operation-name'] = op;
  if (headers['x-netflix.request.attempt']) headers['x-netflix.request.attempt'] = '1';
  if (headers['x-netflix.request.originating.url']) headers['x-netflix.request.originating.url'] = location.href;
  const r = await pageFetch(t.url, { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ ...t.body, variables: { ...t.body.variables, ...vars } }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.data) {
    if (/PersistedQueryNotFound/i.test(JSON.stringify(j?.errors ?? ''))) { delete templates[op]; save(); }       // Netflix changed: learn it again
    throw new Error(`${op}: Netflix answered ${r.status}${j?.errors ? ' with errors' : ''}`);
  }
  absorb(op, vars, j.data, true);
  return j.data;
}

// What is missing is learnt from Netflix's own page behind ours, one thing at a time: its billboard's More info opens its page of a title
// (seasons, episodes, trailers, More Like This), its search box searches, and scrolling loads more rows. Its page then asks, and the shapes are kept.
const q = s => document.querySelector(s), press = s => { const b = q(s); b?.click(); return !!b; };
let lesson = Promise.resolve();
const learn = fn => lesson = lesson.then(fn).catch(fail);
const DETAIL = ['DetailModal', 'VideoDetailsModalSimilars', 'DetailModalTrailers', 'PreviewModalEpisodeSelector', 'PreviewModalEpisodeSelectorSeasonEpisodes'];
const learnDetails = () => learn(async () => {
  if (DETAIL.every(o => templates[o]) || !press('[data-uia="billboard-more-info"]')) return;
  await until(() => templates.VideoDetailsModalSimilars && templates.DetailModalTrailers, 8000);
  await until(() => templates.PreviewModalEpisodeSelectorSeasonEpisodes, 2000);   // a film has no episodes
  press('[data-uia="previewModal-closebtn"]');
});
const SEARCH = 'input[data-uia="navigation+actions+search+input"], [data-uia="search-box-input"], input#searchInput, input[name="searchInput"]',
  LAUNCHER = 'button[data-uia="navigation+actions+search+icon"], [data-uia="search-box-launcher"], button.searchTab, .searchTab';     // Netflix's names of 2026-12, then older ones
const typing = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
const type = (input, text) => { typing.call(input, text); input.dispatchEvent(new Event('input', { bubbles: true })); };
const learnSearch = term => learn(async () => {
  if (templates.SearchPageQueryResults) return;
  if (!q(SEARCH)) { press(LAUNCHER); await until(() => q(SEARCH), 2000); }
  const input = q(SEARCH);
  if (!input) return;
  type(input, term);
  await until(() => templates.SearchPageQueryResults, 6000);
  type(input, '');
});
const learnMore = () => learn(async () => {
  if (templates.FetchMoreSections) return;
  const s = document.scrollingElement;
  for (let i = 0; i < 4 && !templates.FetchMoreSections; i++) { s.scrollTop = s.scrollHeight; await until(() => templates.FetchMoreSections, 1500); }
  s.scrollTop = 0;
});
// Netflix's own menu behind our screen: a real click on its link makes its page load that tab, and a click on its Home link brings its page
// back. Never history.pushState with a made-up popstate, that breaks Netflix's app. wait() gets the rows its document had before the click.
const link = path => [...document.querySelectorAll('a[href]')].find(a => a.pathname === path);
const visit = (path, wait) => learn(async () => {
  const was = sign(); link(path)?.click();
  const got = await wait(was);
  link('/browse')?.click();
  return got;
});

// Netflix's data: the cache in its page (normalized, links are {__ref}) and plain answers. Both are read the same way.
const cache = {};
const R = x => x?.__ref ? cache[x.__ref] : x;
const field = (o, name) => { if (!o) return; if (o[name] !== undefined) return R(o[name]); const k = Object.keys(o).find(k => k.startsWith(name + '(')); return k ? R(o[k]) : undefined; };
function pictures(x, key = '', out = [], d = 0) {                     // every picture inside, with its name and size
  x = R(x);
  if (!x || typeof x !== 'object' || d > 4) return out;
  if (typeof x.url === 'string' && x.url) out.push({ key, url: x.url, w: +(x.width ?? key.match(/"width":(\d+)/)?.[1] ?? 0) });
  for (const [k, v] of Object.entries(x)) if (v && typeof v === 'object') pictures(v, k, out, d + 1);
  return out;
}
function art(x, big) {                                                // the smallest sharp one for a card, the largest for the background
  const all = pictures(x).filter(p => !/logo/i.test(p.key)).sort((a, b) => a.w - b.w);
  return (big ? all.at(-1) : all.find(p => p.w >= 300) ?? all.at(-1))?.url ?? '';
}
const merge = (a, b) => ({ ...a, ...Object.fromEntries(Object.entries(b ?? {}).filter(([, x]) => x !== '' && x != null)) });      // b's facts where it has some
const uniq = items => items.filter((t, i) => items.findIndex(o => o.id === t.id) === i);
const left = (at, length) => at > 30 && length && at < length * .95 ? length - at : 0;          // what is still to watch, 0 when not begun or done
const part = (at, length) => at > 0 && length ? Math.min(1, at / length) : 0;
function episode(e, show, sn) {                                           // one episode, from the answers about seasons or a title
  e = { ...R(e), ...known.get(+R(e)?.videoId) };
  const season = R(field(e, 'parentSeason')), n = e.number, s = season?.number ?? sn;
  return { id: +e.videoId, show, n, code: s && n ? `S${s}:E${n}` : n ? `Episode ${n}` : '', name: words(field(e, 'title')), small: art(e.artwork ?? e.boxart ?? e.storyArt),
    length: e.runtimeSec ?? e.displayRuntimeSec, at: R(e.bookmark)?.position, text: words(field(e, 'contextualSynopsis')), playable: e.isPlayable !== false, season: season?.videoId };
}
function title(card) {                                                // a card, a billboard or a video of Netflix's, as one title
  card = R(card);
  let v = card?.videoId ? card : R(field(card, 'unifiedEntity') ?? field(card, 'promotedEntity'));
  if (!v?.videoId) return;
  let ep = v.__typename === 'Episode' ? v : undefined;
  if (ep) v = R(field(ep, 'parentShow')) ?? v;                        // an episode in a row opens its series
  const id = +v.videoId, k = { ...v, ...known.get(id) }, own = card !== v ? pictures(field(card, 'contextualArtwork')) : [];
  ep ??= R(field(k, 'currentEpisode'));
  ep = ep?.videoId && +ep.videoId !== id ? episode(ep, id) : undefined;
  const logo = own.find(p => /logo/i.test(p.key) && !/brand/i.test(p.key))?.url || k.titleLogoBranded?.url || k.titleLogoUnbrandedStacked?.url || '';
  return { id, type: k.__typename, name: words(card.displayString) || words(field(k, 'title')) || '', logo,
    small: art(field(card, 'contextualArtwork')) || k.boxart?.url || k.boxartHighRes?.url || ep?.small || '',
    wide: k.storyArt?.url || (own.length ? art(field(card, 'contextualArtwork'), true) : '') || k.boxartHighRes?.url || k.boxart?.url || '',
    year: k.latestYear ?? k.releaseYear, rating: R(k.contentAdvisory)?.certificationValue, seasons: words(k.numSeasonsLabel),
    length: k.runtimeSec ?? k.displayRuntimeSec, at: R(k.bookmark)?.position, ep, playable: k.isPlayable !== false,
    text: words(field(card, 'contextualSynopsis')) || words(field(k, 'contextualSynopsis')) || words(k.textEvidence?.[0]) };
}
const pageOf = g => Object.values(g?.ROOT_QUERY ?? {}).map(R).find(p => /^Pinot.*Page$/.test(p?.__typename ?? ''));
function read(page) {                                                 // a page of Netflix: its billboard, its rows, where more rows begin
  const s = field(page, 'sections'), hero = [], rows = [];
  for (const e of s?.edges ?? []) {
    const sec = R(e?.node), list = field(sec, 'entities');
    if (list?.edges) { const items = uniq(list.edges.map(x => title(x?.node)).filter(Boolean)); if (items.length) rows.push({ title: words(sec.displayString), items }); }
    else { const t = title(field(sec, 'entity')); if (t) hero.push(t); }
  }
  const info = R(s?.pageInfo);
  return { hero, rows, more: info?.hasNextPage && info.endCursor ? { id: page.id, after: info.endCursor } : null };
}
const absorbCache = g => { for (const k in g) if (k !== 'ROOT_QUERY') cache[k] = g[k]; return g; };
// New & Popular is the one tab Netflix's page loads through its older interface, not with a question. After a click on its own link the rows
// are in its document, under the names of 2026-12-21: the name of each row, and of each card the id, the title and the picture.
const shelves = () => [...document.querySelectorAll('.lolomoRow')].map(r => ({ title: (r.querySelector('.row-header-title') ?? r.querySelector('.rowTitle'))?.textContent.trim() ?? '',
  items: uniq([...r.querySelectorAll('a[href^="/watch/"]')].map(a => ({ id: parseInt(a.getAttribute('href').slice(7)), name: a.getAttribute('aria-label') ?? '', small: a.querySelector('img.boxart-image')?.src ?? '' })).filter(t => t.id && t.small)) })).filter(r => r.items.length);
const sign = () => shelves().map(r => r.title + r.items[0].id).join();

// The tabs at the top, like Netflix's TV app. The last one changes who is watching.
const TABS = [['Search'], ['Home'], ['Shows', '/browse/genre/83', 'genre-83'], ['Movies', '/browse/genre/34399', 'genre-34399'], ['New & Popular', '/latest'], ['My List', '/browse/my-list', 'myProfile'], ['Profiles']];
const PROFILE = TABS.length - 1;
const shots = [el('img', { alt: '' }), el('img', { alt: '' })], stage = el('div', { id: 'stage' }, ...shots, el('i'));
const tabSign = name => `sign ${name === 'Search' ? 'search' : name === 'Home' ? 'home' : /^(tv shows|shows|series)$/i.test(name) ? 'tv' : /^movies$/i.test(name) ? 'trailer' : /^(new|live)/i.test(name) ? 'star' : name === 'My List' ? 'bookmark' : name === 'Kids' ? 'child' : 'people'}`;      // the sign of a tab (player.css); the last tab is who watches
const tabs = TABS.map(([name]) => el('button', { textContent: name, className: tabSign(name) })), view = el('div', { id: 'view' });
const screen = el('div', { id: 'homecore', className: 'atv nfx' }, stage, el('header', {}, el('b', { textContent: 'Netflix' }), el('nav', {}, ...tabs)), view);
root.append(screen);

let wanted = '', shot = 0;                                            // a large picture behind the page, faded in once it is loaded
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
let page, pages = [], tab = 1, onTabs = false, roots = [], lit, switching, home;
const mark = e => { if (lit !== e) lit?.classList.remove('on'); (lit = e)?.classList.add('on'); };
const focus = e => mark(onTabs ? tabs[tab] : e);
const signs = label => `sign ${/^(Restart|From the beginning|Play from beginning)$/.test(label) ? 'restart quiet' : label === 'Trailer' ? 'trailer quiet' : /^(More info|Details)$/.test(label) ? 'info' : 'play'}`;      // the sign of a button on a page (player.css)
const say = text => { const line = lit?.querySelector?.('span') ?? page?.note; if (line) line.textContent = text; };
function show(p) { page = p; kind = p.kind ?? 'message'; view.replaceChildren(p.node); screen.classList.toggle('root', !!p.root); screen.classList.remove('deep'); stage.classList.remove('dim'); backdrop(); p.shown?.(); }
function open(p) { if (page) pages.push(page); onTabs = false; show(p); }
function goTab(i) {
  clearTimeout(switching); tab = i; tabs.forEach((b, n) => b.classList.toggle('sel', n === i));
  const [, path, category] = TABS[i];
  pages = []; show(roots[i] ??= i === 0 ? search(true) : i === 1 ? home : browse(() => section(path, category), true));
}
const toTabs = () => { onTabs = true; page.top?.(); mark(tabs[tab]); };
const message = (text, className = 'message') => ({ node: el('p', { className, textContent: text }), move() { }, ok() { } });
// Shows, Movies and My List are Netflix's categories, asked as its page asks them: GetBrowsePage with "genre-83", "genre-34399" or "myProfile"
// (the bare number gets no rows). Its page asks that only when its own link is clicked, so the first time, and after a new Netflix, the
// link is clicked and the page's own answer is used.
async function section(path, category) {
  if (category && templates.GetBrowsePage) { const d = await ask('GetBrowsePage', { categoryId: category }).catch(fail); if (d || templates.GetBrowsePage) return d && read(d.page); }
  const changed = { hero: [], rows: [], why: 'Netflix changed this page. HomeCore cannot show it now.' };
  if (!await until(() => link(path), 3000)) return changed;
  if (!category) {                                                    // New & Popular: wait until other rows than before are there, with their cards
    const rows = await visit(path, async was => await until(() => location.pathname === path && sign() && sign() !== was, 12000) && (await sleep(1000), shelves()));
    return rows?.length ? { hero: [], rows } : changed;
  }
  const d = await during(() => visit(path, () => until(() => templates.GetBrowsePage, 8000)), 'GetBrowsePage', v => v.categoryId === category)
    ?? (templates.GetBrowsePage && await ask('GetBrowsePage', { categoryId: category }).catch(fail));
  return d && read(d.page);
}

// Rows of pictures below each other. Each row remembers its place.
const meter = p => el('i', { className: 'meter' }, el('i', { style: `transform: scaleX(${p})` }));
function about(t) {
  const ep = t.ep, rest = ep ? left(ep.at, ep.length) : left(t.at, t.length);
  if (rest) return [ep?.code, `${hours(rest)} left`].filter(Boolean).join(' · ');
  return [t.type === 'Show' ? 'Series' : t.type === 'Movie' ? 'Film' : t.type === 'Supplemental' ? 'Trailer' : '', t.year, t.type === 'Movie' ? hours(t.length) : t.seasons].filter(Boolean).join(' · ');
}
function card(t) {
  const p = t.ep ? part(t.ep.at, t.ep.length) : part(t.at, t.length);
  return el('button', {}, el('img', { src: t.small, loading: 'lazy', alt: '' }), ...(p ? [meter(p)] : []), el('b', { textContent: t.name }), el('span', { textContent: about(t) }));
}
function lanes(box) {
  const rows = [], lines = [], at = [];
  const cards = i => lines[i].lastChild.children;
  const scroll = i => { const c = cards(i); lines[i].lastChild.style.transform = `translateX(${-(c[Math.max(0, at[i] - 2)]?.offsetLeft ?? 0)}px)`; };
  const make = (r, it, n) => r.make?.(it, n) ?? card(it);
  return {
    rows, lines, at, scroll, item: i => rows[i].items[at[i]],
    add(more) { for (const r of more) { rows.push(r); at.push(r.at ?? 0); lines.push(box.appendChild(el('section', { className: r.look ?? '' }, ...(r.title ? [el('h2', { textContent: r.title })] : []), el('div', {}, ...r.items.map((it, n) => make(r, it, n)))))); } },
    fill(i, items, x = 0) { rows[i].items = items; at[i] = Math.max(0, Math.min(x, items.length - 1)); lines[i].lastChild.replaceChildren(...items.map((it, n) => make(rows[i], it, n))); },
    draw(i) { focus(cards(i)[at[i]]); scroll(i); lines.forEach((l, n) => l.classList.toggle('past', n < i)); },
    slide(i, dx) { at[i] = Math.max(0, Math.min(rows[i].items.length - 1, at[i] + dx)); },
  };
}
const lift = (box, line) => box.style.transform = `translateY(calc(14rem - ${line.offsetTop}px))`;      // the row with the focus goes up under the top

// Home and the other tabs: Netflix's billboard large at the top (Play, More info), rows below, more rows when the focus comes near the end.
function browse(load, isRoot) {
  const node = el('div', { id: 'browse' }), box = el('div', { className: 'lanes' }), logo = el('img', { alt: '' }), name = el('h1'), line = el('p', { className: 'line' });
  const meta = el('p', { className: 'meta' }), text = el('p', { className: 'text' }), buttons = el('div', { className: 'buttons' }, el('button', { textContent: 'Play', className: signs('Play') }), el('button', { textContent: 'More info', className: signs('More info') + ' quiet' }));
  const hero = el('div', { className: 'hero' }, line, logo, name, meta, text, buttons);
  let d, rl, y = 0, bx = 0, first = 0, busy, more, adding, broken;
  logo.onerror = () => { broken = true; logo.hidden = true; name.hidden = false; };
  const drawHero = () => {
    const h = d.hero[0], t = merge(h, title(known.get(h.id) ?? {}));       // with what Netflix's page asked about it since
    logo.hidden = broken || !(t.logo || h.logo); name.hidden = !logo.hidden; name.textContent = h.name || t.name; if (!logo.hidden) logo.src = h.logo || t.logo;
    line.textContent = t.type === 'Show' ? 'SERIES' : t.type === 'Movie' ? 'FILM' : '';
    meta.textContent = [t.year, t.rating, t.type === 'Show' ? t.seasons : hours(t.length)].filter(Boolean).join(' · ');
    text.textContent = h.text || t.text || '';
    const rest = t.ep ? left(t.ep.at, t.ep.length) : left(t.at, t.length);
    buttons.firstChild.textContent = rest ? (t.ep?.code ? `Resume ${t.ep.code}` : 'Resume') : 'Play';
    backdrop(h.wide || t.wide);
  };
  const draw = () => {
    screen.classList.toggle('deep', y > first);
    if (y === 0) { drawHero(); focus(buttons.children[bx]); box.style.transform = ''; return; }
    rl.draw(y - 1); backdrop();
    if (y === first) box.style.transform = ''; else lift(box, rl.lines[y - 1]);
  };
  async function grow() {                                             // Netflix's next rows, the way its page loads them when it scrolls
    if (!more || adding) return;
    adding = true;
    const { id, after } = more;
    let got = null;
    if (!templates.FetchMoreSections) got = await during(learnMore, 'FetchMoreSections', v => v.sectionsAfterCursor === after);
    got ??= await ask('FetchMoreSections', { ...(id ? { pageId: id } : {}), sectionsAfterCursor: after }, 3000).catch(fail);
    adding = false;
    const r = got?.page && read(got.page);
    if (!r || more?.after !== after) return;
    more = r.more; rl.add(r.rows.filter(x => !rl.rows.some(o => o.title === x.title && o.items[0]?.id === x.items[0]?.id)));
  }
  async function fill() {
    if (busy) return;
    busy = true; node.replaceChildren(el('p', { className: 'message', textContent: 'Loading…' }));
    const got = await Promise.resolve().then(load).catch(fail);
    busy = false;
    if (!got?.rows.length && !got?.hero.length) { d = null; node.replaceChildren(el('p', { className: 'message', textContent: got?.why ?? 'Netflix sent nothing here. Press OK to try again.' })); return; }
    d = got; more = got.more; box.replaceChildren(); rl = lanes(box); rl.add(got.rows);
    y = first = d.hero.length ? 0 : 1;
    node.replaceChildren(...(d.hero.length ? [hero] : []), box);
    if (page === self) { draw(); rl.lines.forEach((_, i) => rl.scroll(i)); }
  }
  const self = {
    node, root: isRoot, kind: isRoot === 'home' ? 'home' : 'tab', rows: () => rl?.rows ?? [],
    shown() { if (d) { draw(); rl.lines.forEach((_, i) => rl.scroll(i)); } else { focus(); fill(); } },
    top() { y = first; if (d) draw(); },
    move(dx, dy) {
      if (!d) return dy < 0 ? 'up' : undefined;
      if (dy) { if (y + dy < first) return 'up'; y = Math.min(rl.rows.length, y + dy); if (y >= rl.rows.length - 2) grow(); }
      else if (y === 0) bx = Math.max(0, Math.min(1, bx + dx));
      else rl.slide(y - 1, dx);
      draw();
    },
    ok() {
      if (!d) return fill();
      if (y > 0) return open(details(rl.item(y - 1)));
      const t = merge(d.hero[0], title(known.get(d.hero[0].id) ?? {}));
      if (bx) open(details(d.hero[0])); else play(t.ep && left(t.ep.at, t.ep.length) ? t.ep.id : t.id, { show: t.id, title: t.name, picture: t.wide, line: t.ep?.code ?? '', sid: t.ep?.season });
    },
  };
  fill();
  return self;
}

// Playing goes to Netflix's own player. What the bar there shows (title, the episodes of the season) goes with it.
function play(id, ctx = {}, restart) {
  session('homecoreWatch', { ...ctx, id });
  session('homecoreRestart', restart ? id : null);
  location.assign('/watch/' + id);
}

// A series or a film, like Netflix's TV app: the large picture, logo, facts, Play or Resume, Restart, Trailer,
// then seasons and episodes, More Like This, and Trailers & More.
const seasonsOf = new Map(), episodesOf = new Map();                  // asked once per page load
function seasonsIn(id, total = 20) {
  if (!seasonsOf.has(id)) seasonsOf.set(id, ask('PreviewModalEpisodeSelector', { showId: id, seasonCount: Math.max(templates.PreviewModalEpisodeSelector?.body.variables.seasonCount ?? 1, total) }, 8000)
    .then(d => (field(R(d.videos?.[0]), 'seasons')?.edges ?? []).map(e => R(e.node)).filter(s => s?.videoId)
      .map((s, i) => ({ id: +s.videoId, name: words(s.title) || `Season ${s.number ?? i + 1}`, count: R(s.episodes)?.totalCount })))
    .catch(x => { seasonsOf.delete(id); throw x; }));
  return seasonsOf.get(id);
}
function episodesIn(s, show) {                                        // the episodes of one season
  if (!episodesOf.has(s.id)) episodesOf.set(s.id, ask('PreviewModalEpisodeSelectorSeasonEpisodes', { seasonId: s.id, ...(s.count ? { count: Math.max(s.count, templates.PreviewModalEpisodeSelectorSeasonEpisodes?.body.variables.count ?? 0) } : {}) }, 8000)
    .then(d => { const v = R(d.videos?.[0]); return (field(v, 'episodes')?.edges ?? []).map(x => episode(x.node, show, v?.number)).filter(e => e.id); }).catch(x => { episodesOf.delete(s.id); throw x; }));
  return episodesOf.get(s.id);
}
const brief = ({ id, code, name, small, length }) => ({ id, code, name, small, length });      // of an episode, what the bar of the player needs
function details(t0) {
  const node = el('div', { id: 'product' }), logo = el('img', { className: 'logo', alt: '' }), name = el('h1', { textContent: t0.name ?? '' });
  const meta = el('p', { className: 'meta' }), text = el('p', { className: 'text' }), cast = el('p', { className: 'cast' }), buttons = el('div', { className: 'buttons' });
  const note = el('p', { className: 'note', textContent: 'Loading…' }), box = el('div', { className: 'lanes' });
  node.append(el('div', { className: 'top' }, logo, name, meta, text, cast, buttons, note), box);
  let t = t0, acts = [], rows = [], rl, y = 0, bx = 0, seasons = [], season = 0, eps = [], done, broken;
  logo.hidden = true; logo.onerror = () => { broken = true; logo.hidden = true; name.hidden = false; };
  const pills = () => rows.findIndex(r => r.look === 'pills'), list = () => rows.findIndex(r => r.look === 'episodes');
  const ctx = () => ({ show: t.id, title: t.name, picture: t.wide || t.small, seasons: seasons.map(s => ({ id: s.id, name: s.name })), season, eps: eps.map(brief) });
  const draw = () => {
    screen.classList.toggle('deep', y > 0); stage.classList.toggle('dim', y > 0);
    if (y === 0) { focus(buttons.children[bx]); box.style.transform = ''; return; }
    const p = pills(), both = y - 1 === list() && p >= 0;                                   // the seasons stay in sight above their episodes
    rl.draw(y - 1); if (both) rl.lines[p].classList.remove('past');
    lift(box, rl.lines[both ? p : y - 1]);
  };
  const episodeCard = e => el('button', {}, el('img', { src: e.small, loading: 'lazy', alt: '' }), ...(part(e.at, e.length) ? [meter(part(e.at, e.length))] : []),
    el('span', { textContent: [e.n ? `Episode ${e.n}` : e.code, left(e.at, e.length) ? `${hours(left(e.at, e.length))} left` : hours(e.length)].filter(Boolean).join(' · ') }),
    el('b', { textContent: e.name }), el('p', { textContent: e.text }));
  async function pick(i) {                                           // another season: its episodes in the row
    season = i;
    const q = list(), got = await episodesIn(seasons[i], t.id).catch(fail);
    if (season !== i || !got || q < 0) return;
    eps = got; rl.fill(q, eps, Math.max(0, eps.findIndex(e => left(e.at, e.length))));
    if (page === self && y - 1 === q) draw(); else rl.scroll(q);
  }
  function build(like, trailers) {
    const keep = rl && { y, bx, at: [...rl.at] }, ep = t.ep && { ...t.ep, ...eps.find(e => e.id === t.ep.id) };
    const src = !broken && t.logo; logo.hidden = !src; name.hidden = !!src; if (src) logo.src = src; name.textContent = t.name;
    meta.textContent = [t.year, t.rating, t.type === 'Show' ? t.seasons || (seasons.length > 1 ? `${seasons.length} Seasons` : '') : hours(t.length), ...(t.genres ?? []).slice(0, 2)].filter(Boolean).join(' · ');
    text.textContent = t.text ?? ''; cast.textContent = t.cast?.length ? `Cast: ${t.cast.slice(0, 4).join(', ')}` : '';
    acts = []; rows = []; note.textContent = '';
    if (t.type === 'Show') {
      const rest = ep && left(ep.at, ep.length), first = eps[0];
      if (ep) {
        acts.push([rest ? `Resume ${ep.code}` : `Play ${ep.code}`.trim(), () => play(ep.id, ctx())]);
        if (rest) acts.push(['Restart', () => play(ep.id, ctx(), true)]);
        note.textContent = [ep.code && ep.name ? `${ep.code} · ${ep.name}` : ep.name, rest && `${hours(rest)} left`].filter(Boolean).join(' · ');
      } else acts.push([first?.code ? `Play ${first.code}` : 'Play', () => play(first?.id ?? t.id, ctx())]);     // Netflix's player chooses where the series is
      if (seasons.length > 1) rows.push({ look: 'pills', items: seasons, make: s => el('button', { textContent: s.name }), at: season });
      if (eps.length) rows.push({ title: seasons.length > 1 ? '' : 'Episodes', look: 'episodes', items: eps, make: episodeCard, at: Math.max(0, eps.findIndex(e => e.id === ep?.id)) });
      else if (done) note.textContent ||= 'The episodes did not load. Play still works.';
    } else {
      const rest = left(t.at, t.length);
      acts.push([rest ? 'Resume' : 'Play', () => play(t.id, ctx())]);
      if (rest) { acts.push(['Restart', () => play(t.id, ctx(), true)]); note.textContent = `${hours(rest)} left`; }
    }
    if (trailers.length) acts.push(['Trailer', () => play(trailers[0].id, { show: t.id, title: t.name, line: trailers[0].name, trailer: true })]);
    if (like.length) rows.push({ title: 'More Like This', items: like });
    if (trailers.length) rows.push({ title: 'Trailers & More', items: trailers });
    if (!t.playable) note.textContent = 'Netflix says this cannot be played now.';                   // before what is left of it: this is why Play does nothing
    if (!done) note.textContent = 'Loading…';
    buttons.replaceChildren(...acts.map(([label]) => el('button', { textContent: label, className: signs(label) })));
    box.replaceChildren(); rl = lanes(box); rl.add(rows);
    if (pills() >= 0) [...rl.lines[pills()].lastChild.children].forEach((b, n) => b.classList.toggle('sel', n === season));
    if (keep && keep.at.length === rl.at.length) { ({ y, bx } = keep); keep.at.forEach((x, i) => rl.at[i] = Math.min(x, rows[i].items.length - 1)); }
    y = Math.min(y, rows.length); bx = Math.min(bx, acts.length - 1);
    if (page === self) { backdrop(t.wide); draw(); rl.lines.forEach((_, i) => rl.scroll(i)); }
  }
  async function load() {
    const id = t0.id;
    build([], []);
    const d = await ask('DetailModal', { unifiedEntityId: `Video:${id}`, hasPromoVideoOverride: false }, 8000).catch(fail), v = d?.unifiedEntities?.find(u => +u?.videoId === id);
    if (v) {
      const now = title(v);
      t = merge(t0, { ...now, small: t0.small || now.small, ep: now.ep ?? t0.ep,
        cast: (field(v, 'cast')?.edges ?? []).map(e => R(e.node)?.name).filter(Boolean), genres: (field(v, 'genreTags')?.edges ?? []).map(e => R(e.node)?.name).filter(Boolean) });
      build([], []);
    }
    if (t.type === 'Show') {
      if (templates.PreviewModalEpisodeSelectorSeasonEpisodes);
      else if (location.search.includes('jbv=')) await until(() => templates.PreviewModalEpisodeSelectorSeasonEpisodes, 10000);   // Netflix's own page of it is open behind ours
      else await learnDetails();
      if (!templates.PreviewModalEpisodeSelectorSeasonEpisodes && !session('homecoreLearnt')) {    // once: Netflix's own page of this series teaches it
        session('homecoreLearnt', 1); session('homecoreReturn', { id }); return location.assign('/browse?jbv=' + id);
      }
      seasons = await seasonsIn(id, v?.seasons?.totalCount).catch(fail) ?? [];
      const sid = +R(field(R(field(v, 'currentEpisode')), 'parentSeason'))?.videoId || t.ep?.season;
      season = Math.max(0, seasons.findIndex(s => s.id === sid));
      if (seasons.length) eps = await episodesIn(seasons[season], t.id).catch(fail) ?? [];
      build([], []);
    }
    const ids = (v?.similars ?? []).map(s => String(R(s)?.videoId)).filter(x => x !== 'undefined').slice(0, 40);
    const extra = (field(v, 'supplementalVideosList')?.edges ?? []).map(e => +R(e.node)?.videoId).filter(Boolean);
    const [like, trailers] = await Promise.all([
      ids.length ? ask('VideoDetailsModalSimilars', { ids }, 10000).then(d => uniq((d.entities ?? []).map(title).filter(Boolean))).catch(fail) : null,
      extra.length ? ask('DetailModalTrailers', { videoIds: extra }, 10000).then(d => uniq((d.videos ?? []).map(title).filter(Boolean))).catch(fail) : null]);
    done = true; build(like ?? [], trailers ?? []);
  }
  const self = {
    node, note, kind: 'title',
    shown() { backdrop(t.wide); kind = 'title'; if (rl) { rl.lines.forEach((_, i) => rl.scroll(i)); draw(); } },
    move(dx, dy) {
      if (dy) y = Math.max(0, Math.min(rows.length, y + dy));
      else if (y === 0) bx = Math.max(0, Math.min(acts.length - 1, bx + dx));
      else { rl.slide(y - 1, dx); if (y - 1 === pills() && rl.at[y - 1] !== season) { const i = rl.at[y - 1]; [...rl.lines[y - 1].lastChild.children].forEach((b, n) => b.classList.toggle('sel', n === i)); pick(i); } }
      draw();
    },
    ok() {
      if (y === 0) return acts[bx]?.[1]();
      const i = y - 1, r = rows[i];
      if (r.look === 'pills') { y++; return draw(); }                                     // OK on a season goes to its episodes
      if (r.look === 'episodes') { const e = rl.item(i); return e.playable ? play(e.id, ctx()) : say('Netflix says this cannot be played now'); }
      const it = rl.item(i);
      if (it.type === 'Supplemental') return play(it.id, { show: t.id, title: t.name, line: it.name, trailer: true });
      open(details(it));
    },
  };
  load().catch(fail);
  return self;
}

// Search: letters on the left, a grid of what Netflix finds on the right. Before any letter: the last searches and one of Netflix's rows.
// Holding the microphone button writes the words.
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'Space', 'Delete', 'Clear'];
const recent = () => { try { return JSON.parse(localStorage.homecoreSearches || '[]'); } catch { return []; } };
async function find(term) {
  if (!templates.SearchPageQueryResults) {                           // the first time: Netflix's own search box, its answer is used
    const got = await during(() => learnSearch(term), 'SearchPageQueryResults', v => v.searchTerm === term);
    if (got) return got;
  }
  return ask('SearchPageQueryResults', { searchTerm: term }, 3000);
}
function search(isRoot) {
  const mic = el('i'), text = el('b'), field_ = el('div', { id: 'field' }, mic, text), hint = el('p');
  const keys = LETTERS.map(t => el('button', { textContent: t })), found = el('div', { id: 'found' });
  mic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6.2-3.8a.9.9 0 0 0-1.8 0 4.4 4.4 0 0 1-8.8 0 .9.9 0 0 0-1.8 0 6.2 6.2 0 0 0 5.3 6.130V20H8.7a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8h-2.4v-2.670a6.2 6.2 0 0 0 5.3-6.130z"/></svg>';
  const node = el('div', { id: 'search' }, el('div', {}, field_, el('div', { className: 'keys' }, ...keys), hint), el('div', { id: 'frame' }, found));
  let term = '', lines = [], key = 0, y = -1, x = 0, timer, quiet;          // y = -1: the letters, else a line of three in the grid
  const tile = it => it.words ? el('button', { className: 'words' }, el('b', { textContent: it.words }))
    : el('button', {}, el('img', { src: it.small, loading: 'lazy', alt: '' }), el('b', { textContent: it.name }), el('span', { textContent: about(it) }));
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
    text.textContent = term || 'Search'; text.scrollLeft = text.scrollWidth; field_.classList.toggle('empty', !term);
    if (y < 0) return focus(keys[key]);
    x = Math.min(x, lines[y].length - 1); const t = lines[y][x].e;
    focus(t); found.style.transform = `translateY(min(0px, calc(24rem - ${t.offsetTop}px)))`;
  };
  const before = () => {
    const row = home?.rows?.().find(r => !r.items.some(t => t.ep ? left(t.ep.at, t.ep.length) : left(t.at, t.length)));      // the first row nobody has begun: its name is in the account's language
    fill([{ title: 'Recent searches', items: recent().map(words => ({ words })) }, { title: row?.title, items: row?.items.slice(0, 9) ?? [] }],
      'Choose letters, or hold the microphone button and say a series or a film.');
  };
  const look = async () => {
    const asked = term.trim();
    if (!asked) { before(); if (page === self) draw(); return; }
    const d = await find(asked).catch(fail);
    if (asked !== term.trim()) return;                                                    // more letters came in the meantime
    const items = d?.page ? uniq(read(d.page).rows.flatMap(r => r.items)).slice(0, 48) : [];
    fill([{ items }], d ? `Nothing found for “${asked}”. Try fewer letters.` : 'Netflix did not answer. Try again in a moment.');
    if (page === self) draw();
  };
  const say_ = (words, now) => { hint.textContent = words; field_.classList.toggle('hears', !!now); if (!now) mic.style.transform = ''; };
  before(); say_('Or hold the microphone button and talk');
  const self = {
    node, root: isRoot, kind: 'search', shown() { if (!term.trim()) before(); draw(); }, top: draw,
    hear(news) {                                                                          // from the remote's microphone, see music.js
      clearTimeout(quiet);
      if (news.start) say_('Listening', true);
      else if (news.level >= 0) { mic.style.transform = `scale(${1 + Math.min(1, news.level) * .7})`; quiet = setTimeout(() => say_('One moment', true), 700); }
      else { say_(news.problem || (news.text ? 'Or hold the microphone button and talk' : 'Hold the button, talk, then let go')); if (news.text) self.lookFor(news.text); }
    },
    lookFor(text) { term = text; y = -1; draw(); look().then(() => { if (lines.length && page === self) { y = 0; x = 0; draw(); } }); },      // whole words: what Netflix finds gets the focus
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
        return it.type === 'Supplemental' ? play(it.id, { title: it.name, trailer: true }) : open(details(it));
      }
      const k = LETTERS[key];
      term = k === 'Clear' ? '' : k === 'Delete' ? term.slice(0, -1) : term + (k === 'Space' ? ' ' : term && !term.endsWith(' ') ? k.toLowerCase() : k);
      draw(); clearTimeout(timer); timer = setTimeout(look, 400);
    },
  };
  return self;
}
addEventListener('homecore-talk', e => {
  const news = JSON.parse(e.detail);
  if (!root.hasAttribute('homecore') || !page || kind === 'gate' || kind === 'start') return;
  if (news.start) { onTabs = false; if (!page.hear) { if (page.root) goTab(0); else open(search(false)); } }
  page.hear?.(news);
});
function lookFor(text) {                                              // words from HomeCore's search or from a phone: this screen's search, with them
  onTabs = false;
  if (!page.lookFor) { if (page.root) goTab(0); else open(search(false)); }
  page.lookFor(text);
}
addEventListener('homecore-typed', e => { const { text } = JSON.parse(e.detail); if (text && root.hasAttribute('homecore') && page && kind !== 'gate' && kind !== 'start') lookFor(text); });

// Who is watching: Netflix's own choice, drawn big, whenever Netflix shows it (at a start, as its TV app does). OK presses Netflix's button.
const FACES = 'button[data-uia^="profile-selector+"]', BROWSE = '[data-uia="billboard-more-info"], [data-uia="navigation+actions+search+icon"], [data-uia="search-box-launcher"], .lolomo, .mainView';
const faceOf = b => b.querySelector('img')?.src || b.querySelector('[style*=background]')?.style.backgroundImage.match(/url\("?(.*?)"?\)/)?.[1] || '';
const facesUp = () => [...document.querySelectorAll(FACES)].filter(b => faceOf(b));     // Add Profile has no face
const browseUp = () => !facesUp().length && !!q(BROWSE);
let profile, choosing, handedOver;
function gate() {
  const buttons = facesUp(), names = buttons.map(b => b.textContent.trim());
  const faces = buttons.map((b, i) => el('button', {}, el('img', { src: faceOf(b), alt: '' }), el('span', { textContent: names[i] })));
  const node = el('div', { id: 'gate' }, el('h1', { textContent: 'Who is watching?' }), el('div', {}, ...faces));
  let x = Math.max(0, names.findIndex(n => n.toLowerCase() === profile?.toLowerCase())); const draw = () => faces.forEach((f, i) => f.classList.toggle('on', i === x));
  return { node, kind: 'gate', count: buttons.length, shown: draw, move(dx) { x = Math.max(0, Math.min(faces.length - 1, x + dx)); draw(); },
    async ok() {
      const chosen = names[x]; choosing = true;
      buttons[x].click(); show(message('Opening Netflix…', 'message opening'));
      await until(() => !facesUp().length, 15000);
      await until(() => browseUp() || facesUp().length, 10000);
      choosing = false;
      if (facesUp().length) return showGate();
      if (!browseUp()) { handedOver = true; return root.removeAttribute('homecore'); }      // a profile lock or another question: Netflix's page
      const back = session('homecoreReturn');
      if (back?.wish) { session('homecoreReturn', null); return location.assign(`/title/${back.id}#homecore-watch`); }      // HomeCore wanted this title, and Netflix asked who watches first: now it plays
      if (profile && chosen.toLowerCase() !== profile.toLowerCase()) { session('homecoreSought', sought || null); return location.assign('/browse'); }      // the rows in this page are another profile's
      profile = chosen; tabs[PROFILE].textContent = chosen; start();                           // Netflix drew its Home in this page: no new load
    } };
}
function showGate() { pages = []; onTabs = false; show(gate()); }
setInterval(() => {
  if (watching() || choosing || kind === 'start') return;
  const n = facesUp().length;
  if (n && (root.hasAttribute('homecore') || handedOver) && (kind !== 'gate' || n !== page.count)) { handedOver = false; root.setAttribute('homecore', ''); showGate(); }
  else if (!n && kind === 'gate' && browseUp()) start();                                 // Netflix went on by itself
  else if (handedOver && browseUp()) { handedOver = false; location.assign('/browse'); }   // after Netflix's own question: our Home
}, 1000);

// Home from the data inside the page, then the page of a title again after watching it.
let ssr;                                                             // the data inside the page, kept: Netflix's app may clear it
function start() {
  const r = read(pageOf(ssr) ?? {});
  if (!r.hero.length && heroAsked) r.hero.push(heroAsked);
  if (!r.rows.length && !r.hero.length) { root.removeAttribute('homecore'); kind = 'netflix'; return well(false, true, "Netflix changed its page. HomeCore shows Netflix's own page instead"); }
  home = browse(() => r, 'home'); roots = [, home]; pages = []; onTabs = false; goTab(1); well(true);
  if (checking) return;                                              // the nightly check: nothing is opened, and nothing is pressed on Netflix's page behind
  const again = session('homecoreReturn');
  session('homecoreReturn', null);
  if (again?.id) open(details({ id: again.id })); else if (sought) lookFor(sought);
  sought = '';
  setTimeout(learnDetails, 2000);                                    // after Netflix's page has settled
}
// Signing in and other pages are Netflix's own. If nobody is signed in, HomeCore hears it, and who came from HomeCore for a film reads why there is none.
function away() {
  if (!/\/login/i.test(location.pathname) && window.netflix?.reactContext?.models?.userInfo?.data?.membershipStatus !== 'ANONYMOUS') return;
  well(false, false, 'Nobody is signed in to Netflix');
  if (hash === '#homecore-watch' || session('homecoreReturn')) root.append(el('p', { id: 'homecore-why', textContent: 'Netflix is signed out. Sign in to watch.' }));
}
// From HomeCore: the address of a title with #homecore-watch plays it at once, where it was left. Netflix is asked first, with a question kept
// from before: its answer says whether the title can play, which episode goes on, and what HomeCore hears while it plays. If it cannot play, or
// Netflix does not say, the page of the title opens as usual and says so, or Netflix's sign-in does.
async function fromHome(id) {
  root.setAttribute('homecore', ''); show(message('Opening Netflix…', 'message opening')); kind = 'start';
  const d = await ask('DetailModal', { unifiedEntityId: `Video:${id}`, hasPromoVideoOverride: false }, 8000).catch(fail), t = title(d?.unifiedEntities?.find(u => +u?.videoId === id));
  if (t?.playable) return play(t.ep?.id ?? id, { show: id, title: t.name, picture: t.wide, line: t.ep?.code ?? '', sid: t.ep?.season, home: true });
  session('homecoreReturn', { id, wish: 1 }); location.replace('/browse');
}
let heroAsked;                                                       // the billboard Netflix's page asks about itself, if the rows have none
listeners.add((op, vars, data, ours) => { if (op === 'DetailModal' && !ours && !heroAsked) heroAsked = title(data?.unifiedEntities?.[0]); });
const OURS = /^\/(browse|ProfilesGate|Kids)/i;                       // the pages of Netflix that have a screen here
async function begin() {
  if (watching()) return watch();
  if (!OURS.test(location.pathname)) return away();
  ssr = window.netflix?.reactContext?.models?.graphql?.data;
  if (ssr) absorbCache(ssr);
  const me = window.netflix?.reactContext?.models?.userInfo?.data;
  profile = typeof me?.name === 'string' ? me.name : undefined; if (profile) tabs[PROFILE].textContent = profile;
  root.setAttribute('homecore', ''); show(message('Opening Netflix…', 'message opening')); kind = 'start';
  if (checking) return start();                                      // a hidden tab has slow timers: the first page from the data in the page, at once
  await until(() => facesUp().length || browseUp(), 12000);          // Netflix's app decides: its choice of faces or its Home
  if (facesUp().length) { await until(() => facesUp().every(faceOf), 2000); well(true); return showGate(); }
  if (!heroAsked && !read(pageOf(ssr) ?? {}).hero.length) await until(() => heroAsked, 2000);
  start();
}
const first = () => begin().catch(e => { root.removeAttribute('homecore'); throw e; });
if (straight) fromHome(straight);
else {
  if (OURS.test(location.pathname)) { root.setAttribute('homecore', ''); show(message('Opening Netflix…', 'message opening')); kind = 'start'; }      // from the first moment on, so Netflix's page is not seen while it builds itself
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', first) : first();
}

// Netflix's trailers play behind the screen: each one is stopped the moment it starts. Its sound is left alone: Netflix remembers a player
// that was made silent, the film then starts without sound too, and the remote has nothing to change that.
const still = v => { if (root.hasAttribute('homecore') && !watching() && !v.paused) v.pause(); };
addEventListener('play', e => { if (e.target instanceof HTMLVideoElement) still(e.target); }, true);
setInterval(() => document.querySelectorAll('video').forEach(still), 500);
// The film always has its full sound: how loud it is belongs to the TV. Netflix's own volume and mute are remembered from one film to the next.
function loud() {
  const p = player(), v = video();
  if (!(p?.getMuted?.() ?? p?.isMuted?.()) && !v?.muted && Math.min(p?.getVolume?.() ?? 1, v?.volume ?? 1) >= 1) return;
  try { p?.setMuted?.(false); p?.setVolume?.(1); } catch { }
  if (v) { v.muted = false; v.volume = 1; }
}

// Watching, in Netflix's own player. OK presses what Netflix offers right now (skip the intro or recap, the next episode, still watching),
// else pauses. Left and right jump 10 s. Up or Down: a bar with Pause, Back 10 s, Forward 10 s, Start over, Next episode, Episodes, Audio,
// Subtitles, More (Speed, Sleep timer, the shelf of HomeCore). Back closes what is open, then returns to the page of the title, or to HomeCore
// if HomeCore started the film. What is Netflix's is found by its own names (data-uia, its player object): they are the same in every
// language of an account, words such as "Off" are not.
const OFFER = '[data-uia^="player-skip"], [data-uia^="next-episode-seamless-button"], [data-uia="interrupt-autoplay-continue"]';
const offer = () => [...document.querySelectorAll(OFFER)].find(b => b.offsetParent);
function player() {            // Netflix's own player: moving the <video> itself makes Netflix stop with an error. The film's is "watch-…", a preview has another
  try { const p = netflix.appContext.state.playerApp.getAPI().videoPlayer, ids = p.getAllPlayerSessionIds(); return p.getVideoPlayerBySessionId(ids.findLast(i => i.startsWith('watch-')) ?? ids.at(-1)); } catch { }
}
const video = () => document.querySelector('video');
const paused = () => player()?.isPaused?.() ?? video()?.paused ?? false;
const ptitle = el('h1'), psub = el('p', { className: 'sub' }), pbar = el('i'), ptime = el('p', { className: 'time' }), strip = el('div', { className: 'strip' }), controls = el('div', { className: 'controls' });
const info = el('div', { className: 'info' }, ptitle, psub, el('div', { className: 'bar' }, pbar), ptime, strip, controls), choices = el('div', { className: 'choices' }, el('div'));
let ctx, hide, at = -1, acts = [], choice, row, following, told, nap, flash = '', flashing, wishing;      // at: the button of the bar, -1 when closed. row: the episodes, when open
// told: what HomeCore heard last. nap: the sleep timer chosen here, minutes, 0 for off, 'end'. flash: a sentence in the time line for a moment
const current = () => +location.pathname.split('/')[2];
function now() {                                                     // what plays: the title, and the episode of the season if it is one
  const id = current(), eps = ctx?.eps ?? [], i = eps.findIndex(e => e.id === id);
  return { id, i, ep: eps[i], next: eps[i + 1] };
}
const quality = () => { const v = [...document.querySelectorAll('video')].find(v => v.videoWidth), w = v?.videoWidth; return !w ? '' : w >= 3800 ? '4K' : w >= 1900 ? '1080p' : w >= 1260 ? '720p' : `${v.videoHeight}p`; };   // what the Pi receives
function update() {
  const p = player(), v = video(), n = now(), t = (p?.getCurrentTime?.() ?? (v?.currentTime ?? 0) * 1000) / 1000, d = (p?.getDuration?.() ?? (v?.duration || 0) * 1000) / 1000;
  ptitle.textContent = ctx?.title || 'Netflix';
  psub.textContent = n.ep ? [n.ep.code, n.ep.name].filter(Boolean).join(' · ') : ctx?.id === n.id ? ctx.line ?? '' : '';
  pbar.style.transform = `scaleX(${d ? Math.min(1, t / d) : 0})`;
  ptime.textContent = flash || (d ? [`${clock(t)} of ${clock(d)}${paused() ? ', paused' : ''}`, quality()].filter(Boolean).join(' · ') : '');
}
// What HomeCore hears while a film or an episode plays: every 15 s, and once when it pauses, ends or is left. The address is the one of the film
// or the series, so that HomeCore opens the series and the next episode comes. Trailers are not told.
const address = () => `https://www.netflix.com/title/${ctx.show}`;
const playing = () => { const p = player(); return !!p && p.getDuration?.() > 0 && !paused() && !p.getEnded?.(); };
function report(on) {
  const p = player(), n = now(), code = n.ep?.code ?? (ctx?.id === n.id ? ctx.line : '') ?? '';
  if (!p || !ctx?.show || !ctx.title || ctx.trailer) return;
  tell('watch', told = { app: 'Netflix', title: ctx.title, detail: code.replace(/^S(\d+):E(\d+)$/, 'Season $1, episode $2'), picture: ctx.picture ?? '', url: address(),
    position_s: Math.floor(p.getCurrentTime() / 1000), duration_s: Math.floor(p.getDuration() / 1000), playing: on });
}
// The family's choices from HomeCore's Settings. When a film or a series starts, the sound and the subtitles of their language are chosen if it
// has them: once, so that a choice in the bar stays, and again only for another title or other choices. A track is known by Netflix's own
// language code (zh is also cmn, zh-Hans, zh-CN) and marks, never by its name: the plain one goes before audio description and closed captions.
const lang = t => String(t.bcp47 ?? '').toLowerCase(), speaks = (t, l) => { const c = lang(t).split('-')[0]; return c === l || l === 'zh' && c === 'cmn'; };
const odd = t => +((t.trackType ?? 'PRIMARY') !== 'PRIMARY' || t.rawTrackType === 'CLOSEDCAPTIONS' || /hant|-tw|-hk/.test(lang(t)));      // also Traditional Chinese, if there is Simplified
const fit = (list, used, l) => used && speaks(used, l) && !odd(used) ? null : list.filter(t => speaks(t, l)).sort((a, b) => odd(a) - odd(b))[0];
async function wishes() {
  const key = [ctx?.show ?? current(), prefs.audio, prefs.subtitles].join();
  if (!prefs.audio && !prefs.subtitles || wishing === key || session('homecoreChosen') === key) return;
  wishing = key;
  if (!await until(() => tracks(player(), 'Audio').length, 30000) || wishing !== key) return;
  session('homecoreChosen', key);
  const p = player(), text = subtitle(p), all = [...p[`get${text}TrackList`]()], none = t => t.isNoneTrack || t.isForcedNarrative, used = p[`get${text}Track`](), on = used && !none(used);
  const a = prefs.audio && fit([...p.getAudioTrackList()], p.getAudioTrack(), prefs.audio);
  const s = prefs.subtitles === 'off' ? on && (all.find(t => t.isNoneTrack) ?? all.find(t => t.isForcedNarrative)) : prefs.subtitles && fit(all.filter(t => !none(t)), on ? used : null, prefs.subtitles);
  if (a) await Promise.resolve().then(() => p.setAudioTrack(a)).catch(fail);
  if (s) await Promise.resolve().then(() => p[`set${text}Track`](s)).catch(fail);
}
addEventListener('homecore-prefs', e => { choices_(e.detail); if (watching() && ctx !== undefined) wishes(); });
const SKIP = '[data-uia="player-skip-intro"], [data-uia="player-skip-recap"]';      // what "Skip intros" presses by itself. Never the next episode, never the credits
// Sound and subtitles: the tracks Netflix's player names, in our list (getAudioTrackList, getAudioTrack, setAudioTrack, and for subtitles
// getTimedTextTrackList, getTimedTextTrack, setTimedTextTrack or the older getTextTrackList…). Netflix's "Off" is a track too, named in the
// language of the account, so its mark tells: isNoneTrack, or, as on the TV on 2026-12-21, the track for signs only (isForcedNarrative),
// which Netflix itself calls Off. A language can come twice, plain and as closed captions: those say so.
const named = x => { const n = x?.displayName ?? x?.label ?? x?.language ?? ''; return n && x.rawTrackType === 'CLOSEDCAPTIONS' ? `${n} [CC]` : n; };
const subtitle = p => p?.getTimedTextTrackList ? 'TimedText' : 'Text';
const tracks = (p, kind) => [...p?.[`get${kind}TrackList`]?.() ?? []].filter(t => named(t) && !t.isNoneTrack && !t.isForcedNarrative).filter((x, i, a) => a.findIndex(o => named(o) === named(x)) === i);
function choose(kind) {
  const p = player(), used = p[`get${kind}Track`](), all = [...p[`get${kind}TrackList`]()], none = all.find(t => t.isNoneTrack) ?? all.find(t => t.isForcedNarrative), off = none && (!used || used.isNoneTrack || used.isForcedNarrative);
  const options = tracks(p, kind).map(t => ({ name: named(t), on: !off && named(t) === named(used), pick: () => p[`set${kind}Track`](t) }));       // Netflix takes only a track of its own list
  if (none) options.unshift({ name: 'Off', on: !!off, pick: () => p[`set${kind}Track`](none) });
  choice = { options, y: Math.max(0, options.findIndex(o => o.on)) };
}
// More: the speed, the sleep timer and the shelf. The minutes go to HomeCore, which warns and turns the TV off. "When this ends" waits here for
// the end, see watch(). The shelf line says what HomeCore did with it: its answer is the new list of the shelf in the family's choices.
const SLEEPS = [15, 30, 45, 60, 90];
function sleeps() {
  const set = m => () => { nap = m; if (m !== 'end') tell('sleep', { minutes: m }); };
  const options = [{ name: 'Off', on: nap === 0, pick: set(0) }, { name: 'When this ends', on: nap === 'end', pick: set('end') }, ...SLEEPS.map(m => ({ name: `${m} minutes`, on: nap === m, pick: set(m) }))];
  choice = { options, y: Math.max(0, options.findIndex(o => o.on)) };
}
const shelved = () => !!prefs.shelf?.includes(address());
async function pin() {
  const was = shelved();
  tell('pin', { app: 'Netflix', title: ctx.title, picture: ctx.picture ?? '', url: address() });
  const done = await until(() => shelved() !== was, 4000);
  flash = !done ? 'The shelf did not take it. It may be full' : was ? 'It is off the shelf now' : 'It is on the shelf now';
  clearTimeout(flashing); flashing = setTimeout(() => { flash = ''; update(); }, 4000); redraw();
}
function more() {
  choice = { y: 0, options: [...(player()?.setPlaybackRate || video() ? [{ name: 'Speed', open: speeds }] : []), { name: 'Sleep timer', open: sleeps },
    ...(ctx?.show && ctx.title && !ctx.trailer ? [{ name: shelved() ? 'Take off the shelf' : 'Put on the shelf', pick: pin }] : [])] };
}
const SPEEDS = [.75, 1, 1.25, 1.5];
function speeds() {                                                  // Netflix's player sets the speed, as in its own web player, else the <video> does
  const p = player(), v = video(), rate = p?.getPlaybackRate?.() ?? v?.playbackRate;
  choice = { options: SPEEDS.map(r => ({ name: r === 1 ? 'Normal' : `${r}×`, on: rate === r, pick() { if (p?.setPlaybackRate) p.setPlaybackRate(r); else v.playbackRate = r; } })), y: Math.max(0, SPEEDS.indexOf(rate)) };
}
async function nextEpisode() {                                       // the next of the season, or the first of the next season
  const n = now();
  if (n.next) return n.next;
  const s = ctx?.seasons?.[ctx.season + 1];
  if (n.i < 0 || n.i !== ctx.eps.length - 1 || !s) return;
  const d = await ask('PreviewModalEpisodeSelectorSeasonEpisodes', { seasonId: s.id }).catch(fail), v = R(d?.videos?.[0]);
  const eps = (field(v, 'episodes')?.edges ?? []).map(x => episode(x.node, ctx.show, v?.number)).filter(e => e.id);
  return eps[0] && { ...eps[0], eps };
}
function drawBar() {
  acts = [];
  if (at >= 0) {
    const p = player(), n = now(), text = subtitle(p);
    acts.push([paused() ? 'Play' : 'Pause', toggle], ['Back 10 s', () => seek(-1)], ['Forward 10 s', () => seek(1)], ['Start over', () => p ? p.seek(0) : video() && (video().currentTime = 0)]);
    if (following) acts.push(['Next episode', () => go(following)]);
    if (n.i >= 0) acts.push(['Episodes', () => { row = { x: n.i }; }]);
    if (tracks(p, 'Audio').length > 1) acts.push(['Audio', () => choose('Audio')]);
    if (tracks(p, text).length) acts.push(['Subtitles', () => choose(text)]);
    acts.push(['More', more]);
    at = Math.min(at, acts.length - 1);
  }
  controls.replaceChildren(...acts.map(([label], i) => el('button', { textContent: label, ariaLabel: label, className: i === at && !choice && !row ? 'on' : '' })));
  const on = controls.children[at];                                                         // a long row moves, so that the chosen button shows
  controls.style.transform = on ? `translateX(${-Math.max(0, on.getBoundingClientRect().right - controls.getBoundingClientRect().left - controls.clientWidth)}px)` : '';
  choices.firstChild.replaceChildren(...(choice?.options ?? []).map((o, i) => el('button', { textContent: o.name, className: `${i === choice.y ? 'on' : ''} ${o.on ? 'sel' : ''}` })));
  choices.firstChild.style.transform = `translateY(calc(var(--u) * ${-6.4 * Math.max(0, (choice?.y ?? 0) - 6)}))`;
  info.classList.toggle('open', at >= 0);
  if (!row) return strip.replaceChildren();
  if (!strip.firstChild) strip.append(el('div', {}, ...ctx.eps.map(e => el('button', {}, el('img', { src: e.small, loading: 'lazy', alt: '' }),
    el('span', { textContent: [e.code, hours(e.length)].filter(Boolean).join(' · ') }), el('b', { textContent: e.name })))));
  const cards = strip.firstChild.children;
  [...cards].forEach((c, i) => c.classList.toggle('on', i === row.x));
  strip.firstChild.style.transform = `translateX(${-((cards[Math.max(0, row.x - 2)]?.offsetLeft ?? 0) - cards[0].offsetLeft)}px)`;
}
function reveal() {
  info.classList.add('shown'); update(); clearTimeout(hide);
  hide = setTimeout(() => { if (!paused()) { info.classList.remove('shown'); at = -1; choice = null; row = null; drawBar(); } }, at >= 0 ? 8000 : 4000);
}
const go = e => play(e.id, { ...ctx, ...(e.eps ? { season: ctx.season + 1, eps: e.eps.map(brief) } : {}) });
const redraw = () => { drawBar(); reveal(); };
function toggle() {
  const p = player(), v = video();
  if (p) paused() ? p.play() : p.pause(); else if (v) v.paused ? v.play() : v.pause();
  reveal(); setTimeout(redraw, 300);                                 // its button then says Play or Pause, however long Netflix takes
}
function seek(dx) {
  const p = player(), v = video();
  if (p) p.seek(Math.max(0, p.getCurrentTime() + dx * 10000)); else if (v) v.currentTime = Math.max(0, v.currentTime + dx * 10);
  reveal();
}
function leave() {                                                   // back to the page of what was watched, or Home
  const n = now();
  if (ctx?.show && (ctx.id === n.id || n.i >= 0)) session('homecoreReturn', { id: ctx.show });
  location.assign('/browse');
}
async function lineup() {                                            // started from the billboard or from HomeCore: the season of this episode, for Episodes and Next episode in the bar
  if (!ctx?.sid || ctx.eps) return;
  const seasons = await seasonsIn(ctx.show).catch(fail) ?? [], season = seasons.findIndex(s => s.id === +ctx.sid), eps = season >= 0 && await episodesIn(seasons[season], ctx.show).catch(fail);
  if (!eps) return;
  Object.assign(ctx, { seasons: seasons.map(s => ({ id: s.id, name: s.name })), season, eps: eps.map(brief) }); session('homecoreWatch', ctx);
}
function watch() {
  ctx = session('homecoreWatch');
  if (ctx && ctx.id !== current() && !(ctx.eps ?? []).some(e => e.id === current())) ctx = null;      // from an older visit
  kind = 'player'; root.append(el('div', { id: 'homecore-player' }, info, choices));
  if (session('homecoreRestart') === current()) { session('homecoreRestart', null); until(() => player()?.getDuration?.() > 0, 30000).then(ok => { if (ok) player().seek(0); }); }
  setInterval(() => { if (info.classList.contains('shown')) update(); }, 1000);
  let was = current(), on = false;
  const next = () => nextEpisode().then(e => { if (was === current()) following = e; }, fail);
  setInterval(() => {
    loud();
    const p = player(), moved = current() !== was, now_ = playing();
    if (on && !now_) report(false);                                  // it paused or ended
    on = now_;
    if (prefs.skip_intro) [...document.querySelectorAll(SKIP)].find(b => b.offsetParent)?.click();
    // The sleep timer waits for the end: the film is over, or Netflix offers the next episode or has gone on to it. It stops there, and HomeCore turns the TV off
    if (nap === 'end' && p && (moved || p.getEnded?.() || p.getDuration?.() > 0 && p.getCurrentTime() >= p.getDuration() - 1000 || q('[data-uia^="next-episode-seamless-button"]')?.offsetParent)) { nap = undefined; p.pause(); tell('sleep', { minutes: 1 }); }
    if (!moved) return;                                              // Netflix went on to the next episode
    if (following?.eps && following.id === current()) Object.assign(ctx, { season: ctx.season + 1, eps: following.eps.map(brief) });      // of the next season
    was = current(); following = undefined; next();
  }, 1000);
  setInterval(() => { if (playing()) report(true); }, 15000);
  addEventListener('pagehide', () => { if (told?.playing) tell('watch', { ...told, playing: false }); });
  lineup().then(next); wishes();
}
function watchKey(key, goBack) {
  const [dx, dy] = STEPS[key] ?? [0, 0];
  if (MEDIA.includes(key)) return toggle();
  if (choice) {
    const o = choice.options[choice.y], up = choice;
    if (dy) choice.y = Math.max(0, Math.min(choice.options.length - 1, choice.y + dy));
    else if (key === 'Enter' && o.open) { o.open(); choice.up = up; }                                                      // a list inside More: Back returns to More
    else if (key === 'Enter') { Promise.resolve().then(o.pick).catch(fail); choice = null; }      // Netflix answers a track it does not take with a promise that fails
    else if (goBack || dx) choice = choice.up ?? null;
  }
  else if (row) {
    if (dx) row.x = Math.max(0, Math.min(ctx.eps.length - 1, row.x + dx));
    else if (key === 'Enter') return go(ctx.eps[row.x]);
    else if (goBack || dy > 0) row = null;
  }
  else if (at >= 0) {
    if (dx) at = Math.max(0, Math.min(acts.length - 1, at + dx));
    else if (key === 'Enter') acts[at][1]();
    else if (goBack || dy > 0) at = -1;
  }
  else if (goBack) return ctx?.home ? dispatchEvent(new Event('homecore-home')) : leave();      // a film that HomeCore started returns there
  else if (key === 'Enter') return offer() ? offer().click() : toggle();
  else if (dx) return seek(dx);
  else at = 0;
  drawBar(); reveal();
}

// The remote
const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }, MEDIA = ['MediaPlayPause', 'MediaPlay', 'MediaPause'];
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  const goBack = ['BrowserBack', 'GoBack', 'Escape'].includes(e.key);
  if (!e.isTrusted) return;                           // the keys sent to Netflix's own page
  const ours = watching() ? goBack || e.key === 'Enter' || STEPS[e.key] || MEDIA.includes(e.key) : root.hasAttribute('homecore') && (goBack || e.key === 'Enter' || STEPS[e.key]);
  if (!ours) return;
  e.preventDefault();
  if (!goBack) e.stopImmediatePropagation();          // content.js must see a held Back
  if (type === 'keyup' || (e.repeat && !STEPS[e.key])) return;
  if (watching()) return watchKey(e.key, goBack);
  if (!page) return;
  const [dx, dy] = STEPS[e.key] ?? [];
  if (kind === 'gate' || kind === 'start') {
    if (dx || dy) page.move(dx, dy); else if (e.key === 'Enter') page.ok(); else dispatchEvent(new Event('homecore-home'));
    return;
  }
  if (onTabs) {
    if (goBack) return dispatchEvent(new Event('homecore-home'));
    if (dx) { tab = Math.max(0, Math.min(tabs.length - 1, tab + dx)); mark(tabs[tab]); clearTimeout(switching); if (tab !== PROFILE) switching = setTimeout(() => goTab(tab), 400); }       // a tab opens when the focus rests on it
    else if (tab === PROFILE && e.key === 'Enter') location.assign('/ProfilesGate');
    else if (tab !== PROFILE && (dy > 0 || e.key === 'Enter')) { if (page !== roots[tab]) goTab(tab); onTabs = false; page.shown?.(); }
  }
  else if (dx || dy) { if (page.move(dx, dy) === 'up' && page.root) toTabs(); }
  else if (e.key === 'Enter') page.ok();
  else if (pages.length) show(pages.pop());
  else if (page.root) toTabs();
  else dispatchEvent(new Event('homecore-home'));
}, true);
})();
