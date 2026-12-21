// The weather sign in the corner of the screen, and the place it is for. Backend: apps/api/weather.py.
import { line, sample, send, state, ui } from '../core.js';

// The 30 largest cities of China as [name, province, latitude, longitude], then a few of the world with their country. Each group by the alphabet.
const CHINA = [['Beijing', '', 39.9, 116.41], ['Changchun', 'Jilin', 43.88, 125.32], ['Changsha', 'Hunan', 28.23, 112.94], ['Chengdu', 'Sichuan', 30.67, 104.07],
  ['Chongqing', '', 29.56, 106.55], ['Dalian', 'Liaoning', 38.91, 121.6], ['Dongguan', 'Guangdong', 23.02, 113.75], ['Foshan', 'Guangdong', 23.02, 113.12],
  ['Guangzhou', 'Guangdong', 23.13, 113.26], ['Hangzhou', 'Zhejiang', 30.27, 120.16], ['Harbin', 'Heilongjiang', 45.75, 126.65], ['Hefei', 'Anhui', 31.86, 117.28],
  ['Jinan', 'Shandong', 36.67, 117], ['Kunming', 'Yunnan', 25.04, 102.72], ['Nanjing', 'Jiangsu', 32.06, 118.8], ['Nanning', 'Guangxi', 22.82, 108.32],
  ['Ningbo', 'Zhejiang', 29.87, 121.55], ['Qingdao', 'Shandong', 36.07, 120.38], ['Shanghai', '', 31.23, 121.47], ['Shenyang', 'Liaoning', 41.8, 123.43],
  ['Shenzhen', 'Guangdong', 22.54, 114.06], ['Shijiazhuang', 'Hebei', 38.04, 114.51], ['Suzhou', 'Jiangsu', 31.3, 120.59], ['Taiyuan', 'Shanxi', 37.87, 112.55],
  ['Tianjin', '', 39.13, 117.2], ['Urumqi', 'Xinjiang', 43.83, 87.62], ['Wuhan', 'Hubei', 30.59, 114.31], ["Xi'an", 'Shaanxi', 34.26, 108.93],
  ['Xiamen', 'Fujian', 24.48, 118.09], ['Zhengzhou', 'Henan', 34.75, 113.63]];
const WORLD = [['Bangkok', 'Thailand', 13.75, 100.5], ['Berlin', 'Germany', 52.52, 13.4], ['Dubai', 'United Arab Emirates', 25.2, 55.27], ['Istanbul', 'Türkiye', 41.01, 28.98],
  ['London', 'United Kingdom', 51.51, -0.13], ['Los Angeles', 'United States', 34.05, -118.24], ['New York', 'United States', 40.71, -74.01], ['Paris', 'France', 48.85, 2.35],
  ['Seoul', 'South Korea', 37.57, 126.98], ['Singapore', '', 1.29, 103.85], ['Sydney', 'Australia', -33.87, 151.21], ['Tokyo', 'Japan', 35.69, 139.69]];
const CITIES = [...CHINA.map(([name, region, lat, lon]) => ({ name, region, country: 'China', lat, lon })), ...WORLD.map(([name, country, lat, lon]) => ({ name, region: '', country, lat, lon }))];
const SAMPLE = { place: { name: 'Paris', region: 'Île-de-France', country: 'France' }, now: { temp_c: 4, text: 'light snow', icon: 'snow', day: true },
  today: { high_c: 6, low_c: -1, text: 'light snow' }, tomorrow: { high_c: 8, low_c: 2, text: 'sunny' } };

const weather = () => sample ? SAMPLE : state.weather;                // undefined: HomeCore is not running. null: no place yet
const where = p => [p.name, p.region, p.country].filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
const degrees = n => `${n}°`.replace('-', '−');

let asking;                                          // the city whose weather is being asked for
const places = () => ({
  photo: 'settings', title: 'Weather place',
  lines: [line('Another place', 'Type its name on a phone. Phones are connected in Settings, Phones'),
    ...CITIES.map(c => line(c.name, asking === c ? 'Asking for the weather there' : where({ ...c, name: '' }), async () => {
      asking = c; ui.render();
      try { await send('PUT', '/weather/place', c); } finally { asking = null; }
      ui.close();
    }))],
});

// The signs. One white shape each, like the clock next to them: the photo behind is the colour.
// A cloud, and what is behind it or falls out of it. `cut` keeps a gap around the cloud where the sun or the moon is behind it.
const CLOUD = 'M10 24a6 6 0 0 1-.9-11.93A8 8 0 0 1 24.5 13.1 5.5 5.5 0 0 1 23.5 24z';
const rays = (x, y, from, to, n = 8) => Array.from({ length: n }, (_, i) => { const a = i * 2 * Math.PI / n, c = Math.cos(a), d = Math.sin(a), r = v => v.toFixed(2); return `M${r(x + c * from)} ${r(y + d * from)}L${r(x + c * to)} ${r(y + d * to)}`; }).join('');
const SUN = `<circle cx="16" cy="16" r="6"/><path class="l" d="${rays(16, 16, 9.6, 12.4)}"/>`;
const MOON = '<path d="M26.2 18.6A11 11 0 1 1 13.4 5.8a8.6 8.6 0 0 0 12.8 12.8z"/>';
const behind = (far, dx, dy, k) => `<mask id="weather-cut"><path fill="#fff" d="M0 0h32v32H0z"/><path transform="translate(3 5) scale(.88)" d="${CLOUD}" stroke="#000" stroke-width="5" stroke-linejoin="round"/></mask>`
  + `<g mask="url(#weather-cut)"><g transform="translate(${dx} ${dy}) scale(${k})">${far}</g></g><path transform="translate(3 5) scale(.88)" d="${CLOUD}"/>`;
const under = falls => `<path transform="translate(0 -4)" d="${CLOUD}"/>${falls}`;
const SIGNS = {
  clear: day => day ? SUN : MOON,
  partly: day => day ? behind(SUN, -.4, -1.6, .72) : behind(MOON, -1, -3, .74),
  cloudy: () => `<path transform="translate(0 -1)" d="${CLOUD}"/>`,
  fog: () => under('<path class="l" d="M7 24.6h18M10 29h12"/>'),
  drizzle: () => under('<path class="l" d="M11.4 24.4l-1 2.2M17.4 24.4l-1 2.2M23.4 24.4l-1 2.2"/>'),
  rain: () => under('<path class="l" d="M11.8 24.2l-2.2 5M17.8 24.2l-2.2 5M23.8 24.2l-2.2 5"/>'),
  snow: () => under('<circle cx="10.6" cy="25" r="1.4"/><circle cx="16.6" cy="25" r="1.4"/><circle cx="22.6" cy="25" r="1.4"/><circle cx="13.6" cy="29.2" r="1.4"/><circle cx="19.6" cy="29.2" r="1.4"/>'),
  storm: () => under('<path d="M17.6 21.4l-5 5.6h3.6l-1.6 4.6 5.6-6.4h-3.6l1.8-3.8z"/>'),
};
export const icon = (kind, day = true) => SIGNS[kind] ? `<svg viewBox="0 0 32 32" aria-hidden="true">${SIGNS[kind](day)}</svg>` : '';

// In the corner of every screen, next to the clock: the sign and the degrees. Nothing while the weather is not known.
export function sign() {
  const now = weather()?.now;
  return now ? `${icon(now.icon, now.day)}<b>${degrees(now.temp_c)}</b>` : '';
}

// On the home screen only as long as no place is chosen. After that the corner says it, without a sentence.
export function lines() {
  return weather() === null ? [line('Choose your place for the weather', 'OK opens the list of cities', () => ui.show(places))] : [];
}

// In Settings, Home screen.
export const settings = () => {
  const w = weather();
  return [line('Weather place', w ? where(w.place) + (w.problem ? `. ${w.problem}` : '') : w === null ? 'Not chosen yet' : 'HomeCore is not running', () => ui.show(places))];
};
