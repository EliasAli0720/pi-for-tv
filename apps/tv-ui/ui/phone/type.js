// Words for the TV: its search, or the text box that is open there. Backend: apps/api/phone.py. The box is never remembered by the browser.
import { api, el } from './phone.js';

export const title = 'Type on the TV', wants = 'phone';

export function mount(box) {
  const text = el('input', { type: 'text', maxLength: 200, enterKeyHint: 'send', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, ariaLabel: 'Words for the TV' }), said = el('p', { role: 'status' });
  const go = async enter => {
    if (!text.value && !enter) return;
    try {
      const { reached } = await api('POST', '/phone/type', { text: text.value, enter });
      said.textContent = !reached ? 'The TV did not take it. Is it on?' : text.value ? 'Sent.' : 'Enter pressed.';
      if (reached) text.value = '';
    } catch (e) { said.textContent = e.message; }
  };
  const form = el('form', {}, text, el('div', { className: 'row' }, el('button', { className: 'main' }, 'Send'), el('button', { type: 'button', onclick: () => go(true) }, 'Enter')));
  form.onsubmit = e => { e.preventDefault(); go(false); };
  box.append(el('p', {}, 'The words go to the search or the text box that is open on the TV, and passwords are typed with the remote, never here, because this page is not encrypted.'), form, said);
  return () => { };
}
