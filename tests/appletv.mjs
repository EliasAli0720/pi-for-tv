// Runs extension/appletv.js as a guest on tv.apple.com: films are not in the guest's subscription, trailers play.
// Start Chrome for Testing (Playwright's, it plays H.264) with --remote-debugging-port=9377 and, where Apple TV needs one, a proxy, then:
// node tests/appletv.mjs <picture prefix> Down Enter Right shot:name wait:3 Back talk:Ted Lasso js:<expression> ...
// node tests/appletv.mjs <picture prefix> checks       the whole screen with the remote: tabs, rows, a series, a person, search, a trailer and its bar,
//                                                       then sample episodes for Next episode and Episodes, and what the screen tells HomeCore and hears
//                                                       from it (docs/MODULE_GUIDE.md): reports, More with the sleep timer and the shelf, the family's
//                                                       languages, Skip Intro, and HomeCore's addresses: #homecore-watch, #homecore-search,
//                                                       #homecore-check in a hidden tab, and nobody signed in.
// offline / online: Apple's service stops and starts answering, to see what the screen says then.
// "sample" adds what a guest does not get, all labelled Sample: an Up Next row and where watching stopped, a Top 10 row (Apple's Must-See Hits,
// numbered), episodes 2 to 4 of Ted Lasso that play with the series' trailers as their video, a Skip Intro and a late skip in the stream list
// of episode 3, and with #homecore-watch episode 2 as the one to continue. "checks" turns it on.
// This file plays content.js: it notes the events for HomeCore in window.__told and sends the ones from HomeCore.
import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(3), out = process.argv[2], sleep = s => new Promise(r => setTimeout(r, s * 1000)), dir = new URL('../apps/tv-ui/extension/', import.meta.url);
const checks = args.includes('checks'), sample = checks || args.includes('sample');
const pages = async () => (await (await fetch('http://127.0.0.1:9377/json')).json()).filter(t => t.type === 'page');
let errors = 0;
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let n = 0; const w = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m);
    // an error of ours has no address (the script is injected), Apple's come from its files
    const x = m.method === 'Runtime.exceptionThrown' && m.params.exceptionDetails, top = x && x.stackTrace?.callFrames?.[0];
    if (x && (top ? !top.url : !x.url)) { errors++; console.log('ERROR', (x.exception?.description ?? x.text)?.slice(0, 300)); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error' && JSON.stringify(m.params.args).includes('HomeCore')) console.log('console', m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300)); };
  const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const js = async x => { const r = await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.value ?? r.exceptionDetails?.exception?.description; };
  return { cmd, js, close: () => ws.close() };
}
const { cmd, js, close } = await connect((await pages())[0]);
const CODE = { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, BrowserBack: 166, Escape: 27 };
const font = `url(data:font/ttf;base64,${readFileSync(new URL('../apps/tv-ui/ui/fonts/MonaSans.ttf', import.meta.url)).toString('base64')})`;
const css = ['music.css', 'appletv.css', 'player.css'].map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n').replace(/url\(chrome-extension:[^)]*\)/, font);
// Sample data for a guest: Ted Lasso's first episodes as Up Next, its first episode watched for 10 minutes, episodes 2 to 4 with a trailer as
// their video. Every title of it says Sample. The video of episode 3 gets two skips in its stream list, written the way Apple's player reads them
// (skip.0.start and so on): one at the beginning, one in the second half, which HomeCore's "skip intros" must leave alone. window.__skips has
// their times. Opened with #homecore-watch, episode 2 is the one to continue, 20 s in.
const SHOW = 'umc.cmc.vtoh0mn0xn7t3c643xqonfzy', SERIES = 'https://tv.apple.com/us/show/ted-lasso/' + SHOW;
const SAMPLE = `const show = '${SHOW}', real = window.fetch, stopped = { playCursorInSeconds: 600, mediaLengthInSeconds: 1800, isDone: false };
  const direct = location.hash === '#homecore-watch'; let skips;          // skips: the video (the a= of its stream list) that gets the sample skips, and their lines
  const answer = data => new Response(JSON.stringify({ data }), { headers: { 'content-type': 'application/json' } });
  const line = (key, value) => '#EXT-X-SESSION-DATA:DATA-ID="com.apple.hls.' + key + '",VALUE="' + value + '"\\n';
  window.fetch = async function (input, init) {
    const url = new URL(String(input?.url ?? input), location.href);
    if (url.pathname.endsWith('/uts/v3/shelves/continue-watching')) {
      url.pathname = url.pathname.replace('shelves/continue-watching', 'shows/' + show + '/episodes'); url.searchParams.set('nextToken', '0:300');
      const e = (await (await real(url, init)).json()).data;
      return answer({ shelf: { title: 'Continue Watching', items: e.episodes.slice(0, 3).map((ep, i) => ({ ...ep, showTitle: 'Sample: ' + ep.showTitle,
        playables: [{ ...e.playables[e.episodesPlayables[ep.id][0].playableId], ...(i ? {} : { playEvent: stopped }) }] })) } });
    }
    const r = await real.apply(this, arguments);
    if (!r.ok) return r;
    if (skips && url.pathname.endsWith('.m3u8') && url.searchParams.get('a') === skips.a) { window.__skips.read = true;
      return new Response((await r.text()).replace(/^#EXT-X-SESSION-DATA:DATA-ID="com\\.apple\\.hls\\.skip\\..*\\n/gm, '').replace(/^#EXTM3U.*\\n/, m => m + skips.lines)); }
    if (url.pathname.endsWith('/uts/v3/mcp/apple-tv-must-see-hits')) { const s = (await r.json()).data.shelf;          // a guest's Home has a Top 10 on some days only
      return answer({ shelf: { ...s, displayType: 'chart', header: undefined, title: 'Sample: Top 10', items: s.items.slice(0, 10) } }); }
    if (!url.pathname.includes('/shows/' + show)) return r;
    const d = (await r.json()).data;
    if (url.pathname.endsWith(show) && direct) { const all = new URL(url); all.pathname += '/episodes'; all.searchParams.set('nextToken', '0:300');          // episode 2, which plays, is the one to continue
      d.smartEpisode = (await (await real(all, init)).json()).data.episodes[1]; d.smartEpisodePlayables = []; }
    else if (url.pathname.endsWith(show)) { const p = d.smartEpisodePlayables?.[0]?.playableId; if (p) d.playables[p] = { ...d.playables[p], playEvent: stopped }; d.smartEpisode.title = 'Sample: ' + d.smartEpisode.title; }
    if (url.pathname.endsWith('/episodes')) { const p = d.episodesPlayables[d.episodes[0].id][0].playableId; d.playables[p] = { ...d.playables[p], playEvent: stopped }; d.episodes[0] = { ...d.episodes[0], title: 'Sample: ' + d.episodes[0].title };
      const page = new URL(url); page.pathname = page.pathname.slice(0, -9); page.searchParams.delete('nextToken');
      const trailers = ((await (await real(page, init)).json()).data.canvas?.shelves ?? []).find(s => /Trailers/.test(s.id))?.items ?? [];
      d.episodes.slice(1, 4).forEach((ep, i) => { const t = trailers[i % trailers.length]?.playables, v = Array.isArray(t) ? t[0] : t?.id ? t : Object.values(t ?? {})[0];
        if (!v) return;
        d.playables[d.episodesPlayables[ep.id][0].playableId] = direct && !i ? { ...v, playEvent: { playCursorInSeconds: 20, mediaLengthInSeconds: v.duration, isDone: false } } : v;
        d.episodes[i + 1] = { ...ep, title: 'Sample: ' + ep.title };
        if (i !== 1) return;
        const late = Math.round(v.duration * .62); window.__skips = { intro: [3, 16], late: [late, late + 12] };
        skips = { a: new URL(v.assets.hlsUrl).searchParams.get('a'), lines: line('skip.count', 2) + line('skip.0.start', 3) + line('skip.0.duration', 8) + line('skip.0.target', 16) + line('skip.0.label', 'Sample: Skip Intro')
          + line('skip.1.start', late) + line('skip.1.duration', 8) + line('skip.1.target', late + 12) + line('skip.1.label', 'Sample: Skip Credits') }; }); }
    return answer(d);
  };`;
// The page's start. Our script goes in as the extension would put it, with a stand-in for content.js around it: the events for HomeCore are noted,
// the family's choices for the start come from sessionStorage.homecorePrefs. The guest counts as signed in (unless sessionStorage.homecoreGuest),
// from the first moment Apple's player exists: a timer would come too late in a hidden tab. With sessionStorage.homecoreDrop the player loses
// the first choice of a sound track.
const SCREEN = `if (location.host === 'tv.apple.com' && top === window) {
  addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(css)} })));
  addEventListener('homecore-home', () => window.__home = (window.__home || 0) + 1); window.__hash = location.hash;          // Apple's page takes the # away later
  for (const name of ['watch', 'pin', 'sleep', 'health']) addEventListener('homecore-' + name, e => (window.__told ??= []).push([name, e.detail]));
  let kit; Object.defineProperty(window, 'MusicKit', { configurable: true, enumerable: true, get: () => kit, set(k) { kit = k; const real = k.getInstance;
    k.getInstance = function () { const i = real.apply(this, arguments); if (i && !sessionStorage.homecoreGuest) Object.defineProperty(i, 'isAuthorized', { configurable: true, get: () => true });
      if (i && sessionStorage.homecoreDrop && !('__dropped' in window)) { window.__dropped = 0; let d;          // the first choice of a sound track is lost, as Apple's player sometimes loses one at a start
        for (let p = i; p && !d; p = Object.getPrototypeOf(p)) d = Object.getOwnPropertyDescriptor(p, 'currentAudioTrack');
        Object.defineProperty(i, 'currentAudioTrack', { configurable: true, get: () => d.get.call(i), set(t) { if (window.__dropped++) d.set.call(i, t); } }); }
      return i; }; } });
  ${sample ? SAMPLE : ''}
  const go = () => { if (sessionStorage.homecorePrefs) document.documentElement.dataset.homecorePrefs = sessionStorage.homecorePrefs;
    ${readFileSync(new URL('appletv.js', dir), 'utf8')} };              // a content script starts once <html> exists
  if (document.documentElement) go(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); go(); } }).observe(document, { childList: true }); }`;
const prepare = async c => { await c.cmd('Runtime.enable'); await c.cmd('Page.enable'); await c.cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await c.cmd('Page.setBypassCSP', { enabled: true });          // Apple's page takes no font from data:, and the TV's font (from the extension there) decides how wide the bar is
  await c.cmd('Page.addScriptToEvaluateOnNewDocument', { source: SCREEN }); };
await prepare({ cmd });
const READY = `document.querySelectorAll('#homecore .lanes button').length > 0 || /answer/.test(document.querySelector('#homecore .message')?.textContent)`;
// Opens an address anew (through an empty page: another # alone would not load it again) and waits for what must be there before the keys begin.
const open = async (url, ready = READY, s = 30) => {
  await js(`try { MusicKit.getInstance().stop(); } catch { }`);          // a film an earlier run left playing: the page would not let go of it
  await cmd('Page.navigate', { url: 'about:blank' });
  const t0 = Date.now(); await cmd('Page.navigate', { url });
  for (let i = 0; i < s / .3; i++) { await sleep(.3); if (await js(ready) === true) break; }
  return ((Date.now() - t0) / 1000).toFixed(1);
};
const took = await open('https://tv.apple.com/us'); errors = 0;          // Runtime.enable repeats the old page's errors
console.log('screen ready after', took, 's; rows', await js(`[...document.querySelectorAll('.lanes section')].map(s => (s.querySelector('h2')?.textContent ?? s.className) + ' ' + s.lastChild.children.length).join(' | ')`));
const state = () => js(`(document.documentElement.hasAttribute('watching') ? '[watching: ' + document.querySelector('#homecore-player h1')?.textContent + ' / ' + document.querySelector('#homecore-player .sub')?.textContent + ' ' + document.querySelector('#homecore-player .time')?.textContent + '] ' : '')
  + [...document.querySelectorAll('#homecore .on')].map(e => e.innerText.replace(/\\n+/g, ' / ')).join(' && ') + ' | ' + (document.querySelector('#homecore .message')?.textContent ?? '')`);
const press = async (s, quiet) => {
  const k = 'Arrow' + s in CODE ? 'Arrow' + s : s === 'Back' ? 'BrowserBack' : s;
  for (const type of ['keyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODE[k] });
  await sleep(.4); if (!quiet) console.log(s.padEnd(10), await state());
};
const talk = async words => { for (const news of [{ start: true }, { level: .5 }, { text: words }]) { await js(`dispatchEvent(new CustomEvent('homecore-talk', { detail: ${JSON.stringify(JSON.stringify(news))} }))`); await sleep(.3); } await sleep(3); };
const shoot = async name => writeFileSync(`${out}-${name}.jpg`, Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 })).data, 'base64'));

if (!checks) for (const s of args) {
  if (s === 'sample') continue;
  if (s === 'offline' || s === 'online') { await cmd('Network.enable'); await cmd('Network.setBlockedURLs', { urls: s === 'offline' ? ['*tv.apple.com/api/uts/*'] : [] }); continue; }
  if (s.startsWith('shot:')) { await shoot(s.slice(5)); continue; }
  if (s.startsWith('wait:')) { await sleep(+s.slice(5)); console.log(s.padEnd(10), await state()); continue; }
  if (s.startsWith('js:')) { console.log(s.slice(0, 40), '=', await js(s.slice(3))); continue; }
  if (s.startsWith('talk:')) { await talk(s.slice(5)); console.log(s.padEnd(10), await state()); continue; }
  await press(s);
}
else {
  const results = [], on = () => js(`(document.querySelector('html[watching] #homecore-player .on') ?? document.querySelector('#homecore .on'))?.innerText.replace(/\\n+/g, ' / ') ?? ''`);
  const check = (what, ok, got) => { results.push(!!ok); console.log(ok ? 'PASS' : 'FAIL', what, ok ? '' : JSON.stringify(got)); };
  const keys = async (...list) => { for (const k of list) await press(k, true); };
  const until = async (x, s = 10, page = js) => { for (let i = 0; i < s * 4; i++) { if (await page(x) === true) return true; await sleep(.25); } return false; };
  const titles = () => js(`[...document.querySelectorAll('#view .lanes h2')].map(h => h.textContent)`);
  const buttons = () => js(`[...document.querySelectorAll('#view .buttons button')].map(b => b.textContent)`);
  const chosen = () => js(`document.querySelector('header nav .sel')?.textContent`);
  // What the screen told HomeCore, and what HomeCore tells it: the family's choices, words typed on a phone
  const told = async (name, page = js) => JSON.parse(await page(`JSON.stringify((window.__told ?? []).filter(t => t[0] === '${name}').map(t => JSON.parse(t[1])))`));
  const PREFS = { audio: '', subtitles: '', skip_intro: false, sounds: true, shelf: [], over: false }, WELL = JSON.stringify([{ app: 'Apple TV', ok: true, signed_in: true, reason: '' }]);
  const prefs = p => js(`dispatchEvent(new CustomEvent('homecore-prefs', { detail: ${JSON.stringify(JSON.stringify({ ...PREFS, ...p }))} }))`);
  const kit = x => js(`MusicKit.getInstance().${x}`), watching = () => js(`document.documentElement.hasAttribute('watching')`);
  const speaks = () => js(`(k => [k.currentAudioTrack?.language, k.currentAudioTrack?.kind, k.currentTextTrack?.language, k.currentTextTrack?.kind, k.currentTextTrack?.id].join())(MusicKit.getInstance())`);

  check('tabs at the top: Search, Home, TV Shows, Movies, Kids; Home chosen', await js(`[...document.querySelectorAll('header nav button')].map(b => b.textContent).join() === 'Search,Home,TV Shows,Movies,Kids' && document.querySelector('header nav .sel').textContent === 'Home'`));
  check('Home tells HomeCore once that it draws and somebody is signed in', JSON.stringify(await told('health')) === WELL, await told('health'));
  // Apple gives a guest one of two Home pages, by the day or the country of the proxy: the whole one, or one without featured titles and Top 10.
  // So here only the rows are checked (the sample has a Top 10), and the featured titles on TV Shows, which has them either way.
  const featured = await js(`document.querySelectorAll('.hero .dots i').length > 1`);
  console.log('    ', featured ? 'Home has featured titles today' : 'Home has no featured titles for a guest today');
  if (featured) await keys('Down');
  check('Home: Up Next first, the sample episode with where it stopped', /Sample: Ted Lasso.*S1, E1 · 20 min left/.test(await on()) && await js(`!!document.querySelector('.lanes .on .meter')`), await on());
  const rows = await titles();
  check('Home rows: Up Next (sample) first, a Top 10, Trending', rows[0] === 'Up Next' && rows.some(t => /Top 10/.test(t)) && rows.includes('Trending'), rows);
  check('a Top 10 row (sample): ten posters with their place', await js(`[...document.querySelectorAll('.lanes section.chart')].some(s => s.querySelector('h2').textContent === 'Sample: Top 10' && [...s.querySelectorAll('em')].map(e => e.textContent).join() === '1,2,3,4,5,6,7,8,9,10')`));
  await shoot('home');
  await keys('Down', 'Right', 'Right'); const second = await on();
  check('the tabs hide while the rows have the focus', await js(`document.getElementById('homecore').classList.contains('deep')`));
  await keys('Down', 'Up');
  check('a row remembers its place', await on() === second, [second, await on()]);
  await shoot('rows');
  await keys('Up', ...(featured ? ['Up'] : []));
  await press('Up');
  check('Up from the top: the tabs, Home', await on() === 'Home', await on());
  await press('Back');
  check('Back on the tabs goes to HomeCore', await js('window.__home') === 1);
  await press('Right'); await sleep(1.5);
  check('a tab opens when the focus rests on it: TV Shows', await chosen() === 'TV Shows' && await until(`document.querySelectorAll('#view .lanes button').length > 0`));
  await keys('Down');
  check('TV Shows: featured titles at the top, Details has the focus', await js(`document.querySelectorAll('.hero .dots i').length > 1`) && await on() === 'Details', await on());
  await shoot('featured');
  const first = await js(`document.querySelector('.hero h1')?.textContent`);
  await press('Right');
  check('Right shows the next featured title', await js(`document.querySelector('.hero h1')?.textContent`) !== first, first);
  await keys('Down', 'Down');
  check('TV Shows has its own rows', (await titles()).length > 2 && !!await on(), await titles());
  await keys('Up', 'Up');
  check('Up goes back to the featured titles', await on() === 'Details', await on());
  await keys('Back');
  check('Back in a tab goes to the tabs first', await on() === 'TV Shows', await on());
  await keys('Right', 'Right'); await until(`document.querySelector('header nav .sel').textContent === 'Kids' && document.querySelectorAll('#view .lanes button').length > 0`);
  const tall = await js(`[...document.querySelectorAll('#view .lanes section')].findIndex(s => s.classList.contains('showcase'))`);
  if (tall >= 0) await keys(...Array(tall + (await js(`!!document.querySelector('#view .hero')`) ? 2 : 1)).fill('Down'));
  await until(`(i => !!i && i.complete && i.naturalWidth > 0)(document.querySelector('.lanes .showcase .on img'))`, 15);
  await shoot('showcase');
  const card = await js(`(() => { const b = document.querySelector('.lanes .showcase .on'), i = b?.querySelector('img'); if (!i) return 'no showcase row on Kids today';
    const r = i.getBoundingClientRect(), c = b.getBoundingClientRect(); return [i.naturalWidth, i.naturalHeight, Math.round(r.width), Math.round(r.height), Math.round(c.top), Math.round(c.bottom)]; })()`);
  check("Kids: Apple's showcase of tall pictures shows them whole, the card inside the screen", Array.isArray(card) && card[1] > card[0] * 2 && Math.abs(card[0] / card[1] - card[2] / card[3]) < .01 && card[4] >= 0 && card[5] <= 1080, card);
  await keys('Back');

  await js(`dispatchEvent(new CustomEvent('homecore-typed', { detail: ${JSON.stringify(JSON.stringify({ text: 'Severance' }))} }))`); await sleep(3);
  check('words typed on a phone open Search and find them: Severance', await chosen() === 'Search' && await js(`document.querySelector('#field b').textContent`) === 'Severance' && /^Severance/.test(await on()), await on());
  await talk('Ted Lasso');
  check('the microphone opens Search and finds Ted Lasso, first result chosen', await chosen() === 'Search' && /^Ted Lasso/.test(await on()), await on());
  await shoot('search');
  await press('Enter');
  await until(`document.querySelectorAll('#product .lanes section').length > 2`);
  await shoot('series');
  check('the series page: Resume where the sample stopped, From the beginning, Trailer', JSON.stringify(await buttons()) === '["Resume S1, E1","From the beginning","Trailer"]', await buttons());
  check('the series page says what is left', /Sample: Pilot · 20 min left/.test(await js(`document.querySelector('#product .note').textContent`)));
  const parts = await titles();
  check('rows: Trailers, Bonus Content, You may also like, Cast & Crew', ['Trailers', 'You may also like', 'Cast & Crew'].every(t => parts.includes(t)), parts);
  check('seasons and all episodes', await js(`document.querySelectorAll('#product .pills button').length`) >= 3 && await js(`document.querySelectorAll('#product .episodes button').length`) > 30);
  await press('Down');
  check('Down: the seasons, the one of the episode first', await on() === 'Season 1', await on());
  await press('Right'); await press('Down');
  check('Right on Season 2, then Down: its first episode', /^Episode 1 · /.test(await on()) && await js(`document.querySelector('#product .pills .sel').textContent`) === 'Season 2', await on());
  await shoot('episodes');
  await keys(...Array(12).fill('Right'));
  check('past the last episode of a season the next season is chosen', await js(`document.querySelector('#product .pills .sel').textContent`) === 'Season 3', await js(`document.querySelector('#product .pills .sel').textContent`));
  await press('Enter');
  check('an episode outside the subscription says so', /Not in your subscription/.test(await on()), await on());
  await keys(...Array(parts.indexOf('You may also like') + 1).fill('Down'));          // the seasons and episodes rows have no title
  const other = await on();
  await press('Enter'); await until(`document.querySelectorAll('#product .buttons button').length > 0`);
  check('a related title opens its own page', await js(`document.querySelectorAll('#view #product').length`) === 1 && !!other, other);
  await press('Back');
  check('Back returns to the series, same title', await on() === other, [other, await on()]);
  await press('Down');
  const person = (await on()).split(' / ')[0];
  await press('Enter'); await until(`!!document.querySelector('#browse .head h1')?.textContent`);
  await shoot('person');
  check(`a person's page: ${person}`, await js(`document.querySelector('#browse .head h1').textContent`) === person && (await titles()).length > 0, await js(`document.querySelector('#browse .head h1')?.textContent`));
  await press('Back');
  await keys(...Array(12).fill('Up'));
  check('Up to the buttons', await on() === 'Resume S1, E1', await on());
  await prefs({ audio: 'es', subtitles: 'zh' });
  await keys('Right', 'Right', 'Enter');
  check('Trailer plays', await until(`document.documentElement.hasAttribute('watching') && document.querySelector('video')?.currentTime > 2`, 20), await state());
  const P = '#homecore-player', film = x => js(`document.querySelector('#video video').${x}`), line = () => js(`document.querySelector('${P} .time').textContent`), shown = () => js(`document.querySelector('${P} .info').classList.contains('shown')`);
  const sub = () => js(`document.querySelector('${P} .sub').textContent`), plays = code => until(`document.querySelector('${P} .sub').textContent.startsWith('${code} ') && document.querySelector('#video video')?.currentTime > 1`, 20);
  const bar = () => js(`[...document.querySelectorAll('${P} .controls button')].map(b => b.textContent + (b.className ? '*' : '')).join()`);
  const list = () => js(`[...document.querySelectorAll('${P} .choices button')].map(b => b.textContent + (b.classList.contains('sel') ? '✓' : '') + (b.classList.contains('on') ? '*' : ''))`);
  const inside = () => js(`(() => { const o = document.querySelector('${P} .controls .on'), b = o.getBoundingClientRect(); return b.left >= 95 && b.right <= innerWidth - 95 ? o.textContent : 'outside ' + Math.round(b.left) + '-' + Math.round(b.right); })()`);
  const to = async label => {          // to a button of the bar, opened if it hid in the meantime
    if (!await bar()) await keys('Up');
    const b = (await bar()).split(','), i = b.findIndex(x => x.endsWith('*')), j = b.findIndex(x => x.replace('*', '') === label);
    await keys(...Array(Math.abs(j - i)).fill(j > i ? 'Right' : 'Left'));
  };
  const jump = async (...k) => { const t = await film('currentTime'); await keys(...k);          // through the proxy a jump can take a second or two to arrive
    await until(`Math.abs(document.querySelector('#video video').currentTime - ${t}) > 5`, 5); return await film('currentTime') - t; };
  const subtitles = off => until(`MusicKit.getInstance().currentTextTrack?.id ${off ? '=== -2' : '>= 0'}`, 5);
  const pill = () => js(`(e => getComputedStyle(e).display === 'none' ? '' : e.textContent)(document.querySelector('${P} .atv-skip'))`);
  check("the family's languages at the start: Spanish sound, simplified Chinese subtitles, the plain tracks", await until(`(k => /^es/.test(k.currentAudioTrack?.language) && k.currentAudioTrack.kind === 'main' && k.currentTextTrack?.language === 'zh-Hans' && k.currentTextTrack.kind === 'subtitles')(MusicKit.getInstance())`, 8), await speaks());
  check('the player shows the series and the trailer', await js(`document.querySelector('${P} h1').textContent`) === 'Ted Lasso' && !!await sub(), await state());
  await keys('Enter');
  check('OK pauses: the line says so, and what is received', await film('paused') === true && /^\d+:\d\d of \d+:\d\d, paused · (\d+p|4K)$/.test(await line()), await line());
  await sleep(5);
  check('while paused the title and the time stay', await shown());
  await keys('Enter');
  check('OK plays again', await film('paused') === false && !/paused/.test(await line()), await line());
  let d = [await jump('Right'), await jump('Left')];
  check('Right jumps 10 s forward, Left 10 s back', Math.abs(d[0] - 10) < 2.5 && Math.abs(d[1] + 10) < 2.5, d);
  await keys('Down');
  check('Down opens the bar: Pause first, no episodes for a trailer, More last', await bar() === 'Pause*,Back 10 s,Forward 10 s,Start over,Audio,Subtitles,More', await bar());
  await shoot('bar');
  await keys('Enter'); await sleep(.4);
  check('Pause in the bar: the film stops, the button says Play', await film('paused') === true && (await bar()).startsWith('Play*,'), await bar());
  d = [await jump('Right', 'Right', 'Enter'), await jump('Left', 'Enter')];
  check('Forward 10 s and Back 10 s in the bar', Math.abs(d[0] - 10) < 1.5 && Math.abs(d[1] + 10) < 1.5, d);
  await keys('Right', 'Right', 'Enter');
  check('Start over', await until(`document.querySelector('#video video').currentTime < 1`, 5), await film('currentTime'));
  await to('Play'); await keys('Enter'); await sleep(.4);
  check('Play in the bar: it plays, the button says Pause', await film('paused') === false && (await bar()).startsWith('Pause*,'), await bar());
  await keys(...Array(8).fill('Right'));
  check('the last button, More, is inside the safe area', await inside() === 'More', await inside());
  await keys('Enter');
  check('More: Speed and Sleep timer, no shelf for a trailer', (await list()).join() === 'Speed*,Sleep timer', await list());
  await shoot('more');
  await keys('Enter');
  check('Speed: 0.75×, Normal, 1.25×, 1.5×, the one in use ticked', (await list()).join() === '0.75×,Normal✓*,1.25×,1.5×', await list());
  await keys('Down', 'Enter'); await sleep(1);
  check('the film runs at the speed chosen, the lists close', await film('playbackRate') === 1.25 && !(await list()).length && await on() === 'More', await film('playbackRate'));
  await keys('Enter', 'Enter'); const speeds = await list(); await keys('Back');
  check('Back in a list of More: More again, one level', (await list()).join() === 'Speed*,Sleep timer', await list());
  await keys('Enter', 'Up', 'Enter');
  check('1.25× is ticked, then Normal again', speeds[2] === '1.25×✓*' && await film('playbackRate') === 1, speeds);
  await keys('Enter', 'Down', 'Enter');
  check('Sleep timer: Off, When this ends, 15 to 90 minutes; Off ticked', (await list()).join() === 'Off✓*,When this ends,15 minutes,30 minutes,45 minutes,60 minutes,90 minutes', await list());
  await shoot('sleep');
  await keys('Down', 'Down', 'Down', 'Enter');
  check('30 minutes: HomeCore is asked for them, the line of the time says so', JSON.stringify(await told('sleep')) === '[{"minutes":30}]' && await line() === 'The TV turns off in 30 minutes' && !(await list()).length && await on() === 'More', [await told('sleep'), await line()]);
  await keys('Enter', 'Down', 'Enter'); const naps = await list(); await keys('Up', 'Up', 'Up', 'Enter');
  check('30 minutes is ticked; Off ends the timer in HomeCore', naps[3] === '30 minutes✓*' && JSON.stringify(await told('sleep')) === '[{"minutes":30},{"minutes":0}]' && await line() === 'The sleep timer is off', [naps, await told('sleep'), await line()]);
  await to('Subtitles'); await keys('Enter');
  let subs = await list();
  check('Subtitles: a list with Off first', subs[0].startsWith('Off') && subs.length > 1, subs.slice(0, 4));
  await keys(...Array(subs.findIndex(x => x.endsWith('*'))).fill('Up'), 'Enter'); await subtitles(true);          // off, whatever was chosen before
  await keys('Enter', 'Down', 'Enter'); await subtitles(false);
  await keys('Enter'); subs = await list();
  await shoot('subtitles');
  check('choosing a language switches subtitles on, it is ticked', subs[0] === 'Off' && subs[1].endsWith('✓*') && await film('textTracks.length') > 0 && await js(`[...document.querySelector('#video video').textTracks].some(t => t.kind !== 'metadata' && t.mode === 'showing')`), subs.slice(0, 3));
  await keys('Up', 'Enter'); await subtitles(true);
  await keys('Enter');
  check('Off is ticked after choosing it', (await list())[0] === 'Off✓*', (await list()).slice(0, 3));
  await keys('Left');
  check('Left closes the list', !(await list()).length && await on() === 'Subtitles', await on());
  await to('Audio'); await keys('Enter');
  const sound = await list();
  check('Audio: the languages, the one in use ticked', sound.length > 1 && sound.filter(x => x.includes('✓')).length === 1, sound.slice(0, 4));
  await press('Back');
  check('Back closes the list, the bar stays', !(await list()).length && await on() === 'Audio', await on());
  await press('Back');
  check('Back closes the bar, the trailer goes on', await js(`document.documentElement.hasAttribute('watching') && !document.querySelector('${P} .open')`) && await film('paused') === false);
  await sleep(4.5);
  check('the title and the time hide by themselves', !await shown());
  check('what was chosen in the bar stays: subtitles off, not the family\'s Chinese again', await kit('currentTextTrack.id') === -2, await speaks());
  await press('Back');
  check('Back again stops and returns to the series', await js(`!document.documentElement.hasAttribute('watching') && !document.querySelector('${P}')`) && await on() === 'Trailer', await on());
  await sleep(3);
  check('the series and Home are asked again after watching, the focus stays', await on() === 'Trailer' && await js(`document.querySelectorAll('#product .episodes button').length`) > 30, await on());
  check('a trailer is not told to HomeCore as something watched', (await told('watch')).length === 0 && (await told('pin')).length === 0, await told('watch'));

  await prefs({ audio: 'de', subtitles: 'off' });
  await keys('Down', 'Left', 'Left', 'Down', 'Right');                                    // Season 1, its second episode: a sample that plays
  check('the sample episode 2 has the focus', /^Episode 2 · .* \/ Sample: /.test(await on()), await on());
  await keys('Enter');
  check('the sample episode plays', await plays('S1, E2'), await state());
  check("the family's other choices at the start of a series: German sound, subtitles off", await until(`(k => /^de/.test(k.currentAudioTrack?.language) && k.currentAudioTrack.kind === 'main' && k.currentTextTrack?.id === -2)(MusicKit.getInstance())`, 8), await speaks());
  await keys('Up');
  check('the bar of an episode: all nine buttons', await bar() === 'Pause*,Back 10 s,Forward 10 s,Start over,Next episode,Episodes,Audio,Subtitles,More', await bar());
  await keys(...Array(8).fill('Right')); await sleep(.3);
  check('the last button stays inside the safe area', await inside() === 'More', await inside());
  await shoot('bar-episode');
  await keys(...Array(8).fill('Left')); await sleep(.3);
  check('and the first one again', await inside() === 'Pause', await inside());
  await keys('Enter'); await until(`(window.__told ?? []).some(t => t[0] === 'watch')`, 5);
  const w = (await told('watch')).pop() ?? {};
  check('a pause tells HomeCore what is watched: the series, season and episode, its address, where it is', w.app === 'Apple TV' && w.title === 'Ted Lasso' && w.detail === 'Season 1, episode 2' && w.url === SERIES
    && w.position_s > 0 && w.position_s < w.duration_s && w.duration_s > 30 && w.playing === false && Object.keys(w).join() === 'app,title,detail,picture,url,position_s,duration_s,playing', w);
  check('the picture of the report is a wide one that loads', /^https:\/\/[A-Za-z0-9.-]+\/\S+$/.test(w.picture) && w.picture.length <= 500
    && await js(`new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth + 'x' + i.naturalHeight); i.onerror = () => r('failed'); i.src = ${JSON.stringify(w.picture ?? '')}; })`) === '640x360', w.picture);
  await to('More'); await keys('Enter');
  check('More of a series: Put on the shelf', (await list()).join() === 'Speed*,Sleep timer,Put on the shelf', await list());
  await keys('Down', 'Down', 'Enter');
  check('Put on the shelf: HomeCore gets the series, the line of the time says so', JSON.stringify(await told('pin')) === JSON.stringify([{ app: 'Apple TV', title: 'Ted Lasso', picture: w.picture, url: SERIES }]) && await line() === 'This is on the shelf now', [await told('pin'), await line()]);
  await shoot('shelf');
  await prefs({ audio: 'de', subtitles: 'off', shelf: [SERIES] });                        // HomeCore's answer
  await keys('Enter');
  check('on the shelf, the line of More is Take off the shelf', (await list())[2] === 'Take off the shelf', await list());
  await keys('Down', 'Down', 'Enter');
  check('Take off the shelf tells HomeCore again and says so', (await told('pin')).length === 2 && await line() === 'This is off the shelf now', [await told('pin'), await line()]);
  await prefs({ audio: 'de', subtitles: 'off' });
  await to('Play'); await keys('Enter');
  check('while it plays HomeCore hears from it within 15 s', await until(`(window.__told ?? []).some(t => t[0] === 'watch' && JSON.parse(t[1]).playing)`, 17), await told('watch'));
  await to('Next episode'); await keys('Enter');
  check('Next episode plays episode 3', await plays('S1, E3'), await state());
  console.log('     the next episode of the series starts with', await speaks(), '(not chosen again by us)');
  // Skip Intro: the sample put two skips into this video's stream list, Apple's player reads them and says when one is offered
  const skips = await js('window.__skips') ?? {};
  await keys('Back');                                                                     // the bar closes: the skip shows without it
  check("Apple's Skip Intro shows with Apple's own words while the film offers it", skips.read && await until(`document.querySelector('${P} .atv-skip').textContent === 'Sample: Skip Intro'`, 12) && await pill() === 'Sample: Skip Intro', [skips, await pill(), await film('currentTime')]);
  await shoot('skip');
  await keys('Enter'); await sleep(1.5);
  let t = await film('currentTime');
  check('OK presses it: the film goes on where the intro ends, the button is gone', t >= 16 && t < 22 && await pill() === '' && await until(`!document.querySelector('#video video').paused`, 5), t);
  await prefs({ audio: 'de', subtitles: 'off', skip_intro: true });
  await kit('seekToTime(0)');
  check('with "skip intros" in HomeCore the intro is skipped by itself', await until(`document.querySelector('#video video').currentTime >= 16`, 9) && await film('currentTime') < 24 && await pill() === '', await film('currentTime'));
  await kit(`seekToTime(${skips.late?.[0] - 2})`);
  const late = await until(`document.querySelector('${P} .atv-skip').textContent === 'Sample: Skip Credits'`, 8); await sleep(2.5);
  t = await film('currentTime');
  check('a skip in the second half is offered but never taken by itself', late && await pill() === 'Sample: Skip Credits' && t > skips.late?.[0] && t < skips.late?.[1], [await pill(), t]);
  await keys('Enter'); await sleep(1);
  check('OK takes it', await film('currentTime') >= skips.late?.[1], await film('currentTime'));
  await prefs({ audio: 'de', subtitles: 'off' }); await kit('seekToTime(20)'); await sleep(1);          // away from the end and from both skips
  await to('Episodes'); await keys('Enter');
  const strip = () => js(`[...document.querySelectorAll('${P} .strip button')].map(b => b.querySelector('span').textContent + ' / ' + b.querySelector('b').textContent + (b.className ? '*' : ''))`);
  check("Episodes: what can be played of the season, this episode chosen", (await strip()).length === 3 && /^Episode 3 · .* \/ Sample: .*\*$/.test((await strip())[1]), await strip());
  await shoot('episodes-strip');
  await js(`(() => { const s = document.querySelector('${P} .sub'); window.__lines = []; (window.__watch = new MutationObserver(() => window.__lines.push(s.textContent.slice(0, 6)))).observe(s, { childList: true }); })()`);
  await keys('Right', 'Enter');
  check('OK on the next one in the row plays episode 4', await plays('S1, E4'), await state());
  check('the line names no other episode on the way', await js(`window.__watch.disconnect(), window.__lines.length > 0 && window.__lines.every(l => l === 'S1, E3' || l === 'S1, E4')`), await js(`[...new Set(window.__lines)].join(' | ')`));
  await to('Pause');
  check('the last episode that can be played has no Next episode', await bar() === 'Pause*,Back 10 s,Forward 10 s,Start over,Episodes,Audio,Subtitles,More', await bar());
  await to('Episodes'); await keys('Enter', 'Left', 'Left', 'Enter');
  check('an episode before the first one played: episode 2', await plays('S1, E2'), await state());
  await to('Episodes'); await keys('Enter', 'Back');
  check('Back closes the episodes', !(await strip()).length && await on() === 'Episodes', await on());
  await keys('Back', 'Back');
  check('Back closes the bar, then stops: the series, the episode has the focus', await js(`!document.documentElement.hasAttribute('watching')`) && /^Episode 2 · /.test(await on()), await on());
  let last = (await told('watch')).pop() ?? {};
  check('stopping tells HomeCore where it stopped', last.playing === false && last.detail === 'Season 1, episode 2' && last.position_s > 0, last);
  await keys('Enter'); await plays('S1, E2');
  await to('More'); await keys('Enter', 'Down', 'Enter', 'Down', 'Enter');
  check('Sleep timer, When this ends: the line says so, HomeCore is not asked yet', await line() === 'The TV turns off when this ends' && (await told('sleep')).length === 2, [await line(), await told('sleep')]);
  await kit('seekToTime(MusicKit.getInstance().currentPlaybackDuration - 5)');
  const ended = await until(`!document.documentElement.hasAttribute('watching')`, 20); await sleep(4);
  check('at the end the player closes, HomeCore is asked to turn the TV off in a minute, the next episode does not start', ended && !await watching() && JSON.stringify((await told('sleep')).pop()) === '{"minutes":1}' && await kit('isPlaying') === false
    && await js(`[...document.querySelectorAll('video')].every(v => v.paused)`) && /^Episode 2 · /.test(await on()) && await kit('continuous') === true, [await state(), await told('sleep'), await kit('playbackState'), await kit('continuous')]);
  last = (await told('watch')).pop() ?? {};
  check('the end is told to HomeCore: episode 2, not playing, at its end', last.playing === false && last.detail === 'Season 1, episode 2' && last.position_s >= last.duration_s - 2, last);
  await keys('Back', 'Back');
  check('Back: Search, then the tabs', await on() === 'Search', await on());

  // HomeCore's addresses. The family's choices are there from the start, as content.js gives them.
  await js(`sessionStorage.homecorePrefs = ${JSON.stringify(JSON.stringify({ ...PREFS, audio: 'fr', subtitles: 'zh' }))}; sessionStorage.homecoreDrop = '1'`);
  let took = await open(SERIES + '#homecore-watch', `document.documentElement.hasAttribute('watching') && document.querySelector('#video video')?.currentTime > 1`, 40);
  t = await film('currentTime');
  check(`#homecore-watch plays the series at once (${took} s), no key pressed: the episode to continue, where it was left`, (await sub()).startsWith('S1, E2 ') && t >= 20 && t < 40, [await state(), t]);
  check('only the page of the series was built for it, not Home', await js(`!!document.querySelector('#view #product') && !document.querySelector('#browse') && !document.querySelector('header nav .sel')`));
  check('HomeCore hears that the screen is well', JSON.stringify(await told('health')) === WELL, await told('health'));
  check("the family's languages, known from the start: French sound, simplified Chinese subtitles, though Apple's player lost the first choice of the sound",
    await until(`(k => /^fr/.test(k.currentAudioTrack?.language) && k.currentTextTrack?.language === 'zh-Hans')(MusicKit.getInstance())`, 10) && await js('window.__dropped') >= 2, [await speaks(), await js('window.__dropped')]);
  await shoot('direct');
  await press('Back'); await sleep(1);
  last = (await told('watch')).pop() ?? {};
  check('Back in that player goes to HomeCore and says where it stopped', await js('window.__home') === 1 && last.playing === false && last.url === SERIES && last.position_s >= 20 && await film('paused') === true, [await js('window.__home'), last]);
  await js(`sessionStorage.removeItem('homecorePrefs'); sessionStorage.removeItem('homecoreDrop')`);
  const NOTE = `(n => !!n && n !== 'Loading…')(document.querySelector('#view #product .note')?.textContent)`, note = () => js(`document.querySelector('#view #product .note')?.textContent`);
  await open('https://tv.apple.com/us/show/silo/umc.cmc.3yksgc857px0k0rqe5zd4jice#homecore-watch', NOTE, 40);
  await shoot('direct-not-entitled');
  check('#homecore-watch for a series outside the subscription: its page shows and says why', !await watching() && /Not in your subscription/.test(await note()) && /^Play /.test(await on()) && await js(`document.querySelector('#product h1').textContent`) === 'Silo', [await state(), await note()]);
  await press('Back');
  check('Back on that page goes to HomeCore', await js('window.__home') === 1);
  await open('https://tv.apple.com/us/movie/gone/umc.cmc.1234567890abcdefghijklmno#homecore-watch', NOTE, 40);
  check('#homecore-watch for a film Apple no longer has: the page says so', !await watching() && await note() === 'This is not on Apple TV any more.', [await state(), await note()]);
  await open('https://tv.apple.com/#homecore-search=ted%20lasso', `/^Ted Lasso/.test(document.querySelector('#homecore .on')?.innerText ?? '')`, 40);
  check('#homecore-search opens Search with the words and what Apple finds', await chosen() === 'Search' && await js(`document.querySelector('#field b').textContent`) === 'ted lasso' && /^Ted Lasso/.test(await on())
    && JSON.stringify(await told('health')) === WELL, [await state(), await told('health')]);

  // The nightly check: a tab that is never shown. No picture is drawn there, so nothing may wait for one.
  const browser = await connect(await (await fetch('http://127.0.0.1:9377/json/version')).json()), { targetId } = await browser.cmd('Target.createTarget', { url: 'about:blank', background: true });
  const hidden = await connect((await pages()).find(p => p.id === targetId)); await prepare(hidden);
  await hidden.cmd('Page.navigate', { url: 'https://tv.apple.com/#homecore-check' });
  const answered = await until(`(window.__told ?? []).some(t => t[0] === 'health')`, 45, hidden.js);
  check('#homecore-check in a hidden tab: Home is built from the data and HomeCore hears that it is well', answered && await hidden.js(`document.visibilityState + window.__hash`) === 'hidden#homecore-check' && JSON.stringify(await told('health', hidden.js)) === WELL
    && await hidden.js(`document.querySelectorAll('#homecore .lanes button').length`) > 10, [await hidden.js(`document.visibilityState + window.__hash`), await told('health', hidden.js)]);
  await sleep(5);
  const media = await hidden.js(`(() => { const all = [], dig = r => { for (const e of r.querySelectorAll('*')) { if (e.matches('video, audio')) all.push(e); if (e.shadowRoot) dig(e.shadowRoot); } }; dig(document); return all.map(v => v.paused ? 'paused' : 'plays'); })()`);
  check('nothing plays there: no film, no preview of Apple\'s page', !media.includes('plays') && !await hidden.js(`document.documentElement.hasAttribute('watching')`), media);
  await browser.cmd('Target.closeTarget', { targetId }); hidden.close(); browser.close();

  await js(`sessionStorage.homecoreGuest = '1'`);
  await open('https://tv.apple.com/us', `(window.__told ?? []).some(t => t[0] === 'health')`, 40);
  check("nobody signed in: HomeCore hears it, and Apple's own page shows, to sign in", JSON.stringify(await told('health')) === JSON.stringify([{ app: 'Apple TV', ok: true, signed_in: false, reason: 'Nobody is signed in' }])
    && await js(`!document.documentElement.hasAttribute('homecore') && getComputedStyle(document.getElementById('homecore')).display === 'none'`), await told('health'));
  await js(`sessionStorage.removeItem('homecoreGuest')`);
  await cmd('Network.enable'); await cmd('Network.setBlockedURLs', { urls: ['*mediakit*', '*musickit*'] });          // Apple's player does not load
  await open('https://tv.apple.com/us', `(window.__told ?? []).some(t => t[0] === 'health')`, 70);
  check("Apple's player never comes: after a minute HomeCore hears that the screen gave up", JSON.stringify(await told('health')) === JSON.stringify([{ app: 'Apple TV', ok: false, signed_in: true, reason: 'Apple TV did not open' }]), await told('health'));
  await cmd('Network.setBlockedURLs', { urls: [] });
  check('no errors of appletv.js', errors === 0, errors);
  console.log(results.every(Boolean) ? `ALL ${results.length} PASSED` : `${results.filter(x => !x).length} OF ${results.length} FAILED`);
}
close();
