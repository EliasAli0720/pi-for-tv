// Runs a real focus session on the Pi through key presses: node tests/tv-focus.mjs <port> <outPrefix>
// It ends by cancelling the session, so nothing is added to the user's totals.
import { writeFileSync } from 'node:fs';
const [port, out] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0; const w = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result); if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description); };
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
const VK = { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27 };
const key = async k => { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: VK[k] }); await sleep(700); };
const shot = async f => writeFileSync(`${out}-${f}.png`, Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const see = async what => console.log(what.padEnd(22), await js(`[document.querySelector('#status').textContent, document.querySelector('#figure').innerText.replace(/\\n+/g,' ').trim(), [...document.querySelectorAll('#lines b')].map(b=>b.textContent).join(', '), 'selected: '+document.querySelector('.on').innerText.replace(/\\n+/g,' / ')].join(' | ')`));
await cmd('Runtime.enable'); await cmd('Page.enable');
await js('localStorage.clear()'); await cmd('Page.reload'); await sleep(3000);
console.log('icons loaded', await js(`Promise.all([...document.querySelectorAll('#rail button')].map(b=>b.style.getPropertyValue('--icon').match(/icons\\/(\\w+)/)?.[1]).filter(Boolean).map(i=>fetch('icons/'+i+'.svg').then(r=>r.status))).then(a=>a.join())`));
await see('home'); await shot('home');
await key('Enter'); await see('open Focus'); await sleep(600); await shot('focus-idle');
await key('Enter'); await see('start 50'); await sleep(3000); await see('3 s later'); await shot('focus-running');
await key('Enter'); await see('pause'); await sleep(3000); await see('3 s later (paused)');
await key('Enter'); await see('resume');
await cmd('Page.reload'); await sleep(3000); await see('after page reload');
await key('ArrowDown'); await key('ArrowDown'); await see('on cancel'); await key('Enter'); await see('cancelled');
await key('ArrowDown'); await key('Enter'); await see('next category');
await js('localStorage.clear()');
console.log('script errors', errs.length, errs.join('\n')); ws.close();
