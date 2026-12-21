// A keyboard on the screen for the remote, on sign-in pages made for a real keyboard (Netflix, Apple's account, Prime Video, Disney+).
// It opens when a text field gets the focus. What is typed goes only into that page's own field, passwords show as dots.
// Words typed on a paired phone go into the same field, but never into a password field.
(() => {
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

// Letters in the order of the alphabet, like on a TV. Shift makes one capital letter, Caps all of them.
const ROWS = [[...'abcdefghijklm'], [...'nopqrstuvwxyz'], [...'1234567890@._'], [...'-+!#$%&*?', '.com', 'Shift'], ['Caps', 'Space', 'Delete', 'Clear', 'Done']];
const WIDE = { '.com': 2, Shift: 2, Caps: 2, Space: 5, Delete: 2, Clear: 2, Done: 2 };
const TEXT = 'input:is(:not([type]), [type=text], [type=email], [type=password], [type=tel], [type=search], [type=number]), textarea';
const TICK = 'input:is([type=checkbox], [type=radio]), [role=checkbox], [role=switch], [role=radio]';
const label = el('span'), shown = el('b'), keys = el('div', { className: 'keys' });
const board = el('div', { id: 'homecore-keys', popover: 'manual' }, el('p', {}, label, shown), keys);
const buttons = ROWS.map(row => row.map(k => keys.appendChild(el('button', { tabIndex: -1, textContent: k, style: `grid-column: span ${WIDE[k] || 1}` }))));
let field, y = 0, x = 0, column = 0, shift = false, caps = false;
const secret = new WeakSet();                         // boxes that are or were password boxes: "show password" changes their type, not what is in them
const hidden = () => innerHeight < 100 || innerWidth < 100;                // a frame nobody sees: Apple's sign-in keeps its own fields in one
const ours = () => document.documentElement.hasAttribute('homecore') || hidden();      // or HomeCore's own screen covers the page (music.js, appletv.js)
const open_ = () => field && board.matches(':popover-open');

const valueOf = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set, areaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
function write(text) {            // the way a person typing would: the page sees the change
  if (field.maxLength > 0) text = text.slice(0, field.maxLength);
  (field instanceof HTMLTextAreaElement ? areaValue : valueOf).call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  draw();
}
function draw() {
  const upper = shift !== caps;
  label.textContent = field.placeholder || field.getAttribute('aria-label') || field.labels?.[0]?.textContent
    || field.getAttribute('aria-labelledby')?.split(' ').map(id => document.getElementById(id)?.textContent.trim()).join(' ') || '';
  shown.textContent = field.type === 'password' ? '•'.repeat(field.value.length) : field.value;
  if (field.type === 'password' || /password/.test(field.autocomplete)) secret.add(field);
  buttons.flat().forEach(b => b.classList.toggle('on', b === buttons[y][x]));
  buttons.forEach(row => row.forEach(b => { if (b.textContent.length === 1) b.textContent = upper ? b.textContent.toUpperCase() : b.textContent.toLowerCase(); }));
  buttons[4][0].classList.toggle('lit', caps); buttons[3][10].classList.toggle('lit', shift);
}
function show(input) {
  if (field === input) return;
  field = input; shift = false; caps = false;
  if (!board.isConnected) document.documentElement.append(board);
  if (!board.matches(':popover-open')) board.showPopover();
  input.scrollIntoView({ block: 'center' });
  draw();
}
function hide() { field = undefined; if (board.matches(':popover-open')) board.hidePopover(); }
// Done goes to the next field, and after the last one sends the form, as Enter would.
function done() {
  const now = field, form = now.form, all = [...(form || document).querySelectorAll(TEXT)].filter(f => f === now || (!f.disabled && f.tabIndex >= 0 && f.checkVisibility({ opacityProperty: true, visibilityProperty: true }))), next = all[all.indexOf(now) + 1];
  if (next) { next.focus(); return show(next); }
  hide();
  if (form) form.requestSubmit();
  else for (const type of ['keydown', 'keypress', 'keyup']) now.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
}
function press() {
  const k = buttons[y][x].textContent, v = field.value;
  if (k === 'Shift') shift = !shift;
  else if (k === 'Caps') { caps = !caps; shift = false; }
  else if (k === 'Done') return done();
  else if (k === 'Clear') return write('');
  else if (k === 'Delete') {                          // Backspace first, as from a keyboard: Disney's code boxes only listen to that key
    const typed = field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', code: 'Backspace', keyCode: 8, which: 8, bubbles: true, cancelable: true }));
    return typed ? write(v.slice(0, -1)) : draw();
  }
  else { write(v + (k === 'Space' ? ' ' : k)); shift = false; }
  draw();
}
// Up and down keep the column: a wide key is found from any of its columns.
const start = (row, i) => ROWS[row].slice(0, i).reduce((s, k) => s + (WIDE[k] || 1), 0);
function move(dx, dy) {
  if (dx) { x = Math.max(0, Math.min(buttons[y].length - 1, x + dx)); column = start(y, x); }
  else if (y + dy >= 0 && y + dy < ROWS.length) {
    y += dy; x = buttons[y].findIndex((b, i) => start(y, i) + (WIDE[ROWS[y][i]] || 1) > column);
    if (x < 0) x = buttons[y].length - 1;
  }
  draw();
}
addEventListener('blur', e => { if (e.target === window) hide(); });     // the cursor went to another frame, which shows its own keyboard
addEventListener('focusin', e => {
  if (e.target.matches?.(TEXT) && hidden() && top !== window) parent.postMessage('homecore-keys-hidden', '*');     // the frame around gives the cursor to the field that is seen
  else if (e.target.matches?.(TEXT) && !ours()) show(e.target);
  else if (field && e.target !== field) hide();
}, true);
addEventListener('message', e => {
  if (e.data !== 'homecore-keys-hidden' || ![...document.querySelectorAll('iframe')].some(f => f.contentWindow === e.source) || ours()) return;
  [...document.querySelectorAll(TEXT)].find(f => !f.disabled && f.tabIndex >= 0 && f.checkVisibility({ opacityProperty: true, visibilityProperty: true }))?.focus();
});

// Words from a phone (ui/phone) go into the box the way the keys here do, and its Enter is Done. Never into a password box:
// the phone's page is not encrypted, so the keyboard says that passwords are typed with the remote.
addEventListener('homecore-typed', e => {
  if (ours()) return;                                 // HomeCore's own screen searches for the words
  const on = open_() ? field : document.activeElement, { text, enter } = JSON.parse(e.detail);
  if (!on?.matches?.(TEXT)) return;
  if (open_()) draw(); else show(on);
  if (secret.has(on)) return void (label.textContent = 'Passwords are typed with the remote');
  if (text) write(on.value + text);
  if (enter) done();
});

const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
let held;                                             // a key used here: the page gets neither its press nor its release
for (const type of ['keydown', 'keyup']) addEventListener(type, e => {
  if (!e.isTrusted || ours()) return;                 // done() sends Enter to the page itself
  const goBack = ['BrowserBack', 'GoBack', 'Escape'].includes(e.key), on = document.activeElement;
  const take = () => { e.preventDefault(); if (goBack) e.stopPropagation(); else e.stopImmediatePropagation(); held = e.key; };     // content.js must see a held Back
  if (type === 'keyup') { if (e.key === held) { take(); held = undefined; } return; }
  if (!open_()) {
    // OK on a text field opens the keyboard again after Back closed it. OK on a tick box ticks it, like "Remember me".
    if (e.key !== 'Enter' || !on?.matches?.(`${TEXT}, ${TICK}`)) return;
    take();
    if (!e.repeat) { if (on.matches(TEXT)) { field = undefined; show(on); } else on.click(); }
    return;
  }
  if (!(goBack || e.key === 'Enter' || KEYS[e.key])) return;
  take();
  if (e.repeat && !KEYS[e.key]) return;
  if (goBack) hide(); else if (KEYS[e.key]) move(...KEYS[e.key]); else press();
}, true);
})();
