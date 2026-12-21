// Can the streaming sites be used with arrow keys? node tests/tv-remote.mjs <debug port> <screenshot prefix> [site ...]
import { writeFileSync } from 'node:fs';
const [port, out, ...only] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result); };
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;
const CODE = { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37 };
const key = async k => { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODE[k] }); await sleep(350); };
for (const [name, url] of Object.entries({ netflix: 'https://www.netflix.com/browse', youtube: 'https://www.youtube.com/', disney: 'https://www.disneyplus.com/home', prime: 'https://www.primevideo.com/', appletv: 'https://tv.apple.com/', spotify: 'https://open.spotify.com/' })) {
  if (only.length && !only.includes(name)) continue;
  await Promise.race([cmd('Page.navigate', { url }), sleep(60000)]);
  let t = 0; while (t < 90 && (await js('document.readyState') !== 'complete' || await js('document.body.innerText.length') < 100)) { await sleep(1000); t++; }
  await sleep(4000);
  const seen = [];
  for (const k of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowDown']) {
    await key(k);
    seen.push(await js(`(e => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a && a !== document.body ? (a.ariaLabel || a.innerText || a.placeholder || a.tagName).trim().split('\\n')[0].slice(0, 28) : '-'; })()`));
  }
  console.log(`${name.padEnd(8)} ready after ${t} s, width ${await js('innerWidth')}, text ${await js('document.body.innerText.length')}, focus: ${seen.join(' | ')}`);
  const shot = await Promise.race([cmd('Page.captureScreenshot', { format: 'png' }), sleep(15000)]);
  if (shot?.data) writeFileSync(`${out}-${name}.png`, Buffer.from(shot.data, 'base64'));
}
await cmd('Page.navigate', { url: 'http://localhost:8000/' }); ws.close();
