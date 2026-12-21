// Tests primevideo.js's screen on the Mac without an Amazon account: a local site shaped like Prime Video's (the same page data, the same JSON
// its web app asks for, a stand-in for its player), with sample titles. node tests/primevideo-screen.mjs [shots-prefix]
// Needs Chrome for Testing (Playwright's) on port 9390. Its profile goes to $TMPDIR. The browser uses no proxy and finds no other host than
// this one (www.amazon.test is this one too, for Amazon's sign-in page), so the sample pictures with Amazon's address are never asked for. What the screen tells HomeCore (events) is kept in sessionStorage.told, and the
// family's choices come from sessionStorage.prefs the way content.js leaves them in the page.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import { spawn } from 'node:child_process';
const EXT = new URL('../apps/tv-ui/extension/', import.meta.url).pathname, prefix = process.argv[2], PROFILE = fs.mkdtempSync(`${os.tmpdir()}/pv-screen-`);
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const sleep = s => new Promise(r => setTimeout(r, s * 1000));
const pic = (c, w = 480, h = 270) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${c}"/></svg>`)}`;
const color = n => `hsl(${n * 47 % 360} 55% 40%)`;

// Prime's data, with sample titles: the fields primevideo.js reads, where Prime's own pages have them
const entity = (id, name, n, more = {}) => ({ titleID: `amzn1.dv.gti.${id}`, displayTitle: name, title: name, entityType: id.startsWith('S') ? 'TV Show' : 'Movie', releaseYear: 2024,
  synopsis: `Sample synopsis of ${name}.`, link: { url: `/detail/${id}?ref_=sample` }, images: { cover: { url: pic(color(n)) }, hero: { url: pic(color(n), 1920, 720) } },
  maturityRatingBadge: { displayText: '13+' }, entitlementCues: { entitlementType: 'Entitled', focusMessage: { message: 'Sample: included with Prime' } }, playbackActions: [], widgetType: 'TitleCard', ...more });
const row = (title, r, count = 8, more = {}) => ({ containerType: 'StandardCarousel', title, entities: Array.from({ length: count }, (_, i) => entity(`T${r}x${i}`, `Sample title ${r}.${i}`, r * 10 + i)), ...more });
const profiles = { activeProfile: { id: 'p1', name: 'Sample Dad', avatarUrl: pic('#c33', 200, 200), isDefault: true },
  otherProfiles: ['Sample Mum', 'Sample Kid'].map((name, i) => ({ id: `p${i + 2}`, name, avatarUrl: pic(['#36c', '#3a3'][i], 200, 200), switchLink: { partialURL: '/switch', query: { profileId: `p${i + 2}`, ref_: 'sample' } } })) };
const sitewide = signedIn => ({ 'sitewide-navigation-bar': { nav: { navigationNodes: [
  { id: 'pv-nav-home', label: 'Home', url: '/storefront?ref_=sample' }, { id: 'pv-nav-home-movies', label: 'Movies', url: '/movie?ref_=sample' }, { id: 'pv-nav-home-tv-shows', label: 'TV shows', url: '/tv?ref_=sample' },
  { id: 'pv-nav-categories', label: 'Categories', url: '/categories' },
  { id: 'pv-nav-account-and-profiles', label: 'Profile', subMenu: [{ id: 'pv-nav-account', subNodes: signedIn ? [] : [{ id: 'pv-nav-sign-in', label: 'Sign In', url: '/auth-redirect?signin=1&returnUrl=%2Fstorefront' }] }] }],
  ...signedIn ? { profiles } : {} } } });
const home = () => ({ containers: [
  { containerType: 'StandardHero', title: 'Carousel Title', entities: [1, 2, 3].map(i => entity(`H${i}`, `Sample billboard ${i}`, 90 + i)) },
  row('Sample row A', 1),
  { containerType: 'StandardCarousel', title: 'Continue watching', isContinueWatching: true, entities: [entity('S1', 'Sample series', 5, { playbackActions: [{ label: 'Resume', playbackURL: '/detail/S1E1?autoplay=1&t=600', progress: { percentage: 40 } }] }), entity('M1', 'Sample film', 6)] },
  row('Sample row B', 2), row('Sample row C', 3)], pagination: { url: '/storefront?startIndex=5&ref_=sample' }, sitewide: sitewide(true) });
const more = () => ({ containers: [row('Sample more row D', 4), row('Sample more row E', 5)], pagination: null, sitewide: sitewide(true) });
const play = (url, label, o = {}) => ({ actionType: 'PLAY', payload: { payloadType: 'PLAYBACK', playback: { playbackURL: url, label, isTrailer: !!o.trailer, videoMaterialType: o.trailer ? 'Trailer' : 'Feature', resumeTime: o.at ?? 0, runTime: o.run ?? 0 } }, presentation: { primaryLabel: label } });
function series(season) {
  const id = `amzn1.dv.gti.S${season}`, eps = [1, 2, 3].map(n => `amzn1.dv.gti.S${season}E${n}`);
  return { atf: { state: { pageTitleId: id,
    detail: { headerDetail: { [id]: { title: `Sample series - Season ${season}`, parentTitle: 'Sample series', titleType: 'season', seasonNumber: season, releaseYear: 2023, synopsis: 'Sample synopsis of the series.',
      ratingBadge: { displayText: '16+' }, images: { heroshot: pic('#246', 1280, 720), covershot: `https://m.media-amazon.com/images/S/sample/cover${season}.jpg` }, contributors: { cast: [{ name: 'Sample Actor One' }, { name: 'Sample Actor Two' }] } } } },
    action: { atf: { [id]: { messages: { entitlementType: 'Entitled', focusMessage: { dvMessage: { string: 'Sample: included with Prime' } } },
      primaryActions: [play(`/detail/S${season}E1?autoplay=1&t=600`, 'Resume', { at: 600, run: 2760 })], secondaryActions: [play(`/detail/S${season}?autoplay=trailer`, 'Watch trailer', { trailer: true })] } } },
    self: { [id]: { compactGTI: `S${season}`, gti: id, link: `/detail/S${season}?ref_=atv_dp`, titleType: 'season' } },
    seasons: { [id]: [2, 1].map(n => ({ seasonId: `amzn1.dv.gti.S${n}`, seasonLink: `/detail/S${n}?ref_=sample`, displayName: `Season ${n}`, sequenceNumber: n, isSelected: n === season })) },
    metadata: { [id]: { episodeCount: '3 episodes' } } } },
  btf: { state: { pageTitleId: id, episodeList: { cardTitleIds: eps },
    detail: { detail: Object.fromEntries(eps.map((e, i) => [e, { title: `Sample S${season} episode ${i + 1}`, episodeNumber: i + 1, synopsis: 'Sample synopsis of an episode.', duration: 2760, images: { covershot: pic(color(i + season * 3)) } }])) },
    action: { btf: Object.fromEntries(eps.map((e, i) => [e, { primaryActions: [play(`/detail/S${season}E${i + 1}?autoplay=1`, 'Play', { at: i ? 0 : 600, run: 2760 })] }])) },
    containers: { [id]: [{ containerType: 'StandardCarousel', title: 'Customers also watched', entities: [entity('M1', 'Sample film', 6), entity('T9x1', 'Sample related', 7)] }] } } },
  sitewide: sitewide(true) };
}
const film = () => ({ atf: { state: { pageTitleId: 'amzn1.dv.gti.M1',
  detail: { headerDetail: { 'amzn1.dv.gti.M1': { title: 'Sample film', titleType: 'movie', releaseYear: 2021, runtime: '1 h 35 min', synopsis: 'Sample synopsis of the film.', ratingBadge: { displayText: '13+' }, images: { heroshot: pic('#642', 1280, 720) } } } },
  action: { atf: { 'amzn1.dv.gti.M1': { messages: { entitlementType: 'Unentitled', focusMessage: { dvMessage: { string: 'Sample: rent or buy' } } },
    primaryActions: [{ actionType: 'EXPAND_CARD_OPTION', payload: { expandingCard: { actions: [] } }, presentation: { primaryLabel: 'Rent' } }], secondaryActions: [play('/detail/M1?autoplay=trailer', 'Watch trailer', { trailer: true })] } } },
  imdb: { 'amzn1.dv.gti.M1': { scoreFormatted: '7.1' } } } }, btf: { state: {} }, sitewide: sitewide(true) });
const found = () => ({ containers: [{ containerType: 'Grid', title: 'Top results', entities: [entity('S1', 'Sample series', 5), entity('M1', 'Sample film', 6), ...[0, 1, 2].map(i => entity(`F${i}`, `Sample found ${i}`, 20 + i))] },
  { containerType: 'StandardCarousel', title: 'Similar', entities: [entity('S1', 'Sample series', 5), entity('F9', 'Sample found 9', 29)] }], sitewide: sitewide(true) });
const offers = () => ({ containers: [row('Sample offer row', 8, 4)], sitewide: sitewide(false) });

// A stand-in for Prime's player as its real page has it (seen signed out with a trailer, 2026-12-21): it opens over the title page, its buttons
// carry ids and are only there for 3 s after a Tab, sound and subtitles are lists in its settings menu, Escape closes a level, the arrows jump 10 s.
// Its words are Chinese here: nothing may be found by English ones. The radios of its lists carry the track as on the real player: the language
// first, then Subtitle or Sdh (captions for the deaf, marked CC), dialog or descriptive (audio description).
const PLAYER = `<script>(() => { const p = document.createElement('div'); p.id = 'dv-web-player'; document.body.append(p);
  const WAV = () => { const rate = 4000, n = rate * 120, b = new ArrayBuffer(44 + n), d = new DataView(b), s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); d.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, rate, true); d.setUint32(28, rate, true);
    d.setUint16(32, 1, true); d.setUint16(34, 8, true); s(36, 'data'); d.setUint32(40, n, true); new Uint8Array(b, 44).fill(128); return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); };
  const S = window.__p = { toggles: 0, seeks: [], skips: 0, next: 0, hidden: 0, ep: +(location.pathname.match(/S\\dE(\\d)/)?.[1] ?? 0), subtitles: new URLSearchParams(location.search).get('subs') ?? 'off', audio: 'en-us_dialog_0' };
  const LISTS = { subtitles: [['off', '关闭'], ['en-gb_Sdh_Dialog_0', 'English', 'CC'], ['en-us_Subtitle_Dialog_1', 'English'], ['ja-jp_Sdh_Dialog_2', '日本語', 'CC'], ['zh-hant_Subtitle_Dialog_3', '中文（繁體）'], ['zh-hans_Subtitle_Dialog_4', '中文（简体）']],
    audio: [['en-us_dialog_0', 'English', '', '可用对白增强'], ['de-de_descriptive_1', 'Deutsch', 'AD'], ['de-de_dialog_2', 'Deutsch'], ['cmn-hans_dialog_3', '普通话']] }, NAMES = { subtitles: 'subtitle', audio: 'Audio' };
  let menu = '', until = 0, v;
  const draw = () => { const c = p.querySelector('.chrome'); if (!c) return;
    c.innerHTML = !menu && Date.now() > until ? '' : '<div class="atvwebplayersdk-title-text">示例</div><span class="atvwebplayersdk-episode-info">' + (S.ep ? '第 1 季，第 ' + S.ep + ' 集 Sample S1 episode ' + S.ep : '') + '</span>'
      + '<button id="atvwebplayersdk-close-player-button" aria-label="关闭播放器"></button><button aria-label="画中画"></button><button id="atvwebplayersdk-settings-button" aria-label="设置"></button>'
      + (S.ep && S.ep < 3 ? '<button id="atvwebplayersdk-next-episode-button" aria-label="下一集"></button>' : '')
      + (menu === 'settings' ? '<div id="atvwebplayersdk-settings-menu"><button id="atvwebplayersdk-subtitles-button">字幕</button><button id="atvwebplayersdk-audio-button">音频</button></div>'
        : menu ? '<div id="atvwebplayersdk-' + menu + '-menu"><fieldset>' + LISTS[menu].map(([value, name, mark, more]) => '<label><input type="radio" name="' + NAMES[menu] + '" value="' + value + '"' + (S[menu] === value ? ' checked' : '')
          + '><div><img alt=""></div><div><div>' + name + (mark ? '<div><div>' + mark + '</div></div>' : '') + '</div>' + (more ? '<div>' + more + '</div>' : '') + '</div></label>').join('') + '</fieldset></div>' : ''); };
  const wake = () => { until = Date.now() + 3000; draw(); setTimeout(draw, 3050); };
  const close = () => { p.className = ''; p.style.cssText = 'height:0'; v.pause(); };
  setTimeout(() => { p.className = 'dv-player-fullscreen'; p.style.cssText = 'position:fixed;inset:0;background:#123';
    p.innerHTML = '<div class="atvwebplayersdk-video-surface"><video></video></div><div class="atvwebplayersdk-player-container"><p><span><span class="atvwebplayersdk-captions-text">Sample subtitle</span></span></p><div class="atvwebplayersdk-toast-wrapper">+10</div><div class="chrome"></div></div>';
    v = p.querySelector('video'); Object.defineProperty(v, 'videoWidth', { get: () => 854 }); Object.defineProperty(v, 'videoHeight', { get: () => 480 });
    v.src = WAV(); v.addEventListener('loadedmetadata', () => { v.currentTime = 30; v.play(); wake(); }, { once: true }); }, 1000);
  p.addEventListener('click', e => { const id = e.target.closest('button')?.id.slice(16, -7);
    if (id === 'settings') menu = menu ? '' : 'settings'; else if (id === 'subtitles' || id === 'audio') menu = id; else if (id === 'close-player') return close();
    else if (id === 'next-episode') { S.next++; S.ep++; v.src = WAV(); v.play(); } else return;
    wake(); });
  p.addEventListener('change', e => { S[e.target.name === 'Audio' ? 'audio' : 'subtitles'] = e.target.value; draw(); });
  p.addEventListener('keyup', e => { if (e.key === ' ') { S.toggles++; v.paused ? v.play() : v.pause(); } });
  p.addEventListener('keydown', e => { if (/Arrow(Left|Right)/.test(e.key)) { S.seeks.push(e.key); v.currentTime += e.key === 'ArrowLeft' ? -10 : 10; } if (e.key === 'Tab') wake();
    if (e.key === 'Escape') { if (menu) { menu = menu === 'settings' ? '' : 'settings'; wake(); } else close(); } });
})();</script>`;
const html = (body, signedIn, extra = '') => `<!doctype html><html><head></head><body><div id="pv-root">Prime Video's own page</div><video src="" autoplay></video>
<script id="dv-web-global-store-data" type="application/json">${JSON.stringify({ RequestContext: { customerID: signedIn ? 'SAMPLE' : null } })}</script>
<script id="dv-web-page-hydration-data" type="application/json">${JSON.stringify({ init: { preparations: { body } } }).replace(/</g, '\\u003c')}</script>${extra}</body></html>`;
const asked = [], posted = [];
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), json = u.searchParams.has('dvWebAppClientVersion');
  asked.push(u.pathname + (json ? ' json' : ''));
  if (q.method === 'POST') { let b = ''; q.on('data', d => b += d); q.on('end', () => { posted.push(b); r.writeHead(302, { location: '/storefront' }).end(); }); return; }
  if (u.pathname.startsWith('/ap/')) { r.setHeader('content-type', 'text/html'); return r.end('<!doctype html><title>Amazon sign-in, sample</title><input type="checkbox" name="rememberMe">'); }
  const id = u.pathname.split('/')[2] ?? '';
  const body = u.pathname === '/storefront' ? u.searchParams.has('startIndex') ? more() : home() : /^\/(movie|tv)$/.test(u.pathname) ? { containers: [row(`Sample ${u.pathname.slice(1)} row`, 6)], sitewide: sitewide(true) }
    : u.pathname === '/search' ? found() : u.pathname.startsWith('/offers/') ? offers() : /^S\dE\d$/.test(id) ? series(+id[1]) : /^S\d$/.test(id) ? series(+id[1]) : id === 'M1' || id.startsWith('T') || id.startsWith('H') || id.startsWith('F') ? film() : null;
  if (!body) { r.setHeader('content-type', 'text/html'); return r.end(`<!doctype html><title>${u.pathname}</title>`); }
  if (json) { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ head: {}, body, globalStore: {}, config: {} })); }
  r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(html(body, !u.pathname.startsWith('/offers/'), u.searchParams.has('autoplay') ? PLAYER : ''));
}).listen(8770);

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9390', `--user-data-dir=${PROFILE}`, '--window-size=1920,1080', '--no-first-run', '--autoplay-policy=no-user-gesture-required',
  '--no-proxy-server', '--host-resolver-rules=MAP www.amazon.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: 'ignore' });
let ws, n = 0; const w = new Map();
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
const CODES = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const key = async (k, times = 1, gap = .25) => { for (let i = 0; i < times; i++) { for (const type of ['rawKeyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODES[k], ...k === 'Enter' && type === 'rawKeyDown' ? { text: '\r' } : {} }); await sleep(gap); } };
const go = async (path, wait = 2) => { await cmd('Page.navigate', { url: `http://127.0.0.1:8770${path}` }); await sleep(wait); };
const shot = async name => { if (!prefix) return; const { data } = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); fs.writeFileSync(`${prefix}-${name}.jpg`, Buffer.from(data, 'base64')); };
const state = async () => JSON.parse(await js(`JSON.stringify({ path: location.pathname + location.search, on: document.documentElement.hasAttribute('homecore'), view: document.querySelector('#view > *')?.id || document.querySelector('#view > *')?.className,
  focus: document.querySelector('#homecore .on')?.textContent?.trim().slice(0, 40), peek: document.querySelector('#peek h1')?.textContent, rows: document.querySelectorAll('#shelf > section').length, deep: document.querySelector('#homecore').classList.contains('deep'),
  still: [...document.querySelectorAll('video')].filter(v => !v.closest('#dv-web-player')).every(v => v.muted && v.paused) })`));
const heard = async (name, keep) => { const all = JSON.parse(await js(`sessionStorage.told ?? '[]'`)); if (!keep) await js(`sessionStorage.removeItem('told')`); return all.filter(([n]) => n === name).map(([, d]) => d); };      // what HomeCore heard since the last look
const say = (name, detail) => js(`dispatchEvent(new CustomEvent('homecore-${name}', { detail: ${JSON.stringify(JSON.stringify(detail))} }))`);
const family = prefs => js(`sessionStorage.prefs = ${JSON.stringify(JSON.stringify({ audio: '', subtitles: '', skip_intro: false, sounds: true, shelf: [], over: false, ...prefs }))}`);
const WELL = '{"app":"Prime Video","ok":true,"signed_in":true,"reason":""}', OUT = '{"app":"Prime Video","ok":true,"signed_in":false,"reason":"Not signed in"}';
const results = [];
const check = (what, ok, got) => { results.push(!!ok); console.log(ok ? 'PASS' : 'FAIL', what, ok ? '' : JSON.stringify(got)); };
try {
  for (let i = 0; i < 30 && !ws; i++) { try { const t = (await (await fetch('http://127.0.0.1:9390/json/list')).json()).find(t => t.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); } catch { ws = undefined; await sleep(.5); } }
  ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m); };
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  const css = ['music.css', 'appletv.css', 'primevideo.css', 'player.css'].map(f => fs.readFileSync(EXT + f, 'utf8')).join('\n');
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const go = () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.documentElement.append(s);
    addEventListener('homecore-home', () => sessionStorage.home = +(sessionStorage.home ?? 0) + 1);
    for (const n of ['watch', 'pin', 'sleep', 'health']) addEventListener('homecore-' + n, e => { sessionStorage.told = JSON.stringify([...JSON.parse(sessionStorage.told ?? '[]'), [n, JSON.parse(e.detail)]]); });
    if (sessionStorage.prefs) document.documentElement.dataset.homecorePrefs = sessionStorage.prefs; ${fs.readFileSync(EXT + 'primevideo.js', 'utf8')} };
    document.documentElement ? go() : new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); go(); if (document.readyState !== 'loading') dispatchEvent(new Event('DOMContentLoaded')); } }).observe(document, { childList: true }); })();` });      // a page of a few bytes is read before this runs (the extension itself runs first): it gets its event again

  await go('/storefront'); let s = await state(); await shot('who');
  check('who is watching: the three profiles, the active one chosen', s.on && s.view === 'who' && s.focus === 'Sample Dad', s);
  let health = JSON.stringify(await heard('health'));
  check('HomeCore hears once that the first page is drawn and somebody is signed in', health === `[${WELL}]`, health);
  await key('ArrowRight'); await key('Enter'); await sleep(2); s = await state();
  check("another profile is chosen the way Prime's menu does it", posted[0] === 'profileId=p2&ref_=sample' && s.view === 'shelf', { posted, s });
  check('then Home: billboard, Continue watching first, rows', s.view === 'shelf' && s.rows === 5 && s.focus === 'More details' && !s.deep, s); await shot('home');
  check("Prime's trailer behind the screen is silent and still", s.still, s);
  const bill = () => js(`document.querySelector('.hero h1').textContent`);
  const b1 = await bill(); await key('ArrowRight');
  check('right shows the next title of the billboard', b1 === 'Sample billboard 1' && await bill() === 'Sample billboard 2', [b1, await bill()]);
  await key('ArrowDown'); s = await state(); await shot('row');
  check('down: Continue watching, with progress, its title above', s.focus === 'Sample series' && s.peek === 'Sample series' && s.deep && await js(`!!document.querySelector('.card.on b')`), s);
  await key('ArrowRight'); await key('ArrowDown'); s = await state();
  check('down again: the next row, its first card', s.focus === 'Sample title 1.0', s);
  await key('ArrowDown', 3); await sleep(.6); s = await state();
  check("more rows come from Prime's next page", s.rows === 7, s);
  await key('ArrowUp', 5); s = await state();
  check('up to the billboard', s.focus === 'More details' && !s.deep, s);
  await key('ArrowUp'); await key('ArrowRight'); s = await state();
  check('up again: Home, Movies, TV shows, Search; right moves along', s.focus === 'Movies' && await js(`[...document.querySelectorAll('header nav button')].map(b => b.textContent).join()`) === 'Home,Movies,TV shows,Search', s);
  await sleep(1); s = await state();
  check("Movies opens by itself from Prime's JSON when the selection rests on it, and the selection stays on the line", s.rows === 1 && s.focus === 'Movies' && asked.includes('/movie json'), { s, asked });
  await key('Enter'); s = await state();
  check('OK on the open tab goes down into its rows', s.rows === 1 && s.focus === 'Sample title 6.0', s);
  await key('Escape'); await key('Escape'); s = await state();
  check('Back: the line at the top, then Home', s.rows >= 5 && s.focus === 'Home', s);

  await key('ArrowDown'); await key('ArrowDown'); s = await state();
  check('each row keeps its place', s.focus === 'Sample film', s);
  await key('ArrowLeft'); await key('Enter'); await sleep(1); s = await state(); await shot('series');
  const page = () => js(`JSON.stringify({ name: document.querySelector('#title .info h1').textContent, meta: document.querySelector('#title .meta').textContent, status: document.querySelector('#title .status').textContent,
    buttons: [...document.querySelectorAll('.acts button')].map(b => b.textContent), seasons: [...document.querySelectorAll('.seasons button')].map(b => b.textContent), episodes: [...document.querySelectorAll('.ep span')].map(b => b.textContent),
    left: document.querySelector('.ep small')?.textContent, related: document.querySelector('#title section:not(.acts):not(.seasons):not(.episodes):not(.cast) h2')?.textContent, cast: [...document.querySelectorAll('.cast button')].map(b => b.textContent) })`);
  let t = JSON.parse(await page());
  check('a series: its name, season, rating, Prime\'s words', s.view === 'title' && t.name === 'Sample series' && /Season 1.*2023.*16\+.*3 episodes/.test(t.meta) && t.status === 'Sample: included with Prime', t);
  check('Resume with the time left, Play from beginning, Trailer', t.buttons.join('|') === 'Resume36 min left|Play from beginning|Trailer' && s.focus.startsWith('Resume'), t);
  check('seasons in order, episodes with length and progress, related, cast', t.seasons.join() === 'Season 1,Season 2' && t.episodes.length === 3 && t.episodes[0] === '1. Sample S1 episode 1' && t.left === '46 min · 36 min left' && t.related === 'Customers also watched' && t.cast.length === 2, t);
  await key('ArrowDown'); await key('ArrowRight'); await key('Enter'); await sleep(1); t = JSON.parse(await page());
  check('another season: its episodes in place', t.episodes[0] === '1. Sample S2 episode 1', t);
  await key('ArrowDown'); await key('ArrowRight'); s = await state(); await shot('episodes');
  check('down: the episodes, the series name above them', s.focus.startsWith('2. Sample S2 episode 2') && s.peek === 'Sample series', s);
  await key('ArrowDown'); s = await state();
  check('down: Customers also watched, the chosen title above', s.focus === 'Sample film' && s.peek === 'Sample film', s);
  await key('ArrowDown'); await key('Enter'); await sleep(1); s = await state();
  check('cast: OK searches for the actor', s.view === 'search' && await js(`document.querySelector('#field b').textContent`) === 'Sample Actor One' && await js(`document.querySelectorAll('#grid button').length`) === 6, s);
  await key('Escape'); s = await state();
  check('Back returns to the series, same place', s.view === 'title' && s.focus === 'Sample Actor One', s);
  await key('Escape'); s = await state();
  check('Back again: Home, same card', s.view === 'shelf' && s.focus === 'Sample series', s);

  await key('ArrowUp', 2); await key('ArrowRight', 3, .1); await sleep(1); s = await state(); await shot('search-empty');
  check('Search opens by itself too: letters and the microphone; a tab that was only passed is not asked for', s.view === 'search' && s.focus === 'A' && !asked.includes('/tv json'), { s, asked });
  await key('Enter'); await sleep(1); s = await state(); await shot('search');
  check("one letter: Prime's results, each title once", await js(`document.querySelectorAll('#grid button').length`) === 6, s);
  await key('ArrowRight', 6); s = await state();
  check('right from the letters goes to the results', s.focus === 'Sample series', s);
  await key('ArrowRight'); await key('Enter'); await sleep(1); s = await state(); t = JSON.parse(await page()); await shot('film');
  check('a film not in the plan says so, and offers only its trailer', s.view === 'title' && t.status === 'Not in your plan · Sample: rent or buy' && t.buttons.join() === 'Trailer' && /2021.*13\+.*1 h 35 min.*IMDb 7.1/.test(t.meta), t);
  await key('Escape'); await key('Escape'); await sleep(.8); s = await state();
  check('Back: the results, then Home, on its own tab: Search does not open again', s.view === 'shelf' && s.focus === 'Home', s);
  await js(`dispatchEvent(new CustomEvent('homecore-talk', { detail: JSON.stringify({ start: true }) }))`); await sleep(.3);
  await js(`dispatchEvent(new CustomEvent('homecore-talk', { detail: JSON.stringify({ text: 'sample' }) }))`); await sleep(1); s = await state();
  check('the microphone opens search and finds what was said', s.view === 'search' && s.focus === 'Sample series', s);
  const field = () => js(`document.querySelector('#field b').textContent`);
  await say('typed', { text: 'sample film', enter: true }); await sleep(1); s = await state();
  check('words from a phone are searched like spoken ones', s.view === 'search' && await field() === 'sample film' && s.focus === 'Sample series', [s, await field()]);
  await key('Escape'); await key('Escape'); s = await state();
  check('Back at Home goes to HomeCore', await js('sessionStorage.home') === '1', s);
  await say('typed', { text: 'sample' }); await sleep(1); s = await state();
  check('they open search when it is not open', s.view === 'search' && await field() === 'sample' && s.focus === 'Sample series', [s, await field()]);

  await go('/detail/S1'); s = await state();
  check('a title page opened by itself', s.view === 'title', s);
  await key('Escape'); await sleep(1); s = await state();
  check('Back from it goes to Home', s.view === 'shelf' && s.rows === 5, s);

  // The player: our bar over Prime's own
  const bar = () => js(`[...document.querySelectorAll('#homecore-player .controls button')].map(b => b.textContent + (b.className ? '*' : '')).join()`);
  const lines = () => js(`[...document.querySelectorAll('#homecore-player .choices button')].map(b => b.textContent + (b.classList.contains('sel') ? '✓' : '')).join()`);
  const told = () => js(`[...document.querySelectorAll('#homecore-player h1, #homecore-player .sub')].map(e => e.textContent).join(' | ')`);
  const film = x => js(`(v => ${x})(document.querySelector('#dv-web-player video'))`), prime = async () => JSON.parse(await js('JSON.stringify(__p)'));
  await go('/detail/S1E1?autoplay=1&t=600', 3); s = await state(); await shot('player');
  check("Play: Prime's player shows, our screen steps aside", !s.on && await film('!v.paused'), s);
  let time = await js(`document.querySelector('#homecore-player .info.shown .time')?.textContent`);
  check('the film starts under its name, its episode and the time with the received resolution', /^0:3\d of 2:00 · 480p$/.test(time) && await told() === 'Sample series | Season 1 · Episode 1 · Sample S1 episode 1', [time, await told()]);
  const tab = `document.getElementById('dv-web-player').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))`, SKIP = `'<button aria-label="跳过片头" onclick="__p.skips++; this.remove()">跳过片头</button>'`;
  for (let i = 0; i < 30 && await js(`document.querySelector('#homecore-player .info').classList.contains('shown')`); i++) { await js(tab); await sleep(.25); }
  check("after a few seconds they hide by themselves; Prime's own buttons, still there, stay unseen", await js(`getComputedStyle(document.getElementById('atvwebplayersdk-settings-button')).opacity`) === '0', '');
  await sleep(3.6);
  check("when those are gone, nothing of ours is left on Prime's player", !await js(`document.querySelector('#homecore-player .info').classList.contains('shown') || document.getElementById('dv-web-player').hasAttribute('homecore-quiet')`), '');
  await js(`document.querySelector('.atvwebplayersdk-player-container').insertAdjacentHTML('beforeend', ${SKIP})`);
  await key('Enter'); let p = await prime();
  check("OK presses Prime's Skip intro when it shows, in any language", p.skips === 1 && await film('!v.paused'), p);
  await key('Enter'); await key('ArrowRight'); await key('ArrowLeft'); await sleep(.4); p = await prime();
  check("OK pauses the film itself, left and right jump 10 s with Prime's own keys", await film('v.paused') && p.toggles === 0 && p.seeks.join() === 'ArrowRight,ArrowLeft', p);
  time = await js(`document.querySelector('#homecore-player .info.shown .time')?.textContent`);
  check('the time line says paused', /^0:\d\d of 2:00, paused · 480p$/.test(time), time);
  await js(`document.querySelector('.atvwebplayersdk-player-container').insertAdjacentHTML('beforeend', ${SKIP})`);
  const seen = await js(`document.querySelector('.atvwebplayersdk-player-container > button').checkVisibility({ opacityProperty: true })`); await key('Enter'); p = await prime();
  check('Skip intro also shows and works while our lines are on the screen', seen && p.skips === 2 && await film('v.paused'), [seen, p]);
  await key('ArrowUp'); await sleep(.3); await shot('bar');
  check('up: the bar, Play first while paused', await bar() === 'Play*,Back 10 s,Forward 10 s,Start over,Next episode,Episodes,Audio,Subtitles,More', await bar());
  const quiet = await js(`(${tab},
    ['#atvwebplayersdk-settings-button', '.atvwebplayersdk-toast-wrapper', '.atvwebplayersdk-captions-text'].map(s => getComputedStyle(document.querySelector(s)).opacity).join())`);
  check("while our bar shows, Prime's own buttons and its sign for a jump do not, its subtitles do", quiet === '0,0,1', quiet);
  await key('Enter'); await sleep(.6);
  check('Play in the bar: it plays, the button says Pause', (await bar()).startsWith('Pause*') && await film('!v.paused'), await bar());
  await key('ArrowRight'); await key('Enter'); await key('ArrowRight'); await key('Enter'); await sleep(.5); p = await prime();
  check('Back 10 s and Forward 10 s in the bar', p.seeks.join() === 'ArrowRight,ArrowLeft,ArrowLeft,ArrowRight', p.seeks);
  await key('ArrowRight'); await key('Enter'); await sleep(.5);
  check('Start over: from the beginning', await film('v.currentTime') < 3, await film('v.currentTime'));
  await key('ArrowRight', 5); await sleep(.3);
  const fits = await js(`(() => { const b = document.querySelector('#homecore-player .controls .on').getBoundingClientRect(); return b.right <= innerWidth * (1 - 96 / 1920) + 1 && b.left >= 0 ? b.right > 0 && document.querySelector('#homecore-player .controls .on').textContent : 'outside ' + Math.round(b.left) + '-' + Math.round(b.right) + ' of ' + innerWidth; })()`);
  check('the last button, More, stays on the screen, inside the safe area', fits === 'More', fits);
  await key('Enter'); await sleep(.3); const inMore = await lines(); await key('Enter'); await sleep(.3); const rates = await lines(); await key('ArrowDown'); await key('Enter'); await sleep(.3);
  check('More: Speed, Sleep timer, Put on the shelf', inMore === 'Speed,Sleep timer,Put on the shelf', inMore);
  check('Speed: 0.75×, Normal, 1.25×, 1.5×, and the film runs at the one chosen', rates === '0.75×,Normal✓,1.25×,1.5×' && await film('v.playbackRate') === 1.25 && !await lines(), [rates, await film('v.playbackRate'), await lines()]);
  await key('ArrowLeft'); await key('Enter'); await sleep(.3); await shot('subtitles');
  let subs = await lines();
  check("Subtitles: Off and Prime's own list in our bar, the one in use ticked", subs === 'Off✓,English CC,English,日本語 CC,中文（繁體）,中文（简体）', subs);
  await key('ArrowDown'); await key('Enter'); await sleep(1); p = await prime();
  check("a choice presses Prime's own line, its menu closes again, the film goes on", p.subtitles === 'en-gb_Sdh_Dialog_0' && !await lines() && await js(`document.getElementById('dv-web-player').className + !!document.querySelector('#dv-web-player [id$=-menu]')`) === 'dv-player-fullscreenfalse', p);
  await key('Enter'); await sleep(.3); subs = await lines(); await key('ArrowUp'); await key('Enter'); await sleep(1); p = await prime();
  check('Off switches the subtitles off', subs === 'Off,English CC✓,English,日本語 CC,中文（繁體）,中文（简体）' && p.subtitles === 'off', [subs, p]);
  await key('ArrowLeft'); await key('Enter'); await sleep(.3); await shot('audio');
  const sound = await lines(); await key('ArrowDown'); await key('Enter'); await sleep(1); p = await prime();
  check("Audio: Prime's list without its remarks, the one in use ticked, the arrows choose", sound === 'English✓,Deutsch AD,Deutsch,普通话' && p.audio === 'de-de_descriptive_1', [sound, p]);
  await key('ArrowLeft'); await key('Enter'); await sleep(.3); await shot('strip');
  const strip = await js(`[...document.querySelectorAll('#homecore-player .strip button')].map(b => b.querySelector('b').textContent + (b.className ? '*' : '')).join()`);
  check('Episodes: the season, the one playing chosen', strip === 'Sample S1 episode 1*,Sample S1 episode 2,Sample S1 episode 3', strip);
  await key('ArrowRight'); await key('Enter'); await sleep(3.5); s = await state();
  check('OK plays the chosen episode', s.path.startsWith('/detail/S1E2?autoplay=1') && !s.on && await told() === 'Sample series | Season 1 · Episode 2 · Sample S1 episode 2', [s, await told()]);
  await key('ArrowUp'); await key('ArrowRight', 4); await key('Enter'); await sleep(2); p = await prime();
  check("Next episode: Prime's own button, the same player goes on with the episode it names", p.next === 1 && (await state()).path === s.path && await told() === 'Sample series | Season 1 · Episode 3 · Sample S1 episode 3', [p, await told()]);
  await key('ArrowUp'); await sleep(1);
  check('the last episode: no Next episode', await bar() === 'Pause*,Back 10 s,Forward 10 s,Start over,Episodes,Audio,Subtitles,More', await bar());
  await key('Escape'); await key('Escape'); await sleep(1); s = await state(); await shot('after');
  check('Back closes the bar, then the player: the title page again', s.on && s.view === 'title' && s.path.startsWith('/detail/S1E2') && !await js(`!!document.getElementById('homecore-player')`), s);
  await heard('watch'); await go('/detail/M1?autoplay=trailer', 3); await key('ArrowUp'); await sleep(.3);
  check('a film: no episode buttons', await bar() === 'Pause*,Back 10 s,Forward 10 s,Start over,Audio,Subtitles,More' && await told() === 'Sample film | ', [await bar(), await told()]);
  let news = await heard('watch');
  check('a trailer is not reported as watching the film', !news.length, news);

  // From HomeCore: the address of a report with #homecore-watch plays at once. What plays goes to HomeCore.
  const URL1 = 'https://www.primevideo.com/detail/S1', PIC1 = 'https://m.media-amazon.com/images/S/sample/cover1._UR960,540_.jpg', PLAYS = '/detail/S1E1?autoplay=1&t=600';
  const homes = async () => +(await js('sessionStorage.home') ?? 0), timeLine = () => js(`document.querySelector('#homecore-player .time').textContent`);
  await js(`sessionStorage.removeItem('homecoreWho')`); await heard('health');
  await go('/detail/S1#homecore-watch', 5); s = await state(); health = JSON.stringify(await heard('health', true));
  check('#homecore-watch: the title plays at once where Prime left it, without a key and without asking who is watching', s.path === PLAYS && !s.on && await film('!v.paused') && health === `[${WELL},${WELL}]`, [s, health]);
  news = await heard('watch', true);
  check('HomeCore hears what plays: the series, its season and episode, a wide picture, the address of the series, the place in seconds',
    news.length === 1 && JSON.stringify({ ...news[0], position_s: 0 }) === JSON.stringify({ app: 'Prime Video', title: 'Sample series', detail: 'Season 1, episode 1', picture: PIC1, url: URL1, position_s: 0, duration_s: 120, playing: true })
    && news[0].position_s >= 30 && news[0].position_s < 40, news);
  for (let i = 0; i < 40 && (await heard('watch', true)).length < 2; i++) await sleep(.5);
  news = await heard('watch');
  check('and again every 15 seconds while it plays', news.length === 2 && news[1].playing && Math.abs(news[1].position_s - news[0].position_s - 15) <= 2, news);
  await key('Enter'); await sleep(.6); news = await heard('watch');
  check('once when it pauses', news.length === 1 && news[0].playing === false && await film('v.paused'), news);
  await key('Enter'); await sleep(.6); let was = await homes(); await key('Escape'); await sleep(.5); s = await state(); news = await heard('watch');
  check("Back in a player that HomeCore started goes to HomeCore, paused and reported, not to Prime's page", await homes() === was + 1 && !s.on && s.path === PLAYS && await film('v.paused') && news.length === 1 && news[0].playing === false, [s, news, was, await homes()]);

  // More: the sleep timer and the shelf
  await key('Enter'); await key('ArrowUp'); await key('ArrowRight', 8); await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.3);
  const timers = await lines(); await key('Escape'); const up1 = await lines(); await key('Escape'); const up2 = await lines();
  check('Sleep timer: Off, When this ends, the minutes. Back steps out one list at a time, the bar stays', timers === 'Off,When this ends,15 minutes,30 minutes,45 minutes,60 minutes,90 minutes' && up1 === 'Speed,Sleep timer,Put on the shelf' && !up2 && (await bar()).endsWith('More*'), [timers, up1, up2, await bar()]);
  await heard('sleep'); await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('ArrowDown', 3); await key('Enter'); await sleep(.3);
  let sleeps = JSON.stringify(await heard('sleep')); await shot('sleep');
  check('30 minutes: HomeCore gets the minutes, the time line says what happens, the lists close', sleeps === '[{"minutes":30}]' && await timeLine() === 'The TV turns off in 30 minutes' && !await lines(), [sleeps, await timeLine()]);
  await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('Enter'); await sleep(.3); sleeps = JSON.stringify(await heard('sleep'));
  check('Off: 0 minutes', sleeps === '[{"minutes":0}]' && await timeLine() === 'Sleep timer off', [sleeps, await timeLine()]);
  await key('Enter'); await key('ArrowDown', 2); await key('Enter'); await sleep(.3); let pins = await heard('pin');
  check('Put on the shelf: HomeCore gets the title, its picture and its address, the time line says it', JSON.stringify(pins) === JSON.stringify([{ app: 'Prime Video', title: 'Sample series', picture: PIC1, url: URL1 }]) && await timeLine() === 'Put on the shelf', [pins, await timeLine()]);
  await say('prefs', { audio: '', subtitles: '', skip_intro: false, sounds: true, shelf: [URL1], over: false });
  await key('Enter'); await sleep(.3); const onShelf = await lines(); await key('ArrowDown', 2); await key('Enter'); await sleep(.3); pins = await heard('pin');
  check('when HomeCore says it is on the shelf, the line takes it off', onShelf === 'Speed,Sleep timer,Take off the shelf' && pins.length === 1 && pins[0].url === URL1 && await timeLine() === 'Taken off the shelf', [onShelf, pins, await timeLine()]);
  const into = html => js(`document.querySelector('.atvwebplayersdk-player-container').insertAdjacentHTML('beforeend', ${html})`), out = () => js(`document.querySelectorAll('.atvwebplayersdk-player-container > .sample').forEach(e => e.remove())`);
  const CARD = hide => `'<div class="sample"><button class="atvwebplayersdk-nextupcard-button" onclick="__p.next++">下一集</button>${hide ? '<button class="atvwebplayersdk-nextupcardhide-button" onclick="__p.hidden++; this.parentNode.remove()">隐藏</button>' : ''}</div>'`;
  const atEnd = async () => { await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.3); };      // More, Sleep timer, When this ends
  await atEnd(); await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.3); const ticked = await lines(); await key('Escape', 3); await sleep(.3);
  await heard('sleep'); await into(CARD(true)); await sleep(1.2); p = await prime(); sleeps = JSON.stringify(await heard('sleep'));
  check("When this ends: ticked in the list. Prime's Next up card is put away, not pressed, and the film goes on", ticked === 'Off,When this ends✓,15 minutes,30 minutes,45 minutes,60 minutes,90 minutes' && p.hidden === 1 && p.next === 0 && await film('!v.paused') && sleeps === '[]', [ticked, p, sleeps]);
  await heard('watch'); await film('v.currentTime = 119.6'); await sleep(1.5); p = await prime(); news = await heard('watch', true); sleeps = JSON.stringify(await heard('sleep'));
  check('at its end nothing follows, the end is reported and HomeCore turns the TV off after a minute', sleeps === '[{"minutes":1}]' && p.next === 0 && news.at(-1)?.playing === false && await film('v.paused || v.ended'), [sleeps, p, news]);
  await film('(v.currentTime = 40, v.play())'); await sleep(.6); await key('ArrowUp'); await key('ArrowRight', 8); await atEnd(); await key('Escape'); await sleep(.3);
  await into(CARD(false)); await sleep(1.2); p = await prime(); sleeps = JSON.stringify(await heard('sleep'));
  check('a Next up card that cannot be put away counts as the end: paused there, never pressed', sleeps === '[{"minutes":1}]' && p.next === 0 && await film('v.paused'), [sleeps, p]);
  await out();

  await go('/detail/M1#homecore-watch'); s = await state(); t = JSON.parse(await page());
  check('#homecore-watch on a title that cannot play: its page says why', s.view === 'title' && s.path === '/detail/M1' && t.status === 'Not in your plan · Sample: rent or buy', [s, t]);
  was = await homes(); await go('/detail/X9#homecore-watch'); s = await state(); const gone = await js(`document.querySelector('#view .message')?.textContent`); await key('Escape');
  check('#homecore-watch on a title that is gone: one sentence, Back goes to HomeCore', s.on && gone === 'Prime Video did not show this title. Press Back.' && await homes() === was + 1, [s, gone]);

  // From HomeCore: search with words
  const WAV = 'data:audio/wav;base64,' + (() => { const n = 4000, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(4000, 24); b.writeUInt32LE(4000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b.toString('base64'); })();
  const preview = `(async () => { const a = document.body.appendChild(new Audio('${WAV}')); a.loop = true; await a.play().catch(() => { }); await new Promise(r => setTimeout(r, 300)); return a.paused; })()`;      // a sound of the page that starts by itself
  await heard('health'); await go('/storefront#homecore-search=sample%20film'); s = await state(); health = JSON.stringify(await heard('health'));
  check('#homecore-search: search opens with the words and what Prime finds, without asking who is watching', s.view === 'search' && await field() === 'sample film' && s.focus === 'Sample series' && health === `[${WELL}]`, [s, await field(), health]);
  const plays = await js(preview);

  // The family's choices: languages by the code of Prime's lines, and Skip intro by itself
  const chosen = async () => { const p = await prime(); return `${p.audio} ${p.subtitles}`; };
  await family({ audio: 'de', subtitles: 'en', skip_intro: true }); await go('/detail/S2E1?autoplay=1', 5);
  check("the family's languages are chosen when a title starts, by the code Prime's lines carry: the plain track, not audio description, not captions for the deaf",
    await chosen() === 'de-de_dialog_2 en-us_Subtitle_Dialog_1' && await film('!v.paused') && !await js(`!!document.querySelector('#dv-web-player [id$=-menu]')`), await chosen());
  const SKIPEL = `'<button class="sample atvwebplayersdk-skipelement-button" onclick="__p.skips++; this.remove()">跳过片头</button>'`;
  await into(SKIPEL); await into(CARD(false));
  for (let i = 0; i < 24 && !(await prime()).skips; i++) await sleep(.25);
  await sleep(.8); p = await prime();
  check("Skip intro: Prime's own Skip is pressed by itself when it shows, its Next up never", p.skips === 1 && p.next === 0, p);
  await out(); await say('prefs', { audio: 'de', subtitles: 'en', skip_intro: false, sounds: true, shelf: [], over: false }); await into(SKIPEL); await sleep(1.2); p = await prime();
  check('without that choice nothing is pressed by itself', p.skips === 1 && await js(`!!document.querySelector('.atvwebplayersdk-skipelement-button')`), p);
  await go('/detail/S2E2?autoplay=1', 5);
  check('once per title: the next episode of it is left alone, so what the family chose in the bar stays', await chosen() === 'en-us_dialog_0 off', await chosen());
  await family({ audio: 'zh', subtitles: 'zh' }); await go('/detail/S2E1?autoplay=1', 5);
  check('zh also means cmn, and simplified comes before traditional', await chosen() === 'cmn-hans_dialog_3 zh-hans_Subtitle_Dialog_4', await chosen());
  await family({ audio: 'fr', subtitles: 'off' }); await go('/detail/S2E1?autoplay=1&subs=ja-jp_Sdh_Dialog_2', 5);
  check("off turns the subtitles off, a language the title does not have leaves Prime's choice", await chosen() === 'en-us_dialog_0 off', await chosen());
  await js(`sessionStorage.removeItem('prefs')`);

  // The nightly check, a page that cannot be read, and Amazon's sign-in page
  await heard('health'); await go('/storefront#homecore-check'); s = await state(); health = JSON.stringify(await heard('health')); const stopped = await js(preview);
  check('#homecore-check: the first page is drawn and HomeCore hears it; a sound that starts by itself is stopped at once, on other pages it is not', s.on && s.view === 'who' && health === `[${WELL}]` && stopped === true && plays === false, [s, health, stopped, plays]);
  await go('/help'); health = JSON.stringify(await heard('health'));
  check("a page this screen cannot read: Prime's own page shows and HomeCore hears that", !await js(`document.documentElement.hasAttribute('homecore')`) && health === `[{"app":"Prime Video","ok":false,"signed_in":true,"reason":"Prime Video's own page shows, this TV could not read it"}]`, health);
  await go('/offers/nonprimehomepage#homecore-check'); s = await state(); health = JSON.stringify(await heard('health'));
  check('#homecore-check signed out: HomeCore hears that nobody is signed in', s.view === 'signin' && health === `[${OUT}]`, [s, health]);
  await cmd('Page.navigate', { url: 'http://www.amazon.test:8770/ap/signin' }); await sleep(1.5);
  const amazon = JSON.parse(await js(`JSON.stringify({ host: location.hostname, ticked: document.querySelector('[name=rememberMe]')?.checked, ours: !!document.getElementById('homecore') || document.documentElement.hasAttribute('homecore'), told: sessionStorage.told ?? '', own: /native code/.test(MediaSource.isTypeSupported) })`));
  check("Amazon's sign-in page: Keep me signed in is ticked, and nothing else of this script runs there", amazon.host === 'www.amazon.test' && amazon.ticked === true && !amazon.ours && !amazon.told && amazon.own, amazon);

  await go('/offers/nonprimehomepage'); s = await state(); await shot('signin'); health = JSON.stringify(await heard('health'));
  check('signed out: the TV says so', s.view === 'signin' && /not signed in/.test(await js(`document.querySelector('#signin h1').textContent`)), s);
  check('and HomeCore hears: all well, but not signed in', health === `[${OUT}]`, health);
  await key('Enter'); await sleep(1); s = await state();
  check("OK opens Prime's sign-in", s.path.startsWith('/auth-redirect?signin=1'), s);
  check('the Pi is not offered AV1 or HEVC, H.264 stays', !await js(`MediaSource.isTypeSupported('video/mp4; codecs="av01.0.08M.10"') || MediaSource.isTypeSupported('video/mp4; codecs="hev1.1.6.L93.B0"')`) && await js(`MediaSource.isTypeSupported('video/mp4; codecs="avc1.4D401E"')`), '');
} finally { ws?.close(); chrome.kill(); server.close(); await sleep(1); fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
console.log(results.every(Boolean) ? `ALL ${results.length} PASSED` : `${results.filter(x => !x).length} OF ${results.length} FAILED`);
process.exit(results.every(Boolean) ? 0 : 1);
