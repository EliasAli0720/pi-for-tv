import { line, send, state, ui } from '../core.js';
import { arrange } from '../apps.js';
import { family as circles } from './voice.js';
import { children, streaming } from './watch.js';
import { settings as tvtime } from './tvtime.js';
import { phones } from './phone.js';
import { system } from './repair.js';
import { settings as weather } from './weather.js';
import { settings as agenda } from './agenda.js';
import { settings as ambient } from './ambient.js';

const homeScreen = () => ({ photo: 'settings', title: 'Home screen', lines: [...weather(), ...agenda(), ...ambient()] });

export default () => {
  const s = state.system, family = state.dashboard?.family_mode;
  return {
    photo: 'settings',
    lines: [
      line('Family mode', family ? 'On, hides Focus and Network' : 'Off', () => send('PUT', '/dashboard', { family_mode: !family })),
      line('Family circles', 'Add a person or a group, change chats and pictures', () => ui.show(circles)),
      line('TV time', 'A timer, and the time each day', () => ui.show(tvtime)),
      line('Children', 'The picture shelf', () => ui.show(children)),
      line('Phones', 'Send photos and type from a phone', () => ui.show(phones)),
      line('Home screen', 'Weather, calendar, photos when idle, sounds', () => ui.show(homeScreen)),
      line('Streaming', 'Language, intros, the nightly check', () => ui.show(streaming)),
      line('Apps', 'Order and visibility', () => ui.show(arrange)),
      line('System', s ? `${s.temp_c} °C, ${s.memory_used_pct}% memory used, ${s.disk_free_gb} GB free` : 'No information', () => ui.show(system)),
    ],
  };
};
