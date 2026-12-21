// The page for phones. First the pairing form, then one block per section.
// A section is a file that exports: title, wants (its key in the state), and mount(el, api) which fills el once and returns update(state), called on every change.
import * as voice from './voice.js';
import * as tasks from './tasks.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const SECTIONS = [voice, tasks];
const main = document.querySelector('main');

export async function api(method, path, body) {
  const raw = body instanceof Blob;
  const r = await fetch('/api' + path, body === undefined ? { method } : { method, headers: { 'Content-Type': raw ? body.type : 'application/json' }, body: raw ? body : JSON.stringify(body) });
  const answer = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(typeof answer.detail === 'string' ? answer.detail : 'That did not work. Try again.'), { status: r.status });
  return answer;
}

function pairing() {
  const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'Phone';
  main.innerHTML = `<h1>Connect to HomeCore</h1><p>On the TV, open HomeCore, then Phones and devices, then Connect a phone.</p>
    <form><label for="code">Code on the TV</label><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required value="${esc(location.hash.slice(1, 8))}">
    <label for="name">Name of this phone</label><input id="name" maxlength="40" required value="${name}">
    <p class="error" role="alert"></p><button class="main">Connect</button></form>`;
  main.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('POST', '/devices/pair', { code: main.querySelector('#code').value.replace(/\D/g, ''), name: main.querySelector('#name').value });
      history.replaceState(null, '', location.pathname); start();
    } catch (err) { main.querySelector('.error').textContent = err.message; }
  };
}

async function start() {
  let state;
  try { state = await api('GET', '/state'); } catch (e) {
    if (e.status === 401) return pairing();
    main.innerHTML = '<h1>HomeCore does not answer</h1><p>Check that this phone is on the home Wi-Fi. Trying again.</p>';
    return setTimeout(start, 3000);
  }
  main.innerHTML = '<h1>HomeCore</h1>';
  const updates = SECTIONS.filter(s => s.wants in state).map(s => {
    const el = document.createElement('section');
    el.innerHTML = `<h2>${esc(s.title)}</h2><div></div>`; main.append(el);
    return s.mount(el.lastChild, api);
  });
  const update = s => updates.forEach(u => u(s));
  update(state);
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/events`);
  ws.onmessage = e => update(JSON.parse(e.data));
  ws.onclose = () => setTimeout(start, 2000);
}
start();
