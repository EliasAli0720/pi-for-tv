import { esc, line as item, send, state, ui } from '../core.js';

export const line = () => {
  const n = state.devices?.length || 0;
  return item('Phones and devices', n ? `${n} connected` : 'None connected', () => ui.show(list));
};

const list = () => ({
  photo: 'homecore',
  lines: [item('Connect a phone', 'For someone who lives here', () => connect('home')), item('Connect a grandparent', 'Voice messages only', () => connect('family')), ...(state.devices || []).map(d =>
    item(d.name, `${d.role === 'family' ? 'Voice messages only, since' : 'Since'} ${new Date(d.paired * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`, () => ui.show(() => ({
      photo: 'homecore', title: d.name,
      lines: [item('Keep', '', ui.close), item('Remove', 'It has to connect again with a new code', async () => { ui.close(); await send('DELETE', `/devices/${d.id}`); })],
    }))))],
});

async function connect(role) {
  const c = await send('POST', '/devices/code', { role }), before = state.devices.length;
  ui.show(() => {
    if (state.devices.length > before) return { photo: 'homecore', title: 'Connected', lines: [item('Done', '', ui.close)] };
    if (Date.now() / 1000 > c.expires) return { photo: 'homecore', title: 'This code is too old', lines: [item('New code', '', () => { ui.close(); connect(role); })] };
    return {
      photo: 'homecore', figure: [c.code.slice(0, 3) + ' ' + c.code.slice(3), `Scan with the phone's camera, or open ${c.url}`],
      aside: `<img class="qr" alt="" src="data:image/svg+xml,${esc(encodeURIComponent(c.qr))}">`, lines: [item('Done', '', ui.close)],
    };
  });
}
