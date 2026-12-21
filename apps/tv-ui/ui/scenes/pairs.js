// Find the pairs: twelve cards, six family pictures. Arrows and OK are enough, so small children can play it alone.
import { ui } from '../core.js';
import { faces } from './faces.js';

const WIDE = 4, shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };

export async function start() {
  const all = (await faces).filter(f => f.endsWith('-0'));              // one per picture, so no two pairs look alike
  if (all.length < 6) throw new Error('This needs six family pictures');
  document.body.insertAdjacentHTML('beforeend', '<div id="pairs"><div></div><section><h1></h1><p></p></section></div>');
  const el = document.querySelector('#pairs'), table = el.firstChild, [title, text] = el.lastChild.children;
  let cards, at, open, tries, timer;
  const draw = () => [...table.children].forEach((b, i) => b.className = [i === at && 'on', (open.includes(i) || cards[i].found) && 'open', cards[i].found && 'found'].filter(Boolean).join(' '));
  const say = (a, b) => { title.textContent = a; text.textContent = b; };
  function deal() {
    const six = shuffle([...all]).slice(0, 6);
    cards = shuffle([...six, ...six]).map(face => ({ face, found: false })); at = 0; open = []; tries = 0;
    table.innerHTML = cards.map(c => `<button><i></i><img src="img/faces/${c.face}.jpg" alt=""></button>`).join('');
    say('Find the pairs', 'Turn two cards over. Do they show the same picture?'); draw();
  }
  function turn() {
    if (cards.every(c => c.found)) return deal();
    if (open.length === 2) { clearTimeout(timer); open = []; }
    if (cards[at].found || open.includes(at)) return draw();
    open.push(at);
    if (open.length === 2) {
      tries++;
      if (cards[open[0]].face === cards[open[1]].face) {
        for (const i of open) cards[i].found = true;
        open = []; const missing = cards.filter(c => !c.found).length / 2;
        missing ? say('A pair!', missing === 1 ? 'One more' : `${missing} more`) : say('You found them all!', `${tries} tries. OK deals again`);
      } else { say('Not the same', 'Remember where they are'); timer = setTimeout(() => { open = []; draw(); }, 1600); }
    }
    draw();
  }
  ui.overlay((key, e) => {
    if (key === 'Escape') { clearTimeout(timer); el.remove(); return ui.overlay(null); }
    if (key === 'Enter') return e.repeat || turn();
    const x = at % WIDE, to = { ArrowLeft: x > 0 && at - 1, ArrowRight: x < WIDE - 1 && at + 1, ArrowUp: at >= WIDE && at - WIDE, ArrowDown: at < cards.length - WIDE && at + WIDE }[key];
    if (Number.isInteger(to)) { at = to; draw(); }
  });
  deal();
}
