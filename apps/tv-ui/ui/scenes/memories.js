// New photos and photos of this day in other years. Backend: apps/api/memories.py.
import { deck, line, sample, send, state } from '../core.js';
import { fileUrl, photos } from './player.js';

const SAMPLE = { new: { count: 12, since: Date.now() / 1000 - 3 * 86400 }, on_this_day: null };
const YEARS = ['', 'One year', 'Two years', 'Three years', 'Four years', 'Five years', 'Six years', 'Seven years', 'Eight years', 'Nine years', 'Ten years'];
const many = (n, kind = '') => `${n} ${kind}photo${n === 1 ? '' : 's'}`;
// 'today', 'yesterday', the weekday within a week, else the date.
function since(seconds) {
  const then = new Date(seconds * 1000), days = Math.max(0, Math.round((new Date().setHours(12, 0, 0, 0) - new Date(then).setHours(12, 0, 0, 0)) / 864e5));
  return days < 2 ? ['today', 'yesterday'][days] : then.toLocaleDateString('en-GB', days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' });
}
// The viewer takes one folder and the files in it. Photos is the folder of them all, so the file names carry their folders.
const show = paths => paths.length && photos('Photos', paths.map(p => p.slice(7)), 0);

const beside = paths => paths?.length ? { aside: deck(paths.map(fileUrl)) } : {};      // the first of them on the right
// On the home screen: the new photos first, else the ones of this day.
export function lines() {
  const m = sample ? SAMPLE : state.memories, ok = sample ? '' : '. OK to look';
  if (m?.new) return [{ ...line(many(m.new.count, 'new '), `From ${since(m.new.since)}${ok}`, sample ? undefined : async () => {
    show(await send('GET', '/memories/new'));
    await send('PUT', '/memories/seen');
  }), ...beside(m.new.paths) }];
  const day = m?.on_this_day;
  return day ? [{ ...line(`${YEARS[day.years] || `${day.years} years`} ago today`, many(day.count) + ok, sample ? undefined : () => show(day.paths)), ...beside(day.paths) }] : [];
}
