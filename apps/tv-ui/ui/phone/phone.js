// The page for phones, served by the Pi on the home network only. First the pairing form, then one block per part.
// A part is a file that exports title, wants (its key in the state: only phones that get this key see the part) and mount(box),
// which fills its box once and returns update(state), called on every change. Nothing is redrawn that somebody types in.
// Everything from the TV is put on the page as text (el), never as HTML.
import * as photos from './photos.js';
import * as type from './type.js';
import * as tasks from './tasks.js';
import * as home from './home.js';
import * as tvtime from './tvtime.js';

export const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };

export async function api(method, path, body) {
  const r = await fetch('/api' + path, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('The TV does not answer. Is this phone on the home Wi-Fi?'); });
  const answer = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(typeof answer.detail === 'string' ? answer.detail : r.status === 401 ? 'This phone is not connected to the TV any more' : 'That did not work. Try again'), { status: r.status });
  return answer;
}

const PARTS = [tvtime, photos, type, tasks, home], main = document.querySelector('main'), status = el('p', { role: 'status' });
let update;

function pairing() {
  const code = el('input', { id: 'code', inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7, required: true, value: location.hash.slice(1, 8).replace(/\D/g, '') });      // the picture on the TV carries the code
  const name = el('input', { id: 'name', maxLength: 40, required: true, value: /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'Phone' });
  const error = el('p', { className: 'error', role: 'alert' });
  const form = el('form', {}, el('label', { htmlFor: 'code' }, 'Code on the TV'), code, el('label', { htmlFor: 'name' }, 'Name of this phone'), name, error, el('button', { className: 'main' }, 'Connect'));
  form.onsubmit = async e => {
    e.preventDefault();
    try {
      await api('POST', '/devices/pair', { code: code.value.replace(/\D/g, ''), name: name.value });
      history.replaceState(null, '', location.pathname); start();
    } catch (err) { error.textContent = err.message; }
  };
  main.replaceChildren(el('h1', {}, 'Connect to the TV'), el('p', {}, 'On the TV, open Settings, then Phones, then Connect a phone. It shows the code.'), form);
}

// The state now, then every change. When the connection ends, the TV restarted, the phone slept, or the phone was removed on the TV.
async function live() {
  try { update(await api('GET', '/state')); } catch (e) {
    if (e.status === 401) return pairing();
    status.textContent = e.message; return setTimeout(live, 3000);
  }
  status.textContent = 'Connected to the TV';
  const ws = new WebSocket(`ws://${location.host}/api/events`);
  ws.onmessage = e => update(JSON.parse(e.data));
  ws.onclose = () => setTimeout(live, 2000);
}

async function start() {
  let state;
  try { state = await api('GET', '/state'); } catch (e) {
    if (e.status === 401) return pairing();
    main.replaceChildren(el('h1', {}, 'The TV does not answer'), el('p', {}, 'Check that this phone is on the home Wi-Fi. Trying again.'));
    return setTimeout(start, 3000);
  }
  main.replaceChildren(el('h1', {}, 'HomeCore'), status);
  const updates = PARTS.filter(p => p.wants in state).map(p => { const box = el('div'); main.append(el('section', {}, el('h2', {}, p.title), box)); return p.mount(box); });
  if (!updates.length) main.append(el('p', {}, 'There is nothing for this phone to do yet.'));
  update = s => updates.forEach(u => u(s));
  live();
}
start();
