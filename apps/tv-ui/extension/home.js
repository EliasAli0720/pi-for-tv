// On HomeCore's own page: passes the buttons of the small player to the music page, and the song back. Answers the beat.
if (!globalThis.connected) {                         // background.js may send this file a second time after a start
  globalThis.connected = true;
  addEventListener('homecore-do', e => chrome.runtime.sendMessage({ do: e.detail }));
  chrome.runtime.onMessage.addListener((m, _, answer) => {
    if (m === 'ping') answer(true);                   // this page still answers, see the beat in background.js
    else if (m.music) dispatchEvent(new CustomEvent('homecore-music', { detail: m.music }));
  });
  addEventListener('play', e => { if (e.target instanceof HTMLMediaElement) chrome.runtime.sendMessage({ do: 'pause' }); }, true);      // a film or song of HomeCore starts
}
