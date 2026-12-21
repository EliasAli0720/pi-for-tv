// Opens every app tile on the Pi with key presses and returns Home: node tests/tv-apps.mjs <port> <outPrefix>
import { writeFileSync } from 'node:fs';
const [port, out] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const tabs = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter(t => t.type === 'page');
const ws = new WebSocket((await tabs())[0].webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result); };
const cmd = (method, params = {}) => Promise.race([new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); }), sleep(15000)]);
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }))?.result?.value;
const VK = { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27, Home: 36 };
const press = (type, k, autoRepeat = false) => cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: VK[k], autoRepeat });
const key = async k => { await press('keyDown', k); await press('keyUp', k); await sleep(350); };
const until = async (test, s) => { const t = Date.now(); while (Date.now() - t < s * 1000) { if (await js(test)) return ((Date.now() - t) / 1000).toFixed(1) + ' s'; await sleep(200); } return 'TIMEOUT'; };
const selected = () => js(`document.querySelector('.on')?.innerText.replace(/\\n+/g,' / ')`);
const shot = async f => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); if (r) writeFileSync(`${out}-${f}.png`, Buffer.from(r.data, 'base64')); };
const AT_HOME = `location.host==='localhost:8000' && !!document.querySelector('.on')`;
await cmd('Page.enable');
await js('localStorage.clear(); sessionStorage.clear()'); await cmd('Page.reload'); await sleep(2500);
for (let i = 0; i < 4; i++) await key('ArrowDown');
const names = ['netflix', 'youtube', 'disney', 'prime', 'appletv', 'spotify', 'applemusic'];
for (const [i, name] of names.entries()) {
  const tile = await selected(); await key('Enter'); await sleep(300); const label = await selected(); if (!i) await shot('app-opening');
  const opened = await until(`location.host!=='localhost:8000' && document.readyState!=='loading'`, 100);
  await sleep(9000); await shot('app-' + name);
  const where = await js('location.href.slice(0,70)'), title = await js('document.title');
  // Every second app is left by holding Back, the others with the Home key.
  if (i % 2) { await press('keyDown', 'Escape'); for (let k = 0; k < 14; k++) { await sleep(90); await press('keyDown', 'Escape', true); } await press('keyUp', 'Escape'); } else await press('keyDown', 'Home'), await press('keyUp', 'Home');
  const home = await until(AT_HOME, 15);
  await sleep(600); console.log(`${tile} | "${label}" | opened ${opened} | ${where} | ${title} | ${i % 2 ? 'hold Back' : 'Home key'} -> back in ${home}, selected: ${await selected()}, windows: ${(await tabs()).length}`);
  await key('ArrowRight');
}
ws.close();
