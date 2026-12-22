// Shared by all sections. Real data comes from the HomeCore backend.
// "?sample" shows invented data instead and always says so.
export const sample = new URLSearchParams(location.search).has('sample');
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
export const span = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
export const next = (list, v) => list[(list.indexOf(v) + 1) % list.length];

export const state = {};                             // what the backend sent last, one key per module
export const ui = {};                                // filled by app.js: render(), show(scene), close(), overlay(handler)

// In the evening and at night the picture is darker and the remote's sounds are quieter (Settings, Home screen).
export const evening = (h = new Date().getHours()) => state.dashboard?.evening !== false && (h >= 21 || h < 6);

// What stands on the right while a line is chosen (line.aside): the first picture in front, up to two more behind it. words: one line below, inside: HTML on the first picture, deal: the side it comes from.
export const deck = (pictures, words = '', inside = '', deal = 1) => `<div class="deck" style="--deal:${deal * 4}rem">${pictures.slice(0, 3).map((src, i) =>
  `<figure><img src="${esc(src)}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">${i ? '' : inside}</figure>`).join('')}${words && `<p>${esc(words)}</p>`}</div>`;

// A line on the left side. ok: function called by the OK button. side(dx): called by left and right.
export const line = (text, detail = '', ok, side) => ({ text, detail, ok, side });

// Sends a change. The new state arrives through the live connection. Returns the answer, or throws with a readable message.
export async function send(method, path, body) {
  if (sample) return {};
  const r = await fetch('/api' + path, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('HomeCore is not running'); });
  const answer = r.status === 204 ? {} : await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof answer.detail === 'string' ? answer.detail : `Error ${r.status}`);
  return answer;
}

