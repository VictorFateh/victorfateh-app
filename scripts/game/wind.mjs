/**
 * wind.mjs
 *
 * The wind over the town. It blows one way, a little south of east, and comes
 * in slow bands that travel across the map, so trees that stand together move
 * together and a gust can be watched rolling down a street.
 *
 * Everything here is a plain function of place and time. Nothing is stored
 * between frames, so the same moment always looks the same, and a clock that
 * stands still (reduced motion) gives a town that stands still.
 */

import { hash2 } from './world.mjs';

/** The way the wind blows, as a unit vector, and how fast its bands travel (pixels a second). */
export const WIND = { x: 0.94, y: 0.34 };
export const WIND_SPEED = 46;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Smooth 0..1 noise along a line. */
function wave(v, seed) {
  const i = Math.floor(v), f = v - i, s = f * f * (3 - 2 * f);
  const a = hash2(i, seed, 71), b = hash2(i + 1, seed, 71);
  return a + (b - a) * s;
}

/**
 * How hard the wind blows at a place, from −1 (a lull, things spring back) to 1
 * (a full gust). The bands lie across the wind, bent a little so they do not
 * look ruled, and move with it.
 */
export function gust(x, y, time) {
  const along = x * WIND.x + y * WIND.y, across = y * WIND.x - x * WIND.y;
  const p = (along - time * WIND_SPEED) / 170 + wave(across / 230, 3) * 0.8;
  const v = wave(p, 1) * 0.7 + wave(p * 2.7 + 11, 2) * 0.3;
  return clamp((v - 0.5) * 3.2, -1, 1);
}

/**
 * How far, in pixels, the top of something rooted at (x, y) is pushed over:
 * `reach` is the most a gust moves it. It leans with the wind, springs back a
 * little in a lull, and trembles on its own beat. Still when time is 0.
 */
export function sway(x, y, time, reach) {
  if (!time) return 0;
  const g = gust(x, y, time), h = hash2(x, y, 23);
  const flutter = Math.sin(time * (2.2 + h * 1.8) + h * 40) * (0.1 + 0.2 * Math.abs(g));
  return reach * (0.3 + 0.7 * g + flutter);
}

/** Puts a moving thing on the finest grid the screen can show: `sub` screen pixels to one game pixel. */
export const snap = (v, sub = 1) => Math.round(v * sub) / sub;
