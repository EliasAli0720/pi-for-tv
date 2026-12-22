// Tests HomeCore's own page with the remote's keys, on the real backend with a throwaway database and a small test film: coming back from an app,
// a restart of the backend, Continue with its pictures, long lists, a setting, TV time with an own film, and the parents' code.
// node tests/home-screen.mjs      About 2 minutes. Needs Chrome for Testing (Playwright's), ffmpeg, and uv or PYTHON=<a python with fastapi, uvicorn,
// wsproto or websockets, segno, python-dateutil and pillow>. Uses ports 8113 and 9418. TEST_DIR: where its temporary folder goes.
import fs from 'node:fs'; import os from 'node:os'; import { spawn, execFileSync } from 'node:child_process'; import { DatabaseSync } from 'node:sqlite';
const ROOT = new URL('../', import.meta.url).pathname, DIR = fs.mkdtempSync((process.env.TEST_DIR || os.tmpdir()) + '/home-'), PORT = 9418, U = 'http://localhost:8113/';
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 6000) => { for (const end = Date.now() + ms; ;) { const v = await f(); if (v || Date.now() > end) return v; await sleep(150); } };
let bad = 0, n = 0, server, chrome;
const check = (what, ok, saw) => { n++; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', what, ok ? '' : JSON.stringify(saw)); };

for (const f of ['Movies', 'Music', 'Photos', 'Family videos']) fs.mkdirSync(`${DIR}/media/${f}`, { recursive: true });
fs.mkdirSync(DIR + '/data');
execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=300', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', DIR + '/media/Movies/Test film.mp4']);      // without sound: a browser without a sound card does not play it otherwise
const RUN = `import sys, uvicorn; sys.path.insert(0, '.'); import homecore
homecore.system.health = lambda: {'temp_c': 0, 'memory_used_pct': 0, 'disk_free_gb': 0, 'uptime_s': 0}
uvicorn.run(homecore.app, host='127.0.0.1', port=8113, log_level='error')`;
const [cmd, ...args] = process.env.PYTHON ? [process.env.PYTHON] : ['uv', 'run', '--offline', ...['fastapi', 'uvicorn', 'wsproto', 'segno', 'python-dateutil<3', 'pillow'].flatMap(p => ['--with', p]), 'python'];
const up = async () => { server = spawn(cmd, [...args, '-c', RUN], { cwd: ROOT + 'apps/api', detached: true, stdio: 'ignore', env: { ...process.env, STATE_DIRECTORY: DIR + '/data', HOMECORE_MEDIA: DIR + '/media' } }); return until(() => fetch(U + 'api/state').then(r => r.ok, () => false), 60000); };
const down = () => { try { process.kill(-server.pid, 'SIGKILL'); } catch { } };
const api = (method, path, body) => fetch(U + 'api/' + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const end = code => { down(); chrome?.kill(); setTimeout(() => { fs.rmSync(DIR, { recursive: true, force: true }); process.exit(code); }, 500); };
if (await fetch(U).catch(() => null)) { console.log('Something else already answers on port 8113. Stop it first'); fs.rmSync(DIR, { recursive: true }); process.exit(1); }
if (!await up()) { console.log('The backend did not start'); end(1); await sleep(2000); }

chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${DIR}/profile`, '--no-first-run', '--mute-audio', '--no-proxy-server', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const tab = await until(() => fetch(`http://127.0.0.1:${PORT}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page'), () => null), 15000);
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let id = 0; const waiting = new Map(), errors = new Set();
ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m.result); if (m.method === 'Runtime.exceptionThrown') errors.add(m.params.exceptionDetails.exception?.description?.split('\n')[0]); };
const cdp = (method, params = {}) => new Promise(r => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async expression => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
const KEYS = { Up: ['ArrowUp', 38], Down: ['ArrowDown', 40], Left: ['ArrowLeft', 37], Right: ['ArrowRight', 39], OK: ['Enter', 13], Back: ['Escape', 27], Home: ['Home', 36] };
async function press(name, wait = 420, held = false) {
  const [key, windowsVirtualKeyCode] = KEYS[name], k = { key, code: key, windowsVirtualKeyCode };
  await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...k, autoRepeat: held }); if (!held) await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
  await sleep(wait);
}
const go = async (url, wait) => { await cdp('Page.navigate', { url }); await sleep(wait); };
const has = selector => js(`!!document.querySelector(${JSON.stringify(selector)})`), text = selector => js(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);
const lines = () => js(`[...document.querySelectorAll('#lines button')].map(b => b.textContent).join(' | ')`), chosen = () => text('#lines .on');
const section = async name => { await press('Home', 500); await press('Back', 300); for (let i = 0; i < 6 && await text('nav .on') !== name; i++) await press('Right', 300); await press('Down', 300); };
async function line(start) {                         // goes to the line that begins like this
  for (let i = 0; i < 20; i++) {
    const [want, now] = JSON.parse(await js(`(() => { const l = [...document.querySelectorAll('#lines button')]; return JSON.stringify([l.findIndex(b => b.textContent.startsWith(${JSON.stringify(start)})), l.findIndex(b => b.classList.contains('on'))]); })()`));
    if (want < 0 || want === now) return want >= 0;
    await press(now < 0 || want > now ? 'Down' : 'Up', 220);
  }
}
await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });

for (const [app, title, detail, url] of [['Netflix', 'First film', '', 'https://www.netflix.com/title/1'], ['Disney+', 'Second series', 'Season 1, episode 2', 'https://www.disneyplus.com/browse/entity-1']])
  await api('POST', 'watch/now', { app, title, detail, url, picture: `https://img.example.com/${title[0]}.jpg`, position_s: 300, duration_s: 1200, playing: false });

// Coming back from an app
await go(U, 3000);
const stands = () => js(`JSON.stringify([document.querySelector('#sky img.show')?.dataset.photo, document.querySelectorAll('#people button').length, [...document.querySelectorAll('#lines b')].map(b => b.textContent)])`), before = await stands();
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.said = new Set(); (function f() { const s = document.querySelector('#status'); if (s) said.add(s.textContent); window.first ??= document.querySelector('#rail button') && document.querySelectorAll('#lines button, #people button').length; requestAnimationFrame(f); })();` });
await go('about:blank', 400); await go(U, 1500);
check('coming back: the same photo, circles and lines', before === await stands(), [before, await stands()]);
check('coming back: circles and lines stand there with the first tile', await js('first') > 3, await js('first'));
check('coming back: nothing says that HomeCore is off', !/off|running/.test(await js('[...said].join()')), await js('[...said].join()'));

// Updates and a restart
await js(`window.kept = [...document.querySelectorAll('#rail button, #people button, #lines button')]; window.made = 0; new MutationObserver(l => l.forEach(m => made += [...m.addedNodes].filter(a => a.localName === 'button').length)).observe(document.body, { childList: true, subtree: true }); said.clear(); 1`);
await sleep(11000);
check('news without anything new draw no button again', await js('made') === 0, await js('made'));
down(); await sleep(1500); await up(); await sleep(4000);
check('a restart of HomeCore: the tiles and circles stay as they are', await js(`kept.filter(b => b.closest('#rail, #people')).every(b => b.isConnected)`), 0);
check('and nothing says that it is off', !/off/.test(await js('[...said].join()')), await js('[...said].join()'));
down();
check('HomeCore stays away: the corner says so after some seconds', await until(async () => await text('#status') === 'HomeCore is off', 10000), await text('#status'));
await up();
check('it comes back by itself', await until(async () => await text('#status') !== 'HomeCore is off' && await has('#people button'), 15000), await text('#status'));

// The tabs, Continue, a long list
await press('Home', 500); await press('Back');
const widths = new Set(); for (let i = 0; i < 6; i++) { widths.add(await js(`document.querySelector('nav').offsetWidth`)); await press('Right', 260); }
check('the tab bar keeps its width', widths.size === 1, [...widths]);
check('the white shape lies under the chosen tab', await js(`(() => { const p = document.querySelector('#pill').getBoundingClientRect(), b = document.querySelector('nav .on').getBoundingClientRect(); return Math.abs(p.x - b.x) < 1 && Math.abs(p.width - b.width) < 1; })()`), 0);
await section('Home');
check('Continue has the picture of the title, its app and its words', await line('Continue Second series') && await text('.deck i') === 'Disney+' && await text('.deck p') === 'Season 1, episode 2, 15 min left', [await lines(), await text('.deck')]);
check('and says how far it was watched', await js(`document.querySelector('.deck b').style.getPropertyValue('--done')`) === '0.250', 0);
await press('Right'); check('Right shows the next title', /^Continue First film/.test(await chosen()) && await js(`document.querySelectorAll('.deck figure').length`) === 2, await chosen());
await press('Down', 90); check('the picture leaves softly', await js(`document.querySelector('#aside').className`) === 'gone' && await has('.deck'), 0);
await sleep(400); check('and is gone then', !await has('.deck'), 0);
await section('HomeCore'); await line('Special days'); await press('OK', 800);
await js(`window.y = []; (function f() { y.push(document.querySelector('#lines').lastElementChild.getBoundingClientRect().top); requestAnimationFrame(f); })(); 1`);
for (let i = 0; i < 9; i++) await press('Down', 110, i > 0);
await sleep(400);
const steps = JSON.parse(await js('JSON.stringify(y)')).map((v, i, a) => i ? Math.abs(a[i - 1] - v) : 0), tall = await js(`document.querySelector('#lines button').offsetHeight`);
check('a long list glides while Down is held', steps.filter(Boolean).length > 12 && Math.max(...steps) < tall * .7, [Math.max(...steps), steps.filter(Boolean).length]);

// A setting changes in its own line
await section('Settings'); await line('Home screen'); await press('OK', 600); await line('Evening light'); await js(`window.one = document.querySelector('#lines .on'); 1`); await press('OK', 700);
check('OK turns the evening light off, in the same line', /^Evening lightOff/.test(await chosen()) && await js('one.isConnected'), await chosen());

// TV time: an own film warns and ends
const runsOut = () => { const db = new DatabaseSync(DIR + '/data/homecore.db'); db.prepare(`UPDATE settings SET value = json_set(value, '$.end', ?) WHERE key = 'tvtime_timer'`).run(Date.now() / 1000 - 1); db.close(); };
const film = async () => { await section('Entertainment'); await line('Movies'); await press('OK', 900); await line('Test film'); await press('OK', 600); };
await section('Entertainment'); await line('Movies'); await press('OK', 900); await line('Test film');
check('an own film has a cover, made from it', await until(() => js(`document.querySelector('.deck img')?.naturalWidth === 960`), 20000), await js(`document.querySelector('#aside').innerHTML`));
await film(); check('an own film plays', await until(() => js(`document.querySelector('#player video')?.currentTime > 0`)), await lines());
await api('PUT', 'tvtime/timer', { minutes: 10 });
check('it warns ten minutes before the end', await until(async () => /TV time ends in 10 minutes/.test(await text('#player'))), await text('#player'));
for (let i = 0; i < 4; i++) await press('Right', 300);
runsOut(); check('it closes when the time is over, and Home says why', await until(async () => !await has('#player') && /^TV time is over/.test(await lines())), await lines());
await film(); check('it does not open again, and its line says why', /TV time is over/.test(await chosen()) && !await has('#player'), await chosen());

await section('Home'); check('Continue has it too, with its cover', await line('Continue Test film') && await until(() => js(`document.querySelector('.deck img')?.naturalWidth === 960 && !!document.querySelector('.deck i svg')`)), await lines());

// The parents' code
await api('PUT', 'tvtime/code', { code: 'UDLR' }); await section('Home'); await line('TV time is over'); await press('OK', 500);
check('more time asks for the code', await has('#code'), await lines());
for (const k of ['Up', 'Up', 'Up', 'Up']) await press(k, 150);
check('a wrong one is refused', await until(async () => await text('#code p') === 'That is not the code'), await text('#code p'));
await sleep(500); await press('Back'); check('Back leaves without it', !await has('#code') && /^TV time is over/.test(await lines()), await lines());
await press('OK', 500); for (const k of ['Up', 'Down', 'Left', 'Right']) await press(k, 150);
check('the right one opens the list', await until(async () => /15 min more/.test(await lines())), await lines());
await line('15 min more'); await press('OK', 900); check('and 15 minutes are given', /15 min of TV left/.test(await lines()), await lines());

check('no script error', !errors.size, [...errors]);
console.log(bad ? `${bad} OF ${n} FAILED` : `ALL ${n} PASSED`);
end(bad ? 1 : 0);
