import { apps } from '../apps.js';
import { circles } from './voice.js';
import { summary } from './family.js';
import { lines as weather } from './weather.js';
import { lines as agenda } from './agenda.js';
import { face, lines as watching } from './watch.js';
import { lines as memories } from './memories.js';
import { lines as tvtime } from './tvtime.js';

const as = (sign, lines) => lines.map(l => ({ sign, ...l }));      // the sign of these lines (signs.js), when their words do not say it

// Only two or three lines fit above the circles, so the order decides what is seen without scrolling.
export default function () {
  const h = new Date().getHours();
  return {
    photo: 'home-' + (h < 5 || h >= 20 ? 'night' : h < 8 ? 'dawn' : h < 17 ? 'day' : 'dusk'),
    lines: [...tvtime(), ...weather(), ...as('calendar', agenda()), ...watching(), ...summary(), ...as('photo', memories())], people: [...face(), ...circles()], rail: apps(),
  };
}
