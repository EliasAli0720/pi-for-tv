// Tells HomeCore what Spotify plays, and takes the buttons of its small player. Spotify registers those actions for media keys anyway.
const actions = {}, register = MediaSession.prototype.setActionHandler, start = HTMLMediaElement.prototype.play;
MediaSession.prototype.setActionHandler = function (name, run) { actions[name] = run; return register.call(this, name, run); };
let sound, last;
HTMLMediaElement.prototype.play = function () { sound = this; return start.call(this); };
const playing = () => !!sound && !sound.paused, button = () => document.querySelector('[data-testid="control-button-playpause"]');

function tell(always) {
  const m = navigator.mediaSession.metadata;
  if (!m?.title) return;
  const state = JSON.stringify({ app: 'Spotify', title: m.title, artist: m.artist, art: m.artwork?.at(-1)?.src ?? '', playing: playing() });
  if (state !== last || always) dispatchEvent(new CustomEvent('homecore-state', { detail: last = state }));
}
setInterval(tell, 1000);
const toggle = () => { const run = actions[playing() ? 'pause' : 'play']; run ? run({}) : button()?.click(); };
addEventListener('homecore-do', e => ({ state: () => tell(true), toggle, pause: () => playing() && toggle(), next: () => actions.nexttrack?.({}), previous: () => actions.previoustrack?.({}) })[e.detail]?.());

if (location.hash === '#homecore-play') {            // started from HomeCore: Spotify remembers the last song itself
  const ready = setInterval(() => { if (button() && !button().disabled) { clearInterval(ready); begin(); } }, 1000);
  const begin = () => {                             // Chromium loads the first sound only while the page is visible
    dispatchEvent(new Event('homecore-show')); toggle();
    let tries = 0; const started = setInterval(() => { if (playing() || ++tries > 40) { clearInterval(started); tell(true); dispatchEvent(new Event('homecore-home')); } }, 250);
  };
}
