// Liquid glass for the Pi. Chromium's own backdrop-filter falls to 20 pictures a second here, so the glass is computed once
// for each background picture: every element with the class "glass" gets a canvas that bends and softens the picture behind it.
const W = 1920, H = 1080, EDGE = 26, BEND = 46;     // EDGE: how wide the rounded rim is, BEND: how far it shifts the picture, in pixels of a 1920 screen
const CORNERS = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'];
let photo;                                           // { data, w, h }: the picture as the glass sees it, small and soft

export function behind(img) {
  const c = new OffscreenCanvas(W / 4, H / 4), x = c.getContext('2d', { willReadFrequently: true });
  x.filter = `blur(4px) saturate(1.5)`;
  const k = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
  x.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
  photo = { data: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  ready.clear();
  glass();
}

const ready = new Map();                             // finished pieces for this picture: the screen is written again after every news
let soon;
// Puts the glass under everything that has none, or one of the picture before. New pieces are made one per frame, so nothing stutters.
export function glass() {
  cancelAnimationFrame(soon);
  if (!photo) return;
  const unit = innerWidth / W;
  let made = false;
  for (const el of document.querySelectorAll('.glass')) {
    let left = 0, top = 0;
    for (let e = el; e; e = e.offsetParent) { left += e.offsetLeft; top += e.offsetTop; }     // without the growing of a selected one
    const w = Math.round(el.offsetWidth / unit), h = Math.round(el.offsetHeight / unit), style = getComputedStyle(el),
      corners = CORNERS.map(c => Math.min(parseFloat(style[c]) / unit || 0, w / 2, h / 2)), key = [left, top, w, h, ...corners].join(), old = el.querySelector(':scope > canvas');
    if (!w || !h || (old && old === ready.get(key))) continue;
    let piece = ready.get(key);
    if (piece) piece.className = '';
    else if (made) { soon = requestAnimationFrame(glass); return; }
    else {
      made = true;
      piece = draw(el.classList.contains('dark'), w, h, left / unit, top / unit, corners);
      piece.className = 'new'; ready.set(key, piece);
    }
    if (old && piece.className) { setTimeout(() => old.remove(), 700); old.after(piece); } else { old?.remove(); el.prepend(piece); }
  }
}

function draw(dark, w, h, left, top, corners) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'), out = x.createImageData(w, h), o = out.data, { data, w: pw, h: ph } = photo, edge = Math.min(EDGE, h / 2);
  // On a bright part of the picture the glass gets darker, so that white stays readable on it (3.3 to 1, text 7 to 1).
  let bright = 0;
  for (let j = .2; j < .9; j += .15) for (let k = .05; k < 1; k += .1) {
    const p = (Math.min(ph - 1, (top + h * j) * ph / H | 0) * pw + Math.min(pw - 1, (left + w * k) * pw / W | 0)) * 4;
    bright = Math.max(bright, .2126 * (data[p] / 255) ** 2.2 + .7152 * (data[p + 1] / 255) ** 2.2 + .0722 * (data[p + 2] / 255) ** 2.2);
  }
  const white = dark ? .02 : .08, shade = Math.min(dark ? .75 : 1, ((dark ? .1 : .268) / bright) ** (1 / 2.2) - white);
  for (let j = 0, i = 0; j < h; j++) for (let k = 0; k < w; k++, i += 4) {
    // How far inside the rounded shape this pixel is, and the direction to the nearest edge.
    const px = k + .5 - w / 2, py = j + .5 - h / 2, r = corners[(py > 0) * 2 + (px > 0)], qx = Math.abs(px) - w / 2 + r, qy = Math.abs(py) - h / 2 + r;
    let nx = 0, ny = 0, inside;
    if (qx > 0 && qy > 0) { const d = Math.hypot(qx, qy); inside = r - d; nx = Math.sign(px) * qx / d; ny = Math.sign(py) * qy / d; }
    else if (qx > qy) { inside = r - qx; nx = Math.sign(px); } else { inside = r - qy; ny = Math.sign(py); }
    if (inside <= 0) continue;
    const t = Math.max(0, 1 - inside / edge), bend = t * t * t * BEND;                        // flat in the middle, steep at the rim
    const sx = Math.max(0, Math.min(pw - 1.01, (left + k - nx * bend) * pw / W)), sy = Math.max(0, Math.min(ph - 1.01, (top + j - ny * bend) * ph / H));
    const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = (iy * pw + ix) * 4, q = p + pw * 4;
    const light = (nx * -.5 + ny * -.866), rim = Math.max(0, 1 - Math.abs(inside - 1.2) / 1.4) * (.25 + .6 * light * light) + t * t * .1 * Math.max(0, light);
    for (let n = 0; n < 3; n++) {
      const v = shade * ((data[p + n] * (1 - fx) + data[p + 4 + n] * fx) * (1 - fy) + (data[q + n] * (1 - fx) + data[q + 4 + n] * fx) * fy);
      o[i + n] = v + (255 - v) * (white + rim * .85);
    }
    o[i + 3] = Math.min(1, inside) * 255;
  }
  x.putImageData(out, 0, 0);
  return c;
}
