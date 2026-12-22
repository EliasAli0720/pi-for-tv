// The quick menu over any page: Play/Pause held, or F9 on a keyboard. When the TV stops the apps, when it goes off, the sounds of the remote, and the way home.
// Left and right choose, OK goes to the next value, Back closes. It closes by itself too. While it is open the page gets no keys: sound.js is the first
// script that hears them on every website and hands them over here.
if (top === window && !globalThis.quickMenu) {       // background.js may send this file a second time after a start
  globalThis.quickMenu = true;
  const svg = inside => `<svg viewBox="0 0 24 24" aria-hidden="true">${inside}</svg>`, p = d => `<path d="${d}"/>`;
  const ICON = {                                     // the drawings of ui/signs.js
    clock: '<circle cx="12" cy="12" r="9"/>' + p('M12 6.8V12l3.6 2.2'), moon: p('M19.8 14.6A8.3 8.3 0 0 1 9.4 4.2a8.3 8.3 0 1 0 10.4 10.4z'),
    sound: '<path d="M3 9.2h3.6l5.2-4.3v14.2l-5.2-4.3H3z" fill="currentColor"/>' + p('M15.2 8.9a4.4 4.4 0 0 1 0 6.2M17.9 6a8.5 8.5 0 0 1 0 12'), home: p('M3.5 11.2 12 4l8.5 7.2M5.8 9.6v9.9h4.4v-5.2h3.6v5.2h4.4V9.6'),
  };
  const STEPS = [0, 15, 30, 45, 60, 90], KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Backspace', 'GoBack', 'BrowserBack', 'F9'], root = document.documentElement;
  const send = m => { try { return chrome.runtime.sendMessage(m); } catch { return Promise.reject(); } };      // after an update this page still has the old script
  const later = (v, chosen) => STEPS[(STEPS.indexOf(chosen ?? STEPS.findLast(s => s <= v)) + 1) % STEPS.length];
  let host, shadow, at = 0, now, closing, chosen = {};
  const items = () => [
    { icon: 'clock', words: now.timer ? `TV time ends in ${now.timer} min${now.locked ? '. More only in Settings' : ''}` : 'TV time has no timer', on: !!now.timer,
      ok: () => now.locked && now.timer ? null : set('timer', 'tvtime/timer') },
    { icon: 'moon', words: now.bedtime ? `TV goes off in ${now.bedtime} min` : 'TV stays on', on: !!now.bedtime, ok: () => set('bedtime', 'family/bedtime') },
    { icon: 'sound', words: `Sounds of the remote ${now.sounds ? 'on' : 'off'}`, on: now.sounds, ok: () => { now.sounds = !now.sounds; send({ quick: 'dashboard', body: { sounds: now.sounds } }); } },
    ...(location.host === 'localhost:8000' ? [] : [{ icon: 'home', words: 'HomeCore', ok: () => { close(); send('home'); } }]),
  ];
  function set(name, path) { now[name] = chosen[name] = later(now[name], chosen[name]); send({ quick: path, body: { minutes: now[name] } }); }
  function draw() {
    const all = items();
    shadow.querySelector('div').replaceChildren(...all.map((i, n) => Object.assign(document.createElement('i'), { className: `${n === at ? 'at' : ''}${i.on ? ' on' : ''}`, innerHTML: svg(ICON[i.icon]) })));
    shadow.querySelector('p').textContent = all[at].words;
    clearTimeout(closing); closing = setTimeout(close, 8000);
  }
  function close() {
    clearTimeout(closing); delete root.dataset.homecoreQuick;
    const old = host; host = null;
    if (old) { old.classList.add('out'); setTimeout(() => old.remove(), 220); }
  }
  async function show() {
    now = await send('quick').catch(() => null);
    if (!now || host) return;
    at = 0; chosen = {};
    host = document.createElement('div'); shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>:host { all: initial; position: fixed; inset: auto 0 calc(9 * var(--u)) 0; width: fit-content; margin: 0 auto; border: 0; padding: calc(2.6 * var(--u)) calc(3.4 * var(--u)) calc(2.2 * var(--u)); border-radius: calc(5 * var(--u));
        overflow: visible; background: linear-gradient(#3c4148f5, #1c1f24f5); box-shadow: inset 0 0 0 calc(.15 * var(--u)) #ffffff40, 0 calc(2 * var(--u)) calc(7 * var(--u)) #000a; color: #fff; pointer-events: none; z-index: 2147483647; --u: ${innerWidth / 192}px;
        animation: in .24s cubic-bezier(.2, .7, .2, 1); transition: opacity .2s, transform .2s }
      :host(.out) { opacity: 0; transform: translateY(calc(2 * var(--u))) }
      div { display: flex; justify-content: center; gap: calc(2.4 * var(--u)) }
      i { position: relative; display: grid; place-items: center; width: calc(11 * var(--u)); height: calc(11 * var(--u)); border-radius: 50%; background: #ffffff1f; transition: transform .18s cubic-bezier(.2, .7, .2, 1) }
      i.on::after { content: ""; position: absolute; bottom: calc(1.1 * var(--u)); width: calc(.9 * var(--u)); height: calc(.9 * var(--u)); border-radius: 50%; background: currentColor }
      i.at { background: #fff; color: #000; transform: scale(1.1) }
      svg { width: 48%; height: 48%; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round }
      p { margin: calc(2.2 * var(--u)) 0 0; min-width: calc(62 * var(--u)); text-align: center; font: 650 calc(3 * var(--u))/1.3 "Mona Sans", sans-serif; white-space: nowrap }
      @keyframes in { from { opacity: 0; transform: translateY(calc(3 * var(--u))) } }</style><div></div><p role="status"></p>`;
    host.popover = 'manual'; root.append(host); host.showPopover();
    root.dataset.homecoreQuick = ''; draw();
  }
  function press(key) {
    if (!host) return key === 'F9' && show();
    if (key === 'ArrowLeft' || key === 'ArrowRight') at = Math.max(0, Math.min(items().length - 1, at + (key === 'ArrowLeft' ? -1 : 1)));
    else if (key === 'Enter' || key === 'ArrowUp') items()[at].ok();
    else if (key !== 'ArrowDown') return close();
    if (host) draw();
  }
  addEventListener('keydown', e => {
    if (!e.isTrusted || !(e.key === 'F9' || host && KEYS.includes(e.key))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) press(e.key);
  }, true);
  addEventListener('homecore-quick', e => host && KEYS.includes(e.detail) && press(e.detail));      // from sound.js, only while the menu is open
}
