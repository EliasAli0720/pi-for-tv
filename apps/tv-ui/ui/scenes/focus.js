import { line, next, sample, send, span, state, ui } from '../core.js';

const SUGGESTIONS = ['Exercise', 'Reading', 'Music practice', 'Language practice', 'Family time', 'Early night'];
const PLANS = [['Every day', [0, 1, 2, 3, 4, 5, 6]], ['Monday to Friday', [0, 1, 2, 3, 4]], ['Saturday and Sunday', [5, 6]]];
let plan = 0;                                        // which of these the next habit gets

const iso = d => d.toLocaleDateString('sv');         // 2026-12-15, in local time
const sampleDay = (ago, sessions, tasks, categories) => ({ date: iso(new Date(Date.now() - ago * 864e5)), sessions, tasks, categories });
export const sampleState = {
  today_min: 80, week_min: 410, goal_min: 180, session: null, break: null, categories: ['Songwriting', 'Software development', 'Reading'],
  week: [sampleDay(6, 2, 0, { Reading: 75 }), sampleDay(5, 0, 0, {}), sampleDay(4, 2, 1, { 'Software development': 100 }), sampleDay(3, 1, 0, { Songwriting: 50 }),
    sampleDay(2, 1, 0, { Reading: 25 }), sampleDay(1, 2, 1, { 'Software development': 50, Reading: 30 }), sampleDay(0, 2, 0, { Songwriting: 50, Reading: 30 })],
  tasks: [{ id: 1, title: 'Write the second verse', category: 'Songwriting', min: 50, current: true, done: false }],
  habits: [{ id: 1, name: 'Reading', due: true, done: true, streak: 4 }, { id: 2, name: 'Exercise', due: true, done: false, streak: 2 }],
  recent: [{ category: 'Reading', minutes: 30, ended: Date.now() / 1000 - 3600, task: null }, { category: 'Songwriting', minutes: 50, ended: Date.now() / 1000 - 9000, task: 'Write the second verse' }],
};

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const minutes = days => Math.floor(days.flatMap(d => Object.values(d.categories)).reduce((a, b) => a + b, 0));
const change = what => () => send('PATCH', `/focus/sessions/${state.focus.session.id}`, { action: what });
// Every screen here goes blank in the same honest way when the backend stops.
const screen = draw => () => ({ photo: 'focus', ...(state.focus ? draw(state.focus) : { lines: [line('Focus', 'HomeCore is not running')] }) });

function dayName(date) {
  const ago = (new Date(iso(new Date())) - new Date(date)) / 864e5;
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday'
    : new Date(date).toLocaleDateString('en-GB', { timeZone: 'UTC', ...(ago < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' }) });
}

// The line on the Home screen.
export function summary() {
  const f = state.focus;
  if (!f) return ['Focus', 'HomeCore is not running'];
  if (f.session) return [f.session.state === 'paused' ? 'Focus paused' : 'Focusing now', f.session.task || f.session.category];
  if (f.break?.running) return ['On a break', `${Math.ceil((f.break.total_s - f.break.elapsed_s) / 60)} min left`];
  return [f.today_min ? `${span(f.today_min)} focused` : 'Start a focus session', f.goal_min ? `Goal ${span(f.goal_min)}` : 'No daily goal yet'];
}

export default screen(f => {
  const s = f.session, b = f.break;
  if (s) return {
    timer: { total_s: s.planned_min * 60, elapsed_s: s.elapsed_s, running: s.state === 'running' }, figure: ['', `left of ${s.planned_min} minutes, ${s.task || s.category}${s.state === 'paused' ? ', paused' : ''}`], ring: 0,
    lines: [s.state === 'paused' ? line('Resume', '', change('resume')) : line('Pause', '', change('pause')),
      line('Finish now', 'Keeps the time so far', change('complete')), line('Cancel', 'Does not count the time', change('cancel'))],
  };
  const task = f.tasks.find(t => t.current), length = +localStorage.minutes || 50;
  const chosen = f.categories.includes(localStorage.category) ? localStorage.category : f.categories[0];
  const start = () => send('POST', '/focus/sessions', { id: crypto.randomUUID(), category: task?.category || chosen, planned_min: length, task_id: task?.id });
  const lines = [
    line(`Start ${length} minutes`, `${task ? `${task.title}. ` : ''}Left and right change the time`, start, dx => { localStorage.minutes = Math.max(5, Math.min(240, length + dx * 5)); ui.render(); }),
    line('Habits', f.habits.length ? habitsToday(f) : 'None yet', () => ui.show(habits)),
    line('This week', `${span(f.week_min)} in the last 7 days`, () => ui.show(week)),
    line('Daily goal', f.goal_min ? span(f.goal_min) : 'OK to set', () => send('PUT', '/focus/settings', { goal_min: next([60, 120, 180, 240, 300, 360], f.goal_min) })),
  ];
  if (!task?.category) lines.splice(1, 0, line(chosen, 'OK to change', () => { localStorage.category = next(f.categories, chosen); ui.render(); }));
  if (f.tasks.length) lines.splice(1, 0, line('Tasks', task ? `Working on ${task.title}` : `${f.tasks.filter(t => !t.done).length} to do`, () => ui.show(tasks)));
  if (b) lines.unshift(b.running ? line('End the break', 'It also ends by itself', () => send('DELETE', '/focus/break'))
    : line(`Rest for ${count(b.total_s / 60, 'minute')}`, 'A break does not count as focus', () => send('POST', '/focus/break')));
  return {
    ...(b?.running ? { timer: b, figure: ['', 'left of your break'], ring: 0 }
      : { figure: [span(f.today_min), f.goal_min ? `focused today, goal ${span(f.goal_min)}` : 'focused today'], ring: f.goal_min ? f.today_min / f.goal_min : 0 }),
    lines,
  };
});

const tasks = screen(f => ({
  title: 'Tasks',
  lines: f.tasks.length ? f.tasks.map(t => line(t.done ? `${t.title}, done` : t.title,
    [t.current && 'Working on this', t.category, t.min && `${span(t.min)} so far`].filter(Boolean).join(', '), () => ui.show(task(t)))) : [line('No open tasks')],
}));
function task(t) {
  const set = (change, levels) => async () => { await send('PATCH', `/focus/tasks/${t.id}`, change); while (levels--) ui.close(); };
  return screen(() => ({
    title: t.title,
    lines: t.done ? [line('Not done after all', '', set({ done: false }, 1))]
      : [t.current ? line('Stop working on this', 'It stays on the list', set({ current: false }, 1)) : line('Work on this', 'The next sessions count for it', set({ current: true }, 2)),
        line('Mark as done', '', set({ done: true }, 1))],
  }));
}

const habitsToday = f => {
  const due = f.habits.filter(h => h.due);
  return due.length ? `${due.filter(h => h.done).length} of ${due.length} done today` : 'None for today';
};
const row = h => h.streak > 1 ? `${h.streak} times in a row` : h.streak ? 'Just started' : '';
const suggestions = f => SUGGESTIONS.filter(name => !f.habits.some(h => h.name === name));
const habits = screen(f => ({
  title: 'Habits',
  lines: [
    ...f.habits.map(h => h.due
      ? line(h.done ? `${h.name}, done` : h.name, h.done ? row(h) : [row(h), 'OK when done'].filter(Boolean).join('. '),
        () => send(h.done ? 'DELETE' : 'PUT', `/focus/habits/${h.id}/days/${f.week.at(-1).date}`))
      : line(h.name, ['Not planned for today', row(h)].filter(Boolean).join('. '))),
    ...(suggestions(f).length ? [line('Add a habit', '', () => { plan = 0; ui.show(addHabit); })] : []),
    ...(f.habits.length ? [line('Remove a habit', '', () => ui.show(removeHabit))] : []),
  ],
}));
const addHabit = screen(f => ({
  title: 'Add a habit',
  lines: suggestions(f).map(name => line(name, `${PLANS[plan][0]}. Left and right change the days`,
    async () => { await send('POST', '/focus/habits', { name, days: PLANS[plan][1] }); ui.close(); },
    dx => { plan = (plan + dx + PLANS.length) % PLANS.length; ui.render(); })),
}));
const removeHabit = screen(f => ({
  title: 'Remove a habit',
  lines: f.habits.map(h => line(h.name, row(h), () => ui.show(screen(() => ({
    title: h.name,
    lines: [line('Keep', '', ui.close), line('Remove', 'Its history is deleted too', async () => { await send('DELETE', `/focus/habits/${h.id}`); ui.close(); ui.close(); })],
  }))))),
}));

// One bar per day on the height of its line. The longest bar is the goal, or the best day if that is more.
const week = screen(f => {
  const days = [...f.week].reverse(), full = Math.max(1, f.goal_min, ...days.map(d => minutes([d])));
  return {
    aside: `<div style="position:fixed;left:112rem;right:9.6rem;bottom:14.4rem">${days.map(d =>
      `<div style="height:8.8rem;display:flex;align-items:center"><i style="height:1.2rem;border-radius:.6rem;background:#fff;width:${minutes([d]) / full * 100}%"></i></div>`).join('')}</div>`,
    lines: [line(`Last 7 days, ${span(f.week_min)}`, 'OK for details', () => ui.show(report('In the last 7 days', f => f.week))),
      ...days.map(({ date }) => line(`${dayName(date)}, ${span(minutes(days.filter(d => d.date === date)))}`, '', () => ui.show(report(dayName(date), f => f.week.filter(d => d.date === date))))),
      line('Recent sessions', '', recent)],
  };
});
function report(name, pick) {
  return screen(f => {
    const days = pick(f), sum = key => days.reduce((n, d) => n + d[key], 0), by = {};
    for (const d of days) for (const c in d.categories) by[c] = (by[c] || 0) + d.categories[c];
    return {
      figure: [span(minutes(days)), `${name}, ${count(sum('sessions'), 'session')} finished${sum('tasks') ? `, ${count(sum('tasks'), 'task')} done` : ''}`],
      ...(days.length === 1 && f.goal_min && { ring: minutes(days) / f.goal_min }),
      lines: Object.keys(by).length ? Object.entries(by).sort((a, b) => b[1] - a[1]).map(([c, min]) => line(`${c}, ${span(Math.floor(min))}`)) : [line('No focus sessions')],
    };
  });
}
async function recent() {
  const list = sample ? state.focus.recent : await send('GET', '/focus/sessions');
  ui.show(screen(() => ({
    title: 'Recent sessions',
    lines: list.length ? list.map(s => {
      const end = new Date(s.ended * 1000);
      return line(`${s.category}, ${span(Math.floor(s.minutes))}`, `${dayName(iso(end))} until ${end.getHours()}:${String(end.getMinutes()).padStart(2, '0')}${s.task ? `, ${s.task}` : ''}`);
    }) : [line('No finished sessions yet')],
  })));
}
