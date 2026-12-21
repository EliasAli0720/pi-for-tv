// Photos and videos go to the TV one after the other. Backend: apps/api/phone.py.
import { api, el } from './phone.js';

export const title = 'Photos and videos', wants = 'phone';
const WHERE = { 'Photos/Phone': 'Photos, Phone', 'Family videos/Phone': 'Family videos, Phone' };
const room = b => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.floor(b / 1e6)} MB`;

// One file. fetch does not tell how much has been sent, this does.
const put = (file, sent) => new Promise((done, fail) => {
  const x = new XMLHttpRequest();
  x.open('PUT', '/api/phone/upload?name=' + encodeURIComponent(file.name));
  x.upload.onprogress = e => e.total && sent(e.loaded / e.total);
  x.onload = () => {
    let answer = {}; try { answer = JSON.parse(x.responseText); } catch { }
    if (x.status === 201) done(answer); else fail(new Error(typeof answer.detail === 'string' ? answer.detail : 'The TV did not take it'));
  };
  x.onerror = x.onabort = () => fail(new Error('It did not reach the TV'));
  x.send(file);
});

export function mount(box) {
  const input = el('input', { type: 'file', multiple: true, accept: 'image/*,video/*' }), choose = el('label', { className: 'button main' }, input, 'Choose photos and videos');
  const note = el('p'), now = el('p', { role: 'status' }), bar = el('div', { className: 'bar', hidden: true }, el('i')), failed = el('ul', { className: 'error' });
  box.append(note, choose, now, bar, failed);
  input.onchange = async () => {
    const files = [...input.files], where = new Set();
    let sent = 0;
    if (!files.length) return;
    input.value = ''; input.disabled = true; bar.hidden = false; failed.replaceChildren();
    for (const [i, file] of files.entries()) {
      const part = p => bar.firstChild.style.transform = `scaleX(${(i + p) / files.length})`;
      now.textContent = `Sending ${i + 1} of ${files.length}, ${file.name}. Keep this page open.`; part(0);
      try {
        await api('GET', `/phone/upload?name=${encodeURIComponent(file.name)}&size=${file.size}`);      // a refusal comes before the file is sent, not after
        where.add(WHERE[(await put(file, part)).folder]); sent++;
      } catch (e) { failed.append(el('li', {}, `${file.name}: ${e.message}`)); }
    }
    input.disabled = false; bar.hidden = true;
    now.textContent = sent ? `${sent} sent. ${sent === 1 ? 'It is' : 'They are'} in ${[...where].join(' and in ')} on the TV.` : 'Nothing was sent.';
  };
  return state => {
    note.textContent = !state.phone ? 'The TV is not ready for photos from phones.' : state.phone.free < 1e6 ? 'The TV is full.' : `The TV has room for ${room(state.phone.free)}.`;
    choose.hidden = !state.phone && !input.disabled;
  };
}
