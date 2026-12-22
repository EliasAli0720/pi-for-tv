// Movies, music, photos and family videos from the media folder of the Pi.
import { $, deck, esc, line, sample, send, span, state, ui } from '../core.js';
import { coverUrl, fileUrl, music, photos, title, video } from './player.js';
import { over } from './tvtime.js';

const UNIT = { Movies: 'movie', Music: 'song', Photos: 'photo', 'Family videos': 'video' };
const SAMPLE = { Movies: 24, Music: 310, Photos: 1284, 'Family videos': 17 };
const amount = (n, unit) => n ? `${n.toLocaleString('en')} ${unit}${n === 1 ? '' : 's'}` : `No ${unit}s found`;

// The lines of the Entertainment section.
export const lines = () => Object.entries(UNIT).map(([name, unit]) => {
  const m = state.media, n = m?.items[name];
  if (sample) return line(name, amount(SAMPLE[name], unit));
  if (m === undefined) return line(name, 'HomeCore is not running');
  if (m === null) return line(name, 'The media folder is missing on the Pi');
  if (n === undefined) return line(name, 'Looking for files');
  if (n === null) return line(name, `The folder ${m.folder}/${name} is missing`);
  return line(name, amount(n, unit), () => open(name));
});

async function open(path) {
  const load = () => send('GET', `/media/list?path=${encodeURIComponent(path)}`);
  let list = await load(), counted = JSON.stringify(state.media);
  async function refresh() {
    counted = JSON.stringify(state.media);
    list = await load().catch(e => state.media ? { error: e.message } : list);    // keeps the list while HomeCore restarts
    ui.render();
  }
  ui.show(() => {
    if (state.media && JSON.stringify(state.media) !== counted) refresh();                   // files came or went
    return folder(path, list, refresh);
  });
}

const OK = {
  Movies: watch, 'Family videos': watch,
  Music: (path, files, i) => music(path, files.map(f => f.name), i),
  Photos: (path, files, i) => photos(path, files.map(f => f.name), i),
};
const left = f => f.left_s < 60 ? 'Less than a minute left' : `${span(Math.round(f.left_s / 60))} left`;
const progress = f => f.watched ? 'Watched' : f.left_s ? left(f) : 'Not watched yet';

function folder(path, { error, folder: place, folders = [], files = [] }, refresh) {
  const kind = path.split('/')[0], unit = UNIT[kind], scene = { photo: 'entertainment', title: path.split('/').pop(), aside: '<i class="media"></i>' };
  if (error) return { ...scene, lines: [line(error)] };
  if (!folders.length && !files.length) return { ...scene, aside: '', lines: [line(`No ${unit}s here yet`, `Copy them to ${place} on the Pi`)] };
  if (kind === 'Photos') {
    previews = [...folders.map(() => ''), ...files.map(f => fileUrl(`${path}/${f.name}`))];
    if (!previews.includes(shown)) shown = '';
    scene.aside = preview(shown);
  }
  return { ...scene, lines: [
    ...folders.map(f => line(f.name, amount(f.items, unit), () => open(`${path}/${f.name}`))),
    ...files.map((f, i) => ({ ...line(title(f.name), OK[kind] === watch ? progress(f) : kind === 'Music' ? `${i + 1} of ${files.length}` : '', () => OK[kind](path, files, i, refresh)),
      ...(OK[kind] === watch ? { aside: `<i class="media"></i>${deck([coverUrl(`${path}/${f.name}`)], '', f.left_s ? `<b style="--done:${(f.position_s / (f.position_s + f.left_s)).toFixed(3)}"></b>` : '')}` } : {}) })),
  ] };
}

function watch(path, files, i, refresh) {
  if (over()) throw new Error(over().join('. '));      // said in the line of the film
  const f = files[i], play = from => video(`${path}/${f.name}`, from, refresh);
  if (!f.left_s) return play(0);
  ui.show(() => ({
    photo: 'entertainment', title: title(f.name), aside: '<i class="media"></i>',
    lines: [line('Continue', left(f), () => { ui.close(); play(f.position_s); }), line('Start again', '', () => { ui.close(); play(0); })],
  }));
}

// The selected photo appears next to the list as soon as the selection rests.
let previews = [], shown = '', resting;
const preview = src => `<img class="media preview${src && ' show'}" alt="" ${src && `src="${esc(src)}"`}>`;
$('#lines').addEventListener('focusin', e => {
  const box = $('.preview'), src = box && previews[[...e.currentTarget.children].indexOf(e.target)];
  clearTimeout(resting);
  if (!box || src === shown) return;
  box.classList.remove('show');
  resting = setTimeout(() => {
    shown = src;
    if (!src) return;
    box.src = src;
    box.decode().then(() => { box.classList.add('show'); if (box.parentNode && shown === src) box.parentNode.shown = preview(src); }, () => {});      // a photo the TV cannot show has no preview. shown: the next drawing finds it as it is (fill in app.js)
  }, 250);
});
