import { line, sample, span, state } from '../core.js';
import { lines as family } from './family.js';

export default () => ({
  photo: 'homecore',
  lines: [...family(), ...(state.watch ? [line('Watched today', state.watch.today_s < 60 ? 'Nothing yet' : span(Math.floor(state.watch.today_s / 60)))] : []),
    ...(sample ? [line('Living room light', 'On'), line('Bedroom plug', 'Offline since 18:40')] : [line('Smart home', 'Not set up')])],
});
