// Short sounds for the remote, made here from single tones: no sound files. They are quiet, the TV's volume is set for films.
// play('move' | 'select' | 'back' | 'edge' | 'listen' | 'heard' | 'notice'). extension/sound.js has the same table for other websites: keep both alike.
import { evening, state } from './core.js';

// One line per tone: [Hz, starts after s, lasts s, loudness 0 to 1, wave]
const SOUNDS = {
  move: [[600, 0, .045, .05]],
  edge: [[140, 0, .08, .09, 'triangle']],
  select: [[600, 0, .05, .06], [900, .05, .065, .06]],
  back: [[600, 0, .05, .06], [400, .05, .065, .06]],
  listen: [[520, 0, .1, .07], [780, .1, .18, .07]],
  heard: [[780, 0, .1, .07], [520, .1, .18, .07]],
  notice: [[880, 0, .16, .07], [1320, .14, .36, .06]],
};
const KEYS = ['move', 'edge', 'select', 'back'], GAP = 75;       // a held key repeats 12 times a second (system/labwc.xml), and each step is heard
const LATE = 80, REST = 30000;      // ms. A key's sound later than LATE is left out. The sound card stays open REST after the last key, see play()
let audio, last = 0, rest;

export function play(name) {
  const now = performance.now();
  if (state.dashboard?.sounds === false || KEYS.includes(name) && now - last < GAP) return;
  last = now;
  audio ??= new AudioContext();
  // The sound card takes a moment to start, and a tick that comes after its key feels like a slow remote, or like two presses. So the card
  // stays open for REST after a key (left open for good it would look as if something played all day), and while it starts, a key is silent.
  clearTimeout(rest); rest = setTimeout(() => audio.suspend(), REST);
  const tones = () => {
    for (const [hz, after, lasts, loud, wave = 'sine'] of SOUNDS[name]) {
      const tone = audio.createOscillator(), level = audio.createGain(), t = audio.currentTime + after;
      tone.type = wave; tone.frequency.value = hz;
      level.gain.setValueAtTime(0, t); level.gain.linearRampToValueAtTime(loud * (evening() ? .5 : 1), t + .005); level.gain.exponentialRampToValueAtTime(.0001, t + lasts);      // no click at either end
      tone.connect(level).connect(audio.destination);
      tone.start(t); tone.stop(t + lasts);
    }
  };
  if (audio.state === 'running') tones();
  else audio.resume().then(() => (!KEYS.includes(name) || performance.now() - now < LATE) && tones());
}
