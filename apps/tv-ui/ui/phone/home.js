// What the TV's home screen shows: the place of the weather and the family calendar. Backend: apps/api/weather.py and agenda.py.
import { api, el } from './phone.js';

export const title = 'Home screen', wants = 'weather';
const say = e => [404, 405, 501].includes(e.status) ? 'Not ready yet.' : e.message;      // a TV without this part answers 404

export function mount(box) {
  const place = el('p'), town = el('input', { type: 'search', placeholder: 'Town or city', ariaLabel: 'Town or city', autocomplete: 'off', enterKeyHint: 'search' });
  const found = el('ul', { className: 'list' }), weather = el('p', { role: 'status' }), search = el('form', {}, town);
  let asked = 0, timer;
  const choose = async p => {
    try { await api('PUT', '/weather/place', p); town.value = ''; found.replaceChildren(); weather.textContent = 'Saved.'; } catch (e) { weather.textContent = say(e); }
  };
  const look = async () => {
    const mine = ++asked, words = town.value.trim();
    clearTimeout(timer); found.replaceChildren(); weather.textContent = '';
    if (words.length < 2) return;
    try {
      const places = await api('GET', '/weather/places?q=' + encodeURIComponent(words));
      if (mine !== asked) return;                     // somebody typed on
      if (!places.length) weather.textContent = 'No place of this name.';
      found.replaceChildren(...places.map(p => el('li', {}, el('button', { type: 'button', onclick: () => choose(p) }, [p.name, p.region, p.country].filter(Boolean).join(', ')))));
    } catch (e) { if (mine === asked) weather.textContent = say(e); }
  };
  town.oninput = () => { clearTimeout(timer); timer = setTimeout(look, 400); };
  search.onsubmit = e => { e.preventDefault(); look(); };

  const calendar = el('p'), url = el('input', { type: 'url', required: true, placeholder: 'webcal://', ariaLabel: 'Link of the calendar', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const agenda = el('p', { role: 'status' }), save = el('form', { className: 'row' }, url, el('button', { className: 'main' }, 'Save')), remove = el('button', { type: 'button', hidden: true }, 'Remove the calendar');
  const link = async value => {
    try { await api('PUT', '/agenda/link', { url: value }); url.value = ''; agenda.textContent = value ? 'Saved.' : 'Removed.'; } catch (e) { agenda.textContent = say(e); }
  };
  save.onsubmit = e => { e.preventDefault(); link(url.value.trim()); };
  remove.onclick = () => link('');

  box.append(el('h3', {}, 'Weather'), place, search, found, weather, el('h3', {}, 'Calendar'), calendar,
    el('p', {}, 'In the Calendar app of an iPhone, tap Calendars, then the i next to the shared calendar, and switch on Public Calendar. Then tap Share Link, copy the link and paste it here.'),
    save, remove, agenda);
  return state => {
    const name = state.weather?.place?.name ?? state.weather?.place;
    place.textContent = name ? `The TV shows the weather of ${name}.` : 'The TV has no place for the weather yet.';
    calendar.textContent = state.agenda ? 'The TV shows a calendar.' : 'The TV has no calendar yet.';
    remove.hidden = !state.agenda;
  };
}
