// Opens the streaming sites on the TV and reports what the ad filter stopped: node tests/tv-ads.mjs <debug port> <screenshot prefix>
import { writeFileSync } from 'node:fs';
const [port, out] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0, hosts = {}, requests = 0, bytes = 0; const w = new Map(), urls = {};
ws.onmessage = e => {
  const m = JSON.parse(e.data), p = m.params; w.get(m.id)?.(m.result);
  if (m.method === 'Network.requestWillBeSent') { requests++; urls[p.requestId] = p.request.url; }
  if (m.method === 'Network.loadingFinished') bytes += p.encodedDataLength;
  if (m.method === 'Network.loadingFailed' && p.errorText === 'net::ERR_BLOCKED_BY_CLIENT') { const h = new URL(urls[p.requestId] || 'http://unknown').host; hosts[h] = (hosts[h] || 0) + 1; }
};
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;
await cmd('Network.enable'); await cmd('Page.enable');
for (const [name, url] of [['netflix', 'https://www.netflix.com/browse'], ['youtube', 'https://www.youtube.com/'], ['disney', 'https://www.disneyplus.com/home'],
  ['prime', 'https://www.primevideo.com/'], ['appletv', 'https://tv.apple.com/'], ['spotify', 'https://open.spotify.com/'], ['news', 'https://www.theguardian.com/international']]) {
  hosts = {}; requests = bytes = 0;
  const t = Date.now();
  await Promise.race([cmd('Page.navigate', { url }), sleep(60000)]);
  for (let i = 0; i < 50 && await js('document.readyState') !== 'complete'; i++) await sleep(1000);
  const loaded = (Date.now() - t) / 1000; await sleep(8000);
  console.log(`${name.padEnd(8)} loaded ${loaded.toFixed(0)} s, ${requests} requests, ${(bytes / 1e6).toFixed(1)} MB, stopped ${Object.values(hosts).reduce((a, b) => a + b, 0)}: ${Object.entries(hosts).map(([h, c]) => `${h} ${c}`).join(', ')} | text ${await js('document.body.innerText.length')} | ${await js('document.title')}`);
  const shot = await Promise.race([cmd('Page.captureScreenshot', { format: 'png' }), sleep(15000)]);
  if (shot?.data) writeFileSync(`${out}-${name}.png`, Buffer.from(shot.data, 'base64'));
}
await cmd('Page.navigate', { url: 'http://localhost:8000/' }); ws.close();
