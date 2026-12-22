// Prime Video with the remote, like netflix.js: a screen of ours over Prime's own page. Who is watching, Home with Prime's billboard and rows,
// Movies, TV shows, a page per title with seasons, episodes, related titles and cast, and search.
// Every page is the data Prime's own web app loads (the JSON it asks for when it changes pages, or the same JSON inside the page), so nothing is invented.
// Films play in Prime's own player over its title page, with the keys of a TV. Signed out, a screen says so and opens Prime's sign-in, typed with keys.js.
// If Prime's page has no such data, Prime's page shows. What plays, the shelf, the sleep timer and whether the screen still draws go to HomeCore
// as events; its addresses (#homecore-watch, #homecore-search=, #homecore-check) and the family's choices come in: "What a streaming screen
// tells HomeCore" in docs/MODULE_GUIDE.md.
(() => {          // nothing here may replace the page's own names, such as window.open

// Amazon's sign-in page: "Keep me signed in" stays ticked. The remote cannot reach that box.
if (/(^|\.)amazon\./.test(location.hostname)) {
  const seen = new WeakSet(), tick = () => document.querySelectorAll('input[name=rememberMe]').forEach(b => { if (!seen.has(b)) { seen.add(b); if (!b.checked) b.click(); } });
  return addEventListener('DOMContentLoaded', () => { tick(); new MutationObserver(tick).observe(document.body, { childList: true, subtree: true }); });
}

// The Pi plays H.264 in hardware. Prime also offers AV1 and HEVC, which would stutter, so it should not send them. It is not told to be another device.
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

// Prime's data: the page's own in a script, other pages as the JSON Prime's web app asks for when it changes pages.
const root = document.documentElement, started = new URL(location.href);          // before Prime rewrites the address
const parse = text => { try { return JSON.parse(text); } catch { } };
const APP = 'Prime Video', SITE = 'https://www.primevideo.com', WATCH = '#homecore-watch';
const fromHome = started.hash === WATCH, CHECK = started.hash === '#homecore-check', TRAILER = started.searchParams.get('autoplay') === 'trailer';
const toHome = (name, detail) => dispatchEvent(new CustomEvent('homecore-' + name, { detail: JSON.stringify(detail) }));
let fam;                                             // the family's choices: the last ones sent, at the start the ones content.js left in the page
addEventListener('homecore-prefs', e => { fam = parse(e.detail) ?? fam; });
const prefs = () => (fam ??= parse(root.dataset.homecorePrefs)) ?? {};
if (CHECK) addEventListener('play', e => e.target.pause?.(), true);      // the nightly check in a hidden tab: nothing plays, not even Prime's preview
const here = () => parse(document.getElementById('dv-web-page-hydration-data')?.textContent)?.init?.preparations?.body;
const signedIn = () => { const c = parse(document.getElementById('dv-web-global-store-data')?.textContent)?.RequestContext; return !c || !!c.customerID; };   // only yes or no is read
async function get(to, again = 2) {
  const u = new URL(to, location.origin); u.searchParams.set('dvWebAppClientVersion', '1');
  const d = await fetch(u, { credentials: 'include', headers: { Accept: 'application/json', 'x-requested-with': 'WebAppSPA' } }).then(r => r.json()).catch(() => null);
  if (d?.body) return d.body;
  if (d?.redirect) return again ? get(d.redirect, again - 1) : undefined;
  const html = await (await fetch(to, { credentials: 'include' })).text();
  return parse(html.match(/id="dv-web-page-hydration-data"[^>]*>(.*?)<\/script>/s)?.[1])?.init?.preparations?.body;
}
function deep(o, test, depth = 9) {                  // the first object anywhere inside that passes the test
  if (!o || typeof o !== 'object' || depth < 0) return;
  if (!Array.isArray(o) && test(o)) return o;
  for (const v of Object.values(o)) { const f = deep(v, test, depth - 1); if (f) return f; }
}

const link = x => typeof x === 'string' ? x : x?.url ?? '';
const path = u => { try { const x = new URL(link(u), location.origin); return link(u) && x.origin === location.origin ? x.pathname + x.search : ''; } catch { return ''; } };
const pic = (x, size) => { const u = link(x); return /amazon\.com\/images\//.test(u) ? u.replace(/\._[^/]*_(?=\.\w+$)/, '').replace(/(\.\w+)$/, `._${size}_$1`) : u; };   // Amazon draws pictures at the size asked for
const CARD = 'UR480,270', SOFT = 'UR64,36', LOGO = 'SX600_FMpng';
const words = m => typeof m === 'string' ? m : m?.message ?? m?.dvMessage?.string ?? m?.string ?? '';
const hours = s => !s ? '' : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min`;
const cue = (type, said) => type === 'Unentitled' ? ['Not in your plan', said].filter(Boolean).join(' · ') : said;     // Prime's own words about the right to watch

function playable(a) {                               // a way to play: on cards the action itself, on title pages its payload
  const p = a?.payload?.playback ?? a?.playback ?? a, to = [p?.playbackURL, p?.fallbackUrl, p?.fallbackURL].map(u => typeof u === 'string' ? path(u) : '').find(Boolean);
  if (!to) return;
  const run = p.runTime || 0, at = p.resumeTime || 0;
  let done = p.progress?.percentage ?? (run && at ? at / run : 0); if (done > 1) done /= 100;
  return { to, label: words(p.label) || a?.presentation?.primaryLabel || '', trailer: !!p.isTrailer || /trailer/i.test(p.videoMaterialType ?? ''), done, left: run && at ? run - at : 0 };
}
const plays = (x, all = []) => {                     // every way to play in an action and the actions inside it
  if (x && typeof x === 'object') { const p = x.payload?.playback && playable(x); if (p) all.push(p); else Object.values(x).forEach(v => plays(v, all)); }
  return all;
};
function title(e) {                                  // a card: only titles with a page of their own
  const to = path(e?.link), name = e?.displayTitle || e?.title, i = e?.images ?? {}, cover = i.cover ?? i.hero ?? i.poster2x3 ?? i.packshot;
  if (!name || !to.includes('/detail/')) return;
  return { to, name, small: pic(cover, CARD), soft: pic(cover, SOFT), wide: pic(i.hero ?? i.cover, 'UR1920,720'), logo: pic(i.titleLogo, LOGO), about: e.synopsis ?? '',
    status: cue(e.entitlementCues?.entitlementType, words(e.entitlementCues?.focusMessage) || words(e.entitlementCues?.glanceMessage)),
    play: (e.playbackActions ?? []).map(playable).find(p => p && !p.trailer) };
}
function rowsOf(body) {                              // Home, Movies, TV shows, search: containers of cards. The billboard first, then Continue watching.
  const rows = (body?.containers ?? []).map(c => ({ name: words(c.title) || words(c.text), hero: /hero/i.test(c.containerType ?? ''), cw: !!c.isContinueWatching,
    items: (c.entities ?? []).map(title).filter(Boolean) })).filter(r => r.items.length);
  return [...rows.filter(r => r.hero).slice(0, 1), ...rows.filter(r => r.cw && !r.hero), ...rows.filter(r => !r.cw && !r.hero)];
}
function detailsOf(body) {                           // a title page: the top part (atf) and the rest (btf), each in pieces by title
  const A = body?.atf?.state ?? {}, B = body?.btf?.state ?? {}, id = A.pageTitleId ?? B.pageTitleId;
  if (!id) return;
  const pick = (key, part, k) => A[key]?.[part]?.[k] ?? B[key]?.[part]?.[k], of = (key, k) => A[key]?.[k] ?? B[key]?.[k];
  const head = { ...pick('detail', 'btfMoreDetails', id), ...pick('detail', 'headerDetail', id) }, action = pick('action', 'atf', id) ?? pick('action', 'btf', id) ?? {};
  const all = plays(action), meta = of('metadata', id) ?? {}, img = head.images ?? {}, season = head.titleType === 'season' && head.seasonNumber;
  const episodes = (B.episodeList?.cardTitleIds ?? A.episodeList?.cardTitleIds ?? []).map(e => {
    const d = pick('detail', 'detail', e) ?? {};
    return { n: d.episodeNumber, name: d.title ?? '', about: d.synopsis ?? '', length: hours(d.duration) || d.runtime || '', small: pic(d.images?.covershot ?? d.images?.packshot, CARD),
      play: plays(pick('action', 'btf', e) ?? pick('action', 'atf', e)).find(p => !p.trailer) };
  });
  return { name: season && head.parentTitle || head.title || '', season: season ? `Season ${season}` : '', about: head.synopsis ?? '', year: head.releaseYear,
    url: `${SITE}/detail/${idOf(link(of('self', id)?.link)) ?? id}`, picture: pic(img.covershot ?? img.heroshot ?? img.packshot, 'UR960,540'),     // for HomeCore: Prime's own link of the film or the season
    rating: (head.ratingBadge ?? meta.maturityRating)?.displayText, length: head.runtime || meta.episodeCount || '', imdb: of('imdb', id)?.scoreFormatted,
    logo: pic(img.titleLogo, LOGO), back: pic(img.heroshot ?? img.covershot, 'UR1280,720'), soft: pic(img.covershot ?? img.heroshot, SOFT),
    status: cue(action.messages?.entitlementType, words(action.messages?.focusMessage)), play: all.find(p => !p.trailer), trailer: all.find(p => p.trailer), episodes,
    related: rowsOf({ containers: [...(B.containers?.[id] ?? []), ...(A.containers?.[id] ?? [])] }).filter(r => !r.hero),
    seasons: (of('seasons', id) ?? []).map(s => ({ name: s.displayName, to: path(s.seasonLink), on: s.isSelected, n: s.sequenceNumber })).filter(s => s.to).sort((a, b) => a.n - b.n),
    cast: (head.contributors?.cast ?? []).map(c => c.name).filter(Boolean).slice(0, 15) };
}
function profilesOf(body) {                          // the account's profiles, as in Prime's menu, or on its page of profiles
  const p = deep(body?.sitewide ?? body, o => 'activeProfile' in o);
  if (p?.activeProfile) return [{ ...p.activeProfile, active: true }, ...(p.otherProfiles ?? [])].filter(x => x?.name);
  if (!location.pathname.includes('/profiles')) return [];
  const all = [], walk = (o, d = 0) => { if (o && typeof o === 'object' && d < 12) { if (typeof o.name === 'string' && o.avatarUrl) all.push(o); else Object.values(o).forEach(v => walk(v, d + 1)); } };
  walk(body); return all;
}

// The screen
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const signs = label => `sign ${/^(Restart|From the beginning|Play from beginning)$/.test(label) ? 'restart quiet' : label === 'Trailer' ? 'trailer quiet' : /^(More info|Details)$/.test(label) ? 'info' : 'play'}`;      // the sign of a button on a page (player.css)
const rem = () => innerWidth / 192, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const back = el('img', { id: 'back', alt: '' }), tabs = el('nav'), view = el('div', { id: 'view' }), peek = el('div', { id: 'peek' });
const screen = el('div', { id: 'homecore', className: 'prime' }, back, el('header', {}, el('b', { textContent: 'prime video' }), tabs), peek, view);
const behind = u => { if (u && back.src !== u) back.src = u; };
const tell = t => { peek.replaceChildren(...t ? [el('h1', { textContent: t.name }), el('p', { className: 'status', textContent: t.status ?? '' }), el('p', { className: 'about', textContent: t.about ?? '' })] : []); behind(t?.soft); };
let page, pages = [], resting;                       // a page is { node, move(x, y), ok(), shown(), back() }. Back returns to the one before.
function open(p) { if (page) pages.push(page); show(p); }
function show(p) { clearTimeout(resting); page = p; screen.classList.toggle('tabbed', !!p.tabbed); screen.classList.remove('deep'); tabs.querySelector('.on')?.classList.remove('on'); tell(); view.replaceChildren(p.node); p.shown?.(); }
const message = (text, className = 'message') => ({ node: el('p', { className, textContent: text }), move() { }, ok() { } });
const watch = to => { show(message('Opening Prime Video…', 'message opening')); location.assign(to); };          // Prime's player opens over its title page
const fromStart = to => { const u = new URL(to, location.origin); u.searchParams.set('t', '0'); return u.pathname + u.search; };
const bar = done => done > 0 ? [el('b', { style: `--done: ${Math.min(1, done)}` })] : [];
const card = t => el('button', { className: 'card' }, el('i', {}, el('img', { src: t.small, loading: 'lazy', alt: '' }), ...bar(t.play?.done)), el('span', { textContent: t.name }));

// Sections above each other, each a row to move along. y = -1 is the line at the top (Home, Movies, TV shows, Search) where there is one.
// The first section may stand still (the billboard, the buttons of a title); further down, the chosen row moves up and its title shows above it.
function shelf(list, sections, line) {
  let y = sections.length ? 0 : -1; const at = [];
  const draw = () => {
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
    draw, get y() { return y; }, top() { y = line ? -1 : 0; draw(); },
    move(dx, dy) {
      clearTimeout(resting);
      if (dy) y = clamp(y + dy, line ? -1 : 0, sections.length - 1);
      else if (y < 0) { line.x = clamp(line.x + dx, 0, line.items.length - 1); if (line.x !== line.at) resting = setTimeout(go, 400, line.x, true); }   // a tab opens when the selection rests on it
      else if (sections[y]?.step) sections[y].step(dx);
      else if (sections[y]) at[y] = clamp((at[y] ?? sections[y].x ?? 0) + dx, 0, sections[y].items.length - 1);
      draw();
      if (y >= sections.length - 3) sections.more?.();
    },
    ok() { if (y < 0) line.ok(line.x); else sections[y]?.ok?.(at[y] ?? sections[y].x ?? 0); },
  };
}
const row = (name, items, ok, className = '') => {
  const r = el('div', { className: 'row' }, ...items);
  return { node: el('section', { className }, ...name ? [el('h2', { textContent: name })] : [], r), row: r, items, ok };
};
const cards = r => Object.assign(row(r.name, r.items.map(card), i => open(details(r.items[i]))), { focus: i => r.items[i] });

// The line at the top: Prime's pages for films and series, Live TV only where Prime's menu has it, and search.
const tabSign = name => `sign ${name === 'Search' ? 'search' : name === 'Home' ? 'home' : /^(tv shows|shows|series)$/i.test(name) ? 'tv' : /^movies$/i.test(name) ? 'trailer' : /^(new|live)/i.test(name) ? 'star' : name === 'My List' ? 'bookmark' : name === 'Kids' ? 'child' : 'people'}`;      // the sign of a tab (player.css); the last tab is who watches
let places = [];
function setTabs(body) {
  const nodes = [], walk = o => { if (o && typeof o === 'object') { if (typeof o.id === 'string' && o.url) nodes.push(o); Object.values(o).forEach(walk); } };
  walk(deep(body?.sitewide ?? body, o => Array.isArray(o.navigationNodes))?.navigationNodes);
  const find = (id, test) => path(nodes.find(n => n.id === id) ?? nodes.find(n => test.test(n.label ?? '')));
  const live = nodes.find(n => /live/i.test(n.id) || /^live/i.test(n.label ?? ''));
  places = [['Home', find('pv-nav-home', /^home$/i) || '/storefront'], ['Movies', find('pv-nav-home-movies', /^movies$/i)], ['TV shows', find('pv-nav-home-tv-shows', /^tv shows$/i)],
    ...live ? [[live.label?.trim() || 'Live TV', path(live)]] : [], ['Search', '']].filter(([name, to]) => to || name === 'Search');
  tabs.replaceChildren(...places.map(([name]) => el('button', { textContent: name, className: tabSign(name) })));
}
const placeOf = where => places.reduce((best, [, to], i) => to && where.startsWith(to.split('?')[0]) && to.length > places[best][1].length ? i : best, 0);
const tabPages = {};
async function go(i, stay) {                         // stay: the tab opened by itself, the selection stays on the line at the top
  if (!places[i][1]) return open(search());
  pages = [];
  if (!tabPages[i]) {
    const wait = tab(i, message('Opening Prime Video…').node);
    show(wait);
    const p = home(await get(places[i][1]).catch(() => null), i);
    if (page !== wait) return;
    if (!p) return void (wait.node.textContent = 'Prime Video sent nothing to show here. Press Back.');
    tabPages[i] = p;
  }
  show(tabPages[i]); if (stay) tabPages[i].top();
}
// A page under the line at the top: its rows, or only a sentence while Prime answers. OK on its own tab goes down into it.
function tab(i, node, sections = []) {
  const line = { items: [...tabs.children], x: i, at: i, ok: x => x === i ? nav.move(0, 1) : go(x) }, nav = shelf(node, sections, line);
  return {
    node, tabbed: true, move: nav.move, ok: nav.ok, top: nav.top,
    shown() { line.x = i; [...tabs.children].forEach((t, n) => t.classList.toggle('at', n === i)); nav.draw(); },
    back() { if (nav.y >= 0) return nav.top(), true; if (i) return go(0), true; },           // rows, then the line at the top, then Home, then HomeCore
  };
}

// Home, Movies, TV shows: Prime's billboard, then rows. More rows come when the last ones are reached.
function home(body, i) {
  const rows = rowsOf(body); if (!rows.length) return;
  const list = el('div', { id: 'shelf', className: 'home' }), sections = [];
  const add = r => { const s = r.hero ? billboard(r.items) : cards(r); sections.push(s); list.append(s.node); };
  rows.forEach(add);
  let next = path(body.pagination?.url);
  sections.more = async () => {
    const u = next; next = ''; if (!u) return;
    const b = await get(u).catch(() => null) ?? await get(u.replace(/^\/storefront\?/, '/storefront/home?')).catch(() => null);
    rowsOf(b).filter(r => !r.hero).forEach(add); next = path(b?.pagination?.url);
  };
  return tab(i, list, sections);
}
function billboard(items) {                          // the big picture on top. Left and right show the other titles of Prime's billboard.
  const img = el('img', { alt: '' }), logo = el('img', { className: 'logo', alt: '' }), name = el('h1'), status = el('p', { className: 'status' }), about = el('p', { className: 'about' });
  const button = el('button', { className: 'pill', textContent: 'More details' }), dots = el('div', { className: 'dots' }, ...items.length > 1 ? items.map(() => el('i')) : []);
  const node = el('section', { className: 'hero' }, img, el('div', { className: 'shade' }), el('div', { className: 'text' }, logo, name, status, about, button, dots));
  let x = 0;
  const draw = () => {
    const t = items[x]; img.src = t.wide; logo.src = t.logo; logo.hidden = !t.logo; name.hidden = !!t.logo; name.textContent = t.name;
    status.textContent = t.status; about.textContent = t.about; [...dots.children].forEach((d, n) => d.classList.toggle('at', n === x)); behind(t.soft);
  };
  draw();
  return { node, items: [button], still: true, step(dx) { x = (x + dx + items.length) % items.length; draw(); }, ok: () => open(details(items[x])) };
}

// A film or series: its picture and story, Play or Resume, the trailer, seasons and episodes, what others watched, the cast.
function details(t) {
  const img = el('img', { className: 'backdrop', alt: '', src: t.wide ?? '' }), logo = el('img', { className: 'logo', alt: '', hidden: true }), name = el('h1', { textContent: t.name ?? '' });
  const meta = el('p', { className: 'meta' }), status = el('p', { className: 'status', textContent: t.status ?? '' }), about = el('p', { className: 'about', textContent: t.about ?? '' });
  const list = el('div', { id: 'shelf' }, el('div', { className: 'info' }, logo, name, meta, status, about));
  const node = el('div', { id: 'title' }, img, el('div', { className: 'shade' }), list);
  let nav;
  const self = { node, move: (dx, dy) => nav?.move(dx, dy), ok: () => nav?.ok(), shown() { behind(t.soft); nav?.draw(); } };
  const pill = (label, more, run) => Object.assign(el('button', { className: `pill ${signs(label)}` }, label, ...more ? [el('small', { textContent: more })] : []), { run });
  const episode = e => el('button', { className: 'card ep' }, el('i', {}, el('img', { src: e.small, loading: 'lazy', alt: '' }), ...bar(e.play?.done)),
    el('span', { textContent: `${e.n ? `${e.n}. ` : ''}${e.name}` }), el('small', { textContent: [e.length, e.play?.left ? `${hours(e.play.left)} left` : ''].filter(Boolean).join(' · ') }), el('p', { textContent: e.about }));
  const fill = d => {
    if (d.back) img.src = d.back;
    logo.src = d.logo; logo.hidden = !d.logo; name.hidden = !!d.logo; name.textContent = d.name; t.soft = d.soft || t.soft; behind(t.soft);
    meta.textContent = [d.season, d.year, d.rating, d.length, d.imdb && `IMDb ${d.imdb}`].filter(Boolean).join('   ·   ');
    status.textContent = d.status || (d.play ? '' : 'Prime Video offers nothing to play here for this account.'); about.textContent = d.about;
    const sections = [], buttons = [];
    if (d.play) buttons.push(pill(d.play.left ? 'Resume' : d.play.label || 'Play', d.play.left ? `${hours(d.play.left)} left` : '', () => watch(d.play.to)));
    if (d.play && (d.play.left || d.play.done)) buttons.push(pill('Play from beginning', '', () => watch(fromStart(d.play.to))));
    if (d.trailer) buttons.push(pill('Trailer', '', () => watch(d.trailer.to)));
    if (buttons.length) sections.push({ ...row('', buttons, i => buttons[i].run(), 'acts'), still: true });
    let eps;
    if (d.seasons.length > 1) {
      const pills = d.seasons.map(s => el('button', { className: `pill small${s.on ? ' at' : ''}`, textContent: s.name }));
      const s = row('', pills, async i => {                                               // another season: its episodes here, Back still goes back
        pills.forEach((p, n) => p.classList.toggle('at', n === i)); sections.self.status = [d.seasons[i].name, d.status].filter(Boolean).join('   ·   ');
        const other = detailsOf(await get(d.seasons[i].to).catch(() => null));
        if (other && eps) { eps.list = other.episodes; eps.items.splice(0, Infinity, ...other.episodes.map(episode)); eps.row.replaceChildren(...eps.items); eps.off = 0; nav.draw(); }
      }, 'seasons');
      s.x = Math.max(0, d.seasons.findIndex(x => x.on)); sections.push(s);
    }
    if (d.episodes.length) { eps = row('Episodes', d.episodes.map(episode), i => eps.list[i]?.play && watch(eps.list[i].play.to), 'episodes'); eps.list = d.episodes; sections.push(eps); }
    d.related.forEach(r => sections.push(cards(r)));
    if (d.cast.length) sections.push(row('Cast', d.cast.map(c => el('button', { className: 'pill small', textContent: c })), i => open(search(d.cast[i])), 'cast'));
    if (!sections.length) return;
    sections.self = { name: d.name, status: [d.season, d.status].filter(Boolean).join('   ·   '), about: d.about, soft: t.soft };
    list.append(...sections.map(s => s.node));
    nav = shelf(list, sections);
    if (page === self) nav.draw();
  };
  (t.body ? Promise.resolve(t.body) : get(t.to)).then(b => { const d = detailsOf(b); if (!d) throw new Error('no title'); fill(d); })
    .catch(() => { status.textContent = 'Prime Video does not answer. Press Back and try again.'; });
  return self;
}

// Search: letters on the left, what Prime finds on the right. Holding the microphone button writes the words.
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 'Space', 'Delete', 'Clear'], COLUMNS = 3;
const recent = () => JSON.parse(localStorage.homecoreSearches || '[]');
function search(start = '') {
  const mic = el('i'), text = el('b'), field = el('div', { id: 'field' }, mic, text), hint = el('p');
  const keys = LETTERS.map(t => el('button', { textContent: t })), grid = el('div', { id: 'grid' }), frame = el('div', { id: 'frame' }, grid);
  mic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 15a3.5 3.5 0 0 0 3.5-3.5v-6a3.5 3.5 0 0 0-7 0v6A3.5 3.5 0 0 0 12 15zm6.2-3.8a.9.9 0 0 0-1.8 0 4.4 4.4 0 0 1-8.8 0 .9.9 0 0 0-1.8 0 6.2 6.2 0 0 0 5.3 6.130V20H8.7a.9.9 0 0 0 0 1.8h6.6a.9.9 0 0 0 0-1.8h-2.4v-2.670a6.2 6.2 0 0 0 5.3-6.130z"/></svg>';
  const node = el('div', { id: 'search' }, el('div', {}, field, el('div', { className: 'keys' }, ...keys), hint), frame);
  let term = start, found = [], key = 0, y = -1, timer, quiet;                             // y = -1: the letters are chosen, else a place in the results
  const wide = () => !found[0]?.words;
  const draw = () => {
    text.textContent = term || 'Search'; field.classList.toggle('empty', !term);
    keys.forEach((e, i) => e.classList.toggle('on', y < 0 && i === key));
    const all = [...grid.children].filter(e => e.tagName === 'BUTTON');
    all.forEach((e, i) => e.classList.toggle('on', i === y));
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
    const b = await get('/search?phrase=' + encodeURIComponent(asked)).catch(() => null);
    if (asked !== term.trim()) return;                                                     // more letters came in the meantime
    const all = rowsOf(b).flatMap(r => r.items), id = t => t.to.split('?')[0];
    found = all.filter((f, i) => all.findIndex(o => id(o) === id(f)) === i).slice(0, 30); grid.className = '';
    grid.replaceChildren(...found.map(card));
    if (!found.length) grid.append(el('p', { textContent: b ? 'Nothing found.' : 'Prime Video does not answer.' }));
    y = Math.min(y, found.length - 1); draw();
  };
  const say = (words, now) => { hint.textContent = words; field.classList.toggle('hears', !!now); if (!now) mic.style.transform = ''; };
  if (term) look(); else before();
  say('Or hold the microphone button and talk');
  return {
    node, shown: draw,
    hear(news) {                                                                           // from the remote's microphone, see music.js
      clearTimeout(quiet);
      if (news.start) say('Listening', true);
      else if (news.level >= 0) { mic.style.transform = `scale(${1 + Math.min(1, news.level) * .7})`; quiet = setTimeout(() => say('One moment', true), 700); }
      else { say(news.problem || (news.text ? 'Or hold the microphone button and talk' : 'Hold the button, talk, then let go')); if (news.text) { term = news.text; y = -1; look().then(() => { if (found.length) { y = 0; draw(); } }); } }
    },
    move(dx, dy) {
      const step = wide() ? COLUMNS : 1, lastKey = key >= 36, column = lastKey ? (key - 36) * 2 : key % 6;      // six letters in a row, the last row has three wide keys
      if (y >= 0) {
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
      if (y >= 0) {
        if (found[y].words) { term = found[y].words; y = -1; return look(); }
        localStorage.homecoreSearches = JSON.stringify([term.trim(), ...recent().filter(t => t.toLowerCase() !== term.trim().toLowerCase())].slice(0, 6));
        return open(details(found[y]));
      }
      const k = LETTERS[key];
      term = k === 'Clear' ? '' : k === 'Delete' ? term.slice(0, -1) : term + (k === 'Space' ? ' ' : term && !term.endsWith(' ') ? k.toLowerCase() : k);
      draw(); clearTimeout(timer); timer = setTimeout(look, 400);
    },
  };
}
function listen(news) {
  if (!root.hasAttribute('homecore') || !page || playing()) return;
  if ((news.start || news.text) && !page.hear) open(search());
  page.hear?.(news);
}
addEventListener('homecore-talk', e => listen(JSON.parse(e.detail)));
addEventListener('homecore-typed', e => { const text = parse(e.detail)?.text; if (text) listen({ text }); });      // words from a phone: searched like spoken ones

// Who is watching: the account's profiles. Another one is chosen the way Prime's own menu does it, then Prime opens that profile's Home.
function who(people, done) {
  const faces = people.map(p => el('button', {}, el('img', { src: link(p.avatarUrl), alt: '' }), el('span', { textContent: p.name })));
  const node = el('div', { id: 'who' }, el('h1', { textContent: 'Who is watching?' }), el('div', {}, ...faces));
  let x = Math.max(0, people.findIndex(p => p.active));
  const draw = () => faces.forEach((f, i) => f.classList.toggle('on', i === x));
  return { node, shown: draw, move(dx) { x = clamp(x + dx, 0, faces.length - 1); draw(); },
    ok() {
      sessionStorage.homecoreWho = '1';
      const p = people[x], s = p.switchLink;
      if (s?.partialURL && !p.active) {
        const form = el('form', { method: 'POST', action: s.partialURL }, ...Object.entries(s.query ?? {}).map(([name, value]) => el('input', { type: 'hidden', name, value: String(value) })));
        root.append(form); show(message('Opening Prime Video…', 'message opening')); return form.submit();
      }
      const to = !p.active && path(p.link ?? p.url);
      to ? watch(to) : done();
    } };
}

// Signed out: one sentence instead of Prime's offers. OK opens Prime's sign-in, typed with the keyboard of keys.js.
function signedOut(body) {
  const to = path(deep(body, o => o.id === 'pv-nav-sign-in' && o.url, 14)) || '/auth-redirect?signin=1&returnUrl=%2Fstorefront';
  const node = el('div', { id: 'signin' }, el('h1', { textContent: 'This TV is not signed in to Prime Video' }),
    el('p', { textContent: 'Press OK to sign in with the remote. A keyboard comes up on the screen, and “Keep me signed in” stays ticked.' }), el('button', { className: 'pill on', textContent: 'Sign in' }));
  return { node, move() { }, ok() { show(message('Opening Amazon…')); location.assign(to); } };
}

// Watching, in Prime's own player over its title page. OK presses what Prime offers right now (Skip intro, Next up), else pauses, left and right
// jump 10 s. Up or Down: a bar with Pause, Back 10 s, Forward 10 s, Start over, Next episode, Episodes, Audio, Subtitles, More (speed, the sleep
// timer, HomeCore's shelf). Back closes what is open, then the player; a film that HomeCore started goes back to HomeCore. Nothing of Prime's is
// found by its words, which change with the account's language: the video element, the ids and class names of its player, its own keys.
const player = () => document.getElementById('dv-web-player');
const playing = () => { const p = player(); return !!p && (p.classList.contains('dv-player-fullscreen') || p.getBoundingClientRect().height > 0 && !!p.querySelector('video')); };
const send = (key, code, keyCode, types = ['keydown', 'keyup']) => {                       // Prime's older player listens further inside
  for (const type of types) (player()?.querySelector('.webPlayerSDKUiContainer') ?? player())?.dispatchEvent(new KeyboardEvent(type, { key, code, keyCode, which: keyCode, bubbles: true, cancelable: true }));
};
const escape = () => send('Escape', 'Escape', 27, ['keydown']);                            // Prime closes one level: its menu, then the player
const wake = () => send('Tab', 'Tab', 9, ['keydown']);                                     // Prime draws its own buttons, for about 3 s
const video = () => { const all = [...player()?.querySelectorAll('video') ?? []]; return all.find(v => v.checkVisibility()) ?? all[0]; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const find = async (sel, ms) => { for (const end = Date.now() + ms; !player()?.querySelector(sel) && Date.now() < end;) await sleep(40); return player()?.querySelector(sel); };
const clock = s => { s = Math.floor(s || 0); const m = Math.floor(s / 60) % 60, h = Math.floor(s / 3600); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
const quality = () => { const v = video(), w = v?.videoWidth; return !w ? '' : w >= 3800 ? '4K' : w >= 1900 ? '1080p' : w >= 1260 ? '720p' : `${v.videoHeight}p`; };   // what the Pi receives
// What Prime offers: its Skip and Next up by their names in the player, older and newer. Else the only button on the screen: Prime's standing
// buttons are not in the page until they show, all together, so a single one is an offer, whatever its words. Last, the English words.
const SKIP = '.atvwebplayersdk-skipelement-button', NEXTUP = '.atvwebplayersdk-nextupcard-button, #atvwebplayersdk-next-up-button', OFFER = `${SKIP}, ${NEXTUP}`;
const HIDE = '.atvwebplayersdk-nextupcardhide-button';                                      // puts Prime's Next up card away: the film then runs to its end
const seen = b => b.checkVisibility({ opacityProperty: true, visibilityProperty: true });
const shows = sel => [...player()?.querySelectorAll(sel) ?? []].find(seen);
function offer() {
  const all = [...player()?.querySelectorAll('button') ?? []].filter(seen);
  return all.find(b => b.matches(OFFER)) ?? (all.length === 1 ? all[0]
    : all.find(b => /^(skip (intro|recap|ads?)|next up|next episode|watch next|continue watching|keep watching)\b/i.test(b.textContent.trim())));
}
const NEXT = '#atvwebplayersdk-next-episode-button, .atvwebplayersdk-nexttitle-button, button[aria-label^="next episode" i]';
const CLOSE = '#atvwebplayersdk-close-player-button, .atvwebplayersdk-playerclose-button, button[aria-label="close player" i]';
function leave() {                                   // Back: Prime closes the player with Escape; if not, its own Close button
  const close = () => { escape(); setTimeout(() => { if (!playing()) return; wake(); setTimeout(() => player()?.querySelector(CLOSE)?.click(), 300); }, 900); };
  document.fullscreenElement ? document.exitFullscreen().then(() => setTimeout(close, 200), close) : close();
}

const ptitle = el('h1'), psub = el('p', { className: 'sub' }), pbar = el('i'), ptime = el('p', { className: 'time' }), strip = el('div', { className: 'strip' }), controls = el('div', { className: 'controls' });
const info = el('div', { className: 'info' }, ptitle, psub, el('div', { className: 'bar' }, pbar), ptime, strip, controls), choices = el('div', { className: 'choices' }, el('div'));
const overlay = el('div', { id: 'homecore-player' }, info, choices);
let hide, at = -1, acts = [], choice, row_;                                                 // at: the button of the bar, -1 when closed. row_: the episodes, when open
let ctx, epAt = -1, line = '', lists, began = false;                                        // ctx: the title of the page under the player. line: Prime's own words for what plays
let sentAt = 0, ran = false, last, atEnd = false, said = '', saying, reading = 0, tries = 0, retry = 0;
const pressed = new WeakSet();                                                              // Prime's buttons this script pressed by itself, each one once
const idOf = to => to?.match(/\/detail\/([^/?]+)/)?.[1];
function now() { const eps = ctx?.episodes ?? []; return { i: epAt, ep: eps[epAt], next: eps[epAt + 1] }; }
function follow() {                                  // Prime's player names the episode while its own buttons show: after its Next up, that is the one playing
  const said = player()?.querySelector('.atvwebplayersdk-episode-info, .atvwebplayersdk-subtitle-text')?.textContent.trim();
  if (!said || said === line) return;
  line = said;
  const eps = ctx?.episodes ?? [], named = eps.filter(e => e.name && said.includes(e.name)).sort((a, b) => b.name.length - a.name.length)[0];
  if (named) epAt = eps.indexOf(named);
}
function update() {
  const n = now(), v = video(), t = v?.currentTime, d = v?.duration, known = d > 0 && isFinite(d);
  ptitle.textContent = ctx?.name || 'Prime Video';
  psub.textContent = n.ep ? [ctx.season, n.ep.n && `Episode ${n.ep.n}`, n.ep.name].filter(Boolean).join(' · ') : line;
  pbar.style.transform = `scaleX(${known ? Math.min(1, t / d) : 0})`;
  ptime.textContent = said || [known && `${clock(t)} of ${clock(d)}${v.paused ? ', paused' : ''}`, quality()].filter(Boolean).join(' · ');
}
const note = text => { said = text; clearTimeout(saying); saying = setTimeout(() => { said = ''; update(); }, 4000); };      // the time line says for a moment what happened
// HomeCore hears what plays every 15 s, and once when it pauses or ends: the film or the series, a wide picture, the address that opens it again.
function report() {
  const n = now(), v = video(), d = v?.duration;
  return { app: APP, title: ctx?.name ?? '', detail: ctx?.season && n.ep?.n ? `${ctx.season}, episode ${n.ep.n}` : '', picture: /^https:/.test(ctx?.picture) ? ctx.picture : '', url: ctx?.url ?? '',
    position_s: Math.floor(v?.currentTime || 0), duration_s: d > 0 && isFinite(d) ? Math.floor(d) : 0, playing: !!v && !v.paused && !v.ended };
}
function inform(r = report()) {
  const due = r.playing ? Date.now() - sentAt >= 15000 : ran;
  ran = r.playing; last = r;
  if (due && r.title && r.url && !TRAILER) { sentAt = Date.now(); toHome('watch', r); }
}
function lastOne() { atEnd = false; video()?.pause(); inform(); toHome('sleep', { minutes: 1 }); }      // "When this ends": nothing follows, HomeCore turns the TV off
function startWatch() {
  at = -1; choice = row_ = lists = null; line = ''; began = false; sentAt = tries = retry = 0; ran = false;
  ctx = detailsOf(here());
  epAt = (ctx?.episodes ?? []).findIndex(e => e.play && idOf(e.play.to) === idOf(started.pathname));
  root.append(overlay); drawBar();
}
function stopWatch() {
  clearTimeout(hide); overlay.remove(); info.classList.remove('shown'); player()?.removeAttribute('homecore-quiet');
  if (ran) inform({ ...last, playing: false });
}
function nextUp(e) {                                 // another episode: Prime's page of it, which opens the player, as from the page of the title
  if (!e.play) return;
  video()?.pause(); stopWatch(); root.setAttribute('homecore', ''); watch(e.play.to + (fromHome ? WATCH : ''));
}
async function nextEpisode(e) {                      // Prime's own button goes on in the same player; without it, the next one of the season
  wake();
  const b = await find(NEXT, 600);
  if (b) b.click(); else if (e?.play) nextUp(e);
}
const redraw = () => { drawBar(); reveal(); };
function toggle() { const v = video(); if (v) v.paused ? v.play() : v.pause(); else send(' ', 'Space', 32, ['keydown', 'keypress', 'keyup']); setTimeout(redraw, 300); }
function seek(dx) { const key = dx < 0 ? 'ArrowLeft' : 'ArrowRight'; send(key, key, dx < 0 ? 37 : 39); setTimeout(reveal, 300); }     // Prime's own 10 s, with its rules during advertising
function startOver() { const v = video(); if (v) v.currentTime = 0; setTimeout(redraw, 300); }
// Sound and subtitles are lists in Prime's own settings menu, found by their ids. They are read when a film starts, with Prime's buttons unseen
// meanwhile, and shown as our list; a choice presses Prime's own line. Escape is sent only while one of its menus is open.
const SETTINGS = '#atvwebplayersdk-settings-button', MENU = '[id^=atvwebplayersdk-][id$=-menu]';
const textOf = e => [...e.childNodes].map(n => n.nodeType === 3 ? n.textContent.trim() : textOf(n)).filter(Boolean).join(' ');
async function menu(kind, pick) {                    // pick: the line to press, or what finds it among Prime's radios
  const lines = `#atvwebplayersdk-${kind}-menu input[type=radio]`;
  reading++; player()?.setAttribute('homecore-quiet', '');
  try {
    if (!player()?.querySelector(SETTINGS)) wake();
    const gear = await find(SETTINGS, 1000);
    if (!gear) return [];
    gear.click(); (await find(`#atvwebplayersdk-${kind}-button`, 500))?.click(); await find(lines, 500);
    const radios = [...player()?.querySelectorAll(lines) ?? []];
    if (typeof pick === 'function') pick = pick(radios);
    if (pick >= 0) (radios[pick]?.closest('label') ?? radios[pick])?.click();
    const list = radios.map((r, i) => {               // a line's name is its first words, with a mark such as CC inside them, not the remark below
      const l = r.closest('label') ?? r, named = [...l.querySelectorAll('*')].find(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) ?? l;
      return { name: r.value === 'off' ? 'Off' : textOf(named), on: pick >= 0 ? i === pick : r.checked };
    });
    for (let i = 0; i < 2; i++) {
      const m = player()?.querySelector(MENU);
      if (!m) break;
      escape(); for (const end = Date.now() + 1000; m.isConnected && Date.now() < end;) await sleep(40);
    }
    return list;
  } finally { reading--; }
}
// The family's language: Prime's radios carry the track as their value, the language first (en-us_dialog_0, en-gb_Sdh_Dialog_2, seen on its real
// player 2026-12-21), so no line is found by its words. zh also means cmn, simplified before traditional; the plain track (dialog, Subtitle)
// before audio description and captions for the deaf. -1: this title has no such line, Prime's choice stays.
const choose = want => radios => {
  if (want === 'off') return radios.findIndex(r => r.value === 'off');
  const rank = radios.map(r => {
    const code = r.value.split('_')[0].toLowerCase(), base = code.split('-')[0];
    return base !== want && !(want === 'zh' && base === 'cmn') ? 9 : (/^[^_]+_(dialog|subtitle)(_|$)/i.test(r.value) ? 0 : 2) + (/-(hant|tw|hk|mo)$/.test(code) ? 1 : 0);
  });
  return Math.min(...rank) < 9 ? rank.indexOf(Math.min(...rank)) : -1;
};
async function probe() {
  const src = video()?.src;
  if (lists?.src === src) return;
  const l = lists = { src }, p = prefs(), title = [ctx?.url, p.audio, p.subtitles].join(' ');
  const want = kind => p[kind] && sessionStorage.homecoreTracks !== title ? choose(p[kind]) : undefined;      // once per title: what the family chooses in the bar afterwards stays
  l.audio = await menu('audio', want('audio')); l.subtitles = await menu('subtitles', want('subtitles')); l.next = !!player()?.querySelector(NEXT);
  if (lists !== l) return;
  if (!l.audio.length && !l.subtitles.length) lists = null;                                  // Prime's menu was not there yet: again a little later, or when the bar opens
  else sessionStorage.homecoreTracks = title;
  if (at >= 0) drawBar();
}
function tracks(kind) {
  const list = lists[kind].map((o, i) => ({ ...o, pick() { const l = lists; menu(kind, i).then(read => { if (read.length) l[kind] = read; }); } }));
  choice = { options: list, y: Math.max(0, list.findIndex(o => o.on)) };
}
const SPEEDS = [.75, 1, 1.25, 1.5];
function speeds() { const v = video(); choice = { options: SPEEDS.map(r => ({ name: r === 1 ? 'Normal' : `${r}×`, on: v.playbackRate === r, pick() { v.playbackRate = r; } })), y: Math.max(0, SPEEDS.indexOf(v.playbackRate)) }; }
// The sleep timer: HomeCore warns and turns the TV off. Only "When this ends" is kept here, so only that line can be ticked.
function sleeps() {
  const set = (minutes, text) => () => { atEnd = false; toHome('sleep', { minutes }); note(text); };
  choice = { y: 0, options: [{ name: 'Off', pick: set(0, 'Sleep timer off') }, { name: 'When this ends', on: atEnd, pick() { atEnd = true; note('The TV turns off when this ends'); } },
    ...[15, 30, 45, 60, 90].map(m => ({ name: `${m} minutes`, pick: set(m, `The TV turns off in ${m} minutes`) }))] };
}
function more() {                                    // the last button: speed, the sleep timer, and the shelf of HomeCore's home screen
  const { title, picture, url } = report(), on = prefs().shelf?.includes(url);
  choice = { y: 0, options: [...video() ? [{ name: 'Speed', pick: speeds }] : [], { name: 'Sleep timer', pick: sleeps },
    ...title && picture && url ? [{ name: on ? 'Take off the shelf' : 'Put on the shelf', pick() { toHome('pin', { app: APP, title, picture, url }); note(on ? 'Taken off the shelf' : 'Put on the shelf'); } }] : []] };
}
function drawBar() {
  acts = [];
  if (at >= 0) {
    const n = now();
    acts.push([video()?.paused ? 'Play' : 'Pause', toggle], ['Back 10 s', () => seek(-1)], ['Forward 10 s', () => seek(1)], ['Start over', startOver]);
    if (n.next?.play || lists?.next) acts.push(['Next episode', () => { at = -1; nextEpisode(n.next); }]);
    if (n.i >= 0) acts.push(['Episodes', () => { row_ = { x: n.i }; }]);
    if (lists?.audio?.length > 1) acts.push(['Audio', () => tracks('audio')]);
    if (lists?.subtitles?.length > 1) acts.push(['Subtitles', () => tracks('subtitles')]);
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
  if (!strip.firstChild) strip.append(el('div', {}, ...ctx.episodes.map(e => el('button', {}, el('img', { src: e.small, loading: 'lazy', alt: '' }),
    el('span', { textContent: [e.n && `Episode ${e.n}`, e.length].filter(Boolean).join(' · ') }), el('b', { textContent: e.name })))));
  const all = strip.firstChild.children;
  [...all].forEach((c, i) => c.classList.toggle('on', i === row_.x));
  strip.firstChild.style.transform = `translateX(${-((all[Math.max(0, row_.x - 2)]?.offsetLeft ?? 0) - all[0].offsetLeft)}px)`;
}
function reveal() {                                  // while our bar shows, Prime's standing buttons do not (primevideo.css)
  info.classList.add('shown'); player()?.setAttribute('homecore-quiet', ''); update(); clearTimeout(hide);
  hide = setTimeout(() => { if (!video()?.paused) { info.classList.remove('shown'); at = -1; choice = row_ = null; drawBar(); } }, at >= 0 ? 8000 : 4000);
}
setInterval(() => { if (watched && info.classList.contains('shown')) update(); }, 1000);
function watchKey(key, goBack) {
  const [dx, dy] = STEPS[key] ?? [0, 0];
  if (MEDIA.includes(key)) return toggle();
  if (choice) {
    if (dy) choice.y = clamp(choice.y + dy, 0, choice.options.length - 1);
    else if (key === 'Enter') { const up = choice; choice = null; up.options[up.y].pick(); if (choice) choice.up = up; }      // a line of More opens another list
    else if (goBack || dx) choice = choice.up ?? null;                                       // one level
  }
  else if (row_) {
    if (dx) row_.x = clamp(row_.x + dx, 0, ctx.episodes.length - 1);
    else if (key === 'Enter') return nextUp(ctx.episodes[row_.x]);
    else if (goBack || dy > 0) row_ = null;
  }
  else if (at >= 0) {
    if (dx) at = clamp(at + dx, 0, acts.length - 1);
    else if (key === 'Enter') acts[at][1]();
    else if (goBack || dy > 0) at = -1;
  }
  else if (goBack) {                                   // a film that HomeCore started goes back there, not to Prime's pages
    atEnd = false;
    if (!fromHome) return leave();
    video()?.pause(); inform(); return dispatchEvent(new Event('homecore-home'));
  }
  else if (key === 'Enter') { const o = offer(); return o ? o.click() : toggle(); }
  else if (dx) return seek(dx);
  else { at = 0; probe(); }
  drawBar(); reveal();
}

// When the player opens, our bar goes over it and shows once the film runs. When it closes, the title page comes back with Prime's newest data
// (how far it was watched). Videos behind our screen stay still.
let watched = false, waiting = 0;
// How loud a film is belongs to the TV. A player that was made silent once stays silent for the next films, and the remote has nothing to change that.
const loud = v => { if (v && (v.muted || v.volume < 1)) { v.muted = false; v.volume = 1; } };
setInterval(() => {
  document.getElementById('sp-cc-rejectall-link')?.click();                               // Amazon's cookie question: declined
  const now = playing();
  if (now !== watched) {
    watched = now; clearTimeout(waiting); waiting = 0;
    if (now) { root.removeAttribute('homecore'); startWatch(); }
    else {
      stopWatch(); root.setAttribute('homecore', ''); pages = []; show(details({ to: location.pathname }));
      if (atEnd) { atEnd = false; toHome('sleep', { minutes: 1 }); }                         // "When this ends", and Prime closed its player at the end
    }
  }
  if (now) { follow(); const v = video(); if (!began && v?.readyState >= 2 && (v.currentTime > 0 || !v.paused)) { began = true; reveal(); } }
  if (now && began) {
    inform(); loud(video());
    if (!lists && at < 0 && tries < 3 && Date.now() > retry) { tries++; retry = Date.now() + 10000; probe(); }      // Prime's lists, and the family's languages; its menu may come late
    const skip = prefs().skip_intro && shows(SKIP), put = atEnd && shows(HIDE), v = video();
    if (skip && !pressed.has(skip)) { pressed.add(skip); skip.click(); }                     // Prime's own Skip intro and Skip recap, never its Next up
    if (put && !pressed.has(put)) { pressed.add(put); put.click(); }
    else if (atEnd && (shows(NEXTUP) || v && (v.ended || v.duration - v.currentTime < .5))) lastOne();      // a card that would not go away counts as the end
  }
  if (now && !reading && !info.classList.contains('shown') && !player().querySelector(CLOSE)) player().removeAttribute('homecore-quiet');   // not before Prime's buttons, woken to read its lists, are gone
  if (!now && !waiting && root.hasAttribute('homecore')) document.querySelectorAll('video').forEach(v => { if (!v.closest('#dv-web-player')) v.muted = true; if (!v.paused) v.pause(); });
}, 400);

// Signed out: the sign-in screen. Home, Movies, TV shows: who is watching, then the rows. A title page or search. Anything else: Prime's page.
// HomeCore's addresses: #homecore-watch plays the title at once where Prime left it, #homecore-search=words opens search with them, neither asks
// who is watching. HomeCore hears once how this went: a page of ours, nobody signed in, or Prime's own page because this one could not be read.
const well = (ok, reason = '', signed_in = true) => toHome('health', { app: APP, ok, signed_in, reason }), OWN = "Prime Video's own page shows, this TV could not read it";
function begin() {
  const body = here();
  if (!body && fromHome) return show(message('Prime Video did not show this title. Press Back.'));      // gone, or not a page of Prime's web app: nothing is known
  if (!body) { well(false, OWN); return root.removeAttribute('homecore'); }
  if (!signedIn()) { well(true, 'Not signed in', false); return show(signedOut(body)); }
  setTabs(body);
  if (started.searchParams.has('autoplay') || playing()) {                 // Play was chosen: Prime's player opens over this page
    const title = fromHome ? undefined : () => { clearTimeout(waiting); waiting = 0; show(details({ body })); return true; };      // from HomeCore, Back goes there
    show({ ...message('Opening Prime Video…', 'message opening'), back: title });
    waiting = setTimeout(() => { waiting = 0; if (!playing()) show({ ...message('Prime Video did not start this video. Press Back.'), back: title }); }, 30000);
    return well(true);
  }
  const where = location.pathname, people = profilesOf(body), asked = started.hash.match(/^#homecore-search=(.*)/), play = fromHome && detailsOf(body)?.play;
  if (play) { well(true); return watch(play.to + WATCH); }                  // without a way to play, the title's page says why
  let first;
  if (asked) { first = search(); first.hear({ text: decodeURIComponent(asked[1]) }); }
  else if (body.containers && !where.includes('/search')) first = tabPages[placeOf(where)] = home(body, placeOf(where));
  else if (detailsOf(body)) first = details({ body });
  else if (where.includes('/search')) first = search(started.searchParams.get('phrase') ?? '');
  if (people.length > 1 && !asked && !fromHome && (!sessionStorage.homecoreWho || !first)) { well(true); return show(who(people, () => first ? show(first) : go(0))); }
  if (!first) { well(false, OWN); return root.removeAttribute('homecore'); }      // Prime's own page, for example to enter a profile's PIN
  well(true); show(first);
}
root.setAttribute('homecore', '');                   // from the first moment on, so Prime's page does not flash
root.append(screen); show(message('Opening Prime Video…', 'message opening'));
addEventListener('DOMContentLoaded', () => { try { begin(); } catch (e) { root.removeAttribute('homecore'); well(false, OWN); throw e; } });

// The remote
const STEPS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }, MEDIA = ['MediaPlayPause', 'MediaPlay', 'MediaPause'];
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  const goBack = ['BrowserBack', 'GoBack', 'Escape'].includes(e.key);
  if (!e.isTrusted || !(goBack || e.key === 'Enter' || STEPS[e.key] || MEDIA.includes(e.key))) return;     // what this script sends to Prime's player passes
  const ours = root.hasAttribute('homecore'), live = playing() && !ours;     // ours over the player: the next episode is opening
  if (!live && !ours) return;                                               // Prime's own page
  e.preventDefault();
  if (goBack) e.stopPropagation(); else e.stopImmediatePropagation();       // content.js must still see a held Back
  if (type === 'keyup' || e.repeat && !STEPS[e.key] || !page) return;
  if (live) return watchKey(e.key, goBack);
  if (STEPS[e.key]) page.move(...STEPS[e.key]);
  else if (e.key === 'Enter') page.ok();
  else if (!goBack || page.back?.()) return;
  else if (pages.length) show(pages.pop());
  else if (places.length && (page.node.id === 'title' || page.hear)) go(0);  // a title or search that opened by itself: Home is one level up
  else dispatchEvent(new Event('homecore-home'));
}, true);
})();
