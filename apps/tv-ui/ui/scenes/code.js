// The parents' code: four arrows on the remote. The marks show how many were pressed, and only while a new code is chosen also which.
import { $, esc, ui } from '../core.js';

const ARROWS = { ArrowUp: 'U', ArrowDown: 'D', ArrowLeft: 'L', ArrowRight: 'R' }, TURN = { U: 0, R: 90, D: 180, L: 270 };
const arrow = c => `<svg viewBox="0 0 24 24" aria-hidden="true" style="rotate:${TURN[c]}deg"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>`;

// check(code) may throw with the reason why it is not right. Afterwards the screen closes and done() runs. Back closes it without.
function enter(title, hint, shown, check, done) {
  document.body.insertAdjacentHTML('beforeend', `<div id="code" role="dialog" aria-label="${esc(title)}"><h1>${esc(title)}</h1><div><i></i><i></i><i></i><i></i></div><p role="status">${esc(hint)}</p></div>`);
  const box = $('#code'), marks = [...box.querySelectorAll('i')], words = box.querySelector('p');
  let code = '', busy = false;
  const draw = () => marks.forEach((m, i) => { m.className = i < code.length ? 'full' : ''; m.innerHTML = shown && code[i] ? arrow(code[i]) : ''; });
  const close = () => { box.remove(); ui.overlay(null); };
  ui.overlay(async (key, e) => {
    if (key === 'Escape') return close();
    if (!ARROWS[key] || busy || e.repeat) return;
    code += ARROWS[key]; words.textContent = hint; draw();
    if (code.length < 4) return;
    busy = true;
    const entered = code;
    try {
      await Promise.all([check(entered), new Promise(r => setTimeout(r, 260))]);      // the last mark is seen before the screen goes
      if (box.isConnected) { close(); done(entered); }
    } catch (err) {
      words.textContent = err.message; code = ''; draw();
      box.children[1].animate({ translate: ['0', '-1.6rem', '1.6rem', '-.8rem', '0'] }, { duration: 360, easing: 'ease-in-out' });
    }
    busy = false;
  });
}

export const ask = (check, done) => enter("Parents' code", 'Press the four arrows', false, check, done);

// A new code, twice, so that a slip does not lock anybody out.
export const choose = save => enter("A new parents' code", 'Press four arrows and remember them', true, () => { },
  code => enter('The same again', 'Press the same four arrows', false, async again => { if (again !== code) throw new Error('That was another code. Press it again, or Back'); await save(code); }, () => { }));
