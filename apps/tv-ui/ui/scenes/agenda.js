// The calendar line of the home screen. Backend: apps/api/agenda.py.
import { line, sample, send, state, ui } from '../core.js';

// Times come as the Pi's own, '2026-12-22T15:00', or '2026-12-22' for a whole day.
const noon = text => { const [y, m, d] = text.slice(0, 10).split('-'); return new Date(y, m - 1, d, 12); };       // noon: no day is lost when the clocks change
const day = (add, time = '') => { const d = new Date(); d.setDate(d.getDate() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}${time}`; };
const away = e => Math.max(0, Math.round((noon(e.start) - noon(day(0))) / 864e5));            // days from today. What began earlier and still goes on counts as today
const clock = e => e.all_day ? '' : ` at ${+e.start.slice(11, 13)}${e.start.slice(13, 16)}`;
// The page neither wraps nor cuts a line: what is too long runs off the screen. So a long title is cut here, and a detail is only said if it fits.
// 98 letters of a detail fit on a line. A letter of the line itself takes the room of 2.2, a Chinese one twice as much. Measured at 1920 pixels.
const width = s => [...s].reduce((w, c) => w + (c.codePointAt() > 0x2e7f ? 2 : 1), 0);
const short = (s, most) => { let w = 0, n = 0; for (const c of s) { if ((w += width(c)) > most) return s.slice(0, n).trimEnd() + '…'; n += c.length; } return s; };
export const fits = (text, detail) => width(text) * 2.2 + width(detail) < 98;

const SAMPLE = () => ({ events: [{ title: 'Dentist', start: day(0, 'T15:00'), end: day(0, 'T15:45'), all_day: false }, { title: 'Swimming', start: day(3, 'T17:30'), end: day(3, 'T18:30'), all_day: false },
  { title: "Grandma's birthday", start: day(5), end: day(6), all_day: true }] });
const agenda = () => sample ? SAMPLE() : state.agenda;                // undefined: HomeCore is not running. null: no calendar

// On the home screen: what comes first, if that is today or tomorrow.
export function lines() {
  const [first, next] = agenda()?.events || [];
  if (!first || away(first) > 1) return [];
  const text = short(first.title, 30) + clock(first), when = (away(first) ? 'Tomorrow' : 'Today') + (first.all_day ? ', all day' : '');
  const on = next && (away(next) === away(first) ? '' : away(next) === 1 ? ' tomorrow' : ` on ${noon(next.start).toLocaleDateString('en-GB', { weekday: 'long' })}`);
  const then = next ? `. Then ${short(next.title, 26)}${on}${clock(next)}` : '';
  return [line(text, when + (fits(text, when + then) ? then : ''))];
}

// In Settings, Home screen. The link is put in from a phone, the remote can only take it away.
let sure = 0;                                        // until when a second OK removes the calendar
export const settings = () => {
  const a = agenda(), n = a?.events.length;
  if (!a) return [line('Calendar', a === null ? 'Not connected. Put the link in from a phone' : 'HomeCore is not running')];
  return [line('Calendar', Date.now() < sure ? 'OK again takes the calendar off the TV' : `${a.problem || `Connected, ${n} event${n === 1 ? '' : 's'} this week`}. OK twice to remove`, async () => {
    if (Date.now() > sure) { sure = Date.now() + 6000; setTimeout(() => ui.busy() || ui.render(), 6100); return ui.render(); }
    sure = 0;
    await send('PUT', '/agenda/link', { url: '' });
    ui.render();
  })];
};
