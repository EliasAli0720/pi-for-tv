// Round pictures of the family, cut out by make-family.py, and before them the ones that were sent for contacts (apps/api/voice.py). Used to choose who is in
// a circle, and the child's own picture.
import { sample, send, ui } from '../core.js';

export const faces = fetch('img/faces/list.json').then(r => r.ok ? r.json() : []).catch(() => []);

// Shows all of them. The first one is what was there in the beginning (html). It opens on the one in use (now). OK hands the chosen one to done(picture), null for the first.
export async function choose(title, first, now, done) {
  const sent = sample ? [] : await send('GET', '/voice/contacts').catch(() => []), all = [...new Set([null, ...sent, ...await faces])], WIDE = 8;
  document.body.insertAdjacentHTML('beforeend', `<div id="faces"><h1>${title}</h1><div><div>${all.map(f => `<button>${f ? `<img src="img/faces/${f}.jpg" alt="">` : first}</button>`).join('')}</div></div></div>`);
  const el = document.querySelector('#faces'), grid = el.querySelector(':scope > div > div'), buttons = [...grid.children];
  let at = Math.max(0, all.findIndex(f => `faces/${f}` === now));      // OK right away changes nothing
  const draw = () => {
    buttons.forEach((b, i) => b.classList.toggle('on', i === at));
    grid.style.transform = `translateY(${-22.5 * Math.max(0, Math.min(Math.floor(at / WIDE) - 1, Math.ceil(all.length / WIDE) - 3))}rem)`;
  };
  ui.overlay(async (key, e) => {
    const to = at + ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -WIDE, ArrowDown: WIDE }[key] || 0);
    if (key === 'Escape' || (key === 'Enter' && !e.repeat)) { el.remove(); ui.overlay(null); if (key === 'Enter') await done(all[at]); return; }
    if (to >= 0 && to < all.length) at = to; else if (key === 'ArrowDown') at = all.length - 1;
    draw();
  });
  draw();
}
