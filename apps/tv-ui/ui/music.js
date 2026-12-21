// The small player on the home screen. The extension connects it with the hidden page that plays, Apple Music or Spotify.
// After a start it shows the last song, and Play opens that page again and goes on.
import { esc, ui } from './core.js';

export const music = { ...JSON.parse(localStorage.music || '{}'), playing: false, open: false, note: '' };     // app, title, artist, art
const tell = action => dispatchEvent(new CustomEvent('homecore-do', { detail: action }));
let waiting;
function note(text) { music.note = text; ui.render?.(); }

addEventListener('homecore-music', e => {
  clearTimeout(waiting);
  const news = JSON.parse(e.detail);
  if (news.failed) return note(`${music.app} did not start`);
  Object.assign(music, news, { open: true, note: '' });
  const { app, title, artist, art } = music;
  localStorage.music = JSON.stringify({ app, title, artist, art });
  ui.render?.();
});
tell('state');

export function control(action) {
  if (music.open) return tell(action);
  if (action !== 'toggle' && action !== 'show') return;
  note('Starting…'); tell('start:' + music.app);
  clearTimeout(waiting); waiting = setTimeout(() => note(`${music.app} did not start`), 60000);
}

const icon = path => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
export const BUTTONS = ['show', 'previous', 'toggle', 'next'];
export const bar = () => `<button><img src="${esc(music.art)}" alt=""><span><b>${esc(music.title)}</b><i>${esc(music.note || [music.app, music.artist].filter(Boolean).join(', '))}</i></span></button>
  <button aria-label="Previous">${icon('M6 5h2.6v14H6zM20 5v14L9.6 12z')}</button>
  <button aria-label="${music.playing ? 'Pause' : 'Play'}">${icon(music.playing ? 'M6.5 5H10v14H6.5zM14 5h3.5v14H14z' : 'M7 4.5v15L20 12z')}</button>
  <button aria-label="Next">${icon('M15.4 5H18v14h-2.6zM4 5l10.4 7L4 19z')}</button>`;
