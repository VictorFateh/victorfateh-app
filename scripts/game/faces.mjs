/**
 * faces.mjs
 *
 * The close-up in the speech box. It is painted from the same description as
 * the small walking figure (see the top of sprites.mjs), plus a few things
 * only a close-up can show:
 *
 *   face        oval | round | long | soft
 *   eyes        the colour of the iris
 *   gaze        open | squint | half | wide
 *   brows       thick, and brow: raised (one of them) | high (both)
 *   mouth       smile | grin | smirk | flat | wide
 *   lashes      true
 *   backdrop    the colour behind them
 *   portrait    "low" for someone too tall to fit in the frame
 *
 * A face here is a few hundred rectangles worked out from those words. No
 * picture of anybody goes into it.
 */

import { hash2 } from './world.mjs';
import { dot, rgb, shade, mix, disc, stamp, outline, sheet, bayer } from './pixels.mjs';

/** Portraits are this many pixels square. */
export const FACE = 48;

const CX = 24, TOP = 10, EAR = 19, EYE = 21, MOUTH = 30, SHOULDER = 39;
const ROWS = 80, ABOVE = 16;          // hair may stand well above the frame

const SHAPES = {
  oval: { rx: 11.4, ry: 13.5, jaw: 2.4 },
  round: { rx: 12.4, ry: 13, jaw: 3.1 },
  long: { rx: 10.4, ry: 14, jaw: 2.3 },
  soft: { rx: 10.9, ry: 13, jaw: 2 },
};

// How each hair style sits: how far it stands above the skull, how far down
// the sides it comes (1 the ears, 2 the jaw, 3 the shoulders), how much it
// stands out from the head, how curly it is, and where it meets the forehead.
// `drop` stops the sides short: that many rows below the ears.
const HAIR = {
  short: { top: 2, side: 1, line: 'round' },
  buzz: { top: 1, side: 1, line: 'round', thin: true },
  bald: { top: 0, side: 0, bald: true },
  receding: { top: 2, side: 1, line: 'high', tuft: true },
  swept: { top: 5, side: 1, vol: 1, line: 'flat', sweep: true },
  wavy: { top: 4, side: 1, vol: 1, curl: 1, line: 'round' },
  mop: { top: 6, side: 1, vol: 2, curl: 2, line: 'high' },
  curlytop: { top: 8, side: 1, curl: 2, line: 'round', fade: true },
  curls: { top: 8, side: 2, vol: 1, curl: 2, line: 'high', drop: 3 },
  curly: { top: 5, side: 3, vol: 3, curl: 2, line: 'round' },
  bob: { top: 3, side: 2, vol: 1, line: 'fringe' },
  long: { top: 3, side: 3, vol: 1, line: 'part' },
  bun: { top: 2, side: 1, line: 'round', bun: true },
  back: { top: 2, side: 1, line: 'round' },
  quiff: { top: 4, side: 1, line: 'round', quiff: true },
};

/** The hair styles drawn here. A test keeps them in step with the ones a world may ask for. */
export const HAIR_STYLES = Object.keys(HAIR);

const INK = '#221a1c';

/** Half the width of the head on one row: a round skull above, a jaw that narrows below. */
function halfAt(shape, y) {
  const t = (y + 0.5 - TOP - shape.ry) / shape.ry;
  if (t <= -1 || t >= 1) return 0;
  return shape.rx * (t < 0 ? Math.sqrt(1 - t * t) : Math.pow(1 - Math.pow(t, shape.jaw), 1 / shape.jaw));
}

const wide = (shape, y) => Math.round(halfAt(shape, y));
const chinOf = shape => Math.round(TOP + shape.ry * 2) - 1;

/** Draws something and its reflection on the other side of the face. */
function mirror(g, color, x, y, w = 1, h = 1) {
  dot(g, color, x, y, w, h);
  dot(g, color, FACE - x - w, y, w, h);
}

function tones(L) {
  const skin = L.skin || '#e2b48c';
  return {
    skin, dark: shade(skin, 0.87), deep: shade(skin, 0.74), light: shade(skin, 1.07),
    blush: mix(skin, '#e0655a', 0.24), lip: mix(skin, '#a8483f', 0.5),
  };
}

// ── Behind them ──────────────────────────────────────────────────────────────

/** Dusk, a lit window somewhere off to the right, and rain on the glass. */
function backdrop(g, tint) {
  const dark = shade(tint, 0.6), light = shade(tint, 1.35), warm = mix(tint, '#f0a050', 0.42);
  for (let y = 0; y < FACE; y++) {
    for (let x = 0; x < FACE; x++) {
      const level = Math.floor((1 - Math.hypot(x - 22, y - 20) / 34) * 3.2 + bayer(x, y) - 0.2);
      let tone = level >= 2 ? light : level === 1 ? tint : dark;
      if (x > 35 && bayer(x, y) < (x - 35) / 17) tone = warm;
      dot(g, tone, x, y);
    }
  }
  for (let i = 0; i < 7; i++) {
    const x = 1 + Math.floor(hash2(i, 3, 77) * 45), y = Math.floor(hash2(i, 5, 78) * 40);
    dot(g, 'rgba(222,234,255,0.17)', x, y, 1, 4);
    dot(g, 'rgba(222,234,255,0.17)', x - 1, y + 4, 1, 3);
  }
}

/** Warm light catching the edge that faces the window. */
function rim(canvas, color = '#ffc98a', amount = 0.55) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h), px = image.data;
  const [r, g, b] = rgb(color);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      if (px[i + 3] < 200 || px[i + 7] > 60) continue;
      px[i] += (r - px[i]) * amount;
      px[i + 1] += (g - px[i + 1]) * amount;
      px[i + 2] += (b - px[i + 2]) * amount;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

// ── Shoulders and clothes ────────────────────────────────────────────────────

function cloth(g, L, shirt) {
  const kind = L.pattern, accent = L.accent, y0 = SHOULDER;
  const low = shade(shirt, 0.72), high = shade(shirt, 1.4);
  if (kind === 'stripes') {
    for (let y = y0 + 2; y < y0 + 30; y += 4) dot(g, accent || '#1f2a44', 0, y, FACE, 2);
  } else if (kind === 'plaid') {
    for (let y = y0 + 3; y < y0 + 30; y += 6) dot(g, accent || low, 0, y, FACE, 2);
    for (let x = 2; x < FACE; x += 6) dot(g, accent || low, x, y0, 2, 30);
    for (let y = y0; y < y0 + 30; y += 6) dot(g, high, 0, y, FACE, 1);
  } else if (kind === 'apron') {
    const bib = accent || '#f1ede2';
    dot(g, bib, CX - 9, y0 + 5, 18, 30);
    mirror(g, bib, CX - 9, y0, 2, 5);
    dot(g, shade(bib, 0.8), CX - 9, y0 + 5, 18, 1);
  } else if (kind === 'floral') {
    const petal = accent || high, leaf = shade(shirt, 0.66);
    for (let i = 0; i < 46; i++) {
      const x = Math.floor(hash2(i, 7, 61) * 47), y = y0 + Math.floor(hash2(i, 11, 62) * 22);
      if (i % 3 === 0) {
        dot(g, leaf, x, y, 2, 1);
        continue;
      }
      dot(g, petal, x, y, 2, 1);
      dot(g, petal, x, y - 1, 1, 1);
      if (i % 2) dot(g, petal, x + 1, y + 1, 1, 1);
    }
  } else if (kind === 'knit') {
    for (let y = y0; y < y0 + 30; y++) for (let x = (y % 2) * 2; x < FACE; x += 4) dot(g, shade(shirt, 0.9), x, y);
    dot(g, shade(shirt, 0.82), CX - 1, y0 + 5, 2, 30);
    dot(g, shade(shirt, 0.6), CX - 1, y0 + 7, 1, 1);
  } else if (kind === 'quilt') {
    for (let y = y0 + 4; y < y0 + 30; y += 5) {
      dot(g, high, 0, y, FACE, 1);
      dot(g, low, 0, y + 1, FACE, 1);
    }
    dot(g, shade(shirt, 0.5), CX - 1, y0, 2, 30);
    dot(g, '#a8adb8', CX - 1, y0 + 2, 1, 3);
  } else if (kind === 'open') {
    dot(g, accent || '#8a8d96', CX - 6, y0, 12, 30);
    mirror(g, low, CX - 7, y0, 1, 30);
  } else if (kind === 'jersey') {
    dot(g, accent || '#1c4a34', CX + 8, y0 + 5, 4, 4);
  }
}

function paintBody(g, L, c, S, shape) {
  const shirt = L.shirt || '#5b6ee1', y0 = SHOULDER;
  const extra = L.build === 'heavy' ? 3 : L.build === 'slim' ? -3 : 0;
  const neck = L.build === 'heavy' ? 6 : L.build === 'slim' ? 4 : 5;
  const SLOPE = [9, 14, 18, 20];
  let before = neck;
  for (let j = 0; j < 30; j++) {
    const half = Math.min(CX, (SLOPE[j] ?? 21) + (j ? extra : 0));
    dot(g, shirt, CX - half, y0 + j, half * 2, 1);
    if (half > before) dot(g, 'rgba(255,255,255,0.16)', CX - half, y0 + j, half - before, 1);     // light along the top of a shoulder
    before = half;
  }
  // Whatever is on the cloth is drawn over the whole frame and kept only where there is cloth.
  g.globalCompositeOperation = 'source-atop';
  cloth(g, L, shirt);
  dot(g, 'rgba(12,12,28,0.24)', CX + 13, y0, 12, 30);
  dot(g, 'rgba(12,12,28,0.2)', CX - 10, y0, 20, 3);
  g.globalCompositeOperation = 'source-over';

  dot(g, c.dark, CX - neck, 31, neck * 2, y0 - 30);
  dot(g, c.deep, CX - neck, 31, neck * 2, 7);
  dot(g, c.skin, CX - neck, 38, 2, y0 - 37);

  const deepV = L.pattern === 'wrap' ? 8 : ['floral', 'knit', 'collar', 'open', 'plaid', 'jersey'].includes(L.pattern) ? 5 : 3;
  const edge = L.pattern === 'jersey' ? L.accent || '#1c4a34' : shade(shirt, 0.66);
  for (let j = 0; j < deepV; j++) {
    const half = Math.max(1, Math.round(neck * (1 - j / deepV)));
    dot(g, j ? c.dark : c.deep, CX - half, y0 + j, half * 2, 1);
    mirror(g, edge, CX - half - 1, y0 + j, 1, 1);
  }
  dot(g, edge, CX - 1, y0 + deepV, 2, 1);

  // A collar lies in two points either side of the throat.
  const collar = tone => {
    [[7, 4], [8, 6], [7, 6], [5, 5], [3, 3]].forEach(([out, w], j) => mirror(g, tone, CX - out, y0 - 1 + j, w, 1));
    [[8, 1], [7, 2], [6, 2], [5, 3], [4, 3], [3, 4], [2, 4]].forEach(([out, j]) => mirror(g, shade(shirt, 0.55), CX - out, y0 + j, 1, 1));
  };
  if (L.pattern === 'collar') collar(L.accent || '#f4f1e8');
  else if (L.pattern === 'knit') collar(mix(shirt, '#ffffff', 0.3));
  else if (L.pattern === 'floral') collar(L.collar || '#17171d');
  else if (L.pattern === 'open' || L.pattern === 'plaid') collar(mix(shirt, '#ffffff', 0.16));
  else if (L.pattern === 'hoodie') {
    mirror(g, shade(shirt, 1.25), CX - 10, y0 - 3, 4, 6);
    mirror(g, shade(shirt, 1.5), CX - 10, y0 - 3, 4, 1);
    mirror(g, shade(shirt, 0.55), CX - 6, y0 - 2, 1, 5);
    mirror(g, L.accent || '#e9e6dc', CX - 3, y0 + 3, 1, 7);
    mirror(g, '#8a8d96', CX - 3, y0 + 10, 1, 1);
  } else if (L.pattern === 'quilt') {
    mirror(g, shade(shirt, 1.2), CX - 9, y0 - 5, 4, 6);
    mirror(g, shade(shirt, 1.7), CX - 9, y0 - 5, 4, 1);
    mirror(g, shade(shirt, 0.55), CX - 9, y0 - 2, 4, 1);
  }

  if (S.side >= 3) {
    // Long hair falls behind the shoulders, so it goes in underneath everything else.
    g.globalCompositeOperation = 'destination-over';
    const tone = shade(L.hair || '#3a2a1c', 0.68), half = Math.round(shape.rx + 3 + (S.vol || 0));
    for (let y = EAR; y < y0 + 7; y++) {
      const more = S.curl && y % 3 === 0 ? 1 : 0;
      dot(g, tone, CX - half - more, y, (half + more) * 2, 1);
    }
    g.globalCompositeOperation = 'source-over';
  }
}

// ── Hair ─────────────────────────────────────────────────────────────────────

/** The row at which the forehead begins, column by column. */
function hairline(kind, shape) {
  const u = x => Math.abs(x + 0.5 - CX) / shape.rx;
  if (kind === 'high') {
    // Going back at the temples, holding on in the middle.
    return x => {
      const v = u(x);
      return Math.round(15.2 - 3.4 * Math.exp(-(((v - 0.52) / 0.22) ** 2)) + (v > 0.8 ? 2.5 : 0));
    };
  }
  if (kind === 'fringe') return x => 17 + (x % 4 === 1 ? 1 : 0);
  if (kind === 'flat') return x => Math.round(13.3 + 1.8 * u(x) ** 3);
  if (kind === 'part') {
    return x => {
      const s = (x + 0.5 - CX) / shape.rx;
      return Math.round(13.2 + (s < -0.35 ? (-0.35 - s) * 7 : (s + 0.35) * 3));
    };
  }
  return x => Math.round(13.6 + 2.6 * u(x) ** 2);
}

/** Works out which pixels are hair: 1 for hair, 2 for sides cut close. Returns a way to ask. */
function hairMask(shape, S) {
  const cells = new Uint8Array(FACE * ROWS);
  const inside = (x, y) => x >= 0 && x < FACE && y >= -ABOVE && y < ROWS - ABOVE;
  const at = (x, y) => (inside(x, y) ? cells[(y + ABOVE) * FACE + x] : 0);
  const put = (x, y, v = 1) => { if (inside(x, y)) cells[(y + ABOVE) * FACE + x] = v; };
  const blob = (cx, cy, r) => {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) put(x, y);
      }
    }
  };
  if (S.bald) return at;

  const thick = 1 + (S.vol || 0), crown = TOP - S.top;
  // The outline of the skull, stretched upward to the top of the hair.
  const skull = y => halfAt(shape, TOP + ((y - crown) * (EAR - TOP)) / (EAR - crown));
  const line = hairline(S.line, shape);
  for (let y = crown; y <= EAR; y++) {
    const shaved = S.fade && y > 13;
    const half = Math.round(skull(y) + (shaved ? 0 : thick));
    const face = wide(shape, y) - 2;
    for (let x = CX - half; x < CX + half; x++) {
      if (y >= line(x) && Math.abs(x + 0.5 - CX) < face) continue;       // forehead
      put(x, y, shaved ? 2 : 1);
    }
  }

  if (S.side >= 2) {
    const end = S.drop ? EAR + S.drop : S.side >= 3 ? 44 : 31;
    for (let y = EAR + 1; y <= end; y++) {
      const w = wide(shape, Math.min(y, 30));
      const out = S.side >= 3 ? thick + 1 : Math.min(thick + 1, end - y + 1);
      for (let x = CX - w - out; x < CX - w + 2; x++) {
        put(x, y);
        put(FACE - 1 - x, y);
      }
    }
  }

  if (S.curl) {
    // Curls break up the outline: a ring of small round clumps over the top.
    const r = S.curl > 1 ? 2.3 : 1.7, rx = shape.rx + thick - 1, ry = EAR - crown - 1;
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * (1 + i / 16), by = EAR + Math.sin(a) * ry;
      if (S.fade && by > 12) continue;
      blob(CX + Math.cos(a) * rx, by, r + hash2(i, S.top, 41) * 1.2);
    }
    if (S.side >= 2) {
      for (let y = EAR + 2; y <= (S.drop ? EAR + S.drop - 1 : S.side >= 3 ? 42 : 29); y += 3) {
        const x = CX - wide(shape, Math.min(y, 30)) - thick;
        blob(x, y, r + hash2(y, 3, 42));
        blob(FACE - x, y + 1, r + hash2(y, 5, 43));
      }
    }
  }
  if (S.bun) blob(CX, crown - 3, 4.6);
  if (S.quiff) {
    blob(CX - 3, crown, 3.6);
    blob(CX + 1.5, crown + 0.5, 3);
    blob(CX - 6, crown + 2.5, 2.4);
  }
  if (S.tuft) {
    // What is left on top, pushed up a little, and a last stand in the middle of the forehead.
    blob(CX - 3, crown + 1.4, 3);
    blob(CX + 1.5, crown + 1.6, 2.8);
    blob(CX - 0.5, 13.6, 2.3);
  }
  if (S.sweep) {
    blob(CX - 4, crown + 1, 3.4);
    blob(CX + 1, crown + 0.5, 3.2);
    blob(CX + 5, crown + 2, 2.6);
  }
  return at;
}

function paintHair(g, L, c, shape, S, at) {
  const base = L.hair || '#3a2a1c', skin = L.skin || '#e2b48c';
  const light = shade(base, 1.42), dark = shade(base, 0.74), deep = shade(base, 0.56);
  const faded = L.fade || mix(base, skin, 0.45), chin = chinOf(shape);
  for (let y = -ABOVE; y < ROWS - ABOVE; y++) {
    for (let x = 0; x < FACE; x++) {
      const v = at(x, y), row = y + ABOVE;
      if (!v) {
        // The shadow hair throws on the skin below it.
        if (at(x, y - 1) === 1 && y <= chin && Math.abs(x + 0.5 - CX) < wide(shape, y)) dot(g, c.dark, x, y);
        continue;
      }
      if (v === 2 || S.thin) {
        if (bayer(x, row) < (S.thin ? 0.82 : 0.76)) dot(g, v === 2 ? faded : mix(base, skin, 0.2), x, y);
        continue;
      }
      let tone = base;
      if (S.curl) {
        // Curls catch the light in clumps.
        const n = hash2((x + ((row >> 1) & 1)) >> 1, row >> 1, 51);
        tone = n < 0.24 ? light : n > 0.78 ? dark : base;
      } else {
        // Straight hair in strands, running down and across.
        const strand = (x * 2 + row) % 7;
        tone = strand === 0 ? light : strand === 3 || strand === 4 ? dark : base;
      }
      if (x > CX + 4 && tone === light) tone = base;
      if (!at(x, y - 1) && x < CX + 2) tone = light;
      if (!at(x, y + 1) && at(x, y - 1)) tone = tone === light ? base : dark;
      if (!at(x + 1, y) && x > CX) tone = deep;
      dot(g, tone, x, y);
    }
  }
}

// ── The face itself ──────────────────────────────────────────────────────────

/**
 * Where a beard grows: up the cheeks from the ears, then the whole jaw, and a little past the chin.
 * A big one hangs lower and wider; a short one stays on the jaw and leaves the cheeks mostly bare.
 */
function beardShape(shape, big, short) {
  const chin = chinOf(shape), drop = big ? 4 : short ? 0 : 1, bulk = big ? 1.7 : short ? 0 : 0.4, end = chin + drop;
  const cheek = short ? [0, 0, 1, 2, 4] : [2, 2, 3, 4, 6];
  return {
    end,
    has(x, y) {
      if (y < 22 || y > end) return false;
      const dx = Math.abs(x + 0.5 - CX);
      if (y < 27) {
        const w = wide(shape, y);
        return dx < w && dx > w - cheek[y - 22];
      }
      let half = halfAt(shape, 27 + ((y - 27) * (chin - 27)) / (end - 27)) + bulk * Math.min(1, (y - 26) / 3);
      if (big && hash2(y, 3, 71) < 0.5) half += 0.6;
      return dx < Math.round(half);
    },
  };
}

function paintBeard(g, L, shape) {
  const style = L.beardStyle || 'full', skin = L.skin || '#e2b48c';
  // Trimmed close, a beard lets a little skin through.
  const color = style === 'short' ? mix(skin, L.beard, 0.8) : L.beard;
  const light = shade(color, 1.3), dark = shade(color, 0.76), deep = shade(color, 0.6);
  const area = beardShape(shape, style === 'big', style === 'short'), chin = chinOf(shape);
  // A shadow of growth: the skin shows through it.
  const soft = (strength, cover) => {
    const tone = mix(skin, color, strength);
    for (let y = 22; y <= chin; y++) {
      for (let x = 0; x < FACE; x++) {
        if (!area.has(x, y) || Math.abs(x + 0.5 - CX) >= wide(shape, y)) continue;
        if (bayer(x, y) < (y < 27 ? cover * 0.8 : cover)) dot(g, tone, x, y);
      }
    }
  };
  if (style === 'stubble') {
    soft(0.42, 0.85);
    dot(g, mix(skin, color, 0.62), CX - 6, 27, 12, 2);
    return;
  }
  if (style === 'moustache') {
    if (L.stubble) soft(0.3, 0.6);
    for (let y = 27; y <= 29; y++) {
      for (let x = CX - 7; x < CX + 7; x++) {
        const dx = Math.abs(x + 0.5 - CX);
        if (dx > (y === 29 ? 7 : 6) || (y === 27 && dx > 5)) continue;
        dot(g, hash2(x, y, 33) < 0.16 && x < CX ? light : x > CX + 3 ? dark : color, x, y);
      }
    }
    return;
  }
  for (let y = 22; y <= area.end; y++) {
    for (let x = 0; x < FACE; x++) {
      if (!area.has(x, y)) continue;
      const n = hash2(x, y, 31);
      let tone = n < 0.15 && x < CX + 3 ? light : n > 0.86 ? dark : color;
      if (x > CX + 6 && tone !== dark) tone = tone === light ? color : dark;
      if ((!area.has(x + 1, y) && x > CX) || !area.has(x, y + 1)) tone = deep;
      dot(g, tone, x, y);
    }
  }
  dot(g, dark, CX - 5, 29, 10, 1);      // under the moustache
}

function paintMouth(g, L, c, bearded) {
  const kind = L.mouth || 'smile', y = MOUTH, ink = '#4a1c20';
  const open = kind === 'grin' || kind === 'wide';
  if (open) {
    const half = kind === 'wide' ? 6 : 5;
    dot(g, ink, CX - half, y - 1, half * 2, 1);
    mirror(g, ink, CX - half - 1, y - 2, 1, 1);
    dot(g, '#f8f4ec', CX - half + 1, y, half * 2 - 2, 1);
    mirror(g, ink, CX - half, y, 1, 1);
    dot(g, ink, CX - half + 1, y + 1, half * 2 - 2, 1);
    if (kind === 'grin') dot(g, '#c9665f', CX - 2, y + 1, 4, 1);
  } else {
    dot(g, ink, CX - 4, y, kind === 'smirk' ? 7 : 8, 1);
    if (kind === 'smile') mirror(g, ink, CX - 5, y - 1, 1, 1);
    if (kind === 'smirk') {
      dot(g, ink, CX + 3, y - 1, 1, 1);
      dot(g, ink, CX + 4, y - 2, 1, 1);
    }
  }
  if (!bearded) dot(g, c.lip, CX - 3, y + (open ? 2 : 1), 6, 1);
}

function paintEyes(g, L, c) {
  const iris = L.eyes || '#3a2618', gaze = L.gaze || 'open';
  const startled = gaze === 'wide';
  for (const x of [17, 27]) {
    const outer = x < CX ? x - 1 : x + 4, lid = Math.min(x, outer);
    if (gaze === 'squint') {
      // Shut by a grin.
      dot(g, INK, x, EYE, 4, 1);
      dot(g, INK, x - 1, EYE + 1, 1, 1);
      dot(g, INK, x + 4, EYE + 1, 1, 1);
      dot(g, c.dark, x, EYE + 2, 4, 1);
      continue;
    }
    dot(g, '#f6f2ea', x, startled ? EYE - 1 : EYE, 4, startled ? 3 : 2);
    dot(g, iris, x + 1, EYE, 2, 2);
    dot(g, '#120e12', x + 2, EYE + 1, 1, 1);
    dot(g, '#ffffff', x + 1, EYE, 1, 1);
    if (gaze === 'half') {
      // Heavy lids: not impressed.
      dot(g, c.dark, x, EYE - 1, 4, 1);
      dot(g, INK, lid, EYE, 5, 1);
    } else {
      dot(g, INK, lid, startled ? EYE - 2 : EYE - 1, 5, 1);
    }
    if (L.lashes) dot(g, INK, outer, startled ? EYE - 3 : EYE - 2, 1, 1);
    if (!startled) dot(g, c.dark, x, EYE + 2, 4, 1);
  }
  const ink = L.browColor || mix(L.hair || '#3a2a1c', '#16121a', 0.4);
  for (const x of [16, 26]) {
    const left = x < CX;
    const y = (L.glasses ? 16 : 18) - (L.brow === 'high' || startled ? 1 : 0) - (L.brow === 'raised' && !left ? 2 : 0);
    dot(g, ink, x, y, 6, 1);
    if (L.brows === 'thick') dot(g, ink, left ? x + 1 : x, y - 1, 5, 1);
    else dot(g, ink, left ? x + 3 : x, y - 1, 3, 1);
  }
}

const RING = ['..opoop..', '.o.....p.', 'p.......o', 'o.......o', 'o.......p', 'p.......o', 'o.......o', '.p.....o.', '..oopoo..'];

function paintGlasses(g, L) {
  const frame = L.glassesColor || '#2a2320', inks = { o: frame, p: shade(frame, 1.5) };
  stamp(g, RING, 14, 17, inks);
  stamp(g, RING, 25, 17, inks, true);
  dot(g, frame, 23, 20, 2, 1);
  mirror(g, frame, 11, 20, 3, 1);
  for (const x of [16, 27]) {
    dot(g, 'rgba(255,255,255,0.32)', x, 19, 2, 1);
    dot(g, 'rgba(255,255,255,0.32)', x - 1, 20, 1, 1);
  }
}

function paintHat(g, L, shape) {
  const tone = L.hatColor || (L.hat === 'beret' ? '#b3263a' : L.hat === 'cap' ? '#2b4b8f' : '#17171d');
  const hi = shade(tone, 1.3), lo = shade(tone, 0.68), chin = chinOf(shape);
  if (L.hat === 'beret') {
    disc(g, tone, CX - 2, 9.5, 14, 5.5);
    disc(g, hi, CX - 6, 7.5, 5, 2);
    dot(g, lo, CX - 10, 14, 20, 1);
    dot(g, lo, CX + 2, 3, 1, 2);
  } else if (L.hat === 'cap') {
    for (let y = TOP - 3; y <= 14; y++) {
      const half = Math.round(halfAt(shape, Math.max(TOP, y + 2)) + 2);
      dot(g, tone, CX - half, y, half * 2, 1);
    }
    dot(g, hi, CX - 6, TOP - 2, 5, 1);
    dot(g, lo, CX - 14, 15, 28, 2);
    dot(g, shade(tone, 0.5), CX - 13, 17, 26, 1);
  } else if (L.hat === 'helmet') {
    for (let y = TOP - 3; y <= chin - 3; y++) {
      const half = Math.round(halfAt(shape, Math.min(chin, Math.max(TOP, y + 1))) + 2.5);
      dot(g, tone, CX - half, y, half * 2, 1);
    }
    dot(g, hi, CX - 7, TOP - 1, 6, 1);
    dot(g, '#2b3650', CX - 9, 18, 18, 7);
    dot(g, '#5b6f96', CX - 8, 19, 6, 1);
    dot(g, '#8a8d96', CX - 10, chin - 5, 20, 1);
  }
}

function paintHead(g, L, c, shape, S, at) {
  const chin = chinOf(shape), ear = Math.round(TOP + shape.ry);
  const helmet = L.hat === 'helmet';
  for (let y = TOP; y <= chin; y++) {
    const w = wide(shape, y);
    if (w <= 0) continue;
    const shadow = y > ear + 5 ? 3 : 2;
    dot(g, c.skin, CX - w, y, w * 2, 1);
    dot(g, c.dark, CX + w - shadow, y, shadow, 1);
    if (y >= chin - 1) dot(g, c.dark, CX - w, y, w * 2, 1);
    if (y > TOP + 4 && y < ear + 2) dot(g, c.light, CX - w + 2, y, 2, 1);
  }
  if (S.side < 2 && !helmet) {
    const w = wide(shape, ear);
    dot(g, c.skin, CX - w - 2, ear - 2, 2, 5);
    dot(g, c.skin, CX - w - 1, ear - 3, 1, 7);
    dot(g, c.dark, CX - w - 1, ear - 1, 1, 3);
    dot(g, c.dark, CX + w, ear - 2, 2, 5);
    dot(g, c.dark, CX + w, ear - 3, 1, 7);
    dot(g, c.deep, CX + w, ear - 1, 1, 3);
  }
  if (S.bald) {
    dot(g, c.light, CX - 6, TOP + 2, 5, 1);
    dot(g, c.light, CX - 7, TOP + 3, 2, 1);
  }

  mirror(g, c.blush, 15, 26, 3, 1);
  dot(g, c.dark, CX + 1, 23, 1, 3);
  dot(g, c.light, CX - 1, 23, 1, 3);
  dot(g, c.dark, CX - 2, 26, 4, 1);
  mirror(g, c.deep, CX - 2, 26, 1, 1);

  const bearded = L.beard && (L.beardStyle || 'full') !== 'stubble' && L.beardStyle !== 'moustache';
  if (L.beard) paintBeard(g, L, shape);
  paintMouth(g, L, c, bearded);
  if (!helmet) paintEyes(g, L, c);
  paintHair(g, L, c, shape, S, at);
  if (L.glasses && !helmet) paintGlasses(g, L);
  if (L.hat) paintHat(g, L, shape);
  if (L.shades === 'up') {
    // Sunglasses pushed up into the hair.
    mirror(g, '#17171d', 15, 9, 7, 4);
    mirror(g, '#454b63', 16, 10, 3, 1);
    dot(g, '#17171d', 22, 10, 4, 1);
    mirror(g, '#17171d', 12, 11, 3, 1);
  }
}

// ── A dog ────────────────────────────────────────────────────────────────────

function paintDog(g, L) {
  const coat = L.coat || '#d9a95b';
  const light = shade(coat, 1.18), dark = shade(coat, 0.8), deep = shade(coat, 0.62);
  disc(g, dark, CX, 47, 17, 9);                       // chest
  disc(g, deep, 10, 27, 6, 12);                       // ears, hanging
  disc(g, deep, 38, 27, 6, 12);
  disc(g, coat, CX, 21, 14, 14);
  disc(g, coat, CX, 9, 9, 6);                         // topknot
  disc(g, coat, 15, 29, 6, 6);
  disc(g, coat, 33, 29, 6, 6);
  disc(g, light, CX, 30, 8, 6);                       // muzzle
  // Curls, kept to where there is already dog.
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 150; i++) {
    const x = Math.floor(hash2(i, 1, 81) * FACE), y = Math.floor(hash2(i, 2, 82) * FACE);
    dot(g, i % 3 === 0 ? dark : light, x, y, 2, 1);
    if (i % 3) dot(g, i % 2 ? light : dark, x + 1, y + 1, 1, 1);
  }
  dot(g, 'rgba(12,12,28,0.2)', CX + 9, 0, 16, FACE);
  g.globalCompositeOperation = 'source-over';
  if (L.collar) {
    dot(g, L.collar, CX - 9, 39, 18, 3);
    dot(g, shade(L.collar, 0.7), CX - 9, 41, 18, 1);
    dot(g, '#e2c66a', CX - 1, 39, 3, 3);
    dot(g, L.collar, CX, 40, 1, 1);
  }
  mirror(g, '#1b1416', 17, 20, 3, 3);                 // eyes, under a fringe
  mirror(g, '#ffffff', 17, 20, 1, 1);
  mirror(g, light, 16, 18, 5, 1);
  mirror(g, light, 18, 19, 2, 1);
  dot(g, '#1b1416', CX - 2, 26, 4, 3);                // nose
  dot(g, '#4a4048', CX - 2, 26, 2, 1);
  dot(g, '#1b1416', CX - 1, 29, 2, 2);
  mirror(g, '#1b1416', CX - 4, 31, 3, 1);
  dot(g, '#e8748a', CX - 2, 32, 4, 5);                // and a tongue
  dot(g, '#f29aab', CX - 2, 32, 1, 4);
  dot(g, '#c95a70', CX, 33, 1, 3);
}

// ── Putting it together ──────────────────────────────────────────────────────

function portrait(L) {
  const canvas = sheet(FACE, FACE);
  const g = canvas.getContext('2d');
  backdrop(g, L.backdrop || mix('#262a4a', L.shirt || L.coat || '#5b6ee1', 0.22));
  if (L.coat) {
    const dog = sheet(FACE, FACE);
    paintDog(dog.getContext('2d'), L);
    g.drawImage(outline(rim(dog)), 0, 0);
    return canvas;
  }
  const c = tones(L), shape = SHAPES[L.face] || SHAPES.oval, S = HAIR[L.hairStyle] || HAIR.short;
  // Someone too tall for the frame stands with the top of their head out of it.
  const lift = L.portrait === 'low' ? 6 : 0;
  const body = sheet(FACE, FACE), head = sheet(FACE, FACE);
  const bodyInk = body.getContext('2d'), headInk = head.getContext('2d');
  bodyInk.translate(0, -lift);
  headInk.translate(0, -lift);
  paintBody(bodyInk, L, c, S, shape);
  paintHead(headInk, L, c, shape, S, hairMask(shape, S));
  g.drawImage(outline(rim(body)), 0, 0);
  g.drawImage(outline(rim(head)), 0, 0);
  return canvas;
}

const made = new WeakMap();
const NOBODY = {};

/** Paints someone's portrait onto a canvas. Each face is worked out once and kept. */
export function paintPortrait(canvas, look) {
  const L = look || NOBODY;
  if (!made.has(L)) made.set(L, portrait(L));
  if (canvas.width !== FACE || canvas.height !== FACE) canvas.width = canvas.height = FACE;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, FACE, FACE);
  ctx.drawImage(made.get(L), 0, 0);
}
