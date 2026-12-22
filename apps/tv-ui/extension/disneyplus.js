// Disney+ with the remote, like primevideo.js and netflix.js: a screen of ours over Disney's own web app. Who is watching, Home with Disney's
// billboard, Continue watching, its brands and rows, Movies, Series, a page per title with seasons, episodes, Suggested, Extras and details,
// and search. Every page is an answer of Disney's own explore API: the address and headers of the questions Disney's page asks are noted,
// as netflix.js does, and asked again for other pages. In memory only, never stored or shown: they carry the sign-in token. Nothing is invented.
// The shapes: Disney's web app itself (its bundles and SDK config) and the open-source SlyGuy add-on for Kodi (github.com/matthuisman/slyguy.addons,
// slyguy.disney.plus 0.20.34: api.py, plugin.py, constants.py), read, not run.
// Films play in Disney's own player (/play/…) with the keys of a TV and the bar of netflix.js. Signed out, a screen says so and opens
// Disney's log-in, typed with keys.js. Where Disney's page asks nothing, Disney's page shows.
// HomeCore hears what plays, the shelf, the sleep timer and whether this screen still draws, and sends the family's choices:
// "What a streaming screen tells HomeCore" in docs/MODULE_GUIDE.md.
(() => {          // nothing here may replace the page's own names, such as window.open

// The Pi plays H.264 in hardware. Disney also offers HEVC and others, which would stutter, so it should not send them. It is not told to be another device.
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

// Disney's player may keep its video and buttons in a closed shadow root, which no search reaches: each root is noted as it is made.
// Its mode stays what Disney asked for.
const roots = new WeakMap(), attach = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (o) { const r = attach.call(this, o); roots.set(this, r); return r; };

const root = document.documentElement;
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const signs = label => `sign ${/^(Restart|From the beginning|Play from beginning)$/.test(label) ? 'restart quiet' : label === 'Trailer' ? 'trailer quiet' : /^(More info|Details)$/.test(label) ? 'info' : 'play'}`;      // the sign of a button on a page (player.css)
const rem = () => innerWidth / 192, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms) => { for (const end = Date.now() + ms; !test() && Date.now() < end;) await sleep(200); return !!test(); };
const hours = s => !s ? '' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const clock = s => { s = Math.floor(s || 0); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const session = (k, v) => { try { if (v === undefined) return JSON.parse(sessionStorage.getItem(k)); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { } };
const where = () => location.pathname.replace(/^(\/[a-z]{2}(-[a-z]{2,4})?)+(?=\/)/i, '');                  // without /en-gb/ or /eu/
const to = p => location.pathname.slice(0, location.pathname.length - where().length) + p;
const signedIn = () => { try { const k = Object.keys(localStorage).find(k => k.startsWith('__bam_sdk_session_info')); return k ? !!JSON.parse(localStorage[k])?.account : undefined; } catch { } };   // only yes or no is read

// HomeCore. The end of the address says what it wants: #homecore-watch plays the title of this address at once, #homecore-search=<words> opens
// the search with them, #homecore-check is the nightly look in a hidden tab, where nothing may play. Read now, before Disney's app changes the address.
const toHome = (name, detail) => dispatchEvent(new CustomEvent(`homecore-${name}`, { detail: JSON.stringify(detail) }));
const hash = location.hash.match(/^#homecore-(watch|check|search)(?:=(.*))?$/) ?? [], CHECK = hash[1] === 'check';
let wanted = hash[1] === 'watch' ? { watch: where().match(/^\/browse\/([^/]+)/)?.[1] } : hash[1] === 'search' ? { search: (() => { try { return decodeURIComponent(hash[2] ?? ''); } catch { return ''; } })() } : null;
if (CHECK) HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('The nightly check plays nothing', 'NotAllowedError'));
let prefs = {}, pinned, noted, well;                  // the family's choices, what the shelf was asked, a sentence in the bar's time line for a moment, and whether HomeCore knows how this screen is
const note = text => { noted = { text, until: Date.now() + 4000 }; };
function family(json) {
  try { prefs = JSON.parse(json) ?? {}; } catch { }
  if (pinned && !!prefs.shelf?.includes(pinned.url) !== pinned.was) { note(pinned.was ? 'This is off the shelf now' : 'This is on the shelf now'); pinned = null; if (watching) reveal(); }
}
family(root.dataset.homecorePrefs); addEventListener('homecore-prefs', e => family(e.detail));
// Once: the first page is drawn, nobody is signed in, or Disney's own page shows because ours could not be drawn
const health = (ok, reason = '', signed_in = true) => { if (!well) toHome('health', { app: 'Disney+', ok, signed_in, reason }); well = true; };

// Disney's questions: its page asks …/explore/v1.x/page/…, set/…, season/…, search, deeplink with headers that carry the sign-in token.
// The address and the newest headers are kept here in memory, and the same questions are asked for other ids.
const EXPLORE = /^(https?:\/\/[^/]+\/explore\/v[\d.]+\/)([A-Za-z]+)/;
let api, lastError = '';
const kinds = new Set();
const fail = e => { lastError = String(e?.message ?? e).slice(0, 160); console.warn('HomeCore Disney+:', lastError); return null; };
// For the test on the Pi: which questions were seen, the last problem and the page on the screen. No data, no ids, no headers.
Object.defineProperty(window, '__homecoreDisney', { configurable: true, get: () => ({ learnt: [...kinds].sort(), lastError, view: page?.node.id || page?.node.className || '', video: watching ? video() : null, find: sel => deep(sel),
  tracks: ['audio', 'captions'].map(k => (mp()?.[k]?.availableTracks ?? []).map(t => `${codes(t)} ${rank(t)}${t.isSelected ? ' on' : ''}`)) }) });     // find: for tests, also inside Disney's closed roots. tracks: what the choice of language sees
function learn(url, headers) {
  const m = String(url).match(EXPLORE), h = {};
  if (!m) return;
  new Headers(headers).forEach((v, k) => { h[k] = v; });
  if (!h.authorization) return;
  kinds.add(m[2]); api = { base: m[1], headers: h };
}
const pageFetch = window.fetch;
window.fetch = function (input, init) {
  try { learn(input instanceof Request ? input.url : input, init?.headers ?? (input instanceof Request ? input.headers : undefined)); } catch { }
  return pageFetch.apply(this, arguments);
};
const xhrs = new WeakMap(), P = XMLHttpRequest.prototype, open_ = P.open, header_ = P.setRequestHeader, send_ = P.send;
P.open = function (method, url) { if (EXPLORE.test(String(url))) xhrs.set(this, { url: String(url), headers: new Headers() }); else xhrs.delete(this); return open_.apply(this, arguments); };
P.setRequestHeader = function (k, v) { try { xhrs.get(this)?.headers.append(k, v); } catch { } return header_.apply(this, arguments); };
P.send = function () { const a = xhrs.get(this); if (a) try { learn(a.url, a.headers); } catch { } return send_.apply(this, arguments); };
// The sizes Disney's own web app asks for (its details page: 15 rows with their titles, 15 titles a row)
const PAGE = { enhancedContainersLimit: 15, limit: 15 };
async function ask(kind, id = '', params = {}, body) {
  if (!await until(() => api, 20000)) throw new Error("Disney+'s page has not asked its own questions");
  const u = new URL(`${api.base}${kind}${id ? `/${encodeURIComponent(id)}` : ''}`);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, Array.isArray(v) ? v.join(',') : v);
  const r = await pageFetch.call(window, u, { method: body ? 'POST' : 'GET', headers: { ...api.headers, ...body && { 'content-type': 'application/json' } }, body: body && JSON.stringify(body) });
  if (r.status === 401) renew();
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.data) throw new Error(`${kind}: ${r.status}${j?.errors?.[0]?.code ? ` ${j.errors[0].code}` : ''}`);
  return j.data;
}
function renew() {                                   // the sign-in token ran out while our screen was up: Disney's page starts again and gets a new one
  if (Date.now() - (session('homecoreDisneyRenew') ?? 0) < 120000) return;
  session('homecoreDisneyRenew', Date.now()); session('homecoreReturn', page?.t?.id ?? null); location.assign(to('/home'));
  well = true;                                       // HomeCore hears how the screen is after this new start
}

// Disney's data: titles, rows and title pages, read the way Disney's web app reads them
const IMAGES = 'https://disney.images.edge.bamgrid.com/ripcut-delivery/v2/variant/disney/';
const pic = (id, width) => id ? `${IMAGES}${id}/scale?width=${width}&format=webp` : '';
const art = (v, specs) => { for (const s of specs) { const [a, b, r] = s.split('/'), id = v?.artwork?.[a]?.[b]?.[r]?.imageId; if (id) return id; } };
const CARD = ['standard/tile/1.78', 'standard/thumbnail/1.78', 'tile/background/1.78'], THUMB = ['standard/thumbnail/1.78', 'standard/tile/1.78'];
const HERO = ['tile/background/3.00', 'collection/background/3.00', 'tile/background/1.78', 'details/background/1.78', 'hero/background/1.78', 'standard/tile/1.78'];
const BACKDROP = ['details/background/1.78', 'standard/background/1.78', 'tile/background/1.78', 'hero/background/1.78', 'standard/tile/1.78'];
const LOGO = ['standard/title_treatment/3.32', 'standard/title_treatment/1.78', 'mono/title_treatment/3.32'];
const words = x => typeof x === 'string' ? x : x?.text ?? x?.displayText ?? '';
const brief = d => typeof d === 'string' ? d : d?.medium ?? d?.brief ?? d?.full ?? '';
const CW = '76aed686-1837-49bd-b4f5-5d2a27c0c8d4';                                    // Continue watching, as in SlyGuy's constants.py
const actionsOf = o => (o?.actions ?? []).flatMap(a => a.type === 'upsell' || a.type === 'modal' ? [a, ...a.actions ?? []] : [a]);
const progress = o => { const p = o?.personalization?.userState?.progress ?? o?.progress ?? {}; return { done: (p.progressPercentage ?? 0) / 100, left: p.secondsRemaining ?? 0 }; };
function title(o) {                                  // a card: what has a page of its own (a film, a series, a brand) or plays by itself (an extra)
  const v = o?.visuals ?? {}, a = actionsOf(o), browse = a.find(x => x.type === 'browse' && x.pageId), playback = a.find(x => x.type === 'playback' || x.type === 'trailer');
  const name = v.title ?? v.name ?? '';
  if (!name || !browse && !playback?.deeplinkId) return;
  const code = v.seasonNumber && v.episodeNumber ? `S${v.seasonNumber} E${v.episodeNumber}` : '';
  return { id: browse?.pageId, name, ep: [code, v.episodeTitle].filter(Boolean).join(' · '), about: brief(v.description),
    status: o.actions?.some(x => x.type === 'upsell') ? 'Not in your plan' : words(v.prompt), small: pic(art(v, CARD), 640), soft: pic(art(v, CARD), 64),
    wide: pic(art(v, HERO), 1920), logo: pic(art(v, LOGO), 800), play: playback?.deeplinkId && { id: playback.deeplinkId }, ...progress(o) };
}
function rowsOf(pg) {                                // the rows of a page: the billboard first, then Continue watching, then Disney's order
  const rows = (pg?.containers ?? []).filter(c => (c.type === 'set' || Array.isArray(c.items)) && c.type !== 'episodes' && c.type !== 'details').map(c => {
    const style = c.style?.name ?? '';
    return { id: c.id, name: words(c.visuals?.name), params: c.params, hero: /^hero/.test(style) && style !== 'hero_inline_single', brand: /^brand/.test(style),
      cw: c.id === CW || /continue_watching/.test(style), items: (c.items ?? []).map(title).filter(Boolean) };
  });
  return [...rows.filter(r => r.hero).slice(0, 1), ...rows.filter(r => r.cw && !r.hero), ...rows.filter(r => !r.cw && !r.hero)];
}
async function fill(r) {                             // a row Disney sends empty: its titles come from Disney's set
  const d = await ask('set', r.id, { ...r.params, limit: 15 }).catch(fail);
  r.items = (d?.set?.items ?? []).map(title).filter(Boolean);
  return r;
}
function detailsOf(pg) {                             // a title page: Disney's page of a film or a series
  const v = pg?.visuals ?? {}, m = v.metastringParts ?? {}, cs = pg?.containers ?? [], a = actionsOf(pg);
  const facts = cs.find(c => c.type === 'details')?.visuals ?? {}, eps = cs.find(c => c.type === 'episodes');
  const locked = pg?.actions?.some(x => x.type === 'upsell'), playback = !locked && a.find(x => x.type === 'playback'), trailer = a.find(x => x.type === 'trailer');
  if (!pg?.id || !playback && !trailer && !eps && !facts.title) return;
  const years = m.releaseYearRange ?? facts.releaseYearRange, runtime = m.runtime?.runtimeMs ?? facts.duration?.runtimeMs, seasons = eps?.seasons ?? [];
  const genres = (m.genres ?? facts.genres)?.values ?? [], rating = (m.ratingInfo ?? facts.ratingInfo)?.rating?.text;
  return { id: pg.id, name: v.title ?? facts.title ?? '', about: facts.description?.full ?? brief(v.description),
    year: years?.startYear ? years.endYear && years.endYear !== years.startYear ? `${years.startYear}–${years.endYear}` : `${years.startYear}` : '',
    rating, length: runtime ? hours(runtime / 1000) : seasons.length ? `${seasons.length} season${seasons.length > 1 ? 's' : ''}` : '', genres: genres.slice(0, 3).join(', '),
    logo: pic(art(v, LOGO), 800), back: pic(art(v, BACKDROP), 1440), soft: pic(art(v, BACKDROP), 64), card: pic(art(v, [...CARD, ...BACKDROP]), 640),
    status: locked ? 'Not in your plan' : '',
    play: playback?.deeplinkId && { id: playback.deeplinkId, label: words(playback.visuals?.displayText) }, ...progress(pg),
    restart: a.find(x => x.type === 'playback' && x.options?.[0]?.type === 'from_beginning')?.deeplinkId, trailer: trailer?.deeplinkId,
    seasons: seasons.map((s, i) => ({ id: s.id, name: words(s.visuals?.name), items: s.items ?? (i ? null : eps.items) })),
    related: rowsOf({ containers: cs.filter(c => c.type === 'set') }).filter(r => !r.hero),
    facts: [[facts.premiereDate?.label, facts.premiereDate?.displayText], [facts.genres?.label, facts.genres?.values?.join(', ')], [facts.duration?.label, runtime && hours(runtime / 1000)],
      [facts.ratingInfo?.label, facts.ratingInfo?.rating?.text], ...(facts.credits ?? []).map(c => [c.heading, (c.items ?? []).map(x => x.displayText).filter(Boolean).join(', ')])].filter(([k, x]) => k && x) };
}
function episode(o, show) {
  const v = o?.visuals ?? {}, p = actionsOf(o).find(x => x.type === 'playback');
  return { id: p?.deeplinkId, pid: o?.personalization?.pid, s: v.seasonNumber, n: v.episodeNumber, code: v.seasonNumber && v.episodeNumber ? `S${v.seasonNumber} E${v.episodeNumber}` : '',
    name: v.episodeTitle ?? v.title ?? '', about: brief(v.description), length: hours((v.durationMs ?? 0) / 1000), small: pic(art(v, THUMB), 640), show, ...progress(o) };
}
async function seasonOf(s, show) {                   // the episodes of a season, with how far each was watched
  let items = [], after;
  for (let n = 0; n < 4; n++) {                       // Disney sends a season in parts, each with the cursor of the next
    const d = (await ask('season', s.id, { limit: 30, after }).catch(fail))?.season;
    items.push(...d?.items ?? []); after = d?.cursorPagination?.next;
    if (!after) break;
  }
  if (!items.length) items = s.items ?? [];
  const eps = items.map(o => episode(o, show)).filter(e => e.id), pids = eps.filter(e => e.pid && !e.done).map(e => e.pid);
  if (pids.length) {
    const states = (await ask('userState', '', {}, { pids }).catch(fail))?.entityStates ?? {};
    for (const e of eps) if (states[e.pid]) Object.assign(e, progress(states[e.pid]));
  }
  return eps;
}

// The screen, the same as primevideo.js's (primevideo.css)
const back = el('img', { id: 'back', alt: '' }), tabs = el('nav'), view = el('div', { id: 'view' }), peek = el('div', { id: 'peek' });
const screen = el('div', { id: 'homecore', className: 'prime dplus' }, back, el('header', {}, el('b', { textContent: 'Disney+' }), tabs), peek, view);
const behind = u => { if (u && back.src !== u) back.src = u; };
const tell = t => { peek.replaceChildren(...t ? [el('h1', { textContent: t.name }), el('p', { className: 'status', textContent: t.status || t.ep || '' }), el('p', { className: 'about', textContent: t.about ?? '' })] : []); behind(t?.soft); };
let page, pages = [];                                // a page is { node, move(x, y), ok(), shown(), back() }. Back returns to the one before.
let since = Infinity, resting;                       // keys pressed before this moment saw "Opening Disney+…" and do nothing. The tab that opens when the selection rests on it
function open(p) { if (page) pages.push(page); show(p); }
function show(p) {
  clearTimeout(resting); if (!p.wait && (!page || page.wait)) since = performance.now();
  page = p; root.setAttribute('homecore', ''); screen.classList.toggle('tabbed', !!p.tabbed); screen.classList.remove('deep'); tabs.querySelector('.on')?.classList.remove('on'); tell(); view.replaceChildren(p.node); p.shown?.();
}
const message = (text, className = 'message') => ({ node: el('p', { className, textContent: text }), wait: true, move() { }, ok() { } });
const wait = text => { screen.classList.remove('tabbed', 'deep'); tell(); view.replaceChildren(message(text, 'message opening').node); };     // over the page, which stays
function theirs(reason) {                            // Disney's own page, with keys.js. HomeCore hears why
  health(false, reason, signedIn() !== false); root.removeAttribute('homecore');
  const a = document.activeElement; if (a?.matches?.('input, textarea')) { a.blur(); a.focus(); }
}
const bar = done => done > 0 ? [el('b', { style: `--done: ${Math.min(1, done)}` })] : [];
const card = t => el('button', { className: 'card' }, el('i', {}, el('img', { src: t.small, loading: 'lazy', alt: '' }), ...bar(t.done)), el('span', { textContent: t.name }));
const choose = t => t.id ? open(details(t)) : t.play && play(t.play.id, { name: t.name, line: t.ep });

// Sections above each other, each a row to move along. y = -1 is the line at the top (Search, Home, Movies, Series, the profile).
// The first section may stand still (the billboard, the buttons of a title); further down, the chosen row moves up and its title shows above it.
function shelf(list, sections, line) {
  let y = 0; const at = [];
  const draw = () => {
    if (!list.isConnected) return;                    // another page shows by now
    screen.querySelectorAll('.on').forEach(e => e.classList.remove('on'));
    const s = sections[Math.max(0, y)], deep = y > 0 || y === 0 && !s?.still;
    screen.classList.toggle('deep', deep);
    sections.forEach((o, i) => o.node.classList.toggle('past', i < y));
    if (y < 0) { line.items[line.x].classList.add('on'); list.style.transform = ''; return tell(); }
    if (!s) return;
    const x = at[y] ??= s.x ?? 0, item = s.items[x];
    item?.classList.add('on');
    if (s.row && item) {                              // the row moves only as far as needed to show the chosen one
      const width = s.node.clientWidth - 2 * rem();
      s.off = clamp(s.off ?? 0, item.offsetLeft + item.offsetWidth - width, item.offsetLeft);
      s.row.style.transform = `translateX(${-s.off}px)`;
    }
    list.style.transform = deep ? `translateY(${(list.classList.contains('home') ? 44 : 40) * rem() - s.node.offsetTop}px)` : '';
    tell(deep ? s.focus?.(x) ?? sections.self : null);
  };
  return {
    draw, get y() { return y; }, top() { y = line ? -1 : 0; draw(); }, place(onLine) { y = onLine ? -1 : Math.max(0, y); },
    move(dx, dy) {
      if (y < 0) { if (line.key(dx, dy)) y = 0; }
      else if (dy) y = clamp(y + dy, line ? -1 : 0, sections.length - 1);
      else if (sections[y]?.step) sections[y].step(dx);
      else if (sections[y]) at[y] = clamp((at[y] ?? sections[y].x ?? 0) + dx, 0, sections[y].items.length - 1);
      draw();
      if (y >= sections.length - 3) sections.more?.();
    },
    ok() { if (y >= 0) return sections[y]?.ok?.(at[y] ?? sections[y].x ?? 0); if (line.key(0, 0, true)) y = 0; draw(); },
  };
}
const row = (name, items, ok, className = '') => {
  const r = el('div', { className: 'row' }, ...items);
  return { node: el('section', { className }, ...name ? [el('h2', { textContent: name })] : [], r), row: r, items, ok };
};
const cards = r => Object.assign(row(r.name, r.items.map(card), i => choose(r.items[i]), r.brand ? 'brands' : ''), { focus: i => r.items[i] });

// The line at the top. Home, Movies and Series are Disney's own pages of those names (its deeplinks home, movies, series).
// A tab opens when the selection rests on it for a moment and the selection stays in the line; Down or OK opens it at once and goes into it.
// The last one changes who is watching and needs OK.
const TABS = [['Search'], ['Home', 'home'], ['Movies', 'movies'], ['Series', 'series'], [sessionStorage.homecoreDisneyWho || 'Profiles']];
const tabSign = name => `sign ${name === 'Search' ? 'search' : name === 'Home' ? 'home' : /^(tv shows|shows|series)$/i.test(name) ? 'tv' : /^movies$/i.test(name) ? 'trailer' : /^(new|live)/i.test(name) ? 'star' : name === 'My List' ? 'bookmark' : name === 'Kids' ? 'child' : 'people'}`;      // the sign of a tab (player.css); the last tab is who watches
tabs.replaceChildren(...TABS.map(([name]) => el('button', { textContent: name, className: tabSign(name) })));
const here = i => [...tabs.children].forEach((t, n) => t.classList.toggle('at', n === i));      // the tab whose page shows
const lineOf = i => ({ items: [...tabs.children], x: i,                                        // the line over the page of tab i
  key(dx, dy, ok) {                                  // a key in the line. True: the selection goes down into this page
    if (dx) { this.x = clamp(this.x + dx, 0, 4); clearTimeout(resting); if (this.x !== i && this.x < 4) resting = setTimeout(() => go(this.x, true), 400); }
    else if (dy > 0 || ok) {
      if (this.x === 4 ? !ok : this.x === i) { this.x = i; return true; }
      clearTimeout(resting); go(this.x);
    }
  } });
let tabPages = {};
async function browse(ref) {
  const d = await ask('deeplink', '', { action: 'browse', refId: ref, refIdType: 'deeplinkId' }), a = (d.deeplink?.actions ?? []).find(x => x.type === 'browse' && x.pageId);
  if (!a) throw new Error(`deeplink ${ref}: no page`);
  return (await ask('page', a.pageId, PAGE)).page;
}
async function go(i, onLine) {                       // onLine: the selection rested on the tab. It stays in the line, and the page before stays until this one is there
  if (i === 4) { show(message('Opening Disney+…', 'message opening')); return location.assign(to('/select-profile')); }
  pages = [];
  const waiting = onLine || tabPages[i] ? page : { ...message('Opening Disney+…'), back: () => i !== 1 && (go(1), true) };
  if (waiting !== page) show(waiting);
  const p = tabPages[i] ??= i ? await browse(TABS[i][1]).then(pg => rowsPage(pg, i)).catch(fail) : search('', lineOf(0));
  if (page !== waiting || onLine && !tabs.children[i].classList.contains('on')) return;      // something else shows by now, or the selection moved on
  if (p) { p.again(onLine); show(p); if (i) health(true); }
  else if (onLine) return;
  else if (!api) theirs('Disney+ did not send its pages, so its own page shows');
  else { waiting.node.textContent = 'Disney+ sent nothing to show here. Press Back.'; health(false, 'Disney+ sent nothing to show'); }
}

// Home, Movies, Series, a brand: Disney's billboard, then rows. Rows that come without titles are asked for when they are reached.
async function rowsPage(pg, i) {
  const rows = rowsOf(pg), later = rows.filter(r => !r.items.length && !r.hero && !r.cw);
  await Promise.all(rows.filter(r => !r.items.length && (r.hero || r.cw)).map(fill));
  const ready = rows.filter(r => r.items.length);
  while (ready.length < 3 && later.length) { const r = await fill(later.shift()); if (r.items.length) ready.push(r); }
  if (!ready.length) return;
  const list = el('div', { id: 'shelf', className: 'home' }), sections = [], line = i == null ? null : lineOf(i);
  const add = r => { const s = r.hero ? billboard(r.items) : cards(r); sections.push(s); list.append(s.node); };
  ready.forEach(add);
  let busy = false;
  sections.more = async () => {
    if (busy || !later.length) return; busy = true;
    for (const r of later.splice(0, 3)) { await fill(r); if (r.items.length) add(r); }
    busy = false;
  };
  const nav = shelf(list, sections, line);
  return {
    node: list, tabbed: i != null, move: nav.move, ok: nav.ok, again(onLine) { if (line) { line.x = i; nav.place(onLine); } },
    shown() { here(i); nav.draw(); },
    back() { if (line && nav.y >= 0) return nav.top(), true; if (i > 1) return line.x = 1, nav.draw(), go(1, true), true; },   // rows, then the line at the top, then Home, then HomeCore
  };
}
function billboard(items) {                          // the big picture on top. Left and right show the other titles of Disney's billboard.
  const img = el('img', { alt: '' }), logo = el('img', { className: 'logo', alt: '' }), name = el('h1'), status = el('p', { className: 'status' }), about = el('p', { className: 'about' });
  const button = el('button', { className: 'pill', textContent: 'More details' }), dots = el('div', { className: 'dots' }, ...items.length > 1 ? items.map(() => el('i')) : []);
  const node = el('section', { className: 'hero' }, img, el('div', { className: 'shade' }), el('div', { className: 'text' }, logo, name, status, about, button, dots));
  let x = 0;
  const draw = () => {
    const t = items[x]; img.src = t.wide; logo.src = t.logo; logo.hidden = !t.logo; name.hidden = !!t.logo; name.textContent = t.name;
    status.textContent = t.status; about.textContent = t.about; [...dots.children].forEach((d, n) => d.classList.toggle('at', n === x)); behind(t.soft);
  };
  draw();
  return { node, items: [button], still: true, step(dx) { x = (x + dx + items.length) % items.length; draw(); }, ok: () => choose(items[x]) };
}

// A film or series: its picture and story, Play or Resume, Restart, the trailer, seasons and episodes, Suggested, Extras, details.
// A page that is no title (a brand, a collection) shows as rows. straight: it is to play at once, see straight() below.
function details(t, straight) {
  const img = el('img', { className: 'backdrop', alt: '', src: t.wide ?? '' }), logo = el('img', { className: 'logo', alt: '', hidden: true }), name = el('h1', { textContent: t.name ?? '' });
  const meta = el('p', { className: 'meta' }), status = el('p', { className: 'status', textContent: '' }), about = el('p', { className: 'about', textContent: t.about ?? '' });
  const list = el('div', { id: 'shelf' }, el('div', { className: 'info' }, logo, name, meta, status, about));
  const node = el('div', { id: 'title' }, img, el('div', { className: 'shade' }), list);
  let nav, ready;
  const self = { node, t, move: (dx, dy) => nav?.move(dx, dy), ok: () => nav?.ok(), shown() { behind(t.soft); nav?.draw(); }, ready: new Promise(r => ready = r) };      // ready: what plays here is known, or nothing is
  const pill = (label, more, run) => Object.assign(el('button', { className: `pill ${signs(label)}` }, label, ...more ? [el('small', { textContent: more })] : []), { run });
  const epCard = e => el('button', { className: 'card ep' }, el('i', {}, el('img', { src: e.small, loading: 'lazy', alt: '' }), ...bar(e.done)),
    el('span', { textContent: `${e.n ? `${e.n}. ` : ''}${e.name}` }), el('small', { textContent: [e.length, e.left && e.done ? `${hours(e.left)} left` : ''].filter(Boolean).join(' · ') }), el('p', { textContent: e.about }));
  const fill_ = async d => {
    health(true);
    if (d.back) img.src = d.back;
    logo.src = d.logo; logo.hidden = !d.logo; name.hidden = !!d.logo; name.textContent = d.name; t.soft = d.soft || t.soft; behind(t.soft);
    meta.textContent = [d.year, d.rating, d.length, d.genres].filter(Boolean).join('   ·   ');
    status.textContent = d.status || (d.play || d.seasons.length ? '' : 'Disney+ offers nothing to play here for this profile.'); about.textContent = d.about;
    const sections = [], buttons = [], watch = (id, restart, home) => play(id, { title: d.id, name: d.name, line: [d.year, d.rating].filter(Boolean).join(' · '), eps: eps?.list ?? [], restart,
      home, series: d.seasons.length > 0, picture: d.card, url: `${location.origin}/browse/${d.id}` });      // home: started from HomeCore. The last three are for HomeCore
    if (d.play) buttons.push(pill(d.play.label || (d.left && d.done ? 'Resume' : 'Play'), d.left && d.done ? `${hours(d.left)} left` : '', () => watch(d.play.id)));
    if (d.play && (d.done || d.restart)) buttons.push(pill('Restart', '', () => watch(d.restart ?? d.play.id, true)));
    if (d.trailer) buttons.push(pill('Trailer', '', () => play(d.trailer, { name: d.name, line: 'Trailer' })));
    if (buttons.length) sections.push({ ...row('', buttons, i => buttons[i].run(), 'acts'), still: true });
    let eps;
    const showSeason = async i => {
      const list_ = await seasonOf(d.seasons[i], d.id);
      if (!eps) return list_;
      eps.list = list_; eps.items.splice(0, Infinity, ...list_.map(epCard)); eps.row.replaceChildren(...eps.items); eps.off = 0; nav?.draw();
    };
    let first = d.seasons.length ? await showSeason(0) : [], season = 0;
    if (d.play && d.seasons.length > 1 && !first.some(e => e.id === d.play.id)) {      // Disney goes on in a later season: Continue watching says which, so its episodes show and the player knows the next one
      const going = (await ask('set', CW, { limit: 15 }).catch(fail))?.set?.items?.find(o => actionsOf(o).some(a => a.deeplinkId === d.play.id));
      const n = going?.visuals?.seasonNumber - 1, later = n > 0 && d.seasons[n] ? await seasonOf(d.seasons[n], d.id) : [];
      if (later.some(e => e.id === d.play.id)) { first = later; season = n; }
    }
    if (d.play) self.start = () => watch(d.play.id, false, true);
    if (d.seasons.length > 1) {
      const pills = d.seasons.map((s, i) => el('button', { className: `pill small${i === season ? ' at' : ''}`, textContent: s.name }));
      sections.push({ ...row('', pills, i => { pills.forEach((p, n) => p.classList.toggle('at', n === i)); showSeason(i); }, 'seasons'), x: season });
    }
    if (first.length) { eps = row('Episodes', first.map(epCard), i => eps.list[i] && watch(eps.list[i].id), 'episodes'); eps.list = first; eps.focus = i => ({ ...sections.self, ep: [eps.list[i]?.code, eps.list[i]?.name].filter(Boolean).join(' · '), status: '' }); sections.push(eps); }
    ready();
    if (straight && d.play) return;                   // it plays at once: the rest of this page is not needed
    await Promise.all(d.related.filter(r => !r.items.length).map(fill));
    d.related.filter(r => r.items.length).forEach(r => sections.push(cards(r)));
    if (d.facts.length) {
      const block = el('button', { className: 'facts' }, ...d.facts.map(([k, x]) => el('p', {}, el('b', { textContent: k }), x)));
      sections.push({ ...row('Details', [block], () => { }, 'details'), focus: () => sections.self });
    }
    if (!sections.length) return;
    sections.self = { name: d.name, status: d.status, about: d.about, soft: t.soft };
    list.append(...sections.map(s => s.node));
    nav = shelf(list, sections);
    if (page === self) nav.draw();
  };
  (t.id ? ask('page', t.id, PAGE).then(r => r.page) : browse(t.ref)).then(async pg => {
    const d = detailsOf(pg);
    if (d) { t.id = d.id; return fill_(d); }
    const p = await rowsPage(pg);                     // a brand or a collection
    if (!p) throw new Error('an empty page');
    if (page === self) show(p); else pages[pages.indexOf(self)] = p;
  }).catch(e => { fail(e); status.textContent = / 404|empty/.test(e?.message) ? 'Disney+ does not have this any more. Press Back.' : 'Disney+ does not answer. Press Back and try again.'; }).then(ready);
  return self;
}

// Search: letters on the left, what Disney finds on the right. Holding the microphone button writes the words, and so do words from a phone or
// from HomeCore's own search. Those are never kept: only what was said or chosen with the letters comes back under Last searches.
// With line it is the page of the Search tab, under the line at the top; without, it lies over the page where somebody began to talk.
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'Space', 'Delete', 'Clear'], COLUMNS = 3;
const recent = () => JSON.parse(localStorage.homecoreSearches || '[]');
function search(start = '', line) {
  const mic = el('i'), text = el('b'), field = el('div', { id: 'field' }, mic, text), hint = el('p');
  const keys = LETTERS.map(t => el('button', { textContent: t })), grid = el('div', { id: 'grid' }), frame = el('div', { id: 'frame' }, grid);
  mic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6.2-3.8a.9.9 0 0 0-1.8 0 4.4 4.4 0 0 1-8.8 0 .9.9 0 0 0-1.8 0 6.2 6.2 0 0 0 5.3 6.130V20H8.7a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8h-2.4v-2.670a6.2 6.2 0 0 0 5.3-6.130z"/></svg>';
  const node = el('div', { id: 'search' }, el('div', {}, field, el('div', { className: 'keys' }, ...keys), hint), frame);
  let term = start, found = [], key = 0, y = -1, top = false, kept = true, timer, quiet;   // y = -1: the letters are chosen, else a place in the results. top: the line at the top is
  const wide = () => !found[0]?.words;
  const draw = () => {
    if (!node.isConnected) return;                                                         // another page shows by now
    text.textContent = term || 'Search'; field.classList.toggle('empty', !term);
    line?.items.forEach((t, i) => t.classList.toggle('on', top && i === line.x));
    keys.forEach((e, i) => e.classList.toggle('on', !top && y < 0 && i === key));
    const all = [...grid.children].filter(e => e.tagName === 'BUTTON');
    all.forEach((e, i) => e.classList.toggle('on', !top && i === y));
    const on = all[y]; grid.style.transform = on ? `translateY(${-Math.max(0, on.offsetTop + on.offsetHeight - frame.clientHeight + 2 * rem())}px)` : '';
    behind(found[y]?.soft);
  };
  const before = () => {
    found = recent().map(words => ({ words })); grid.className = 'words';
    grid.replaceChildren(...found.length ? [el('h2', { textContent: 'Last searches' }), ...found.map(f => el('button', { textContent: f.words }))]
      : [el('p', { textContent: 'Hold the microphone button and say a series or a film.' })]);
  };
  const look = async () => {
    const asked = term.trim();
    if (!asked) { before(); y = Math.min(y, -1); return draw(); }
    const pg = (await ask('search', '', { query: asked }).catch(fail))?.page;
    if (asked !== term.trim()) return;                                                     // more letters came in the meantime
    const all = rowsOf(pg).flatMap(r => r.items), same = (a, b) => (a.id ?? a.play?.id) === (b.id ?? b.play?.id);
    found = all.filter((f, i) => all.findIndex(o => same(o, f)) === i).slice(0, 30); grid.className = '';
    grid.replaceChildren(...found.map(card));
    if (!found.length) grid.append(el('p', { textContent: pg ? 'Nothing found.' : 'Disney+ does not answer.' }));
    if (pg) health(true);
    y = Math.min(y, found.length - 1); draw();
  };
  const say = (words, now) => { hint.textContent = words; field.classList.toggle('hears', !!now); if (!now) mic.style.transform = ''; };
  if (term) look(); else before();
  say('Or hold the microphone button and talk');
  return {
    node, tabbed: !!line, again(onLine) { line.x = 0; top = !!onLine; }, shown() { if (line) here(0); draw(); },
    back() { if (line && !top) return top = true, draw(), true; if (line) return line.x = 1, draw(), go(1, true), true; },     // the line at the top, then Home
    hear(news) {                                                                           // from the remote's microphone, see music.js. typed: from a phone or from HomeCore
      clearTimeout(quiet);
      if (news.start) say('Listening', true);
      else if (news.level >= 0) { mic.style.transform = `scale(${1 + Math.min(1, news.level) * .7})`; quiet = setTimeout(() => say('One moment', true), 700); }
      else { say(news.problem || (news.text ? 'Or hold the microphone button and talk' : 'Hold the button, talk, then let go')); if (news.text) { term = news.text; kept = !news.typed; top = false; y = -1; look().then(() => { if (found.length) { y = 0; draw(); } }); } }
    },
    move(dx, dy) {
      if (top) { if (line.key(dx, dy)) top = false; return draw(); }
      const step = wide() ? COLUMNS : 1, lastKey = key >= 36, column = lastKey ? (key - 36) * 2 : key % 6;      // six letters in a row, the last row has three wide keys
      if (line && dy < 0 && (y < 0 ? key < 6 : y < step)) top = true;                                          // up from the first row
      else if (y >= 0) {
        if (dx < 0 && y % step === 0) y = -1;
        else if (dx) y = clamp(y + dx, 0, found.length - 1);
        else if (y + dy * step >= 0) y = clamp(y + dy * step, 0, found.length - 1);
      }
      else if (dx > 0 && (lastKey ? key === 38 : column === 5)) { if (found.length) y = 0; }
      else if (dx) key = Math.max(lastKey ? 36 : key - column, key + dx);
      else if (dy > 0 && !lastKey) key = key >= 30 ? 36 + Math.floor(column / 2) : key + 6;
      else if (dy < 0) key = lastKey ? 30 + column : Math.max(column, key - 6);
      draw();
    },
    ok() {
      if (top) { if (line.key(0, 0, true)) top = false; return draw(); }
      if (y >= 0) {
        if (found[y].words) { term = found[y].words; kept = true; y = -1; return look(); }
        if (kept) localStorage.homecoreSearches = JSON.stringify([term.trim(), ...recent().filter(t => t.toLowerCase() !== term.trim().toLowerCase())].slice(0, 6));
        return choose(found[y]);
      }
      const k = LETTERS[key];
      term = k === 'Clear' ? '' : k === 'Delete' ? term.slice(0, -1) : term + (k === 'Space' ? ' ' : term && !term.endsWith(' ') ? k.toLowerCase() : k);
      if (!term) kept = true;                                                              // typed words stay unkept until they are gone
      draw(); clearTimeout(timer); timer = setTimeout(look, 400);
    },
  };
}
for (const type of ['homecore-talk', 'homecore-typed']) addEventListener(type, e => {      // words from a phone are searched like spoken ones
  const news = JSON.parse(e.detail), typed = type === 'homecore-typed';
  if (!root.hasAttribute('homecore') || !page || page.wait || watching || !api || typed && !news.text) return;
  if ((news.start || typed) && !page.hear) open(search());
  page.hear?.(typed ? { text: news.text, typed } : news);
});

// Who is watching: the profiles on Disney's own page of profiles. OK presses Disney's button of that profile; Disney then opens its Home,
// or asks for the profile's PIN on its own page, typed with keys.js.
const NOT_A_FACE = /edit|add|new profile|manage|cancel|done|back|help/i;
const faces = () => [...document.body?.querySelectorAll('button, a[href], [role=button]') ?? []].filter(b => b.querySelector('img'))
  .map(b => ({ node: b, name: (b.textContent.trim() || b.getAttribute('aria-label') || '').trim(), img: b.querySelector('img').src })).filter(f => f.name && !NOT_A_FACE.test(f.name));
async function whoIsWatching() {
  const w = where();
  show(message('Opening Disney+…', 'message opening'));
  if (await until(() => faces().length, 10000)) await sleep(600);                       // the rest of the faces
  if (where() !== w) return;
  const people = faces();
  if (!people.length) return theirs('Disney+ did not show who is watching, so its own page shows');
  pages = []; show(who(people)); health(true);
}
function who(people) {
  const buttons = people.map(p => el('button', {}, el('img', { src: p.img, alt: '' }), el('span', { textContent: p.name })));
  const node = el('div', { id: 'who' }, el('h1', { textContent: 'Who is watching?' }), el('div', {}, ...buttons));
  let x = 0;
  const draw = () => buttons.forEach((f, i) => f.classList.toggle('on', i === x));
  return { node, shown: draw, move(dx) { x = clamp(x + dx, 0, buttons.length - 1); draw(); },
    ok() { sessionStorage.homecoreDisneyWho = tabs.lastChild.textContent = people[x].name; tabPages = {}; api = null; show(message('Opening Disney+…', 'message opening')); people[x].node.click(); } };   // the new profile's questions come
}

// Signed out: one sentence instead of Disney's offers. OK opens Disney's log-in with the keyboard of keys.js. Disney has no "stay logged in" box.
let handed = false, opening = false;                                  // the log-in is Disney's now: its next steps (password, code) change the address
function signedOut() {
  handed = false; health(true, 'Nobody is signed in to Disney+', false);
  const node = el('div', { id: 'signin' }, el('h1', { textContent: 'This TV is not signed in to Disney+' }),
    el('p', { textContent: 'Press OK to sign in with the remote. A keyboard comes up on the screen.' }), el('button', { className: 'pill on', textContent: 'Sign in' }));
  return { node, move() { }, ok() {
    if (/^\/identity\/login/.test(where())) return handOver();
    session('homecoreSignIn', 1); show(message('Opening Disney+…', 'message opening')); location.assign(to('/identity/login'));   // its log-in then opens by itself
  } };
}
const box = () => [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio])')].find(i => i.checkVisibility());
function handOver() {
  root.removeAttribute('homecore'); handed = true;
  setTimeout(() => {                                                                       // keys.js opens on the focus, once Disney's page is drawn
    const f = box(); if (!f) return;
    f.blur(); f.focus();
    if (!document.getElementById('homecore-keys')?.matches(':popover-open')) f.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));   // a window without focus sends none
  }, 150);
}

// Watching, in Disney's own player (/play/…). It starts behind a black screen, which steps aside when the film runs. OK presses what Disney
// offers right now (Skip intro, Next episode), else pauses, left and right jump 10 s. Up or Down: a bar with Pause, Back 10 s, Forward 10 s,
// Start over, Next episode, Episodes, Audio, Subtitles, More (speed, the sleep timer, HomeCore's shelf). Back closes what is open, then returns
// to the page of the title, or to HomeCore if the title was started from there.
let watching = false, spa = false, ctx, starting, vid;
const player = () => document.querySelector('disney-web-player');
const deep = (sel, from = document, all = []) => { all.push(...from.querySelectorAll(sel)); for (const e of from.querySelectorAll('*')) { const r = e.shadowRoot ?? roots.get(e); if (r) deep(sel, r, all); } return all; };
const video = () => {                               // the player's own video, with sound: Disney's muted previews may still run in the page
  if (vid?.isConnected && !vid.muted && vid.readyState > 0) return vid;
  const p = player(), r = p && (p.shadowRoot ?? roots.get(p)), inside = p ? [...deep('video', p), ...r ? deep('video', r) : []] : [], all = [...inside, ...deep('video')];
  return vid = all.find(v => v.readyState > 0 && !v.muted) ?? inside.find(v => v.readyState > 0) ?? inside[0] ?? null;
};
const seen = e => e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true;
// Disney's own player object (disney-web-player.mediaPlayer) pauses, jumps (in milliseconds), starts over and names the sound and subtitle
// tracks, and its Skip intro and Next episode are found by the names of their elements. Both work in every language of an account; words such
// as "Skip intro" do not. Its time is the film's: the video element's own time runs ahead of it and has no end.
const mp = () => player()?.mediaPlayer;
const within = (tags, sel) => deep(tags).flatMap(e => { const r = e.shadowRoot ?? roots.get(e); return [...deep(sel, e), ...r ? deep(sel, r) : []]; });
const offer = () => within('skip-overlay, up-next-lite', 'button, [role=button]').find(seen);
const playhead = () => { const t = mp()?.playbackSession?.timeline, v = video(); return t?.programDurationMs > 0 ? [t.playheadPositionMs / 1000, t.programDurationMs / 1000] : [v?.currentTime ?? 0, v?.duration]; };
const paused = () => mp()?.playbackStatus?.paused ?? video()?.paused ?? false;
const current = () => where().split('/')[2] ?? '';
const quality = () => { const v = video(), w = v?.videoWidth; return !w ? '' : w >= 3800 ? '4K' : w >= 1900 ? '1080p' : w >= 1260 ? '720p' : `${v.videoHeight}p`; };   // what the Pi receives
function play(id, c) {                               // Disney's app opens its player at /play/<id>, without loading its page again
  session('homecoreWatch', { ...c, id }); session('homecoreRestart', c.restart ? id : null);
  wait('Opening Disney+…'); spa = true;
  history.pushState(null, '', to(`/play/${id}`)); dispatchEvent(new PopStateEvent('popstate', { state: null }));
  last = where(); route();                           // at once: a key pressed now must not reach the page under "Opening Disney+…"
  setTimeout(() => { if (watching && current() === id && !player() && !video()) location.reload(); }, 8000);    // it did not follow: its play page from the start
}
const ptitle = el('h1'), psub = el('p', { className: 'sub' }), pbar = el('i'), ptime = el('p', { className: 'time' }), strip = el('div', { className: 'strip' }), controls = el('div', { className: 'controls' });
const info = el('div', { className: 'info' }, ptitle, psub, el('div', { className: 'bar' }, pbar), ptime, strip, controls), choices = el('div', { className: 'choices' }, el('div'));
const overlay = el('div', { id: 'homecore-player' }, info, choices);
let hide, at = -1, acts = [], choice, row_;                                                 // at: the button of the bar, -1 when closed. row_: the episodes, when open
function now() { const eps = ctx?.eps ?? [], i = eps.findIndex(e => e.id === current()); return { i, ep: eps[i], next: eps[i + 1] }; }
function update() {
  const n = now(), [t, d] = playhead(), known = d > 0 && isFinite(d);
  ptitle.textContent = ctx?.name || 'Disney+';
  psub.textContent = n.ep ? [n.ep.code, n.ep.name].filter(Boolean).join(' · ') : ctx?.line ?? '';
  pbar.style.transform = `scaleX(${known ? Math.min(1, t / d) : 0})`;
  ptime.textContent = Date.now() < noted?.until ? noted.text : [known && `${clock(t)} of ${clock(d)}${paused() ? ', paused' : ''}`, quality()].filter(Boolean).join(' · ');
}
function startWatch() {
  rest(); spot = null;
  if (watching) { drawBar(); return reveal(); }      // the next episode: Disney changed the address
  watching = true; vid = null; at = -1; choice = row_ = null;
  ctx = session('homecoreWatch');
  if (ctx && ctx.id !== current() && !(ctx.eps ?? []).some(e => e.id === current())) ctx = null;      // from an older visit
  root.setAttribute('homecore', ''); root.setAttribute('homecore-behind', ''); wait('Opening Disney+…');
  root.append(overlay); drawBar();
  const began = Date.now();
  clearInterval(starting);
  starting = setInterval(() => {
    const v = video(), running = v && v.readyState >= 2 && (v.currentTime > 0 || !v.paused);
    if (!running && Date.now() - began < 30000) return;
    clearInterval(starting); root.removeAttribute('homecore'); root.removeAttribute('homecore-behind');        // after 30 s: Disney's own page says why
    since = performance.now();
    if (running && session('homecoreRestart') === current()) { session('homecoreRestart', null); startOver(); }
    if (running) reveal();
  }, 400);
}
function stopWatch() {
  rest(); if (nap === 'end') toHome('sleep', { minutes: 1 });      // "When this ends", and Disney closed its player at the end
  if (!(nap > 0)) nap = 0;
  watching = false; clearInterval(starting); clearTimeout(hide); root.removeAttribute('homecore-behind'); overlay.remove(); info.classList.remove('shown');
}
function leave() {                                   // back to the page of the title, or to HomeCore if the title was started from there
  rest(); if (!(nap > 0)) nap = 0;                   // "When this ends" was for this film
  if (ctx?.home) { halt(); return dispatchEvent(new Event('homecore-home')); }      // paused first, so that Disney keeps the place
  if (spa) return history.back();
  session('homecoreReturn', ctx?.title ?? null); location.assign(to('/home'));
}
function nextUp(e) { if (nap === 'end') napFor = e.id; at = -1; row_ = choice = null; drawBar(); session('homecoreWatch', { ...ctx, id: e.id }); history.replaceState(history.state, '', to(`/play/${e.id}`)); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); vid = null; }
const redraw = () => { drawBar(); reveal(); };
function toggle() { const m = mp(), v = video(); if (m?.pause) paused() ? m.play() : m.pause(); else if (v) v.paused ? v.play() : v.pause(); setTimeout(redraw, 300); }
function seek(dx) {
  const m = mp(), v = video();
  if (m?.quickRewind) dx < 0 ? m.quickRewind(10000) : m.quickFastForward(10000); else if (v) v.currentTime = Math.max(0, v.currentTime + dx * 10);
  setTimeout(reveal, 300);
}
function startOver() { const m = mp(), v = video(); if (m?.restart) m.restart(); else if (v) v.currentTime = 0; setTimeout(redraw, 300); }
const halt = () => { const m = mp(); if (m?.pause) m.pause(); else video()?.pause(); };
// A list over the bar. A line of it may open a list of its own: Back returns to the one before.
const menu = options => { choice = { options, y: Math.max(0, options.findIndex(o => o.on)), up: choice }; };
// Sound and subtitles: the tracks Disney's player names, in our list. Subtitles also have Off.
function tracks(kind) {
  const k = mp()[kind], list = k.availableTracks.map(t => ({ name: t.displayName?.title || t.name, on: t.isSelected && k.enabled !== false, pick() { k.enable?.(); k.setTrack(t); } }));
  if (kind === 'captions') list.unshift({ name: 'Off', on: !k.enabled, pick: () => k.disable() });
  menu(list);
}
const SPEEDS = [.75, 1, 1.25, 1.5];
function speeds() { const v = video(); menu(SPEEDS.map(r => ({ name: r === 1 ? 'Normal' : `${r}×`, on: v.playbackRate === r, pick() { v.playbackRate = r; } }))); }
// The sleep timer is HomeCore's: it warns and turns the TV off. Only "When this ends" waits here (see the clock below), so only that line can be ticked.
let nap = 0, napFor;                                 // minutes asked for here, 'end' with the film it is for, 'over' when that has ended
function naps() {
  const set = (minutes, text) => () => { if (minutes != null || nap > 0) toHome('sleep', { minutes: minutes ?? 0 }); nap = minutes ?? 'end'; napFor = current(); note(text); };      // "When this ends" also ends minutes asked for before
  menu([{ name: 'Off', pick: set(0, 'The sleep timer is off') }, { name: 'When this ends', on: nap === 'end', pick: set(null, 'The TV turns off when this ends') },
    ...[15, 30, 45, 60, 90].map(m => ({ name: `${m} minutes`, pick: set(m, `The TV turns off in ${m} minutes`) }))]);
}
function more() {                                    // the last button: speed, the sleep timer, and HomeCore's shelf. The time line says what the shelf did, once HomeCore has answered
  const url = ctx?.picture && ctx.url, was = !!prefs.shelf?.includes(url);
  const pin = () => {
    const mine = pinned = { url, was };
    toHome('pin', { app: 'Disney+', title: ctx.name, picture: ctx.picture, url }); note('One moment');
    setTimeout(() => { if (pinned === mine) { pinned = null; note(was ? 'The shelf did not answer' : 'The shelf did not take this. It may be full'); if (watching) reveal(); } }, 5000);      // HomeCore sends the new shelf at once when it took it
  };
  menu([...video() ? [{ name: 'Speed', pick: speeds }] : [], { name: 'Sleep timer', pick: naps }, ...url ? [{ name: was ? 'Take off the shelf' : 'Put on the shelf', pick: pin }] : []]);
}
function drawBar() {
  acts = [];
  if (at >= 0) {
    const n = now();
    acts.push([paused() ? 'Play' : 'Pause', toggle], ['Back 10 s', () => seek(-1)], ['Forward 10 s', () => seek(1)], ['Start over', startOver]);
    if (n.next) acts.push(['Next episode', () => nextUp(n.next)]);
    if (n.i >= 0) acts.push(['Episodes', () => { row_ = { x: n.i }; }]);
    if (mp()?.audio?.availableTracks?.length > 1) acts.push(['Audio', () => tracks('audio')]);
    if (mp()?.captions?.availableTracks?.length) acts.push(['Subtitles', () => tracks('captions')]);
    acts.push(['More', more]);
    at = Math.min(at, acts.length - 1);
  }
  controls.replaceChildren(...acts.map(([label], i) => el('button', { textContent: label, ariaLabel: label, className: i === at && !choice && !row_ ? 'on' : '' })));
  const on = controls.children[at];                                                         // a long row moves, so that the chosen button shows
  controls.style.transform = on ? `translateX(${-Math.max(0, on.getBoundingClientRect().right - controls.getBoundingClientRect().left - controls.clientWidth)}px)` : '';
  choices.firstChild.replaceChildren(...(choice?.options ?? []).map((o, i) => el('button', { textContent: o.name, className: `${i === choice.y ? 'on' : ''} ${o.on ? 'sel' : ''}` })));
  choices.firstChild.style.transform = `translateY(calc(var(--u) * ${-6.4 * Math.max(0, (choice?.y ?? 0) - 6)}))`;
  info.classList.toggle('open', at >= 0);
  if (!row_) return strip.replaceChildren();
  if (!strip.firstChild) strip.append(el('div', {}, ...ctx.eps.map(e => el('button', {}, el('img', { src: e.small, loading: 'lazy', alt: '' }),
    el('span', { textContent: [e.code, e.length].filter(Boolean).join(' · ') }), el('b', { textContent: e.name })))));
  const all = strip.firstChild.children;
  [...all].forEach((c, i) => c.classList.toggle('on', i === row_.x));
  strip.firstChild.style.transform = `translateX(${-((all[Math.max(0, row_.x - 2)]?.offsetLeft ?? 0) - all[0].offsetLeft)}px)`;
}
function reveal() {
  info.classList.add('shown'); update(); clearTimeout(hide);
  hide = setTimeout(() => { if (!video()?.paused) { info.classList.remove('shown'); at = -1; choice = row_ = null; drawBar(); } }, at >= 0 ? 8000 : 4000);
}
// What plays, for HomeCore: every 15 s while it plays, and once when it pauses, ends or is left. Not a trailer or an extra, which has no page to come back to.
let spot, wasOn = false, toldAt = 0;                 // the place in the film a second ago, what HomeCore heard last, and when
function report(playing) {
  const e = (ctx?.eps ?? []).find(e => e.id === spot?.id);
  wasOn = playing; toldAt = Date.now();
  if (ctx?.url && spot) toHome('watch', { app: 'Disney+', title: ctx.name, detail: e?.s && e.n ? `Season ${e.s}, episode ${e.n}` : ctx.series ? 'Series' : '',
    picture: ctx.picture, url: ctx.url, position_s: Math.floor(spot.t), duration_s: Math.floor(spot.d), playing });
}
const rest = () => { if (wasOn) report(false); };
// The family's languages for sound and subtitles (HomeCore's Settings), once for a title when it starts. What is chosen in the bar afterwards stays.
// A track is found by the language code in Disney's track object (en, zh-Hans), never by its name. Which of its fields carries the code is not
// relied on: every value that looks like a code is read, one level deep. zh also means cmn, and the simplified one comes first. A normal track
// comes before one that describes the picture, one for the deaf and one with only the foreign lines: the marks for those are looked for in
// every field but the names.
const fields = t => Object.entries(t ?? {}).flatMap(([k, v]) => v && typeof v === 'object' ? Object.entries(v).map(([k2, v2]) => [`${k} ${k2}`, v2]) : [[k, v]]);
const codes = t => fields(t).map(([, v]) => v).filter(v => typeof v === 'string').map(v => v.toLowerCase().replace(/_/g, '-')).filter(v => /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(v));
const marks = t => fields(t).filter(([k, v]) => !/name|title|label/i.test(k) && (v === true || typeof v === 'string')).map(([k, v]) => v === true ? k : v).join(' ').toLowerCase();
const says = (code, want) => code === want || code.startsWith(`${want}-`);
const rank = t => (/narrat|descri|sdh|caption|forced|comment/.test(marks(t)) ? 2 : 0) + (codes(t).some(c => /hant|-(hk|tw|mo)$|^yue/.test(c)) ? 1 : 0);
const best = (list, want) => [...list].filter(t => codes(t).some(c => says(c, want) || want === 'zh' && says(c, 'cmn'))).sort((a, b) => rank(a) - rank(b))[0];
let skipped = 0;                                     // when Disney's Skip was pressed last
function languages() {
  const m = mp(), c = m?.captions, id = ctx?.title ?? current();
  if (session('homecoreSpoke') === id || !m?.audio?.availableTracks?.length) return;
  session('homecoreSpoke', id);
  const a = prefs.audio && best(m.audio.availableTracks, prefs.audio), s = prefs.subtitles && prefs.subtitles !== 'off' && best(c?.availableTracks ?? [], prefs.subtitles);
  if (a && !a.isSelected) m.audio.setTrack(a);
  if (prefs.subtitles === 'off' && c?.enabled !== false) c?.disable?.();
  if (s && !(s.isSelected && c.enabled !== false)) { c.enable?.(); c.setTrack(s); }
}
// How loud a film is belongs to the TV. A player that was made silent once stays silent for the next films, and the remote has nothing to change that.
const loud = v => { if (v && (v.muted || v.volume < 1)) { v.muted = false; v.volume = 1; } };
// Every second while Disney's player shows: the time in the bar, the sound, HomeCore, the family's choices, the sleep timer.
setInterval(() => {
  if (!watching) return;
  if (info.classList.contains('shown')) update();
  if (root.hasAttribute('homecore') || where() !== last) return;      // still starting behind our black screen, or Disney just went on to the next episode
  const gone = !video()?.readyState, [t, d] = playhead(), on = !gone && !paused();      // gone: Disney took its film away, or shows why it cannot play
  if (!gone) loud(video());
  if (!gone) spot = { id: current(), t, d: d > 0 && isFinite(d) ? d : 0 };
  if (on ? !wasOn || Date.now() - toldAt >= 15000 : wasOn) report(on);
  if (on) languages();
  // Disney's own Skip intro and Skip recap, pressed for the family. Only in the first half: what it offers near the end skips the credits
  if (prefs.skip_intro && t < d / 2 && Date.now() - skipped > 3000) { const b = within('skip-overlay', 'button, [role=button]').find(seen); if (b) { skipped = Date.now(); b.click(); } }
  // "When this ends": Disney is at the end or has gone on to the next episode. Nothing plays from here, and HomeCore turns the TV off in a minute
  if (nap === 'end' && (current() !== napFor || gone && spot || d > 0 && t >= d - 1)) { nap = 'over'; toHome('sleep', { minutes: 1 }); }
  if (nap === 'over' && on) halt();
}, 1000);
function watchKey(key, goBack) {
  const [dx, dy] = STEPS[key] ?? [0, 0];
  if (nap === 'over') nap = 0;                        // somebody is awake
  if (MEDIA.includes(key)) return toggle();
  if (choice) {
    if (dy) choice.y = clamp(choice.y + dy, 0, choice.options.length - 1);
    else if (key === 'Enter') { const c = choice; c.options[c.y].pick(); if (choice === c) choice = null; }      // a line that opened a list of its own keeps it open
    else if (goBack || dx) choice = choice.up;
  }
  else if (row_) {
    if (dx) row_.x = clamp(row_.x + dx, 0, ctx.eps.length - 1);
    else if (key === 'Enter') return nextUp(ctx.eps[row_.x]);
    else if (goBack || dy > 0) row_ = null;
  }
  else if (at >= 0) {
    if (dx) at = clamp(at + dx, 0, acts.length - 1);
    else if (key === 'Enter') acts[at][1]();
    else if (goBack || dy > 0) at = -1;
  }
  else if (goBack) return leave();
  else if (key === 'Enter') { const o = offer(); return o ? o.click() : toggle(); }
  else if (dx) return seek(dx);
  else at = 0;
  drawBar(); reveal();
}

// Where Disney's app is decides what shows: its log-in, its page of profiles, Home, Movies, Series, a title, search, its player.
// Anything else (a PIN, account pages, errors) is Disney's own page.
function route() {
  const w = where();
  if (w.startsWith('/play/')) return startWatch();
  const was = watching;
  if (watching) stopWatch();
  if (/^\/identity\/login/.test(w)) {
    if (handed || opening) return;                                                           // Disney moves on to /enter-email by itself
    if (!session('homecoreSignIn')) return show(signedOut());
    session('homecoreSignIn', null); show(message('Opening Disney+…', 'message opening')); opening = true;    // Sign in was pressed: no second OK
    return until(() => document.querySelector('input[type=email], input[type=password], input[type=text], input[type=tel]'), 20000)   // hidden under our screen until handed over
      .then(found => { opening = false; if (found) handOver(); else show(signedOut()); });
  }
  if (/^\/(select-profile|profiles\/select)\/?$/.test(w)) return whoIsWatching();
  const m = w.match(/^\/browse\/([^/]+)/), tab = /^\/(home)?$/.test(w) ? 1 : { movies: 2, series: 3, search: 0 }[m?.[1]];
  if (tab == null && !m) return theirs('Disney+ opened a page of its own');
  if (signedIn() === false) return show(signedOut());
  if (was && spa && page) return show(page.t ? page = details(page.t) : page);           // back from the player: the same page, how far it was watched now
  const want = wanted ?? {}, titled = ref => /^entity-/.test(ref) ? { id: ref } : { ref };  // the address of a title names its page, other addresses are Disney's deeplinks
  wanted = null;                                     // what HomeCore asked for, once
  if (want.watch) { pages = []; return straight(titled(want.watch)); }
  if (want.search != null) return go(0).then(() => want.search && page.hear?.({ text: want.search, typed: true }));
  if (tab == null) { pages = []; return show(details(titled(m[1]))); }
  go(tab).then(() => { const id = session('homecoreReturn'); session('homecoreReturn', null); if (id) open(details({ id })); });
}
async function straight(t) {                         // from HomeCore: the title plays at once, where it was left. If it cannot, its page says why
  const waiting = message('Opening Disney+…', 'message opening'), p = details(t, true);
  show(waiting); await p.ready;
  if (page !== waiting) return;
  if (p.start) { page = p; p.start(); } else show(p);      // its page is where Disney's player returns to at the end
}
root.setAttribute('homecore', '');                   // from the first moment on, so Disney's page does not flash
root.append(screen); show(message('Opening Disney+…', 'message opening'));
let last = where();
addEventListener('DOMContentLoaded', () => { last = where(); try { route(); } catch (e) { root.removeAttribute('homecore'); throw e; } });
setInterval(() => { if (where() !== last && document.readyState !== 'loading') { last = where(); route(); } }, 400);
setInterval(() => { if (root.hasAttribute('homecore') && !watching) for (const v of deep('video')) if (!v.paused) v.pause(); }, 1000);   // Disney's previews behind our screen stay still

// The remote
const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }, MEDIA = ['MediaPlayPause', 'MediaPlay', 'MediaPause'];
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  const goBack = ['BrowserBack', 'GoBack', 'Escape'].includes(e.key);
  if (!e.isTrusted || !(goBack || e.key === 'Enter' || STEPS[e.key] || MEDIA.includes(e.key))) return;     // what this script sends to Disney's player passes
  const ours = root.hasAttribute('homecore'), live = watching && !ours;
  if (!live && !ours) {                              // Disney's own page. Back on its log-in, when the keyboard of keys.js is closed: our screen again
    const typing = e.defaultPrevented || document.getElementById('homecore-keys')?.matches(':popover-open');
    if (goBack && type === 'keydown' && !e.repeat && !typing && /^\/identity\/login/.test(where())) { e.preventDefault(); e.stopPropagation(); show(signedOut()); }
    return;
  }
  e.preventDefault();
  if (goBack) e.stopPropagation(); else e.stopImmediatePropagation();       // content.js must still see a held Back
  if (type === 'keyup' || e.repeat && !STEPS[e.key] || !page) return;
  if (e.timeStamp < since && !goBack) return;                               // pressed while "Opening Disney+…" still showed: it was meant for no page
  if (live) return watchKey(e.key, goBack);
  if (watching) { if (goBack) leave(); return; }                            // the player is still starting
  if (STEPS[e.key]) page.move(...STEPS[e.key]);
  else if (e.key === 'Enter') page.ok();
  else if (!goBack || page.back?.()) return;
  else if (pages.length) show(pages.pop());
  else if (page.t || page.hear) go(1);                                      // a title or search that opened by itself: Home is one level up
  else dispatchEvent(new Event('homecore-home'));
}, true);
})();
