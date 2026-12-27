/**
 * pixels.mjs
 *
 * The few tools everything else is drawn with: filled rectangles, colour
 * arithmetic, round shapes, pictures written out as rows of letters, an inked
 * outline, ordered dithering and a tiny 3×5 font.
 */

export const dot = (ctx, color, x, y, w = 1, h = 1) => {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
};

export function rgb(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const part = v => Math.max(0, Math.min(255, Math.round(v)));

/** Darkens (f < 1) or lightens (f > 1) a #rrggbb colour. */
export function shade(hex, f) {
  const [r, g, b] = rgb(hex);
  return `rgb(${part(r * f)},${part(g * f)},${part(b * f)})`;
}

/** A colour `t` of the way from one #rrggbb to another. */
export function mix(a, b, t) {
  const p = rgb(a), q = rgb(b);
  const hex = i => part(p[i] + (q[i] - p[i]) * t).toString(16).padStart(2, '0');
  return `#${hex(0)}${hex(1)}${hex(2)}`;
}

export function alpha(hex, a) {
  const [r, g, b] = rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** A filled ellipse, one row at a time so its edge stays crisp. */
export function disc(ctx, color, cx, cy, rx, ry = rx) {
  ctx.fillStyle = color;
  for (let j = Math.ceil(cy - ry); j <= Math.floor(cy + ry); j++) {
    const k = (j - cy) / (ry || 1);
    const half = rx * Math.sqrt(Math.max(0, 1 - k * k));
    const x0 = Math.round(cx - half), x1 = Math.round(cx + half);
    if (x1 > x0) ctx.fillRect(x0, j, x1 - x0, 1);
  }
}

/**
 * Stamps a picture written as rows of letters. Each letter names a colour in
 * `inks`; anything else is left clear. `flip` mirrors it.
 */
export function stamp(ctx, rows, x, y, inks, flip = false) {
  for (let j = 0; j < rows.length; j++) {
    const row = rows[j], n = row.length;
    for (let i = 0; i < n; i++) {
      const ink = inks[row[flip ? n - 1 - i : i]];
      if (ink) {
        ctx.fillStyle = ink;
        ctx.fillRect(x + i, y + j, 1, 1);
      }
    }
  }
}

/** Inks a line round whatever has been drawn on a small canvas. */
export function outline(canvas, color = [16, 15, 26], strength = 235) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h), px = image.data;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) solid[i] = px[i * 4 + 3] > 120 ? 1 : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (solid[i]) continue;
      const near = (x > 0 && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w]);
      if (!near) continue;
      px[i * 4] = color[0];
      px[i * 4 + 1] = color[1];
      px[i * 4 + 2] = color[2];
      px[i * 4 + 3] = strength;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export function sheet(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Where a pixel sits in the 4×4 dither pattern, from 0 to 1. */
export const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

/**
 * Turns smooth gradients into a few flat steps with a dithered edge between
 * them, which is what makes a pool of light look drawn rather than rendered.
 * `ox`, `oy` say where the canvas sits in the world, so patterns line up.
 */
export function posterize(canvas, steps = 6, withAlpha = false, ox = 0, oy = 0) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h), px = image.data;
  const k = (steps - 1) / 255, back = 255 / (steps - 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, t = bayer(x + ox, y + oy);
      if (withAlpha) {
        px[i + 3] = Math.min(255, Math.floor(px[i + 3] * k + t) * back);
      } else {
        if (!(px[i] | px[i + 1] | px[i + 2])) continue;
        px[i] = Math.min(255, Math.floor(px[i] * k + t) * back);
        px[i + 1] = Math.min(255, Math.floor(px[i + 1] * k + t) * back);
        px[i + 2] = Math.min(255, Math.floor(px[i + 2] * k + t) * back);
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** A soft round light, brightest in the middle, added to whatever is there. `squash` flattens it into a pool. */
export function radial(ctx, x, y, r, color, k, squash = 1) {
  const [cr, cg, cb] = rgb(color);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  for (const [at, a] of [[0, 1], [0.22, 0.74], [0.5, 0.34], [0.78, 0.1], [1, 0]]) {
    g.addColorStop(at, `rgba(${cr},${cg},${cb},${(a * k).toFixed(3)})`);
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, squash);
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.restore();
}

// ── Font ─────────────────────────────────────────────────────────────────────

const GLYPHS = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
  Q: '010101101111011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001110',
  '!': '010010010000010', '?': '110001010000010', '.': '000000000000010', ',': '000000000010100',
  "'": '010010000000000', '-': '000000111000000', '&': '010101010101011', ':': '000010000010000',
  '/': '001001010100100', '+': '000010111010000',
};

export function textWidth(text) {
  return Math.max(0, String(text).length * 4 - 1);
}

/** Capitals, digits and a little punctuation, three pixels wide. */
export function drawText(ctx, text, x, y, color) {
  ctx.fillStyle = color;
  [...String(text).toUpperCase()].forEach((ch, i) => {
    const glyph = GLYPHS[ch];
    if (!glyph) return;
    for (let bit = 0; bit < 15; bit++) {
      if (glyph[bit] === '1') ctx.fillRect(x + i * 4 + (bit % 3), y + Math.floor(bit / 3), 1, 1);
    }
  });
}
