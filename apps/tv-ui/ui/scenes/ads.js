import { line as item, sample, send, state, ui } from '../core.js';

const data = () => sample ? { on: true, dns: 'filtering', tv: 212, home: 1072 } : state.ads;
const n = v => v.toLocaleString('en-GB');

// The line for this module in the Network section.
export const line = () => {
  const a = data();
  return item('Ad filtering', !a ? 'No information' : a.on ? `On, ${n(a.tv + a.home)} blocked today` : 'Off', () => ui.show(list));
};

const list = () => {
  const a = data();
  if (!a) return { photo: 'network', title: 'Ad filtering', lines: [item('No information', 'HomeCore is not running')] };
  return {
    photo: 'network', title: 'Ad filtering',
    lines: [
      item(a.on ? 'Turn off' : 'Turn on', a.on ? 'If a website does not work' : 'Stops ads and trackers', () => send('PUT', '/ads', { on: !a.on })),
      item('On this TV', a.on ? `${n(a.tv)} blocked today` : 'Off. The Mac still stops ads on foreign sites'),
      item('At home', { filtering: `Ready, ${n(a.home)} blocked today`, open: a.on ? 'Starting' : 'Off' }[a.dns] || 'Does not answer'),
      item('Ads inside videos', 'YouTube and Netflix ads stay, they come with the video'),
    ],
  };
};
