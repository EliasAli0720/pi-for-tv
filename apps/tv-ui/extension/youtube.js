// YouTube's TV version, made for remotes. YouTube opens it only for smart TVs, so HomeCore says what it is. background.js sends the same name.
(() => {          // nothing here may replace the page's own names
const agent = navigator.userAgent.replace(/\(([^)]*)\)/, '($1; SmartTV; HomeCore)');
Object.defineProperty(Navigator.prototype, 'userAgent', { get: () => agent });

// The Pi plays H.264 in hardware. Other formats would stutter in 1080p, so YouTube should not send them.
const slow = /av01|vp0?[89]|hev1|hvc1/i;
const supported = MediaSource.isTypeSupported.bind(MediaSource), canPlay = HTMLMediaElement.prototype.canPlayType, decoding = MediaCapabilities.prototype.decodingInfo;
MediaSource.isTypeSupported = type => !slow.test(type) && supported(type);
HTMLMediaElement.prototype.canPlayType = function (type) { return slow.test(type) ? '' : canPlay.call(this, type); };
MediaCapabilities.prototype.decodingInfo = async function (c) {
  return slow.test(c.video?.contentType) ? { supported: false, smooth: false, powerEfficient: false } : decoding.call(this, c);
};

const key = (target, type, name, code) => target.dispatchEvent(new KeyboardEvent(type, { key: name, code: name, keyCode: code, which: code, bubbles: true, cancelable: true }));

// Back on the remote is Esc for YouTube. Leaving YouTube leads to HomeCore.
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  if (e.key !== 'BrowserBack') return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) key(e.target, type, 'Escape', 27);
}, true);
window.close = () => { location.href = 'http://localhost:8000/'; };

// Presses OK on Skip as soon as YouTube offers it. Until then there is only a countdown, and the button does not exist.
// Only while Skip is selected, because OK would open the advertiser's page if that is selected.
setInterval(() => {
  const skip = document.querySelector('ytlr-skip-button-renderer.zylon-focus');
  if (skip) for (const type of ['keydown', 'keyup']) key(skip.querySelector('ytlr-button') || skip, type, 'Enter', 13);
}, 500);

// Every film starts in 1080p. If the connection cannot keep up, YouTube chooses the quality again.
let film, stalls;
const quality = q => document.querySelector('.html5-video-player')?.setPlaybackQualityRange?.(q, q);
addEventListener('playing', () => {
  if (film === location.hash || !location.hash.startsWith('#/watch') || document.querySelector('.ad-showing')) return;
  film = location.hash; stalls = 0; quality('hd1080');
}, true);
addEventListener('waiting', e => { if (!e.target.seeking && ++stalls === 3) quality('auto'); }, true);

// Tells HomeCore what plays, like the screens of the other services (docs/MODULE_GUIDE.md): every 15 s, and once when it pauses, ends or is left.
// Not during an ad, and not for the short films YouTube shows by itself while one looks around. The title and the channel are in the browser's
// own media controls, YouTube's player on TV does not say them.
const player = () => document.querySelector('.html5-video-player');
let told;                                            // what HomeCore heard last
const send = () => dispatchEvent(new CustomEvent('homecore-watch', { detail: JSON.stringify(told) }));
function tell(playing) {
  const p = player(), id = p?.getVideoData?.().video_id, m = navigator.mediaSession.metadata, list = new URLSearchParams(location.hash.split('?')[1]).get('list');
  if (!id || !m?.title || !location.hash.startsWith('#/watch') || document.querySelector('.ad-showing')) return;
  told = { app: 'YouTube', title: m.title, detail: m.artist, picture: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, url: `https://www.youtube.com/tv#/watch?v=${id}${list ? `&list=${list}` : ''}`,
    position_s: Math.floor(p.getCurrentTime()), duration_s: Math.floor(p.getDuration()), playing };
  send();
}
setInterval(() => { if (player()?.getPlayerState?.() === 1) tell(true); }, 15000);
for (const type of ['pause', 'ended']) addEventListener(type, () => tell(false), true);
const left = () => { if (told?.playing) { told.playing = false; send(); } };      // Back closes the film without a pause
addEventListener('hashchange', () => { if (!location.hash.startsWith('#/watch')) left(); });
addEventListener('pagehide', left);

// Words from the microphone or from a phone open YouTube's own search. HomeCore's search opens the same address.
for (const type of ['homecore-talk', 'homecore-typed']) addEventListener(type, e => { const { text } = JSON.parse(e.detail); if (text) location.hash = '#/search?q=' + encodeURIComponent(text); });
})();
