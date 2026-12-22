// How long the TV may still show the streaming apps: a timer from here, and more time when it is over. Backend: apps/api/tvtime.py.
import { api, el } from './phone.js';

export const title = 'TV time', wants = 'tvtime';

const span = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;

export function mount(box) {
  const now = el('p', { role: 'status' }), error = el('p', { className: 'error', role: 'alert' });
  const ask = (path, minutes) => async () => { error.textContent = ''; try { show(await api('PUT', '/tvtime/' + path, { minutes })); } catch (e) { error.textContent = e.message; } };
  const row = (path, list, words) => el('div', { className: 'row wrap' }, ...list.map(m => el('button', { type: 'button', onclick: ask(path, m) }, words(m))));
  const off = el('button', { type: 'button', onclick: ask('timer', 0) }, 'Timer off'), more = row('more', [15, 30, 60], m => `+ ${span(m)}`);
  const free = el('button', { type: 'button', onclick: ask('more', 0) }, 'No limit today');
  const head = el('h3', {}, 'More time');
  const code = el('button', { type: 'button', onclick: async () => { error.textContent = ''; try { show(await api('PUT', '/tvtime/code', { code: '' })); } catch (e) { error.textContent = e.message; } } }, "Take the parents' code off the TV");
  function show(t) {
    if (!t) return;
    const l = t.limit, day = l.minutes && !l.free;
    now.textContent = t.stop ? `TV time is over: ${t.stop === 'timer' ? 'the timer ran out' : 'the time of today is used up'}. The apps stay closed until you give more time.`
      : t.timer.end ? `The timer closes the apps in ${span(Math.ceil(t.timer.left_s / 60))}.`
        : day ? `${span(Math.ceil(l.left_s / 60))} of ${span(l.minutes + l.extra_min)} left today${l.scope === 'shelf' ? ', for the children\'s shelf' : ''}. No timer is set.`
          : 'No timer is set, and no time for each day.';
    off.hidden = !t.timer.end; head.hidden = more.hidden = free.hidden = !t.timer.end && !day; code.hidden = !t.locked;
  }
  box.append(now, el('h3', {}, 'Close the apps in'), row('timer', [10, 15, 20, 30, 45, 60, 90], span), head, more, el('div', { className: 'row wrap' }, off, free, code), error);
  return state => show(state.tvtime);
}
