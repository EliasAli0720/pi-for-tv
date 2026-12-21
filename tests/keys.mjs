// Presses keys on a HomeCore page and reports what is selected: node tests/keys.mjs <debug port> <url> <screenshot prefix> Down Down Enter shot:name wait:2000 ...
import { writeFileSync } from 'node:fs';
const [port, url, out, ...steps] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0, errors = 0; const w = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data); w.get(m.id)?.(m.result);
  if (m.method === 'Runtime.exceptionThrown') { errors++; console.log('ERROR', m.params.exceptionDetails.exception?.description); }
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') { errors++; console.log('ERROR', m.params.args.map(a => a.value).join(' ')); }
};
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
const CODE = { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27 };
await cmd('Runtime.enable'); await cmd('Page.enable');
if (url !== '-') { await cmd('Page.navigate', { url }); await sleep(1500); }
const show = async s => console.log(s.padEnd(12), await js(`[document.querySelector('nav [aria-current]')?.textContent, document.querySelector('#figure')?.innerText.replace(/\\n+/g, ' / '), [...document.querySelectorAll('.on')].map(e => e.innerText.replace(/\\n+/g, ' / ')).join(' && ')].filter(Boolean).join(' > ')`));
await show('start');
for (const s of steps) {
  if (s.startsWith('shot:')) { writeFileSync(`${out}-${s.slice(5)}.png`, Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64')); continue; }
  if (s.startsWith('wait:')) { await sleep(+s.slice(5)); continue; }
  if (s.startsWith('js:')) { console.log(s, '=', await js(s.slice(3))); continue; }
  const k = 'Arrow' + s in CODE ? 'Arrow' + s : s;
  for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODE[k] });
  await sleep(400); await show(s);
}
console.log('script errors', errors); ws.close();
