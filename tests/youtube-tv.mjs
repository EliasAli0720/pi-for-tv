// Measures playback in YouTube's TV version, in a private window, so that no account or history is touched.
// node tests/youtube-tv.mjs <debug port> <videoId> [videoId ...], QUALITY=hd1080 asks for one quality
import { readFileSync, writeFileSync } from 'node:fs';
const [port, ...ids] = process.argv.slice(2), sleep = s => new Promise(r => setTimeout(r, s * 1000));
const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl.replace(/127\.0\.0\.1:\d+|localhost:\d+/, `127.0.0.1:${port}`));
await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
let n = 0, sessionId; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m); };
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
const { browserContextId } = await cmd('Target.createBrowserContext', { disposeOnDetach: true });
const { targetId } = await cmd('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
({ sessionId } = await cmd('Target.attachToTarget', { targetId, flatten: true }));
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;
const own = await js('navigator.userAgent');
await cmd('Page.enable'); await cmd('Emulation.setUserAgentOverride', { userAgent: own.replace(/\(([^)]*)\)/, '($1; SmartTV; HomeCore)') });
await cmd('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(new URL('../apps/tv-ui/extension/youtube.js', import.meta.url), 'utf8') });
const snap = () => js(`(v=>{if(!v)return{};const p=document.querySelector('.html5-video-player'),q=v.getVideoPlaybackQuality();let s={};try{s=p.getStatsForNerds()}catch{};return{t:v.currentTime,length:v.duration,total:q.totalVideoFrames,drop:q.droppedVideoFrames,size:v.videoWidth+'x'+v.videoHeight,codec:s.codecs,bw:s.bandwidth_kbps,ad:!!p?.classList.contains('ad-showing'),levels:p?.getAvailableQualityLevels?.().join(' ')}})(document.querySelector('video'))`);
const { windowId } = await cmd('Browser.getWindowForTarget'); await cmd('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
await cmd('Page.navigate', { url: 'https://www.youtube.com/tv' }); await sleep(14);
const CODE = { Enter: 13, ArrowDown: 40 };
const press = async (...keys) => { for (const key of keys) { for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: CODE[key] }); await sleep(2.5); } };
await press('Enter', 'ArrowDown', 'ArrowDown', 'Enter'); await sleep(4);                // Get started, Watch as guest
for (const id of ids) {
  await cmd('Page.navigate', { url: 'about:blank' }); await sleep(1); await cmd('Page.navigate', { url: `https://www.youtube.com/tv#/watch?v=${id}` });
  await sleep(12); await press('ArrowDown', 'Enter');                                   // it asks again at every start
  for (let i = 0; i < 30; i++) { await sleep(2); const s = await snap(); if (s?.t > 12 && !s.ad && s.length > 100) break; }
  if (process.env.QUALITY) { await js(`document.querySelector('.html5-video-player').setPlaybackQualityRange('${process.env.QUALITY}','${process.env.QUALITY}')`); await sleep(10); }
  if (process.env.PICTURE) writeFileSync(`${process.env.PICTURE}-${id}.png`, Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const a = await snap(); await sleep(30); const b = await snap(), f = b.total - a.total, d = b.drop - a.drop;
  console.log(`${id}: ${b.size} codec ${b.codec}, ${(f / 30).toFixed(0)} fps, dropped ${(100 * d / f).toFixed(1)}%, moved ${(b.t - a.t).toFixed(0)} s of 30, ad ${a.ad || b.ad}, ${b.bw}, offered: ${b.levels} | ${await js('innerWidth+"x"+innerHeight+" "+location.hash')}`);
}
sessionId = undefined; await cmd('Target.disposeBrowserContext', { browserContextId }); ws.close();
