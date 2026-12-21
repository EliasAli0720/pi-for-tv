// Connects WeChat or WhatsApp on the phones of one circle, see apps/api/chats.py.
import { line, send, state, ui } from '../core.js';

const phones = name => state.chats?.phones[name] || [];
const ready = app => app !== 'WhatsApp' || state.chats?.whatsapp;
const date = t => new Date(t * 1000).toLocaleDateString('en', { day: 'numeric', month: 'long' });
const say = p => p.signed_out ? 'Signed out, connect it again' : p.open ? 'Connected' : 'Connected, waits until they write';

export const summary = ({ name, app }) => {
  const all = phones(name);
  if (all.length && !ready(app)) return "HomeCore's own number is signed out, OK connects it again";
  return all.length ? say(all.find(p => p.signed_out) || all.find(p => p.open) || all[0]) : 'OK connects their phone';
};
export const waits = name => { const p = phones(name).find(p => !p.signed_out); return !p ? 'waits for a phone' : p.open ? 'on its way' : 'waits for them to write'; };

// Without a phone the code comes right away.
export const open = ({ name, app }) => {
  if (!phones(name).length || !ready(app)) return connect(name, app);
  ui.show(() => ({
    title: app,
    lines: [
      ...phones(name).map(p => line(`Phone, ${date(p.since)}`, say(p), () => ui.show(() => ({
        title: `Phone, ${date(p.since)}`,
        lines: [line('Keep', 'Changes nothing', ui.close), line('Remove', 'Messages no longer go to this phone', async () => { await send('DELETE', `/voice/chats/${p.id}`); ui.close(); })],
      })))),
      line('Connect another phone', 'Shows a code to scan', () => connect(name, app)),
    ],
  }));
};

const SCAN = {
  WeChat: [line('Open WeChat on their phone', 'Tap the plus sign, then Scan'), line('Scan this code', 'It is new every few minutes'), line('They live far away?', 'Send them a photo of this screen, they hold a finger on the code')],
  WhatsApp: [line('Scan this code', 'With the camera of their phone'), line('Tap Send in WhatsApp', 'The message is written already'), line('They live far away?', 'Send them a photo of this screen. The code is valid for ten minutes')],
};
// HomeCore writes from a WhatsApp number of its own, so this comes once before the first family phone.
const OWN = [line('Take the spare phone', 'Never your own, WhatsApp can block this number'), line('Open Linked devices', 'In WhatsApp under Settings, then Link a device'), line('Scan this code', 'After that, open WhatsApp on it every two weeks')];
async function connect(name, app) {
  let code = { status: 'wait' }, digits = [], digit = 0, shown;
  const again = async () => { code = { status: 'wait' }; digits = []; digit = 0; await send('POST', '/voice/chats/code', { person: name }); };
  const enter = async () => { await send('PUT', '/voice/chats/code', { pin: [...digits, digit].join('') }); digits = []; digit = 0; code.status = 'scanned'; ui.render(); };
  const lines = {
    wait: () => code.qr ? code.own ? OWN : SCAN[app] : [line('One moment', `Asking ${app} for a code`)],
    scanned: () => [code.own ? line('One moment', 'HomeCore signs in to WhatsApp') : line('Almost done', 'Confirm on the phone')],
    pin: () => [line([...digits, digit].join(' '), 'The number on the phone. Left and right change it, OK goes on to the next digit', () => { digits.push(digit); digit = 0; ui.render(); }, dx => { digit = (digit + dx + 10) % 10; ui.render(); return 0; }), line('Done', 'This is the whole number', enter)],
    done: () => [line('Connected', app === 'WeChat' ? 'Now they write hello in the new chat, then voice messages go both ways' : 'Voice messages go both ways now', ui.close)],
    expired: () => [line('Try again', 'Nobody scanned the code', again)],
    failed: () => [line('Try again', `${app} did not answer as expected`, again)],
  };
  await again();
  ui.show(() => { shown = true; return { title: code.own ? "HomeCore's own WhatsApp" : `Connect ${app}`, aside: code.status === 'wait' && code.qr ? `<div class="qr">${code.qr}</div>` : '', lines: lines[code.status]() }; });
  const timer = setInterval(async () => {
    const news = await send('GET', '/voice/chats/code').catch(() => code);
    if (news.status !== code.status || news.qr !== code.qr) code = news;
    shown = false; ui.render();
    if (!shown) { clearInterval(timer); send('DELETE', '/voice/chats/code').catch(() => { }); }       // the page was closed
  }, 1000);
}
