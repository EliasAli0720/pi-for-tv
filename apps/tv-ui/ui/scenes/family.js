// Small things for the family: how many sleeps until a special day, bedtime, and a game.
import { line, next, sample, send, state, ui } from '../core.js';
import { start as pairs } from './pairs.js';

// Festivals that follow the moon are found in Chromium's own calendars: [name, calendar, month, day]
const FESTIVALS = [['New Year', 'gregory', 1, 1], ['Spring Festival', 'chinese', 1, 1], ['Dragon Boat Festival', 'chinese', 5, 5], ["Children's Day", 'gregory', 6, 1],
  ['Eid al-Fitr', 'islamic-umalqura', 10, 1], ['Eid al-Adha', 'islamic-umalqura', 12, 10], ['Mid-Autumn Festival', 'chinese', 8, 15], ['Christmas', 'gregory', 12, 25]];
const SHOWN = ['New Year', 'Spring Festival'], BIRTHDAYS = ['My', "Mom's", "Dad's", "Sister's", "Brother's"].map(w => w + ' birthday');
const MONTHS = [...Array(12)].map((_, i) => new Date(2000, i, 1).toLocaleDateString('en', { month: 'long' }));

const midnight = add => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 12); };
const found = {};                                    // looking through a year takes a moment, so once a day is enough
function sleeps(day) {
  const [, calendar, month, date] = FESTIVALS.find(f => f[0] === day.name) || [, 'gregory', day.month, day.day], key = [calendar, month, date, midnight(0).toDateString()].join();
  if (key in found) return found[key];
  const parts = new Intl.DateTimeFormat(`en-u-ca-${calendar}`, { month: 'numeric', day: 'numeric' });
  for (let n = 0; n < 400; n++) {
    const p = Object.fromEntries(parts.formatToParts(midnight(n)).map(p => [p.type, p.value]));
    if (p.month === String(month) && p.day === String(date)) return found[key] = n;                // a leap month is written "5bis" and does not count
  }
}
const days = () => {
  const saved = state.family?.days || [];
  return [...FESTIVALS.map(f => f[0]), ...BIRTHDAYS].map(name => saved.find(d => d.name === name) || { name, shown: SHOWN.includes(name) });
};
const save = day => send('PUT', '/family/days', days().map(d => d.name === day.name ? day : d));
const count = n => n === 0 ? 'Today!' : n === 1 ? '1 sleep' : `${n} sleeps`;

// The lines on the home screen: bedtime if it is set, and the next special day.
export function summary() {
  if (!sample && !state.family) return [];
  const [day, n] = days().filter(d => d.shown).map(d => [d, sleeps(d)]).sort((a, b) => a[1] - b[1])[0] || [];
  return [...(left() ? [line(`Bedtime in ${left()} min`, 'The TV turns itself off', () => ui.show(bedtime))] : []),
    ...(day ? [line(n ? `${count(n)} until ${day.name}` : `It is ${day.name}!`, midnight(n).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), () => ui.show(special))] : [])];
}
const left = () => { const f = state.family; return f?.bedtime ? Math.max(0, Math.ceil((f.bedtime - f.now - (performance.now() - state.received) / 1000) / 60)) : 0; };
const LENGTHS = [0, 15, 30, 45, 60, 90];
const bedtime = () => ({
  title: 'Bedtime',
  lines: LENGTHS.map(m => line(m ? `In ${m} minutes` : left() ? 'Not today' : 'Off', m ? 'Then everything pauses and the TV turns off. It says so 10, 5 and 1 minute before' : left() ? `The TV turns off in ${left()} min. OK stops that` : 'The TV stays on', async () => { await send('PUT', '/family/bedtime', { minutes: m }); ui.close(); })),
});
const special = () => ({
  title: 'Special days',
  lines: days().map(d => {
    const birthday = BIRTHDAYS.includes(d.name), known = !birthday || d.month;
    return line(d.name, !known ? 'OK to enter the date' : `${count(sleeps(d))}. ${d.shown ? 'On the home screen' : 'Hidden'}, OK to ${birthday ? 'change' : d.shown ? 'hide' : 'show'}`,
      () => birthday ? date(d) : save({ ...d, shown: !d.shown }));
  }),
});
function date(day) {
  let { month = new Date().getMonth() + 1, day: date = 15 } = day;
  const last = () => new Date(2000, month, 0).getDate(), turn = (v, dx, max) => (v - 1 + dx + max) % max + 1;
  ui.show(() => ({
    title: day.name,
    lines: [
      line(MONTHS[month - 1], 'Left and right change the month', undefined, dx => { month = turn(month, dx, 12); date = Math.min(date, last()); ui.render(); return 0; }),
      line(String(date), 'Left and right change the day', undefined, dx => { date = turn(date, dx, last()); ui.render(); return 1; }),
      line('Save', 'Shows it on the home screen', async () => { await save({ name: day.name, shown: true, month, day: date }); ui.close(); }),
      ...(day.month ? [line('Hide', 'Not on the home screen', async () => { await save({ ...day, shown: false }); ui.close(); })] : []),
    ],
  }));
}

export const lines = () => [
  line('Bedtime', left() ? `The TV turns off in ${left()} min` : 'Turns the TV off after some minutes', () => ui.show(bedtime)),
  line('Special days', 'How many sleeps until a festival or a birthday', () => ui.show(special)),
  line('Find the pairs', 'A game with our family pictures', pairs),
];
