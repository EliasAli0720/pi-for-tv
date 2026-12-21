// The family's phones: connecting one with the code on the TV, and removing it. Backend: apps/api/devices.py and phone.py, the page for phones is ui/phone.
import { line, sample, send, state, ui } from '../core.js';

const INVENTED = [{ id: 'a', name: 'Mom’s iPhone', paired: Date.now() / 1000 - 40 * 86400 }, { id: 'b', name: 'Dad’s phone', paired: Date.now() / 1000 - 3 * 86400 }];
const list = () => sample ? INVENTED : state.devices || [];
const since = d => new Date(d.paired * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
let sure;                                            // the phone that a second OK removes
addEventListener('keydown', e => { if (sure && e.key !== 'Enter') { sure = null; ui.render(); } }, true);      // any other key takes the question back

// Sample data: it looks like a code and leads nowhere. The three corner marks, and dots between them.
const fake = () => `<svg viewBox="0 0 29 29">${Array.from({ length: 841 }, (_, i) => [i % 29, Math.floor(i / 29)]).filter(([x, y]) => {
  const d = Math.min(...[[3, 3], [25, 3], [3, 25]].map(([a, b]) => Math.max(Math.abs(x - a), Math.abs(y - b))));
  return d < 5 ? d !== 2 && d !== 4 : (x * 7 + y * 11 + x * y) % 3 === 0;
}).map(([x, y]) => `<rect x="${x}" y="${y}" width="1.02" height="1.02"/>`).join('')}</svg>`;

async function connect() {
  const c = sample ? { code: '482913', url: 'http://192.168.1.20:8000/phone/', expires: Date.now() / 1000 + 300, qr: fake() } : await send('POST', '/devices/code', { role: 'home' });
  let closing;
  ui.show(() => {
    if (list().some(d => d.paired >= c.expires - 300)) { closing ||= setTimeout(ui.close); return phones(); }      // the phone is in, and this screen closes by itself
    if (Date.now() / 1000 > c.expires) return { photo: 'settings', title: 'This code is too old', lines: [line('New code', 'A code works for five minutes', () => { ui.close(); return connect(); })] };
    return {
      photo: 'settings', figure: [`${c.code.slice(0, 3)} ${c.code.slice(3)}`, `Point the phone's camera at the picture. Or open ${c.url.replace('http://', '')} on the phone and type these numbers`],
      aside: `<div class="qr phone">${c.qr}</div>`, lines: [line('Done', 'The phone must be on the home Wi-Fi. The code works for five minutes and one phone', ui.close)],
    };
  });
}

async function remove(d) {
  if (sure !== d.id) { sure = d.id; return ui.render(); }
  sure = null;
  if (sample) { INVENTED.splice(INVENTED.indexOf(d), 1); return ui.render(); }
  await send('DELETE', `/devices/${d.id}`);
}

export const phones = () => ({
  photo: 'settings', title: 'Phones',
  lines: [
    line('Connect a phone', 'It can send photos and videos, type words for the TV and add tasks', connect),
    ...list().map(d => ({ ...line(d.name, sure === d.id ? 'OK again removes it' : `Connected since ${since(d)}. OK removes it`, () => remove(d)), id: d.id })),
    ...(!sample && state.devices && !state.phone ? [line('No photos from phones yet', 'The TV has no folder for them')] : []),
  ],
});
