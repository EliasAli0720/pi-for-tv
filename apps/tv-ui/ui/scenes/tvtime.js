// How long the streaming apps may still run: a timer, and a time for each day. Backend: apps/api/tvtime.py.
// When the time is over the apps close and do not open again, until somebody gives more time here or on a phone.
import { line, sample, send, span, state, ui } from '../core.js';
import { ask, choose as newCode } from './code.js';

const SAMPLE = { limit: { minutes: 60, scope: 'all', used_s: 1500, extra_min: 0, free: false, left_s: 2100, over: false }, timer: { end: null, left_s: null, over: false }, stop: null, left_s: 2100, today_s: 4380, locked: false };
export const tvtime = () => sample ? SAMPLE : state.tvtime;
const APPS = ['Netflix', 'YouTube', 'Disney+', 'Prime Video', 'Apple TV'];      // the apps whose watching HomeCore counts
const left = s => span(Math.ceil(s / 60)), used = s => span(Math.floor(s / 60));
const set = (path, body) => sample || send('PUT', '/tvtime/' + path, body);
const page = (title, lines) => ({ photo: 'settings', title, lines: tvtime() ? lines(tvtime()) : [line(title, 'HomeCore is not running')] });
const choose = (path, minutes) => async () => { await set(path, { minutes }); ui.close(); };

// Why nothing opens now: the apps (app.js), where a second OK does not open them anyway, and HomeCore's own films (media.js).
export const over = () => tvtime()?.stop ? ['TV time is over', 'More time is in Settings, TV time'] : null;
export const stopped = app => APPS.includes(app.name) ? over() : null;

// With a parents' code everything that gives more time asks for it first. Right once, it is not asked again for five minutes.
let trusted = 0;
const parent = go => () => {
  if (!tvtime()?.locked || Date.now() < trusted) return go();
  ask(async code => { await send('POST', '/tvtime/open', { code }); trusted = Date.now() + 300000; }, go);
};

// The first line of these lists does nothing: a child who presses OK again and again gets no more time that way.
const more = () => page('More TV time', t => [
  line(t.stop ? 'TV time is over' : t.left_s != null ? `${left(t.left_s)} of TV left` : 'Nothing ends the TV time now', 'Choose below how much more'),
  ...[15, 30, 60].map(m => line(`${span(m)} more`, 'From now', choose('more', m))),
  line('No limit today', 'The timer goes off, and the time of today counts again tomorrow', choose('more', 0)),
]);
const timer = () => page('Timer', t => [
  line(t.timer.over ? 'The timer ran out' : t.timer.end ? `${left(t.timer.left_s)} left` : 'No timer is set', 'When it runs out the apps close, until somebody gives more time'),
  ...[10, 15, 20, 30, 45, 60, 90, 120].map(m => line(span(m), 'From now', choose('timer', m))),
  ...(t.timer.end ? [line('Timer off', 'The apps run on', choose('timer', 0))] : []),
]);

// On the home screen, only while an end is near or reached.
export function lines() {
  const t = tvtime();
  if (!t) return [];
  if (t.stop) return [line('TV time is over', `${t.stop === 'timer' ? 'The timer ran out' : 'The time of today is used up'}. OK gives more time`, parent(() => ui.show(more)))];
  if (t.timer.end) return [line(`${left(t.left_s)} of TV left`, 'Then the apps close. OK changes the timer', parent(() => ui.show(timer)))];
  if (t.left_s != null && t.left_s <= 600) return [line(`${left(t.left_s)} of TV left today`, 'OK gives more time', parent(() => ui.show(more)))];
  return [];
}

// Settings, TV time
const STEPS = [0, 15, 30, 45, 60, 90, 120, 180];
export const open = parent(() => ui.show(settings));
const settings = () => page('TV time', t => {
  const l = t.limit, turn = dx => set('limit', { minutes: STEPS[(STEPS.indexOf(l.minutes) + dx + STEPS.length) % STEPS.length] });
  const scope = () => set('limit', { scope: l.scope === 'all' ? 'shelf' : 'all' });
  return [
    line('Timer', t.timer.over ? 'Ran out. OK sets a new one' : t.timer.end ? `${left(t.timer.left_s)} left, then the apps close` : 'Off. OK sets how long the apps may still run', () => ui.show(timer)),
    line('Time each day', l.minutes ? `${span(l.minutes)}${l.extra_min ? ` and ${span(l.extra_min)} more today` : ''}, ${l.free ? 'no limit today' : l.over ? 'used up' : l.used_s < 60 ? 'nothing used' : `${used(l.used_s)} used`}` : 'Off',
      () => turn(1), dx => { turn(dx); }),
    line('What counts', l.scope === 'all' ? 'Everything in the apps' : "Only what is opened from the children's shelf", scope, () => { scope(); }),
    ...(t.timer.end || l.minutes && !l.free ? [line('More time today', 'Makes the timer and the time of today longer', () => ui.show(more))] : []),
    { ...line("Parents' code", t.locked ? 'On. OK takes it off' : 'Off. Four arrows that the TV asks for before it gives more time',
      () => sample || (t.locked ? set('code', { code: '' }) : newCode(code => set('code', { code })))), sign: 'lock' },
    line('Watched today', t.today_s < 60 ? 'Nothing yet' : `${used(t.today_s)} in all apps together`),
  ];
});
