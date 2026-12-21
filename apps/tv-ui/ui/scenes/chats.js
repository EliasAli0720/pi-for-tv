// Connects one circle to its group in WeChat or WhatsApp, or to one person in WeChat, see apps/api/chats.py.
import { line, sample, send, state, ui } from '../core.js';

const chat = name => state.chats?.[name];
const say = (c, app) => c.signed_out ? `The TV's ${app} is signed out, OK connects it again` : c.open ? 'Connected' : c.group ? 'No connection right now' : 'Connected, waits until they write';

const WORDS = {
  WeChat: { title: 'Which chat?', choose: 'Choose a chat', other: 'Choose another chat', where: 'A group or one person', more: 'Not in the list?', how: 'They write something in WeChat, then it shows up here' },
  WhatsApp: { title: 'Which group?', choose: 'Choose a group', other: 'Choose another group', where: 'The voice messages go to everybody in it', more: 'Another group?', how: 'Add the TV, write something there, and it shows up here' },
};

export const summary = ({ name, app }) => chat(name) ? say(chat(name), app) : `OK connects the ${app === 'WeChat' ? 'chat' : 'group'}`;
export const label = ({ name, added }) => added && chat(name)?.group || name;      // a circle that was added is called like its chat
export const waits = name => chat(name)?.open ? 'on its way' : 'waits for a connection';

export const open = ({ name, app }) => {
  if (!chat(name) || chat(name).signed_out) return connect(name, app);
  ui.show(() => {
    const c = chat(name);
    return {
      title: app,
      lines: c ? [
        line(c.group ? c.group : 'One phone', say(c, app)),
        line(c.group ? WORDS[app].other : WORDS[app].choose, WORDS[app].where, () => connect(name, app)),
        line('Disconnect', 'The voice messages no longer go there', () => ui.show(() => ({
          title: 'Disconnect', lines: [line('Keep', 'Changes nothing', ui.close), line('Disconnect', 'You can connect it again later', async () => { await send('DELETE', `/voice/chats?person=${encodeURIComponent(name)}`); ui.close(); })],
        }))),
      ] : [line(WORDS[app].choose, WORDS[app].where, () => connect(name, app))],
    };
  });
};

// The TV is a member of the group like everybody else, so it needs an account of its own. This comes once for each app.
const OWN = {
  WeChat: [line("Take the TV's phone", 'Its own WeChat, never yours'), line('Scan this code', 'Tap the plus sign, then Scan'), line('Confirm there', 'On the Wi-Fi at home')],
  WhatsApp: [line('Take the spare phone', 'Never your own number'), line('Open Linked devices', 'In the settings of WhatsApp'), line('Scan this code', 'Later open it every two weeks')],
};
// A new circle, done(name) is called when it is there.
export const add = (app, done) => connect(null, app, done);

async function connect(name, app, done) {
  if (sample) return;                                  // nothing answers there
  let code = { status: 'wait' }, shown;
  const again = async () => { code = { status: 'wait' }; await send('POST', '/voice/chats/code', name ? { person: name } : { app }); };
  const pick = async group => {
    await send('PUT', '/voice/chats/code', { group });
    const { person } = await send('GET', '/voice/chats/code');
    code = { status: 'done' }; ui.render(); await done?.(person);
  };
  const lines = {
    wait: () => code.qr ? OWN[app] : [line('One moment', `Asking ${app}`)],
    scanned: () => [line('Almost done', app === 'WeChat' ? 'Confirm on the phone' : 'The TV signs in to WhatsApp')],
    groups: () => [...code.groups.map(g => ({ ...line(g.name, g.kind === 'person' ? 'Only this person' : 'Everybody in this group', () => pick(g.id)), id: g.id })), line(WORDS[app].more, WORDS[app].how)],
    done: () => [line('Connected', 'Voice messages go both ways now', ui.close)],
    expired: () => [line('Try again', 'Nobody scanned the code', again)],
    failed: () => [line('Try again', `${app} did not answer as expected`, again)],
  };
  const page = () => {
    shown = true;
    return { title: code.status === 'groups' ? WORDS[app].title : code.status === 'done' || code.status === 'wait' && !code.qr ? app : `The TV's own ${app}`, aside: code.status === 'wait' && code.qr ? `<div class="qr">${code.qr}</div>` : '', lines: lines[code.status]() };
  };
  await again(); ui.show(page);
  const look = async () => {
    if (ui.busy()) return setTimeout(look, 1000);                                                     // the picture of a new circle is being chosen
    const news = code.status === 'done' ? code : await send('GET', '/voice/chats/code').catch(() => code), next = news.status !== code.status && code.status !== 'done';
    if (code.status !== 'done') code = news;
    shown = false; ui.render();
    if (!shown) return send('DELETE', '/voice/chats/code').catch(() => { });                         // the page was closed
    if (next) { ui.close(); ui.show(page); }                                                          // the new step starts at its first line
    setTimeout(look, 1000);
  };
  setTimeout(look, 1000);
}
