/**
 * world.mjs
 *
 * The rules of a small tile adventure, with no canvas or DOM in sight: how a
 * map is built from a short list of shapes, what counts as solid, and how the
 * little script language makes its decisions. The browser game and the Node
 * script that checks a world before it ships both run this same code.
 *
 * A world is plain data (see validateWorld for what it may contain). Nothing
 * in this folder knows about any particular place or person.
 */

export const TILE = 16;

/** One character per tile. `cover` marks things someone could hide behind. */
export const TILES = {
  '.': { name: 'grass' },
  ':': { name: 'paving' },
  '=': { name: 'road', road: true },
  '#': { name: 'bridge', road: true },
  c: { name: 'carpet' },
  d: { name: 'dirt' },
  '~': { name: 'water', solid: true },
  '^': { name: 'woods', solid: true, cover: true },
  T: { name: 'tree', solid: true, cover: true },
  b: { name: 'bush', solid: true, cover: true },
  f: { name: 'fence', solid: true },
  w: { name: 'wall', solid: true, cover: true },
};

/** Small seeded generator, so a scattered forest is the same on every visit. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A stable 0..1 value for a tile, used for texture that must not flicker. */
export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Builds the tile grid from a list of drawing steps, applied in order:
 *
 *   ["rect", ch, x, y, w, h]            filled block
 *   ["frame", ch, x, y, w, h]           outline only (fences)
 *   ["line", ch, x1, y1, x2, y2, width] straight or diagonal stroke (rivers)
 *   ["road", x, y, w, h]                road; becomes a bridge over water and
 *                                       grows a pavement where it meets grass
 *   ["scatter", ch, x, y, w, h, chance, seed, on]   sprinkle over `on` tiles
 *   ["rows", x, y, [..strings]]         stamp literal rows; spaces are skipped
 *   ["set", ch, x, y]                   one tile
 */
export function buildMap({ w, h, ops = [] }) {
  const grid = Array.from({ length: h }, () => new Array(w).fill('.'));
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const get = (x, y) => (inside(x, y) ? grid[y][x] : null);
  const put = (x, y, ch) => { if (inside(x, y)) grid[y][x] = ch; };
  const each = (x, y, bw, bh, fn) => {
    for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) fn(i, j);
  };

  for (const [op, ...a] of ops) {
    if (op === 'rect') {
      const [ch, x, y, bw, bh] = a;
      each(x, y, bw, bh, (i, j) => put(i, j, ch));
    } else if (op === 'frame') {
      const [ch, x, y, bw, bh] = a;
      each(x, y, bw, bh, (i, j) => {
        if (i === x || j === y || i === x + bw - 1 || j === y + bh - 1) put(i, j, ch);
      });
    } else if (op === 'line') {
      const [ch, x1, y1, x2, y2, width = 1] = a;
      const lo = -Math.floor((width - 1) / 2), hi = Math.floor(width / 2);
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let s = 0; s <= steps; s++) {
        const t = steps ? s / steps : 0;
        const cx = Math.round(x1 + (x2 - x1) * t), cy = Math.round(y1 + (y2 - y1) * t);
        for (let dy = lo; dy <= hi; dy++) for (let dx = lo; dx <= hi; dx++) put(cx + dx, cy + dy, ch);
      }
    } else if (op === 'road') {
      const [x, y, bw, bh] = a;
      each(x, y, bw, bh, (i, j) => put(i, j, get(i, j) === '~' || get(i, j) === '#' ? '#' : '='));
      each(x - 1, y - 1, bw + 2, bh + 2, (i, j) => { if (get(i, j) === '.') put(i, j, ':'); });
    } else if (op === 'scatter') {
      const [ch, x, y, bw, bh, chance, seed = 1, on = '.'] = a;
      const next = rng(seed);
      each(x, y, bw, bh, (i, j) => {
        const roll = next();
        if (roll < chance && get(i, j) === on) put(i, j, ch);
      });
    } else if (op === 'rows') {
      const [x, y, rows] = a;
      rows.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== ' ') put(x + i, y + j, ch); }));
    } else if (op === 'set') {
      const [ch, x, y] = a;
      put(x, y, ch);
    } else {
      throw new Error(`Unknown map step "${op}"`);
    }
  }
  return { w, h, rows: grid.map(row => row.join('')) };
}

const footprint = (b, fn) => {
  for (let j = b.y; j < b.y + b.h; j++) for (let i = b.x; i < b.x + b.w; i++) fn(i, j);
};

/**
 * The tiles a fixed thing stands on. Most take one; a parked car takes two,
 * end to end along the way it points.
 */
export function propTiles(a) {
  const x = Math.floor(a.x), y = Math.floor(a.y);
  if (a.prop !== 'car') return [[x, y]];
  return a.dir === 'left' || a.dir === 'right' ? [[x, y], [x + 1, y]] : [[x, y], [x, y + 1]];
}

/** 1 where nobody can walk: solid tiles, buildings and fixed props. */
export function solidGrid(world, map) {
  const solid = new Uint8Array(map.w * map.h);
  const mark = (x, y) => { if (x >= 0 && y >= 0 && x < map.w && y < map.h) solid[y * map.w + x] = 1; };
  map.rows.forEach((row, y) => [...row].forEach((ch, x) => { if (!TILES[ch] || TILES[ch].solid) mark(x, y); }));
  for (const b of world.buildings || []) footprint(b, mark);
  for (const a of world.actors || []) if (a.block) propTiles(a).forEach(([x, y]) => mark(x, y));
  return solid;
}

/** 1 where there is something to hide behind: trees, bushes, walls, buildings, parked cars. */
export function coverGrid(world, map) {
  const cover = new Uint8Array(map.w * map.h);
  const mark = (x, y) => { if (x >= 0 && y >= 0 && x < map.w && y < map.h) cover[y * map.w + x] = 1; };
  map.rows.forEach((row, y) => [...row].forEach((ch, x) => { if (TILES[ch]?.cover) mark(x, y); }));
  for (const b of world.buildings || []) footprint(b, mark);
  for (const a of world.actors || []) if (a.prop === 'car' && a.block) propTiles(a).forEach(([x, y]) => mark(x, y));
  return cover;
}

/**
 * How hard it is raining at a time of day, from 0 to 1. The weather is "clear",
 * "drizzle" (all day), or { showers: [[from, to], ..] } in minutes since
 * midnight, each of which builds and passes over a quarter of an hour.
 */
export function rainAt(weather, minutes) {
  if (weather === 'drizzle' || weather === 'rain') return 1;
  let most = 0;
  for (const [from, to] of weather?.showers || []) {
    most = Math.max(most, Math.min(1, (minutes - from) / 15, (to - minutes) / 15));
  }
  return Math.max(0, most);
}

/** Every tile you can walk to from (sx, sy). */
export function flood(map, solid, sx, sy) {
  const seen = new Uint8Array(map.w * map.h);
  if (sx < 0 || sy < 0 || sx >= map.w || sy >= map.h || solid[sy * map.w + sx]) return seen;
  const queue = [sx, sy];
  seen[sy * map.w + sx] = 1;
  for (let q = 0; q < queue.length; q += 2) {
    const x = queue[q], y = queue[q + 1];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.w || ny >= map.h) continue;
      const at = ny * map.w + nx;
      if (seen[at] || solid[at]) continue;
      seen[at] = 1;
      queue.push(nx, ny);
    }
  }
  return seen;
}

/**
 * How many steps it takes to walk from (sx, sy) to each tile within `limit`
 * tiles of it. `at(x, y)` answers -1 for anywhere that cannot be reached.
 */
export function distanceField(map, solid, sx, sy, limit = 12) {
  const size = limit * 2 + 1, ox = sx - limit, oy = sy - limit;
  const steps = new Int16Array(size * size).fill(-1);
  const open = (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h && !solid[y * map.w + x];
  const at = (x, y) => {
    const i = x - ox, j = y - oy;
    return i < 0 || j < 0 || i >= size || j >= size ? -1 : steps[j * size + i];
  };
  if (open(sx, sy)) {
    const queue = [sx, sy];
    steps[limit * size + limit] = 0;
    for (let q = 0; q < queue.length; q += 2) {
      const x = queue[q], y = queue[q + 1], d = at(x, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, i = nx - ox, j = ny - oy;
        if (i < 0 || j < 0 || i >= size || j >= size || steps[j * size + i] !== -1 || !open(nx, ny)) continue;
        steps[j * size + i] = d + 1;
        queue.push(nx, ny);
      }
    }
  }
  return { at, limit };
}

/**
 * The goals in play right now: the first whose condition holds. When that one
 * is marked `near`, every other `near` goal that holds comes along too, so the
 * game can point at whichever is closest. An errand somebody has sent you on
 * is marked `side` as well, and while one of those holds it crowds out the
 * rest: you are pointed at the errand until it is done.
 */
export function currentGoals(goals = [], vars = {}) {
  const first = goals.find(goal => test(goal.when, vars));
  if (!first) return [];
  if (!first.near) return [first];
  const near = goals.filter(goal => goal.near && test(goal.when, vars));
  const side = near.filter(goal => goal.side);
  return side.length ? side : near;
}

/** The tile you stand on to use a building's door. */
export function doorStep(b) {
  return { x: b.x + b.door, y: b.y + b.h };
}

/**
 * Conditions are plain objects, every key of which must hold:
 *   { met: 1 }            the variable equals 1 (unset variables count as 0)
 *   { cans: ">=3" }       comparisons: >= <= > < != =
 *   { pick: "red" }       or an exact string
 * An array of conditions passes when any one of them does. No condition
 * at all always passes.
 */
export function test(cond, vars = {}) {
  if (cond == null) return true;
  if (Array.isArray(cond)) return cond.some(one => test(one, vars));
  return Object.entries(cond).every(([key, want]) => {
    const have = vars[key] ?? 0;
    if (typeof want === 'string') {
      const m = want.match(/^(>=|<=|!=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/);
      if (!m) return have === want;
      const a = Number(have), b = Number(m[2]);
      return { '>=': a >= b, '<=': a <= b, '!=': a !== b, '>': a > b, '<': a < b, '=': a === b }[m[1]];
    }
    return Number(have) === Number(want);
  });
}

/** "You have {cans} cans" with the current variables dropped in. */
export function fill(text, vars = {}) {
  return String(text).replace(/\{([\w.]+)\}/g, (_, key) => vars[key] ?? 0);
}

/** 1035 → "5:15 PM" */
export function clockText(minutes) {
  const total = Math.floor(minutes);
  const h = Math.floor(total / 60) % 24, m = total % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * Everyone who can speak, mapped to how they look (null for a voice with no
 * face, like a text message). Lines name their speaker as "Name: words".
 */
export function speakerLooks(world) {
  const look = ref => (typeof ref === 'string' ? world.looks?.[ref] : ref) || null;
  const names = new Map();
  if (world.player?.name) names.set(world.player.name, look(world.player.look));
  for (const a of world.actors || []) if (a.name && !names.has(a.name)) names.set(a.name, look(a.look));
  for (const [name, ref] of Object.entries(world.voices || {})) names.set(name, look(ref));
  (world.chasers?.list || []).forEach(c => { if (c.name) names.set(c.name, look(c.look)); });
  return names;
}

/** Splits "Name: words" when Name is someone who can speak; otherwise it is narration. */
export function parseLine(line, names) {
  const at = line.indexOf(': ');
  if (at > 0) {
    const who = line.slice(0, at);
    if (names.has(who)) return { who, text: line.slice(at + 2) };
  }
  return { who: '', text: line };
}

/** Visits every step of a script, including the branches inside it. */
export function walkSteps(steps, visit) {
  for (const step of steps || []) {
    visit(step);
    if (!step || typeof step !== 'object') continue;
    walkSteps(step.then, visit);
    walkSteps(step.else, visit);
    (step.cases || []).forEach(c => walkSteps(c.do, visit));
    (Array.isArray(step.choose) ? step.choose : []).forEach(o => walkSteps(o.do, visit));
    walkSteps(step.win, visit);
    walkSteps(step.lose, visit);
  }
}

const STEP_KEYS = [
  'if', 'cases', 'set', 'add', 'choose', 'toast', 'sfx', 'wait', 'place', 'move', 'face', 'ai',
  'play', 'card', 'fade', 'teleport', 'run', 'end', 'chaser', 'shake', 'bubble', 'clock', 'tip', 'arrive',
];

/** The little games a script can start with { play: name }. */
export const GAMES = ['steady', 'pour'];

/** The fixed things an actor can be instead of a person. */
export const PROPS = ['sign', 'table', 'lumber', 'bench', 'swing', 'slide', 'pole', 'car'];

/** A script is a list of steps, or the name of a shared one in world.scripts. */
export function scriptOf(world, ref) {
  return (typeof ref === 'string' ? world.scripts?.[ref] : ref) || null;
}

/** Every script a world contains, with a label for error messages. */
export function allScripts(world) {
  const list = [];
  for (const [name, steps] of Object.entries(world.scripts || {})) list.push([`scripts.${name}`, steps]);
  for (const a of world.actors || []) {
    if (a.talk) list.push([`${a.id || a.name}.talk`, a.talk]);
    if (a.touch) list.push([`${a.id || a.name}.touch`, a.touch]);
  }
  for (const b of world.buildings || []) if (b.talk) list.push([`${b.id}.talk`, b.talk]);
  for (const item of world.items || []) if (item.script) list.push([`${item.id}.script`, item.script]);
  for (const z of world.zones || []) if (z.enter) list.push([`${z.id}.enter`, z.enter]);
  (world.chasers?.list || []).forEach((c, i) => { if (c.say) list.push([`chaser ${i + 1}`, c.say]); });
  return list;
}

/**
 * The words a look may use, so that a slip of the pen is caught instead of
 * quietly drawing the default. What each one looks like is in sprites.mjs and
 * faces.mjs, which draw them.
 */
export const LOOK_WORDS = {
  hairStyle: ['short', 'buzz', 'bald', 'receding', 'swept', 'wavy', 'mop', 'curlytop', 'curls', 'curly', 'bob', 'long', 'bun', 'back', 'quiff'],
  beardStyle: ['full', 'big', 'short', 'stubble', 'moustache'],
  pattern: ['stripes', 'plaid', 'apron', 'floral', 'knit', 'collar', 'open', 'quilt', 'hoodie', 'jersey', 'wrap'],
  sleeves: ['short'],
  build: ['slim', 'heavy'],
  hat: ['beret', 'cap', 'helmet'],
  shades: ['up'],
  hold: ['can', 'glass', 'hammer', 'violin', 'loaf', 'tray', 'burrito', 'camera', 'box'],
  face: ['oval', 'round', 'long', 'soft'],
  gaze: ['open', 'squint', 'half', 'wide'],
  brows: ['thick'],
  brow: ['raised', 'high'],
  mouth: ['smile', 'grin', 'smirk', 'flat', 'wide'],
  portrait: ['low'],
};

/**
 * Checks a world before it ships. Returns a list of problems in plain words;
 * an empty list means everything a player needs can be reached and every
 * script refers to things that exist.
 *
 * What a world may contain (positions are in tiles; every list is optional):
 *
 *   title, player { name, look }, start { x, y, dir }
 *   looks      { key: look }  described at the top of sprites.mjs and faces.mjs; the words are in LOOK_WORDS
 *   voices     { Name: lookKey | null }  speakers with no body: a text message, a narrator
 *   vars       starting values for the variables scripts read and change
 *   map        { w, h, ops }  see buildMap
 *   buildings  { id, kind: house | shop | tower | cart, x, y, w, h, stories, wall, roof, trim,
 *                sign, signBg, signColor, awning, door, doorColor, lit, tv, talk }
 *              solid all over; `door` counts tiles from the left wall, and `talk` runs from the step below it;
 *              `lit` turns every window on (true) or off (false) where chance would decide, `tv` puts a screen in one
 *   actors     { id, name, look, x, y, dir, hidden, talk, touch }, plus any of:
 *              ai: stand | wander | skittish | follow, tuned by speed, roam, rest, scare, wily (0 to 1: how hard it avoids
 *              the corners of its pen), pen [x, y, w, h], yap
 *              window: [buildingId, n]  at an upstairs window, not on the ground
 *              prop: sign | table | lumber | bench | swing | slide | pole | car  a thing, not a person (block: true makes it solid);
 *                a car is parked on the road, two tiles long from (x, y) the way `dir` points, in `color`, with
 *                `roof: rack | boat` if it carries something, and people can hide behind it
 *              dog: true  four legs;  turn: false  never turns to face you;  loose: true  need not be reachable at the start
 *   items      { id, kind: can | bottle | piece | lime | beacon, x, y, script, when, stay }  picked up by walking over them;
 *              stay: true leaves it where it was, drawn as used (a beacon burns)
 *   zones      { id, x, y, w, h, name, enter, when, once }  a name to show and a script to run on the way in
 *   lanes      { x, y0, y1, dir, speed, gap: [min, max] }  a column of road with traffic on it
 *   goals      { text, at, when, near, side }  see currentGoals; `at` is an actor, a building or [x, y]
 *   hud        { label, var, of, when }  counters along the top
 *   clock      { start, due, rate }  minutes since midnight, which decides the light and is never shown;
 *              `rate` is game minutes for each second of walking (leave it out and only scripts move the day on).
 *              The light follows it: bright through the day, lamps on as evening comes.
 *   weather    "clear" | "drizzle" | { showers: [[from, to], ..] }  see rainAt
 *   bridges    { x, y, w, h, steel, truss }  the colour of a bridge's ironwork, and whether it has any overhead
 *   labels     { text, x, y, tone }  place names on the map
 *   cover      { at: [x, y], w, h, cast: [[look, x, y, dir], ..] }  the picture on the game's row in the list
 *   chasers    { when, first, every: [min, max], time, list: [{ name, look, say, when }] }
 *              people who step out from behind things and give chase while `when` holds; one with a `when`
 *              of their own stops stepping out once it fails
 *   scripts    { name: [steps] }  wherever a script is wanted, a name from here or a list of steps will do.
 *              The game runs `start`, `hit` (by a car), `caught`, `dodged` and `bonked` itself.
 *
 * A step is a line ("Name: words" from someone, or plain narration, with {var} filled in) or one of:
 *
 *   { if: cond, then: [..], else: [..] }       { cases: [{ when: cond, do: [..] }, ..] }  the first match runs
 *   { set: { var: value } }                    { add: { var: n } }
 *   { prompt: line, choose: [{ text, when, do: [..] }, ..] }
 *   { toast: text }  { sfx: name }  { wait: seconds }  { shake: seconds }  { clock: minutes | { at: minutes } }
 *   { tip: text, touch: text, until: move | talk | map, for: seconds }   a tip about the controls that stays until then, or until
 *                                              { tip: "" }; [W] draws a key; `touch` is the wording for a phone
 *   { arrive: { title, text } }                a place name fades in with a chime; nothing waits for it
 *   { bubble: actor | "player", text, time }
 *   { place: actor, at: [x, y], dir }          { place: actor, hide: true }
 *   { move: actor, to: [x, y], speed }         add wait: false to carry on while they walk
 *   { face: actor, dir }  dir may be "player"  { ai: actor, mode }
 *   { teleport: [x, y], dir }                  { fade: "out" | "in", time }
 *   { card: { building, kicker, title, text, button } }
 *   { play: "steady", time, rise, push, ready, title, hint, sound, win: [..], lose: [..] }
 *   { play: "pour", title, hint, speed, spill: var, win: [..] }  catch what a bottle pours; the share that missed, 0 to 100, lands in `spill`
 *   { run: scriptName }                        { chaser: "now" | "clear" }
 *   { end: { kicker, title, text, stats: [[label, value, when], ..], again, leave } }
 *
 * Conditions are described at `test`. Three variables are kept up to date for them: `time` (the clock
 * as text), `late` (1 once the clock is past `due`) and `done` (1 after an ending).
 */
export function validateWorld(world, { sounds = null } = {}) {
  const problems = [];
  const bad = message => problems.push(message);

  let map;
  try {
    map = buildMap(world.map || {});
  } catch (err) {
    return [err.message];
  }
  if (!map.w || !map.h) return ['The map needs a width and a height.'];
  map.rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (!TILES[ch]) bad(`Unknown tile "${ch}" at ${x},${y}.`);
  }));

  const drawn = Object.entries(world.looks || {}).map(([key, look]) => [`The look "${key}"`, look]);
  (world.chasers?.list || []).forEach((c, i) => { if (c.look && typeof c.look === 'object') drawn.push([`Chaser ${i + 1}`, c.look]); });
  for (const [who, look] of drawn) {
    for (const [field, words] of Object.entries(LOOK_WORDS)) {
      if (look[field] != null && !words.includes(look[field])) bad(`${who} has a ${field} nobody can draw: ${look[field]}.`);
    }
  }

  const inside = (x, y) => x >= 0 && y >= 0 && x < map.w && y < map.h;
  const solid = solidGrid(world, map);
  const start = world.start || {};
  if (!inside(start.x, start.y) || solid[start.y * map.w + start.x]) {
    return [...problems, 'The start position is not on walkable ground.'];
  }
  const reach = flood(map, solid, start.x, start.y);
  const canStand = (x, y) => inside(x, y) && reach[y * map.w + x] === 1;
  const canTouch = (x, y) => canStand(x, y)
    || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => canStand(x + dx, y + dy));

  const ids = new Set();
  const claim = (id, what) => {
    if (!id) return;
    if (ids.has(id)) bad(`Two things share the id "${id}" (${what}).`);
    ids.add(id);
  };

  const buildings = new Map();
  for (const b of world.buildings || []) {
    claim(b.id, 'building');
    buildings.set(b.id, b);
    if (!inside(b.x, b.y) || !inside(b.x + b.w - 1, b.y + b.h - 1)) bad(`Building "${b.id}" is off the map.`);
    if (b.door != null && (b.door < 0 || b.door >= b.w)) bad(`Building "${b.id}" has its door outside its walls.`);
    footprint(b, (i, j) => {
      const ch = inside(i, j) ? map.rows[j][i] : null;
      if (ch === 'T' || ch === 'b' || ch === '^' || ch === 'f') bad(`Something is growing through "${b.id}" at ${i},${j}.`);
    });
    if (b.talk) {
      if (b.door == null) bad(`Building "${b.id}" has something to say but no door.`);
      else if (!canStand(doorStep(b).x, doorStep(b).y)) bad(`Nobody can reach the door of "${b.id}".`);
    }
  }

  const actors = new Map();
  for (const a of world.actors || []) {
    const label = a.id || a.name || '(unnamed)';
    claim(a.id, 'actor');
    if (a.id) actors.set(a.id, a);
    if (typeof a.look === 'string' && !world.looks?.[a.look]) bad(`"${label}" uses a look that does not exist: ${a.look}.`);
    if (a.window) {
      if (!buildings.has(a.window[0])) bad(`"${label}" is at the window of a building that does not exist.`);
      continue;
    }
    const x = Math.floor(a.x), y = Math.floor(a.y);
    if (a.prop && !PROPS.includes(a.prop)) bad(`"${label}" is a kind of thing nobody can draw: ${a.prop}.`);
    if (!propTiles(a).every(([i, j]) => inside(i, j))) bad(`"${label}" is off the map.`);
    else if (a.prop === 'car' && !propTiles(a).every(([i, j]) => TILES[map.rows[j][i]]?.road)) bad(`The car "${label}" is not parked on a road.`);
    else if (!a.block && solid[y * map.w + x]) bad(`"${label}" is standing inside something solid at ${x},${y}.`);
    else if ((a.talk || a.touch) && !a.loose && !canTouch(x, y)) bad(`Nobody can reach "${label}" at ${x},${y}.`);
  }

  for (const item of world.items || []) {
    claim(item.id, 'item');
    if (!canStand(Math.floor(item.x), Math.floor(item.y))) bad(`Nobody can reach the item "${item.id}".`);
  }

  for (const z of world.zones || []) {
    claim(z.id, 'zone');
    if (!inside(z.x, z.y) || !inside(z.x + z.w - 1, z.y + z.h - 1)) bad(`Zone "${z.id}" is off the map.`);
  }

  for (const b of world.bridges || []) {
    if (!inside(b.x, b.y) || !inside(b.x + b.w - 1, b.y + b.h - 1)) bad('A bridge is off the map.');
    else if (b.steel != null && !/^#[0-9a-f]{6}$/i.test(b.steel)) bad(`A bridge is painted a colour nobody can mix: ${b.steel}.`);
  }
  for (const shower of world.weather?.showers || []) {
    if (!Array.isArray(shower) || !(shower[0] < shower[1])) bad('A shower needs a start and a later end.');
  }

  for (const lane of world.lanes || []) {
    for (let y = lane.y0; y <= lane.y1; y++) {
      if (!inside(lane.x, y) || !TILES[map.rows[y][lane.x]]?.road) {
        bad(`Traffic lane at x=${lane.x} leaves the road at y=${y}.`);
        break;
      }
    }
  }

  const target = at => (Array.isArray(at) ? inside(at[0], at[1]) : actors.has(at) || buildings.has(at));
  for (const goal of world.goals || []) {
    if (!goal.text) bad('A goal has no text.');
    if (goal.at != null && !target(goal.at)) bad(`The goal "${goal.text}" points at something that does not exist.`);
  }

  const names = speakerLooks(world);
  const scripts = world.scripts || {};
  const checkLine = (line, where) => {
    const m = line.match(/^([A-Z][^:.!?]{0,30}): /);
    if (m && !names.has(m[1])) bad(`${where}: nobody is called "${m[1]}" (line: "${line.slice(0, 40)}…").`);
  };
  for (const [where, ref] of allScripts(world)) {
    const steps = scriptOf(world, ref);
    if (typeof ref === 'string') {
      if (!steps) bad(`${where} names a script that does not exist: ${ref}.`);
      continue;
    }
    if (!Array.isArray(steps)) { bad(`${where} is not a list of steps.`); continue; }
    walkSteps(steps, step => {
      if (typeof step === 'string') return checkLine(step, where);
      if (!step || typeof step !== 'object') return bad(`${where}: a step is neither a line nor an instruction.`);
      if (!STEP_KEYS.some(key => key in step)) bad(`${where}: unknown step ${JSON.stringify(step).slice(0, 60)}.`);
      if (step.run && !scripts[step.run]) bad(`${where}: runs a script that does not exist: ${step.run}.`);
      if (step.play && !GAMES.includes(step.play)) bad(`${where}: there is no game called "${step.play}".`);
      if (step.sfx && sounds && !sounds.includes(step.sfx)) bad(`${where}: there is no sound called "${step.sfx}".`);
      for (const key of ['place', 'move', 'face', 'ai']) {
        if (step[key] && !actors.has(step[key])) bad(`${where}: "${key}" names an actor that does not exist: ${step[key]}.`);
      }
      if (step.card?.building && !buildings.has(step.card.building)) bad(`${where}: a card shows a building that does not exist.`);
      if (Array.isArray(step.choose)) {
        step.choose.forEach(option => { if (!option.text) bad(`${where}: a choice has no text.`); });
      }
      if (typeof step.prompt === 'string') checkLine(step.prompt, where);
    });
  }

  (world.chasers?.list || []).forEach((c, i) => {
    if (!c.name || !Array.isArray(c.say) || !c.say.length) bad(`Chaser ${i + 1} needs a name and something to say.`);
  });

  return problems;
}

/** A short fingerprint of a world, so old saved games are not loaded into a new one. */
export function worldRev(world) {
  const text = JSON.stringify(world);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
