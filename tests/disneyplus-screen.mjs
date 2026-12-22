// Tests disneyplus.js's screen on the Mac without a Disney account: a local site shaped like Disney+'s, with SAMPLE titles. Its small app acts
// like Disney's where disneyplus.js relies on it: it asks its explore API itself (deeplink, page) with a bearer header, its API answers in the
// shapes of Disney's (page, set, season with a cursor, search, userState), a page of profiles, a log-in box, and a stand-in for Disney's
// player (<disney-web-player>, open shadow root, Disney's keys on the document, Skip Intro, its audio and subtitle lists).
// What the screen tells HomeCore (homecore-watch, -pin, -sleep, -health) is noted here, and what HomeCore would send (homecore-prefs, -typed,
// the marks at the end of an address) is sent from here: "What a streaming screen tells HomeCore" in docs/MODULE_GUIDE.md.
// Disney's picture host is answered here with plain colours. node tests/disneyplus-screen.mjs [shots-prefix]
// Needs Chrome for Testing (Playwright's) on port 9391. Its profile goes to $TMPDIR.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import { spawn } from 'node:child_process';
const EXT = new URL('../apps/tv-ui/extension/', import.meta.url).pathname, prefix = process.argv[2], PROFILE = fs.mkdtempSync(`${os.tmpdir()}/dp-screen-`), PORT = 8774;
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const sleep = s => new Promise(r => setTimeout(r, s * 1000));
const svg = (c, w = 160, h = 90) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${c}"/></svg>`;
const face = c => `data:image/svg+xml,${encodeURIComponent(svg(c, 200, 200))}`;

// Disney's data, with sample titles: the fields disneyplus.js reads, in the shapes of Disney's explore API
const img = id => ({ imageId: `sample-${id}` });
const art = n => ({ standard: { tile: { '1.78': img(`tile-${n}`) }, thumbnail: { '1.78': img(`thumb-${n}`) }, title_treatment: { '3.32': img(`logo-${n}`) }, background: { '1.78': img(`back-${n}`) } },
  tile: { background: { '3.00': img(`hero-${n}`), '1.78': img(`wide-${n}`) } } });
const visuals = (title, n, more = {}) => ({ title, description: { brief: `Sample synopsis of ${title}.`, medium: `Sample synopsis of ${title}.`, full: `Sample full synopsis of ${title}.` }, artwork: art(n), ...more });
const tile = (id, title, n, more = {}) => ({ id: `item-${id}`, type: 'view', visuals: visuals(title, n), actions: [{ type: 'browse', pageId: `entity-${id}`, deeplinkId: `entity-${id}` }], personalization: { pid: `pid-${id}` }, ...more });
const set = (id, name, items, style = 'standard_regular') => ({ id, type: 'set', style: { name: style }, visuals: { name }, items });
const many = (r, count) => Array.from({ length: count }, (_, i) => tile(`t${r}x${i}`, `Sample title ${r}.${i}`, r * 10 + i));
const CW = '76aed686-1837-49bd-b4f5-5d2a27c0c8d4';
const series = tile('series1', 'Sample series', 5), film = tile('film1', 'Sample film', 6), locked = tile('locked1', 'Sample locked film', 7);
const resume = { ...tile('series1', 'Sample series', 5), visuals: { ...visuals('Sample series', 5), episodeTitle: 'Sample S1 episode 3', seasonNumber: 1, episodeNumber: 3 },
  actions: [{ type: 'playback', deeplinkId: 'entity-s1e3' }, { type: 'browse', pageId: 'entity-series1', deeplinkId: 'entity-series1' }], personalization: { pid: 'pid-s1e3', userState: { progress: { progressPercentage: 40, secondsRemaining: 1500 } } } };
const long = { ...tile('series2', 'Sample long series', 8), visuals: { ...visuals('Sample long series', 8), episodeTitle: 'Sample S2 episode 2', seasonNumber: 2, episodeNumber: 2 },
  actions: [{ type: 'playback', deeplinkId: 'entity-b2e2' }, { type: 'browse', pageId: 'entity-series2', deeplinkId: 'entity-series2' }], personalization: { pid: 'pid-b2e2', userState: { progress: { progressPercentage: 10, secondsRemaining: 2300 } } } };
const brands = ['Disney', 'Pixar', 'Marvel', 'Star Wars', 'National Geographic'].map((b, i) => ({ id: `brand-${i}`, type: 'view', visuals: { title: `Sample ${b}`, artwork: art(70 + i) }, actions: [{ type: 'browse', pageId: `brand-${i}`, deeplinkId: b.toLowerCase() }] }));
const PAGES = {
  'home-page': { id: 'home-page', visuals: { title: 'Home' }, containers: [set('hero', '', [1, 2, 3].map(i => tile(`h${i}`, `Sample billboard ${i}`, 90 + i)), 'hero_carousel'), set('row-a', 'Sample row A', many(1, 8)),
    set(CW, 'Continue Watching', [], 'continue_watching'), set('brands', '', brands, 'brand_6'), ...['B', 'C', 'D', 'E'].map(x => set(`row-${x}`, `Sample row ${x}`, []))] },
  'movies-page': { id: 'movies-page', containers: [set('m-hero', '', [tile('h7', 'Sample movie billboard', 97)], 'hero_immersive'), set('m-row', 'Sample movies row', many(6, 6))] },
  'series-page': { id: 'series-page', containers: [set('s-row', 'Sample series row', many(7, 6))] },
  'brand-1': { id: 'brand-1', visuals: { title: 'Sample Pixar' }, containers: [set('p-row', 'Sample Pixar row', many(8, 4)), set('p-row2', 'Sample Pixar shorts', [])] },
  'entity-series1': { id: 'entity-series1', visuals: { ...visuals('Sample series', 5), metastringParts: { releaseYearRange: { startYear: 2021, endYear: 2023 }, ratingInfo: { rating: { text: 'PG' } }, genres: { values: ['Animation', 'Comedy'] } } },
    actions: [{ type: 'playback', deeplinkId: 'entity-s1e3', visuals: { displayText: 'Continue S1 E3' } }, { type: 'playback', deeplinkId: 'entity-s1e1', options: [{ type: 'from_beginning' }] }, { type: 'trailer', deeplinkId: 'entity-trailer1' }, { type: 'modifySaves' }],
    personalization: { userState: { progress: { progressPercentage: 40, secondsRemaining: 1500 } } },
    containers: [{ id: 'eps', type: 'episodes', style: { name: 'episodes' }, seasons: [{ id: 'season-1', visuals: { name: 'Season 1' } }, { id: 'season-2', visuals: { name: 'Season 2' } }] },
      set('3cd8f37d-5480-46fb-9eeb-5002123abe53', 'Suggested', [film, tile('t9x1', 'Sample related', 9)]), set('83f33e19-3e08-490d-a59a-6ef5cb93f030', 'Extras', []),
      { id: 'details', type: 'details', visuals: { title: 'Sample series', description: { full: 'Sample full synopsis of the series.' }, premiereDate: { label: 'Release', displayText: '2021' }, genres: { label: 'Genre', values: ['Animation', 'Comedy'] },
        ratingInfo: { label: 'Rating', rating: { text: 'PG' } }, credits: [{ heading: 'Starring', items: [{ displayText: 'Sample Actor One' }, { displayText: 'Sample Actor Two' }] }, { heading: 'Created by', items: [{ displayText: 'Sample Maker' }] }] } }] },
  'entity-series2': { id: 'entity-series2', visuals: { ...visuals('Sample long series', 8), metastringParts: { releaseYearRange: { startYear: 2018 } } },
    actions: [{ type: 'playback', deeplinkId: 'entity-b2e2', visuals: { displayText: 'Continue S2 E2' } }],
    containers: [{ id: 'eps2', type: 'episodes', style: { name: 'episodes' }, seasons: [{ id: 'season-b1', visuals: { name: 'Season 1' } }, { id: 'season-b2', visuals: { name: 'Season 2' } }] }] },
  'entity-film1': { id: 'entity-film1', visuals: { ...visuals('Sample film', 6), metastringParts: { releaseYearRange: { startYear: 2019 }, ratingInfo: { rating: { text: 'PG-13' } }, runtime: { runtimeMs: 5700000 }, genres: { values: ['Adventure'] } } },
    actions: [{ type: 'playback', deeplinkId: 'entity-film1', visuals: { displayText: 'Play' } }, { type: 'trailer', deeplinkId: 'entity-trailer-film1' }], containers: [{ id: 'd', type: 'details', visuals: { title: 'Sample film', duration: { label: 'Duration', runtimeMs: 5700000 } } }] },
  'entity-locked1': { id: 'entity-locked1', visuals: { ...visuals('Sample locked film', 7), metastringParts: { releaseYearRange: { startYear: 2020 } } },
    actions: [{ type: 'upsell', actions: [{ type: 'playback', deeplinkId: 'entity-locked1' }] }, { type: 'trailer', deeplinkId: 'entity-trailer-locked1' }], containers: [] },
};
const episode = (s, e, k = 's') => ({ id: `ep-${k}${s}e${e}`, type: 'view', visuals: { title: 'Sample series', episodeTitle: `Sample S${s} episode ${e}`, seasonNumber: s, episodeNumber: e, durationMs: 2640000,
  description: { medium: 'Sample synopsis of an episode.' }, artwork: { standard: { thumbnail: { '1.78': img(`ep-${s}-${e}`) } } } }, actions: [{ type: 'playback', deeplinkId: `entity-${k}${s}e${e}` }], personalization: { pid: `pid-${k}${s}e${e}` } });
const SEASONS = { 'season-1': [1, 2, 3, 4].map(e => episode(1, e)), 'season-2': [1, 2].map(e => episode(2, e)), 'season-b1': [1, 2].map(e => episode(1, e, 'b')), 'season-b2': [1, 2, 3].map(e => episode(2, e, 'b')) };
const SETS = { [CW]: [resume, film, long], 'row-B': many(2, 6), 'row-C': many(3, 6), 'row-D': many(4, 6), 'row-E': many(5, 6), 'p-row2': many(9, 3),
  '83f33e19-3e08-490d-a59a-6ef5cb93f030': [{ id: 'x1', type: 'view', visuals: { title: 'Sample trailer', artwork: art(40) }, actions: [{ type: 'trailer', deeplinkId: 'entity-x1' }] }, { id: 'x2', type: 'view', visuals: { title: 'Sample featurette', artwork: art(41) }, actions: [{ type: 'playback', deeplinkId: 'entity-x2' }] }] };
function answer(kind, id, q, body) {
  const plain = /^entity-t(\d+)x(\d+)$/.exec(id ?? q.get('refId'));                       // the titles of the rows: films with only Play
  if (kind === 'page' && plain) return { page: { id, visuals: visuals(`Sample title ${plain[1]}.${plain[2]}`, 1), actions: [{ type: 'playback', deeplinkId: id }] } };
  if (kind === 'deeplink') { const ref = q.get('refId'), pageId = { home: 'home-page', movies: 'movies-page', series: 'series-page' }[ref] ?? ref; return PAGES[pageId] || plain ? { deeplink: { actions: [{ type: 'browse', pageId, deeplinkId: ref }] } } : null; }
  if (kind === 'page') return PAGES[id] && { page: PAGES[id] };
  if (kind === 'set') return SETS[id] && { set: { id, items: SETS[id] } };
  if (kind === 'season') { const all = SEASONS[id] ?? [], part = q.get('after') ? all.slice(3) : all.slice(0, 3); return { season: { id, items: part, ...!q.get('after') && all.length > 3 ? { cursorPagination: { next: 'sample-next' } } : {} } }; }
  if (kind === 'search') return { page: { id: 'search', containers: [set('results', '', [series, film, locked, ...many(20, 2), series])] } };
  if (kind === 'userState') return { entityStates: Object.fromEntries(JSON.parse(body).pids.filter(p => p === 'pid-s1e1').map(p => [p, { progress: { progressPercentage: 50, secondsRemaining: 1320 } }])) };
}

// A stand-in for Disney's web app: it asks its explore API itself, then shows its page, its profiles or its player at /play/<id>.
const APP = `<script>(() => {
  const token = () => 'Bearer SAMPLE-' + (sessionStorage.sampleProfile || '1'), api = location.origin + '/explore/v1.21/';
  const viaXhr = path => { const x = new XMLHttpRequest(); x.open('GET', api + path); x.setRequestHeader('Authorization', token()); x.setRequestHeader('X-BAMSDK-Version', 'sample'); x.send(); };
  const viaFetch = path => fetch(new Request(api + path, { headers: { Authorization: token(), 'X-BAMSDK-Version': 'sample' } })).catch(() => {});
  const WAV = (() => { const rate = 4000, n = rate * 120, b = new ArrayBuffer(44 + n), d = new DataView(b), s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); d.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, rate, true); d.setUint32(28, rate, true);
    d.setUint16(32, 1, true); d.setUint16(34, 8, true); s(36, 'data'); d.setUint32(40, n, true); new Uint8Array(b, 44).fill(128); return URL.createObjectURL(new Blob([b], { type: 'audio/wav' })); })();
  window.__p = { toggles: 0, seeks: [], skips: 0, nexts: 0, chose: '', picks: [] };
  function player(id) {
    const host = document.createElement('disney-web-player'), root = window.__playerRoot = host.attachShadow({ mode: 'closed' });     // closed, as Disney's may be
    root.innerHTML = '<video></video><div class="ui"><button aria-label="Audio and subtitles">Audio</button></div>';
    const v = root.querySelector('video'); Object.defineProperty(v, 'videoWidth', { get: () => 1280 }); Object.defineProperty(v, 'videoHeight', { get: () => 720 });
    v.src = WAV; v.addEventListener('loadedmetadata', () => setTimeout(() => { v.currentTime = 30; v.play(); }, 1500), { once: true });     // it starts a little later
    root.querySelector('button').onclick = () => {
      if (root.querySelector('.drawer')) return root.querySelector('.drawer').remove();
      root.querySelector('.ui').insertAdjacentHTML('beforeend', '<div class="drawer"><div role="radiogroup" aria-label="Audio"><div role="radio" aria-checked="true">English</div><div role="radio" aria-checked="false">Deutsch</div></div>'
        + '<div role="radiogroup" aria-label="Subtitles"><div role="radio" aria-checked="true">Off</div><div role="radio" aria-checked="false">English [CC]</div></div><button aria-label="Close">x</button></div>');
      root.querySelectorAll('[role=radio]').forEach(r => r.onclick = () => __p.chose = r.textContent);
      root.querySelector('[aria-label=Close]').onclick = () => root.querySelector('.drawer').remove();
    };
    // Disney's own player object, as its real page has it: times in milliseconds, tracks with an id, a name in their own language and isSelected.
    // The fields for the language and the kind of a track (language, trackType) are a guess: the real names were not seen. disneyplus.js reads every field.
    const track = (id, title, language, trackType, isSelected = false) => ({ id, name: title, displayName: { title }, language, trackType, isSelected });
    const sound = [track(4, 'English', 'en', 'PRIMARY', true), track(5, 'Deutsch [Audiodeskription]', 'de', 'NARRATION'), track(9, 'Deutsch', 'de', 'PRIMARY'), track(10, '中文 (繁體)', 'zh-Hant', 'PRIMARY'), track(11, '中文 (简体)', 'zh-Hans', 'PRIMARY')];
    const texts = [track(7, 'English [CC]', 'en', 'SDH', true), track(8, 'Deutsch', 'de', 'NORMAL'), track(6, 'English', 'en', 'NORMAL')];
    const choose = (list, track) => { if (!list.includes(track)) return; list.forEach(t => t.isSelected = t === track); __p.chose = track.displayName.title; __p.picks.push(__p.chose); };     // the track itself: an id does nothing, as on the real page
    host.mediaPlayer = {
      pause() { __p.toggles++; v.pause(); }, play() { __p.toggles++; v.play(); },
      quickRewind(ms) { __p.seeks.push(-ms / 1000); v.currentTime -= ms / 1000; }, quickFastForward(ms) { __p.seeks.push(ms / 1000); v.currentTime += ms / 1000; },
      restart() { __p.restarts = (__p.restarts ?? 0) + 1; v.currentTime = 0; },
      playbackSession: { get timeline() { return { playheadPositionMs: v.currentTime * 1000, programDurationMs: v.duration * 1000 }; } },
      get playbackStatus() { return { paused: v.paused, playing: !v.paused }; },
      audio: { availableTracks: sound, setTrack: t => choose(sound, t) },
      captions: { availableTracks: texts, enabled: true, enable() { this.enabled = true; }, disable() { this.enabled = false; __p.chose = 'Off'; __p.picks.push('Off'); }, setTrack: t => choose(texts, t) },
    };
    document.body.append(host); __p.id = id;
    if (window.__intro) setTimeout(() => root.querySelector('.ui').insertAdjacentHTML('beforeend', '<up-next-lite><button onclick="__p.nexts++">下一集</button></up-next-lite>'      // its two offers at once, in Chinese
      + '<skip-overlay><button onclick="__p.skips++; this.parentNode.remove()">跳過簡介</button></skip-overlay>'), 2500);
  }
  function faces() {
    const d = document.createElement('div'); d.id = 'faces';
    d.innerHTML = ['Sample Dad', 'Sample Mum', 'Sample Kid'].map((n, i) => '<button data-n="' + (i + 1) + '"><img src="${face('#c33')}" alt=""><span>' + n + '</span></button>').join('') + '<button><img src="${face('#555')}" alt="">Edit Profiles</button>';
    d.onclick = e => { const b = e.target.closest('button[data-n]'); if (!b) return; sessionStorage.sampleProfile = b.dataset.n; history.pushState(null, '', '/home'); route(); };
    document.body.append(d);
  }
  function route() {
    const p = location.pathname, preview = document.getElementById('preview');
    document.querySelector('disney-web-player')?.remove(); document.getElementById('faces')?.remove();
    if (!preview.src.startsWith('blob:')) preview.src = WAV;
    if (!p.startsWith('/play/')) preview.play().catch(() => {}); else setTimeout(() => preview.play().catch(() => {}), 300);     // its muted preview may run on under the player
    if (p.startsWith('/play/')) return player(p.split('/')[2]);
    if (p === '/select-profile') return faces();
    if (p.startsWith('/identity/')) { if (p === '/identity/login') setTimeout(() => history.replaceState(null, '', '/identity/login/enter-email'), 300); return; }
    viaXhr('deeplink?action=browse&refIdType=deeplinkId&refId=' + (p === '/home' ? 'home' : p.split('/')[2]));
    viaFetch('page/home-page?enhancedContainersLimit=2&limit=15');
  }
  addEventListener('popstate', route); route();
  window.__goesOn = path => { history.replaceState(null, '', path); route(); };     // Disney's app by itself: the next episode, or its page of the title when a film is over
})();</script>`;
const html = (path, signedIn) => `<!doctype html><html><head><script>localStorage['__bam_sdk_session_info--sample'] = JSON.stringify({ account: ${signedIn ? "{ id: 'sample' }" : 'null'} });</script></head>
<body><div id="app">Disney+'s own page (a stand-in)</div><video id="preview" muted loop></video>
${path.startsWith('/identity/') ? '<form onsubmit="window.__submitted = true; return false"><input type="email" name="email" id="email" placeholder="Email"><button>Continue</button></form>' : ''}${APP}</body></html>`;
const asked = [];
let expire = false, unauthorised = 0, slow = 0;     // slow: every answer of the API takes so many ms
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (!u.pathname.startsWith('/explore/v1.21/')) { r.setHeader('content-type', 'text/html; charset=utf-8'); return r.end(html(u.pathname, !u.pathname.startsWith('/identity/') && !u.searchParams.has('out'))); }
  let body = ''; q.on('data', d => body += d); q.on('end', () => {
    const [kind, id] = u.pathname.slice(15).split('/').map(decodeURIComponent);
    asked.push(`${q.method} ${kind}${id ? `/${id}` : ''}${u.search}`);
    r.setHeader('content-type', 'application/json');
    if (!/^Bearer SAMPLE-\d$/.test(q.headers.authorization ?? '') || expire && kind === 'page' && id !== 'home-page') { expire = false; unauthorised++; return r.writeHead(401).end('{"errors":[{"code":"unauthorized"}]}'); }
    const data = answer(kind, id, u.searchParams, body);
    setTimeout(() => r.writeHead(data ? 200 : 404).end(JSON.stringify(data ? { data } : { errors: [{ code: 'not.found' }] })), slow);
  });
}).listen(PORT);

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9391', `--user-data-dir=${PROFILE}`, '--window-size=1920,1080', '--no-first-run', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
let ws, n = 0; const w = new Map(), pictures = [];
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
const CODES = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const press = async (k, timestamp) => { for (const type of ['rawKeyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODES[k], timestamp, ...k === 'Enter' && type === 'rawKeyDown' ? { text: '\r' } : {} }); };     // timestamp: when it was pressed, for a key that arrives late
const key = async (k, times = 1) => { for (let i = 0; i < times; i++) { await press(k); await sleep(.25); } };
const link = async id => {                          // a second tab, for the nightly look
  const t = (await (await fetch('http://127.0.0.1:9391/json/list')).json()).find(t => t.id === id), s = new WebSocket(t.webSocketDebuggerUrl), w = new Map(); let n = 0;
  await new Promise(ok => { s.onopen = ok; });
  const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); s.send(JSON.stringify({ id: n, method, params })); });
  s.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m); if (m.method === 'Fetch.requestPaused') cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }], body: Buffer.from(svg('#345')).toString('base64') }); };
  return cmd;
};
const go = async (path, wait = 2.5) => { await cmd('Page.navigate', { url: `http://127.0.0.1:${PORT}${path}` }); await sleep(wait); };
const shot = async name => { if (!prefix) return; const { data } = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); fs.writeFileSync(`${prefix}-${name}.jpg`, Buffer.from(data, 'base64')); };
const state = async () => JSON.parse(await js(`JSON.stringify({ path: location.pathname, on: document.documentElement.hasAttribute('homecore'), view: document.querySelector('#view > *')?.id || document.querySelector('#view > *')?.className,
  focus: document.querySelector('#homecore .on')?.textContent?.trim().slice(0, 40), at: document.querySelector('#homecore.tabbed header nav .at')?.textContent, peek: document.querySelector('#peek h1')?.textContent, status: document.querySelector('#peek .status')?.textContent,
  rows: document.querySelectorAll('#shelf > section').length, deep: document.querySelector('#homecore').classList.contains('deep'), home: +(sessionStorage.home ?? 0),
  still: document.getElementById('preview').paused })`));
// What the screen told HomeCore since forget(), and what HomeCore tells the screen
const told = async name => JSON.parse(await js(`sessionStorage.told ?? '[]'`)).filter(t => t.name === name).map(({ name, ...said }) => said);
const forget = () => js(`sessionStorage.removeItem('told')`);
const PREFS = { audio: '', subtitles: '', skip_intro: false, sounds: true, shelf: [], over: false };
const toScreen = (name, detail) => js(`dispatchEvent(new CustomEvent('homecore-${name}', { detail: ${JSON.stringify(JSON.stringify(detail))} }))`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const results = [];
const check = (what, ok, got) => { results.push(!!ok); console.log(ok ? 'PASS' : 'FAIL', what, ok ? '' : JSON.stringify(got)); };
try {
  for (let i = 0; i < 30 && !ws; i++) { try { const t = (await (await fetch('http://127.0.0.1:9391/json/list')).json()).find(t => t.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); } catch { ws = undefined; await sleep(.5); } }
  ws.onmessage = e => {
    const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m);
    if (m.method === 'Fetch.requestPaused') {                     // Disney's picture host: a plain colour per picture, nothing from Disney
      const u = m.params.request.url; pictures.push(u);
      const c = `hsl(${[...u].reduce((a, ch) => a * 31 + ch.charCodeAt(0) >>> 0, 7) % 360} 55% 40%)`;
      cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'image/svg+xml' }], body: Buffer.from(svg(c)).toString('base64') });
    }
    if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description?.slice(0, 300));
  };
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Fetch.enable', { patterns: [{ urlPattern: 'https://disney.images.edge.bamgrid.com/*' }] });
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  const css = ['music.css', 'appletv.css', 'primevideo.css', 'disneyplus.css', 'player.css', 'keys.css'].map(f => fs.readFileSync(EXT + f, 'utf8')).join('\n');
  const INJECT = `(() => { const go = () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.documentElement.append(s);
    addEventListener('homecore-home', () => sessionStorage.home = +(sessionStorage.home ?? 0) + 1);
    for (const name of ['watch', 'pin', 'sleep', 'health']) addEventListener('homecore-' + name, e => sessionStorage.told = JSON.stringify([...JSON.parse(sessionStorage.told ?? '[]'), { name, at: Date.now(), ...JSON.parse(e.detail) }]));
    if (sessionStorage.prefs) document.documentElement.dataset.homecorePrefs = sessionStorage.prefs;      // as content.js leaves them for the start
    window.__views = [];                                // every page that was in the view, to see what flashed
    new MutationObserver(() => { const v = document.querySelector('#view > *'), name = v?.id || v?.className; if (name && __views.at(-1) !== name) __views.push(name); }).observe(document, { childList: true, subtree: true });
    ${fs.readFileSync(EXT + 'disneyplus.js', 'utf8')}; ${fs.readFileSync(EXT + 'keys.js', 'utf8')} };
    document.documentElement ? go() : new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); go(); } }).observe(document, { childList: true }); })();`;
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });

  // Signed out
  await go('/home?out=1'); let s = await state(); await shot('signed-out');
  check('signed out: the TV says so', s.on && s.view === 'signin' && await js(`document.querySelector('#signin h1').textContent`) === 'This TV is not signed in to Disney+', s);
  check('HomeCore hears that nobody is signed in', same(await told('health'), [{ at: (await told('health'))[0]?.at, app: 'Disney+', ok: true, signed_in: false, reason: 'Nobody is signed in to Disney+' }]), await told('health'));
  await key('Enter'); await sleep(3); s = await state(); await shot('keyboard');
  const box = () => js(`JSON.stringify({ open: document.getElementById('homecore-keys')?.matches(':popover-open'), value: document.getElementById('email').value, focus: document.activeElement.id, sent: !!window.__submitted })`);
  let k = JSON.parse(await box());
  check("one OK: Disney's log-in opens with its email box and the keyboard of keys.js", s.path === '/identity/login/enter-email' && !s.on && k.open && k.focus === 'email', { s, k });
  await key('Enter'); k = JSON.parse(await box());
  check('one letter is typed into the box', k.value === 'a', k);
  await key('ArrowDown', 4); await key('ArrowRight', 2); await key('Enter'); k = JSON.parse(await box());
  check('Delete takes it out again (with a Backspace first)', k.value === '', k);
  await key('Escape'); k = JSON.parse(await box()); s = await state();
  check('Back closes the keyboard, Disney\'s page stays', !k.open && !s.on, { k, s });
  await key('Escape'); s = await state();
  check('Back again: the sign-in screen', s.on && s.view === 'signin', s);
  await key('Escape'); s = await state();
  check('Back on it goes to HomeCore; nothing was sent', s.home === 1 && !JSON.parse(await box()).sent, s);

  // Who is watching, Home
  await forget(); await go('/select-profile'); s = await state(); await shot('who');
  check("who is watching: the faces of Disney's page of profiles, not its Edit button", s.view === 'who' && await js(`[...document.querySelectorAll('#who span')].map(e => e.textContent).join()`) === 'Sample Dad,Sample Mum,Sample Kid', s);
  await key('ArrowRight'); await key('Enter'); await sleep(3); s = await state();
  check("OK presses Disney's button, then its Home", s.path === '/home' && s.view === 'shelf' && await js('sessionStorage.sampleProfile') === '2', s);
  let h = await told('health');
  check('HomeCore hears once that the screen draws', h.length === 1 && h[0].ok && h[0].signed_in && h[0].reason === '' && h[0].app === 'Disney+', h);
  check('Home: billboard, Continue Watching, row A, brands', s.rows === 4 && s.focus === 'More details' && !s.deep && await js(`[...document.querySelectorAll('#shelf h2')].map(e => e.textContent).join()`) === 'Continue Watching,Sample row A', s); await shot('home');
  check('the tabs: Search, Home, Movies, Series, the profile', await js(`[...document.querySelectorAll('header nav button')].map(b => b.textContent).join()`) === 'Search,Home,Movies,Series,Sample Mum', '');
  check("Disney's preview behind the screen is still", s.still, s);
  check("the questions carry the new profile's header, and only Disney's pictures are used", asked.some(a => a.startsWith('GET deeplink?action=browse&refId=home')) && asked.includes('GET set/' + CW + '?limit=15') && pictures.length && pictures.every(p => /^https:\/\/disney\.images\.edge\.bamgrid\.com\/ripcut-delivery\/v2\/variant\/disney\/sample-[\w-]+\/scale\?width=\d+&format=webp$/.test(p)), { asked: asked.slice(-6), pictures: pictures.slice(0, 2) });
  const bill = () => js(`document.querySelector('.hero h1').textContent`);
  const b1 = await bill(); await key('ArrowRight');
  check("right shows the next title of Disney's billboard", b1 === 'Sample billboard 1' && await bill() === 'Sample billboard 2', [b1, await bill()]);
  await key('ArrowDown'); s = await state(); await shot('continue');
  check('down: Continue Watching, with progress and the episode above', s.focus === 'Sample series' && s.peek === 'Sample series' && s.status === 'S1 E3 · Sample S1 episode 3' && s.deep && await js(`!!document.querySelector('.card.on b')`), s);
  await key('ArrowDown', 2); await sleep(1); s = await state();
  check("Disney's brands, and rows Disney sent empty come from its sets", s.focus === 'Sample Disney' && s.rows >= 6, s);
  await key('ArrowRight'); await key('Enter'); await sleep(1.5); s = await state(); await shot('brand');
  check('a brand opens as rows of its own', s.view === 'shelf' && s.rows === 2 && s.focus === 'Sample title 8.0' && await js(`document.querySelector('#homecore').classList.contains('tabbed')`) === false, s);
  await key('Escape'); s = await state();
  check('Back: Home, same place', s.focus === 'Sample Pixar', s);
  await key('ArrowUp', 4); await key('ArrowUp'); await key('ArrowRight'); s = await state();
  check('up to the tabs, right to Movies', s.focus === 'Movies' && s.at === 'Home' && s.rows >= 6, s);
  await sleep(1.2); s = await state(); await shot('movies');
  check("Disney's Movies page opens by itself when the selection rests there, and the selection stays in the line", s.rows === 2 && s.focus === 'Movies' && s.at === 'Movies' && asked.some(a => a.includes('refId=movies')), s);
  await key('ArrowRight'); await key('ArrowRight'); await sleep(1); s = await state();
  check('a tab that is only passed does not open, and who is watching needs OK', s.rows === 2 && s.focus === 'Sample Mum' && s.at === 'Movies' && s.path === '/home' && !asked.some(a => a.includes('refId=series')), s);
  await key('ArrowDown'); s = await state();
  check('Down from there goes into the page that shows', s.rows === 2 && s.focus === 'More details' && s.at === 'Movies', s);
  await key('ArrowUp'); await key('ArrowRight'); await key('Enter'); await sleep(1.5); s = await state();
  check('OK on a tab opens it at once and goes into it', s.rows === 1 && s.focus === 'Sample title 7.0' && s.at === 'Series' && s.deep, s);
  await key('Escape'); s = await state();
  check('Back: the line at the top', s.focus === 'Series' && s.rows === 1, s);
  await key('Escape'); await sleep(.5); s = await state();
  check('Back: the tabs, then Home', s.rows >= 6 && s.focus === 'Home' && s.at === 'Home', s);

  // A series
  await key('ArrowDown', 2); await key('Enter'); await sleep(2); s = await state(); await shot('series');
  const page = () => js(`JSON.stringify({ name: document.querySelector('#title .info h1').textContent, meta: document.querySelector('#title .meta').textContent, status: document.querySelector('#title .info .status').textContent,
    buttons: [...document.querySelectorAll('.acts button')].map(b => b.textContent), seasons: [...document.querySelectorAll('.seasons button')].map(b => b.textContent), episodes: [...document.querySelectorAll('.ep span')].map(b => b.textContent),
    left: document.querySelector('.ep small')?.textContent, rows: [...document.querySelectorAll('#title section h2')].map(h => h.textContent), facts: document.querySelector('.facts')?.textContent })`);
  let t = JSON.parse(await page());
  check('a series: name, years, rating, seasons, genres', s.view === 'title' && t.name === 'Sample series' && /2021–2023.*PG.*2 seasons.*Animation, Comedy/.test(t.meta), t);
  check("Disney's own Continue S1 E3 with the time left, Restart, Trailer", t.buttons.join('|') === 'Continue S1 E325 min left|Restart|Trailer' && s.focus.startsWith('Continue'), t);
  check('seasons, all episodes of season 1 (two parts), progress from userState', t.seasons.join() === 'Season 1,Season 2' && t.episodes.length === 4 && t.episodes[0] === '1. Sample S1 episode 1' && t.left === '44 min · 22 min left', t);
  check('Suggested, Extras (from its set), Details with the credits', t.rows.join() === 'Episodes,Suggested,Extras,Details' && /StarringSample Actor One, Sample Actor Two/.test(t.facts), t);
  await key('ArrowDown'); await key('ArrowRight'); await key('Enter'); await sleep(1); t = JSON.parse(await page());
  check('another season: its episodes in place', t.episodes.join() === '1. Sample S2 episode 1,2. Sample S2 episode 2', t);
  await key('ArrowDown'); await key('ArrowRight'); s = await state(); await shot('episodes');
  check('down: the episodes, the series and the episode above', s.focus.startsWith('2. Sample S2 episode 2') && s.peek === 'Sample series' && s.status === 'S2 E2 · Sample S2 episode 2', s);
  await key('ArrowDown', 2); s = await state();
  check('down: Suggested, then Extras', s.focus === 'Sample trailer', s);
  await key('ArrowDown'); s = await state(); await shot('details');
  check('down: Details', s.focus.startsWith('Release2021'), s);
  await key('Escape'); s = await state();
  check('Back: Home, same card', s.view === 'shelf' && s.focus === 'Sample series', s);

  // Search
  await key('ArrowUp', 3); await key('ArrowLeft'); s = await state();
  check('the tabs: left of Home is Search', s.focus === 'Search', s);
  await sleep(1); s = await state(); await shot('search-empty');
  check('Search opens by itself too, under the line at the top', s.view === 'search' && s.focus === 'Search' && s.at === 'Search', s);
  await key('ArrowDown'); s = await state();
  check('Search: letters and the microphone', s.view === 'search' && s.focus === 'A', s);
  await key('ArrowUp'); s = await state();
  check('up from the first letters: the line again', s.view === 'search' && s.focus === 'Search', s);
  await key('ArrowDown'); await key('Enter'); await sleep(1); s = await state(); await shot('search');
  check("one letter: Disney's results, each title once", await js(`document.querySelectorAll('#grid button').length`) === 5 && asked.includes('GET search?query=A'), s);
  await key('ArrowRight', 6); await key('ArrowRight', 2); s = await state();
  check('right from the letters goes to the results', s.focus === 'Sample locked film', s);
  await key('Enter'); await sleep(1.5); t = JSON.parse(await page()); await shot('locked');
  check('a title not in the plan says so and offers only its trailer', t.status === 'Not in your plan' && t.buttons.join() === 'Trailer', t);
  await key('Escape'); s = await state(); const again = s.focus;
  await key('Escape'); s = await state();
  check('Back: the results, then the line at the top', again === 'Sample locked film' && s.view === 'search' && s.focus === 'Search', { again, s });
  await key('Escape'); await sleep(.5); s = await state();
  check('Back: Home', s.view === 'shelf' && s.focus === 'Home' && s.at === 'Home', s);
  await js(`dispatchEvent(new CustomEvent('homecore-talk', { detail: JSON.stringify({ start: true }) }))`); await sleep(.3);
  await js(`dispatchEvent(new CustomEvent('homecore-talk', { detail: JSON.stringify({ text: 'sample' }) }))`); await sleep(1); s = await state();
  check('the microphone opens search and finds what was said', s.view === 'search' && s.focus === 'Sample series' && asked.includes('GET search?query=sample'), s);
  await key('Escape'); await key('Escape'); s = await state();
  check('Back at Home goes to HomeCore', s.home === 2, s);
  await toScreen('typed', { text: 'phone words', enter: true }); await sleep(1); s = await state();
  check('words from a phone are searched like spoken ones', s.view === 'search' && s.focus === 'Sample series' && asked.includes('GET search?query=phone+words') && await js(`document.querySelector('#field b').textContent`) === 'phone words', s);
  await key('Enter'); await sleep(1.5); s = await state();
  const kept = await js('localStorage.homecoreSearches');
  check('a title opens from them, and they are not kept: only the letters chosen before are', s.view === 'title' && kept === '["A"]', { s, kept });
  await key('Escape'); await key('Escape'); s = await state();
  check('Back: the results, then Home', s.view === 'shelf' && s.focus === 'Home', s);

  // Watching
  await toScreen('prefs', PREFS); await forget();
  await key('ArrowDown', 2); await key('Enter'); await sleep(2); await js('window.__same = 1');
  await press('Enter'); await press('ArrowRight'); await press('Enter'); await sleep(4); s = await state(); await shot('player');
  check("Continue: Disney's player at /play/<id> without a new page, our screen steps aside", s.path === '/play/entity-s1e3' && !s.on && await js(`!!document.getElementById('homecore-player') && window.__same === 1`), s);
  let p = JSON.parse(await js('JSON.stringify(__p)'));
  check('keys pressed while it opens do nothing: not Restart on the page under "Opening Disney+…", nothing in the player', s.path === '/play/entity-s1e3' && p.toggles === 0 && !p.seeks.length && !p.restarts, p);
  const AT = `http://127.0.0.1:${PORT}/browse/`, WIDE = n => `https://disney.images.edge.bamgrid.com/ripcut-delivery/v2/variant/disney/sample-tile-${n}/scale?width=640&format=webp`;
  let said = await told('watch');
  check('HomeCore hears what plays: the series, season and episode, a wide picture, the address of its page, the place in seconds', said.length === 1 && same(Object.keys(said[0]), ['at', 'app', 'title', 'detail', 'picture', 'url', 'position_s', 'duration_s', 'playing'])
    && same({ ...said[0], at: 0, position_s: 0 }, { at: 0, app: 'Disney+', title: 'Sample series', detail: 'Season 1, episode 3', picture: WIDE(5), url: AT + 'entity-series1', position_s: 0, duration_s: 120, playing: true }) && said[0].position_s >= 30 && said[0].position_s <= 34, said);
  await key('Enter'); await key('ArrowRight'); await key('ArrowLeft'); await sleep(.5);
  p = JSON.parse(await js('JSON.stringify(__p)'));
  check("OK pauses, left and right jump 10 s: Disney's own player object", p.toggles === 1 && p.seeks.join() === '10,-10' && await js(`window.__playerRoot.querySelector('video').paused`), p);
  const line = () => js(`document.querySelector('#homecore-player .time').textContent`), time = await line();
  check('the time line with the received resolution', /^0:\d\d of 2:00, paused · 720p$/.test(time) && await js(`document.querySelector('#homecore-player h1').textContent`) === 'Sample series', time);
  await sleep(1); said = await told('watch');
  check('a pause is told once', said.length === 2 && said[1].playing === false && said[1].position_s >= said[0].position_s, said);
  await js(`window.__playerRoot.querySelector('.ui').insertAdjacentHTML('beforeend', '<skip-overlay><button aria-label="跳過簡介" onclick="__p.skips++; this.parentNode.remove()">跳過簡介</button></skip-overlay>')`);
  await sleep(1.5); const waited = await js('__p.skips'); await key('Enter'); p = JSON.parse(await js('JSON.stringify(__p)'));
  check("OK presses Disney's Skip intro when it shows, in any language; without the family's wish it is not pressed for them", waited === 0 && p.skips === 1 && p.toggles === 1, { waited, p });
  await key('ArrowUp'); await sleep(.3); await shot('bar');
  const bar = () => js(`[...document.querySelectorAll('#homecore-player .controls button')].map(b => b.textContent + (b.className ? '*' : '')).join()`);
  const list = () => js(`[...document.querySelectorAll('#homecore-player .choices button')].map(b => b.textContent + (b.classList.contains('sel') ? '✓' : '')).join()`);
  const rate = () => js(`window.__playerRoot.querySelector('video').playbackRate`);
  check('up: the bar, Play first while paused, More last', await bar() === 'Play*,Back 10 s,Forward 10 s,Start over,Next episode,Episodes,Audio,Subtitles,More', await bar());
  await key('Enter'); await sleep(.6); p = JSON.parse(await js('JSON.stringify(__p)'));
  check('Play in the bar: it plays, the button says Pause', p.toggles === 2 && (await bar()).startsWith('Pause*') && !await js(`window.__playerRoot.querySelector('video').paused`), await bar());
  await key('ArrowRight'); await key('Enter'); await key('ArrowRight'); await key('Enter'); await sleep(.5); p = JSON.parse(await js('JSON.stringify(__p)'));
  check('Back 10 s and Forward 10 s in the bar', p.seeks.join() === '10,-10,-10,10', p.seeks);
  for (let i = 0; i < 6; i++) await key('ArrowRight', .3); await sleep(.3);
  const fits = await js(`(() => { const b = document.querySelector('#homecore-player .controls .on').getBoundingClientRect(); const o = document.querySelector('#homecore-player .controls .on'); return b.right <= innerWidth * (1 - 96 / 1920) + 1 && b.left >= 0 ? b.right > 0 && o.textContent : 'outside ' + Math.round(b.left) + '-' + Math.round(b.right) + ' of ' + innerWidth; })()`);
  check('the last button stays on the screen, inside the safe area', fits === 'More', fits);
  await key('Enter'); await sleep(.3); await shot('more');
  check('More: the speed, the sleep timer and the shelf', await list() === 'Speed,Sleep timer,Put on the shelf', await list());
  await key('Enter'); await sleep(.3); const speeds = await list(); await key('ArrowDown'); await key('Enter'); await sleep(.5);
  check('Speed: 0.75×, Normal, 1.25×, 1.5×, and the film runs at the one chosen', speeds === '0.75×,Normal✓,1.25×,1.5×' && await rate() === 1.25 && await list() === '', { speeds, rate: await rate() });
  await key('Enter'); await key('Enter'); await sleep(.3); await key('ArrowUp'); await key('Enter'); await sleep(.4);
  check('Normal again', await rate() === 1, await rate());
  await key('Enter'); await key('Enter'); await key('Escape'); const one = await list(); await key('Escape'); const none = await list();
  check('Back steps out of each list, one level at a time, and stays in the player', one === 'Speed,Sleep timer,Put on the shelf' && none === '' && await js(`document.querySelector('#homecore-player .controls .on')?.textContent`) === 'More' && await js('location.pathname') === '/play/entity-s1e3', { one, none });
  await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.3); await shot('sleep');
  const naps = await list(), allFit = await js(`[...document.querySelectorAll('#homecore-player .choices button')].every(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth * (1 - 96 / 1920) + 1; })`);
  check('Sleep timer: Off, When this ends, 15 to 90 minutes, all on the screen', naps === 'Off,When this ends,15 minutes,30 minutes,45 minutes,60 minutes,90 minutes' && allFit, { naps, allFit });
  await key('ArrowDown', 3); await key('Enter'); await sleep(.4);
  let slept = await told('sleep');
  check('30 minutes: HomeCore gets them and the time line says so', slept.length === 1 && slept[0].minutes === 30 && await line() === 'The TV turns off in 30 minutes' && await list() === '', { slept, line: await line() });
  await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.4); slept = await told('sleep');
  check('When this ends: the minutes asked for before are taken back, the film goes on', slept.length === 2 && slept[1].minutes === 0 && await line() === 'The TV turns off when this ends' && !await js(`window.__playerRoot.querySelector('video').paused`), { slept, line: await line() });
  await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.3); const ticked = await list(); await key('ArrowUp'); await key('Enter'); await sleep(.4); slept = await told('sleep');
  check('it is the one line with a tick; Off takes it back', ticked === 'Off,When this ends✓,15 minutes,30 minutes,45 minutes,60 minutes,90 minutes' && slept.length === 3 && slept[2].minutes === 0 && await line() === 'The sleep timer is off', { ticked, slept });
  await key('Enter'); await key('ArrowDown', 2); await key('Enter'); await sleep(.4);
  let pins = await told('pin');
  check('Put on the shelf: HomeCore gets the title, its picture and its address', pins.length === 1 && same({ ...pins[0], at: 0 }, { at: 0, app: 'Disney+', title: 'Sample series', picture: WIDE(5), url: AT + 'entity-series1' }) && await line() === 'One moment', { pins, line: await line() });
  await sleep(5.2);
  check('the shelf does not answer (it is full): the time line says so', await line() === 'The shelf did not take this. It may be full', await line());
  await key('Enter'); await key('ArrowDown', 2); await key('Enter'); await sleep(.3); await toScreen('prefs', { ...PREFS, shelf: [AT + 'entity-series1'] }); await sleep(.3);
  check('the shelf took it: the time line says so', (await told('pin')).length === 2 && await line() === 'This is on the shelf now', await line());
  await key('Enter'); await sleep(.3); const off = await list(); await key('ArrowDown', 2); await key('Enter'); await sleep(.3); await toScreen('prefs', PREFS); await sleep(.3);
  check('then the line is Take off the shelf, and it comes off', off === 'Speed,Sleep timer,Take off the shelf' && (await told('pin')).length === 3 && await line() === 'This is off the shelf now', { off, line: await line() });
  said = await told('watch');
  const gaps = said.slice(1).map((x, i) => x.playing && said[i].playing ? Math.round((x.at - said[i].at) / 1000) : 0).filter(Boolean);
  check('while it plays HomeCore hears it every 15 s, and at once when it plays again', said[2]?.playing === true && gaps.length >= 1 && gaps.every(g => g === 15 || g === 16) && said.at(-1).position_s > said[2].position_s, { gaps, said: said.map(x => [x.playing, x.position_s]) });
  await key('ArrowLeft', .4); await key('Enter'); await sleep(.5);
  let subs = await list();
  check('Subtitles: Off and the tracks of Disney, the one in use ticked', subs === 'Off,English [CC]✓,Deutsch,English', subs);
  await key('ArrowUp'); await key('Enter'); await sleep(.5); await key('Enter'); await sleep(.5);
  subs = await list();
  check('Off switches the subtitles off', subs === 'Off✓,English [CC],Deutsch,English' && await js(`document.querySelector('disney-web-player').mediaPlayer.captions.enabled`) === false, subs);
  await key('ArrowDown'); await key('ArrowDown'); await key('Enter'); await sleep(.5); p = JSON.parse(await js('JSON.stringify(__p)'));
  check('a track switches them on again in that language', p.chose === 'Deutsch' && await js(`document.querySelector('disney-web-player').mediaPlayer.captions.enabled`) === true, p);
  check("HomeCore's Settings name no language: only what was chosen in the bar was set", p.picks.join() === 'Off,Deutsch', p.picks);
  await key('ArrowLeft', .3); await key('ArrowLeft', .3); await key('ArrowLeft', .3); await key('Enter'); await sleep(2);
  check('Next episode', await js('location.pathname') === '/play/entity-s1e4' && await js(`document.querySelector('#homecore-player .sub').textContent`) === 'S1 E4 · Sample S1 episode 4', await js('location.pathname'));
  await sleep(2.5); said = await told('watch');
  const left = said.findLast(x => x.detail === 'Season 1, episode 3'), next = said.at(-1);
  check('the episode that was left is told as stopped, the next one with its own number and the same address', left?.playing === false && next.detail === 'Season 1, episode 4' && next.playing === true && next.url === AT + 'entity-series1' && next.position_s >= 30 && next.position_s <= 35, said.slice(-3));
  await key('ArrowUp'); for (let i = 0; i < 5; i++) await key('ArrowRight', .3); await key('Enter'); await sleep(1); await shot('audio');
  const lines = await list();
  check("Audio: Disney's list in our bar, the one in use ticked", lines === 'English✓,Deutsch [Audiodeskription],Deutsch,中文 (繁體),中文 (简体)', lines);
  await key('ArrowDown', 2); await key('Enter'); await sleep(.8); p = JSON.parse(await js('JSON.stringify(__p)'));
  check('the arrows choose the track, then the list closes', p.chose === 'Deutsch' && !await js(`document.querySelectorAll('#homecore-player .choices button').length`), p);
  await key('ArrowLeft', .5); await key('Enter'); await sleep(.3);
  const strip = await js(`[...document.querySelectorAll('#homecore-player .strip button')].map(b => b.querySelector('b').textContent + (b.className ? '*' : '')).join()`);
  check('Episodes: the season, the one playing chosen', strip === 'Sample S1 episode 1,Sample S1 episode 2,Sample S1 episode 3,Sample S1 episode 4*', strip);
  await key('ArrowLeft'); await key('Enter'); await sleep(2);
  check('OK plays the chosen episode', await js('location.pathname') === '/play/entity-s1e3', await js('location.pathname'));
  await key('Escape'); await sleep(2); s = await state(); t = JSON.parse(await page());
  check('Back: the title page again, without a new page', s.on && s.view === 'title' && t.name === 'Sample series' && await js('window.__same === 1'), s);
  await key('ArrowRight'); await key('Enter'); await sleep(3);
  const at = await js(`window.__playerRoot?.querySelector('video').currentTime`);
  check('Restart: from the beginning', await js('location.pathname') === '/play/entity-s1e1' && at < 5, at);
  await key('Escape'); await sleep(2); s = await state();
  check('Back again: the title', s.view === 'title', s);

  // The family's choices from HomeCore's Settings: the languages once when a title starts, Disney's Skip intro pressed for them. And "When this ends"
  await key('Escape'); await key('ArrowRight'); await key('Enter'); await sleep(1.5); t = JSON.parse(await page());
  await toScreen('prefs', { ...PREFS, audio: 'zh', subtitles: 'en', skip_intro: true }); await js('window.__intro = true; __p.picks = []; __p.skips = __p.toggles = 0'); await forget();
  await key('Enter'); await sleep(6); s = await state(); p = JSON.parse(await js('JSON.stringify(__p)'));
  check("when a title starts, the family's languages are chosen by the codes in Disney's tracks: Chinese as the simplified one, English without the lines for the deaf", t.name === 'Sample film' && s.path === '/play/entity-film1' && p.picks.join() === '中文 (简体),English', { t, p });
  check("Disney's Skip intro is pressed for them, its Next episode is not", p.skips === 1 && p.nexts === 0 && p.toggles === 0, p);
  said = await told('watch');
  check('a film is told without a detail, with the address of its own page', same({ ...said[0], at: 0, position_s: 0 }, { at: 0, app: 'Disney+', title: 'Sample film', detail: '', picture: WIDE(6), url: AT + 'entity-film1', position_s: 0, duration_s: 120, playing: true }), said);
  await key('ArrowUp'); for (let i = 0; i < 4; i++) await key('ArrowRight', .3); await key('Enter'); await key('ArrowUp', 2); await key('Enter'); await sleep(1.5); p = JSON.parse(await js('JSON.stringify(__p)'));
  check('what the family chooses in the bar afterwards stays', p.picks.join() === '中文 (简体),English,Deutsch', p.picks);
  await js(`window.__playerRoot.querySelector('video').currentTime = 100; window.__playerRoot.querySelector('.ui').insertAdjacentHTML('beforeend', '<skip-overlay><button onclick="__p.skips++; this.parentNode.remove()">跳過</button></skip-overlay>')`);
  await sleep(2.2); p = JSON.parse(await js('JSON.stringify(__p)'));
  check('what Disney offers to skip in the second half is left alone: the credits', p.skips === 1, p);
  await key('ArrowRight', 2); await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(.3);
  const early = await told('sleep');
  await js(`window.__playerRoot.querySelector('video').currentTime = 117`); await sleep(4.5); slept = await told('sleep'); said = await told('watch');
  check('When this ends: the film runs to its end, then nothing plays and HomeCore turns the TV off a minute later', !early.length && slept.length === 1 && slept[0].minutes === 1 && await js(`window.__playerRoot.querySelector('video').paused`) && await js('location.pathname') === '/play/entity-film1'
    && said.at(-1).playing === false && said.at(-1).position_s >= 118, { early, slept, said: said.slice(-2) });
  await key('Escape'); await key('Escape'); await sleep(2); s = await state();
  check("Back: the bar closes, then the film's page; the TV is not asked to turn off a second time", s.view === 'title' && await js(`document.querySelector('#title .info h1').textContent`) === 'Sample film' && (await told('sleep')).length === 1, s);

  // From HomeCore: the end of the address says what to do
  await js(`sessionStorage.prefs = ${JSON.stringify(JSON.stringify({ ...PREFS, audio: 'de', subtitles: 'off' }))}`); await forget(); let homes = (await state()).home;
  await go('/browse/entity-series2#homecore-watch', 7); s = await state(); p = JSON.parse(await js('JSON.stringify(__p)'));
  let views = await js('__views.join()');
  check('#homecore-watch: the title plays at once where Disney left it, without a key and without a page of ours before it', s.path === '/play/entity-b2e2' && !s.on && views === 'message opening' && !await js(`window.__playerRoot.querySelector('video').paused`), { s, views });
  said = await told('watch'); h = await told('health');
  check('Disney went on in season 2: its episodes are found, HomeCore hears the season and the episode', same({ ...said[0], at: 0, position_s: 0 }, { at: 0, app: 'Disney+', title: 'Sample long series', detail: 'Season 2, episode 2', picture: WIDE(8), url: AT + 'entity-series2', position_s: 0, duration_s: 120, playing: true })
    && h.length === 1 && h[0].ok && h[0].signed_in, { said, h });
  check("the family's choices that were there at the start: German without the description of the picture, subtitles off", p.picks.join() === 'Deutsch,Off', p.picks);
  await key('ArrowUp'); await sleep(.3);
  check('the bar knows the next episode of that season', (await bar()).includes(',Next episode,Episodes,'), await bar());
  await key('Escape'); await key('Escape'); await sleep(1.5); s = await state(); said = await told('watch');
  check('Back in that player goes to HomeCore: paused, and HomeCore hears where it stopped', s.home === homes + 1 && s.path === '/play/entity-b2e2' && await js(`window.__playerRoot.querySelector('video').paused`) && said.at(-1).playing === false && said.at(-1).position_s >= 30, { s, said: said.slice(-2) });
  await js(`sessionStorage.removeItem('prefs')`);
  await go('/browse/entity-locked1#homecore-watch', 4); s = await state(); t = JSON.parse(await page());
  check('a title that is not in the plan does not start: its page says why', s.on && s.view === 'title' && s.path === '/browse/entity-locked1' && t.status === 'Not in your plan' && t.buttons.join() === 'Trailer', t);
  await go('/browse/entity-gone1#homecore-watch', 4); s = await state();
  check('a title that Disney no longer has: its page says so', s.on && s.view === 'title' && await js(`document.querySelector('#title .info .status').textContent`) === 'Disney+ does not have this any more. Press Back.', s);
  await forget(); await go('/browse/entity-film1?out#homecore-watch', 3); s = await state(); h = await told('health');
  check('nobody is signed in: the sign-in page, and HomeCore hears it', s.view === 'signin' && h.length === 1 && h[0].signed_in === false && h[0].reason === 'Nobody is signed in to Disney+', { s, h });
  await forget(); await go('/account', 3); s = await state(); h = await told('health');
  check("an address this screen does not draw: Disney's own page, and HomeCore hears why", !s.on && h.length === 1 && same({ ...h[0], at: 0 }, { at: 0, app: 'Disney+', ok: false, signed_in: true, reason: 'Disney+ opened a page of its own' }), { s, h });
  await forget(); await go('/home#homecore-search=sample%20words', 4); s = await state(); views = await js('__views.join()');
  check('#homecore-search: the search of this screen with the words and their results, no Home before it', s.view === 'search' && s.at === 'Search' && s.focus === 'Sample series' && views === 'message opening,search' && asked.includes('GET search?query=sample+words')
    && await js(`document.querySelector('#field b').textContent`) === 'sample words' && await js('localStorage.homecoreSearches') === '["A"]' && (await told('health')).length === 1, { s, views });
  await key('Escape'); s = await state(); const onLine = s.focus; await key('Escape'); await sleep(1.5); s = await state();
  check('Back from there: the line at the top, then Home', onLine === 'Search' && s.view === 'shelf' && s.focus === 'Home' && s.at === 'Home', { onLine, s });

  // The nightly look of background.js: a tab behind the others, hidden and silent, where timers are slow and nothing is painted
  const night = await link((await cmd('Target.createTarget', { url: 'about:blank', background: true })).targetId);
  await night('Page.enable'); await night('Fetch.enable', { patterns: [{ urlPattern: 'https://disney.images.edge.bamgrid.com/*' }] }); await night('Page.addScriptToEvaluateOnNewDocument', { source: INJECT });
  await night('Page.navigate', { url: `http://127.0.0.1:${PORT}/home#homecore-check` }); await sleep(12);
  const dark = JSON.parse((await night('Runtime.evaluate', { returnByValue: true, expression: `JSON.stringify({ seen: document.visibilityState, told: JSON.parse(sessionStorage.told ?? '[]'), view: document.querySelector('#view > *')?.id,
    rows: document.querySelectorAll('#shelf > section').length, still: [...document.querySelectorAll('video')].every(v => v.paused) })` })).result.value);
  const refused = (await night('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: `document.createElement('video').play().then(() => 'played', e => e.name)` })).result.value;
  check("#homecore-check in a hidden tab: the first page is built from Disney's data, and HomeCore hears once that all is well", dark.seen === 'hidden' && dark.view === 'shelf' && dark.rows >= 4 && dark.told.length === 1
    && same({ ...dark.told[0], at: 0 }, { name: 'health', at: 0, app: 'Disney+', ok: true, signed_in: true, reason: '' }), dark);
  check("nothing plays there: Disney's preview stays still and no film can start", dark.still && refused === 'NotAllowedError', { still: dark.still, refused });
  await cmd('Target.closeTarget', { targetId: (await (await fetch('http://127.0.0.1:9391/json/list')).json()).find(t => t.url.endsWith('#homecore-check'))?.id });

  // Keys while the first page still says "Opening Disney+…"
  homes = (await state()).home; slow = 1500; await go('/home', 1); const pressed = Date.now() / 1000;
  const opening = await js(`document.querySelector('#view .message')?.textContent`);
  await press('ArrowDown'); await press('Enter'); await press('Escape'); await sleep(.3); const backWorks = (await state()).home === homes + 1;
  slow = 0; for (let i = 0; i < 40 && (await state()).view !== 'shelf'; i++) await sleep(.5);
  await press('Enter', pressed); await sleep(1); s = await state();
  check('keys pressed while the first page still says "Opening Disney+…" do nothing, also when they arrive after it is drawn; Back still works', opening === 'Opening Disney+…' && backWorks && s.view === 'shelf' && s.focus === 'More details' && s.path === '/home', { opening, backWorks, s });
  await key('Enter'); await sleep(1.5); s = await state();
  check('a key pressed once the page is drawn works', s.view === 'title', s);

  // Pages opened by themselves, and a sign-in token that ran out
  await go('/browse/entity-film1'); t = JSON.parse(await page()); s = await state();
  check("a title's own address, the one HomeCore keeps: its page", s.view === 'title' && /2019.*PG-13.*1 h 35 min.*Adventure/.test(t.meta) && t.buttons.join() === 'Play,Trailer' && asked.at(-1).startsWith('GET page/entity-film1'), t);
  await key('Escape'); await sleep(1.5); s = await state();
  check('Back from it goes to Home', s.view === 'shelf' && s.rows >= 4, s);
  await go('/browse/brand-1'); s = await state();
  check("another address of Disney's: its page through Disney's deeplink, as rows", s.view === 'shelf' && s.rows === 2 && s.focus === 'Sample title 8.0' && asked.includes('GET page/brand-1?enhancedContainersLimit=15&limit=15'), s);
  await go('/play/entity-film1', 3); s = await state();
  check('the player opened by its address', !s.on && s.path === '/play/entity-film1', s);
  await key('Escape'); await sleep(3); s = await state();
  check('Back from it: Home', s.path === '/home' && s.view === 'shelf', s);
  expire = true; await key('ArrowDown', 2); await key('Enter'); await sleep(5); s = await state(); t = JSON.parse(await page());
  check("a token that ran out: Disney's page starts again, the title opens", unauthorised === 1 && s.view === 'title' && t.name === 'Sample title 1.0', { s, unauthorised });
  const status = await js('JSON.stringify(window.__homecoreDisney)');
  check('the status for the Pi names the questions, never the header', /"learnt":\["deeplink","page"/.test(status) && !/SAMPLE|Bearer/.test(status), status);
  check('the Pi is not offered AV1 or HEVC, H.264 stays', !await js(`MediaSource.isTypeSupported('video/mp4; codecs="av01.0.08M.10"') || MediaSource.isTypeSupported('video/mp4; codecs="hvc1.2.4.L153.B0"')`) && await js(`MediaSource.isTypeSupported('video/mp4; codecs="avc1.4D401E"')`), '');
} finally { ws?.close(); chrome.kill(); server.close(); await sleep(1); fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
console.log(results.every(Boolean) ? `ALL ${results.length} PASSED` : `${results.filter(x => !x).length} OF ${results.length} FAILED`);
process.exit(results.every(Boolean) ? 0 : 1);
