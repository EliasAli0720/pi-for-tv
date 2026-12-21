import { line, sample, send, span, state, ui } from '../core.js';
import { line as ads } from './ads.js';

// What was measured: in one sentence, what to do, the short text next to the clock, and the cause in the list of outages.
const VERDICTS = {
  ok: ['The internet works', 'YouTube and other foreign sites can be reached', 'Online'],
  slow: ['Foreign sites are slow', 'Choose another server in ClashX on the Mac', 'Online, but slow'],
  mac_off: ['The Mac does not answer', 'Wake it up, foreign sites need it', 'No foreign sites', 'The Mac did not answer'],
  clashx_off: ['ClashX is not running', 'Open it on the Mac and allow connections from LAN', 'No foreign sites', 'ClashX was not running'],
  vpn_down: ['The VPN does not answer', 'Choose another server in ClashX on the Mac', 'No foreign sites', 'The VPN did not answer'],
  domestic_only: ['Only domestic sites work', 'Foreign sites need the home Wi-Fi and the Mac', 'No foreign sites', 'This network has no VPN'],
  login: ['The network wants a login', 'A login or payment page answers instead of the internet', 'No internet', 'A login page answered'],
  no_internet: ['No internet', 'Restart the router. If that does not help, call the provider', 'No internet', 'No internet'],
  no_network: ['No home network', 'Check that the router is on', 'No network', 'No home network'],
  null: ['Checking the connection', 'This takes a few seconds', 'Checking'],
};

const hour = 3600, now = Date.now() / 1000;
const invented = {
  verdict: 'ok', checked: now, since: null, link: 'wifi', domestic: 'yes', foreign: 'yes', country: 'CN', exit: 'JP', testing: null,
  speed: { mbit: 11, at: now - hour }, outages: [{ start: now - 26 * hour, end: now - 25.6 * hour, verdict: 'mac_off' }],
};
const network = () => sample ? invented : state.network;

const capital = s => s[0].toUpperCase() + s.slice(1);
const clock = d => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
function when(t) {
  const d = new Date(t * 1000), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  return `${days === 0 ? 'today' : days === 1 ? 'yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} ${clock(d)}`;
}

const number = mbit => `${Number(mbit.toPrecision(2))} Mbit/s`;
const enough = mbit => mbit >= 5 ? 'enough for Full HD video' : mbit >= 2.5 ? 'enough for HD video, not for Full HD' : mbit >= 1 ? 'enough for low video quality only' : 'too slow for video';

export function summary() {
  const n = network();
  if (!n) return ['Network', 'HomeCore is not running'];
  const [text, todo] = VERDICTS[n.verdict], works = n.verdict === 'ok' || n.verdict === 'slow';
  return [n.verdict === 'ok' ? 'Foreign sites work' : text, works && n.speed?.mbit != null ? `${number(n.speed.mbit)} ${when(n.speed.at)}, ${enough(n.speed.mbit)}` : todo];
}
// Short text next to the clock, or nothing.
export const status = () => network() ? VERDICTS[network().verdict][2] : '';

function foreign(n) {
  if (n.foreign !== 'yes') return n.since ? `No answer since ${when(n.since)}` : 'No answer';
  return n.exit ? `They answer, the route ends in ${new Intl.DisplayNames(['en'], { type: 'region' }).of(n.exit).replace(/^United/, 'the United')}` : 'They answer';
}

function speed({ testing, speed }) {
  const measure = () => send('POST', '/network/speed');
  if (testing) return line(testing.elapsed_s ? `${number(testing.mbit)} so far` : 'Measuring', `${testing.elapsed_s} of at most 10 seconds`, measure);
  if (!speed) return line('Speed', 'OK to measure, uses up to 8 MB of the VPN', measure);
  if (speed.mbit == null) return line('Speed', `The test server did not answer ${when(speed.at)}, OK tries again`, measure);
  return line(number(speed.mbit), `${capital(enough(speed.mbit))}, ${when(speed.at)}, OK measures again`, measure);
}

const lasted = (o, n) => o.start === n.since ? 'not over yet' : !o.end ? 'end not seen' : o.end - o.start < 60 ? 'under a minute' : span(Math.round((o.end - o.start) / 60));

const outages = () => {
  const n = network();
  return {
    photo: 'network', title: 'Foreign sites stopped working',
    lines: n?.outages.length ? n.outages.map(o => line(capital(when(o.start)), `${VERDICTS[o.verdict][3]}, ${lasted(o, n)}`)) : [line('Nothing recorded')],
  };
};

export default function () {
  const n = network();
  if (!n) return { photo: 'network', lines: [line('Network', 'HomeCore is not running'), ads()] };
  if (!n.verdict) return { photo: 'network', lines: [line(...VERDICTS[n.verdict]), ads()] };
  const [text, todo] = VERDICTS[n.verdict], last = n.outages[0];
  return {
    photo: 'network',
    lines: [
      line(text, todo),
      line({ wifi: 'Wi-Fi', cable: 'Cable' }[n.link] || 'Home network', `${n.verdict === 'no_network' ? 'The router does not answer' : `Connected, domestic sites ${n.domestic === 'yes' ? 'answer' : 'do not answer'}`}, checked at ${clock(new Date(n.checked * 1000))}`),
      line('Foreign sites', foreign(n)),
      speed(n),
      line('Outages', last ? `Last one ${when(last.start)}, ${lasted(last, n)}` : 'None recorded', () => ui.show(outages)),
      ads(),
    ],
  };
}
