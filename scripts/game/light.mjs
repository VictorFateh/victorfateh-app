/**
 * light.mjs
 *
 * Weather and light. The town is painted in daylight, and this file says what
 * the hour does to it. For most of the day that is very little: a faint wash
 * of colour (cool early, warm late in the afternoon), the shadows of clouds
 * sliding over the ground, and a shower when the weather calls for one.
 *
 * As evening comes on, the picture is multiplied by a light map (blue where
 * nothing shines, clear under a lamp or beside a lit window), then the glow of
 * every light, and its reflection on a wet street, is added back on top. Rain,
 * mist and chimney smoke go in between, so the light falls on them too.
 *
 * Both maps are made once, from the list of lights terrain.mjs collects while
 * it paints, and their soft edges are dithered into a few flat steps.
 */

import { hash2 } from './world.mjs';
import { rgb, sheet, posterize, bayer, radial } from './pixels.mjs';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const ease = t => t * t * (3 - 2 * t);
const mod = (v, n) => ((v % n) + n) % n;

// The colour everything takes at each time of day, and how far the lamps have taken over (0 to 1).
// Minutes since midnight. Dusk stops well short of black: you can always see where you are going.
const SKY = [
  [0, [98, 106, 158], 1],
  [300, [98, 106, 158], 1],
  [390, [224, 198, 202], 0.4],
  [480, [255, 243, 228], 0],
  [600, [255, 250, 240], 0],
  [780, [255, 255, 255], 0],
  [960, [255, 250, 236], 0],
  [1080, [255, 239, 212], 0],
  [1140, [255, 228, 196], 0.1],
  [1200, [242, 194, 180], 0.45],
  [1260, [164, 164, 204], 0.82],
  [1320, [110, 118, 170], 1],
  [1440, [98, 106, 158], 1],
];

/** The light at a time of day: `tint` is the colour of the air, `night` how much the lamps count. */
export function skyAt(minutes = 720) {
  const m = mod(minutes, 1440);
  let i = 1;
  while (i < SKY.length - 1 && SKY[i][0] < m) i++;
  const [m0, c0, n0] = SKY[i - 1], [m1, c1, n1] = SKY[i];
  const t = m1 > m0 ? clamp((m - m0) / (m1 - m0), 0, 1) : 0;
  return { tint: c0.map((v, k) => v + (c1[k] - v) * t), night: n0 + (n1 - n0) * t };
}

function blank(w, h) {
  const canvas = sheet(w, h);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  return [canvas, ctx];
}

/** A small ready-made light, for things that move. */
function lightSprite(w, h, paint, steps = 6) {
  const [canvas, ctx] = blank(w, h);
  ctx.globalCompositeOperation = 'lighter';
  paint(ctx);
  return posterize(canvas, steps);
}

/** Smooth noise that repeats every `period`, so a sheet of it can be tiled. */
function loopNoise(x, y, period, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = ease(fx), sy = ease(fy);
  const v = (i, j) => hash2(mod(x0 + i, period), mod(y0 + j, period), seed);
  const a = v(0, 0), b = v(1, 0), c = v(0, 1), d = v(1, 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** A tile of soft patches with dithered edges: mist in one colour, the shadow of a cloud in another. */
function patchSheet(size, [r, g, b], seed, cut) {
  const canvas = sheet(size, size);
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size), px = image.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = loopNoise(x / 48, y / 24, size / 48, seed) * 0.62 + loopNoise(x / 16, y / 8, size / 16, seed + 2) * 0.38;
      const a = clamp((n - cut) / 0.3, 0, 1);
      const i = (y * size + x) * 4;
      px[i] = r;
      px[i + 1] = g;
      px[i + 2] = b;
      px[i + 3] = Math.min(255, Math.floor(a * 4 + bayer(x, y)) * 64);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Makes the air for one town. `scene` is what paintGround returned.
 */
export function createAir(scene) {
  const { ground, lights, chimneys, roofed, wet } = scene;
  const W = ground.width, H = ground.height;
  const [lightMap, lm] = blank(W, H);
  const [glowMap, gm] = blank(W, H);
  const of = kind => lights.filter(l => l.kind === kind);

  lm.globalCompositeOperation = 'lighter';
  for (const l of of('pool')) radial(lm, l.x, l.y, l.r, l.color, l.k, l.squash);
  posterize(lightMap, 10);
  lm.globalCompositeOperation = 'source-over';
  for (const l of of('pane')) {
    lm.fillStyle = l.color;
    lm.fillRect(l.x, l.y, l.w, l.h);
  }

  gm.globalCompositeOperation = 'lighter';
  for (const l of of('halo')) radial(gm, l.x, l.y, l.r, l.color, l.k);
  posterize(glowMap, 9);
  // Reflections: a broken column of light on anything wet below (or, from a bridge rail, above) its source.
  for (const l of of('streak')) {
    const [r, g, b] = rgb(l.color);
    const x = Math.round(l.x), step = l.up ? -1 : 1;
    for (let d = 0; d < l.len; d++) {
      const y = Math.round(l.y) + d * step;
      if (!wet(x, y) || hash2(x, y >> 1, 3) < 0.3) continue;
      const fade = Math.pow(1 - d / l.len, 1.4) * l.k;
      const wide = hash2(x, y, 4) < 0.35 ? 3 : 2, shift = Math.round((hash2(x, y, 5) - 0.5) * 2.4);
      gm.fillStyle = `rgba(${r},${g},${b},${fade.toFixed(3)})`;
      gm.fillRect(x - 1 + shift, y, wide, 1);
    }
  }

  const tvs = of('tv'), beacons = of('beacon');
  const mist = patchSheet(192, [200, 212, 232], 7, 0.5);
  const cloud = patchSheet(192, [22, 32, 62], 21, 0.54);
  const beam = lightSprite(60, 84, g => {
    radial(g, 30, 30, 30, '#fff4d8', 0.85, 1.7);
    radial(g, 30, 14, 14, '#fffbe8', 0.6);
  });
  const selfPool = lightSprite(72, 56, g => radial(g, 36, 28, 36, '#dfe8ff', 0.4, 0.78), 8);
  const tvPool = lightSprite(56, 44, g => radial(g, 28, 22, 28, '#8fb6ff', 0.6, 0.78), 7);
  const redHalo = lightSprite(26, 26, g => radial(g, 13, 13, 13, '#ff4a40', 0.9), 5);
  const tailGlow = lightSprite(12, 12, g => radial(g, 6, 6, 6, '#ff3b30', 0.75), 5);
  const headGlow = lightSprite(12, 12, g => radial(g, 6, 6, 6, '#fff4d8', 0.7), 5);
  const scratch = new Map(), shades = new Map();

  function pad(w, h) {
    const key = `${w}x${h}`;
    if (!scratch.has(key)) {
      if (scratch.size > 3) scratch.clear();
      scratch.set(key, sheet(w, h));
    }
    return scratch.get(key);
  }

  /** Dark corners, to pull the eye to the middle of the screen. Barely there by day. */
  function vignette(w, h) {
    const key = `${w}x${h}`;
    if (!shades.has(key)) {
      if (shades.size > 3) shades.clear();
      const canvas = sheet(w, h);
      const ctx = canvas.getContext('2d');
      const reach = Math.hypot(w, h) / 2;
      const g = ctx.createRadialGradient(w / 2, h / 2, reach * 0.48, w / 2, h / 2, reach * 1.04);
      g.addColorStop(0, 'rgba(6,7,18,0)');
      g.addColorStop(1, 'rgba(6,7,18,0.56)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      shades.set(key, posterize(canvas, 12, true));
    }
    return shades.get(key);
  }

  /** Copies the part of a town-sized picture that the camera can see. */
  function blit(ctx, image, cam, w, h) {
    const sx = Math.max(0, cam.x), sy = Math.max(0, cam.y);
    const sw = Math.min(W - sx, w - (sx - cam.x)), sh = Math.min(H - sy, h - (sy - cam.y));
    if (sw > 0 && sh > 0) ctx.drawImage(image, sx, sy, sw, sh, sx - cam.x, sy - cam.y, sw, sh);
  }

  /** Keeps the weather out of anywhere with a roof. */
  function outdoors(ctx, cam, w, h) {
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    for (const r of roofed) ctx.rect(r.x - cam.x, r.y - cam.y, r.w, r.h);
    ctx.clip('evenodd');
  }

  function smoke(ctx, cam, w, h, t, strength) {
    for (const c of chimneys) {
      if (c.x < cam.x - 30 || c.x > cam.x + w + 30 || c.y < cam.y - 4 || c.y > cam.y + h + 40) continue;
      for (let i = 0; i < 5; i++) {
        const age = mod(t * 0.2 + i / 5 + hash2(c.x, c.y, 2), 1);
        const x = c.x - cam.x - age * 13 + Math.sin(age * 7 + i) * 1.5, y = c.y - cam.y - age * 22;
        const size = 2 + Math.round(age * 4);
        ctx.fillStyle = `rgba(214,220,232,${((1 - age) * 0.34 * strength).toFixed(3)})`;
        ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size - 1);
      }
    }
  }

  /** Lays a tiled sheet over the ground, sliding with the wind. `zoom` draws it larger and blockier. */
  function drift(ctx, image, cam, w, h, t, layers, zoom = 1) {
    const size = image.width * zoom;
    for (const [speedX, speedY, lag, strength] of layers) {
      if (strength <= 0.004) continue;
      const ox = mod(cam.x * lag - t * speedX, size), oy = mod(cam.y * lag - t * speedY + (lag < 1 ? 70 : 0), size);
      ctx.globalAlpha = strength;
      for (let y = -oy; y < h; y += size) for (let x = -ox; x < w; x += size) ctx.drawImage(image, Math.round(x), Math.round(y), size, size);
    }
    ctx.globalAlpha = 1;
  }

  function rainfall(ctx, cam, w, h, t, strength) {
    const spanX = w + 48, spanY = h + 48;
    for (let layer = 0; layer < 2; layer++) {
      const count = Math.round((w * h) / (layer ? 3400 : 2100));
      const speed = layer ? 340 : 235, len = layer ? 3 : 2, near = layer ? 1.12 : 0.9;
      ctx.fillStyle = `rgba(208,226,255,${(strength * (layer ? 0.5 : 0.32)).toFixed(3)})`;
      for (let i = 0; i < count; i++) {
        const x = Math.round(mod(hash2(i, layer, 1) * spanX - t * speed * 0.24 - cam.x * near, spanX)) - 24;
        const y = Math.round(mod(hash2(i, layer, 2) * spanY + t * speed * (0.85 + hash2(i, layer, 3) * 0.3) - cam.y * near, spanY)) - 24;
        ctx.fillRect(x, y, 1, len);
        ctx.fillRect(x - 1, y + len, 1, len);
      }
    }
  }

  return {
    /**
     * What lies on the ground: the shadows of clouds by day, mist after dark.
     * It goes down before anything that stands up is drawn, so that people
     * and trees stay sharp in front of it.
     */
    under(ctx, cam, w, h, { minutes, time = 0, rain = 0 } = {}) {
      const { night } = skyAt(minutes);
      const day = 1 - night;
      ctx.save();
      outdoors(ctx, cam, w, h);
      ctx.imageSmoothingEnabled = false;
      // Clouds thicken when it rains and thin out to nothing in the dark.
      drift(ctx, cloud, cam, w, h, time, [[7, 1.6, 1, (0.13 + 0.1 * rain) * day]], 2);
      drift(ctx, mist, cam, w, h, time, [[5, 1.2, 1, 0.2 * night], [-3, 0.7, 0.85, 0.13 * night]]);
      ctx.restore();
    },

    /**
     * Lights a finished frame for a time of day. `minutes` is the clock, `rain`
     * how hard it is coming down (0 to 1), and `lights` the ones that come and
     * go: { kind: 'car', x, y, dir }, { kind: 'self', x, y } and { kind: 'pane', x, y, w, h }.
     */
    apply(ctx, cam, w, h, { minutes, time = 0, lights: moving = [], rain = 0, calm = false } = {}) {
      const { tint, night } = skyAt(minutes);
      const dark = night > 0.01;

      ctx.save();
      outdoors(ctx, cam, w, h);
      if (night > 0.2) smoke(ctx, cam, w, h, time, night);
      if (rain > 0) rainfall(ctx, cam, w, h, time, 0.75 * rain);
      ctx.restore();

      // A shower takes a little of the light out of the day, and cools it.
      const dull = rain * (1 - night);
      const air = [tint[0] * (1 - 0.15 * dull), tint[1] * (1 - 0.11 * dull), tint[2] * (1 - 0.06 * dull)];
      if (dark || air.some(v => v < 252)) {
        const canvas = pad(w, h), g = canvas.getContext('2d');
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.fillStyle = `rgb(${air.map(Math.round).join(',')})`;
        g.fillRect(0, 0, w, h);
        if (dark) {
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = night;
          blit(g, lightMap, cam, w, h);
          for (const l of moving) {
            if (l.kind === 'car') {
              g.globalAlpha = night * 0.9;
              const x = Math.round(l.x - cam.x - 30), y = Math.round(l.y - cam.y);
              if (l.dir > 0) {
                g.drawImage(beam, x, y - 6);
              } else {
                g.save();
                g.translate(0, y + 6);
                g.scale(1, -1);
                g.drawImage(beam, x, 0);
                g.restore();
              }
            } else if (l.kind === 'self') {
              g.globalAlpha = night;
              g.drawImage(selfPool, Math.round(l.x - cam.x - 36), Math.round(l.y - cam.y - 32));
            } else if (l.kind === 'pane') {
              g.globalAlpha = night;
              g.fillStyle = '#ffffff';
              g.fillRect(Math.round(l.x - cam.x), Math.round(l.y - cam.y), l.w, l.h);
            }
          }
          if (!calm) {
            for (const tv of tvs) {
              const x = tv.x - cam.x, y = tv.y - cam.y;
              if (x < -60 || x > w + 60 || y < -60 || y > h + 60) continue;
              g.globalAlpha = night * (0.25 + 0.75 * hash2(Math.floor(time * 7), tv.x + tv.y, 6));
              g.drawImage(tvPool, Math.round(x + tv.w / 2 - 28), Math.round(y + tv.h + 4));
            }
          }
          g.globalAlpha = 1;
        }
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(canvas, 0, 0);
        ctx.restore();
      }

      ctx.save();
      if (dark) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = night;
        blit(ctx, glowMap, cam, w, h);
        ctx.globalAlpha = 0.1 * night;                    // light hanging in the evening air
        blit(ctx, lightMap, cam, w, h);
        ctx.globalAlpha = clamp(night * 1.6, 0, 1);
        for (const l of moving) {
          if (l.kind !== 'car') continue;
          const x = Math.round(l.x - cam.x), y = Math.round(l.y - cam.y);
          ctx.drawImage(headGlow, x - 10, y + l.dir * 12 - 6);
          ctx.drawImage(headGlow, x - 2, y + l.dir * 12 - 6);
          ctx.drawImage(tailGlow, x - 10, y - l.dir * 12 - 6);
          ctx.drawImage(tailGlow, x - 2, y - l.dir * 12 - 6);
        }
        for (const b of beacons) {
          if (!calm && mod(time + hash2(b.x, b.y, 7) * 2, 1.7) > 0.5) continue;
          ctx.drawImage(redHalo, Math.round(b.x - cam.x - 13), Math.round(b.y - cam.y - 13));
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      if (rain > 0) {
        outdoors(ctx, cam, w, h);
        rainfall(ctx, cam, w, h, time, 0.26 * rain);
      }
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.14 + 0.86 * night;
      ctx.drawImage(vignette(w, h), 0, 0);
      ctx.restore();
    },
  };
}
