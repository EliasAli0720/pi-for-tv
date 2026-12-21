// Home key, or holding Back (Esc) for a second, returns to HomeCore.
let pressed = 0, sent = false;
addEventListener('keydown', e => {
  const back = ['Escape', 'BrowserBack', 'GoBack'].includes(e.key);
  if (back && !e.repeat) pressed = Date.now();
  if (e.key !== 'Home' && e.key !== 'BrowserHome' && !(back && e.repeat && Date.now() - pressed > 900)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (sent) return;                                  // a held key repeats
  sent = true;
  chrome.runtime.sendMessage('home');
  setTimeout(() => sent = false, 2000);               // a music page stays open behind HomeCore
}, true);

// What the page and HomeCore tell each other goes through the top frame. Music pages (music.js, spotify.js): the song goes to HomeCore, the buttons
// of its small player come back. Streaming screens: see "What a streaming screen tells HomeCore" in docs/MODULE_GUIDE.md.
if (top === window) {
  const say = (name, detail) => dispatchEvent(new CustomEvent('homecore-' + name, { detail }));
  addEventListener('homecore-home', () => chrome.runtime.sendMessage('home'));
  addEventListener('homecore-show', () => chrome.runtime.sendMessage('show'));
  addEventListener('homecore-state', e => chrome.runtime.sendMessage({ music: e.detail }));
  for (const name of ['watch', 'pin', 'sleep', 'health']) addEventListener('homecore-' + name, e => chrome.runtime.sendMessage({ [name]: e.detail }));
  const prefs = p => { if (p) { document.documentElement.dataset.homecorePrefs = p; say('prefs', p); } };
  chrome.runtime.sendMessage('prefs').then(prefs, () => { });      // at the start, so a screen has them early
  chrome.runtime.onMessage.addListener((m, _, answer) => {
    if (m === 'ping') answer(true);                   // this page still answers, see the beat in background.js
    else if (m.do) say('do', m.do); else if (m.talk) say('talk', m.talk); else if (m.prefs) prefs(m.prefs);
    else if (m.typed && document.activeElement?.localName !== 'iframe') say('typed', m.typed);      // not while a box inside a frame has the focus: the screen would search for a sign-in name
  });
} else chrome.runtime.onMessage.addListener(m => {   // words from a phone for a sign-in box inside a frame, keys.js writes them
  if (m.typed && document.activeElement?.matches('input, textarea')) dispatchEvent(new CustomEvent('homecore-typed', { detail: m.typed }));
});
