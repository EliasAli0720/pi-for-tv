// Tests netflix.js's screen on the Mac without a Netflix account: a local page shaped like Netflix's, with sample titles. Its small app acts
// like Netflix's where netflix.js relies on it: the data inside the page, who is watching after a start (when the rows are already there),
// its GraphQL questions (the names, variables and answer shapes recorded on the real site), its billboard's More info, its search box,
// more rows when it scrolls, its own menu (a click on a link asks GetBrowsePage with the prefixed id, New & Popular only puts rows into its
// document, a page fetched as HTML has no data), and a player with Netflix's player API. That player speaks Chinese, as Netflix does for an account set to
// Chinese: its Skip intro and its "Off" for subtitles are known by Netflix's own names and marks, not by their words.
// The test also stands for HomeCore: it notes the events the screen dispatches (watch, pin, sleep, health, home) and sends the ones it gets (prefs, typed).
// node tests/netflix-screen.mjs [shots-prefix]   Needs Chrome for Testing (Playwright's) on port 9378. NF_TEST_DIR sets the browser profile.
import http from 'node:http'; import fs from 'node:fs'; import { spawn } from 'node:child_process';
const EXT = new URL('../apps/tv-ui/extension/', import.meta.url).pathname, prefix = process.argv[2], DIR = process.env.NF_TEST_DIR || '/tmp/nf-screen-test';
const CHROME = `${process.env.HOME}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const sleep = s => new Promise(r => setTimeout(r, s * 1000));

// Sample titles. Odd ids are series. Every picture is drawn here, nothing comes from Netflix.
const pic = (c, w, h, label = '') => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${c}"/>${label ? `<text x="50%" y="58%" font-family="sans-serif" font-size="${Math.round(h / 7)}" fill="#fff" text-anchor="middle">${label}</text>` : ''}</svg>`)}`;
const logo = name => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="200"><text x="0" y="150" font-family="sans-serif" font-weight="900" font-size="120" fill="#fff">${name}</text></svg>`)}`;
const color = id => `hsl(${(id * 47) % 360} 55% 40%)`;
const SHOW = 80000000, BILL = SHOW + 9999, LOCKED = SHOW + 7776, SIMILAR = 81000000, TRAILER = 82000000, FOUND = 83000000, MORE = 84000000, GENRE = 85000000, LATEST = 86000000, RID = '0123456789abcdef0123456789abcdef';
const seasonId = (i, s) => 50000000 + i * 10 + s, epId = (i, s, e) => 60000000 + i * 100 + s * 10 + e, idx = id => id % 100000;
const isShow = id => id % 2 === 1 && !(id >= SIMILAR && id < FOUND), names = new Map(), watched = new Set();
const nameOf = id => names.get(id) ?? `Sample title ${idx(id)}`;
const image = (id, w, h, label) => ({ __typename: 'Image', available: true, url: pic(color(id), w, h, label), width: w, height: h });

function addCard(g, id, name) {                       // a card in the normalized cache Netflix puts into its page
  names.set(id, name);
  const show = isShow(id), key = `${show ? 'Show' : 'Movie'}:{"videoId":${id}}`, ep = epId(idx(id), 2, 3);
  g[key] = show ? { __typename: 'Show', videoId: id, releaseYear: 2021, numSeasonsLabel: '2 Seasons', currentEpisode: { __ref: `Episode:{"videoId":${ep}}` } }
    : { __typename: 'Movie', videoId: id, title: name, releaseYear: 2015, runtimeSec: 6720, bookmark: watched.has(id) ? { position: 2520 } : null, isPlayable: true };
  if (show) g[`Episode:{"videoId":${ep}}`] = { __typename: 'Episode', videoId: ep, runtimeSec: 2700, bookmark: watched.has(id) ? { __typename: 'Bookmark', position: 600 } : null };
  g[`PinotContextualArtwork:A${id}`] = { __typename: 'PinotContextualArtwork', 'artwork({"params":{"dimension":{"height":192,"width":342}}})': { url: pic(color(id), 342, 192, name) } };
  g[`PinotStandardBoxshotEntityTreatment:T${id}`] = { __typename: 'PinotStandardBoxshotEntityTreatment', unifiedEntity: { __ref: key }, contextualArtwork: { __ref: `PinotContextualArtwork:A${id}` }, displayString: name };
  return { __typename: 'PinotEntityEdge', node: { __ref: `PinotStandardBoxshotEntityTreatment:T${id}` } };
}
function cache(pageId, rows, billboard) {           // rows: [title, [[id, name]...]]
  const g = { ROOT_QUERY: { __typename: 'Query', 'pinotBrowsePage({"categoryId":null})': { __ref: `PinotDefaultBrowsePage:${pageId}` } } }, edges = [];
  if (billboard) {
    names.set(BILL, 'Sample billboard series');
    g[`Show:{"videoId":${BILL}}`] = { __typename: 'Show', videoId: BILL, releaseYear: 2024, numSeasonsLabel: '2 Seasons' };
    g['PinotContextualArtwork:B'] = { __typename: 'PinotContextualArtwork', 'artwork({"params":{"artworkType":"BILLBOARD","dimension":{"width":1280}}})': { url: pic('#3a2a5a', 1280, 720) },
      'titleLogo({"params":{"artworkType":"LOGO_BRANDED_HORIZONTAL"}})': { url: logo('SAMPLE') } };
    g['PinotStandardBillboardEntityTreatment:B1'] = { __typename: 'PinotStandardBillboardEntityTreatment', promotedEntity: { __ref: `Show:{"videoId":${BILL}}` }, contextualArtwork: { __ref: 'PinotContextualArtwork:B' },
      displayString: 'Sample billboard series', contextualSynopsis: { __typename: 'ContextualSynopsis', text: 'Sample synopsis: a family builds a television out of a very small computer.' } };
    g['PinotSingleItemSection:B'] = { __typename: 'PinotSingleItemSection', entity: { __ref: 'PinotStandardBillboardEntityTreatment:B1' } };
    edges.push({ __typename: 'PinotSectionEdge', node: { __ref: 'PinotSingleItemSection:B' } });
  }
  rows.forEach(([title, items], r) => {
    g[`PinotCarouselSection:${pageId}${r}`] = { __typename: 'PinotCarouselSection', displayString: title, entities: { __typename: 'PinotEntityConnection', edges: items.map(([id, name]) => addCard(g, id, name)) } };
    edges.push({ __typename: 'PinotSectionEdge', node: { __ref: `PinotCarouselSection:${pageId}${r}` } });
  });
  g[`PinotDefaultBrowsePage:${pageId}`] = { __typename: 'PinotDefaultBrowsePage', id: pageId, 'sections({"after":null,"first":5})': { __typename: 'PinotSectionConnection', edges, pageInfo: { __typename: 'PageInfo', endCursor: `${pageId}-cursor-1`, hasNextPage: true } } };
  return g;
}
const sampleRow = (base, r, title) => [title, Array.from({ length: 8 }, (_, i) => { const id = base + r * 100 + i; return [id, `Sample ${isShow(id) ? 'series' : 'film'} ${r}.${i}`]; })];
for (let i = 0; i < 8; i++) watched.add(SHOW + i);
const HOME = cache('home', [sampleRow(SHOW, 0, 'Continue Watching'), ...[1, 2, 3].map(r => sampleRow(SHOW, r, `Sample row ${r}`))], true);
// Netflix's categories: the id its own page asks with, the rows, and whether a billboard is on top. Any other id, such as the bare "83", gets no rows
const CATEGORY = { 'genre-83': ['shows', GENRE, true], 'genre-34399': ['movies', GENRE + 2000, true], myProfile: ['my list', GENRE + 4000, false] };

// Netflix's answers, in the shapes recorded on the real site
const rawCard = (id, name) => { names.set(id, name); return { __typename: 'PinotEntityEdge', node: { __typename: 'PinotStandardBoxshotEntityTreatment', displayString: name,
  unifiedEntity: { __typename: isShow(id) ? 'Show' : 'Movie', videoId: id, title: name }, contextualArtwork: { __typename: 'PinotContextualArtwork', artwork: image(id, 342, 192, name) } } }; };
const synopsis = text => ({ __typename: 'ContextualSynopsis', evidenceKey: 'k', text });
function entity(id) {
  const show = isShow(id), i = idx(id), e = {
    __typename: show ? 'Show' : 'Movie', unifiedEntityId: `Video:${id}`, videoId: id, isAvailable: true, isPlayable: id !== LOCKED, title: nameOf(id), latestYear: 2021,
    contentAdvisory: { __typename: 'ContentAdvisory', certificationValue: '13+', maturityLevel: 90 }, contextualSynopsis: synopsis(`Sample synopsis of ${nameOf(id)}.`),
    cast: { __typename: 'PersonConnection', edges: ['A', 'B', 'C'].map(n => ({ __typename: 'PersonEdge', node: { __typename: 'Person', name: `Sample actor ${n}`, personId: 1 } })), pageInfo: { hasNextPage: false } },
    genreTags: { __typename: 'GenreConnection', edges: [{ __typename: 'GenreEdge', node: { __typename: 'Genre', genreId: 1, name: 'Sample genre' } }] },
    similars: Array.from({ length: 6 }, (_, k) => ({ __typename: 'Movie', videoId: SIMILAR + k * 2 })),
    supplementalVideosList: { __typename: 'SupplementalsConnection', edges: [0, 1].map(k => ({ __typename: 'SupplementalEdge', node: { __typename: 'Supplemental', videoId: TRAILER + k } })) },
    boxart: image(id, 342, 192, nameOf(id)), boxartHighRes: image(id, 665, 375, nameOf(id)), storyArt: image(id, 1280, 720), titleLogoBranded: { __typename: 'Image', url: logo(nameOf(id).toUpperCase()), width: 900 },
  };
  if (!show) return Object.assign(e, { runtimeSec: 6720, displayRuntimeSec: 6720, bookmark: watched.has(id) ? { __typename: 'VideoBookmark', position: 2520 } : null });
  const [s, n, at] = id === BILL ? [1, 1, null] : [2, 3, 600];
  return Object.assign(e, { numSeasonsLabel: '2 Seasons', seasons: { __typename: 'SeasonsConnection', totalCount: 2 }, currentEpisode: { __typename: 'Episode', videoId: epId(i, s, n), number: n, title: `Sample episode ${s}.${n}`,
    runtimeSec: 2700, bookmark: at ? { __typename: 'VideoBookmark', position: at } : null, parentSeason: { __typename: 'Season', videoId: seasonId(i, s), number: s, title: `Season ${s}`, episodes: { totalCount: 6 } } } });
}
function answer(op, v) {
  if (op === 'DetailModal') return { unifiedEntities: [entity(+String(v.unifiedEntityId).replace('Video:', ''))] };
  if (op === 'PreviewModalEpisodeSelector') return { videos: [{ __typename: 'Show', videoId: v.showId, seasons: { __typename: 'SeasonsConnection',
    edges: [1, 2].slice(0, v.seasonCount).map(s => ({ __typename: 'SeasonEdge', cursor: 'c', node: { __typename: 'Season', videoId: seasonId(idx(v.showId), s), title: `Season ${s}`, hiddenEpisodeNumbers: false, episodes: { __typename: 'EpisodesConnection', totalCount: 6 } } })),
    pageInfo: { __typename: 'PageInfo', endCursor: 'c', hasNextPage: false } } }] };
  if (op === 'PreviewModalEpisodeSelectorSeasonEpisodes') {
    const i = Math.floor((v.seasonId - 50000000) / 10), s = v.seasonId % 10;
    return { videos: [{ __typename: 'Season', videoId: v.seasonId, number: s, title: `Season ${s}`, hideEpisodeNumbers: false, episodes: { __typename: 'EpisodesConnection', pageInfo: { endCursor: 'c', hasNextPage: false },
      edges: Array.from({ length: Math.min(6, v.count) }, (_, k) => ({ __typename: 'EpisodeEdge', cursor: 'c', node: { __typename: 'Episode', number: k + 1, videoId: epId(i, s, k + 1), title: `Sample episode ${s}.${k + 1}`,
        artwork: image(epId(i, s, k + 1), 342, 192, `${s}.${k + 1}`), displayRuntimeSec: 2700, runtimeSec: 2700, isPlayable: true, contextualSynopsis: synopsis(`Sample synopsis of episode ${s}.${k + 1}.`),
        bookmark: s === 1 ? { __typename: 'VideoBookmark', position: 2700 } : s === 2 && k === 2 ? { __typename: 'VideoBookmark', position: 600 } : null } })) },
      parentShow: { __typename: 'Show', videoId: SHOW + i, currentEpisode: { __typename: 'Episode', videoId: epId(i, 2, 3) } } }] };
  }
  if (op === 'VideoDetailsModalSimilars') return { entities: v.ids.map(x => ({ __typename: 'Movie', unifiedEntityId: `Video:${x}`, videoId: +x, boxart: image(+x, 342, 192, `Similar ${idx(+x)}`), title: `Sample similar ${idx(+x)}`,
    contextualSynopsis: synopsis('Sample synopsis.'), isAvailable: true, isPlayable: true, bookmark: null, latestYear: 2019, displayRuntimeSec: 5400 })), trackId: 1 };
  if (op === 'DetailModalTrailers') return { videos: v.videoIds.map(x => ({ __typename: 'Supplemental', videoId: x, boxartMerchStill: image(x, 342, 192, `Trailer ${idx(x)}`), title: `Sample trailer ${idx(x)}`, isPlayable: true, displayRuntimeSec: 120 })) };
  if (op === 'SearchPageQueryResults') {
    const n = Math.max(1, 8 - String(v.searchTerm).length * 2);
    return { page: { __typename: 'PinotDefaultQuerySearchPage', sections: { __typename: 'PinotSectionConnection', edges: [
      { __typename: 'PinotSectionEdge', node: { __typename: 'PinotListSection', displayString: 'Explore titles related to:', entities: { __typename: 'PinotEntityConnection', edges: [{ node: { __typename: 'PinotSearchSuggestionEntityTreatment', displayString: 'Sample suggestion' } }] } } },
      { __typename: 'PinotSectionEdge', node: { __typename: 'PinotListSection', displayString: 'Results', entities: { __typename: 'PinotEntityConnection', edges: Array.from({ length: n }, (_, k) => rawCard(FOUND + k, `Sample found ${v.searchTerm} ${k}`)) } } }] } } };
  }
  if (op === 'GetBrowsePage') {
    const [name, base, billboard] = CATEGORY[v.categoryId] ?? [], id = `page-${v.categoryId}`;
    if (!name) return { page: { __typename: 'PinotDefaultBrowsePage', id, sections: null } };
    names.set(base + 1, `Sample ${name} billboard`);
    return { page: { __typename: 'PinotDefaultBrowsePage', id, sections: { __typename: 'PinotSectionConnection', pageInfo: { __typename: 'PageInfo', endCursor: `${id}-cursor-1`, hasNextPage: true }, edges: [
      ...(billboard ? [{ __typename: 'PinotSectionEdge', node: { __typename: 'PinotSingleItemSection', entity: { __typename: 'PinotStandardBillboardEntityTreatment', displayString: `Sample ${name} billboard`,
        unifiedEntity: { __typename: 'Show', videoId: base + 1, title: `Sample ${name} billboard` }, contextualArtwork: { __typename: 'PinotContextualArtwork', artwork: image(base + 1, 1280, 720) }, contextualSynopsis: synopsis(`Sample synopsis of ${name}.`) } } }] : []),
      ...[1, 2, 3].map(r => ({ __typename: 'PinotSectionEdge', node: { __typename: 'PinotCarouselSection', displayString: `Sample ${name} row ${r}`,
        entities: { __typename: 'PinotEntityConnection', edges: Array.from({ length: 8 }, (_, i) => rawCard(base + r * 100 + i, `Sample ${name} ${r}.${i}`)) } } }))] } } };
  }
  if (op === 'FetchMoreSections') {
    const second = String(v.sectionsAfterCursor).endsWith('-cursor-2'), from = second ? 4 : 0;
    return { page: { __typename: 'PinotDefaultBrowsePage', id: v.pageId, sections: { __typename: 'PinotSectionConnection', pageInfo: { __typename: 'PageInfo', endCursor: `${v.pageId}-cursor-2`, hasNextPage: !second },
      edges: [0, 1, 2, 3].map(r => ({ __typename: 'PinotSectionEdge', node: { __typename: 'PinotCarouselSection', displayString: `Sample more row ${from + r}`,
        entities: { __typename: 'PinotEntityConnection', edges: Array.from({ length: 8 }, (_, i) => rawCard(MORE + (from + r) * 100 + i, `Sample more ${from + r}.${i}`)) } } })) } } };
  }
  return {};
}

// The page, with its small app
const context = (g, name) => JSON.stringify({ models: { ...(g ? { graphql: { data: g } } : {}), userInfo: { data: { name } } } }).replace(/[<>&]/g, c => '\\x' + c.charCodeAt(0).toString(16).padStart(2, '0'));
const GATE = `<div data-uia="profile-gate-screen">${['A', 'B', 'Kids'].map((n, i) => `<button data-uia="profile-selector+${n}"><img src="${pic(['#c33', '#36c', '#3a3'][i], 200, 200)}">Sample ${n}</button>`).join('')}</div>`;
// Netflix's own menu and the rows in its document, in Chinese: nothing may depend on their words. Its links are real links that its app follows itself.
const MENU = [['/browse', '首页'], ['/browse/genre/83', '节目'], ['/browse/genre/34399', '电影'], ['/latest', '最新热播'], ['/browse/my-list', '我的片单']];
const lolomo = (base, name, rows, cls = 'lolomoRow') => rows.map((n, r) => `<div class="${cls}"><h2 class="rowHeader">${r === 1 ? `<a class="rowTitle" href="/browse/x"><div class="row-header-title">${name} ${r}</div><div>查看全部</div></a>` : `<span class="rowTitle">${name} ${r}</span>`}</h2>`
  + Array.from({ length: n }, (_, i) => { const id = base + r * 100 + i; names.set(id, `${name} ${r}.${i}`); return `<a href="/watch/${id}?tctx=${r}%2C${i}" aria-label="${name} ${r}.${i}">${r === 2 ? '<svg class="rank"></svg>' : ''}<img class="boxart-image" src="${pic(color(id), 342, 192, `${r}.${i}`)}"></a>`; }).join('') + '</div>').join('');
const OWN_HOME = lolomo(LATEST + 50000, 'Own home row', [8, 8]), OWN_LATEST = (cls = 'lolomoRow') => lolomo(LATEST, 'Sample new row', [9, 8, 9, 8, 0], cls);      // the last one is the row Netflix has not loaded yet
const app = (gated, version = 'v-sample') => `<script>(() => {
const H = { 'content-type': 'application/json', 'x-netflix.context.app-version': '${version}', 'x-netflix.request.id': '${RID}', 'x-netflix.request.toplevel.uuid': 'sample-top', 'x-netflix.request.attempt': '1', 'x-netflix.request.originating.url': location.href };
const gql = (op, variables) => fetch('/graphql', { method: 'POST', credentials: 'include', headers: { ...H, 'x-netflix.context.operation-name': op }, body: JSON.stringify({ operationName: op, variables, extensions: { persistedQuery: { id: 'pq-' + op, version: 102 } } }) }).then(r => r.json());
const detail = id => gql('DetailModal', { opaqueImageFormat: 'jpg', hasPromoVideoOverride: true, promoVideoId: 1, unifiedEntityId: 'Video:' + id });
function browse() {
  document.body.insertAdjacentHTML('beforeend', '<div class="mainView"><nav>${MENU.map(([href, name]) => `<a href="${href}">${name}</a>`).join('')}</nav><button data-uia="billboard-more-info">More info</button><button data-uia="search-box-launcher">Search</button><div class="lolomo"></div><div style="height:6000px"></div></div>');
  // Its own router: the address changes without a load. A category asks GetBrowsePage with the prefixed id (Movies two other questions first),
  // New & Popular asks no question: after a moment its rows replace the ones that were in the document. window.__changed: Netflix renamed them.
  const rows = document.querySelector('.lolomo'), IDS = { '/browse/genre/83': 'genre-83', '/browse/genre/34399': 'genre-34399', '/browse/my-list': 'myProfile' };
  rows.innerHTML = ${JSON.stringify(OWN_HOME)};
  document.querySelectorAll('nav a').forEach(a => a.onclick = async e => {
    e.preventDefault(); const path = a.pathname; history.pushState({}, '', path); (window.__clicks ??= []).push(path);
    if (path === '/browse') rows.innerHTML = ${JSON.stringify(OWN_HOME)};
    else if (path === '/latest') setTimeout(() => { if (location.pathname === path) rows.innerHTML = window.__changed ? ${JSON.stringify(OWN_LATEST('row'))} : ${JSON.stringify(OWN_LATEST())}; }, 700);
    else { if (path.endsWith('34399')) { await gql('GetGenreSubgenres', { genreId: 34399 }); await gql('GetGenreUnifiedEntityId', { genreId: 34399 }); }
      gql('GetBrowsePage', { categoryId: IDS[path], pageSize: 40, options: { pageCapabilities: { sample: true } } }).catch(() => { }); }
  });
  document.querySelector('[data-uia=billboard-more-info]').onclick = () => {
    detail(${BILL}); gql('PreviewModalEpisodeSelector', { showId: ${BILL}, seasonCount: 2 });
    gql('PreviewModalEpisodeSelectorSeasonEpisodes', { seasonId: ${seasonId(9999, 1)}, count: 30, opaqueImageFormat: 'jpg' });
    gql('DetailModalTrailers', { videoIds: [${TRAILER}], opaqueImageFormat: 'jpg' }); gql('VideoDetailsModalSimilars', { ids: ['${SIMILAR}'], isKids: false });
    document.body.insertAdjacentHTML('beforeend', '<div id="modal"><button data-uia="previewModal-closebtn" onclick="this.parentNode.remove()">Close</button></div>');
  };
  document.querySelector('[data-uia=search-box-launcher]').onclick = () => {
    if (document.querySelector('[data-uia=search-box-input]')) return;
    const i = Object.assign(document.createElement('input'), { type: 'text' }); i.dataset.uia = 'search-box-input';
    i.oninput = () => { if (i.value) gql('SearchPageQueryResults', { searchTerm: i.value, pageSize: 48, options: { session: { id: 'sample-session' } } }); };
    document.body.append(i); i.focus();
  };
  let more = false;
  addEventListener('scroll', () => { if (!more && scrollY + innerHeight >= document.documentElement.scrollHeight - 300) { more = true; gql('FetchMoreSections', { pageId: 'home', sectionsAfterCursor: 'home-cursor-1', sectionCount: 4 }); } });
}
detail(${BILL});
if (${gated}) setTimeout(() => {
  document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(GATE)});
  document.querySelectorAll('[data-uia^="profile-selector"]').forEach(b => b.onclick = () => setTimeout(() => { document.querySelector('[data-uia=profile-gate-screen]').remove(); setTimeout(browse, 300); }, 300));
}, 600);
else setTimeout(browse, 300);
})();</script>`;
const page = (g, body = '') => `<!doctype html><html><head><script>netflix = window.netflix || {}; netflix.reactContext = ${context(g, 'Sample B')};</script></head><body><video src="" autoplay></video>${body}</body></html>`;
const PLAYER = `<!doctype html><html><body><video muted></video><button data-uia="player-skip-intro" onclick="__calls.push('skip'); this.remove()">跳过片头</button><script>
const calls = window.__calls = [], v = document.querySelector('video');
// What Netflix shows later: its Skip recap, and at the credits its Next episode
window.__recap = () => document.body.insertAdjacentHTML('beforeend', '<button data-uia="player-skip-recap" onclick="__calls.push(\\'recap\\'); this.remove()">跳过剧情回顾</button>');
window.__credits = () => document.body.insertAdjacentHTML('beforeend', '<button data-uia="next-episode-seamless-button" onclick="__calls.push(\\'next\\')">下一集</button>');
Object.defineProperty(v, 'videoWidth', { get: () => 1280 }); Object.defineProperty(v, 'videoHeight', { get: () => 720 });
// The tracks as Netflix's player gives them on the TV (2026-12-21): "Off" is the track for signs only (isForcedNarrative), named in the
// account's language, and English comes twice, plain and as closed captions. Chinese: the sound with audio description stands before the plain one,
// and Traditional and closed captions before plain Simplified, so the first track of a language is not the one a family wants
const track = (trackId, bcp47, displayName, more) => ({ trackId, bcp47, displayName, trackType: 'PRIMARY', ...more });
const sounds = [track('A:en', 'en', 'English', { isNative: true, channels: '5.1' }), track('A:en2', 'en', 'English', { isNative: true, channels: '2.0' }), track('A:de', 'de', 'Deutsch', { isNative: false, channels: '2.0' }),
  track('A:zh-ad', 'cmn', '普通话 - 音频描述', { trackType: 'ASSISTIVE', channels: '2.0' }), track('A:zh', 'cmn', '普通话', { channels: '2.0' })];
const texts = [['T:off', 'en', '关闭', true, 'SUBTITLES'], ['T:en', 'en', 'English', false, 'SUBTITLES'], ['T:en-cc', 'en', 'English', false, 'CLOSEDCAPTIONS'], ['T:de', 'de', 'Deutsch', false, 'SUBTITLES'],
  ['T:zh-hant', 'zh-Hant', '繁體中文', false, 'SUBTITLES'], ['T:zh-cc', 'zh-Hans', '简体中文', false, 'CLOSEDCAPTIONS'], ['T:zh', 'zh-Hans', '简体中文', false, 'SUBTITLES']]
  .map(([id, code, name, isForcedNarrative, rawTrackType]) => track(id, code, name, { isNoneTrack: false, isForcedNarrative, rawTrackType, isImageBased: false }));
let t = 120000, paused = false, text = texts[0], audio = sounds[0], rate = 1;
const sound = window.__sound = { muted: true, volume: .4 };            // Netflix remembered a silent player
const set = (list, x, then) => list.includes(x) ? Promise.resolve(then()) : Promise.reject(Error('Invalid track'));      // only a track of its own list
const p = { getMuted: () => sound.muted, setMuted: m => { sound.muted = m; }, getVolume: () => sound.volume, setVolume: n => { sound.volume = n; }, getCurrentTime: () => t, getDuration: () => 2700000, isPaused: () => paused, play: () => { paused = false; calls.push('play'); }, pause: () => { paused = true; calls.push('pause'); }, seek: ms => { t = ms; calls.push('seek ' + ms); },
  getPlaybackRate: () => rate, setPlaybackRate: r => { rate = r; calls.push('speed ' + r); },
  getAudioTrackList: () => sounds, getAudioTrack: () => audio, setAudioTrack: a => set(sounds, a, () => { audio = a; calls.push('audio ' + a.trackId); }),
  getTimedTextTrackList: () => texts, getTimedTextTrack: () => text, setTimedTextTrack: x => set(texts, x, () => { text = x; calls.push('text ' + x.trackId); }) };
window.netflix = { appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: { getAllPlayerSessionIds: () => ['watch-1', 'preview-2'], getVideoPlayerBySessionId: id => id === 'watch-1' ? p : {} } }) } } } };
</script></body></html>`;

let gated = true, loads = 0, version = 'v-sample', drop = false;      // drop: the next GetBrowsePage gets an error of the proxy, not Netflix's answer
const asked = [], fetched = [];                       // every question: its name, variables, and whether the page's own app asked it. Every page asked for as HTML
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/graphql') {
    let body = ''; q.on('data', c => body += c);
    return q.on('end', () => {
      const b = JSON.parse(body), op = b.operationName, ok = b.extensions?.persistedQuery?.id === 'pq-' + op && q.headers['x-netflix.context.operation-name'] === op;
      asked.push({ op, vars: b.variables, own: q.headers['x-netflix.request.id'] === RID, version: q.headers['x-netflix.context.app-version'] });
      if (op === 'GetBrowsePage' && drop) { drop = false; r.statusCode = 502; return r.end('Bad gateway'); }
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify(!ok ? { errors: [{ message: 'PersistedQueryNotFound' }] } : { data: answer(op, b.variables), ...(op === 'GetBrowsePage' && !CATEGORY[b.variables.categoryId] ? { errors: [{ message: 'java.lang.NullPointerException' }] } : {}) }));
    });
  }
  r.setHeader('content-type', 'text/html; charset=utf-8');
  if (q.headers['sec-fetch-dest'] !== 'document' && u.pathname !== '/favicon.ico') fetched.push(u.pathname);          // not where the browser went, and not the one it asks for itself
  if (u.pathname === '/browse' && u.searchParams.has('empty')) return r.end(page({ ROOT_QUERY: { __typename: 'Query' } }, '<div class="mainView"></div>'));      // Netflix changed: no rows in its page
  if (u.pathname === '/browse') { loads++; r.end(page(HOME, app(gated, version))); gated = false; return; }
  if (u.pathname.startsWith('/watch/')) return r.end(PLAYER);
  r.end(page(null));                                  // any other page of Netflix's: its models have no graphql part, only the page the browser went to has
}).listen(8766);
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9378', `--user-data-dir=${DIR}`, '--window-size=1920,1080', '--no-first-run', '--password-store=basic', 'about:blank'], { stdio: 'ignore' });
let ws, n = 0; const w = new Map();
const cmd = (method, params = {}) => new Promise(r => { w.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const js = async x => (await cmd('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value;
const CODES = { Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
const key = async (k, times = 1) => { for (let i = 0; i < times; i++) { for (const type of ['rawKeyDown', 'keyUp']) await cmd('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: CODES[k], ...(k === 'Enter' && type === 'rawKeyDown' ? { text: '\r' } : {}) }); await sleep(.25); } };
const shot = async name => { if (!prefix) return; const { data } = await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(`${prefix}-${name}.jpg`, Buffer.from(data, 'base64')); };
const state = async () => JSON.parse(await js(`JSON.stringify({ path: location.pathname, on: document.documentElement.hasAttribute('homecore'), page: window.__homecoreNetflix?.page,
  focus: document.querySelector('#homecore .on, #homecore-player .on')?.textContent?.trim().slice(0, 60), rows: document.querySelectorAll('#browse .lanes section').length,
  still: [...document.querySelectorAll('video')].every(v => v.paused && !v.muted) })`));
const texts = sel => js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map(e => e.textContent.trim())`);
const navigate = async (url, wait = 2.5) => { await cmd('Page.navigate', { url }); await sleep(wait); };
const results = [];
const check = (what, ok, got) => { results.push(!!ok); console.log(ok ? 'PASS' : 'FAIL', what, ok ? '' : JSON.stringify(got)); };
try {
  for (let i = 0; i < 30 && !ws; i++) { try { const t = (await (await fetch('http://127.0.0.1:9378/json/list')).json()).find(t => t.type === 'page'); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); } catch { ws = undefined; await sleep(.5); } }
  ws.onmessage = e => { const m = JSON.parse(e.data); w.get(m.id)?.(m.result ?? m); };
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  const css = ['music.css', 'appletv.css', 'netflix.css', 'player.css'].map(f => fs.readFileSync(EXT + f, 'utf8')).join('\n');
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const go = () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.documentElement.append(s); ${fs.readFileSync(EXT + 'netflix.js', 'utf8')} }; document.documentElement ? go() : new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); go(); } }).observe(document, { childList: true }); })();` });

  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    for (const n of ['watch', 'pin', 'sleep', 'health', 'home']) addEventListener('homecore-' + n, e => sessionStorage.testTold = JSON.stringify([...JSON.parse(sessionStorage.testTold || '[]'), [n, e.detail ? JSON.parse(e.detail) : null]]));
    const p = sessionStorage.testPrefs;
    if (p) setTimeout(() => { document.documentElement.dataset.homecorePrefs = p; dispatchEvent(new CustomEvent('homecore-prefs', { detail: p })); }, 50);
  })();` });
  const told = async name => JSON.parse(await js('sessionStorage.testTold || "[]"')).filter(t => t[0] === name).map(t => t[1]), forget = () => js('sessionStorage.removeItem("testTold")');
  const send = (name, detail) => js(`dispatchEvent(new CustomEvent('homecore-${name}', { detail: ${JSON.stringify(JSON.stringify(detail))} }))`);
  const choose = async prefs => { await js(`sessionStorage.testPrefs = ${JSON.stringify(JSON.stringify(prefs))}`); await send('prefs', prefs); };      // now, and at the next start of a page
  const FINE = { app: 'Netflix', ok: true, signed_in: true, reason: '' };

  // A start: the rows are in the page, but Netflix shows who is watching first
  await navigate('http://127.0.0.1:8766/browse');
  let s = await state(); await shot('gate');
  check('a start shows who is watching, though the rows are already in the page', s.on && s.page === 'gate' && (await texts('#gate button')).length === 3, s);
  check('the profile of the page is chosen first', s.focus === 'Sample B', s);
  check('HomeCore hears that the first page is drawn and somebody is signed in', JSON.stringify(await told('health')) === JSON.stringify([FINE]), await told('health'));
  await key('ArrowLeft'); await key('ArrowRight'); await key('Enter'); await sleep(2); s = await state(); await shot('home');
  check('choosing it opens Home in the same page, without a new load', s.page === 'home' && loads === 1 && s.rows === 4, { s, loads });
  check('Home has Netflix\'s billboard with Play and More info', s.focus === 'Play' && (await texts('.hero .buttons button')).join('|') === 'Play|More info'
    && await js(`document.querySelector('.hero img').getAttribute('src').startsWith('data:') && document.querySelector('.hero .text').textContent.startsWith('Sample synopsis')`), s);
  await js(`document.querySelector('video').play().catch(() => 0)`); await sleep(.1);                      // Netflix starts its trailer again
  check("Netflix's trailer is stopped the moment it starts, and its sound is left alone", (await state()).still, s);
  check('and hears it once', (await told('health')).length === 1, await told('health'));
  await key('ArrowDown'); s = await state();
  check('down goes to the first row, a film half watched says what is left', /^Sample film 0\.0/.test(s.focus) && /1 h 10 min left/.test(s.focus), s);
  await key('ArrowRight'); await key('ArrowDown'); s = await state();
  check('down goes to the next row, its first card', /^Sample film 1\.0/.test(s.focus), s);
  await key('ArrowUp', 2); s = await state();
  check('up from the rows is the billboard', s.focus === 'Play', s);
  await key('ArrowUp'); s = await state();
  check('up from the billboard is the tabs', s.focus === 'Home' && (await texts('#homecore nav button')).join('|') === 'Search|Home|Shows|Movies|New & Popular|My List|Sample B', { s, tabs: await texts('#homecore nav button') });

  // A series: Netflix's page learns the questions about it when its billboard's More info is pressed behind our screen
  await key('ArrowDown', 2); await key('Enter'); await sleep(4); s = await state(); await shot('series');
  const buttons = (await texts('.top .buttons button')).join('|'), note = await js(`document.querySelector('.top .note').textContent`);
  check('a series opens its page: Resume its episode, Restart, Trailer', s.page === 'title' && buttons === 'Resume S2:E3|Restart|Trailer' && /S2:E3 · Sample episode 2\.3 · 35 min left/.test(note), { s, buttons, note });
  check('its facts: year, age, seasons, genre and cast', /2021 · 13\+ · 2 Seasons · Sample genre/.test(await js(`document.querySelector('.top .meta').textContent`)) && /Cast: Sample actor A/.test(await js(`document.querySelector('.top .cast').textContent`)), await texts('.top p'));
  const pills = await texts('.lanes .pills button'), sel = await texts('.lanes .pills .sel'), eps = await texts('.lanes .episodes button b');
  check('season pills, the season of the episode chosen, its episodes', pills.join('|') === 'Season 1|Season 2' && sel[0] === 'Season 2' && eps.length === 6 && eps[0] === 'Sample episode 2.1', { pills, sel, eps });
  const heads = await texts('#product .lanes h2');
  check('More Like This and Trailers & More', heads.includes('More Like This') && heads.includes('Trailers & More') && (await texts('#product .lanes section:not(.pills):not(.episodes) button')).length === 8, heads);
  check("the questions were asked again with this title's own variables", asked.some(a => !a.own && a.op === 'VideoDetailsModalSimilars' && a.vars.ids.length === 6) && asked.some(a => !a.own && a.op === 'PreviewModalEpisodeSelectorSeasonEpisodes' && a.vars.seasonId === seasonId(1, 2)), asked.filter(a => !a.own).map(a => a.op));
  await key('Escape'); s = await state();
  check('Back returns to the rows, same card', s.page === 'home' && /^Sample series 0\.1/.test(s.focus), s);
  await key('ArrowLeft'); await key('Enter'); await sleep(1.5); await shot('film');
  const film = (await texts('.top .buttons button')).join('|'), filmNote = await js(`document.querySelector('.top .note').textContent`);
  check('a film half watched: Resume, Restart, 1 h 10 min left', film === 'Resume|Restart|Trailer' && filmNote === '1 h 10 min left', { film, filmNote });
  await key('Escape'); await key('ArrowRight'); await key('Enter'); await sleep(1.5);
  await key('ArrowDown'); await key('ArrowLeft'); await sleep(1); s = await state();
  check('left on the seasons shows the episodes of season 1', s.focus === 'Season 1' && (await texts('.lanes .episodes button b'))[0] === 'Sample episode 1.1', { s, eps: await texts('.lanes .episodes button b') });
  await key('ArrowDown'); await key('Enter'); await sleep(2); s = await state();
  check("OK on an episode plays it in Netflix's player", s.path === `/watch/${epId(1, 1, 1)}` && s.page === 'player', s);

  // The player
  const URL1 = `https://www.netflix.com/title/${SHOW + 1}`, WIDE1 = pic(color(SHOW + 1), 1280, 720), calls = () => js('__calls.join()');
  const prefs = more => ({ audio: '', subtitles: '', skip_intro: false, sounds: true, shelf: [], over: false, ...more });
  await sleep(1.2);
  check('a film that Netflix starts silent gets its full sound', await js(`__sound.muted === false && __sound.volume === 1 && !document.querySelector('video').muted && document.querySelector('video').volume === 1`), await js('JSON.stringify(__sound)'));
  await key('Enter'); await key('Enter'); await key('ArrowRight'); await key('ArrowLeft'); await sleep(.4);
  check("OK presses Netflix's Skip intro in any language, then pauses; right and left jump 10 s", (await calls()) === 'skip,pause,seek 130000,seek 120000', await js('__calls'));
  const time = () => js(`document.querySelector('#homecore-player .time').textContent`);
  check('the time line with the received resolution', await time() === '2:00 of 45:00, paused · 720p' && await js(`document.querySelector('#homecore-player h1').textContent`) === 'Sample series 0.1', await time());
  await sleep(1); let heard = await told('watch');
  check('HomeCore hears the pause once: the series, the episode in words, a wide picture, the address of the series, seconds', heard.length === 1 && JSON.stringify({ ...heard[0], position_s: 0 })
    === JSON.stringify({ app: 'Netflix', title: 'Sample series 0.1', detail: 'Season 1, episode 1', picture: WIDE1, url: URL1, position_s: 0, duration_s: 2700, playing: false }) && [120, 130].includes(heard[0].position_s), heard);
  await key('ArrowUp'); await sleep(.3); await shot('player');
  const bar = () => js(`[...document.querySelectorAll('#homecore-player .controls button')].map(b => b.textContent + (b.className ? '*' : '')).join()`);
  const list = () => js(`[...document.querySelectorAll('#homecore-player .choices button')].map(b => b.textContent + (b.classList.contains('sel') ? '✓' : '')).join()`);
  check('up: the bar, Play first while paused, More last', await bar() === 'Play*,Back 10 s,Forward 10 s,Start over,Next episode,Episodes,Audio,Subtitles,More', await bar());
  await key('Enter'); await sleep(.4);
  check('Play in the bar: it plays, the button says Pause', (await js('__calls.at(-1)')) === 'play' && (await bar()).startsWith('Pause*') && await time() === '2:00 of 45:00 · 720p', { bar: await bar(), time: await time() });
  await key('ArrowRight'); await key('Enter'); await key('ArrowRight'); await key('Enter');
  check('Back 10 s and Forward 10 s in the bar', (await js('__calls.slice(-2).join()')) === 'seek 110000,seek 120000', await js('__calls'));
  await key('ArrowRight'); await key('Enter');
  check('Start over: from the beginning', (await js('__calls.at(-1)')) === 'seek 0' && (await time()).startsWith('0:00 of 45:00') && (await bar()).includes('Start over*'), { calls: await js('__calls'), time: await time() });
  await js(`document.documentElement.append(Object.assign(document.createElement('style'), { id: 'wide', textContent: '#homecore-player .controls button { margin-right: 14vw }' }))`);   // a row wider than the screen
  await key('ArrowRight', 5); await sleep(.3);
  const fits = await js(`(() => { const c = document.querySelector('#homecore-player .controls'), on = c.querySelector('.on'), b = on.getBoundingClientRect(); return c.scrollWidth <= c.clientWidth ? 'the row is not wider than the screen'
    : b.right <= innerWidth * (1 - 96 / 1920) + 1 && b.left >= 0 ? on.textContent : 'outside ' + Math.round(b.left) + '-' + Math.round(b.right) + ' of ' + innerWidth; })()`);
  check('a row wider than the screen moves: the last button stays inside the safe area', fits === 'More', fits);
  await js(`document.getElementById('wide').remove()`);
  await key('Enter'); await shot('more-list');
  check('More opens a list: Speed, Sleep timer, Put on the shelf', await list() === 'Speed,Sleep timer,Put on the shelf', await list());
  await key('Enter');
  const rates = await list(); await key('ArrowDown'); await key('Enter'); await sleep(.3); await key('Enter'); await key('Enter');
  check("Speed: 0.75×, Normal, 1.25×, 1.5×, and Netflix's player runs the film at the one chosen", rates === '0.75×,Normal✓,1.25×,1.5×' && (await js('__calls.at(-1)')) === 'speed 1.25' && await list() === '0.75×,Normal,1.25×✓,1.5×', { rates, calls: await js('__calls'), list: await list() });
  await key('ArrowUp'); await key('Enter'); await sleep(.3);
  check('Normal again', (await js('__calls.at(-1)')) === 'speed 1' && await list() === '', await js('__calls'));
  await key('ArrowLeft'); await key('Enter'); await shot('subtitles');
  check("Subtitles: Off first and ticked, though Netflix calls it 关闭; then Netflix's tracks, closed captions named", await list() === 'Off✓,English,English [CC],Deutsch,繁體中文,简体中文 [CC],简体中文', await list());
  await key('ArrowDown'); await key('Enter'); await sleep(.3);
  const chosen = await js('__calls.at(-1)'), closed = await list(); await key('Enter');
  check('a track switches the subtitles on, the list closes', chosen === 'text T:en' && closed === '' && await list() === 'Off,English✓,English [CC],Deutsch,繁體中文,简体中文 [CC],简体中文', { chosen, closed, list: await list() });
  await key('ArrowUp'); await key('Enter'); await sleep(.3);
  check("Off switches them off: Netflix's own track for it", (await js('__calls.at(-1)')) === 'text T:off' && await bar() === 'Pause,Back 10 s,Forward 10 s,Start over,Next episode,Episodes,Audio,Subtitles*,More', { calls: await js('__calls'), bar: await bar() });
  await key('ArrowLeft'); await key('Enter');
  const sound = await list(); await key('ArrowDown'); await key('Enter'); await sleep(.3);
  check('Audio: a list, the one in use ticked, the arrows choose', sound === 'English✓,Deutsch,普通话 - 音频描述,普通话' && (await js('__calls.at(-1)')) === 'audio A:de' && await list() === '', { sound, calls: await js('__calls') });

  // More: the sleep timer and the shelf
  await key('ArrowRight', 2); await key('Enter'); await key('ArrowDown'); await key('Enter'); await shot('sleep');
  const naps = await list(); await key('Escape'); const up = await list(); await key('Escape');
  check('Sleep timer: Off, When this ends, and the minutes. Back steps out one list at a time', naps === 'Off,When this ends,15 minutes,30 minutes,45 minutes,60 minutes,90 minutes' && up === 'Speed,Sleep timer,Put on the shelf' && await list() === '' && (await bar()).endsWith('More*'), { naps, up, list: await list(), bar: await bar() });
  await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('ArrowDown', 3); await key('Enter'); await key('Enter'); await key('ArrowDown'); await key('Enter');
  const ticked = await list(); await key('ArrowUp', 3); await key('Enter');
  check('30 minutes goes to HomeCore and is ticked, Off goes there as 0', ticked === 'Off,When this ends,15 minutes,30 minutes✓,45 minutes,60 minutes,90 minutes' && JSON.stringify(await told('sleep')) === '[{"minutes":30},{"minutes":0}]', { ticked, sleep: await told('sleep') });
  await key('Enter'); await key('ArrowDown', 2); await key('Enter'); await sleep(4.6);
  let pins = await told('pin');
  check('Put on the shelf tells HomeCore the title, its picture and its address', JSON.stringify(pins) === JSON.stringify([{ app: 'Netflix', title: 'Sample series 0.1', picture: WIDE1, url: URL1 }]), pins);
  check('if HomeCore does not take it, the time line says so', await time() === 'The shelf did not take it. It may be full', await time());
  await key('Enter'); await key('ArrowDown', 2); await key('Enter'); await choose(prefs({ shelf: [URL1] })); await sleep(.6);
  const said = await time(); await key('Enter'); const named = await list(); await key('Escape');
  check('when HomeCore has it, the time line says that it is on the shelf, and the line is then Take off the shelf', said === 'It is on the shelf now' && named === 'Speed,Sleep timer,Take off the shelf' && (await told('pin')).length === 2, { said, named });
  for (let i = 0; i < 34 && !(await told('watch')).some(w => w.playing); i++) await sleep(.5);
  heard = (await told('watch')).filter(w => w.playing);
  check('while it plays HomeCore hears it every 15 s', heard.length >= 1 && JSON.stringify({ ...heard[0], position_s: 0 }) === JSON.stringify({ app: 'Netflix', title: 'Sample series 0.1', detail: 'Season 1, episode 1', picture: WIDE1, url: URL1, position_s: 0, duration_s: 2700, playing: true }), heard);
  await key('ArrowUp'); await key('ArrowRight', 8); await key('Enter'); await key('ArrowDown'); await key('Enter'); await key('ArrowDown'); await key('Enter'); await sleep(1.2);
  const waiting = (await told('sleep')).length; await js('__credits()'); await sleep(1.5); s = await state();
  check("When this ends: nothing goes to HomeCore until Netflix offers the next episode, then the film stops, the next one is not started, and HomeCore gets 1 minute", waiting === 2 && JSON.stringify((await told('sleep')).at(-1)) === '{"minutes":1}'
    && (await told('sleep')).length === 3 && (await js('__calls.at(-1)')) === 'pause' && !(await calls()).includes('next') && s.path === `/watch/${epId(1, 1, 1)}`, { waiting, sleep: await told('sleep'), calls: await js('__calls'), s });
  await key('ArrowLeft', 3); await key('Enter'); await shot('episodes'); s = await state();
  check('Episodes shows the season, the one playing chosen', (await texts('#homecore-player .strip button')).length === 6 && /^S1:E1/.test(s.focus), s);

  // The family's choices come at the start of every page: the next episode is opened with Chinese sound, Chinese subtitles and Skip intros
  await js(`sessionStorage.testPrefs = ${JSON.stringify(JSON.stringify(prefs({ audio: 'zh', subtitles: 'zh', skip_intro: true, shelf: [URL1] })))}`);
  await key('ArrowRight'); await key('Enter'); await sleep(2.5); s = await state();
  check('OK on another episode plays it', s.path === `/watch/${epId(1, 1, 2)}`, s);
  let did = (await calls()).split(',');
  check("when it starts, the sound and the subtitles of the family's language are chosen by Netflix's language codes: the plain tracks, not audio description, closed captions or Traditional", did.filter(c => c !== 'skip').sort().join() === 'audio A:zh,text T:zh', did);
  check("Skip intros presses Netflix's Skip intro by itself", did.includes('skip'), did);
  await js('__recap(); __credits()'); await sleep(1.5); did = (await calls()).split(',');
  check('and its Skip recap as soon as it shows, never Next episode', did.includes('recap') && !did.includes('next') && (await state()).path === `/watch/${epId(1, 1, 2)}`, did);
  await choose(prefs({ audio: 'zh', subtitles: 'off', skip_intro: true, shelf: [URL1] })); await sleep(.8);
  check("other choices are followed at once: subtitles off is Netflix's own track for it", (await js('__calls.at(-1)')) === 'text T:off', await js('__calls'));
  await key('ArrowUp'); await key('ArrowRight', 6); await key('Enter'); await key('ArrowUp', 2); await key('Enter'); await sleep(.3);
  const own_ = await js('__calls.at(-1)'); await send('prefs', prefs({ audio: 'zh', subtitles: 'off', skip_intro: true, shelf: [] })); await sleep(.8);
  check("a choice in the bar stays: the family's choices are not applied again", own_ === 'audio A:de' && (await js('__calls.at(-1)')) === 'audio A:de', await js('__calls'));
  await key('ArrowLeft'); await key('Enter'); await key('ArrowRight'); await key('Enter'); await sleep(2.5); s = await state(); did = (await calls()).split(',');
  check('nor at the next episode of the same series: once per title', s.path === `/watch/${epId(1, 1, 3)}` && did.join() === 'skip', { s, did });
  await choose(prefs());
  await key('Escape'); await sleep(4); s = await state();
  check('Back from the player returns to the page of the series', s.path === '/browse' && s.page === 'title' && (await js(`document.querySelector('#product h1').textContent`)) === 'Sample series 0.1', s);
  await key('Escape'); s = await state();
  check('Back from there is Home', s.page === 'home', s);

  // Search: the first time Netflix's own search box is used behind our screen, then the question is asked again with other letters
  await key('ArrowUp'); await key('ArrowLeft'); await sleep(.8);
  check("before any letter the search shows a row of Netflix's that nobody has begun, found without its words", (await texts('#found h2')).join() === 'Sample row 1' && (await texts('#found button')).length === 8, await texts('#found h2'));
  await key('ArrowDown'); await key('Enter'); await sleep(3); s = await state(); await shot('search');
  const found = (await texts('#found button:not(.words)')).length;
  check('search: one letter finds titles', s.page === 'search' && found === 6, { s, found });
  await key('ArrowRight'); await key('Enter'); await sleep(1.5);
  check('more letters ask again', (await texts('#found button:not(.words)')).length === 4 && asked.some(a => !a.own && a.op === 'SearchPageQueryResults' && a.vars.searchTerm === 'Ab'), await texts('#found button'));

  // More rows, the way Netflix's page loads them when it scrolls; then asked again for the next ones
  await key('ArrowUp'); await key('ArrowRight'); await sleep(.8); await key('ArrowDown'); await key('ArrowDown', 2); await sleep(3); s = await state();
  check('moving down loads more rows from Netflix', s.rows === 8, s);
  await key('ArrowDown', 4); await sleep(2); s = await state(); await shot('more');
  check('and more again', s.rows === 12 && /^Sample more 1\.0/.test(s.focus) && asked.some(a => !a.own && a.op === 'FetchMoreSections' && a.vars.sectionsAfterCursor === 'home-cursor-2'), s);
  // The other tabs. Netflix's page asks for a category only when its own link is clicked, so the first one is learnt by a click on it
  const own = () => js('JSON.stringify(window.__clicks ?? [])').then(JSON.parse), pages = () => asked.filter(a => a.op === 'GetBrowsePage');
  const rowNames = () => texts('#browse .lanes h2'), words = () => js(`document.querySelector('#browse .message')?.textContent ?? ''`);
  await key('ArrowUp', 7); await key('ArrowRight'); await sleep(2.5); s = await state(); await shot('shows');
  check("Shows: Netflix's own link is clicked once, its page asks with genre-83, and its answer is the tab: billboard and rows", s.page === 'tab' && s.rows === 3 && (await rowNames())[0] === 'Sample shows row 1'
    && (await js(`document.querySelector('.hero h1').textContent`)) === 'Sample shows billboard' && pages().length === 1 && pages()[0].own && pages()[0].vars.categoryId === 'genre-83', { s, heads: await rowNames(), pages: pages() });
  check("our screen stays, and Netflix's page is back on its Home", s.on && s.path === '/browse' && (await own()).join() === '/browse/genre/83,/browse', { s, own: await own() });
  await key('ArrowRight'); await sleep(1.5); s = await state();
  let ours = pages().filter(a => !a.own);
  check('Movies: the question is known now and asked again with genre-34399, the other variables as Netflix sent them, no click', s.rows === 3 && (await rowNames())[0] === 'Sample movies row 1' && ours.length === 1
    && ours[0].vars.categoryId === 'genre-34399' && ours[0].vars.pageSize === 40 && ours[0].vars.options?.pageCapabilities && (await own()).length === 2, { s, heads: await rowNames(), ours });
  const before = asked.length;
  await key('ArrowRight'); await sleep(4); s = await state(); await shot('latest');
  const cards = await js(`[...document.querySelectorAll('#browse .lanes section')].map(x => x.querySelectorAll('button').length).join()`);
  check("New & Popular: the rows of Netflix's own document after a click on its link, not those of its Home, and no question", (await rowNames()).join('|') === [0, 1, 2, 3].map(r => `Sample new row ${r}`).join('|') && cards === '9,8,9,8'
    && asked.length === before && (await own()).slice(2).join() === '/latest,/browse' && s.path === '/browse', { heads: await rowNames(), cards, own: await own(), s });
  await key('ArrowDown'); s = await state();
  check('its cards have the title and the picture', s.focus === 'Sample new row 0.0' && await js(`document.querySelector('#browse .on img').getAttribute('src').startsWith('data:image')`), s);
  await key('Enter'); await sleep(1.5); s = await state();
  check('OK opens the page of the title, which asks Netflix for the rest by its id', s.page === 'title' && (await texts('.top .buttons button')).join('|') === 'Play|Trailer' && /2021 · 13\+/.test(await js(`document.querySelector('.top .meta').textContent`))
    && asked.some(a => !a.own && a.op === 'DetailModal' && a.vars.unifiedEntityId === `Video:${LATEST}`), { s, buttons: await texts('.top .buttons button') });
  await key('Escape'); await key('ArrowUp'); await key('ArrowRight'); await sleep(1.5); s = await state();
  ours = pages().filter(a => !a.own);
  check('My List: asked with myProfile', s.page === 'tab' && s.rows === 3 && (await rowNames())[0] === 'Sample my list row 1' && ours.at(-1).vars.categoryId === 'myProfile', { s, heads: await rowNames(), ours });
  await key('ArrowLeft', 3); await sleep(.8); await key('ArrowDown', 3); await sleep(2); s = await state();
  check('a category loads more rows like Home', s.rows === 7 && asked.some(a => !a.own && a.op === 'FetchMoreSections' && a.vars.pageId === 'page-genre-83' && a.vars.sectionsAfterCursor === 'page-genre-83-cursor-1'), s);
  check('no category is asked by its bare number', pages().every(a => CATEGORY[a.vars.categoryId]), pages());

  const status = JSON.parse(await js('JSON.stringify(window.__homecoreNetflix)'));
  check('a status for the test on the Pi: questions known, no problem', ['DetailModal', 'DetailModalTrailers', 'FetchMoreSections', 'GetBrowsePage', 'PreviewModalEpisodeSelector', 'PreviewModalEpisodeSelectorSeasonEpisodes', 'SearchPageQueryResults', 'VideoDetailsModalSimilars'].every(o => status.templates.includes(o)) && !status.lastError, status);
  await navigate('http://127.0.0.1:8766/browse', 1);
  const kept = await js(`localStorage.homecoreNetflixOps`);
  check('the questions are kept for the next start, without cookies', JSON.parse(await js('JSON.stringify(window.__homecoreNetflix.templates)')).includes('SearchPageQueryResults') && !/cookie/i.test(kept), kept?.length);

  // A new Netflix version: its questions are forgotten, and the tabs learn them again from Netflix's own links
  version = 'v-sample-2'; await navigate('http://127.0.0.1:8766/browse', 4);
  const known = JSON.parse(await js('JSON.stringify(window.__homecoreNetflix.templates)'));
  check('a new Netflix version: the old questions are forgotten', known.includes('DetailModal') && !known.includes('GetBrowsePage') && !known.includes('SearchPageQueryResults'), known);
  await js('window.__changed = true'); await key('ArrowUp'); await key('ArrowRight', 3); await sleep(14.5); s = await state(); await shot('changed');
  check('New & Popular without the rows HomeCore knows: the screen says that Netflix changed the page, not "press OK"', await words() === 'Netflix changed this page. HomeCore cannot show it now.' && s.path === '/browse', { words: await words(), s });
  await js('window.__changed = false'); await key('Enter'); await sleep(4); s = await state();
  check('OK there still tries again', s.rows === 4, s);
  drop = true; await key('ArrowUp'); await key('ArrowLeft', 2); await sleep(10); s = await state();
  check("Shows when Netflix's page gets no answer: nothing here, press OK", await words() === 'Netflix sent nothing here. Press OK to try again.' && s.path === '/browse' && !(await js('window.__homecoreNetflix.templates.includes("GetBrowsePage")')), { words: await words(), s });
  await key('Enter'); await sleep(2.5); s = await state();
  const v2 = pages().filter(a => a.version === 'v-sample-2');
  check("OK really tries again: Netflix's own link is clicked again, and the tab comes", s.rows === 3 && (await rowNames())[0] === 'Sample shows row 1' && v2.length === 2 && v2.every(a => a.own && a.vars.categoryId === 'genre-83')
    && (await own()).join() === '/latest,/browse,/latest,/browse,/browse/genre/83,/browse,/browse/genre/83,/browse', { s, v2, own: await own() });
  await key('ArrowUp'); await key('ArrowRight'); await sleep(1.5); s = await state();
  check('Movies after it: asked with the question of the new version', (await rowNames())[0] === 'Sample movies row 1' && pages().at(-1).own === false && pages().at(-1).version === 'v-sample-2' && pages().at(-1).vars.categoryId === 'genre-34399', { s, last: pages().at(-1) });

  // From HomeCore: words for the search, in the address or from a phone
  const typed = () => js(`document.querySelector('#field b')?.textContent`), tiles = async () => (await texts('#found button:not(.words)')).length;
  await navigate('about:blank', .3);                 // HomeCore opens Netflix from its own page: a new load, not only another # on the same page
  await navigate('http://127.0.0.1:8766/browse#homecore-search=' + encodeURIComponent('cars two'), 4.5); s = await state();
  check('#homecore-search in the address opens the search with these words, and what Netflix finds has the focus', s.page === 'search' && await typed() === 'cars two' && /^Sample found cars two 0/.test(s.focus)
    && asked.some(a => a.op === 'SearchPageQueryResults' && a.vars.searchTerm === 'cars two'), { s, typed: await typed() });
  await key('Escape'); await key('ArrowRight'); await sleep(.8); await key('ArrowDown'); const from = (await state()).page;
  await send('typed', { text: 'ab', enter: true }); await sleep(2); s = await state();
  check('words from a phone do the same from any page', from === 'home' && s.page === 'search' && await typed() === 'ab' && await tiles() === 4 && /^Sample found ab 0/.test(s.focus), { from, s, typed: await typed() });

  // From HomeCore: a title to go on with. Netflix is asked what it is, then its player opens at once
  names.set(LOCKED, 'Sample locked film'); await forget(); let opened = loads, at = asked.length;
  await navigate(`http://127.0.0.1:8766/title/${SHOW + 1}#homecore-watch`, 3.5); s = await state();
  check('#homecore-watch on the address of a series plays the episode to go on with at once: no key, no page of Netflix loaded in between', s.path === `/watch/${epId(1, 2, 3)}` && s.page === 'player' && loads === opened
    && asked.slice(at).some(a => !a.own && a.op === 'DetailModal' && a.vars.unifiedEntityId === `Video:${SHOW + 1}`), { s, loads, opened });
  await key('ArrowUp'); await sleep(.3);
  const itsBar = await bar(); await key('Escape'); const closedBar = (await told('home')).length;
  check('its bar knows the series, the episode and the season, asked from Netflix', itsBar === 'Pause*,Back 10 s,Forward 10 s,Start over,Next episode,Episodes,Audio,Subtitles,More' && await js(`document.querySelector('#homecore-player h1').textContent`) === 'Sample series 0.1'
    && await js(`document.querySelector('#homecore-player .sub').textContent`) === 'S2:E3 · Sample episode 2.3', { itsBar, sub: await js(`document.querySelector('#homecore-player .sub').textContent`) });
  for (let i = 0; i < 34 && !(await told('watch')).length; i++) await sleep(.5);
  heard = await told('watch');
  check('and HomeCore hears it with the address of the series', JSON.stringify(heard[0]) === JSON.stringify({ app: 'Netflix', title: 'Sample series 0.1', detail: 'Season 2, episode 3', picture: WIDE1, url: URL1, position_s: 120, duration_s: 2700, playing: true }), heard);
  await key('Escape'); s = await state();
  check("Back closes the bar, then Back in that player returns to HomeCore, not to Netflix's pages", closedBar === 0 && (await told('home')).length === 1 && s.path === `/watch/${epId(1, 2, 3)}`, { closedBar, home: await told('home'), s });
  await navigate(`http://127.0.0.1:8766/title/${SHOW + 2}#homecore-watch`, 3.5); s = await state();
  check('a film plays itself', s.path === `/watch/${SHOW + 2}` && s.page === 'player', s);
  // Netflix asks who watches before it says anything about the title
  await js(`sessionStorage.homecoreReturn = ${JSON.stringify(JSON.stringify({ id: SHOW + 2, wish: 1 }))}; 1`); gated = true; await navigate('http://127.0.0.1:8766/browse', 4); s = await state(); const asks = s.page;
  await key('Enter'); await sleep(6); s = await state();
  check('after the question who is watching the wanted title plays, without another key', asks === 'gate' && s.path === `/watch/${SHOW + 2}` && s.page === 'player', { asks, s });
  await navigate(`http://127.0.0.1:8766/title/${LOCKED}#homecore-watch`, 6); s = await state();
  const why = await js(`document.querySelector('.top .note')?.textContent`); await shot('locked');
  check('a title that Netflix does not play opens its page as usual, which says why', s.path === '/browse' && s.page === 'title' && why === 'Netflix says this cannot be played now.' && await js(`document.querySelector('#product h1').textContent`) === 'Sample locked film', { s, why });
  await forget(); await navigate('http://127.0.0.1:8766/login#homecore-watch', 1.5); s = await state(); await shot('signed-out');
  check("signed out: Netflix's own sign-in shows, with why there is no film, and HomeCore hears that nobody is signed in", !s.on && await js(`document.querySelector('#homecore-why')?.textContent`) === 'Netflix is signed out. Sign in to watch.'
    && JSON.stringify(await told('health')) === JSON.stringify([{ app: 'Netflix', ok: false, signed_in: false, reason: 'Nobody is signed in to Netflix' }]), { s, health: await told('health') });
  const size = await js(`(() => { const e = document.querySelector('#homecore-why'), b = e.getBoundingClientRect(); return [parseFloat(getComputedStyle(e).fontSize), b.width, parseFloat(getComputedStyle(e).paddingLeft)]; })()`);
  check('that sentence is large enough and inside the safe area', size[0] >= 30 && size[1] === 1920 && size[2] >= 96, size);

  // The nightly check opens Netflix with #homecore-check: the first page from the data, the health, and nothing pressed. The questions are
  // forgotten first, so that a normal start would press Netflix's More info to learn them
  await js('sessionStorage.clear(); localStorage.removeItem("homecoreNetflixOps")'); gated = true; at = asked.length;
  await navigate('http://127.0.0.1:8766/browse#homecore-check', 4); s = await state();
  check('#homecore-check: HomeCore hears that the screen draws and somebody is signed in, though Netflix asks who is watching', JSON.stringify(await told('health')) === JSON.stringify([FINE]) && s.on, { health: await told('health'), s });
  check("nothing is pressed on Netflix's page, nothing plays", !(await js(`!!document.querySelector('#modal')`)) && asked.slice(at).every(a => a.own && a.op === 'DetailModal') && s.still && s.path === '/browse', { asked: asked.slice(at), s });
  await forget(); await navigate('http://127.0.0.1:8766/browse?empty#homecore-check', 1.5); s = await state();
  check("a page of Netflix without its rows: Netflix's own page shows, and HomeCore hears why", !s.on && s.page === 'netflix'
    && JSON.stringify(await told('health')) === JSON.stringify([{ app: 'Netflix', ok: false, signed_in: true, reason: "Netflix changed its page. HomeCore shows Netflix's own page instead" }]), { s, health: await told('health') });
  check('no page of Netflix is fetched as HTML: it would not have the data', !fetched.length, fetched);
} finally { ws?.close(); chrome.kill(); server.close(); await sleep(1); fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); }
console.log(results.every(Boolean) ? `ALL ${results.length} PASSED` : `${results.filter(x => !x).length} OF ${results.length} FAILED`);
process.exit(results.every(Boolean) ? 0 : 1);
