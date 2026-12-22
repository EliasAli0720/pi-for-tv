const HOME = 'http://localhost:8000/';
const api = (method, path, body) => fetch(HOME + 'api/' + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { });      // HomeCore may be restarting

// Music goes on in its own tab while HomeCore or another app is on the screen.
const MUSIC = { 'Apple Music': 'https://music.apple.com/cn/new?l=en', Spotify: 'https://open.spotify.com/' };
const PAGES = Object.values(MUSIC).map(u => new URL(u).origin + '/');
const isMusic = url => PAGES.some(p => url?.startsWith(p));
const musicTabs = () => chrome.tabs.query({ url: PAGES.map(p => p + '*') });
const toMusic = async action => { for (const t of await musicTabs()) chrome.tabs.sendMessage(t.id, { do: action }).catch(() => { }); };
const toHome = async state => { for (const t of await chrome.tabs.query({ url: HOME + '*' })) chrome.tabs.sendMessage(t.id, { music: JSON.stringify(state) }).catch(() => { }); };

// The app that was left last stays loaded behind HomeCore, muted, so its tile opens it at once (kept, reopen). And while an app is on the screen,
// HomeCore's page waits behind it: the way back is only a change of tabs. Until it is there, the app's own tab becomes HomeCore, as it always did.
let BEHIND = 8000, KEEP = 3 * 3600e3;                // ms: when HomeCore's page loads behind an app (the app comes first), and how long an app stays
const REST = 5000;                                   // ms after which an app that was left in the middle of a film goes back to its first page
let until = 0, resting;
const isHome = t => t.url?.startsWith(HOME);
const kept = async () => (await chrome.tabs.query({})).find(t => !t.active && appOf(t.url) && t.id !== check?.tab);
const ready = (home, app = '') => chrome.tabs.sendMessage(home, { ready: app }).catch(() => { });      // home.js writes it onto HomeCore's page, app.js reads it there
async function drop() {                              // the app behind HomeCore goes
  const t = await kept(), home = (await chrome.tabs.query({})).find(isHome);
  if (t && home?.active) { chrome.tabs.remove(t.id); ready(home.id); }
}
async function reopen() {
  const t = await kept();
  if (!t) return;
  clearTimeout(resting); toMusic('pause');
  chrome.tabs.update(t.id, { muted: false, active: true });
}

// close: the app does not stay, its time is over.
async function goHome(tabId, query = '', close = false) {
  const tabs = await chrome.tabs.query({}), from = tabs.find(t => t.id === tabId), music = from && isMusic(from.url) && !query;
  const waits = !query && tabs.find(t => isHome(t) && t.id !== tabId), app = waits && !close && !music && appOf(from?.url);
  let home = tabId;
  if (waits) await chrome.tabs.update(home = waits.id, { active: true });
  else if (music) home = (await chrome.tabs.create({ url: HOME })).id;
  else await chrome.tabs.update(tabId, { url: HOME + query, active: true });
  clearTimeout(resting);
  if (app) {
    chrome.tabs.update(tabId, { muted: true }); until = Date.now() + KEEP;
    if (from.audible) resting = setTimeout(async () => { if ((await kept())?.id === tabId) chrome.tabs.update(tabId, { url: APPS[app] }); }, REST);
  }
  for (const t of tabs) if (t.id !== home && !isMusic(t.url) && !(app && t.id === tabId) && t.id !== check?.tab) chrome.tabs.remove(t.id);
  if (waits) ready(home, app || '');
}

async function act(action) {                         // a button of the small player in HomeCore
  if (action === 'open') reopen();
  else if (action === 'show') { const [t] = await musicTabs(); if (t) chrome.tabs.update(t.id, { active: true }); }
  else if (action.startsWith('start:')) chrome.tabs.create({ url: MUSIC[action.slice(6)] + '#homecore-play', active: false });
  else toMusic(action);
}

// The streaming apps and the page each one starts on. Their screens tell HomeCore what plays, see "What a streaming screen tells HomeCore"
// in docs/MODULE_GUIDE.md. The name of the app comes from the address, never from the page, and other sites and frames are not heard.
const APPS = { Netflix: 'https://www.netflix.com/browse', 'Apple TV': 'https://tv.apple.com/', 'Prime Video': 'https://www.primevideo.com/', 'Disney+': 'https://www.disneyplus.com/home', YouTube: 'https://www.youtube.com/tv' };
const appOf = url => Object.keys(APPS).find(a => url?.startsWith(new URL(APPS[a]).origin + '/'));
const TELLS = { watch: ['POST', 'watch/now'], pin: ['PUT', 'watch/shelf'], sleep: ['PUT', 'family/bedtime'], health: ['POST', 'watch/health'] };
const PICTURE = /^https:\/\/[A-Za-z0-9.-]+([/?#][^\s\\]*)?$/, seconds = v => v > 0 && v <= 1e6 ? +v : 0;      // what apps/api/watch.py takes
function told(message, sender) {
  const kind = Object.keys(TELLS).find(k => message[k]), app = appOf(sender.url);
  if (!kind || !app || sender.frameId !== 0) return;
  let said; try { said = JSON.parse(message[kind]); } catch { }
  if (!said || typeof said !== 'object') return;
  // HomeCore refuses a whole report for one wrong part, and then the time is not counted. A live film has no length, and without a picture a title is only not offered again.
  if (kind === 'watch') Object.assign(said, { position_s: seconds(said.position_s), duration_s: seconds(said.duration_s), picture: PICTURE.test(said.picture) && said.picture.length <= 500 ? said.picture : '' });
  api(...TELLS[kind], kind === 'sleep' ? { minutes: said.minutes } : { ...said, app });
  if (kind === 'health' && sender.tab.id === check?.tab) check.done(true);
}

// What a screen gets back: the family's choices, and of the shelf only its own app's part, for the name of its pin button.
// So no website learns what is on the shelf from the others, and any other website only whether and how loud the remote sounds (sound.js).
// over: TV time is over for what is open now (apps/api/tvtime.py): the timer ran out, or the time of today is used up.
let prefs;
const prefsFor = url => { const app = appOf(url); return prefs && JSON.stringify(app ? { ...prefs, shelf: prefs.shelf.filter(u => appOf(u) === app) } : { sounds: prefs.sounds, evening: prefs.evening }); };
async function know(dashboard, watch, tvtime) {
  const now = { audio: watch?.prefs?.audio ?? '', subtitles: watch?.prefs?.subtitles ?? '', skip_intro: !!watch?.prefs?.skip_intro, sounds: dashboard.sounds !== false, evening: dashboard.evening !== false, shelf: (watch?.shelf ?? []).map(p => p.url), over: !!tvtime?.stop };
  if (JSON.stringify(now) === JSON.stringify(prefs)) return;
  prefs = now;
  for (const t of await chrome.tabs.query({})) chrome.tabs.sendMessage(t.id, { prefs: prefsFor(t.url) }, { frameId: 0 }).catch(() => { });
}

// The quick menu (quick.js): what it shows, and the three things it may change.
const QUICK = { 'tvtime/timer': b => [0, 15, 30, 45, 60, 90].includes(b?.minutes), 'family/bedtime': b => [0, 15, 30, 45, 60, 90].includes(b?.minutes), dashboard: b => typeof b?.sounds === 'boolean' && Object.keys(b).length === 1 };
let quick;
const minutes = end => end && end * 1000 > Date.now() ? Math.ceil((end * 1000 - Date.now()) / 60000) : 0;

chrome.runtime.onMessage.addListener((message, sender, answer) => {
  if (message === 'prefs') return answer(prefsFor(sender.url));      // a page asks at its start
  if (message === 'ready') { kept().then(t => answer(t ? appOf(t.url) : '')); return true; }      // and HomeCore's, which app waits behind it
  if (sender.tab.id === check?.tab && !message.health) return;       // a page of the nightly check only says how it is
  if (message === 'quick') return answer(quick && { ...quick, timer: minutes(quick.timer), bedtime: minutes(quick.bedtime) });
  if (message.quick) return QUICK[message.quick]?.(message.body) && void api('PUT', message.quick, message.body);
  if (message === 'home') goHome(sender.tab.id);
  else if (message === 'show') chrome.tabs.update(sender.tab.id, { active: true });
  else if (message.music) toHome(JSON.parse(message.music));
  else if (message.do) act(message.do);
  else told(message, sender);
});
// After a start the first page opens before this extension is ready, so it gets its scripts now. Each one runs only once in a page.
const connect = async () => { for (const t of await chrome.tabs.query({ url: HOME + '*' })) for (const file of ['home.js', 'notice.js', 'quick.js']) chrome.scripting.executeScript({ target: { tabId: t.id }, files: [file] }).catch(() => { }); };
connect(); setTimeout(connect, 3000);
chrome.runtime.onStartup.addListener(connect);       // makes Chromium run this file at every start

// Only one thing plays: another app pauses the music, another music service replaces it.
chrome.webNavigation.onCommitted.addListener(async d => {
  if (d.frameId || d.url.startsWith(HOME) || !d.url.startsWith('http') || d.tabId === check?.tab) return;
  if (!isMusic(d.url)) return toMusic('pause');
  for (const t of await musicTabs()) if (t.id !== d.tabId) chrome.tabs.remove(t.id);
});

// An app opened: the one before leaves, and after a while HomeCore's page loads behind it.
chrome.webNavigation.onCommitted.addListener(async d => {
  if (d.frameId || !appOf(d.url) || (await front())?.id !== d.tabId) return;
  for (const t of await chrome.tabs.query({})) if (t.id !== d.tabId && appOf(t.url) && t.id !== check?.tab) chrome.tabs.remove(t.id);
  setTimeout(async () => {
    const t = await front();
    if (t?.id === d.tabId && appOf(t.url) && !(await chrome.tabs.query({})).some(isHome)) chrome.tabs.create({ url: HOME, active: false });
  }, BEHIND);
});

// A browser error page has no way back with a remote, so never stay on one.
chrome.webNavigation.onErrorOccurred.addListener(d => {
  if (d.frameId || d.error === 'net::ERR_ABORTED') return;
  if (d.tabId === check?.tab) return check.done('The page did not load');      // the nightly check: often the network, not the screen
  if (d.url.endsWith('#homecore-play')) { chrome.tabs.remove(d.tabId); return toHome({ failed: true }); }      // the hidden page did not load
  setTimeout(async () => {                             // HomeCore's page: the backend is restarting. Behind an app nothing comes to the front, and an app that was left just goes
    const home = d.url.startsWith(HOME), seen = (await chrome.tabs.get(d.tabId).catch(() => { }))?.active;
    if (seen) goHome(d.tabId, home ? '' : '?failed'); else if (seen === false) home ? chrome.tabs.update(d.tabId, { url: HOME }) : drop();
  }, d.url.startsWith(HOME) ? 2000 : 0);
});

// Websites are made for a desk. From the sofa they need larger text. YouTube's TV version is large already.
const YOUTUBE = 'https://www.youtube.com/tv';
chrome.webNavigation.onCommitted.addListener(d => { if (!d.frameId && !d.url.startsWith(HOME)) chrome.tabs.setZoom(d.tabId, d.url.startsWith(YOUTUBE) ? 1 : 1.5); });

// The name that opens YouTube's TV version, see youtube.js.
chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [2], addRules: [{
  id: 2, condition: { requestDomains: ['www.youtube.com'], resourceTypes: ['main_frame', 'xmlhttprequest', 'script', 'other'] },
  action: { type: 'modifyHeaders', requestHeaders: [{ header: 'user-agent', operation: 'set', value: navigator.userAgent.replace(/\(([^)]*)\)/, '($1; SmartTV; HomeCore)') }] },
}] });

// Ad filter: ads.json holds the rule. It is loaded into memory here, because rules named in the manifest need a writable folder,
// and an error in them would disable this whole extension with the Home key. The switch is in HomeCore.
let filtering;
async function filter() {
  const { on } = await (await fetch(HOME + 'api/ads')).json();
  if ((on !== false) === filtering) return;
  filtering = on !== false;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1], addRules: filtering ? await (await fetch(chrome.runtime.getURL('ads.json'))).json() : [],
  });
}
filter();
chrome.webNavigation.onBeforeNavigate.addListener(d => { if (!d.frameId && !d.url.startsWith(HOME)) filter(); });

// Only the number of stopped requests goes to HomeCore.
let blocked = 0;
chrome.webRequest.onErrorOccurred.addListener(d => {
  if (d.error !== 'net::ERR_BLOCKED_BY_CLIENT' || blocked++) return;
  setTimeout(() => {
    fetch(HOME + 'api/ads/blocked', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ count: blocked }) });
    blocked = 0;
  }, 5000);
}, { urls: ['<all_urls>'] });

// What HomeCore says while another page is on the screen: the words from the remote's microphone or from a phone go to the page in front,
// and a new voice message, bedtime or the end of the children's time shows a short notice on every page. This connection also keeps this file awake.
const WARN = [10, 5, 1];
let ears, unheard, warned, spent;
const front = async () => (await chrome.tabs.query({ active: true }))[0];
const notice = async what => { const t = await front(); if (t) chrome.tabs.sendMessage(t.id, { notice: what }).catch(() => { }); };      // words, or the people who sent something
const picture = async file => new Uint8Array(await (await fetch(`${HOME}img/${file}.jpg`)).arrayBuffer()).toBase64();
const takesWords = async () => { const t = await front(); return t?.url?.startsWith(PAGES[0]) || appOf(t?.url) ? t : null; };      // Apple Music and the streaming apps search by voice
const hear = async () => { const music = await takesWords(); if (ears?.readyState === 1) ears.send(music ? 'hears' : 'deaf'); };
function listen() {
  ears = new WebSocket(HOME.replace('http', 'ws') + 'api/events');
  ears.onopen = hear;
  ears.onclose = () => setTimeout(listen, 3000);
  ears.onmessage = async e => {
    const { talk, typed, voice, family, dashboard, watch, tvtime, network } = JSON.parse(e.data);
    if (talk) {
      const music = await takesWords();
      if (!music) return;
      if (talk.start) fetch(HOME + 'api/voice/to', { method: 'PUT' });
      chrome.tabs.sendMessage(music.id, { talk: JSON.stringify(talk) }).catch(() => { });
    }
    if (typed) {                                      // HomeCore's own page has them already
      const t = await front();
      if (t && !t.url?.startsWith(HOME)) chrome.tabs.sendMessage(t.id, { typed: JSON.stringify(typed) }).catch(() => { });
    }
    if (voice) {
      const from = voice.people.filter(p => unheard && p.unheard > unheard[p.name]);
      unheard = Object.fromEntries(voice.people.map(p => [p.name, p.unheard]));
      if (from.length) notice(await Promise.all(from.map(async p => ({ name: p.name, count: p.unheard, picture: await picture(p.picture) }))));
    }
    if (family) {
      const left = family.bedtime ? Math.ceil((family.bedtime - family.now) / 60) : null, step = left > 0 ? WARN.findLast(m => left <= m) : null;
      if (step && warned !== step) notice(left === 1 ? 'Bedtime in 1 minute' : `Bedtime in ${left} minutes`);
      warned = step;
    }
    // The whole state: after every change, and every 10 s. The check only while foreign sites work: with the Mac asleep all four would look broken.
    if (dashboard) { quick = { timer: tvtime?.timer?.end, bedtime: family?.bedtime, sounds: dashboard.sounds !== false, locked: !!tvtime?.locked }; know(dashboard, watch, tvtime); limit(tvtime); if (['ok', 'slow'].includes(network?.verdict)) nightly(watch?.checked); }
  };
}
listen();
chrome.tabs.onActivated.addListener(hear);
chrome.webNavigation.onCommitted.addListener(d => { if (!d.frameId) hear(); });

// TV time (apps/api/tvtime.py), while a streaming app is on the screen: the same warnings as before bedtime, and when the timer ran out
// or the time of today is used up, the TV returns to HomeCore. HomeCore does not open the apps again until somebody gives more time.
async function limit(time) {
  const t = await front(), app = appOf(t?.url);
  const left = app && time?.left_s != null ? Math.ceil(time.left_s / 60) : null, step = left > 0 ? WARN.findLast(m => left <= m) : null;
  if (app && time?.stop) goHome(t.id, '', true);
  else if (step && spent !== step) notice(left === 1 ? 'TV time ends in 1 minute' : `TV time ends in ${left} minutes`);
  spent = step;
}

// The beat tells HomeCore that the page in front still answers. HomeCore restarts the screen when the beats stop, so each one needs a fresh answer.
// A page that is still loading, or one of the browser's own, has nobody who could answer and counts as well.
setInterval(async () => {
  const t = await front();
  const well = t && (!/^https?:/.test(t.url) || t.status === 'loading'
    || await Promise.race([chrome.tabs.sendMessage(t.id, 'ping', { frameId: 0 }).catch(() => false), new Promise(r => setTimeout(r, 5000))]));
  if (well && ears?.readyState === 1) ears.send('beat');
  if (until && Date.now() > until) { until = 0; drop(); }
}, 15000);

// Every night between 3 and 5, while HomeCore is on the screen and nothing sounds, each service that HomeCore draws a screen for is opened
// behind it, one after the other: its screen says whether it still draws and is signed in. A key that brings another page to the front ends this.
const CHECKED = ['Netflix', 'Apple TV', 'Prime Video', 'Disney+'];
let night, check;                                    // the day it was done, and while it runs: the tab, and what ends the wait for it: true, 'stop', or why it failed
async function nightly(last) {
  const now = new Date(), hour = now.getHours();
  if (check || hour < 3 || hour > 4 || night === now.toDateString() || now / 1000 - last < 12 * 3600) return;
  check = {};
  try {
    if ((await chrome.tabs.query({ audible: true })).length) return;
    await drop();
    for (const app of CHECKED) {
      if (!(await front())?.url?.startsWith(HOME)) return;
      const tab = await chrome.tabs.create({ url: APPS[app] + '#homecore-check', active: false });
      chrome.tabs.update(tab.id, { muted: true });
      const answer = await new Promise(done => { check = { tab: tab.id, done }; setTimeout(done, 60000); });
      chrome.tabs.remove(tab.id).catch(() => { });
      if (answer === 'stop') return;
      if (answer !== true) await api('POST', 'watch/health', { app, ok: false, signed_in: true, reason: answer || 'It did not answer' });      // signed_in: nothing says otherwise, and Settings shows the reason only then
    }
    night = now.toDateString();
    api('POST', 'watch/checked');
  } finally { check = undefined; }
}
const stop = async () => { if (check && !(await front())?.url?.startsWith(HOME)) check?.done?.('stop'); };
chrome.tabs.onActivated.addListener(stop);
chrome.webNavigation.onCommitted.addListener(d => { if (!d.frameId) stop(); });
chrome.tabs.onRemoved.addListener(id => { if (id === check?.tab) check.done('stop'); });
