// Which quality does YouTube pick by itself on the TV? node tests/youtube-auto.mjs <debug port> <videoId> [videoId ...]
const [port, ...ids] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
let n = 0; const w = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result); };
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true })).result?.value;
const snap = () => js(`(v=>{const p=document.querySelector('#movie_player'),q=v.getVideoPlaybackQuality();let s={};try{s=p.getStatsForNerds()}catch{};return{t:v.currentTime,total:q.totalVideoFrames,drop:q.droppedVideoFrames,size:v.videoWidth+'x'+v.videoHeight,chosen:p.getPlaybackQuality?.(),codec:s.codecs,full:!!document.fullscreenElement,player:Math.round(v.clientWidth*devicePixelRatio)+'x'+Math.round(v.clientHeight*devicePixelRatio),available:p.getAvailableQualityLevels?.().join(' ')}})(document.querySelector('video'))`);
for (const id of ids) {
  await cmd('Page.navigate', { url: `https://www.youtube.com/watch?v=${id}` });
  for (let i = 0; i < 30; i++) { await sleep(2000); if (await js(`document.querySelector('video')?.currentTime>1`)) break; }
  console.log(await js('document.title'));
  for (const view of ['normal', 'full screen']) {
    if (view === 'full screen') for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: 'f', code: 'KeyF', text: type === 'keyDown' ? 'f' : undefined, windowsVirtualKeyCode: 70 });
    await sleep(25000);
    const a = await snap(); await sleep(30000); const b = await snap(), f = b.total - a.total, d = b.drop - a.drop;
    console.log(`  ${view}: ${b.size} (${b.chosen}) codec ${b.codec}, player ${b.player}, fullscreen ${b.full}, ${(f / 30).toFixed(0)} fps, dropped ${(100 * d / f).toFixed(1)}%, available: ${b.available}`);
  }
}
ws.close();
