import { line, send, state } from './core.js';

const ALL = [
  ['Netflix', 'https://www.netflix.com/browse', 'netflix', '#e50914'], ['YouTube', 'https://www.youtube.com/tv', 'youtube', '#f00'],
  ['Disney+', 'https://www.disneyplus.com/home', '', '#0b3fa8'], ['Prime Video', 'https://www.primevideo.com/', 'primevideo', '#0a6fd6', 13],
  ['Apple TV', 'https://tv.apple.com/', 'appletv', '#000', 8.4], ['Spotify', 'https://open.spotify.com/', 'spotify', '#138a3e'],
  ['Apple Music', 'https://music.apple.com/cn/new?l=en', 'music', '#fa243c', 6.4, true],                   // extension/music.js shows its own screen over this page, with the store of the account. true: it loads without the VPN
].map(([name, url, icon, brand, size = 5.6, direct = false]) => ({ name, url, icon, brand, size, direct }));
export const about = name => ALL.find(a => a.name === name) || {};      // for what opens an app from somewhere else than its tile

// The saved order first, then apps that were added to this list later.
function ordered() {
  const saved = state.dashboard?.apps || [], place = a => { const i = saved.findIndex(s => s.name === a.name); return i < 0 ? 99 : i; };
  return ALL.map(a => ({ ...a, hidden: !!saved.find(s => s.name === a.name)?.hidden })).sort((a, b) => place(a) - place(b));
}
export const apps = () => ordered().filter(a => !a.hidden);

const save = list => send('PUT', '/dashboard', { apps: list.map(({ name, hidden }) => ({ name, hidden })) });
export function arrange() {
  const list = ordered();
  return {
    photo: 'settings', title: 'Apps',
    lines: list.map((a, i) => line(a.name, `${a.hidden ? 'Hidden, OK to show' : 'Shown, OK to hide'}. Left and right to move`,
      () => save(list.map(b => b === a ? { ...b, hidden: !b.hidden } : b)),
      dx => { if (!list[i + dx]) return; [list[i], list[i + dx]] = [list[i + dx], a]; save(list); return i + dx; })),
  };
}
