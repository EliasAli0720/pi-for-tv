// A short notice from HomeCore over any page, also over a film that fills the screen. It goes away by itself and takes no keys.
// Words for bedtime. For voice messages the pictures of the people who sent them: they jump, and the number says how many are new.
var notice;                                          // var: background.js may send this file a second time after a start
if (top === window && !globalThis.notices) { globalThis.notices = true; chrome.runtime.onMessage.addListener(async m => {
  if (!m.notice) return;
  const people = m.notice.filter?.(p => !onScreen(p.name));
  if (people?.length === 0) return;
  const host = document.createElement('div'), shadow = host.attachShadow({ mode: 'closed' }), style = document.createElement('style');
  const unit = innerWidth / 192;                      // websites are enlarged, the notice is not
  style.textContent = `:host { all: initial; position: fixed; inset: calc(5 * var(--u)) 0 auto; width: fit-content; margin: 0 auto; border: 0; padding: 0; background: none; overflow: visible; pointer-events: none; z-index: 2147483647; --u: ${unit}px }
    :host(.people) { inset: calc(6 * var(--u)) calc(6 * var(--u)) auto auto; margin: 0; display: flex; gap: calc(3 * var(--u)) }
    p, em { font-family: "Mona Sans", sans-serif; color: #fff; white-space: nowrap; margin: 0 }
    p { padding: calc(1.8 * var(--u)) calc(4 * var(--u)); border-radius: calc(5 * var(--u)); font-size: calc(3.4 * var(--u)); font-weight: 650; line-height: 1.3;
      background: linear-gradient(#3c4148f2, #24272cf2); box-shadow: inset 0 0 0 calc(.15 * var(--u)) #ffffff59, 0 calc(1.5 * var(--u)) calc(5 * var(--u)) #0008; animation: in .45s cubic-bezier(.2, .8, .2, 1), out .4s 8s forwards }
    div { animation: pop .5s cubic-bezier(.2, 1.3, .4, 1) both, out .4s 8s forwards }
    div > div { position: relative; animation: jump .9s ease-in-out .45s 2, jump .9s ease-in-out 4.6s 2 }
    canvas { display: block; box-sizing: border-box; width: calc(22 * var(--u)); height: calc(22 * var(--u)); padding: calc(1.1 * var(--u)); border-radius: 50%;
      background: linear-gradient(160deg, #ffffffa6, #ffffff47 45%, #ffffff73); box-shadow: inset 0 0 0 calc(.15 * var(--u)) #ffffff8c, 0 calc(1.2 * var(--u)) calc(4 * var(--u)) #0009 }
    em { position: absolute; right: calc(.2 * var(--u)); top: calc(-.2 * var(--u)); box-sizing: border-box; min-width: calc(5.2 * var(--u)); padding: 0 calc(1.2 * var(--u)); border-radius: calc(3 * var(--u));
      background: #ff3b30; font-size: calc(3 * var(--u)); font-style: normal; font-weight: 700; line-height: calc(5.2 * var(--u)); text-align: center; box-shadow: 0 calc(.4 * var(--u)) calc(1.2 * var(--u)) #0006 }
    @keyframes in { from { opacity: 0; transform: translateY(calc(-6 * var(--u))) scale(.92) } } @keyframes out { to { opacity: 0; transform: translateY(calc(-3 * var(--u))) } }
    @keyframes pop { from { opacity: 0; transform: scale(.3) } }
    @keyframes jump { 25% { transform: translateY(calc(-3.2 * var(--u))) } 50% { transform: none } 66% { transform: translateY(calc(-1.2 * var(--u))) } 82%, 100% { transform: none } }`;
  shadow.append(style, ...(people ? await Promise.all(people.map(person)) : [Object.assign(document.createElement('p'), { textContent: m.notice })]));
  host.classList.toggle('people', !!people);
  notice?.remove(); notice = host;
  host.popover = 'manual'; document.documentElement.append(host); host.showPopover();
  setTimeout(() => host.remove(), 8600);
}); }

// Drawn on a canvas: websites decide where their images may come from, and they must not get the family's pictures.
async function person({ picture, count }) {
  const outer = document.createElement('div'), inner = document.createElement('div'), canvas = document.createElement('canvas'), number = document.createElement('em');
  canvas.width = canvas.height = 400; number.textContent = count;
  const c = canvas.getContext('2d'), image = await createImageBitmap(new Blob([Uint8Array.fromBase64(picture)]));
  c.beginPath(); c.arc(200, 200, 200, 0, 7); c.clip(); c.drawImage(image, 0, 0, 400, 400);
  inner.append(canvas, number); outer.append(inner);
  return outer;
}

// On HomeCore's home screen the circle itself jumps, unless a film is in front of it.
function onScreen(name) {
  if (location.host !== 'localhost:8000') return false;
  const b = [...document.querySelectorAll('#people button')].find(b => b.dataset.person === name)?.getBoundingClientRect();
  return !!b && !!document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.closest('#people');
}
