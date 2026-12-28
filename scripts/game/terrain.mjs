/**
 * terrain.mjs
 *
 * The town itself, painted once as it looks on a bright day: lawns, pavements
 * with their planting strips, streets with their paint and patches, the river,
 * the woods and every building. The things that line a street (trees, poles
 * and their wires, signs, bins, bike racks) are set out here too, by rule, so a
 * map only has to say where the streets and the buildings are.
 *
 * What only shows after dark goes on a second picture the same size: windows
 * lit from inside, and the glow on the walls round them. drawScene lays it
 * over the first as evening comes on, and light.mjs does the rest. While
 * painting, each thing that shines adds itself to a list of lights for that
 * file to use.
 *
 *   pool    light falling on the ground          { x, y, r, color, k, squash }
 *   pane    a surface that is itself bright      { x, y, w, h, color }
 *   halo    the haze round something bright      { x, y, r, color, k }
 *   shine   the same round a window or a door, painted on the walls here so that
 *           whoever stands in front of the glass is not lost in it
 *   streak  its reflection on a wet surface      { x, y, len, color, k }
 *   tv      a window that flickers               { x, y, w, h }
 *   beacon  a light that blinks                  { x, y, color }
 */

import { TILE as T, hash2, doorStep, propTiles } from './world.mjs';
import { dot, shade, mix, disc, stamp, outline, sheet, bayer, posterize, radial, drawText, textWidth } from './pixels.mjs';
import { skyAt } from './light.mjs';
import { WIND, gust, sway, snap } from './wind.mjs';

const WARM = '#ffb866', AMBER = '#ffcf7d', COOL = '#cfe2ff', TV = '#8fb6ff', LED = '#e4edff';

/** Shadows in daylight lean blue. */
const dim = a => `rgba(14,22,40,${a})`;

const at = (map, x, y) => (y >= 0 && y < map.h && x >= 0 && x < map.w ? map.rows[y][x] : null);
const roadish = ch => ch === '=' || ch === '#';
const WET = new Set([':', '=', '#', '~', 'd']);

/** Smooth 0..1 noise, for patches of lighter and darker ground. */
function noise(x, y, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed), c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function speckle(ctx, x, y, colors, count, seed) {
  for (let i = 0; i < count; i++) {
    const a = hash2(x * 3 + i, y * 5 - i, seed + i), b = hash2(y * 7 + i, x * 2 + i, seed + 31 + i);
    dot(ctx, colors[i % colors.length], x * T + Math.floor(a * T), y * T + Math.floor(b * T));
  }
}

/** Fills a tile in 4×4 blocks, each picking a tone from noise, with dithered edges between tones. */
function patches(ctx, x, y, tones, scale, seed) {
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const n = noise((x * 4 + i) / scale, (y * 4 + j) / scale, seed) * tones.length;
      const pick = Math.min(tones.length - 1, Math.floor(n + (bayer(x * 4 + i, y * 4 + j) - 0.5) * 0.9));
      dot(ctx, tones[Math.max(0, pick)], x * T + i * 4, y * T + j * 4, 4, 4);
    }
  }
}

const LITTER = ['#8a6c3e', '#9c7c48', '#6f7a3e', '#7d5f38'];

/** Twigs and old needles, thicker the more trees stand near. */
function litter(ctx, map, x, y, most) {
  let trees = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ('T^'.includes(at(map, x + i, y + j) || ' ')) trees++;
  const count = Math.min(most, trees);
  for (let i = 0; i < count; i++) {
    const lx = x * T + Math.floor(hash2(x + i, y, 71) * 15), ly = y * T + Math.floor(hash2(x, y + i, 72) * 15);
    dot(ctx, LITTER[Math.floor(hash2(x + i, y - i, 73) * LITTER.length)], lx, ly, hash2(lx, ly, 74) < 0.4 ? 2 : 1, 1);
  }
}

// ── What is where ────────────────────────────────────────────────────────────

const NORTH = 1, EAST = 2, SOUTH = 3, WEST = 4, CORNER = 5, PLAZA = 6;

function runLength(map, x, y, dx, dy) {
  let n = 1;
  for (let s = 1; roadish(at(map, x + dx * s, y + dy * s)); s++) n++;
  for (let s = 1; roadish(at(map, x - dx * s, y - dy * s)); s++) n++;
  return n;
}

function lanesBefore(map, x, y, dx, dy) {
  let n = 0;
  for (let s = 1; roadish(at(map, x - dx * s, y - dy * s)); s++) n++;
  return n;
}

/**
 * Reads the map once and notes, tile by tile, what the painters need to know:
 * where streets cross, where people cross them, which way each pavement faces
 * its street, and whether it is in the busy part of town (shops and towers
 * near, so paved from wall to kerb) or a quiet one (a strip of grass along the
 * kerb). `taken` is every tile that has to be left clear.
 */
function survey(map, world) {
  const size = map.w * map.h, buildings = world.buildings || [];
  const index = (x, y) => y * map.w + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h;
  const road = (x, y) => roadish(at(map, x, y));
  const junction = new Uint8Array(size), crossing = new Uint8Array(size);
  const side = new Uint8Array(size), hard = new Uint8Array(size), truss = new Uint8Array(size);
  const steel = new Array(size).fill(null);

  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      if (!road(x, y)) continue;
      const across = runLength(map, x, y, 1, 0), down = runLength(map, x, y, 0, 1);
      if (across === down || Math.min(across, down) > 4) junction[index(x, y)] = 1;
    }
  }
  const meets = (x, y) => inside(x, y) && junction[index(x, y)] === 1;
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const i = index(x, y), ch = map.rows[y][x];
      if (roadish(ch) && !junction[i]) {
        const eastWest = runLength(map, x, y, 1, 0) > runLength(map, x, y, 0, 1);
        if (eastWest ? meets(x - 1, y) || meets(x + 1, y) : meets(x, y - 1) || meets(x, y + 1)) crossing[i] = eastWest ? 2 : 1;
      }
      if (ch !== ':') continue;
      const n = road(x, y - 1), e = road(x + 1, y), s = road(x, y + 1), w = road(x - 1, y);
      const count = n + e + s + w;
      if (count > 1) side[i] = CORNER;
      else if (count === 1) side[i] = n ? NORTH : e ? EAST : s ? SOUTH : WEST;
      else if (!road(x - 1, y - 1) && !road(x + 1, y - 1) && !road(x - 1, y + 1) && !road(x + 1, y + 1)) side[i] = PLAZA;
      let best = 99, town = false;
      for (const b of buildings) {
        const d = Math.max(b.x - x, x - (b.x + b.w - 1), b.y - y, y - (b.y + b.h - 1), 0);
        if (d > 5) continue;
        const busy = b.kind === 'shop' || b.kind === 'tower' || b.kind === 'cart';
        if (d < best || (d === best && busy)) { best = d; town = busy; }
      }
      hard[i] = town ? 1 : 0;
    }
  }

  for (const b of world.bridges || []) {
    for (let y = b.y; y < b.y + b.h; y++) {
      for (let x = b.x; x < b.x + b.w; x++) {
        if (!inside(x, y)) continue;
        steel[index(x, y)] = b.steel || null;
        truss[index(x, y)] = b.truss ? 1 : 0;
      }
    }
  }

  const taken = new Set();
  const keep = (x, y, room = 1) => {
    for (let j = -room; j <= room; j++) for (let i = -room; i <= room; i++) if (inside(x + i, y + j)) taken.add(index(x + i, y + j));
  };
  for (const b of buildings) if (b.door != null) { const s = doorStep(b); keep(s.x, s.y); }
  for (const a of world.actors || []) {
    if (a.window) continue;
    if (a.prop) propTiles(a).forEach(([x, y]) => keep(x, y, 0));
    else keep(Math.floor(a.x || 0), Math.floor(a.y || 0));
  }
  for (const item of world.items || []) keep(item.x, item.y);
  if (world.start) keep(world.start.x, world.start.y);

  return { junction, crossing, side, hard, steel, truss, taken, index };
}

// ── Ground ───────────────────────────────────────────────────────────────────

const GRASS = ['#5d9a4b', '#66a352', '#70ad59', '#7ab761'];

function lawn(ctx, x, y) {
  patches(ctx, x, y, GRASS, 9, 1);
  speckle(ctx, x, y, ['#4f8a41', '#8cc66d', '#568f45', '#84be67'], 7, 1);
}

function grass(ctx, map, x, y) {
  lawn(ctx, x, y);
  const roll = hash2(x, y, 9);
  const gx = x * T + 3 + Math.floor(hash2(x, y, 10) * 9), gy = y * T + 5 + Math.floor(hash2(x, y, 11) * 8);
  if (roll < 0.07) {
    // A tuft of longer grass.
    dot(ctx, '#437a39', gx, gy, 1, 3);
    dot(ctx, '#93cc72', gx + 1, gy - 1, 1, 3);
    dot(ctx, '#437a39', gx + 2, gy + 1, 1, 2);
  } else if (roll < 0.12) {
    dot(ctx, '#f3da4c', gx, gy);                      // dandelions
    dot(ctx, '#f3da4c', gx + 3, gy + 2);
  } else if (roll < 0.15) {
    dot(ctx, '#f1f4e6', gx, gy);                      // clover
    dot(ctx, '#f1f4e6', gx + 2, gy - 2);
    dot(ctx, '#f1f4e6', gx + 4, gy + 1);
  }
  litter(ctx, map, x, y, 3);
}

function puddle(ctx, puddles, x, y, deep, sky, seed) {
  const cx = x * T + 5 + Math.floor(hash2(x, y, seed) * 6), cy = y * T + 6 + Math.floor(hash2(x, y, seed + 1) * 5);
  const rx = 3 + Math.floor(hash2(x, y, seed + 2) * 3), ry = 1.6 + hash2(x, y, seed + 3) * 1.2;
  disc(ctx, deep, cx, cy, rx + 1, ry + 0.8);
  disc(ctx, sky, cx, cy, rx, ry);
  dot(ctx, shade(sky, 1.2), cx - rx + 1, cy - 1, 2, 1);
  puddles.push({ x: cx, y: cy, rx });
}

const WALK = ['#cdcac2', '#d3d0c8', '#c8c5bd'];
const JOINT = '#adaaa2', KERB = '#e9e6de', KERB_FACE = '#9b988f', MOSS = '#86a25e';

/** A stretch of poured concrete, a little stained. Returns the tone it used. */
function concrete(ctx, x, y, x0, y0, w, h) {
  const tone = WALK[Math.floor(hash2(x, y, 2) * WALK.length)];
  dot(ctx, tone, x0, y0, w, h);
  for (let i = 0; i < 5; i++) {
    const a = hash2(x * 3 + i, y * 5 - i, 20 + i), b = hash2(y * 7 + i, x * 2 + i, 51 + i);
    dot(ctx, shade(tone, i % 2 ? 0.93 : 1.05), x0 + Math.floor(a * w), y0 + Math.floor(b * h), i ? 1 : 2, 1);
  }
  return tone;
}

/** Kerbs, where the pavement meets a street. */
function kerbs(ctx, map, x, y) {
  const px = x * T, py = y * T;
  if (roadish(at(map, x, y - 1))) dot(ctx, KERB, px, py, T, 2);
  if (roadish(at(map, x - 1, y))) dot(ctx, KERB, px, py, 2, T);
  if (roadish(at(map, x, y + 1))) { dot(ctx, KERB, px, py + T - 3, T, 2); dot(ctx, KERB_FACE, px, py + T - 1, T, 1); }
  if (roadish(at(map, x + 1, y))) { dot(ctx, KERB, px + T - 3, py, 2, T); dot(ctx, KERB_FACE, px + T - 1, py, 1, T); }
}

const BRICK = ['#b5745c', '#bd7d63', '#aa6b55', '#c58a6e'];

/** A square paved in brick, the way the middle of town is. Courses run on from tile to tile. */
function brick(ctx, x, y) {
  const px = x * T, py = y * T;
  dot(ctx, '#93614f', px, py, T, T);
  for (let r = 0; r < 4; r++) {
    const course = y * 4 + r, off = (course % 2) * 4;
    for (let m = -1; m < 3; m++) {
      const bx = px + m * 8 + off, x0 = Math.max(px, bx), x1 = Math.min(px + T, bx + 7);
      if (x1 > x0) dot(ctx, BRICK[Math.floor(hash2(x * 2 + m, course, 33) * BRICK.length)], x0, py + r * 4, x1 - x0, 3);
    }
  }
}

/** The yellow pad of bumps where a corner slopes down to the street. */
function ramp(ctx, map, x, y) {
  const px = x * T, py = y * T;
  const rx = roadish(at(map, x + 1, y)) ? px + 8 : roadish(at(map, x - 1, y)) ? px + 3 : px + 5;
  const ry = roadish(at(map, x, y + 1)) ? py + 8 : roadish(at(map, x, y - 1)) ? py + 3 : py + 5;
  dot(ctx, '#e3b63c', rx, ry, 5, 5);
  for (let j = 0; j < 5; j += 2) for (let i = 0; i < 5; i += 2) dot(ctx, '#c39a2e', rx + i, ry + j);
}

function paving(ctx, map, plan, x, y) {
  const px = x * T, py = y * T, i = plan.index(x, y);
  const kind = plan.side[i];
  if (kind === PLAZA) return brick(ctx, x, y);
  if (plan.hard[i] || kind === CORNER || kind === 0) {
    // Concrete from wall to kerb, scored into squares.
    concrete(ctx, x, y, px, py, T, T);
    dot(ctx, JOINT, px + 7, py, 1, T);
    dot(ctx, JOINT, px + T - 1, py, 1, T);
    dot(ctx, JOINT, px, py + 7, T, 1);
    dot(ctx, JOINT, px, py + T - 1, T, 1);
    if (hash2(x, y, 26) < 0.25) dot(ctx, MOSS, px + 2 + Math.floor(hash2(x, y, 27) * 10), py + T - 1, 3, 1);
    kerbs(ctx, map, x, y);
    if (kind === CORNER) ramp(ctx, map, x, y);
    if (kind === 0) {
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        if (roadish(at(map, x + dx, y + dy))) dot(ctx, KERB, dx < 0 ? px : px + T - 3, dy < 0 ? py : py + T - 3, 3, 3);
      }
    }
    return;
  }
  // A quiet street: a strip of grass between the walk and the kerb.
  lawn(ctx, x, y);
  const far = kind === NORTH || kind === WEST ? 7 : 0;
  if (kind === NORTH || kind === SOUTH) {
    const tone = concrete(ctx, x, y, px, py + far, T, 9);
    dot(ctx, JOINT, px + 7, py + far, 1, 9);
    dot(ctx, JOINT, px + T - 1, py + far, 1, 9);
    dot(ctx, shade(tone, 0.88), px, kind === SOUTH ? py + 8 : py + 7, T, 1);
    if (hash2(x, y, 26) < 0.35) dot(ctx, MOSS, px + (hash2(x, y, 27) < 0.5 ? 7 : T - 1), py + far + 1 + Math.floor(hash2(x, y, 28) * 6), 1, 2);
  } else {
    const tone = concrete(ctx, x, y, px + far, py, 9, T);
    dot(ctx, JOINT, px + far, py + 7, 9, 1);
    dot(ctx, JOINT, px + far, py + T - 1, 9, 1);
    dot(ctx, shade(tone, 0.88), kind === EAST ? px + 8 : px + 7, py, 1, T);
    if (hash2(x, y, 26) < 0.35) dot(ctx, MOSS, px + far + 1 + Math.floor(hash2(x, y, 28) * 6), py + (hash2(x, y, 27) < 0.5 ? 7 : T - 1), 2, 1);
  }
  kerbs(ctx, map, x, y);
}

/** Lane lines follow the long direction of a road and stop at junctions and crossings. */
function laneMarks(ctx, map, plan, x, y) {
  const i = plan.index(x, y);
  if (plan.junction[i] || plan.crossing[i]) return;
  const px = x * T, py = y * T;
  const across = runLength(map, x, y, 1, 0), down = runLength(map, x, y, 0, 1);
  const eastWest = across > down;
  const lanes = eastWest ? down : across;
  const lane = eastWest ? lanesBefore(map, x, y, 0, 1) : lanesBefore(map, x, y, 1, 0);
  if (lane === lanes - 1) return;
  const middle = lanes % 2 === 0 && lane === lanes / 2 - 1;
  const solid = middle && lanes > 2;
  const color = middle ? '#e3b83e' : '#e6e7ea';
  const worn = (ox, oy) => hash2(px + ox, py + oy, 41) < 0.1;
  const run = (ox, oy, n, alongX) => {
    for (let s = 0; s < n; s++) {
      const dx = alongX ? ox + s : ox, dy = alongX ? oy : oy + s;
      if (!worn(dx, dy)) dot(ctx, color, px + dx, py + dy);
    }
  };
  if (eastWest) {
    if (solid) { run(0, T - 2, T, true); run(0, T, T, true); }
    else if (x % 2 === 0) run(3, T - 1, 10, true);
  } else if (solid) {
    run(T - 2, 0, T, false);
    run(T, 0, T, false);
  } else if (y % 2 === 0) {
    run(T - 1, 3, 10, false);
  }
}

/** A ladder of white bars where people cross. */
function crosswalk(ctx, plan, x, y) {
  const kind = plan.crossing[plan.index(x, y)];
  if (!kind) return;
  const px = x * T, py = y * T;
  for (let bar = 1; bar < T; bar += 4) {
    for (let s = 0; s < 10; s++) {
      for (let thick = 0; thick < 2; thick++) {
        const qx = px + (kind === 1 ? bar + thick : 3 + s), qy = py + (kind === 1 ? 3 + s : bar + thick);
        if (hash2(qx, qy, 43) > 0.07) dot(ctx, '#ecedef', qx, qy);
      }
    }
  }
}

const SHARROW = [
  '...w...',
  '..w.w..',
  '.w...w.',
  '...w...',
  '..w.w..',
  '.w...w.',
  '.......',
  '.ww.ww.',
  'w..w..w',
  '.ww.ww.',
];
const sideways = rows => [...rows[0]].map((_, i) => rows.map(row => row[i]).join(''));
const SHARROWS = { up: SHARROW, down: [...SHARROW].reverse(), left: sideways(SHARROW), right: sideways([...SHARROW].reverse()) };

/** A bike and two arrows on the tarmac every so often: this street is shared. */
function sharrow(ctx, map, plan, x, y) {
  const i = plan.index(x, y);
  if (map.rows[y][x] !== '=' || plan.junction[i] || plan.crossing[i] || plan.taken.has(i)) return;
  const across = runLength(map, x, y, 1, 0), down = runLength(map, x, y, 0, 1);
  if (Math.min(across, down) !== 2) return;
  const eastWest = across > down;
  const lane = eastWest ? lanesBefore(map, x, y, 0, 1) : lanesBefore(map, x, y, 1, 0);
  const along = eastWest ? x : y;
  if (along % 12 !== (lane ? 10 : 4)) return;
  for (let s = -3; s <= 3; s++) {
    const nx = eastWest ? x + s : x, ny = eastWest ? y : y + s;
    if (!roadish(at(map, nx, ny)) || plan.junction[plan.index(nx, ny)]) return;
  }
  // Traffic keeps right: the first lane heads west or south, the second east or north.
  const way = eastWest ? (lane ? 'right' : 'left') : (lane ? 'up' : 'down');
  const rows = SHARROWS[way], px = x * T + (eastWest ? 3 : 5), py = y * T + (eastWest ? 5 : 3);
  rows.forEach((row, j) => [...row].forEach((ch, n) => {
    if (ch === 'w' && hash2(px + n, py + j, 44) > 0.12) dot(ctx, '#dcdde0', px + n, py + j);
  }));
}

const ASPHALT = ['#5e6168', '#63666d', '#686b72'];

function road(ctx, map, plan, puddles, x, y, bridge) {
  if (bridge) return deck(ctx, map, plan, x, y);
  const px = x * T, py = y * T;
  patches(ctx, x, y, ASPHALT, 6, 3);
  speckle(ctx, x, y, ['#73767d', '#54575e', '#6e7178'], 7, 3);
  // Tar where the cracks were sealed, and a square where somebody dug the street up.
  if (hash2(x, y, 50) < 0.2) {
    const tx = px + 1 + Math.floor(hash2(x, y, 52) * 6);
    let ty = py + 2 + Math.floor(hash2(x, y, 54) * 11);
    for (let s = 0; s < 8; s++) {
      dot(ctx, '#474a51', tx + s, ty);
      if (hash2(tx + s, ty, 56) < 0.3) ty += hash2(tx, ty + s, 57) < 0.5 ? 1 : -1;
    }
  }
  if (hash2(x, y, 51) < 0.045) {
    const qx = px + 2 + Math.floor(hash2(x, y, 53) * 6), qy = py + 2 + Math.floor(hash2(x, y, 55) * 7);
    dot(ctx, '#53565d', qx, qy, 7, 6);
    dot(ctx, '#6c6f76', qx, qy, 7, 1);
  }
  // Against the kerb: its shadow on the near side, a pale gutter on the far one.
  const north = at(map, x, y - 1) === ':', south = at(map, x, y + 1) === ':';
  if (north) dot(ctx, dim(0.22), px, py, T, 2);
  if (at(map, x - 1, y) === ':') dot(ctx, dim(0.16), px, py, 1, T);
  if (south) dot(ctx, '#7c7f86', px, py + T - 1, T, 1);
  if (at(map, x + 1, y) === ':') dot(ctx, '#7c7f86', px + T - 1, py, 1, T);
  if (hash2(x, y, 58) < 0.014) {
    disc(ctx, '#4a4d54', px + 8, py + 8, 4, 3);
    disc(ctx, '#73767d', px + 8, py + 8, 3, 2);
    dot(ctx, '#4a4d54', px + 6, py + 8, 5, 1);
  } else if ((north || south) && hash2(x, y, 59) < 0.07) {
    // A storm drain in the gutter.
    const gy = north ? py + 2 : py + T - 4;
    dot(ctx, '#2d2f35', px + 5, gy, 7, 2);
    for (let s = 6; s < 12; s += 2) dot(ctx, '#565960', px + s, gy, 1, 2);
  } else if (hash2(x, y, 60) < 0.012) {
    puddle(ctx, puddles, x, y, '#4f5259', '#8fa6c0', 61);
  }
}

/** The side of a steel bridge, standing up from the deck: two crossed panels to a tile. */
function lattice(ctx, px, py, steel) {
  const top = py - 12, low = shade(steel, 0.78);
  for (let s = 0; s < 8; s++) {
    dot(ctx, low, px + s, top + 2 + s, 1, 2);
    dot(ctx, low, px + 7 - s, top + 2 + s, 1, 2);
    dot(ctx, low, px + 8 + s, top + 2 + s, 1, 2);
    dot(ctx, low, px + 15 - s, top + 2 + s, 1, 2);
  }
  dot(ctx, steel, px, top + 2, 1, 10);
  dot(ctx, steel, px + 8, top + 2, 1, 10);
  dot(ctx, shade(steel, 1.22), px, top, T, 1);
  dot(ctx, steel, px, top + 1, T, 1);
}

function deck(ctx, map, plan, x, y) {
  const px = x * T, py = y * T, i = plan.index(x, y);
  const steel = plan.steel[i] || '#aab2bd';
  const light = shade(steel, 1.22), post = shade(steel, 0.75);
  const over = (dx, dy) => at(map, x + dx, y + dy) === '~';
  dot(ctx, '#84878e', px, py, T, T);
  speckle(ctx, x, y, ['#90939a', '#777a81'], 5, 3);
  dot(ctx, '#70737a', px + T - 1, py, 1, T);
  if (plan.truss[i]) {
    // The shadow of the steelwork overhead.
    for (let s = 0; s < T; s += 2) {
      dot(ctx, dim(0.16), px + s, py + ((s + x * T) % T), 1, 1);
      dot(ctx, dim(0.16), px + s, py + (T - 1 - ((s + x * T) % T)), 1, 1);
    }
  }
  if (over(0, -1)) {
    if (plan.truss[i]) lattice(ctx, px, py, steel);
    dot(ctx, light, px, py, T, 1);
    dot(ctx, steel, px, py + 1, T, 2);
    dot(ctx, dim(0.3), px, py + 3, T, 2);
    dot(ctx, post, px + 7, py, 2, 3);
  }
  if (over(0, 1)) {
    dot(ctx, light, px, py + T - 4, T, 1);
    dot(ctx, steel, px, py + T - 3, T, 2);
    dot(ctx, shade(steel, 0.6), px, py + T - 1, T, 1);
    dot(ctx, post, px + 7, py + T - 4, 2, 3);
  }
  if (over(-1, 0)) { dot(ctx, steel, px, py, 2, T); dot(ctx, dim(0.3), px + 2, py, 2, T); dot(ctx, post, px, py + 7, 3, 2); }
  if (over(1, 0)) { dot(ctx, steel, px + T - 2, py, 2, T); dot(ctx, post, px + T - 3, py + 7, 3, 2); }
}

function water(ctx, map, x, y) {
  const px = x * T, py = y * T;
  patches(ctx, x, y, ['#3f7fa4', '#4587ab', '#4c90b3', '#5499bb'], 10, 4);
  if (hash2(x, y, 4) < 0.6) dot(ctx, '#3a769a', px + Math.floor(hash2(x, y, 5) * 6), py + 2 + Math.floor(hash2(x, y, 6) * 11), 8, 1);
  if (hash2(x, y, 7) < 0.45) dot(ctx, '#7ab7d3', px + 2 + Math.floor(hash2(x, y, 8) * 6), py + 3 + Math.floor(hash2(x, y, 9) * 10), 6, 1);
  if (hash2(x, y, 13) < 0.22) dot(ctx, '#d3ebf4', px + 3 + Math.floor(hash2(x, y, 14) * 9), py + 4 + Math.floor(hash2(x, y, 15) * 9), 2, 1);
  const land = ch => ch !== null && ch !== '~' && ch !== '#';
  if (land(at(map, x, y - 1))) {
    dot(ctx, '#356d8f', px, py, T, 3);
    for (let s = 0; s < T; s += 2) dot(ctx, '#d5ebf2', px + s + (hash2(x, s, 12) < 0.5 ? 0 : 1), py + 3, 1, 1);
  }
  if (land(at(map, x, y + 1))) for (let s = 0; s < T; s += 2) dot(ctx, '#bfdfea', px + s, py + T - 1, 1, 1);
  if (land(at(map, x - 1, y))) for (let s = 0; s < T; s += 2) dot(ctx, '#bfdfea', px, py + s, 1, 1);
  if (land(at(map, x + 1, y))) for (let s = 0; s < T; s += 2) dot(ctx, '#bfdfea', px + T - 1, py + s, 1, 1);
}

const FIR = [
  { light: '#4c9960', mid: '#357a4b', dark: '#235a39', deep: '#17402c' },
  { light: '#58a058', mid: '#3d7f44', dark: '#2a5f34', deep: '#1a4227' },
  { light: '#449a70', mid: '#2f7758', dark: '#1f5843', deep: '#143f33' },
];

/** A tall conifer in drooping tiers, lit from the left. `base` is where the trunk meets the ground. */
function fir(ctx, cx, base, height, half, tone) {
  const c = FIR[tone % FIR.length];
  dot(ctx, '#4a3628', cx - 1, base - 5, 2, 5);
  dot(ctx, '#6a4e39', cx - 1, base - 5, 1, 5);
  const tiers = Math.max(3, Math.round(height / 6));
  const top = base - 3 - height;
  for (let i = 0; i < tiers; i++) {
    const y0 = Math.round(top + (i * height) / tiers), rows = Math.ceil(height / tiers) + 2;
    const widest = Math.max(2, Math.round((half * (i + 1.2)) / tiers));
    for (let j = 0; j < rows; j++) {
      const hw = Math.max(1, Math.round((widest * (j + 1)) / rows));
      const y = y0 + j, last = j === rows - 1;
      dot(ctx, last ? c.deep : c.dark, cx - hw, y, hw * 2, 1);
      if (!last) {
        dot(ctx, c.mid, cx - hw, y, hw + 1, 1);
        if (j % 2 === 0) dot(ctx, c.light, cx - hw + 1, y, Math.max(1, hw - 2), 1);
      }
    }
    // Branch tips hang a pixel lower at each side.
    dot(ctx, c.dark, cx - widest, y0 + rows, 1, 1);
    dot(ctx, c.deep, cx + widest - 1, y0 + rows, 1, 1);
  }
  dot(ctx, c.light, cx - 1, top - 1, 1, 2);
  dot(ctx, c.dark, cx, top - 1, 1, 2);
}

function woods(ctx, x, y) {
  const px = x * T, py = y * T;
  fir(ctx, px + 4 + Math.floor(hash2(x, y, 1) * 3), py + 9 + Math.floor(hash2(x, y, 3) * 2), 17 + Math.floor(hash2(x, y, 5) * 6), 6, Math.floor(hash2(x, y, 7) * 3));
  fir(ctx, px + 11 + Math.floor(hash2(x, y, 2) * 3), py + 16, 19 + Math.floor(hash2(x, y, 6) * 7), 7, Math.floor(hash2(x, y, 8) * 3));
}

function wall(ctx, map, lights, x, y) {
  const px = x * T, py = y * T;
  const below = at(map, x, y + 1), above = at(map, x, y - 1);
  dot(ctx, '#aab1bb', px, py, T, T);
  dot(ctx, '#c6ccd4', px, py, T, 2);
  dot(ctx, '#8a919c', px, py + T - 2, T, 2);
  if (below !== 'w' && below !== 'c' && above !== 'w') {
    // An outside wall seen from the front: a band of glass with the sky in it.
    dot(ctx, '#6c7480', px, py + 4, T, 8);
    for (const gx of [px + 1, px + 9]) {
      dot(ctx, '#c4e2f1', gx, py + 5, 6, 6);
      dot(ctx, '#e6f4fa', gx, py + 5, 6, 2);
      dot(ctx, '#9ccbe2', gx, py + 9, 6, 2);
    }
    lights.push({ kind: 'pane', x: px + 1, y: py + 5, w: 14, h: 6, color: '#ffffff' });
    lights.push({ kind: 'pool', x: px + 8, y: py + 22, r: 22, color: COOL, k: 0.5 });
    lights.push({ kind: 'streak', x: px + 8, y: py + T, len: 22, color: COOL, k: 0.22 });
  } else {
    dot(ctx, '#9aa1ac', px + (y % 2 ? 4 : 11), py + 2, 1, T - 4);
  }
}

function carpet(ctx, x, y) {
  const px = x * T, py = y * T;
  dot(ctx, '#1f8a86', px, py, T, T);
  dot(ctx, '#177572', px + 7, py + 2, 2, 12);
  dot(ctx, '#177572', px + 2, py + 7, 12, 2);
  dot(ctx, '#e0584d', px + 7, py + 7, 2, 2);
  dot(ctx, '#5f4296', px + 3, py + 7, 2, 2);
  dot(ctx, '#5f4296', px + 11, py + 7, 2, 2);
  dot(ctx, '#2d55a6', px + 7, py + 3, 2, 2);
  dot(ctx, '#2d55a6', px + 7, py + 11, 2, 2);
  dot(ctx, '#6fd3c6', px, py);
  dot(ctx, '#6fd3c6', px + T - 1, py + T - 1);
  dot(ctx, '#1b7d7a', px + 4, py + 4);
  dot(ctx, '#1b7d7a', px + 11, py + 11);
}

function dirt(ctx, puddles, x, y) {
  patches(ctx, x, y, ['#8f7658', '#9a8060', '#a58a68'], 5, 6);
  speckle(ctx, x, y, ['#b39873', '#7d664c', '#bfa47d'], 6, 6);
  if (hash2(x, y, 61) < 0.07) puddle(ctx, puddles, x, y, '#6f5c47', '#93aac2', 62);
}

const BLOOMS = ['#e0506e', '#f4f1e8', '#f0c64a', '#e889a6', '#d83c4a'];

function bush(ctx, x, y) {
  const px = x * T, py = y * T;
  disc(ctx, '#7a5a40', px + 8, py + 12, 8, 3);                  // bark mulch
  disc(ctx, dim(0.22), px + 10, py + 13, 7, 2);
  disc(ctx, '#2c6a3a', px + 8, py + 8, 7, 5);
  disc(ctx, '#3d8346', px + 6, py + 7, 4, 3);
  disc(ctx, '#3d8346', px + 10, py + 6, 3, 3);
  disc(ctx, '#55a055', px + 5, py + 6, 2, 1.5);
  dot(ctx, '#6fba66', px + 4, py + 5, 2, 1);
  dot(ctx, '#6fba66', px + 9, py + 4, 2, 1);
  dot(ctx, '#225230', px + 3, py + 11, 10, 1);
  // Roses, more often than not.
  if (hash2(x, y, 4) < 0.75) {
    const bloom = BLOOMS[Math.floor(hash2(x, y, 3) * BLOOMS.length)];
    for (let i = 0; i < 4; i++) {
      const big = i === 0 ? 2 : 1;
      dot(ctx, bloom, px + 3 + Math.floor(hash2(x + i, y, 5) * 9), py + 4 + Math.floor(hash2(x, y + i, 6) * 6), big, big);
    }
  }
}

function fence(ctx, map, x, y) {
  const px = x * T, py = y * T;
  const wood = '#b5a48a', light = '#cdbd9f', dark = '#8a7860';
  const sideways = at(map, x - 1, y) === 'f' || at(map, x + 1, y) === 'f';
  const upright = at(map, x, y - 1) === 'f' || at(map, x, y + 1) === 'f';
  if (upright) {
    dot(ctx, dim(0.2), px + 9, py, 2, T);
    dot(ctx, wood, px + 6, py, 3, T);
    dot(ctx, light, px + 6, py, 1, T);
    dot(ctx, dark, px + 6, py + 4, 3, 1);
    dot(ctx, dark, px + 6, py + 11, 3, 1);
  }
  if (sideways || !upright) {
    dot(ctx, dim(0.2), px, py + 14, T, 2);
    for (let i = 0; i < T; i += 4) {
      const tall = hash2(x * 4 + i, y, 81) < 0.25 ? 9 : 10;
      dot(ctx, wood, px + i, py + 14 - tall, 3, tall);
      dot(ctx, light, px + i, py + 14 - tall, 1, tall);
      dot(ctx, dark, px + i + 3, py + 15 - tall, 1, tall - 1);
      if (hash2(x * 4 + i, y, 82) < 0.3) dot(ctx, MOSS, px + i + 1, py + 12, 1, 2);
    }
    dot(ctx, dark, px, py + 7, T, 1);
    dot(ctx, dark, px, py + 11, T, 1);
  }
}

function paintTile(ctx, map, plan, out, x, y) {
  const ch = map.rows[y][x];
  if (ch === ':') paving(ctx, map, plan, x, y);
  else if (ch === '=' || ch === '#') road(ctx, map, plan, out.puddles, x, y, ch === '#');
  else if (ch === '~') water(ctx, map, x, y);
  else if (ch === 'w') wall(ctx, map, out.lights, x, y);
  else if (ch === 'c') carpet(ctx, x, y);
  else if (ch === 'd') dirt(ctx, out.puddles, x, y);
  else if (ch === '^') {
    dot(ctx, '#2c5c37', x * T, y * T, T, T);
    speckle(ctx, x, y, ['#23502f', '#3a6e42'], 5, 13);
  } else {
    grass(ctx, map, x, y);
    if (ch === 'b') bush(ctx, x, y);
    else if (ch === 'f') fence(ctx, map, x, y);
    else if (ch === 'T') disc(ctx, dim(0.24), x * T + 11, y * T + 14, 9, 3.5);
  }
}

/**
 * A front path from each door to the nearest pavement: straight down the lawn
 * if there is one that way, otherwise along the front of the house.
 */
function frontPaths(ctx, map, world, plan) {
  const paved = ch => ch === ':' || ch === 'd' || roadish(ch);
  for (const b of world.buildings || []) {
    if (b.door == null) continue;
    const step = doorStep(b);
    let run = null, way = null;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0]]) {
      const tiles = [];
      for (let n = 0; n <= 8; n++) {
        const x = step.x + dx * n, y = step.y + dy * n, ch = at(map, x, y);
        if (paved(ch)) { run = tiles; way = [dx, dy]; plan.taken.add(plan.index(x, y)); break; }
        if (ch !== '.') break;
        tiles.push([x, y]);
      }
      if (run) break;
    }
    if (!run) continue;
    const edge = '#b4b1a9';
    run.forEach(([x, y], n) => {
      const px = x * T, py = y * T;
      const tone = WALK[Math.floor(hash2(x, y, 2) * WALK.length)];
      if (way[1]) {
        dot(ctx, edge, px + 4, py, 8, T);
        dot(ctx, tone, px + 5, py, 6, T);
        dot(ctx, JOINT, px + 5, py + 7, 6, 1);
        dot(ctx, JOINT, px + 5, py + T - 1, 6, 1);
        return;
      }
      // Sideways: down from the door first, then along.
      const x0 = n || way[0] < 0 ? px : px + 4, x1 = n || way[0] > 0 ? px + T : px + 12;
      dot(ctx, edge, x0, py + 5, x1 - x0, 8);
      if (!n) dot(ctx, edge, px + 4, py, 8, 13);
      dot(ctx, tone, n || way[0] < 0 ? x0 : x0 + 1, py + 6, n ? T : 11, 6);
      if (!n) dot(ctx, tone, px + 5, py, 6, 12);
      else dot(ctx, JOINT, px + 7, py + 6, 1, 6);
    });
  }
}

// ── Buildings ────────────────────────────────────────────────────────────────

/** Asks a building's own settings first, then leaves it to chance. */
const chance = (b, n, seed) => hash2(b.x * 7 + n, b.y * 13 - n, seed);

function glow(lights, x, y, w, h, color, pool, reach) {
  const cx = x + w / 2, cy = y + h / 2, r = Math.max(w, h) * 1.25 + 5;
  lights.push({ kind: 'pane', x, y, w, h, color: '#ffffff' });
  lights.push({ kind: 'shine', x: cx, y: cy, r, color, k: 0.46 });
  lights.push({ kind: 'pool', x: cx, y: cy, r: r * 1.15, color: mix(color, '#ffffff', 0.4), k: 0.4 });
  if (pool) lights.push({ kind: 'pool', ...pool, color });
  if (reach) lights.push({ kind: 'streak', ...reach, color });
}

/** Glass by day: the sky in the top of it, the room dark behind the bottom. */
function glass(g, x, y, w, h, roll = 0.5) {
  const band = Math.max(1, Math.round(h * 0.3)), foot = Math.max(1, Math.round(h * 0.22));
  dot(g, '#6d92b4', x, y, w, h);
  dot(g, '#9fc3de', x, y, w, band);
  dot(g, '#547797', x, y + h - foot, w, foot);
  if (w >= 4 && h >= 4) {
    const gx = x + 1 + Math.floor(roll * (w - 3));
    dot(g, '#dcecf6', gx + 1, y + 1);
    dot(g, '#dcecf6', gx, y + 2);
  }
}

const CURTAINS = ['#f0ead9', '#e3d7c4', '#dbe3e8', '#e8d2c2'];

/** One window. By day it is glass; after dark it is unlit, lit and warm, or flickering blue with a screen behind it. */
function pane(art, b, wx, top, story, n, floor) {
  const { ctx, night, lights } = art;
  const trim = b.trim || '#e9e4d8';
  const roll = chance(b, n + story * 10, 5);
  const tv = b.tv ? story === 0 && n === b.tvAt : roll > 0.9;
  const lit = b.lit === false ? false : b.lit === true || tv || roll < 0.68;
  dot(ctx, shade(trim, 0.6), wx - 1, top + 12, 12, 1);
  dot(ctx, trim, wx, top, 10, 12);
  glass(ctx, wx + 1, top + 1, 8, 10, chance(b, n + story * 10, 9));
  if (chance(b, n + story * 10, 7) < 0.6) {
    const cloth = CURTAINS[Math.floor(chance(b, n + story * 10, 8) * CURTAINS.length)];
    dot(ctx, cloth, wx + 1, top + 1, 2, 10);
    dot(ctx, cloth, wx + 7, top + 1, 2, 10);
    dot(ctx, shade(cloth, 0.86), wx + 2, top + 1, 1, 10);
    dot(ctx, shade(cloth, 0.86), wx + 7, top + 1, 1, 10);
  }
  if (!lit) {
    dot(night, '#27324a', wx + 1, top + 1, 8, 10);
    dot(night, '#34425f', wx + 1, top + 1, 8, 3);
    dot(night, '#4b5c7e', wx + 2, top + 2, 2, 1);
    dot(night, '#4b5c7e', wx + 6, top + 6, 2, 1);
  } else if (tv) {
    dot(night, '#6f93d8', wx + 1, top + 1, 8, 10);
    dot(night, '#a9c6ff', wx + 1, top + 1, 8, 4);
    dot(night, '#3c4f86', wx + 1, top + 8, 8, 3);
    dot(night, '#22294a', wx + 3, top + 7, 4, 2);
    glow(lights, wx + 1, top + 1, 8, 10, TV, { x: wx + 5, y: floor + 6, r: 20, k: 0.4 }, { x: wx + 5, y: floor, len: 20, k: 0.2 });
    lights.push({ kind: 'tv', x: wx + 1, y: top + 1, w: 8, h: 10 });
  } else {
    dot(night, chance(b, n, 6) < 0.5 ? '#ffd88c' : '#ffc66e', wx + 1, top + 1, 8, 10);
    dot(night, '#fff0c2', wx + 1, top + 1, 8, 3);
    dot(night, '#e89a45', wx + 1, top + 9, 8, 2);
    // Curtains, a lamp, the top of a sofa.
    dot(night, '#c9793a', wx + 1, top + 1, 1, 10);
    dot(night, '#c9793a', wx + 8, top + 1, 1, 10);
    if (chance(b, n, 7) < 0.5) dot(night, '#8a4f2c', wx + 3 + Math.floor(chance(b, n, 8) * 3), top + 7, 3, 4);
    glow(lights, wx + 1, top + 1, 8, 10, AMBER,
      { x: wx + 5, y: floor + 5 + story * 4, r: story ? 18 : 24, k: story ? 0.3 : 0.5 },
      story ? null : { x: wx + 5, y: floor, len: 26, k: 0.26 });
  }
  for (const g of [ctx, night]) {
    dot(g, trim, wx + 1, top + 6, 8, 1);
    dot(g, trim, wx + 5, top + 1, 1, 10);
  }
  b.windows.push({ x: wx, y: top, w: 10, h: 12, story, lit });
}

function door(art, b, doorX, bottom, wallColor) {
  const { ctx, night, lights } = art;
  const trim = b.trim || '#e9e4d8', color = b.doorColor || mix(b.roof || '#6d4c3c', '#000000', 0.1);
  dot(ctx, trim, doorX + 2, bottom - 17, 12, 15);
  dot(ctx, color, doorX + 3, bottom - 16, 10, 14);
  dot(ctx, shade(color, 1.25), doorX + 3, bottom - 16, 1, 14);
  dot(ctx, shade(wallColor, 0.45), doorX + 3, bottom - 16, 10, 1);
  dot(ctx, 'rgba(0,0,0,0.2)', doorX + 5, bottom - 9, 6, 5);
  // A small pane in the door, and a brass handle.
  glass(ctx, doorX + 5, bottom - 14, 6, 3);
  dot(night, '#ffd88c', doorX + 5, bottom - 14, 6, 3);
  for (const g of [ctx, night]) dot(g, shade(color, 0.7), doorX + 8, bottom - 14, 1, 3);
  dot(ctx, '#e8c873', doorX + 11, bottom - 8, 1, 2);
  // The step, and the porch light over it.
  dot(ctx, '#cbc8c0', doorX + 1, bottom - 2, 14, 2);
  dot(ctx, '#9b988f', doorX + 1, bottom - 1, 14, 1);
  dot(ctx, '#2a2b33', doorX + 7, bottom - 21, 2, 1);
  dot(ctx, '#efece2', doorX + 7, bottom - 20, 2, 2);
  dot(night, '#fff3c4', doorX + 7, bottom - 20, 2, 2);
  lights.push({ kind: 'pane', x: doorX + 5, y: bottom - 14, w: 6, h: 3, color: '#ffffff' });
  glow(lights, doorX + 7, bottom - 20, 2, 2, WARM, { x: doorX + 8, y: bottom + 2, r: 26, k: 0.62 }, { x: doorX + 8, y: bottom, len: 16, k: 0.2 });
}

/** A painted board by day, which glows like neon once it is dark. */
function sign(art, b, cx, sy) {
  const { ctx, lights } = art;
  const sw = textWidth(b.sign) + 8, sx = Math.round(cx - sw / 2);
  const plate = b.signBg || '#15161d', color = b.signColor || b.awning || '#ffd98a';
  dot(ctx, '#0b0b11', sx - 1, sy - 1, sw + 2, 11);
  dot(ctx, plate, sx, sy, sw, 9);
  dot(ctx, shade(plate, 1.6), sx, sy, sw, 1);
  drawText(ctx, b.sign, sx + 4, sy + 2, mix(color, '#ffffff', 0.45));
  lights.push({ kind: 'pane', x: sx, y: sy, w: sw, h: 9, color: '#ffffff' });
  lights.push({ kind: 'halo', x: cx, y: sy + 4, r: sw * 0.5 + 12, color, k: 0.55 });
  lights.push({ kind: 'pool', x: cx, y: sy + 8, r: sw * 0.5 + 18, color, k: 0.4 });
  lights.push({ kind: 'streak', x: cx - 6, y: (b.y + b.h) * T, len: 30, color, k: 0.22 });
  lights.push({ kind: 'streak', x: cx + 6, y: (b.y + b.h) * T, len: 30, color, k: 0.22 });
}

function shingles(ctx, x, y, w, h, roof, seed, mossy) {
  dot(ctx, roof, x, y, w, h);
  for (let j = 0; j < h; j += 3) {
    dot(ctx, shade(roof, 0.82), x, y + j + 2, w, 1);
    for (let i = (j / 3) % 2 ? 2 : 5; i < w; i += 6) dot(ctx, shade(roof, 0.72), x + i, y + j, 1, 2);
  }
  // Light from the upper left, shade to the right and under the eave.
  dot(ctx, shade(roof, 1.35), x, y, w, 1);
  dot(ctx, shade(roof, 1.18), x, y + 1, w, 1);
  dot(ctx, shade(roof, 1.15), x, y, 1, h);
  dot(ctx, shade(roof, 0.7), x + w - 2, y, 2, h);
  if (mossy) {
    for (let i = 0; i < w * h / 26; i++) {
      const mx = Math.floor(hash2(seed + i, 3, 91) * (w - 3)), my = Math.floor(hash2(seed, i, 92) * (h - 2));
      dot(ctx, hash2(i, seed, 93) < 0.5 ? '#6a8f55' : '#7fa562', x + mx, y + my, 2 + Math.floor(hash2(i, seed, 94) * 2), 1);
    }
  }
}

function siding(ctx, x, y, w, h, wallColor) {
  dot(ctx, wallColor, x, y, w, h);
  for (let j = 2; j < h - 2; j += 3) dot(ctx, shade(wallColor, 0.88), x, y + j, w, 1);
  dot(ctx, shade(wallColor, 0.74), x, y, w, 2);                 // under the eave
  dot(ctx, shade(wallColor, 0.86), x, y + 2, w, 1);
  dot(ctx, shade(wallColor, 0.82), x + w - 3, y, 3, h);         // the side away from the light
  dot(ctx, '#7c7d84', x, y + h - 2, w, 2);                      // footing
  dot(ctx, '#5c5e66', x, y + h - 1, w, 1);
}

/** Shrubs and flowers along the front of a house, either side of the door. */
function plantings(ctx, b, x, bottom, w, doorX) {
  for (let i = 3; i < w - 6; i += 7) {
    const sx = x + i + Math.floor(chance(b, i, 120) * 3);
    if (doorX != null && sx + 7 > doorX && sx < doorX + T) continue;
    if (chance(b, i, 121) < 0.25) continue;
    disc(ctx, '#2c6a3a', sx + 3, bottom, 3.5, 2.6);
    disc(ctx, '#47893f', sx + 2, bottom - 1, 2.2, 1.6);
    dot(ctx, '#6fba66', sx + 1, bottom - 2, 2, 1);
    if (chance(b, i, 122) < 0.7) {
      const bloom = BLOOMS[Math.floor(chance(b, i, 123) * BLOOMS.length)];
      dot(ctx, bloom, sx + 2, bottom - 1);
      dot(ctx, bloom, sx + 5, bottom);
      dot(ctx, bloom, sx + 3, bottom + 1);
    }
  }
}

function paintHouse(art, b, x, y, w, h) {
  const { ctx, night, lights, chimneys } = art;
  const wallColor = b.wall || '#cfc7b6', roof = b.roof || '#6d4c3c', trim = b.trim || '#e9e4d8';
  const stories = b.stories || 1;
  const wallH = Math.min(b.h - 1, stories === 2 ? 3 : 2) * T;
  const roofH = h - wallH, wy = y + roofH, bottom = y + h;
  const seed = b.x * 31 + b.y;

  siding(ctx, x, wy, w, wallH, wallColor);
  dot(ctx, trim, x, wy, 2, wallH - 2);
  dot(ctx, shade(trim, 0.8), x + w - 2, wy, 2, wallH - 2);

  // Chimney first, so the roof's edge overlaps its foot.
  const cx = x + w - 14;
  dot(ctx, '#8f5645', cx, y - 4, 6, 10);
  dot(ctx, '#a96857', cx, y - 4, 2, 10);
  dot(ctx, '#6a4033', cx, y - 1, 6, 1);
  dot(ctx, '#5a5b63', cx - 1, y - 5, 8, 2);
  chimneys.push({ x: cx + 3, y: y - 6 });

  shingles(ctx, x - 1, y, w + 2, roofH, roof, seed, hash2(seed, 1, 95) < 0.6);
  dot(ctx, shade(roof, 0.5), x - 1, wy - 2, w + 2, 2);
  dot(ctx, dim(0.3), x, wy, w, 2);

  // A front gable over the middle, with a little attic window.
  const gw = Math.min(26, w - 24), gx = Math.round(x + w / 2 - gw / 2);
  if (roofH >= 16 && gw >= 14) {
    for (let j = 0; j < 11; j++) {
      const half = Math.round((gw / 2) * ((j + 1) / 11));
      dot(ctx, shade(roof, 0.6), Math.round(x + w / 2) - half - 1, wy - 12 + j, half * 2 + 2, 1);
      dot(ctx, j < 2 ? shade(roof, 1.2) : shade(wallColor, 0.92), Math.round(x + w / 2) - half, wy - 11 + j, half * 2, 1);
    }
    dot(ctx, trim, gx + gw / 2 - 3, wy - 7, 6, 5);
    const attic = chance(b, 3, 96) < 0.45;
    glass(ctx, gx + gw / 2 - 2, wy - 6, 4, 3);
    dot(night, attic ? '#ffd88c' : '#27324a', gx + gw / 2 - 2, wy - 6, 4, 3);
    if (attic) glow(lights, gx + gw / 2 - 2, wy - 6, 4, 3, AMBER);
  }

  const doorX = b.door != null ? x + b.door * T : null;
  const count = Math.max(1, Math.floor(b.w / 1.5));
  for (let s = 0; s < stories; s++) {
    const upper = stories === 2 && s === 1;
    const top = stories === 2 ? (upper ? wy + 5 : wy + 31) : wy + 10;
    for (let i = 0; i < count; i++) {
      const wx = Math.round(x + ((i + 0.5) * w) / count - 5);
      if (!upper && doorX != null && wx + 10 > doorX && wx < doorX + T) continue;
      pane(art, b, wx, top, upper ? 1 : 0, i, bottom);
    }
  }
  if (stories === 2) dot(ctx, shade(wallColor, 0.7), x + 2, wy + 22, w - 4, 1);
  plantings(ctx, b, x, bottom, w, doorX);
  if (doorX != null) door(art, b, doorX, bottom, wallColor);
  if (b.sign) sign(art, b, x + w / 2, stories === 2 ? wy + 20 : wy - 5);
}

const STOCK = ['#7a3b2a', '#3d5a4a', '#8a4a66', '#5a4a2a', '#2f4d6b'];

function paintShop(art, b, x, y, w, h) {
  const { ctx, night, lights } = art;
  const wallColor = b.wall || '#cfc7b6', roof = b.roof || '#3c3d47', trim = b.trim || '#e9e4d8';
  const wallH = Math.min(b.h - 1, 2) * T, roofH = h - wallH, wy = y + roofH, bottom = y + h;

  // A flat roof behind a parapet, with the usual clutter on it.
  dot(ctx, shade(roof, 0.8), x, y, w, roofH);
  dot(ctx, roof, x + 2, y + 2, w - 4, roofH - 3);
  dot(ctx, shade(roof, 1.4), x, y, w, 1);
  dot(ctx, shade(roof, 1.2), x, y, 1, roofH);
  dot(ctx, shade(roof, 0.55), x + w - 2, y, 2, roofH);
  for (let i = 0; i < w - 14; i += 22) {
    const ux = x + 6 + i + Math.floor(chance(b, i, 97) * 6), uy = y + 4 + Math.floor(chance(b, i, 98) * Math.max(1, roofH - 13));
    dot(ctx, '#9ba1ab', ux, uy, 8, 5);
    dot(ctx, '#bcc2cc', ux, uy, 8, 1);
    dot(ctx, '#6a707b', ux + 2, uy + 2, 4, 2);
    dot(ctx, dim(0.3), ux + 1, uy + 5, 8, 1);
  }
  for (let i = 0; i < roofH * w / 60; i++) {
    dot(ctx, 'rgba(200,210,225,0.2)', x + 3 + Math.floor(chance(b, i, 99) * (w - 8)), y + 3 + Math.floor(chance(b, i, 100) * (roofH - 6)), 3, 1);
  }

  dot(ctx, wallColor, x, wy, w, wallH);
  dot(ctx, shade(wallColor, 1.12), x, wy, w, 1);
  dot(ctx, shade(wallColor, 0.8), x + w - 3, wy, 3, wallH);
  dot(ctx, shade(wallColor, 0.7), x, wy + 1, w, 1);
  for (let j = 4; j < 9; j += 4) dot(ctx, shade(wallColor, 0.92), x, wy + j, w, 1);
  dot(ctx, '#6b6d75', x, bottom - 3, w, 3);
  dot(ctx, '#4f5159', x, bottom - 1, w, 1);

  // The shop front: one long window either side of the door, bright once it is dark out.
  const doorX = b.door != null ? x + b.door * T : null;
  const top = wy + 13, tall = wallH - 17;
  const runs = doorX == null ? [[x + 4, w - 8]] : [[x + 4, doorX - x - 6], [doorX + T + 2, x + w - doorX - T - 6]];
  runs.filter(([, rw]) => rw >= 6).forEach(([rx, rw], n) => {
    dot(ctx, shade(trim, 0.55), rx - 1, top - 1, rw + 2, tall + 2);
    dot(ctx, '#4f6c88', rx, top, rw, tall);
    dot(ctx, '#86a6c0', rx, top, rw, 3);
    dot(ctx, '#3f5871', rx, top + tall - 3, rw, 3);
    dot(night, '#ffd88c', rx, top, rw, tall);
    dot(night, '#fff0c2', rx, top, rw, 3);
    dot(night, '#e89a45', rx, top + tall - 3, rw, 3);
    // Shelves, stock, somebody's shoulders: dim behind the glass by day.
    for (const g of [ctx, night]) {
      const day = g === ctx;
      dot(g, day ? '#5f5348' : '#a8622f', rx, top + 5, rw, 1);
      for (let i = 1; i < rw - 2; i += 3) {
        const pick = STOCK[Math.floor(chance(b, i + n * 9, 101) * STOCK.length)];
        const tone = day ? mix(pick, '#86a6c0', 0.3) : pick;
        const sh = 2 + Math.floor(chance(b, i + n * 9, 102) * 3);
        dot(g, tone, rx + i, top + 5 - sh, 2, sh);
        if (chance(b, i + n * 9, 103) < 0.5) dot(g, tone, rx + i, top + tall - 3 - sh, 2, sh);
      }
      for (let i = 8; i < rw; i += 9) dot(g, shade(trim, 0.55), rx + i, top, 1, tall);
    }
    // The street, reflected.
    for (let i = 3; i < rw - 4; i += 11) {
      for (let j = 0; j < Math.min(tall, 8); j++) dot(ctx, 'rgba(226,240,250,0.26)', rx + i + 3 - (j >> 1), top + j, 2, 1);
    }
    b.windows.push({ x: rx, y: top, w: rw, h: tall, story: 0, lit: true, front: true });
    glow(lights, rx, top, rw, tall, AMBER, { x: rx + rw / 2, y: bottom + 8, r: Math.max(26, rw * 0.9 + 14), k: 0.72 });
    for (let i = 3; i < rw; i += 7) lights.push({ kind: 'streak', x: rx + i, y: bottom, len: 34, color: AMBER, k: 0.24 });
  });

  if (b.awning) {
    const ay = wy + 8;
    for (let i = 0; i < w; i += 4) {
      const tone = (i / 4) % 2 ? '#efe9db' : b.awning;
      dot(ctx, tone, x + i, ay, 4, 4);
      dot(ctx, shade(tone, 0.72), x + i, ay + 3, 4, 1);
      dot(ctx, tone, x + i + 1, ay + 4, 2, 1);
    }
    dot(ctx, shade(b.awning, 1.3), x, ay, w, 1);
    dot(ctx, dim(0.3), x, ay + 5, w, 2);
  }
  if (doorX != null) door(art, b, doorX, bottom, wallColor);
  if (b.sign) sign(art, b, x + w / 2, wy - 5);
}

const SKY_GLASS = ['#8fb6d8', '#7ba5ca', '#a4c8e4'];

function paintTower(art, b, x, y, w, h) {
  const { ctx, night, lights } = art;
  const wallColor = b.wall || '#8fa3b8';
  dot(ctx, shade(wallColor, 0.5), x, y, w, 6);
  dot(ctx, shade(wallColor, 0.66), x + 2, y + 1, w - 4, 4);
  dot(ctx, shade(wallColor, 0.9), x + 2, y + 1, w - 4, 1);
  // Plant on the roof, and a mast with a warning light.
  dot(ctx, '#5a5e6a', x + 6, y - 3, 8, 4);
  dot(ctx, '#7b808d', x + 6, y - 3, 8, 1);
  dot(ctx, '#3a3d48', x + w - 10, y - 12, 1, 13);
  dot(ctx, '#ff5a4f', x + w - 11, y - 14, 3, 2);
  lights.push({ kind: 'beacon', x: x + w - 9.5, y: y - 13, color: '#ff4a40' });

  dot(ctx, wallColor, x, y + 6, w, h - 6);
  dot(ctx, shade(wallColor, 1.15), x, y + 6, 2, h - 6);
  dot(ctx, shade(wallColor, 0.72), x + w - 4, y + 6, 4, h - 6);
  dot(ctx, '#4a4d58', x, y + h - 4, w, 4);
  for (let j = y + 10; j < y + h - 24; j += 7) {
    for (let i = x + 4; i < x + w - 7; i += 6) {
      const roll = hash2(i, j, 5), on = roll < 0.4;
      const sky = SKY_GLASS[Math.floor(hash2(i, j, 15) * SKY_GLASS.length)];
      dot(ctx, shade(wallColor, 0.5), i - 1, j - 1, 5, 6);
      dot(ctx, sky, i, j, 3, 4);
      dot(ctx, shade(sky, 1.16), i, j, 3, 1);
      dot(night, on ? (roll < 0.06 ? '#a9c6ff' : '#ffd88c') : '#2b3650', i, j, 3, 4);
      if (on) lights.push({ kind: 'pane', x: i, y: j, w: 3, h: 4, color: '#ffffff' });
      else dot(night, '#3f4d6d', i, j, 3, 1);
    }
  }
  lights.push({ kind: 'halo', x: x + w / 2, y: y + h / 2 - 6, r: Math.max(w, h) * 0.6, color: AMBER, k: 0.2 });
  // The lobby at street level.
  dot(ctx, '#2c2e38', x + 3, y + h - 20, w - 6, 16);
  glass(ctx, x + 4, y + h - 19, w - 8, 14, 0.2);
  dot(night, '#ffe2a6', x + 4, y + h - 19, w - 8, 14);
  dot(night, '#f0b862', x + 4, y + h - 8, w - 8, 3);
  for (const g of [ctx, night]) for (let i = x + 4 + 7; i < x + w - 5; i += 8) dot(g, '#2c2e38', i, y + h - 19, 1, 14);
  glow(lights, x + 4, y + h - 19, w - 8, 14, AMBER, { x: x + w / 2, y: y + h + 8, r: w * 0.7 + 10, k: 0.7 });
  for (let i = 6; i < w - 4; i += 8) lights.push({ kind: 'streak', x: x + i, y: y + h, len: 36, color: AMBER, k: 0.24 });
  if (b.sign) sign(art, b, x + w / 2, y + h - 31);
}

const BULBS = ['#ffd27a', '#ff8f7a', '#9fe0c8', '#ffd27a', '#c9a8ff'];

function paintCart(art, b, x, y, w, h) {
  const { ctx, night, lights } = art;
  const body = b.wall || '#d9534f';
  disc(ctx, dim(0.26), x + w / 2 + 2, y + h, w / 2, 2.5);
  dot(ctx, body, x + 1, y + 6, w - 2, h - 8);
  dot(ctx, shade(body, 1.2), x + 1, y + 6, 1, h - 8);
  dot(ctx, shade(body, 0.68), x + 1, y + h - 6, w - 2, 4);
  dot(ctx, shade(body, 0.55), x + w - 3, y + 6, 2, h - 8);
  // The hatch, and a menu board.
  dot(ctx, '#1d1e26', x + 3, y + 9, w - 12, 8);
  dot(ctx, '#57463a', x + 4, y + 10, w - 14, 6);
  dot(ctx, '#6f5a49', x + 4, y + 10, w - 14, 2);
  dot(ctx, '#d9ccb0', x + 4, y + 14, w - 14, 2);
  dot(night, '#ffe2a6', x + 4, y + 10, w - 14, 6);
  dot(night, '#f0b862', x + 4, y + 14, w - 14, 2);
  dot(ctx, '#2a2c35', x + w - 8, y + 9, 5, 8);
  dot(ctx, '#e3ddcd', x + w - 7, y + 11, 3, 1);
  dot(ctx, '#e3ddcd', x + w - 7, y + 13, 2, 1);
  for (let i = 0; i < w; i += 4) {
    const tone = (i / 4) % 2 ? '#efe9db' : mix(body, '#ffffff', 0.2);
    dot(ctx, tone, x + i, y + 2, 4, 4);
    dot(ctx, shade(tone, 0.75), x + i, y + 5, 4, 1);
  }
  dot(ctx, '#15151c', x + 3, y + h - 3, 4, 3);
  dot(ctx, '#15151c', x + w - 7, y + h - 3, 4, 3);
  glow(lights, x + 4, y + 10, w - 14, 6, AMBER, { x: x + w / 2 - 3, y: y + h + 6, r: 26, k: 0.6 }, { x: x + w / 2 - 4, y: y + h, len: 22, k: 0.22 });
  // A string of coloured bulbs along the top.
  for (let i = 0; i <= w; i += 5) {
    const bx = x + i, by = y + (i % 10 ? 1 : 0), bulb = BULBS[(i / 5) % BULBS.length];
    dot(ctx, mix(bulb, '#6b6b6b', 0.25), bx, by, 1, 1);
    dot(night, bulb, bx, by, 1, 1);
    lights.push({ kind: 'pane', x: bx, y: by, w: 1, h: 1, color: '#ffffff' });
    lights.push({ kind: 'halo', x: bx + 0.5, y: by + 0.5, r: 6, color: bulb, k: 0.55 });
  }
  lights.push({ kind: 'pool', x: x + w / 2, y: y + 6, r: 30, color: WARM, k: 0.45 });
}

/**
 * Paints one building and records where its windows are, so someone can lean
 * out of one. `art` is { ctx, night, lights, chimneys }: the day picture, the
 * one for after dark, and the two lists to add to. `kind` is house, shop,
 * tower or cart. `lit: false` leaves every window dark at night, `lit: true`
 * lights them all, and `tv: true` puts a screen in the front room.
 */
export function paintBuilding(art, b) {
  const { ctx } = art;
  const x = b.x * T, y = b.y * T, w = b.w * T, h = b.h * T;
  const kind = b.kind || 'house';
  b.windows = [];
  b.tvAt = Math.max(1, Math.floor(b.w / 1.5)) - 1;
  if (kind === 'cart') return paintCart(art, b, x, y, w, h);
  // What a building throws on the ground beside it. Towers throw more.
  const reach = kind === 'tower' ? 10 : 6;
  dot(ctx, dim(0.24), x + 3, y + h, w, 3);
  dot(ctx, dim(0.12), x + 5, y + h + 3, w, reach - 3);
  dot(ctx, dim(0.2), x + w, y + 6, 3, h - 3);
  dot(ctx, dim(0.1), x + w + 3, y + 9, reach - 3, h - 3);
  if (kind === 'tower') paintTower(art, b, x, y, w, h);
  else if (kind === 'shop') paintShop(art, b, x, y, w, h);
  else paintHouse(art, b, x, y, w, h);
}

/** The glow round every lit window, on the walls it shines from. It goes under the windows themselves. */
function haze(night, w, h, lights) {
  const canvas = sheet(w, h), g = canvas.getContext('2d');
  for (const l of lights) if (l.kind === 'shine') radial(g, l.x, l.y, l.r, l.color, l.k);
  night.save();
  night.globalCompositeOperation = 'destination-over';
  night.drawImage(posterize(canvas, 9, true), 0, 0);
  night.restore();
}

// ── Trees ────────────────────────────────────────────────────────────────────

// mid, dark, deep, light
const MAPLE = ['#4f9a4a', '#3b7d3d', '#2a5f33', '#74b95a'];
const OAK = ['#458a52', '#33703f', '#245535', '#63a865'];
const LOCUST = ['#7aae48', '#5f913b', '#44702f', '#a0cc5e'];
const BLOSSOM = ['#eaaac1', '#d688a7', '#b3698b', '#f8cfdc'];
const PLUM = ['#a9506a', '#873c57', '#632b44', '#c97488'];

function crown(ctx, cx, cy, rx, ry, [mid, dark, deep, light], seed) {
  disc(ctx, deep, cx + 1, cy + 1, rx, ry);
  disc(ctx, dark, cx, cy, rx - 0.5, ry - 0.5);
  disc(ctx, mid, cx - rx * 0.25, cy - ry * 0.28, rx * 0.62, ry * 0.6);
  disc(ctx, mid, cx + rx * 0.4, cy + ry * 0.05, rx * 0.38, ry * 0.36);
  disc(ctx, light, cx - rx * 0.38, cy - ry * 0.5, rx * 0.3, ry * 0.26);
  for (let i = 0; i < rx * 1.7; i++) {
    const a = hash2(seed + i, 3, 111) * 6.283, r = Math.sqrt(hash2(seed, i, 112));
    dot(ctx, i % 3 ? light : deep, Math.round(cx + Math.cos(a) * r * (rx - 1.5)), Math.round(cy + Math.sin(a) * r * (ry - 1.5)), 1, 1);
  }
}

/** A tree in leaf: a trunk `tall` pixels high under a round crown. */
function leafy(ctx, cx, base, tones, tall = 11, rx = 11, ry = 9, seed = 1) {
  dot(ctx, '#4a3a2c', cx - 1, base - tall, 3, tall);
  dot(ctx, '#6a5340', cx - 1, base - tall, 1, tall);
  dot(ctx, '#4a3a2c', cx - 3, base - tall - 1, 2, 1);
  dot(ctx, '#4a3a2c', cx + 2, base - tall - 2, 2, 1);
  crown(ctx, cx, base - tall - ry + 3, rx, ry, tones, seed);
}

/** A small picture with an inked edge. */
function still(w, h, paint, ink = [16, 15, 26], strength = 235) {
  const canvas = sheet(w, h);
  paint(canvas.getContext('2d'));
  return outline(canvas, ink, strength);
}

const LEAF_INK = [18, 44, 30];

/** A handful of ready-made trees for the map's own: tall firs, small firs, maples and one in blossom. */
function treeSprites() {
  const make = (w, h, paint) => still(w, h, g => paint(g, Math.floor(w / 2), h - 2), LEAF_INK, 215);
  return [
    make(24, 48, (g, cx, base) => fir(g, cx, base, 40, 10, 0)),
    make(22, 42, (g, cx, base) => fir(g, cx, base, 34, 9, 2)),
    make(20, 36, (g, cx, base) => fir(g, cx, base, 28, 8, 1)),
    make(24, 46, (g, cx, base) => fir(g, cx, base, 38, 10, 2)),
    make(28, 36, (g, cx, base) => leafy(g, cx, base, MAPLE, 11, 11, 9, 1)),
    make(28, 36, (g, cx, base) => leafy(g, cx, base, OAK, 11, 11, 9, 2)),
    make(28, 36, (g, cx, base) => leafy(g, cx, base, LOCUST, 11, 11, 9, 3)),
    make(24, 32, (g, cx, base) => leafy(g, cx, base, BLOSSOM, 10, 9, 8, 4)),
  ];
}

function treeAt(x, y) {
  const r = hash2(x, y, 21);
  if (r < 0.5) return Math.floor(r / 0.125);
  if (r < 0.92) return 4 + Math.floor((r - 0.5) / 0.14);
  return 7;
}

// ── Along the street ─────────────────────────────────────────────────────────

const LAMP = [
  '....iiii.',
  '...ihhhhi',
  '..ii.LLL.',
  '..i......',
  '..i......',
];

/** An iron lamp for the middle of town, and a shorter one for bridge rails. */
function ironLamp(bridge, lit) {
  const tall = bridge ? 15 : 27;
  return still(13, tall + 4, ctx => {
    const iron = '#262933', hi = '#454a58';
    stamp(ctx, LAMP, 2, 1, { i: iron, h: hi, L: lit ? (bridge ? '#eef5ff' : '#fff1c2') : '#e9e8e2' });
    dot(ctx, iron, 4, 5, 2, tall - 4);
    dot(ctx, hi, 4, 5, 1, tall - 4);
    dot(ctx, iron, 3, tall, 4, 2);
    if (!bridge) {
      // A basket of flowers hung from the post.
      dot(ctx, '#3d8346', 6, 9, 3, 2);
      dot(ctx, '#e0506e', 6, 9);
      dot(ctx, '#f0c64a', 8, 10);
    }
  });
}

/**
 * A wooden pole of the kind that carries the wires down every side street,
 * with a street light hung off it on an arm. `arm` is -1 or 1 for the side.
 */
function woodPole(arm, lit, can) {
  return still(21, 46, ctx => {
    const wood = '#6f5743', pale = '#8c7055', dark = '#55422f', iron = '#3c3f48', cup = '#e6e5dd';
    dot(ctx, wood, 10, 3, 2, 41);
    dot(ctx, pale, 10, 3, 1, 41);
    dot(ctx, dark, 10, 24, 2, 1);
    dot(ctx, dark, 4, 5, 14, 1);
    for (const i of [4, 7, 14, 17]) dot(ctx, cup, i, 4);
    dot(ctx, dark, 6, 10, 10, 1);
    dot(ctx, cup, 6, 9);
    dot(ctx, cup, 15, 9);
    if (can) {
      const cx = arm < 0 ? 13 : 5;
      dot(ctx, '#8b9098', cx, 13, 4, 7);
      dot(ctx, '#aab0b8', cx, 13, 1, 7);
      dot(ctx, '#6d727a', cx, 19, 4, 1);
    }
    dot(ctx, iron, arm < 0 ? 5 : 12, 17, 5, 1);
    dot(ctx, '#c5c9cf', arm < 0 ? 2 : 16, 18, 4, 1);
    dot(ctx, lit ? '#f4f8ff' : '#e9e8e2', arm < 0 ? 3 : 17, 19, 2, 1);
  });
}

const STOP = [
  'ggggggggggg',
  'gwgwwgwwgwg',
  'ggggggggggg',
  '....ggg....',
  '.....p.....',
  '...rrrrr...',
  '..rrrrrrr..',
  '.rrrrrrrrr.',
  '.rwwrwrwwr.',
  '.rrrrrrrrr.',
  '..rrrrrrr..',
  '...rrrrr...',
];

const SIGNAL = [
  '.hhhhh.',
  '.hRRRh.',
  '.hRRRh.',
  '.hhhhh.',
  '.hyyyh.',
  '.hyyyh.',
  '.hhhhh.',
  '.hGGGh.',
  '.hGGGh.',
  '.hhhhh.',
];

const BIN = [
  'dddddd',
  'dddddd',
  '.lbbs.',
  '.lbbs.',
  '.lbbs.',
  '.lbbs.',
  '.lbbs.',
  '.bbbs.',
  '.k..k.',
];

const HYDRANT = [
  '.ccc.',
  '.bbb.',
  'bbbbb',
  '.blb.',
  '.bbb.',
  '.bbb.',
  'ddddd',
];

const RACK = [
  '.bbbbbb.',
  'b......b',
  'b......b',
  'b......b',
  'b......b',
  'b......b',
];

const BIKE = [
  '...ss....hh..',
  '....f....f...',
  '....fffffff..',
  '.kkf...f..kk.',
  'k.fk..f..k.fk',
  'k..kff...k..k',
  '.kk.......kk.',
];

const BUBBLER = [
  '...ooo...',
  '...owo...',
  'ooo.b.ooo',
  'owobbbowo',
  '.bb.b.bb.',
  '...ooo...',
  '...owo...',
  '....b....',
  '....b....',
  '...bbb...',
];

const MAILBOX = [
  '.bbbbb.',
  'blllllb',
  'bbbbbbb',
  'bwwwwwb',
  'bbbbbbb',
  'bbbbbbb',
  'bbbbbbb',
  'bdddddb',
  '.k...k.',
  '.k...k.',
];

const BIN_COLORS = ['#3f8a4a', '#2f6fb5', '#5c6168'];
const BIKE_COLORS = ['#d9534f', '#2f9c95', '#e8c64a', '#f2f0e8', '#3d66b0'];

/** Everything that stands along a street, drawn once. Each has its foot two pixels above the bottom of its picture. */
function fittings() {
  const post = '#9299a2';
  const stood = (rows, inks, extra = 0) => still(rows[0].length + 2, rows.length + extra + 3, g => {
    stamp(g, rows, 1, 1, inks);
    if (extra) {
      const mid = 1 + (rows[0].length >> 1);
      dot(g, post, mid, rows.length + 1, 1, extra);
    }
  });
  const bins = which => still(which.length * 7 + 2, 12, g => which.forEach((n, i) => {
    const c = BIN_COLORS[n];
    stamp(g, BIN, 1 + i * 7, 1, { d: shade(c, 0.78), b: c, l: shade(c, 1.25), s: shade(c, 0.72), k: '#1d1e24' });
  }));
  const rack = bike => still(17, 12, g => {
    stamp(g, RACK, 4, 3, { b: '#2f72c4' });
    if (bike) stamp(g, BIKE, 2, 2, { k: '#22242b', f: bike, s: '#22242b', h: '#22242b' });
  });
  const signal = lit => still(11, 36, g => {
    stamp(g, SIGNAL, 2, 1, { h: '#24262d', R: '#7a2a26', y: '#7a6426', G: lit ? '#63f59a' : '#3fd277' });
    dot(g, '#2c2f38', 5, 11, 2, 23);
    dot(g, '#454a58', 5, 11, 1, 23);
    dot(g, '#24262d', 7, 17, 3, 4);
    dot(g, '#f2f2ee', 8, 18, 1, 2);
  });
  const tree = (tones, tall, rx, ry, seed) => still(rx * 2 + 6, tall + ry * 2 + 3, g => leafy(g, rx + 3, tall + ry * 2 + 1, tones, tall, rx, ry, seed), LEAF_INK, 215);
  return {
    lamp: ironLamp(false, false), lampLit: ironLamp(false, true),
    railLamp: ironLamp(true, false), railLampLit: ironLamp(true, true),
    poles: [-1, 1].map(arm => [false, true].map(can => ({ day: woodPole(arm, false, can), lit: woodPole(arm, true, can) }))),
    stop: stood(STOP, { g: '#2e8053', w: '#f2f2ee', r: '#cf3a30', p: post }, 13),
    signal: signal(false), signalLit: signal(true),
    bins: [bins([0, 1]), bins([2, 0, 1]), bins([2, 1])],
    hydrant: stood(HYDRANT, { c: '#b85a1e', b: '#e8822e', l: '#f6a556', d: '#a34f1a' }),
    racks: [rack(null), ...BIKE_COLORS.map(rack)],
    bubbler: stood(BUBBLER, { o: '#b08a4a', w: '#c8ecf5', b: '#7d5f30' }),
    mailbox: stood(MAILBOX, { b: '#2c5296', l: '#4a74bd', w: '#e8eaf0', d: '#1f3d73', k: '#1d1e24' }),
    street: [
      tree(MAPLE, 16, 10, 9, 5), tree(OAK, 17, 11, 9, 6), tree(LOCUST, 15, 9, 8, 7),
      tree(MAPLE, 15, 9, 9, 8), tree(BLOSSOM, 12, 8, 7, 9), tree(PLUM, 12, 8, 7, 10),
    ],
    small: [tree(LOCUST, 11, 7, 6, 11), tree(BLOSSOM, 10, 7, 6, 12), tree(MAPLE, 12, 7, 7, 13)],
  };
}

/** Two lines sagging between a pair of poles. */
function wires(span, upright) {
  const canvas = sheet(upright ? 16 : span + 14, upright ? span + 1 : 9);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(38,40,54,0.5)';
  for (let s = 0; s <= span; s++) {
    const t = s / span, sag = 4 * t * (1 - t);
    if (upright) {
      ctx.fillRect(Math.round(sag * 2), s, 1, 1);
      ctx.fillRect(13 + Math.round(sag * 2), s, 1, 1);
    } else {
      ctx.fillRect(s, Math.round(sag * 4), 1, 1);
      ctx.fillRect(s + 13, Math.round(sag * 6), 1, 1);
    }
  }
  return canvas;
}

/**
 * Sets out the street: lamps and poles at a steady spacing, staggered from one
 * side to the other; trees along the kerb between them; and a scatter of
 * smaller things. Quiet streets get wooden poles, roll carts and bigger trees,
 * busy ones iron lamps, bike racks and trees in wells.
 */
function furnish(ctx, map, world, plan, out) {
  const kit = fittings();
  const { side, hard, taken, index } = plan;
  const put = (sprite, x, y, more) => out.decor.push({ sprite, x, y, ax: sprite.width >> 1, ay: sprite.height - 2, ...more });
  const shadow = (x, y, w) => dot(ctx, dim(0.2), x - (w >> 1) + 2, y, w, 2);
  const kindAt = (x, y) => (x >= 0 && y >= 0 && x < map.w && y < map.h ? side[index(x, y)] : 0);
  const lampAt = (x, y) => {
    const kind = kindAt(x, y);
    return (kind === SOUTH && x % 7 === 3) || (kind === NORTH && x % 7 === 6) || (kind === EAST && y % 7 === 2) || (kind === WEST && y % 7 === 5);
  };
  const treeAtKerb = (x, y, kind) => (kind === SOUTH && x % 5 === 0) || (kind === NORTH && x % 5 === 2) || (kind === EAST && y % 5 === 1) || (kind === WEST && y % 5 === 3);

  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      const ch = map.rows[y][x], i = index(x, y), px = x * T, py = y * T;
      if (ch === '#') {
        // Bridges carry their own lamps, on the rails.
        if (at(map, x, y - 1) === '~' && x % 3 === 1) out.lamps.push({ x: px + 8, y: py + 3, bridge: true, over: -1 });
        if (at(map, x, y + 1) === '~' && x % 3 === 2) out.lamps.push({ x: px + 8, y: py + 15, bridge: true, over: 1 });
        continue;
      }
      if (ch !== ':' || taken.has(i)) continue;
      const kind = side[i], town = hard[i] === 1, roll = hash2(x, y, 140);

      if (kind === CORNER) {
        const n = roadish(at(map, x, y - 1)), e = roadish(at(map, x + 1, y)), s = roadish(at(map, x, y + 1)), w = roadish(at(map, x - 1, y));
        const sx = px + (e ? 4 : 11), sy = py + (s ? 6 : 13);
        if (!town && ((s && e) || (n && w))) { shadow(sx, sy, 5); put(kit.stop, sx, sy); }
        else if (town && ((s && w) || (n && e))) {
          shadow(sx, sy, 5);
          put(kit.signal, sx, sy, { lit: kit.signalLit });
          out.lights.push({ kind: 'pane', x: sx - 1, y: sy - 26, w: 3, h: 2, color: '#ffffff' });
        } else if (town && roll < 0.45) { shadow(sx, sy, 9); put(kit.bubbler, sx, sy); }
        continue;
      }
      if (kind < NORTH || kind > WEST) continue;

      const flat = kind === NORTH || kind === SOUTH;
      const bx = kind === EAST ? px + 11 : kind === WEST ? px + 4 : px + 8;
      const by = kind === SOUTH ? py + 12 : kind === NORTH ? py + 6 : py + 11;
      const dx = kind === EAST ? 1 : kind === WEST ? -1 : 0, dy = kind === SOUTH ? 1 : kind === NORTH ? -1 : 0;
      const before = flat ? [x - 1, y] : [x, y - 1], after = flat ? [x + 1, y] : [x, y + 1];

      // Wooden poles run down one side of a quiet street only, the way they really do.
      const lampHere = lampAt(x, y) && (town || kind === NORTH || kind === WEST);
      if (lampHere) {
        const lamp = { x: bx, y: by, toward: [dx, dy], pole: !town, tx: x, ty: y };
        if (lamp.pole) lamp.arm = dx || (hash2(x, y, 141) < 0.5 ? -1 : 1);
        lamp.can = lamp.pole && hash2(x, y, 142) < 0.35;
        out.lamps.push(lamp);
        shadow(bx + 1, by, 6);
      } else if (treeAtKerb(x, y, kind) && roll < (town ? 0.7 : 0.86)
        && kindAt(...before) === kind && kindAt(...after) === kind && !lampAt(...before) && !lampAt(...after)) {
        const pick = Math.floor(hash2(x, y, 143) * 1000);
        const sprite = town ? kit.small[pick % kit.small.length] : kit.street[pick % kit.street.length];
        if (town) {
          // A square of earth cut out of the pavement, with a grate over it.
          dot(ctx, '#5d5247', bx - 4, by - 3, 9, 6);
          dot(ctx, '#7a6a58', bx - 3, by - 2, 7, 4);
          for (let s = -3; s < 4; s += 2) dot(ctx, '#5d5247', bx + s, by - 2, 1, 4);
        }
        disc(ctx, dim(0.2), bx + (town ? 4 : 6), by + 2, town ? 6 : 9, town ? 2.5 : 3.5);
        put(sprite, bx, by, { sway: town ? 1.3 : 1.7, pink: town ? pick % kit.small.length === 1 : pick % kit.street.length >= 4 });
      } else if (town) {
        if (roll < 0.09) {
          // A blue staple rack, more often than not with a bike locked to it.
          const n = Math.floor(hash2(x, y, 144) * (kit.racks.length + 2));
          shadow(bx, by, 12);
          put(kit.racks[n < kit.racks.length ? n : 0], bx, by);
        }
        else if (roll < 0.11) { shadow(bx, by, 7); put(kit.mailbox, bx, by); }
        else if (roll < 0.125) { shadow(bx, by, 5); put(kit.hydrant, bx, by); }
      } else if (roll < 0.05) {
        const set = kit.bins[Math.floor(hash2(x, y, 145) * kit.bins.length)];
        shadow(bx, by, set.width - 2);
        put(set, bx, by);
      } else if (roll < 0.065) {
        shadow(bx, by, 5);
        put(kit.hydrant, bx, by);
      }
    }
  }

  // Lamps last: each gets its picture, its light, and (for poles down one side of a quiet street) its wires.
  for (const lamp of out.lamps) {
    if (lamp.bridge) {
      put(kit.railLamp, lamp.x, lamp.y, { ax: 5, ay: kit.railLamp.height - 4, lit: kit.railLampLit });
      const hx = lamp.x + 4, hy = lamp.y - 13;
      out.lights.push({ kind: 'pane', x: hx - 1, y: hy, w: 3, h: 1, color: '#ffffff' });
      out.lights.push({ kind: 'halo', x: hx, y: hy + 1, r: 13, color: COOL, k: 0.95 });
      out.lights.push({ kind: 'pool', x: lamp.x + 3, y: lamp.y - lamp.over * 6, r: 34, color: COOL, k: 0.55, squash: 0.8 });
      out.lights.push({ kind: 'streak', x: hx, y: lamp.over > 0 ? lamp.y + 2 : lamp.y - 24, len: 22, up: lamp.over < 0, color: COOL, k: 0.34 });
      continue;
    }
    const [dx, dy] = lamp.toward;
    if (lamp.pole) {
      const pair = kit.poles[lamp.arm < 0 ? 0 : 1][lamp.can ? 1 : 0];
      put(pair.day, lamp.x, lamp.y, { ax: 10, ay: 43, lit: pair.lit });
      const hx = lamp.x + (lamp.arm < 0 ? -7 : 7), hy = lamp.y - 24;
      out.lights.push({ kind: 'pane', x: hx, y: hy, w: 2, h: 1, color: '#ffffff' });
      out.lights.push({ kind: 'halo', x: hx + 1, y: hy + 1, r: 16, color: LED, k: 0.9 });
      out.lights.push({ kind: 'pool', x: hx + 1 + dx * 8, y: lamp.y + 2 + dy * 9, r: 60, color: LED, k: 0.9, squash: 0.78 });
      out.lights.push({ kind: 'streak', x: hx + 1, y: lamp.y + 3, len: 44, color: LED, k: 0.28 });
    } else {
      put(kit.lamp, lamp.x, lamp.y, { ax: 5, ay: kit.lamp.height - 4, lit: kit.lampLit });
      const hx = lamp.x + 4, hy = lamp.y - 25;
      out.lights.push({ kind: 'pane', x: hx - 1, y: hy, w: 3, h: 1, color: '#ffffff' });
      out.lights.push({ kind: 'halo', x: hx, y: hy + 1, r: 17, color: WARM, k: 0.95 });
      out.lights.push({ kind: 'pool', x: lamp.x + 3 + dx * 9, y: lamp.y + 2 + dy * 9, r: 58, color: WARM, k: 0.95, squash: 0.78 });
      out.lights.push({ kind: 'streak', x: hx, y: lamp.y + 3, len: 44, color: WARM, k: 0.3 });
      out.lights.push({ kind: 'streak', x: hx + 2, y: lamp.y + 5, len: 30, color: WARM, k: 0.18 });
    }
  }
  const poles = out.lamps.filter(lamp => lamp.pole);
  for (const a of poles) {
    const [dx, dy] = a.toward;
    if (dy !== -1 && dx !== -1) continue;
    const next = poles.find(b => b.toward[0] === dx && b.toward[1] === dy && (dy ? b.ty === a.ty && b.tx === a.tx + 7 : b.tx === a.tx && b.ty === a.ty + 7));
    if (!next) continue;
    let joined = true;
    for (let s = 1; s < 7; s++) if (kindAt(a.tx + (dy ? s : 0), a.ty + (dy ? 0 : s)) !== kindAt(a.tx, a.ty)) joined = false;
    if (!joined) continue;
    if (dy) out.overhead.push({ sprite: wires(next.x - a.x, false), x: a.x - 6, y: a.y - 39 });
    else out.overhead.push({ sprite: wires(next.y - a.y, true), x: a.x - 6, y: a.y - 39 });
  }
}

// ── The whole town ───────────────────────────────────────────────────────────

/**
 * Paints the map once and returns everything the other files need to bring it
 * to life: the picture by day, the one laid over it after dark, the lights,
 * and whatever stands along the streets.
 */
export function paintGround(map, world = {}) {
  const buildings = world.buildings || [];
  const W = map.w * T, H = map.h * T;
  const canvas = sheet(W, H), ctx = canvas.getContext('2d');
  const dusk = sheet(W, H), night = dusk.getContext('2d');
  const plan = survey(map, world);
  const out = { map, ground: canvas, night: dusk, lights: [], chimneys: [], puddles: [], lamps: [], roofed: [], decor: [], overhead: [] };
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) paintTile(ctx, map, plan, out, x, y);
  for (let y = 0; y < map.h; y++) {
    for (let x = 0; x < map.w; x++) {
      if (!roadish(map.rows[y][x])) continue;
      laneMarks(ctx, map, plan, x, y);
      crosswalk(ctx, plan, x, y);
      sharrow(ctx, map, plan, x, y);
    }
  }
  frontPaths(ctx, map, world, plan);
  // Woods last and from the top down, so each row of firs stands in front of the one behind.
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) if (map.rows[y][x] === '^') woods(ctx, x, y);
  const art = { ctx, night, lights: out.lights, chimneys: out.chimneys };
  for (const b of buildings) paintBuilding(art, b);
  haze(night, W, H, out.lights);

  // Indoors: bright, dry and out of the weather.
  for (let y = 0; y < map.h; y++) {
    let from = -1;
    for (let x = 0; x <= map.w; x++) {
      const inside = x < map.w && map.rows[y][x] === 'c';
      if (inside && from < 0) from = x;
      if (!inside && from >= 0) {
        out.roofed.push({ x: from * T, y: y * T, w: (x - from) * T, h: T });
        out.lights.push({ kind: 'pane', x: from * T - 3, y: y * T - 3, w: (x - from) * T + 6, h: T + 6, color: '#fbfdff' });
        from = -1;
      }
    }
  }

  furnish(ctx, map, world, plan, out);
  out.rows = Array.from({ length: map.h }, () => []);
  for (const d of out.decor) out.rows[Math.max(0, Math.min(map.h - 1, Math.floor(d.y / T)))].push(d);
  out.trees = treeSprites();
  alive(ctx, map, buildings, out);
  out.screens = out.lights.filter(l => l.kind === 'tv');
  out.wet = (px, py) => WET.has(at(map, Math.floor(px / T), Math.floor(py / T)));
  out.mini = paintMini(map, buildings);
  return out;
}

/** A soft patch of shade with a dithered edge, for the crown of a tree to throw on the ground. */
function softShadow(w, h, strength = 0.2) {
  const canvas = sheet(w, h), g = canvas.getContext('2d');
  const image = g.createImageData(w, h), px = image.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / (w / 2), dy = (y + 0.5 - h / 2) / (h / 2);
      const a = Math.max(0, 1 - dx * dx - dy * dy) * 1.6;
      const i = (y * w + x) * 4;
      px[i] = 14;
      px[i + 1] = 22;
      px[i + 2] = 40;
      px[i + 3] = Math.round((Math.min(3, Math.floor(a * 3 + bayer(x, y))) / 3) * strength * 255);
    }
  }
  g.putImageData(image, 0, 0);
  return canvas;
}

const LAWN_INK = new Set([...GRASS, '#4f8a41', '#8cc66d', '#568f45', '#84be67'].map(hex => parseInt(hex.slice(1), 16)));

/**
 * What the wind needs to know about the finished picture: which trees may throw
 * a moving shadow (not those hard against a building), where the leafy crowns
 * are (leaves and petals come off them), and a few spots of open lawn on each
 * grass tile where a blade can catch the light. The lawn is read back from the
 * painting itself, so paths, shadows and whatever else was laid over the grass
 * are left alone.
 */
function alive(ctx, map, buildings, out) {
  const blocks = buildings.filter(b => (b.kind || 'house') !== 'cart').map(b => ({ x: b.x * T, y: b.y * T, w: b.w * T, h: b.h * T }));
  const open = (x0, y0, x1, y1) => !blocks.some(b => x1 > b.x && x0 < b.x + b.w && y1 > b.y && y0 < b.y + b.h);
  out.soft = [softShadow(30, 12), softShadow(22, 9)];
  out.shaded = new Uint8Array(map.w * map.h);
  out.blades = new Int16Array(map.w * map.h * 3).fill(-1);
  out.canopies = [];
  for (let y = 0; y < map.h; y++) {
    const row = map.rows[y];
    let px = null;
    for (let x = 0; x < map.w; x++) {
      const i = y * map.w + x;
      if (row[x] === 'T') {
        const kind = treeAt(x, y);
        out.shaded[i] = open(x * T - 2, y * T + 9, x * T + 30, y * T + 23) ? 1 : 0;
        if (kind >= 4) out.canopies.push({ x: x * T + 8, y: y * T + 15, h: Math.round(out.trees[kind].height * 0.55), pink: kind === 7 });
      } else if (row[x] === '.') {
        if (!px) px = ctx.getImageData(0, y * T, map.w * T, T).data;
        let found = 0;
        for (let n = 0; n < 7 && found < 3; n++) {
          const ox = Math.floor(hash2(x * 5 + n, y, 171) * T), oy = Math.floor(hash2(x, y * 5 + n, 172) * T);
          const at4 = (oy * map.w * T + x * T + ox) * 4;
          if (px[at4 + 3] === 255 && LAWN_INK.has((px[at4] << 16) | (px[at4 + 1] << 8) | px[at4 + 2])) out.blades[i * 3 + found++] = oy * T + ox;
        }
      }
    }
  }
  for (const d of out.decor) {
    if (!d.sway) continue;
    d.shade = open(d.x - 6, d.y - 4, d.x + 22, d.y + 9);
    out.canopies.push({ x: d.x, y: d.y, h: Math.round(d.sprite.height * 0.55), pink: !!d.pink });
  }
}

const MINI = {
  '.': '#a9d08c', ':': '#dedbd1', '=': '#fbfaf5', '#': '#fbfaf5', c: '#3aa39c', d: '#cdb48d',
  '~': '#7bb7dc', '^': '#5d9b5b', T: '#7fb873', b: '#8fc27c', f: '#b9a98c', w: '#9aa3ad',
};

/** One pixel per tile, drawn like a street map: pale roads, green land, blue water. */
export function paintMini(map, buildings) {
  const canvas = sheet(map.w, map.h);
  const ctx = canvas.getContext('2d');
  for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) dot(ctx, MINI[map.rows[y][x]] || '#000', x, y);
  for (const b of buildings) {
    dot(ctx, shade(b.wall || '#cfc7b6', 0.86), b.x, b.y, b.w, b.h);
    dot(ctx, shade(b.roof || '#6d4c3c', 1.1), b.x, b.y, b.w, 1);
  }
  return canvas;
}

function glint(ctx, x, y, t) {
  const beat = Math.floor(t * 1.6 + hash2(x, y, 8) * 8);
  const r = hash2(x + beat * 7, y - beat * 3, 5);
  if (r < 0.22) {
    dot(ctx, 'rgba(236,248,255,0.55)', x * T + 2 + (Math.floor(r * 500) % 11), y * T + 3 + (Math.floor(r * 4000) % 10), 3, 1);
  }
}

/** A ring spreading where a raindrop has landed. Each patch of ground gets its own beat. */
function splashes(ctx, scene, cam, vw, vh, t, rain) {
  const cell = 24;
  const x0 = Math.floor(cam.x / cell), x1 = Math.floor((cam.x + vw) / cell);
  const y0 = Math.floor(cam.y / cell), y1 = Math.floor((cam.y + vh) / cell);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (hash2(cx, cy, 64) > rain) continue;
      const beat = t * 1.9 + hash2(cx, cy, 61) * 7;
      const n = Math.floor(beat), age = beat - n;
      if (age > 0.55) continue;
      const px = cx * cell + Math.floor(hash2(cx + n * 3, cy, 62) * cell), py = cy * cell + Math.floor(hash2(cx, cy + n * 5, 63) * cell);
      const ch = at(scene.map, Math.floor(px / T), Math.floor(py / T));
      if (ch === 'c' || ch === 'w' || ch === null) continue;
      const firm = ch === ':' || ch === '=' || ch === '#' || ch === '~';
      const ink = `rgba(214,232,250,${((firm ? 0.6 : 0.3) * (1 - age / 0.55)).toFixed(2)})`;
      if (age < 0.16) {
        dot(ctx, ink, px, py - 1, 1, 2);
      } else {
        const r = age < 0.34 ? 1 : 2;
        dot(ctx, ink, px - r, py, 1, 1);
        dot(ctx, ink, px + r, py, 1, 1);
        if (firm) { dot(ctx, ink, px - r + 1, py - 1, r * 2 - 1, 1); dot(ctx, ink, px - r + 1, py + 1, r * 2 - 1, 1); }
      }
    }
  }
}

function blit(ctx, image, cam, vw, vh) {
  const sx = Math.max(0, cam.x), sy = Math.max(0, cam.y);
  const sw = Math.min(image.width - sx, vw - (sx - cam.x)), sh = Math.min(image.height - sy, vh - (sy - cam.y));
  if (sw > 0 && sh > 0) ctx.drawImage(image, sx, sy, sw, sh, sx - cam.x, sy - cam.y, sw, sh);
}

/** A slow line of lighter water sliding downstream, so the river is never quite still. */
function current(ctx, x, y, t, sub) {
  const h = hash2(x, y, 16);
  if (h > 0.7) return;
  const off = snap((h * 97 + t * (2.5 + hash2(x, y, 17) * 2)) % T, sub), py = y * T + 5 + Math.floor(hash2(x, y, 18) * 8);
  const first = Math.min(5, T - off);
  ctx.fillStyle = 'rgba(150,206,230,0.4)';
  ctx.fillRect(x * T + off, py, first, 1);
  if (first < 5) ctx.fillRect(x * T, py, 5 - first, 1);
}

/** In a gust, blades of grass catch the light in thin bands that run with the wind. */
function ripple(ctx, scene, x0, x1, y0, y1, t) {
  const { map, blades } = scene;
  ctx.fillStyle = 'rgba(196,238,150,0.55)';
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = (y * map.w + x) * 3;
      if (blades[i] < 0) continue;
      const g = gust(x * T + 8, y * T + 8, t);
      if (g < 0.25) continue;
      const edge = 1.15 - 0.55 * g;
      for (let k = 0; k < 3 && blades[i + k] >= 0; k++) {
        const bx = x * T + (blades[i + k] % T), by = y * T + Math.floor(blades[i + k] / T);
        if (Math.sin((bx * WIND.x + by * WIND.y - t * 40) * 0.16 + k * 1.9) > edge) ctx.fillRect(bx, by, 1, 1);
      }
    }
  }
}

/** A bush's lit leaves shift a pixel when the wind gets into it. */
function shimmer(ctx, x, y, t) {
  const g = gust(x * T + 8, y * T + 8, t);
  if (g < 0.2) return;
  const beat = Math.sin(t * 5.5 + hash2(x, y, 24) * 6.3);
  ctx.fillStyle = 'rgba(134,206,120,0.85)';
  if (beat > 0.1) ctx.fillRect(x * T + 6, y * T + 5, 1, 1);
  if (beat < 0.4) ctx.fillRect(x * T + 11, y * T + 4, 1, 1);
}

/**
 * Draws a tree leaning with the wind. The foot stays where it is rooted and
 * each band above it slides a little further over, in steps as fine as the
 * screen can show. A fir (`whip`) keeps a stiff trunk and gives at the tip.
 */
function swayed(ctx, sprite, x, y, lean, foot, whip, sub) {
  if (!lean) {
    ctx.drawImage(sprite, x, y);
    return;
  }
  const w = sprite.width, crown = sprite.height - foot, bands = Math.ceil(crown / 6);
  // Bands that end up pushed the same distance go down as one piece.
  let low = sprite.height, shift = 0;
  for (let i = 0; i <= bands; i++) {
    const top = Math.max(0, crown - i * 6), k = (i + 1) / bands;
    const next = i < bands ? snap(lean * (whip ? k * k : k), sub) : NaN;
    if (next === shift) continue;
    ctx.drawImage(sprite, 0, top, w, low - top, x + shift, y + top, w, low - top);
    low = top;
    shift = next;
  }
}

/**
 * Draws the visible part of the world. `things` are the movable pieces, each
 * { y, draw }, sorted with the trees, poles and everything else that stands up
 * so people can walk behind them. `minutes` is the time of day, `rain` how hard
 * it is coming down (0 to 1), and `time` what keeps the water, the weather and
 * the wind moving (0 holds everything still). `sub` is how many screen pixels
 * one game pixel is: things that move may sit on that finer grid. A scene that has been given its air (see light.mjs) gets the shadows
 * of its clouds here, between the ground and all of that.
 */
export function drawScene(ctx, scene, cam, vw, vh, things, { time = 0, minutes, rain = 0, sub = 1 } = {}) {
  const { map } = scene;
  const { night } = skyAt(minutes);
  blit(ctx, scene.ground, cam, vw, vh);
  if (night > 0.01) {
    ctx.globalAlpha = night;
    blit(ctx, scene.night, cam, vw, vh);
    ctx.globalAlpha = 1;
  }
  if (scene.air) scene.air.under(ctx, cam, vw, vh, { minutes, time, rain, sub });
  const lampsOn = night > 0.3, day = 1 - night;
  const x0 = Math.max(0, Math.floor(cam.x / T) - 1), x1 = Math.min(map.w - 1, Math.floor((cam.x + vw) / T) + 1);
  const y0 = Math.max(0, Math.floor(cam.y / T) - 1), y1 = Math.min(map.h - 1, Math.floor((cam.y + vh) / T) + 3);
  const all = things.slice();
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(-cam.x, -cam.y);
  if (time) ripple(ctx, scene, x0, x1, y0, y1, time);
  // The shade of a crown lies down and to the right of its trunk (the sun is up and to the left),
  // goes under everything that stands, slides as the tree leans and is gone by dark.
  const shadow = (soft, x, y, lean) => {
    if (day < 0.03) return;
    ctx.globalAlpha = day;
    ctx.drawImage(soft, snap(x + lean * 0.6, sub) - (soft.width >> 1), y - (soft.height >> 1));
    ctx.globalAlpha = 1;
  };
  for (let y = y0; y <= y1; y++) {
    const row = map.rows[y];
    for (let x = x0; x <= x1; x++) {
      if (row[x] === '~') {
        if (at(map, x, y + 1) !== '#') {
          if (time) current(ctx, x, y, time, sub);
          glint(ctx, x, y, time);
        }
      } else if (row[x] === 'T') {
        const kind = treeAt(x, y), sprite = scene.trees[kind], stiff = kind < 4;
        const bx = x * T + 8 + Math.floor(hash2(x, y, 22) * 3) - 1;
        const lean = sway(bx, y * T, time, stiff ? 1.1 : 1.7);
        if (scene.shaded[y * map.w + x]) shadow(scene.soft[0], bx + 6, y * T + 16, lean);
        all.push({ y: y * T + 15, draw: () => swayed(ctx, sprite, bx - (sprite.width >> 1), y * T + 16 - sprite.height, lean, stiff ? 7 : 6, stiff, sub) });
      } else if (row[x] === 'b' && time) {
        shimmer(ctx, x, y, time);
      }
    }
    for (const d of scene.rows[y]) {
      if (d.x < cam.x - 24 || d.x > cam.x + vw + 24) continue;
      const sprite = lampsOn && d.lit ? d.lit : d.sprite;
      if (d.sway) {
        const lean = sway(d.x, d.y, time, d.sway);
        if (d.shade) shadow(scene.soft[d.sway > 1.5 ? 0 : 1], d.x + (d.sway > 1.5 ? 7 : 5), d.y + 3, lean);
        all.push({ y: d.y, draw: () => swayed(ctx, sprite, d.x - d.ax, d.y - d.ay, lean, 6, false, sub) });
      } else {
        all.push({ y: d.y, draw: () => ctx.drawImage(sprite, d.x - d.ax, d.y - d.ay) });
      }
    }
  }
  if (rain > 0) splashes(ctx, scene, cam, vw, vh, time, rain);
  // Whatever is on the television, seen from the street. Anyone in front of the window stands in front of it.
  if (lampsOn) {
    for (const tv of scene.screens) {
      if (tv.x < cam.x - 12 || tv.x > cam.x + vw || tv.y < cam.y - 12 || tv.y > cam.y + vh) continue;
      const beat = hash2(Math.floor(time * 7), tv.x + tv.y, 6);
      if (beat > 0.68) dot(ctx, 'rgba(228,238,255,0.6)', tv.x, tv.y, tv.w, tv.h - 3);
      else if (beat < 0.3) dot(ctx, 'rgba(18,24,70,0.42)', tv.x, tv.y, tv.w, tv.h - 3);
    }
  }
  all.sort((a, b) => a.y - b.y);
  for (const thing of all) thing.draw();
  // Wires go over everybody's head.
  for (const wire of scene.overhead) {
    if (wire.x > cam.x + vw || wire.x + wire.sprite.width < cam.x || wire.y > cam.y + vh || wire.y + wire.sprite.height < cam.y) continue;
    ctx.drawImage(wire.sprite, wire.x, wire.y);
  }
  ctx.restore();
}
