// The open Focus tasks, and a new one. Backend: apps/api/focus.py.
import { api, el } from './phone.js';

export const title = 'Tasks', wants = 'focus';

export function mount(box) {
  const list = el('ul', { className: 'list' }), text = el('input', { maxLength: 80, required: true, placeholder: 'A new task', ariaLabel: 'A new task', enterKeyHint: 'done', autocomplete: 'off' });
  const error = el('p', { className: 'error', role: 'alert' }), form = el('form', { className: 'row' }, text, el('button', { className: 'main' }, 'Add'));
  form.onsubmit = async e => {
    e.preventDefault(); error.textContent = '';
    try { await api('POST', '/focus/tasks', { title: text.value }); text.value = ''; } catch (err) { error.textContent = err.message; }      // the new list comes with the next state
  };
  box.append(list, form, error);
  return state => {
    const open = (state.focus?.tasks || []).filter(t => !t.done);
    list.replaceChildren(...open.length ? open.map(t => el('li', {}, t.title)) : [el('li', { className: 'none' }, 'No open tasks')]);
  };
}
