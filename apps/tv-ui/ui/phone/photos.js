// Photos and videos go to the TV one after the other. Backend: apps/api/phone.py.
import { api, el } from './phone.js';

export const title = 'Photos and videos', wants = 'phone';
const WHERE = { 'Photos/Phone': 'Photos, Phone', 'Family videos/Phone': 'Family videos, Phone', Contacts: 'the pictures for contacts' };
const room = b => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.floor(b / 1e6)} MB`;

// One file. fetch does not tell how much has been sent, this does.
const put = (file, sent, more) => new Promise((done, fail) => {
  const x = new XMLHttpRequest();
  x.open('PUT', '/api/phone/upload?name=' + encodeURIComponent(file.name) + more);
  x.upload.onprogress = e => e.total && sent(e.loaded / e.total);
  x.onload = () => {
    let answer = {}; try { answer = JSON.parse(x.responseText); } catch { }
    if (x.status === 201) done(answer); else fail(new Error(typeof answer.detail === 'string' ? answer.detail : 'The TV did not take it'));
  };
  x.onerror = x.onabort = () => fail(new Error('It did not reach the TV'));
  x.send(file);
});

export function mount(box) {
  const whole = el('input', { type: 'file', multiple: true, accept: 'image/*,video/*' }), choose = el('label', { className: 'button main' }, whole, 'Choose photos and videos');
  // For the circles on the home screen: these never show up among the photos. The TV offers them under "Their picture".
  const face = el('input', { type: 'file', multiple: true, accept: 'image/*' }), contact = el('label', { className: 'button' }, face, 'Choose pictures for contacts');
  const note = el('p'), now = el('p', { role: 'status' }), bar = el('div', { className: 'bar', hidden: true }, el('i')), failed = el('ul', { className: 'error' });
  box.append(note, choose, contact, now, bar, failed);
  for (const [input, more] of [[whole, ''], [face, '&contact=true']]) input.onchange = async () => {
    const files = [...input.files], where = new Set();
    let sent = 0;
    if (!files.length) return;
    input.value = ''; whole.disabled = face.disabled = true; bar.hidden = false; failed.replaceChildren();
    for (const [i, file] of files.entries()) {
      const part = p => bar.firstChild.style.transform = `scaleX(${(i + p) / files.length})`;
      now.textContent = `Sending ${i + 1} of ${files.length}, ${file.name}. Keep this page open.`; part(0);
      try {
        await api('GET', `/phone/upload?name=${encodeURIComponent(file.name)}&size=${file.size}${more}`);      // a refusal comes before the file is sent, not after
        where.add(WHERE[(await put(file, part, more)).folder]); sent++;
      } catch (e) { failed.append(el('li', {}, `${file.name}: ${e.message}`)); }
    }
    whole.disabled = face.disabled = false; bar.hidden = true;
    now.textContent = sent ? `${sent} sent. ${sent === 1 ? 'It is' : 'They are'} in ${[...where].join(' and in ')} on the TV.` : 'Nothing was sent.';
  };
  return state => {
    note.textContent = !state.phone ? 'The TV is not ready for photos from phones.' : state.phone.free < 1e6 ? 'The TV is full.' : `The TV has room for ${room(state.phone.free)}.`;
    choose.hidden = contact.hidden = !state.phone && !whole.disabled;
  };
}
