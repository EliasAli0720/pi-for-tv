// The signs in front of the tabs and the lines: one drawing per kind of thing, white lines of one weight on a 24 by 24 grid, no words.
// sign(name) gives the drawing, signOf(text) finds the one that fits a sentence. A line may also name its own: { ...line(…), sign: 'moon' }.
// Shapes with class f are filled, everything else is a line (style.css, .sign).
const dot = (x, y, r = 1.3) => `<circle class="f" cx="${x}" cy="${y}" r="${r}"/>`, ring = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>`;
const p = d => `<path d="${d}"/>`, f = d => `<path class="f" d="${d}"/>`;
const BOX = 'h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', LINK = 'M10 13.8a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.2 1.2M14 10.2a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.2-1.2';
const EYE = 'M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z';
export const SIGNS = {
  home: p('M3.5 11.2 12 4l8.5 7.2M5.8 9.6v9.9h4.4v-5.2h3.6v5.2h4.4V9.6'),
  play: f('M8 4.8v14.4L20 12z'),
  pause: f('M6.5 4.8h4v14.4h-4zM13.5 4.8h4v14.4h-4z'),
  skip: f('M16 4.8h3v14.4h-3zM4 4.8v14.4L14.6 12z'),
  again: p('M4.6 12a7.4 7.4 0 1 0 2.4-5.4M4.4 3.6v4.6H9'),
  film: p('M4.4 4.6h15.2a1.9 1.9 0 0 1 1.9 1.9v11a1.9 1.9 0 0 1-1.9 1.9H4.4a1.9 1.9 0 0 1-1.9-1.9v-11a1.9 1.9 0 0 1 1.9-1.9zM7.3 4.6v14.8M16.7 4.6v14.8M2.5 9.5h4.8M2.5 14.5h4.8M16.7 9.5h4.8M16.7 14.5h4.8'),
  tv: p('M4.2 4.5h15.6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4.2a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM8 21h8'),
  music: p('M9 17.5V6.2l10-2.2v11.3') + dot(6.6, 17.5, 2.4) + dot(16.6, 15.3, 2.4),
  photo: p('M4.5 5' + BOX + 'M2.8 16.6l5-5 4 4 3-3 6.3 5.2') + dot(8.3, 9.3, 1.4),
  bookmark: p('M7 3.5h10a1.5 1.5 0 0 1 1.5 1.5v15.5L12 16l-6.5 4.5V5A1.5 1.5 0 0 1 7 3.5z'),
  people: ring(9, 8.2, 3.2) + p('M2.8 19.5c.4-3.8 2.9-5.8 6.2-5.8s5.8 2 6.2 5.8M15.6 5.3a3.2 3.2 0 0 1 0 5.9M17.3 13.9c2.3.6 3.6 2.6 3.9 5.6'),
  child: ring(12, 12, 9) + dot(8.8, 10, 1.2) + dot(15.2, 10, 1.2) + p('M8.2 14.2c1 1.5 2.3 2.2 3.8 2.2s2.8-.7 3.8-2.2'),
  mic: p('M12 3.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM6 11.2a6 6 0 0 0 12 0M12 17.4v3.1M8.6 20.5h6.8'),
  chat: p('M5 4.5h14a2.3 2.3 0 0 1 2.3 2.3v8a2.3 2.3 0 0 1-2.3 2.3h-7l-4.8 3.6v-3.6H5a2.3 2.3 0 0 1-2.3-2.3v-8A2.3 2.3 0 0 1 5 4.5z'),
  phone: p('M8.5 2.8h7a2 2 0 0 1 2 2v14.4a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V4.8a2 2 0 0 1 2-2zM10.8 18.2h2.4'),
  qr: p('M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2.4v2.4H14zM17.6 17.6H20V20h-2.4z'),
  keyboard: p('M4 6.5h16a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM6.2 10.3h.01M10.1 10.3h.01M13.9 10.3h.01M17.8 10.3h.01M8 14h8'),
  clock: ring(12, 12, 9) + p('M12 6.8V12l3.6 2.2'),
  moon: p('M19.8 14.6A8.3 8.3 0 0 1 9.4 4.2a8.3 8.3 0 1 0 10.4 10.4z'),
  calendar: p('M5 5.2h14a2 2 0 0 1 2 2v11.3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7.2a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4'),
  gift: p('M4 11h16v9.5H4zM2.8 7.2h18.4V11H2.8zM12 7.2v13.3M12 7.2C10.6 4 8.3 3 7.2 4.2 6.1 5.5 7.6 7.2 12 7.2zM12 7.2c1.4-3.2 3.7-4.2 4.8-3 1.1 1.3-.4 3-4.8 3z'),
  cards: p('M8.5 3.5h9a1.8 1.8 0 0 1 1.8 1.8v11.4a1.8 1.8 0 0 1-1.8 1.8h-9a1.8 1.8 0 0 1-1.8-1.8V5.3a1.8 1.8 0 0 1 1.8-1.8zM4.7 8v11.2a1.8 1.8 0 0 0 1.8 1.8h8.3'),
  target: ring(12, 12, 9) + ring(12, 12, 5) + dot(12, 12, 1.4),
  cup: p('M5 9h11v5.5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.5h1.6a2.4 2.4 0 0 1 0 4.8H16M8.5 3.2v2.6M12.5 3.2v2.6'),
  cycle: p('M4.5 10.5a7.6 7.6 0 0 1 13.6-3M19.5 13.5a7.6 7.6 0 0 1-13.6 3M18.6 3.4v4.2h-4.2M5.4 20.6v-4.2h4.2'),
  list: dot(4.5, 6.5) + dot(4.5, 12) + dot(4.5, 17.5) + p('M9 6.5h11.5M9 12h11.5M9 17.5h11.5'),
  chart: p('M5 20v-9M12 20V4.5M19 20v-6.5'),
  flag: p('M5.5 21V3.5M5.5 4.5h11.8l-2.6 4 2.6 4H5.5'),
  check: p('M4.5 12.8l4.8 4.8L19.5 6.8'),
  plus: p('M12 4.5v15M4.5 12h15'),
  close: p('M6 6l12 12M18 6 6 18'),
  trash: p('M4.5 6.8h15M9.2 6.8V4.2h5.6v2.6M6.6 6.8l.9 13h9l.9-13'),
  link: p(LINK),
  unlink: p(LINK + 'M4 4l16 16'),
  eye: p(EYE) + ring(12, 12, 2.8),
  hide: p(EYE + 'M4 4l16 16'),
  wifi: p('M2.8 9.6a13.5 13.5 0 0 1 18.4 0M6 13.2a8.8 8.8 0 0 1 12 0M9.2 16.6a4.2 4.2 0 0 1 5.6 0') + dot(12, 19.6),
  gauge: p('M4 17.5a9 9 0 1 1 16 0M12 13.5l4.2-4.8') + dot(12, 13.5, 1.4),
  globe: ring(12, 12, 9) + p('M3 12h18M12 3c2.6 2.6 3.9 5.6 3.9 9s-1.3 6.4-3.9 9M12 3C9.4 5.6 8.1 8.6 8.1 12s1.3 6.4 3.9 9'),
  alert: p('M12 3.8l9.3 16H2.7zM12 9.6v4.6') + dot(12, 17.2, 1.2),
  shield: p('M12 3l7.5 2.8v5.6c0 4.6-3 8-7.5 9.6-4.5-1.6-7.5-5-7.5-9.6V5.8z'),
  lock: p('M6.4 10.8h11.2a1.8 1.8 0 0 1 1.8 1.8v6.2a1.8 1.8 0 0 1-1.8 1.8H6.4a1.8 1.8 0 0 1-1.8-1.8v-6.2a1.8 1.8 0 0 1 1.8-1.8zM8 10.8V8a4 4 0 0 1 8 0v2.8') + dot(12, 15.7, 1.4),
  gear: ring(12, 12, 6.2) + ring(12, 12, 2.3) + p('M12 2.6v3.2M12 18.2v3.2M2.6 12h3.2M18.2 12h3.2M5.35 5.35l2.27 2.27M16.38 16.38l2.27 2.27M5.35 18.65l2.27-2.27M16.38 7.62l2.27-2.27'),
  grid: p('M4.5 4.5h5.6v5.6H4.5zM13.9 4.5h5.6v5.6h-5.6zM4.5 13.9h5.6v5.6H4.5zM13.9 13.9h5.6v5.6h-5.6z'),
  heart: p('M12 20.2C6.2 16.3 3.2 13 3.2 9.3A4.6 4.6 0 0 1 12 7.2a4.6 4.6 0 0 1 8.8 2.1c0 3.7-3 7-8.8 10.9z'),
  wrench: p('M14.8 6.2a4.2 4.2 0 0 0-5.6 5.4L3.6 17.2l3.2 3.2 5.6-5.6a4.2 4.2 0 0 0 5.4-5.6l-2.6 2.6-2.8-.4-.4-2.8z'),
  bulb: p('M9.8 20.4h4.4M12 3.2a6 6 0 0 0-3.6 10.8c.5.4.8 1 .8 1.6v1.6h5.6v-1.6c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3.2z'),
  plug: p('M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4'),
  sun: ring(12, 12, 4) + p('M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7'),
  pin: p('M12 21.2c-4.6-5-6.9-8.6-6.9-11.4a6.9 6.9 0 0 1 13.8 0c0 2.8-2.3 6.4-6.9 11.4z') + ring(12, 9.8, 2.4),
  search: ring(10.6, 10.6, 6.6) + p('M15.6 15.6l5 5'),
  sound: f('M3 9.2h3.6l5.2-4.3v14.2l-5.2-4.3H3z') + p('M15.2 8.9a4.4 4.4 0 0 1 0 6.2M17.9 6a8.5 8.5 0 0 1 0 12'),
  words: p('M4.8 5.2h14.4a2.2 2.2 0 0 1 2.2 2.2v9.2a2.2 2.2 0 0 1-2.2 2.2H4.8a2.2 2.2 0 0 1-2.2-2.2V7.4a2.2 2.2 0 0 1 2.2-2.2zM6.4 11.6h4.2M13.4 11.6h4.2M6.4 15h7M16.2 15h1.4'),
  star: p('M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6-4.5-4.2 6.1-.8z'),
  info: ring(12, 12, 9) + dot(12, 7.9, 1.25) + p('M12 11.4v5.4'),
};
export const sign = name => SIGNS[name] ? `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true">${SIGNS[name]}</svg>` : '';

// The first rule that fits the words decides. What fits none gets the sign of its page, then of its tab (app.js).
const RULES = [
  [/^(disconnect)/i, 'unlink'], [/^(remove|take .* off)/i, 'trash'], [/^(cancel|stop |not done|timer off|end the break)/i, 'close'], [/^hide/i, 'hide'],
  [/^(save|done|keep|connected|confirm|mark as done|finish)/i, 'check'], [/^(try again|show it again|start again|another|restart)/i, 'again'], [/^pause/i, 'pause'],
  [/^(resume|continue|start \d|play)/i, 'play'], [/^(add |put on|new code)/i, 'plus'],
  [/bedtime|sleeps? until|night/i, 'moon'], [/special days|birthday/i, 'gift'], [/calendar/i, 'calendar'], [/find the pairs/i, 'cards'],
  [/tv time|timer|time each day|more time|of tv left|\bmore$|no limit|watched|one moment|almost done|^\d+ (h|min)( \d+ min)?$|what counts/i, 'clock'],
  [/habit/i, 'cycle'], [/task/i, 'list'], [/daily goal/i, 'flag'], [/week|last \d+ days|sessions/i, 'chart'], [/rest for|break/i, 'cup'], [/focus|work on/i, 'target'],
  [/family mode|\bads?\b|tracker|filter/i, 'shield'], [/child/i, 'child'], [/scan this code/i, 'qr'], [/type it/i, 'keyboard'], [/phone|linked devices/i, 'phone'],
  [/say it|voice|microphone/i, 'mic'], [/\b(videos|films?|movies?)\b/i, 'film'], [/circle|family|their picture|your child's picture/i, 'people'], [/wechat|whatsapp|chat/i, 'chat'],
  [/shelf/i, 'bookmark'], [/skip intro/i, 'skip'], [/subtitle/i, 'words'], [/sound|audio/i, 'sound'], [/language/i, 'globe'],
  [/photo|picture/i, 'photo'], [/music|song/i, 'music'], [/search/i, 'search'],
  [/internet works/i, 'check'], [/only domestic|no internet|no network|is not running|cannot be reached/i, 'alert'], [/speed|mbit/i, 'gauge'], [/foreign sites|vpn|route/i, 'globe'], [/outage|nothing recorded/i, 'alert'], [/network|wi-?fi|online/i, 'wifi'],
  [/health|gave up/i, 'heart'], [/repair/i, 'wrench'], [/light/i, 'bulb'], [/plug/i, 'plug'], [/smart home|home screen/i, 'home'],
  [/place|city/i, 'pin'], [/weather/i, 'sun'], [/streaming/i, 'tv'], [/apps/i, 'grid'], [/system|settings/i, 'gear'], [/check/i, 'check'],
];
export const signOf = text => RULES.find(([words]) => words.test(text ?? ''))?.[1];
export const TABS = { Home: 'home', Entertainment: 'tv', HomeCore: 'bulb', Focus: 'target', Network: 'wifi', Settings: 'gear' };
