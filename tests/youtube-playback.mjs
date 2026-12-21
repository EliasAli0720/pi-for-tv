// Measures real YouTube playback in the Pi's Chromium over the DevTools protocol.
// Usage: node youtube-playback.mjs <devtools-port> <videoId> <quality,...> <seconds>
const [port, id, quals, secs] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let n = 0; const wait = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); };
const cmd = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.result?.value;
await cmd('Page.enable');
const gpu = await js(`(()=>{const t=r=>[...r.querySelectorAll('*')].flatMap(e=>e.shadowRoot?[e.shadowRoot.textContent,...t(e.shadowRoot)]:[]).join('\\n');return document.body.innerText+t(document)})()`);
console.log('GPU:', [...new Set((gpu || '').split('\n').map(s => s.trim()).filter(s => /^(Video Decode|Canvas|Compositing|Rasterization|WebGL|GL_RENDERER)/.test(s)))].slice(0, 10).join(' | ') || 'not read');
await cmd('Page.navigate', { url: `https://www.youtube.com/watch?v=${id}` });
for (let i = 0; i < 45; i++) { await sleep(2000); if (await js(`document.querySelector('video')?.currentTime>1`)) break; }
console.log('page:', await js(`document.title+' | '+location.href.slice(0,80)`), '| playing:', await js(`(v=>v&&!v.paused&&v.currentTime>1)(document.querySelector('video'))`));
console.log('qualities:', await js(`document.querySelector('#movie_player')?.getAvailableQualityLevels?.().join()`));
for (const q of quals.split(',')) {
  await js(`(p=>{p.setPlaybackQualityRange('${q}','${q}');p.seekTo(60,true);p.playVideo()})(document.querySelector('#movie_player'))`);
  await sleep(12000);
  const snap = () => js(`(v=>{const q=v.getVideoPlaybackQuality();let s={};try{s=document.querySelector('#movie_player').getStatsForNerds()}catch{};return {t:v.currentTime,total:q.totalVideoFrames,drop:q.droppedVideoFrames,size:v.videoWidth+'x'+v.videoHeight,state:v.readyState,buf:v.buffered.length?+(v.buffered.end(v.buffered.length-1)-v.currentTime).toFixed(1):0,codecs:s.codecs,bw:s.bandwidth_kbps,res:s.resolution,ad:!!document.querySelector('.ad-showing')}})(document.querySelector('video'))`);
  const a = await snap(), w0 = Date.now(); await sleep(secs * 1000); const b = await snap(), wall = (Date.now() - w0) / 1000;
  const f = b.total - a.total, d = b.drop - a.drop;
  console.log(`${q}: size=${b.size} codec=${b.codecs} frames=${f} dropped=${d} (${(100 * d / f).toFixed(1)}%) fps=${((f - d) / wall).toFixed(1)} progress=${(b.t - a.t).toFixed(1)}s of ${wall.toFixed(1)}s buffer=${b.buf}s bandwidth=${b.bw} ad=${a.ad || b.ad}`);
}
ws.close();
