// The sounds of the remote on other websites. The table and the tones are the ones of ui/sound.js: keep both alike.
// A streaming screen stops its keys for everybody who listens after it, and the order in which Chromium starts the scripts of the manifest is
// not the written one. So this file needs nothing from the extension and runs in either world: it stands in the manifest once for every
// website, and may stand again in front of a screen's own script ("js": ["sound.js", "netflix.js"]), where it is sure to listen first.
(() => {
  const root = document.documentElement;
  if (top !== window || 'homecoreSound' in root.dataset) return;      // only the top frame, and only the first copy
  root.dataset.homecoreSound = '';

  const SOUNDS = {
    move: [[600, 0, .045, .05]],
    select: [[600, 0, .05, .06], [900, .05, .065, .06]],
    back: [[600, 0, .05, .06], [400, .05, .065, .06]],
    listen: [[520, 0, .1, .07], [780, .1, .18, .07]],
    heard: [[780, 0, .1, .07], [520, .1, .18, .07]],
  };
  const KEYS = ['move', 'select', 'back'], GAP = 75, LATE = 80, REST = 30000, BACK = ['Escape', 'BrowserBack', 'GoBack'];      // as in ui/sound.js
  let audio, last = 0, rest;

  const play = name => {
    const now = performance.now();
    // The setting: content.js writes what the background knows onto the page (Settings, Home screen, Sounds). Until then the sounds are on.
    const prefs = JSON.parse(root.dataset.homecorePrefs || '{}'), hour = new Date().getHours(), soft = prefs.evening !== false && (hour >= 21 || hour < 6) ? .5 : 1;      // evening() in ui/core.js
    if (prefs.sounds === false || KEYS.includes(name) && now - last < GAP) return;
    last = now;
    audio ??= new AudioContext();
    clearTimeout(rest); rest = setTimeout(() => audio.suspend(), REST);      // why: see ui/sound.js
    const tones = () => {
      for (const [hz, after, lasts, loud] of SOUNDS[name]) {
        const tone = audio.createOscillator(), level = audio.createGain(), t = audio.currentTime + after;
        tone.frequency.value = hz;
        level.gain.setValueAtTime(0, t); level.gain.linearRampToValueAtTime(loud * soft, t + .005); level.gain.exponentialRampToValueAtTime(.0001, t + lasts);
        tone.connect(level).connect(audio.destination);
        tone.start(t); tone.stop(t + lasts);
      }
    };
    if (audio.state === 'running') tones();
    else audio.resume().then(() => (!KEYS.includes(name) || performance.now() - now < LATE) && tones());
  };

  // Only listens, but for the quick menu: the key goes on to the page as it is. Keys that a screen's script sends to its page are not the remote's.
  addEventListener('keydown', e => {
    const name = !e.isTrusted ? '' : e.key.startsWith('Arrow') ? 'move' : e.key === 'Enter' ? 'select' : BACK.includes(e.key) ? 'back' : '';
    if (name && !(e.repeat && name !== 'move')) play(name);
    if (e.isTrusted && 'homecoreQuick' in root.dataset && (name || e.key === 'F9' || e.key === 'Backspace')) {      // the quick menu is open (quick.js): the page and its screen get no keys
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) dispatchEvent(new CustomEvent('homecore-quick', { detail: e.key }));
    }
  }, true);
  addEventListener('homecore-talk', e => {
    const said = JSON.parse(e.detail);
    if (said.start) play('listen'); else if ('text' in said || 'problem' in said) play('heard');
  });
})();
