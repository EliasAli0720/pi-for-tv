// Runs extension/music.js as a guest: the personal lists are replaced by Apple's public charts, songs play as 30 s previews.
// Start a Chromium with --remote-debugging-port=9341 --load-extension=<copy of apps/tv-ui/extension with MonaSans.ttf in it>, then:
// node tests/music.mjs <picture prefix> Up Enter Right Down shot:name wait:3 Back ...      "guest" checks that Apple's page shows for signing in.
import { writeFileSync } from 'node:fs';
const out = process.argv[2], sleep = s => new Promise(r => setTimeout(r, s * 1000));
const tab = (await (await fetch('http://127.0.0.1:9341/json')).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0, bytes = 0; const w = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m);
  if (m.method === 'Network.loadingFinished') bytes += m.params.encodedDataLength;
  if (m.method === 'Runtime.exceptionThrown') console.log('ERROR', m.params.exceptionDetails.exception?.description?.slice(0, 300));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') console.log('console', m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 200)); };
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => { const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
const CODE = { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, BrowserBack: 166 };
const guest = process.argv.includes('guest');
await cmd('Runtime.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }); await cmd('Page.enable'); await cmd('Network.enable');
if (!guest) await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.host === 'music.apple.com' && top === window) { const t = setInterval(() => { let k; try { k = MusicKit.getInstance(); } catch {} if (!k) return; clearInterval(t);
  Object.defineProperty(k, 'isAuthorized', { get: () => true }); const real = k.api.music.bind(k.api);
  k.api.music = async (p, q) => { if (!p.startsWith('/v1/me')) return real(p, q); const c = (await real('/v1/catalog/us/charts', { types: 'playlists,albums', limit: 20, l: 'en-US' })).data.results, a = c.albums[0].data, l = c.playlists[0].data;
    return { data: { data: p.includes('recommendations') ? [{ attributes: { title: { stringForDisplay: 'Made for you (sample)' } }, relationships: { contents: { data: l.slice(8) } } }] : p.includes('played') ? a.slice(0, 10) : p.includes('playlists') ? l : a.slice(10) } }; }; }, 20); }` });
const t0 = Date.now(); await cmd('Page.navigate', { url: 'https://music.apple.com/us/home' });
for (let i = 0; i < 100; i++) { await sleep(.3); if (await js(`document.querySelectorAll('#rows button').length > 0`)) break; if (guest && await js(`document.body.innerText.includes('Sign In')`)) break; }
console.log('screen ready after', ((Date.now() - t0) / 1000).toFixed(1), 's,', Math.round(bytes / 1024), 'KB; page', await js('location.pathname'), 'shown by us:', await js(`document.documentElement.hasAttribute('homecore')`));
const state = () => js(`[...document.querySelectorAll('#homecore .on')].map(e=>e.innerText.replace(/\\n+/g,' / ')).join(' && ')+' | '+(document.querySelector('#player h1')?.textContent??'')+' '+(document.querySelector('.time')?.textContent??'')+' @'+location.host`);
for (const s of process.argv.slice(3)) {
  if (s === 'guest') continue;
  if (s.startsWith('shot:')) { writeFileSync(out + '-' + s.slice(5) + '.jpg', Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).data, 'base64')); continue; }
  if (s.startsWith('wait:')) { await sleep(+s.slice(5)); console.log(s.padEnd(10), await state()); continue; }
  if (s.startsWith('js:')) { console.log(s.slice(0, 40), '=', await js(s.slice(3))); continue; }
  const k = 'Arrow' + s in CODE ? 'Arrow' + s : s === 'Back' ? 'BrowserBack' : s;
  for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODE[k] });
  await sleep(.35); console.log(s.padEnd(10), await state());
}
ws.close();
