// Tests the wiring between websites and HomeCore in the TV's extension (background.js, content.js, home.js, notice.js, youtube.js) in a real
// browser with the extension loaded. The websites are small pages of this test under the services' real host names: every name leads to
// this computer, nothing goes out. They say what a streaming screen would say. The screens of the services have their own tests and are
// left out of the extension here. HomeCore is the trial copy if a new one runs on port 8000 (python dev.py 8000 in apps/api), otherwise a
// stand-in here that speaks the same API. Only the stand-in can turn the children's time forward, talk like the remote and count the beats,
// so the trial copy gets fewer checks.
// node tests/extension-plumbing.mjs      About 4 minutes. Needs Chrome for Testing (Playwright's) and openssl, uses ports 8000 and 9417. TEST_DIR: where its temporary folder goes.
import http from 'node:http'; import https from 'node:https'; import fs from 'node:fs'; import os from 'node:os'; import crypto from 'node:crypto'; import { spawn, execFileSync } from 'node:child_process';
const ROOT = new URL('../', import.meta.url).pathname, DIR = fs.mkdtempSync((process.env.TEST_DIR || os.tmpdir()) + '/plumbing-'), PORT = 9417, HOME = 'http://localhost:8000/', API = 'http://127.0.0.1:8000/api/';
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const sleep = s => new Promise(r => setTimeout(r, s * 1000)), now = () => Date.now() / 1000;
const until = async (f, seconds = 5) => { for (const end = Date.now() + seconds * 1000; ;) { const v = await f(); if (v || Date.now() > end) return v; await sleep(.2); } };

// The extension as deploy.sh installs it, without the screens of the services and their keyboard: they would draw over the pages of this test
const SCREENS = ['netflix.js', 'appletv.js', 'primevideo.js', 'disneyplus.js', 'keys.js'];
fs.cpSync(ROOT + 'apps/tv-ui/extension', DIR + '/extension', { recursive: true }); fs.copyFileSync(ROOT + 'apps/tv-ui/ui/fonts/MonaSans.ttf', DIR + '/extension/MonaSans.ttf');
const manifest = JSON.parse(fs.readFileSync(DIR + '/extension/manifest.json'));
manifest.content_scripts = manifest.content_scripts.filter(c => !c.js?.some(f => SCREENS.includes(f)));
fs.writeFileSync(DIR + '/extension/manifest.json', JSON.stringify(manifest));

// HomeCore's stand-in: the calls and the state of apps/api/watch.py, tvtime.py and family.py that the extension uses, and the connection of homecore.py.
// The time of the day counts only what came from the shelf here (minutes, used_s), the timer everybody (timer: seconds left).
const real = await fetch(API + 'state').then(r => r.ok && r.json(), () => false);
if (real && (real.watch.checked || real.watch.recent.length)) { fs.rmSync(DIR, { recursive: true }); console.log('The trial copy on port 8000 has been used. Start it again, its data are new each time.'); process.exit(1); }
const fake = { recent: [], shelf: [], minutes: 0, used_s: 0, timer: null, session: false, prefs: { audio: '', subtitles: '', skip_intro: false }, health: {}, checked: null, bedtime: null, verdict: 'ok' };
const got = [], said = [], sockets = new Set();     // every call with its body, and every word on the connection with its time
function timeOf() {
  const left = fake.minutes ? fake.minutes * 60 - fake.used_s : null, limited = left !== null && fake.session, ends = [fake.timer, limited ? left : null].filter(v => v !== null);
  return { stop: fake.timer !== null && fake.timer <= 0 ? 'timer' : limited && left <= 0 ? 'limit' : null, left_s: ends.length ? Math.max(0, Math.min(...ends)) : null };
}
const stateOf = () => ({ network: { verdict: fake.verdict }, dashboard: { apps: [], family_mode: false }, family: { days: null, bedtime: fake.bedtime, now: now() }, tvtime: timeOf(),
  watch: { recent: fake.recent, shelf: fake.shelf, today_s: 0, session: { shelf: fake.session }, prefs: fake.prefs, health: fake.health, checked: fake.checked } });
const frame = text => { const b = Buffer.from(text), n = b.length; return Buffer.concat([n < 126 ? Buffer.from([129, n]) : Buffer.from([129, 126, n >> 8, n & 255]), b]); };
const tell = (message = stateOf()) => { for (const s of sockets) s.write(frame(JSON.stringify(message))); };
const has = (b, fields) => fields.split(' ').every(f => b[f] !== undefined), address = a => /^https:\/\/[A-Za-z0-9.-]+([/?#][^\s\\]*)?$/.test(a);
const CALLS = {                                       // each with what the real one refuses, and what it does
  'POST watch/now': [b => has(b, 'app title detail url playing') && (b.picture === '' || address(b.picture)) && [b.position_s, b.duration_s].every(v => typeof v === 'number' && v >= 0),
    b => { fake.recent = [...(b.picture ? [{ app: b.app, title: b.title, detail: b.detail, picture: b.picture, url: b.url, left_s: Math.max(0, b.duration_s - b.position_s), at: now() }] : []), ...fake.recent.filter(r => r.url !== b.url)]; }],
  'PUT watch/shelf': [b => has(b, 'app title url') && address(b.picture), b => { const n = fake.shelf.length; fake.shelf = fake.shelf.filter(p => p.url !== b.url); if (fake.shelf.length === n) fake.shelf.push({ id: n + 1, app: b.app, title: b.title, picture: b.picture, url: b.url }); }],
  'POST watch/health': [b => has(b, 'app ok signed_in reason'), ({ app, ...rest }) => { fake.health[app] = { ...rest, at: now() }; }],
  'POST watch/checked': [() => true, () => { fake.checked = now(); }],
  'PUT watch/prefs': [() => true, b => Object.assign(fake.prefs, b)],
  'PUT family/bedtime': [b => has(b, 'minutes'), b => { fake.bedtime = b.minutes ? now() + b.minutes * 60 : null; }],
  'POST phone/type': [b => has(b, 'text enter'), b => tell({ typed: b })],
};
const homecore = real ? null : http.createServer((q, r) => {
  let text = ''; q.on('data', c => text += c); q.on('end', () => {
    const call = `${q.method} ${q.url.slice(5)}`, body = text ? JSON.parse(text) : {}, [fine, run] = CALLS[call] ?? [];
    if (!q.url.startsWith('/api/')) return r.setHeader('content-type', 'text/html').end('<!doctype html><title>HomeCore stand-in</title>');
    r.setHeader('content-type', 'application/json');
    if (call === 'GET state') return r.end(JSON.stringify(stateOf()));
    got.push({ call, body });
    if (run && !fine(body)) return r.writeHead(422).end('{}');
    if (run) { run(body); tell(); }
    r.end(call === 'GET ads' ? '{"on":false}' : '{}');
  });
}).on('upgrade', (q, socket) => {
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
  sockets.add(socket); socket.write(frame(JSON.stringify(stateOf())));
  socket.on('data', d => { for (let i = 0; i + 6 <= d.length;) { const n = d[i + 1] & 127, mask = d.subarray(i + 2, i + 6); if ((d[i] & 15) === 1) said.push({ text: Buffer.from(d.subarray(i + 6, i + 6 + n).map((b, j) => b ^ mask[j % 4])).toString(), at: now() }); i += 6 + n; } });
  socket.on('close', () => sockets.delete(socket)).on('error', () => { });
}).listen(8000, '127.0.0.1');
const state = async () => (await fetch(API + 'state')).json();
const put = (path, body, method = 'PUT') => fetch(API + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const type = (text, enter) => put('phone/type', { text, enter }, 'POST');      // what a phone does
const beats = (from, to = now()) => said.filter(s => s.text === 'beat' && s.at > from && s.at <= to).length;

// The websites. A streaming service answers the nightly check like its screen would, unless it is the silent one.
let silent = 'www.netflix.com', broken;
const screen = host => `<!doctype html><title>${host}</title><body><script>
if (location.hash === '#homecore-check' && ${host !== silent}) setTimeout(() => dispatchEvent(new CustomEvent('homecore-health', { detail: JSON.stringify({ app: 'A page cannot choose this', ok: true, signed_in: true, reason: '' }) })), 500);
</script>`;
const film = (title, more = {}) => JSON.stringify({ app: 'A page cannot choose this', title, detail: '', picture: 'https://www.netflix.com/sample.jpg', url: `https://www.netflix.com/title/${title.length}`, position_s: 60, duration_s: 600, playing: true, ...more });
// YouTube's TV page, as far as youtube.js uses it (2026-12-21): the player knows the film's id and the time, but neither its title nor the playlist
const YOUTUBE = `<!doctype html><title>YouTube stand-in</title><body><div class="html5-video-player"></div><video></video><script>
let t = 40, playing = 1;
Object.assign(document.querySelector('.html5-video-player'), { getVideoData: () => ({ video_id: new URLSearchParams(location.hash.split('?')[1]).get('v'), title: '', author: '' }), getPlaylistId: () => null,
  getPlayerState: () => playing, getCurrentTime: () => t, getDuration: () => 600 });
navigator.mediaSession.metadata = new MediaMetadata({ title: 'Sample video', artist: 'Sample channel' });
window.pause = at => { t = at; playing = 2; document.querySelector('video').dispatchEvent(new Event('pause')); };
</script>`;
const MUSIC = `<!doctype html><title>Music stand-in</title><body><script>
window.did = []; addEventListener('homecore-do', e => did.push(e.detail));
let tone; window.hum = on => { tone?.close(); tone = on ? new AudioContext() : null; if (on) { const o = tone.createOscillator(), quiet = tone.createGain(); quiet.gain.value = .001; o.connect(quiet).connect(tone.destination); o.start(); } };
</script>`;
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', DIR + '/key.pem', '-out', DIR + '/cert.pem', '-days', '2', '-subj', '/CN=homecore-test'], { stdio: 'ignore' });
const sites = https.createServer({ key: fs.readFileSync(DIR + '/key.pem'), cert: fs.readFileSync(DIR + '/cert.pem') }, (q, r) => {
  const host = q.headers.host.split(':')[0];
  if (host === broken) return q.socket.destroy();
  r.setHeader('content-type', 'text/html');
  r.end(q.url === '/frame' ? `<!doctype html><script>dispatchEvent(new CustomEvent('homecore-watch', { detail: ${JSON.stringify(film('From a frame'))} }))</script>`
    : q.url === '/box' ? '<!doctype html><input>'
    : host === 'www.youtube.com' ? YOUTUBE : host === 'open.spotify.com' ? MUSIC : host === 'www.example.org' ? '<!doctype html><title>Another site</title>' : screen(host));
});
await new Promise(ok => sites.listen(0, '127.0.0.1', ok));

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${DIR}/profile`, '--window-size=1920,1080', '--no-first-run', '--password-store=basic', '--autoplay-policy=no-user-gesture-required',
  `--load-extension=${DIR}/extension`, '--no-proxy-server', '--ignore-certificate-errors', `--host-resolver-rules=MAP * 127.0.0.1:${sites.address().port}, EXCLUDE localhost, EXCLUDE 127.0.0.1`, HOME], { stdio: 'ignore' });
let ws, n = 0; const w = new Map(), results = [];
const cmd = (method, params = {}, sessionId) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
const session = async t => (await cmd('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId;
const attach = async find => session(await until(async () => (await cmd('Target.getTargets')).targetInfos.find(find), 15));
const run = async (x, session) => { const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }, session); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
const check = (what, ok, seen) => { results.push(!!ok); console.log(ok ? 'PASS' : 'FAIL', what, ok ? '' : JSON.stringify(seen)); };
all: try {
  for (let i = 0; i < 40 && !ws; i++) { try { ws = new WebSocket((await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()).webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); } catch { ws = undefined; await sleep(.5); } }
  ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m); };
  const page = await attach(t => t.type === 'page' && t.url.startsWith(HOME));
  const worker = await until(async () => {             // the browser has service workers of its own
    for (const t of (await cmd('Target.getTargets')).targetInfos.filter(t => t.type === 'service_worker')) { const s = await session(t); if (await run('chrome.runtime.getManifest().name', s) === manifest.name) return s; }
  }, 15);
  const js = x => run(x, page), inWorker = x => run(x, worker);
  await inWorker('Date.prototype.getHours = () => 12, 1');      // the clock of the nightly check: noon, until this test makes it night
  await inWorker('BEHIND = 1e8');                      // HomeCore's page does not wait behind the apps yet, the last checks are about that
  const tabs = async () => JSON.parse(await inWorker(`chrome.tabs.query({}).then(all => JSON.stringify(all.map(t => ({ url: t.url || t.pendingUrl || '', there: !!t.url, active: t.active, muted: t.mutedInfo.muted, audible: t.audible }))))`));
  const front = async () => (await tabs()).find(t => t.active)?.url, checking = async () => (await tabs()).filter(t => t.url.endsWith('#homecore-check'));
  const open = async url => { await cmd('Page.navigate', { url }, page); await until(() => js(`document.readyState === 'complete' && location.host === '${new URL(url).host}'`)); };
  const send = (name, detail, more = '') => js(`dispatchEvent(new CustomEvent('homecore-${name}', { detail: ${JSON.stringify(typeof detail === 'string' ? detail : JSON.stringify(detail))} }))${more}`);
  const heard = async name => JSON.parse(await js(`JSON.stringify(heard.filter(h => h[0] === 'homecore-${name}').map(h => JSON.parse(h[1])))`));
  const shown = async words => JSON.stringify(await cmd('DOM.getDocument', { depth: -1, pierce: true }, page)).includes(words);      // also inside the notice, which no page can read
  await cmd('Page.enable', {}, page);
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `window.heard = []; for (const name of ['homecore-prefs', 'homecore-typed', 'homecore-talk']) addEventListener(name, e => heard.push([name, e.detail]));` }, page);   // listens from the start, as a screen does
  if (!real) await until(() => sockets.size);
  console.log(real ? 'HomeCore: the trial copy on port 8000' : 'HomeCore: the stand-in of this test');

  // Music waits in its own tab behind HomeCore
  await inWorker(`chrome.tabs.create({ url: 'https://open.spotify.com/', active: false }).then(() => 1)`);
  const music = await attach(t => t.type === 'page' && t.url.startsWith('https://open.spotify.com/'));
  const paused = async () => JSON.parse(await run('JSON.stringify(did)', music)).filter(d => d === 'pause').length;

  // A streaming screen
  for (const p of (await state()).watch.shelf) await fetch(`${API}watch/shelf/${p.id}`, { method: 'DELETE' });      // what an earlier run left in the trial copy
  await put('watch/prefs', { audio: 'de', subtitles: 'off', skip_intro: true }); await sleep(.5);
  await open('https://www.netflix.com/browse');
  const sounds = (await state()).dashboard.sounds !== false, wanted = { audio: 'de', subtitles: 'off', skip_intro: true, sounds, evening: true, shelf: [], over: false };
  let kept = await until(() => js('document.documentElement.dataset.homecorePrefs')), prefs = await heard('prefs');
  check('a page has the prefs at its start, in the event and on its top element', kept === JSON.stringify(wanted) && JSON.stringify(prefs[0]) === kept, { kept, prefs });
  check('another app still pauses the music behind it', await until(paused) === 1, await paused());
  if (!real) check('the connection says whether the page in front takes words: deaf over HomeCore, hears over a streaming app', said[0].text === 'deaf' && said.findLast(s => s.text !== 'beat').text === 'hears', said);

  await send('watch', film('Sample film'));
  let recent = await until(async () => (await state()).watch.recent.find(r => r.title === 'Sample film'));
  check('homecore-watch arrives at /api/watch/now, the name of the app from the address and not from the page', recent?.app === 'Netflix' && recent.left_s === 540, recent);
  const pin = { app: 'A page cannot choose this', title: 'Sample series', picture: 'https://www.netflix.com/sample.jpg', url: 'https://www.netflix.com/title/1' };
  await send('pin', pin);
  let shelf = await until(async () => (await state()).watch.shelf.find(p => p.url === pin.url));
  check('homecore-pin arrives at /api/watch/shelf', shelf?.app === 'Netflix' && shelf.title === 'Sample series', shelf);
  prefs = await until(async () => (await heard('prefs')).find(p => p.shelf.length)); kept = await js('document.documentElement.dataset.homecorePrefs');
  check('after the change the page gets the prefs again, with its pin', JSON.stringify(prefs) === JSON.stringify({ ...wanted, shelf: [pin.url] }) && kept === JSON.stringify(prefs), { prefs, kept });
  await send('health', { app: 'A page cannot choose this', ok: true, signed_in: false, reason: 'Sample reason' });
  let health = await until(async () => (await state()).watch.health.Netflix);
  check('homecore-health arrives at /api/watch/health', health?.ok === true && health.signed_in === false && health.reason === 'Sample reason', health);
  await send('sleep', { minutes: 30 });
  let bedtime = await until(async () => (await state()).family.bedtime);
  await send('sleep', { minutes: 0 });
  check('homecore-sleep arrives at /api/family/bedtime, and 0 switches it off', Math.abs(bedtime - now() - 1800) < 30 && await until(async () => (await state()).family.bedtime === null), bedtime);
  const count = (await state()).watch.recent.length;
  await js(`document.body.append(Object.assign(document.createElement('iframe'), { src: '/frame' }))`); await send('watch', 'not JSON'); await sleep(1.5);
  check('what a frame of the page says, or what is no JSON, is dropped', !(await state()).watch.recent.some(r => r.title === 'From a frame') && (await state()).watch.recent.length === count, (await state()).watch.recent);
  await type('sample words', true);
  check('words typed on a phone reach the page in front as homecore-typed', JSON.stringify(await until(async () => (await heard('typed'))[0])) === '{"text":"sample words","enter":true}', await heard('typed'));
  await js(`new Promise(ok => document.body.append(Object.assign(document.createElement('iframe'), { src: '/box', onload: ok })))`); await js(`frames[1].document.querySelector('input').focus()`);
  await type('sample name', false);
  check('while a box inside a frame has the focus, the words go to that frame and not to the screen', await until(() => js(`frames[1].heard.join() === 'homecore-typed,{"text":"sample name","enter":false}'`)) && (await heard('typed')).length === 1, [await js('frames[1].heard.join()'), await heard('typed')]);
  if (!real) {
    tell({ talk: { text: 'spoken words' } });
    check('words from the microphone reach it as homecore-talk', (await until(async () => (await heard('talk'))[0]))?.text === 'spoken words', await heard('talk'));
    await send('watch', film('Sample live film', { position_s: -5, duration_s: null, picture: 'data:image/png;base64,AAAA' }));      // null is what JSON makes of a length without end
    const live = (await until(() => got.find(g => g.body.title === 'Sample live film')))?.body;
    check('a report HomeCore would refuse is mended: no length and no position become 0, a picture that is not https is left out', live?.position_s === 0 && live.duration_s === 0 && live.picture === '', live);

    // The children's time
    Object.assign(fake, { minutes: 30, used_s: 1800 }); tell(); await sleep(1.5); 
    check('the time is used up but this did not come from the shelf (a parent watches): the page stays, and its prefs do not say over', (await front()).startsWith('https://www.netflix.com/') && (await heard('prefs')).every(p => !p.over), await heard('prefs'));
    Object.assign(fake, { used_s: 1230, session: true }); tell();
    check('a film from the shelf: the notice 10 minutes before the children\'s time ends', await until(() => shown('TV time ends in 10 minutes')), await shown('TV time ends'));
    fake.used_s = 1800; tell();
    check('and when it is used up the TV goes back to HomeCore', await until(async () => (await front()) === HOME), await front());
    await open('https://www.netflix.com/browse');
    check('a page opened from the shelf after that hears that the time is over', JSON.parse(await until(() => js('document.documentElement.dataset.homecorePrefs')) || '{}').over === true, await js('document.documentElement.dataset.homecorePrefs'));
    tell();
    check('and goes back as well', await until(async () => (await front()) === HOME), await front());
    // A timer is for everybody
    Object.assign(fake, { minutes: 0, used_s: 0, session: false, timer: 290 }); tell();
    await open('https://www.netflix.com/browse'); tell();
    check('a timer with 5 minutes left: the notice, whoever watches', await until(() => shown('TV time ends in 5 minutes')), await shown('TV time ends'));
    fake.timer = 0; tell();
    check('and when it ran out the TV goes back to HomeCore', await until(async () => (await front()) === HOME), await front());
    fake.timer = null; tell();
    Object.assign(fake, { minutes: 0, used_s: 0, session: false }); tell();
  }

  // Another website
  await open('https://www.example.org/');
  await send('watch', film('From another site')); await send('sleep', { minutes: 30 }); await sleep(1.5);
  check('what another website says is dropped', !(await state()).watch.recent.some(r => r.title === 'From another site') && (await state()).family.bedtime === null, await state());
  kept = JSON.parse(await until(() => js('document.documentElement.dataset.homecorePrefs')) || '{}');
  check('another website only hears whether the remote makes sounds', JSON.stringify(kept) === JSON.stringify({ sounds, evening: true }), kept);

  // YouTube's TV page
  await open('https://www.youtube.com/tv#/watch?v=sample0001A&list=PLsample');
  const loaded = now();
  recent = await until(async () => (await state()).watch.recent.find(r => r.app === 'YouTube' && r.left_s === 560), 17);
  check('youtube.js says what plays within 15 s: title, channel, picture, and the address with the playlist', recent?.title === 'Sample video' && recent.detail === 'Sample channel' && recent.picture === 'https://i.ytimg.com/vi/sample0001A/hqdefault.jpg'
    && recent.url === 'https://www.youtube.com/tv#/watch?v=sample0001A&list=PLsample', (await state()).watch.recent[0]);
  await js('pause(100)');
  check('and at once when it pauses', await until(async () => (await state()).watch.recent.some(r => r.app === 'YouTube' && r.left_s === 500)), (await state()).watch.recent[0]);
  await type('sample words', true);
  check('words from a phone open YouTube\'s own search', await until(() => js(`location.hash === '#/search?q=sample%20words'`)), await js('location.hash'));
  if (!real) {
    check('the report of a pause says that nothing plays', got.findLast(g => g.call === 'POST watch/now').body.playing === false, got.at(-1));
    tell({ talk: { text: 'spoken words' } });
    check('words from the microphone too', await until(() => js(`location.hash === '#/search?q=spoken%20words'`)), await js('location.hash'));

    // The beat
    check('beats come while the website in front answers', await until(() => beats(loaded), 17) >= 1, said.slice(-4));
    const hung = now();
    await js('setTimeout(() => { for (const end = Date.now() + 28000; Date.now() < end;); }, 0)'); await sleep(27);
    check('no beat while the page is stuck in a long loop', beats(hung) === 0, said.slice(-4));
    check('and beats again when it answers', await until(() => beats(hung), 20) >= 1, said.slice(-4));
  }

  // The Home key, and the nightly check
  for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 }, page);
  check('the Home key still leads to HomeCore, and the music tab stays', await until(async () => (await front()) === HOME) && (await tabs()).length === 2, await tabs());
  await until(() => js(`document.readyState === 'complete'`));
  const poke = () => put('watch/prefs', { skip_intro: true });      // HomeCore sends its state, as it does every 10 s
  const before = await state(), night = now();
  await poke(); await sleep(2.5);
  check('no check outside the night', (await checking()).length === 0, await tabs());
  await run('hum(true)', music);
  const humming = await until(async () => (await tabs()).some(t => t.audible));
  await inWorker('Date.prototype.getHours = () => 3, 1');
  if (humming) {
    await poke(); await sleep(2.5);
    check('no check while a tab sounds', (await checking()).length === 0, await tabs());
  } else console.log('NOTE this browser does not say that a tab sounds, so that rule is not checked');
  await run('hum(false)', music); await until(async () => !(await tabs()).some(t => t.audible), 10);
  if (!real) {
    fake.verdict = 'domestic_only'; await poke(); await sleep(2.5);
    check('no check while foreign sites do not work: all four would look broken', (await checking()).length === 0, await tabs());
    fake.verdict = 'ok';
  } else if (!['ok', 'slow'].includes((await state()).network?.verdict)) {
    console.log('NOTE foreign sites do not work from this computer, so the trial copy never starts the nightly check: use the stand-in for it');
    break all;
  }
  await poke();
  let hidden = await until(async () => (await checking()).find(t => t.muted));      // muted in the moment after it is made, before its page is there
  check('at night, with HomeCore in front and silence: the first service opens behind it, muted', hidden?.url === 'https://www.netflix.com/browse#homecore-check' && !hidden.active && hidden.muted && await front() === HOME, await tabs());
  await open('https://www.example.org/');
  const closed = await until(async () => (await checking()).length === 0); await sleep(2);
  check('a key that brings another page to the front ends the check: its tab closes, nothing is recorded', closed && (await checking()).length === 0
    && JSON.stringify((await state()).watch.health) === JSON.stringify(before.watch.health) && (await state()).watch.checked === before.watch.checked, { tabs: await tabs(), watch: (await state()).watch });
  silent = 'www.primevideo.com'; broken = 'www.disneyplus.com';
  await inWorker('globalThis.made = [], chrome.tabs.onCreated.addListener(t => made.push(t.pendingUrl)), 1');      // one of them is gone again at once
  const pauses = await paused(), started = now(); let most = 0, bad = 0;
  await open(HOME); await poke();
  for (; now() - started < 80; await sleep(.25)) {
    const all = await tabs(), hidden = all.filter(t => t.url.endsWith('#homecore-check'));
    most = Math.max(most, hidden.length); bad += hidden.some(t => t.active || t.there && !t.muted) || !all.find(t => t.active)?.url.startsWith(HOME);
    if (!hidden.length && (await state()).watch.checked > night) break;
  }
  const after = (await state()).watch, seen = await inWorker('made.join()');
  check('then all four are opened one after the other, each behind HomeCore and muted, and closed again', seen === 'https://www.netflix.com/browse#homecore-check,https://tv.apple.com/#homecore-check,https://www.primevideo.com/#homecore-check,https://www.disneyplus.com/home#homecore-check'
    && most === 1 && !bad && (await checking()).length === 0, { seen, most, bad });
  const failed = (app, reason) => after.health[app]?.ok === false && after.health[app].signed_in === true && after.health[app].reason === reason && after.health[app].at > night;
  check('a service that answers is recorded as it says', ['Netflix', 'Apple TV'].every(a => after.health[a]?.ok === true && after.health[a].at > night), after.health);
  check('one that stays silent for 60 s is recorded with "It did not answer"', failed('Prime Video', 'It did not answer') && now() - started > 60, after.health);
  check('one whose page does not load is recorded with "The page did not load"', failed('Disney+', 'The page did not load'), after.health);
  check('at the end /api/watch/checked is called', after.checked > night, after.checked);
  check('the check does not pause the music', await paused() === pauses, await paused());
  if (!real) check('beats go on during the check, HomeCore\'s own page answers them', beats(started) >= 3, said.slice(-6));
  await poke(); await sleep(2.5);
  check('and no second check in the same night', (await checking()).length === 0, await tabs());

  // The quick menu: Play/Pause held on the remote, F9 here
  if (!real) {
    broken = silent = ''; await open('https://www.netflix.com/browse');
    const key = async (name, code, session = page) => { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code }, session); await sleep(.25); };
    const calls = path => got.filter(g => g.call === 'PUT ' + path).map(g => JSON.stringify(g.body)).join();
    await js(`window.keys = []; addEventListener('keydown', e => keys.push(e.key)); 1`); tell(); await sleep(.3);
    await key('F9', 120);
    check('Play/Pause held opens the quick menu over the page', await until(() => shown('TV time has no timer')), await shown('TV'));
    await key('Enter', 13); check('OK on the clock: the apps end in 15 minutes', calls('tvtime/timer') === '{"minutes":15}' && await shown('TV time ends in 15 min'), calls('tvtime/timer'));
    await key('Enter', 13); await key('ArrowRight', 39); await key('Enter', 13); check('again, 30 minutes; next to it the TV goes off in 15', calls('tvtime/timer').endsWith('{"minutes":30}') && calls('family/bedtime').endsWith('{"minutes":15}') && await shown('TV goes off in 15 min'), [calls('tvtime/timer'), calls('family/bedtime')]);
    if (process.env.PICTURE) fs.writeFileSync(process.env.PICTURE, Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' }, page)).data, 'base64'));
    await key('ArrowRight', 39); await key('Enter', 13); check('and the sounds of the remote go off', calls('dashboard').endsWith('{"sounds":false}'), calls('dashboard'));
    check('the page got none of these keys', await js('keys.join()') === '', await js('keys.join()'));
    await key('Escape', 27); await sleep(.4); await key('ArrowLeft', 37);
    check('Back closes only the menu, then the page has its keys again', !await shown('Sounds of the remote') && await js('keys.join()') === 'ArrowLeft' && (await front()).startsWith('https://www.netflix.com'), [await js('keys.join()'), await front()]);
    await js(`dispatchEvent(new CustomEvent('homecore-quick', { detail: 'F9' })); dispatchEvent(new KeyboardEvent('keydown', { key: 'F9' })); 1`); await sleep(.5);
    check('a page cannot open it', !await shown('TV time '), 0);
    await put('family/bedtime', { minutes: 0 });
  }

  // An app stays loaded behind HomeCore, and HomeCore waits behind an app
  if (!real) {
    await inWorker('Date.prototype.getHours = () => 12, BEHIND = 700');
    const at = async url => (await tabs()).find(t => t.url.startsWith(url)), apps = async () => (await tabs()).filter(t => /netflix|disney|youtube/.test(t.url));
    broken = silent = ''; await open('https://www.netflix.com/browse'); await js('window.mark = 7');
    check('while an app is open HomeCore loads behind it', (await until(() => at(HOME)))?.active === false && (await front()).startsWith('https://www.netflix.com'), await tabs());
    const home = await attach(t => t.type === 'page' && t.url.startsWith(HOME)), homeKey = async () => { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 }, page); };
    const waiting = () => run('document.documentElement.dataset.ready', home), openIt = () => run(`dispatchEvent(new CustomEvent('homecore-do', { detail: 'open' }))`, home);
    await inWorker('connect()'); await sleep(.5);      // as after a start: the scripts come a second time
    await run('window.mark = 8', home); await homeKey();
    check('the Home key changes to it, nothing is loaded again', await until(async () => await front() === HOME) && await run('window.mark', home) === 8, await tabs());
    check('the app stays behind it, muted, and HomeCore knows which one', (await until(async () => (await at('https://www.netflix.com'))?.muted && await waiting() === 'Netflix')) === true, [await tabs(), await waiting()]);
    for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'F9', code: 'F9', windowsVirtualKeyCode: 120 }, home);
    const over = async () => (JSON.stringify(await cmd('DOM.getDocument', { depth: -1, pierce: true }, home)).match(/TV time has no timer/g) ?? []).length;
    check('the quick menu opens over HomeCore too, once', await until(async () => await over() === 1), await over());
    for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, home);
    const stops = await paused(); await openIt();
    check('its tile brings it back as it was, with sound, and the music pauses', await until(async () => (await front()).startsWith('https://www.netflix.com')) && !(await at('https://www.netflix.com')).muted && await js('window.mark') === 7 && await until(async () => await paused() === stops + 1), await tabs());
    await homeKey(); await until(async () => await front() === HOME); await openIt(); await until(async () => (await front()).startsWith('https://www.netflix.com'));
    fake.timer = 0; tell();
    check('when TV time is over it closes and does not stay', await until(async () => await front() === HOME && !(await apps()).length) && await until(async () => await waiting() === ''), [await tabs(), await waiting()]);
    fake.timer = null; tell();
    await cmd('Page.navigate', { url: 'https://www.disneyplus.com/home' }, home);      // a tile, as app.js opens it
    const second = await until(async () => { const l = await tabs(); return l.some(t => t.url === HOME) && l.find(t => t.active)?.url.startsWith('https://www.disneyplus.com') && l; });
    check('an app opened from HomeCore takes its place, and a new page of HomeCore waits behind it', !!second, await tabs());
    await cmd('Page.enable', {}, home); for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 }, home);
    await until(async () => await front() === HOME); const later = await attach(t => t.type === 'page' && t.url.startsWith(HOME));
    await cmd('Page.navigate', { url: 'https://www.netflix.com/browse' }, later);
    check('only one app stays: the next one closes the one before', await until(async () => (await front()).startsWith('https://www.netflix.com') && (await apps()).length === 1), await tabs());
    await until(() => at(HOME)); broken = 'www.netflix.com'; await cmd('Page.navigate', { url: 'https://www.netflix.com/title/1' }, later);
    check('an app that stops loading leads to HomeCore with the reason, once', await until(async () => (await front())?.startsWith(HOME) && (await tabs()).filter(t => t.url.startsWith(HOME)).length === 1), await tabs());
  }
} finally {
  chrome.kill(); sites.close(); homecore?.close(); for (const s of sockets) s.destroy();
  await sleep(1); fs.rmSync(DIR, { recursive: true, force: true });
}
console.log(results.every(Boolean) ? `ALL ${results.length} PASSED` : `${results.filter(r => !r).length} OF ${results.length} FAILED`);
process.exit(results.every(Boolean) ? 0 : 1);
