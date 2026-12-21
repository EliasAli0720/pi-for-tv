// Restarting and the checks HomeCore runs on itself. Backend: apps/api/system.py.
import { line, sample, send, state, ui } from '../core.js';

const invented = { temp_c: 52, memory_used_pct: 41, disk_free_gb: 18.2, uptime_s: 3 * 86400 + 7000, gave_up: false,
  repair: { at: new Date().setHours(3, 10) / 1000 - 2 * 86400, what: 'screen', why: 'silent', by: 'homecore' } };
const THING = { screen: 'the screen', pi: 'the Pi' };
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const lasting = s => s < 3600 ? count(Math.floor(s / 60), 'minute') : s < 2 * 86400 ? count(Math.floor(s / 3600), 'hour') : count(Math.floor(s / 86400), 'day');
function when(t) {
  const d = new Date(t * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  const day = days === 0 ? 'today' : days === 1 ? 'yesterday' : `on ${d.toLocaleDateString('en-GB', days < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })}`;
  return `${day} at ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

let asked = '', said = [];                           // asked: 'screen' or 'pi' after the first OK. said: [the line, what came of the second OK]
// Any other key takes the question back, and then does what it always does.
addEventListener('keydown', e => { if ((asked || said.length) && e.key !== 'Enter') { asked = ''; said = []; ui.busy() || ui.render(); } }, true);

const restart = (what, text, detail) => line(text, asked === what ? 'OK again to restart' : said[0] === what ? said[1] : detail, async () => {
  if (asked !== what) { asked = what; said = []; return ui.render(); }
  asked = ''; said = [what, sample ? 'Nothing restarts with sample data' : 'Restarting'];
  ui.render();
  try { await send('POST', '/system/restart', { what }); } catch (e) { said = [what, e.message]; ui.render(); }
});

export const system = () => {
  const s = sample ? invented : state.system, r = s?.repair;
  return {
    photo: 'settings', title: 'System',
    lines: [
      restart('screen', 'Restart HomeCore', 'The screen is dark for about 10 seconds'),
      restart('pi', 'Restart the Pi', 'Takes about a minute'),
      line('Health', s ? `The Pi is at ${s.temp_c} °C, uses ${s.memory_used_pct}% of its memory, has ${s.disk_free_gb} GB free and has been on for ${lasting(s.uptime_s)}` : 'HomeCore is not running'),
      // A line holds one row of text: these are as long as fits beside it at 1920 wide.
      ...(s?.gave_up ? [line('HomeCore gave up', 'It restarted the screen 3 times in a day. Restart the Pi here')]
        : r ? [line('Last repair', r.by === 'homecore' ? `The screen stopped answering ${when(r.at)} and HomeCore restarted it` : `Somebody restarted ${THING[r.what]} here ${when(r.at)}`)] : []),
    ],
  };
};
