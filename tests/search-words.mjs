// What a spoken sentence means: parse() of ui/scenes/search.js, with what dictation gets wrong. Needs no browser: node tests/search-words.mjs
import { isDeepStrictEqual } from 'node:util';
globalThis.location = { search: '' };                // core.js looks for ?sample
const { parse } = await import('../apps/tv-ui/ui/scenes/search.js');

const APPS = [...['Netflix', 'YouTube', 'Disney+', 'Prime Video', 'Apple TV', 'Apple Music'].map(name => ({ name })), { name: 'Spotify', hidden: true }];
const app = (app, words) => ({ app, ...words && { words } }), all = words => ({ words }), section = section => ({ section });
const CASES = [
  // An app alone, or after open, go to, start
  ['Netflix', app('Netflix')], ['netflix.', app('Netflix')], ['Open Netflix', app('Netflix')], ['open the Netflix app', app('Netflix')], ['Go to YouTube.', app('YouTube')],
  ['start Disney Plus', app('Disney+')], ['Please open Prime Video', app('Prime Video')], ['Apple TV', app('Apple TV')], ['apple music please', app('Apple Music')],
  ['launch Apple TV+', app('Apple TV')], ['watch Netflix', app('Netflix')], ['can you open youtube', app('YouTube')],
  // Names as dictation hears them
  ['net flicks', app('Netflix')], ['Net flix', app('Netflix')], ['next flicks', app('Netflix')], ['open net flicks please', app('Netflix')], ['you tube', app('YouTube')],
  ['u tube', app('YouTube')], ['YOU TUBE', app('YouTube')], ['Disney+', app('Disney+')], ['disney', app('Disney+')], ['dizzy plus', app('Disney+')], ['amazon prime', app('Prime Video')],
  ['prime', app('Prime Video')], ['Amazon', app('Prime Video')], ['apple t v', app('Apple TV')], ['apple tee vee', app('Apple TV')], ['go to apple musics', app('Apple Music')],
  // Words for one app's search
  ['play Bluey on Netflix', app('Netflix', 'bluey')], ['bluey on net flicks', app('Netflix', 'bluey')], ['find Peppa Pig on you tube', app('YouTube', 'peppa pig')],
  ['search for Frozen on Disney Plus.', app('Disney+', 'frozen')], ['frozen on disney', app('Disney+', 'frozen')], ['watch the boys on prime', app('Prime Video', 'the boys')],
  ['wheels on the bus on youtube', app('YouTube', 'wheels on the bus')], ['Encanto in Disney+', app('Disney+', 'encanto')], ['ted lasso on apple tv plus', app('Apple TV', 'ted lasso')],
  ['let it go from the apple music app', app('Apple Music', 'let it go')], ['YouTube baby shark', app('YouTube', 'baby shark')], ['you tube for wheels on the bus', app('YouTube', 'wheels on the bus')],
  ['netflix stranger things', app('Netflix', 'stranger things')], ['search YouTube for Bluey', app('YouTube', 'bluey')], ['search on you tube for bluey', app('YouTube', 'bluey')],
  ['amazon prime the boys', app('Prime Video', 'the boys')], ['apple music let it go', app('Apple Music', 'let it go')], ['open netflix and play bluey', app('Netflix', 'and play bluey')],
  ['youtube search', app('YouTube')], ['disney plus search for moana', app('Disney+', 'moana')],
  // An app that is hidden in Settings
  ['Spotify', { app: 'Spotify', hidden: true }], ['open spot a fi', { app: 'Spotify', hidden: true }], ['yellow on spotify', { app: 'Spotify', words: 'yellow', hidden: true }],
  // Sections
  ['home', section('Home')], ['Go home.', section('Home')], ['home screen', section('Home')], ['settings', section('Settings')], ['Open settings', section('Settings')],
  ['go to the settings', section('Settings')], ['setting', section('Settings')], ['Entertainment', section('Entertainment')], ['focus', section('Focus')],
  ['go to network', section('Network')], ['show me the network', section('Network')], ['home core', section('HomeCore')],
  // Everything else is searched everywhere
  ['Bluey', all('bluey')], ['Bluey.', all('bluey')], ['find Bluey', all('bluey')], ['open bluey', all('bluey')], ['Home Alone', all('home alone')], ['watch home', all('home')],
  ['prime suspect', all('prime suspect')], ['disney frozen', all('disney frozen')], ['in the night garden', all('in the night garden')], ['the wheels on the bus', all('the wheels on the bus')],
  ['paw patrol on', all('paw patrol on')], ['apple', all('apple')], ['music', all('music')], ['play', all('play')], ["Bluey's big play", all('blueys big play')], ['Amélie', all('amelie')],
  ['外婆的澎湖湾', all('外婆的澎湖湾')], ['がんばれ ルルロロ', all('がんばれ ルルロロ')], ['Peppa Pig!', all('peppa pig')], ['search', all('')], ['', all('')],
];

let wrong = 0;
for (const [said, means] of CASES) {
  const got = parse(said, APPS);
  if (!isDeepStrictEqual(got, means)) { wrong++; console.log(`WRONG "${said}":`, got, 'instead of', means); }
}
// Without the hidden app in the list its name is only a word.
if (!isDeepStrictEqual(parse('spotify', APPS.slice(0, 6)), all('spotify'))) { wrong++; console.log('WRONG: an app that is not in the list'); }
console.log(`${CASES.length + 1 - wrong} of ${CASES.length + 1} sentences understood`);
process.exit(wrong ? 1 : 0);
