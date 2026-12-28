/**
 * engine.mjs
 *
 * Runs a world: walks the player around, moves everyone else, plays the
 * scripts and draws the result. What happens is decided entirely by the
 * world's data; this file only knows how to carry it out.
 */

import {
  TILE as T, buildMap, solidGrid, coverGrid, distanceField, test, fill, clockText,
  speakerLooks, parseLine, doorStep, worldRev, currentGoals, scriptOf, rainAt, propTiles,
} from './world.mjs';
import { paintGround, drawScene } from './terrain.mjs';
import { createAir, skyAt } from './light.mjs';
import {
  drawPerson, drawDog, drawCar, carColor, drawItem, drawProp, drawBubble, drawMarker, personHeight,
} from './sprites.mjs';
import * as sprites from './sprites.mjs';
import { paintPortrait } from './faces.mjs';
import { drawText, dot } from './pixels.mjs';
import { createAudio } from './audio.mjs';
import { createInput } from './input.mjs';
import { createUI } from './ui.mjs';

const SAVE_KEY = 'squad:game';
const TICK = 1 / 60;
const WALK = 84;      // pixels a second
const RUN = 138;
const QUICK = (WALK + RUN) / 2;   // anyone going faster than this is running
const START = 0.024;  // how soon feet get up to speed, and how soon they stop: short enough
const STOP = 0.028;   // that letting go of the keys leaves you where you were, give or take a couple of pixels
const STEP = 5;       // pixels of ground to one frame of a stride, walking
const DASH = 7;       // and running
const JUMP = 24;      // further than this in one tick is a jump, not a step, and is never smoothed over
const GLIDE = 0.12;   // how far behind the camera trails, in seconds of the player's walking
const REACH = 24;     // how near you must be to talk to someone
const FORGET = 96;    // how far you can wander from a conversation you walked out of before it is dropped
const GONE = Symbol('gone');   // what a dropped conversation is unwound with
const MAIN = '#a5b4fc', SIDE = '#fbbf24';   // the marker over the next stop: the story, or an errand for a friend
const GAP = 8;        // trail points between one follower and the next
const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

const mid = n => n * T + T / 2;
const foot = n => n * T + 12;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const between = (lo, hi) => lo + Math.random() * (hi - lo);
/** How finely sprites are placed: 1 for whole game pixels, the zoom for whole screen pixels. */
const setSnap = n => sprites.setSnap?.(n);
const facing = (dx, dy, was) => (
  Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : dy > 0 ? 'down' : was
);

function shuffled(count) {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function createGame(world) {
  const map = buildMap(world.map);
  const pxW = map.w * T, pxH = map.h * T;
  const solid = solidGrid(world, map);
  const cover = coverGrid(world, map);
  const names = speakerLooks(world);
  const rev = worldRev(world);
  const buildings = new Map((world.buildings || []).map(b => [b.id, b]));
  const lookOf = ref => (typeof ref === 'string' ? world.looks?.[ref] : ref) || {};
  const playerLook = lookOf(world.player?.look);
  const rules = world.chasers?.list?.length ? world.chasers : null;
  const audio = createAudio();
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let scene = null;
  let ui = null, input = null, ctx = null, exit = () => {};
  let running = false, raf = 0, last = 0, spare = 0, time = 0;
  // `view` is what gets drawn, in game pixels; `lens` is the part of it the stage shows, and where the player sits in it.
  let view = { w: 320, h: 180 };
  const lens = { w: 320, h: 180, cx: 160, cy: 90 };
  let zoom = 3, fps = 60, rate = 0;
  let touchy = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  // The camera: where it is and how fast it is going, where it was last sent and where the player last was,
  // and (sx, sy) where it ends up in whole screen pixels. `cut` moves it straight to the player.
  const cam = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, px: 0, py: 0, sx: 0, sy: 0, cut: true };

  // One play-through. reset() starts it again from nothing.
  let vars, player, actors, byId, taken, lanes, chase, clock, secs, trail, inside, timers, queue;
  let busy = false, session = 0, mini = null, shake = 0, target = null, goal = null, goalText = null, goalsKey = null;
  let hudIn = 0, saveIn = 0, tipUntil = null, tipLeft = Infinity, live = false, arrowAt = null;
  // A conversation the player began can be walked out of: `convo` is the one running, `parked` the one left waiting.
  let convo = null, parked = null, armed = false, lean = 0;

  /** The town is painted the first time anything needs to see it, and its light worked out with it. */
  function getScene() {
    if (!scene) {
      scene = paintGround(map, world);
      scene.air = createAir(scene);
    }
    return scene;
  }

  /** The time of day in minutes, which is what decides the light. Noon if the world keeps no clock. */
  const minutes = () => (world.clock ? clock : 720);
  /** How hard it is raining just now, 0 to 1. */
  const rain = () => rainAt(world.weather, minutes());

  // ── Starting, saving, loading ──────────────────────────────────────────────

  function reset() {
    session++;
    vars = { ...(world.vars || {}) };
    player = {
      x: mid(world.start.x), y: foot(world.start.y), dir: world.start.dir || 'down',
      step: 0, walk: 0, still: 0, flash: 0, bubble: null, safe: null,
      speed: 0, hx: 0, hy: 0, run: false,
    };
    actors = (world.actors || []).map(def => {
      const x = mid(def.x || 0), y = foot(def.y || 0);
      return {
        def, id: def.id, look: lookOf(def.look), x, y, home: { x, y },
        dir: def.dir || 'down', rest: def.dir || 'down',
        hidden: !!def.hidden, ai: def.ai || 'stand', window: def.window || null,
        step: 0, walk: 0, still: 0, run: false, mood: 'idle', timer: 0, puff: between(2.2, 3.4), vx: 0, vy: 0,
        cool: 0, bubble: null, path: null,
      };
    });
    byId = new Map(actors.filter(a => a.id).map(a => [a.id, a]));
    taken = new Set();
    lanes = (world.lanes || []).map(lane => ({ ...lane, cars: [], wait: Math.random() * 2 }));
    for (let i = 0; i < 400; i++) traffic(0.1);
    chase = { wait: rules?.first ?? 12, who: null, order: shuffled(rules ? rules.list.length : 0), at: 0 };
    clock = world.clock?.start || 0;
    secs = 0;
    trail = [];
    inside = new Set();
    timers = [];
    queue = [];
    busy = false;
    convo = null;
    parked = null;
    mini = null;
    shake = 0;
    target = null;
    goal = null;
    goalText = null;
    goalsKey = null;
    tipUntil = null;
    settle();
  }

  function save() {
    if (busy || parked || !ui || vars.done) return;
    const data = {
      rev, vars, clock, secs, x: Math.round(player.x), y: Math.round(player.y), dir: player.dir,
      taken: [...taken], order: chase.order, at: chase.at,
      actors: actors.filter(a => a.id && !a.def.prop).map(a => [
        a.id, Math.round(a.x), Math.round(a.y), a.rest, a.hidden ? 1 : 0, a.ai, a.window ? 1 : 0,
      ]),
    };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) {}
  }

  /** Picks up a saved game, unless it is finished or was saved in an older world. */
  function load() {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) {}
    if (!data || data.rev !== rev || !data.vars || data.vars.done) return false;
    vars = data.vars;
    clock = data.clock;
    secs = data.secs;
    Object.assign(player, { x: data.x, y: data.y, dir: data.dir });
    taken = new Set(data.taken);
    if (data.order && data.order.length === chase.order.length) {
      chase.order = data.order;
      chase.at = data.at;
    }
    for (const [id, x, y, dir, hidden, ai, atWindow] of data.actors || []) {
      const a = byId.get(id);
      if (!a) continue;
      Object.assign(a, { x, y, dir, rest: dir, hidden: !!hidden, ai, window: atWindow ? a.def.window : null });
      a.home = { x, y };
    }
    settle();
    return true;
  }

  function begin() {
    refreshHud();
    trigger('start');
  }

  function restart() {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
    ui.reset();
    reset();
    begin();
  }

  // ── Scripts ────────────────────────────────────────────────────────────────

  /** The variables, with the clock written into them so lines can mention the time. */
  function now() {
    vars.time = clockText(clock);
    vars.late = world.clock && clock > world.clock.due ? 1 : 0;
    return vars;
  }

  const sleep = seconds => new Promise(done => timers.push({ left: seconds, done }));

  /** Queues a script. `talk` marks one the player started by talking, which they may walk out of. */
  function trigger(ref, talk = false) {
    const steps = scriptOf(world, ref);
    if (!steps || !steps.length) return;
    queue.push({ steps, talk: talk ? ref : null });
    // Anything else that starts ends a conversation left waiting; the queue then carries on from there.
    if (parked) drop();
    else if (!busy) drain();
  }

  async function drain() {
    const mine = session;
    busy = true;
    target = null;
    armed = false;
    while (queue.length && mine === session) {
      const next = queue.shift();
      // What a conversation may change before it is over is kept, so dropping it puts things back.
      convo = next.talk ? { talk: next.talk, vars: { ...vars }, clock, open: true } : null;
      try {
        await run(next.steps, mine);
      } catch (err) {
        if (err !== GONE) console.error(err);
      }
      if (mine === session) convo = null;
    }
    if (mine !== session) return;
    ui.quiet();
    busy = false;
    chase.wait = Math.max(chase.wait, 4);
    save();
  }

  /**
   * Walking out of a conversation leaves it waiting on the line it had reached.
   * Talking to the same person again picks it up there; wandering off, or
   * anything else starting, drops it, and it begins afresh next time.
   */
  function park() {
    const spoke = actors.find(a => a.def.talk === convo.talk && !a.hidden && !a.window);
    if (spoke) spoke.bubble = { text: '...', left: 1.6 };
    return new Promise((back, gone) => {
      parked = { talk: convo.talk, x: player.x, y: player.y, back, gone };
      busy = false;
    });
  }

  function resume() {
    const was = parked;
    parked = null;
    busy = true;
    target = null;
    armed = false;
    was.back();
  }

  function drop() {
    const was = parked;
    parked = null;
    busy = true;
    target = null;
    vars = { ...convo.vars };
    clock = convo.clock;
    was.gone(GONE);
  }

  /** From here on the conversation has changed the town, so it has to be seen through. */
  function commit() {
    if (convo) convo.open = false;
  }

  async function run(steps, mine) {
    for (const step of steps || []) {
      if (mine !== session) return;
      if (typeof step === 'function') { commit(); step(); continue; }
      if (typeof step === 'string') {
        const line = parseLine(fill(step, now()), names);
        for (;;) {
          turnTo(line.who);
          const how = await ui.say(line.who, line.text, names.get(line.who));
          if (how !== 'left' || mine !== session) break;
          await park();
          if (mine !== session) return;
        }
        continue;
      }
      if ('if' in step) { await run(test(step.if, now()) ? step.then : step.else, mine); continue; }
      if (step.cases) {
        const match = step.cases.find(one => test(one.when, now()));
        if (match) await run(match.do, mine);
        continue;
      }
      if (step.set) {
        // A word in braces is filled in now, so the hour something happened can be kept.
        for (const [key, value] of Object.entries(step.set)) vars[key] = typeof value === 'string' ? fill(value, now()) : value;
        continue;
      }
      if (step.add) {
        for (const [key, n] of Object.entries(step.add)) vars[key] = (Number(vars[key]) || 0) + n;
        continue;
      }
      if (step.choose) {
        const open = step.choose.filter(option => test(option.when, now()));
        const line = parseLine(fill(step.prompt || '', vars), names);
        turnTo(line.who);
        const pick = await ui.choose(line.who, line.text, names.get(line.who), open.map(o => fill(o.text, vars)));
        if (mine !== session) return;
        audio.play('next');
        await run(open[pick] && open[pick].do, mine);
        continue;
      }
      if (step.toast) { ui.toast(fill(step.toast, now())); continue; }
      if (step.sfx) { audio.play(step.sfx); continue; }
      if (step.clock) {
        // A number moves the day on; { at } sets the hour outright.
        clock = typeof step.clock === 'object' ? step.clock.at : clock + step.clock;
        refreshHud();
        continue;
      }
      if (step.tip !== undefined) { commit(); showTip(step); continue; }
      if (step.arrive) {
        audio.play('arrive');
        ui.arrive(fill(step.arrive.title || '', vars), fill(step.arrive.text || '', vars));
        continue;
      }
      if (step.shake) { shake = step.shake; continue; }
      if (step.chaser) {
        if (step.chaser === 'now') chase.wait = 0;
        if (step.chaser === 'clear') chase.who = null;
        continue;
      }
      if (step.bubble) {
        const who = step.bubble === 'player' ? player : byId.get(step.bubble);
        if (who) who.bubble = { text: fill(step.text || '!', vars), left: step.time || 1.4 };
        continue;
      }
      if (step.face) {
        const a = byId.get(step.face);
        if (a) a.dir = a.rest = step.dir === 'player' ? facing(player.x - a.x, player.y - a.y, a.dir) : step.dir || a.dir;
        continue;
      }
      if (step.ai) {
        commit();
        const a = byId.get(step.ai);
        if (a) Object.assign(a, { ai: step.mode || 'stand', vx: 0, vy: 0, mood: 'idle', timer: 0, home: { x: a.x, y: a.y } });
        continue;
      }
      if (step.place) { commit(); place(step); continue; }
      if (step.teleport) {
        commit();
        player.x = mid(step.teleport[0]);
        player.y = foot(step.teleport[1]);
        player.dir = step.dir || player.dir;
        trail = [];
        actors.filter(a => a.ai === 'follow').forEach((a, i) => { a.x = player.x - (i + 1) * 5; a.y = player.y; });
        player.speed = 0;
        settle();
        continue;
      }
      if (step.run) { await run(scriptOf(world, step.run), mine); continue; }

      // Everything below takes a while, so the speech box steps aside first.
      ui.quiet();
      if (!step.wait) commit();
      if (step.wait) await sleep(step.wait);
      else if (step.move) {
        const walking = send(step);
        if (step.wait !== false) await walking;
      }
      else if (step.fade) await ui.fade(step.fade === 'out' ? 1 : 0, step.time);
      else if (step.card) await postcard(step.card);
      else if (step.play) {
        const won = await (step.play === 'pour' ? pour(step) : steady(step));
        if (mine !== session) return;
        await run(won ? step.win : step.lose, mine);
      } else if (step.end) {
        await finish(step.end);
        return;
      }
    }
  }

  /**
   * A tip about the controls. It stays until the thing it asks for happens
   * (`until`: move, talk or map), until `for` seconds have gone by, or until a
   * script takes it away.
   */
  function showTip(step) {
    const text = step.tip && ((touchy && step.touch) || step.tip);
    tipUntil = text ? step.until || null : null;
    tipLeft = text && step.for ? step.for : Infinity;
    ui.tip(text ? fill(text, vars) : '');
  }

  function tipDone(what) {
    if (tipUntil !== what) return;
    tipUntil = null;
    ui.tip('');
  }

  function place(step) {
    const a = byId.get(step.place);
    if (!a) return;
    if (step.hide) { a.hidden = true; return; }
    a.hidden = false;
    if (step.at) {
      Object.assign(a, { x: mid(step.at[0]), y: foot(step.at[1]), window: null, path: null });
      a.home = { x: a.x, y: a.y };
    }
    if (step.dir) a.dir = a.rest = step.dir;
  }

  /** Walks someone in a straight line to a tile; the script waits for them. */
  function send(step) {
    const a = byId.get(step.move);
    if (!a || !step.to) return Promise.resolve();
    a.hidden = false;
    a.window = null;
    return new Promise(done => {
      a.path = { x: mid(step.to[0]), y: foot(step.to[1]), speed: step.speed || 70, done };
    });
  }

  function postcard(spec) {
    return ui.card({
      art: spec.building ? snapshot(spec.building) : null,
      kicker: spec.kicker && fill(spec.kicker, now()),
      title: spec.title && fill(spec.title, vars),
      text: spec.text && fill(spec.text, vars),
      buttons: spec.button ? [fill(spec.button, vars)] : null,
    });
  }

  async function finish(spec) {
    vars.done = 1;
    now();
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
    audio.play('fanfare');
    const pick = await ui.card({
      kicker: spec.kicker && fill(spec.kicker, vars),
      title: spec.title && fill(spec.title, vars),
      text: spec.text && fill(spec.text, vars),
      rows: (spec.stats || []).filter(row => test(row[2], vars)).map(([label, value]) => [label, fill(value, vars)]),
      buttons: [spec.again || 'Play again', spec.leave || 'Close'],
    });
    if (pick === 0) restart();
    else exit();
  }

  /** Whoever is speaking and whoever is listening look at each other. */
  function turnTo(who) {
    const a = who && actors.find(x => x.def.name === who && !x.hidden && !x.window && !x.def.prop && !x.def.dog);
    if (!a || a.path || Math.hypot(a.x - player.x, a.y - player.y) > 90) return;
    a.dir = facing(player.x - a.x, player.y - a.y, a.dir);
    player.dir = facing(a.x - player.x, a.y - player.y, player.dir);
  }

  /**
   * A meter that creeps up on its own, faster as it goes. Every press pushes it
   * back down; let it fill and you lose, keep it down until the time runs out
   * and you win. It holds still at first, long enough to read what to do.
   */
  function steady(step) {
    return new Promise(resolve => {
      const total = step.time || 10;
      let hush = () => {};
      let value = 0.3, left = total, kick = 0, next = 0.6, ready = step.ready ?? 1.4;
      ui.meter(fill(step.title || '', vars), step.hint ? fill(step.hint, vars) : '');
      ui.meterSet(value, 1);
      const over = won => {
        mini = null;
        hush();
        ui.meter(null);
        ui.guard(700);
        audio.play(won ? 'good' : 'bad');
        resolve(won);
      };
      mini = {
        quiet: () => hush(),
        press() { if (ready <= 0) value = Math.max(0, value - (step.push || 0.1)); },
        update(dt) {
          if (ready > 0) {
            if ((ready -= dt) <= 0 && step.sound === 'recital') hush = audio.recital(total);
            return;
          }
          left -= dt;
          if ((next -= dt) <= 0) {
            kick = between(0.15, 0.6);
            next = between(0.5, 1.1);
            shake = 0.12;
          }
          kick = Math.max(0, kick - dt * 1.4);
          value += ((step.rise || 0.28) * (0.7 + (1 - left / total) * 0.9) + kick) * dt;
          ui.meterSet(value, left / total);
          if (value >= 1) over(false);
          else if (left <= 0) over(true);
        },
      };
    });
  }

  /**
   * A bottle pours, never quite holding still, and left and right slide a glass
   * along the table under it. What lands in the glass fills it; the rest is on
   * the table. It ends when the glass is full, and there is no way to lose: the
   * share that missed is handed to the script, which can make something of it.
   */
  function pour(step) {
    return new Promise(resolve => {
      const W = 160, H = 96, MOUTH = 27, RIM = 58, TABLE = 86, HALF = 10;
      const g = ui.picture(fill(step.title || '', vars), 'A and D move the glass', 'Drag left and right', W, H);
      const wine = step.color || '#8e1f3f', deep = '#5e1228', glassInk = '#d5dcea';
      const drops = [], puddle = [];
      let glass = W / 2, bottle = W / 2, swing = Math.random() * 6, level = 0, caught = 0, missed = 0;
      let ready = step.ready ?? 1.2, flow = 0, done = 0, t = 0;

      const draw = () => {
        setSnap(1);
        dot(g, '#191926', 0, 0, W, H);
        dot(g, '#20202f', 0, 0, W, 40);
        dot(g, '#4a3526', 0, TABLE, W, H - TABLE);
        dot(g, '#6a4c36', 0, TABLE, W, 1);
        for (const [x, n] of puddle) dot(g, deep, Math.round(x - n / 2), TABLE, n, 1);
        // The bottle, tipped over, its mouth at the bottom left.
        const bx = Math.round(bottle);
        dot(g, '#0f1f17', bx + 5, 3, 34, 16);
        dot(g, '#1f4a33', bx + 6, 4, 32, 14);
        dot(g, '#2d6a48', bx + 6, 4, 32, 3);
        dot(g, '#e9e4d6', bx + 16, 7, 14, 9);
        dot(g, '#b8b2a2', bx + 18, 10, 10, 1);
        dot(g, '#b8b2a2', bx + 18, 13, 7, 1);
        dot(g, '#0f1f17', bx - 1, 12, 8, 9);
        dot(g, '#1f4a33', bx, 13, 6, 7);
        dot(g, '#0f1f17', bx - 2, 19, 6, 8);
        dot(g, '#1f4a33', bx - 1, 19, 4, 7);
        dot(g, '#c9b037', bx - 1, 23, 4, 2);
        for (const d of drops) dot(g, d.y > RIM - 2 ? deep : wine, Math.round(d.x) - 1, Math.round(d.y), 2, 3);
        // The glass: a bowl, a stem and a foot.
        const gx = Math.round(glass), rows = 17, filled = Math.round(level * (rows - 1));
        for (let r = 0; r < rows; r++) {
          const half = r < 10 ? HALF : HALF - (r - 9);
          const y = RIM + r;
          if (rows - 1 - r < filled) dot(g, r === rows - 1 - filled + 1 ? '#b13a5c' : wine, gx - half + 1, y, half * 2 - 2, 1);
          dot(g, glassInk, gx - half, y, 1, 1);
          dot(g, glassInk, gx + half - 1, y, 1, 1);
        }
        dot(g, glassInk, gx - 2, RIM + rows, 4, 1);
        dot(g, glassInk, gx - 1, RIM + rows + 1, 2, TABLE - RIM - rows - 2);
        dot(g, glassInk, gx - 5, TABLE - 1, 10, 1);
        dot(g, '#ffffff', gx - HALF + 2, RIM + 2, 1, 6);
        if (done) drawText(g, 'PERFECT POUR', (W - 12 * 4) >> 1, 44, '#fde68a');
      };

      const over = () => {
        mini = null;
        ui.picture(null);
        ui.guard(700);
        audio.play('good');
        if (step.spill) vars[step.spill] = Math.round(missed / Math.max(1, caught + missed) * 100);
        resolve(true);
      };
      mini = {
        quiet() {},
        press() {},
        peek: () => ({ bottle: Math.round(bottle), glass: Math.round(glass), level: Math.round(level * 100), missed }),
        update(dt) {
          t += dt;
          glass = Math.max(12, Math.min(W - 12, glass + input.axis().x * (step.speed || 84) * dt));
          if (ready > 0) ready -= dt;
          else if (!done) {
            // The hand wanders, and wanders faster as the glass fills.
            swing += dt * (0.6 + level * 0.6);
            bottle = W / 2 - 14 + Math.sin(swing * 1.25) * 46 + Math.sin(swing * 2.9 + 1) * 15;
            for (flow += dt; flow > 0.028; flow -= 0.028) drops.push({ x: bottle, y: MOUTH, v: 30 });
          }
          for (let i = drops.length - 1; i >= 0; i--) {
            const d = drops[i], was = d.y;
            d.v += 300 * dt;
            d.y += d.v * dt;
            if (was < RIM && d.y >= RIM && Math.abs(d.x - glass) < HALF - 1 && !done) {
              drops.splice(i, 1);
              caught++;
              level = Math.min(1, level + (step.sip || 0.0042));
            } else if (d.y >= TABLE) {
              drops.splice(i, 1);
              if (was < TABLE && !done) {
                missed++;
                const near = puddle.find(p => Math.abs(p[0] - d.x) < 6);
                if (near) near[1] = Math.min(14, near[1] + 0.25); else puddle.push([d.x, 2]);
              }
            }
          }
          if (level >= 1 && !done) { done = 1.1; audio.play('pick'); }
          if (done && (done -= dt) <= 0) { over(); return; }
          draw();
        },
      };
      draw();
    });
  }

  // ── Moving about ───────────────────────────────────────────────────────────

  const wall = (tx, ty) => tx < 0 || ty < 0 || tx >= map.w || ty >= map.h || solid[ty * map.w + tx] === 1;
  const onLane = (tx, ty) => lanes.some(lane => lane.x === tx && ty >= lane.y0 && ty <= lane.y1);

  /** Bodies are a small box around the feet, so heads can overlap walls behind them. */
  function blocked(x, y) {
    const x0 = Math.floor((x - 4) / T), x1 = Math.floor((x + 3) / T);
    const y0 = Math.floor((y - 5) / T), y1 = Math.floor(y / T);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (wall(tx, ty)) return true;
    return false;
  }

  const standing = a => !a.hidden && !a.window && !a.path && a.ai === 'stand' && !a.def.block && !a.def.prop;
  const crowded = (x, y) => actors.some(a => standing(a) && Math.abs(a.x - x) < 9 && Math.abs(a.y - y) < 6);

  /** Moves one axis at a time, so walking into a wall at an angle slides along it. */
  function slide(body, dx, dy, people) {
    const stuck = people && crowded(body.x, body.y);
    const free = (x, y) => !blocked(x, y) && (!people || stuck || !crowded(x, y));
    if (dx && free(body.x + dx, body.y)) body.x += dx;
    if (dy && free(body.x, body.y + dy)) body.y += dy;
  }

  /**
   * Legs keep time with the ground covered, not with the clock, so feet never
   * slide: `step` is 0 standing still, else 1 to 4 round and round, a frame
   * every few pixels. `moved` is how far the body got this tick, `quick`
   * whether that was a run. `still` counts the seconds since it last moved.
   */
  function stride(body, moved, dt, quick = false) {
    if (moved > 0.01) {
      body.walk += moved / (quick ? DASH : STEP);
      body.step = Math.floor(body.walk) % 4 + 1;
      body.run = quick;
      body.still = 0;
    } else {
      body.walk = 0;
      body.step = 0;
      body.run = false;
      body.still = (body.still || 0) + dt;
    }
  }

  /** What a body is doing with itself, for whoever draws it. Kept on the body, so a frame makes nothing new. */
  function pose(body) {
    const p = body.pose || (body.pose = { run: false, idle: 0, alpha: 1 });
    p.run = !!body.run;
    p.idle = calm ? 0 : body.still || 0;
    p.alpha = body.alpha ?? 1;
    return p;
  }

  function walk(dt) {
    const push = input.axis();
    const pushing = push.x !== 0 || push.y !== 0;
    if (pushing) {
      if ((player.walked = (player.walked || 0) + dt) > 0.6) tipDone('move');
      player.dir = facing(push.x, push.y, player.dir);
      // Turning is at once. Only how fast the feet go is eased, never which way they are headed.
      player.hx = push.x;
      player.hy = push.y;
    }
    const top = pushing ? (input.run() ? RUN : WALK) : 0;
    player.speed += (top - player.speed) * (1 - Math.exp(-dt / (top > player.speed ? START : STOP)));
    if (!pushing && player.speed < 6) player.speed = 0;
    const x = player.x, y = player.y;
    if (player.speed) {
      slide(player, player.hx * player.speed * dt, player.hy * player.speed * dt, true);
      const tip = trail[trail.length - 1];
      if (!tip || Math.hypot(player.x - tip.x, player.y - tip.y) >= 2) {
        trail.push({ x: player.x, y: player.y });
        if (trail.length > 260) trail.splice(0, trail.length - 260);
      }
    }
    stride(player, Math.hypot(player.x - x, player.y - y), dt, player.speed > QUICK);
    // Leaning on a wall is not standing about.
    if (pushing) player.still = 0;
    if (!onLane(Math.floor(player.x / T), Math.floor(player.y / T))) player.safe = { x: player.x, y: player.y };
  }

  /** Friends who have joined walk in the player's footsteps, one behind the other. */
  function follow(a, place, dt) {
    const want = trail[trail.length - 1 - (place + 1) * GAP];
    if (!want) return stride(a, 0, dt);
    const dx = want.x - a.x, dy = want.y - a.y, far = Math.hypot(dx, dy);
    if (far > 170) { a.x = want.x; a.y = want.y; return undefined; }
    if (far < 0.6) return stride(a, 0, dt);
    // The further behind, the more they hurry, which sets them off and pulls them up gently.
    // They can always outpace the player a little, and run when the player runs.
    const speed = Math.min(far * 12, Math.max(WALK, player.speed) * 1.25);
    const pace = Math.min(far, speed * dt);
    a.x += dx / far * pace;
    a.y += dy / far * pace;
    a.dir = facing(dx, dy, a.dir);
    return stride(a, pace, dt, speed > QUICK);
  }

  function stroll(a, dt) {
    const dx = a.path.x - a.x, dy = a.path.y - a.y, far = Math.hypot(dx, dy), pace = a.path.speed * dt;
    if (far <= pace) {
      const { done } = a.path;
      Object.assign(a, { x: a.path.x, y: a.path.y, path: null });
      a.home = { x: a.x, y: a.y };
      stride(a, 0, dt);
      done();
      return;
    }
    a.x += dx / far * pace;
    a.y += dy / far * pace;
    a.dir = a.rest = facing(dx, dy, a.dir);
    stride(a, pace, dt, a.path.speed > QUICK);
  }

  function wander(a, dt) {
    if ((a.timer -= dt) <= 0) {
      if (a.vx || a.vy) {
        a.vx = a.vy = 0;
        a.timer = between(1.5, 4);
      } else {
        [a.vx, a.vy] = AROUND[Math.floor(Math.random() * 4)];
        a.timer = between(0.4, 1.2);
      }
    }
    const reach = (a.def.roam || 2) * T;
    const x = a.x + a.vx * 28 * dt, y = a.y + a.vy * 28 * dt;
    const moving = !busy && (a.vx || a.vy) && !blocked(x, y)
      && Math.abs(x - a.home.x) <= reach && Math.abs(y - a.home.y) <= reach;
    if (moving) {
      a.x = x;
      a.y = y;
      a.dir = facing(a.vx, a.vy, a.dir);
    }
    stride(a, moving ? 28 * dt : 0, dt);
  }

  /**
   * Something that will not be caught: it bolts when you come near, picks
   * whichever way leaves the most room, and stops for breath now and then.
   * That pause is the only time you can grab it.
   */
  function skitter(a, dt) {
    const pen = a.def.pen;
    const room = (x, y) => !blocked(x, y) && (!pen || (
      x > pen[0] * T + 5 && x < (pen[0] + pen[2]) * T - 5 && y > pen[1] * T + 7 && y < (pen[1] + pen[3]) * T - 1
    ));
    const hop = (speed) => {
      const x = a.x + a.vx * speed * dt, y = a.y + a.vy * speed * dt;
      if (room(x, a.y)) a.x = x; else a.vx = -a.vx;
      if (room(a.x, y)) a.y = y; else a.vy = -a.vy;
      if (a.vx) a.dir = a.vx < 0 ? 'left' : 'right';
    };
    a.timer -= dt;
    if (a.mood === 'pant') {
      if (a.timer <= 0) Object.assign(a, { mood: 'idle', puff: between(2.2, 3.4), timer: 0 });
      return;
    }
    const scared = !busy && Math.hypot(a.x - player.x, a.y - player.y) < (a.def.scare || 62);
    if (scared) {
      if (a.mood !== 'run') {
        a.mood = 'run';
        a.timer = 0;
        if (Math.random() < 0.5) { audio.play('bark'); a.bubble = { text: a.def.yap || '!', left: 0.7 }; }
      }
      if ((a.puff -= dt) <= 0) {
        Object.assign(a, { mood: 'pant', timer: a.def.rest || 1.3, vx: 0, vy: 0, bubble: { text: '...', left: 1.1 } });
        return;
      }
      if (a.timer <= 0) {
        a.timer = 0.16;
        let best = [0, 0], most = -Infinity;
        for (let i = 0; i < 16; i++) {
          const angle = i / 16 * Math.PI * 2, vx = Math.cos(angle), vy = Math.sin(angle);
          if (!room(a.x + vx * 8, a.y + vy * 8) || !room(a.x + vx * 16, a.y + vy * 16)) continue;
          const away = Math.hypot(a.x + vx * 16 - player.x, a.y + vy * 16 - player.y);
          // A dog with sense keeps clear of the corners of its yard, where it would be trapped.
          const edge = pen && a.def.wily
            ? Math.hypot(a.x + vx * 16 - (pen[0] + pen[2] / 2) * T, a.y + vy * 16 - (pen[1] + pen[3] / 2) * T) * a.def.wily
            : 0;
          const score = away - edge + Math.random() * 9 + (vx * a.vx + vy * a.vy) * 5;
          if (score > most) { most = score; best = [vx, vy]; }
        }
        [a.vx, a.vy] = best;
      }
      hop(a.def.speed || 104);
      return;
    }
    // Nobody near: short pointless dashes.
    if (a.mood === 'run') Object.assign(a, { mood: 'idle', timer: 0, vx: 0, vy: 0 });
    if (a.timer <= 0) {
      if (a.vx || a.vy) {
        a.vx = a.vy = 0;
        a.timer = between(0.3, 1.2);
      } else {
        const angle = Math.random() * Math.PI * 2;
        a.vx = Math.cos(angle);
        a.vy = Math.sin(angle);
        a.timer = between(0.2, 0.6);
      }
    }
    if (!busy) hop((a.def.speed || 104) * 0.6);
  }

  function tend(a, dt) {
    if (a.bubble && (a.bubble.left -= dt) <= 0) a.bubble = null;
    if (!busy) a.cool = Math.max(0, a.cool - dt);
    if (a.hidden || a.window) return;
    if (a.path) { stroll(a, dt); return; }
    if (a.ai === 'follow') return;
    if (a.ai === 'skittish') { skitter(a, dt); return; }
    if (a.ai === 'wander') { wander(a, dt); return; }
    stride(a, 0, dt);
    if (busy || a.def.prop || a.def.dog || a.def.turn === false) return;
    const dx = player.x - a.x, dy = player.y - a.y;
    a.dir = Math.hypot(dx, dy) < 44 ? facing(dx, dy, a.dir) : a.rest;
  }

  // ── Traffic ────────────────────────────────────────────────────────────────

  function traffic(dt) {
    for (const lane of lanes) {
      const top = lane.y0 * T - 14, bottom = (lane.y1 + 1) * T + 14;
      if ((lane.wait -= dt) <= 0) {
        const gap = lane.gap || [1.6, 3.2];
        const style = Math.random();
        lane.wait = between(gap[0], gap[1]);
        lane.cars.push({
          y: lane.dir > 0 ? top : bottom,
          color: carColor(Math.random()),
          roof: style < 0.18 ? 'boat' : style < 0.42 ? 'rack' : null,
        });
      }
      const pace = (lane.speed || 90) * lane.dir * dt;
      for (const car of lane.cars) car.y += pace;
      const first = lane.cars[0];
      if (first && (first.y < top - 1 || first.y > bottom + 1)) lane.cars.shift();
    }
  }

  /** Cars ease in and out where a lane begins or ends in the middle of town. */
  function solidity(lane, car) {
    const lead = lane.y0 > 0 ? (car.y - lane.y0 * T) / 24 : 1;
    const tail = lane.y1 < map.h - 1 ? ((lane.y1 + 1) * T - car.y) / 24 : 1;
    return clamp(Math.min(lead, tail), 0, 1);
  }

  const struck = body => lanes.some(lane => Math.abs(body.x - mid(lane.x)) < 8
    && lane.cars.some(car => Math.abs(body.y - 3 - car.y) < 13 && solidity(lane, car) > 0.6));

  /** Nobody gets hurt: you are honked at and put back on the kerb you left. */
  function crash() {
    audio.play('honk');
    shake = 0.3;
    player.flash = 1.4;
    if (player.safe) Object.assign(player, player.safe);
    trigger('hit');
  }

  // ── Chasers ────────────────────────────────────────────────────────────────

  const nextWait = () => between(rules.every ? rules.every[0] : 16, rules.every ? rules.every[1] : 26);

  /** Someone steps out from behind the nearest cover, a short walk from the player. */
  function spring() {
    const px = Math.floor(player.x / T), py = Math.floor(player.y / T);
    const field = distanceField(map, solid, px, py, 10);
    const hiding = [], open = [];
    for (let ty = py - 10; ty <= py + 10; ty++) {
      for (let tx = px - 10; tx <= px + 10; tx++) {
        const steps = field.at(tx, ty);
        if (steps < 5 || steps > 9 || onLane(tx, ty)) continue;
        const nook = AROUND.map(([dx, dy]) => [tx + dx, ty + dy])
          .find(([x, y]) => x >= 0 && y >= 0 && x < map.w && y < map.h && cover[y * map.w + x]);
        (nook ? hiding : open).push({ tx, ty, nook });
      }
    }
    const spots = hiding.length ? hiding : open;
    if (!spots.length) { chase.wait = 3; return; }
    const spot = spots[Math.floor(Math.random() * spots.length)];
    // The next one in line who is still due a turn; a chaser's own `when` can retire them.
    let def = null;
    for (let i = 0; i < chase.order.length && !def; i++) {
      const one = rules.list[chase.order[(chase.at + i) % chase.order.length]];
      if (test(one.when, vars)) { def = one; chase.at += i; }
    }
    if (!def) { chase.wait = nextWait(); return; }
    const to = { x: mid(spot.tx), y: foot(spot.ty) };
    const from = spot.nook ? { x: mid(spot.nook[0]), y: foot(spot.nook[1]) } : to;
    chase.at++;
    chase.wait = nextWait();
    chase.who = {
      def, look: lookOf(def.look), x: from.x, y: from.y, from, to, aim: to, phase: 'pop',
      t: 0, think: 0, dir: 'down', step: 0, walk: 0, still: 0, run: false, alpha: 1, lift: 0,
      pace: WALK, px: from.x, py: from.y, pl: 0, bubble: { text: '!', left: 1.2 },
    };
    audio.play('alert');
    ui.toast(def.name, 'alert');
  }

  /** One step along the shortest way round to the player. */
  function route(c) {
    const cx = Math.floor(c.x / T), cy = Math.floor(c.y / T);
    const field = distanceField(map, solid, Math.floor(player.x / T), Math.floor(player.y / T), 14);
    const here = field.at(cx, cy);
    let aim = { x: player.x, y: player.y }, least = here;
    if (here <= 1) return aim;
    for (const [dx, dy] of AROUND) {
      const steps = field.at(cx + dx, cy + dy);
      if (steps >= 0 && steps < least) {
        least = steps;
        aim = { x: mid(cx + dx), y: (cy + dy) * T + 10 };
      }
    }
    return aim;
  }

  function pursue(dt) {
    const c = chase.who;
    c.t += dt;
    if (c.bubble && (c.bubble.left -= dt) <= 0) c.bubble = null;
    if (c.phase === 'pop') {
      const k = Math.min(1, c.t / 0.35);
      c.x = c.from.x + (c.to.x - c.from.x) * k;
      c.y = c.from.y + (c.to.y - c.from.y) * k;
      c.lift = Math.sin(k * Math.PI) * 8;
      c.dir = facing(player.x - c.x, player.y - c.y, c.dir);
      if (c.t > 0.8) Object.assign(c, { phase: 'run', t: 0, lift: 0 });
      return;
    }
    if (c.phase === 'gone' || c.phase === 'flung') {
      c.alpha = Math.max(0, 1 - c.t / 0.8);
      if (c.phase === 'flung') { c.lift += 260 * dt; c.x += c.drift * dt; }
      if (c.alpha <= 0) chase.who = null;
      return;
    }
    if (c.phase !== 'run' || busy) { stride(c, 0, dt); return; }

    const far = Math.hypot(player.x - c.x, player.y - c.y);
    if (far < 11) {
      c.phase = 'talk';
      c.dir = facing(player.x - c.x, player.y - c.y, c.dir);
      player.dir = facing(c.x - player.x, c.y - player.y, player.dir);
      trigger([...(c.def.say || []), ...(scriptOf(world, 'caught') || []), () => Object.assign(c, { phase: 'gone', t: 0 })]);
      return;
    }
    if (c.t > (rules.time || 7) || far > 240) {
      Object.assign(c, { phase: 'gone', t: 0, bubble: { text: '...', left: 0.8 } });
      trigger('dodged');
      return;
    }
    if (struck(c)) {
      Object.assign(c, { phase: 'flung', t: 0, drift: between(-70, 70) });
      audio.play('bonk');
      trigger('bonked');
      return;
    }
    if ((c.think -= dt) <= 0) {
      c.think = 0.2;
      c.aim = route(c);
    }
    const ax = c.aim.x - c.x, ay = c.aim.y - c.y, length = Math.hypot(ax, ay) || 1;
    // Whoever is after you runs when you run, a moment behind, so a sprint buys a few steps and no more.
    c.pace += ((player.run ? RUN : WALK) - c.pace) * (1 - Math.exp(-dt / 0.35));
    const speed = c.pace * (c.t < 2.4 ? 1.05 : 0.86), pace = speed * dt;
    const x = c.x, y = c.y;
    slide(c, ax / length * pace, ay / length * pace, false);
    c.dir = facing(ax, ay, c.dir);
    stride(c, Math.hypot(c.x - x, c.y - y), dt, speed > QUICK);
  }

  // ── What the player can reach ──────────────────────────────────────────────

  const tall = a => (a.def.prop ? 16 : a.def.dog ? 23 : personHeight(a.look));

  function windowOf(a) {
    const b = buildings.get(a.window[0]);
    const all = (b && b.windows) || [];
    const upper = all.filter(w => w.story === 1);
    const pane = (upper.length ? upper : all)[a.window[1] || 0];
    return pane ? { b, pane } : null;
  }

  /** Where a goal points: a tile, a person, or the door of a building. */
  function spot(at) {
    if (Array.isArray(at)) return { x: mid(at[0]), y: foot(at[1]), top: 20 };
    const a = byId.get(at);
    if (a && !a.window && !a.hidden) return { x: a.x, y: a.y, top: tall(a) + 4 };
    const b = buildings.get(a && a.window ? a.window[0] : at);
    if (b) {
      const door = b.door != null ? doorStep(b) : { x: b.x + (b.w >> 1), y: b.y + b.h };
      return { x: mid(door.x), y: foot(door.y), top: 22 };
    }
    return a ? { x: a.x, y: a.y, top: 22 } : null;
  }

  /**
   * Who the action button would talk to: the nearest person in reach, leaning
   * toward whoever you face; failing that a door you are standing at; failing
   * that a friend tagging along, and only once you have stopped walking.
   */
  function findTarget() {
    const [fx, fy] = DIRS[player.dir] || [0, 0];
    let best = null, nearest = REACH, tagger = null, tagNear = REACH;
    for (const a of actors) {
      if (a.hidden || a.window || !a.def.talk) continue;
      const dx = a.x - player.x, dy = a.y - player.y;
      const far = Math.hypot(dx, dy);
      const ask = { talk: a.def.talk, x: a.x, top: a.y - tall(a) - 2 };
      if (a.ai === 'follow') {
        if (player.still >= 0.7 && far < tagNear) { tagNear = far; tagger = ask; }
        continue;
      }
      const score = far - (dx * fx + dy * fy > far * 0.6 ? 6 : 0);
      if (far < REACH && score < nearest) { nearest = score; best = ask; }
    }
    if (best) return best;
    let step = 14;
    for (const b of world.buildings || []) {
      if (!b.talk || b.door == null) continue;
      const at = doorStep(b);
      const far = Math.hypot(mid(at.x) - player.x, foot(at.y) - player.y);
      if (far < step) {
        step = far;
        best = { talk: b.talk, x: mid(at.x), top: (b.y + b.h) * T - 20 };
      }
    }
    return best || tagger;
  }

  function gather() {
    for (const item of world.items || []) {
      if (taken.has(item.id) || !test(item.when, vars)) continue;
      if (Math.hypot(player.x - mid(item.x), player.y - foot(item.y)) < 11) {
        taken.add(item.id);
        audio.play('pick');
        trigger(item.script);
      }
    }
  }

  function enterZones() {
    const tx = Math.floor(player.x / T), ty = Math.floor(player.y / T);
    for (const zone of world.zones || []) {
      const within = tx >= zone.x && ty >= zone.y && tx < zone.x + zone.w && ty < zone.y + zone.h;
      if (!within) { inside.delete(zone.id); continue; }
      if (inside.has(zone.id) || !test(zone.when, vars)) continue;
      inside.add(zone.id);
      if (zone.name) ui.place(zone.name);
      if (!zone.enter || (zone.once && vars[`seen:${zone.id}`])) continue;
      if (zone.once) vars[`seen:${zone.id}`] = 1;
      trigger(zone.enter);
    }
  }

  function bump() {
    for (const a of actors) {
      if (a.hidden || a.window || !a.def.touch || a.cool > 0) continue;
      if (Math.hypot(a.x - player.x, a.y - player.y) >= 12) continue;
      Object.assign(a, { cool: 1.6, mood: 'idle', timer: 0, puff: between(2.2, 3.4) });
      trigger(a.def.touch);
      return;
    }
  }

  // ── Heads-up display ───────────────────────────────────────────────────────

  function refreshHud() {
    now();
    const list = currentGoals(world.goals, vars).map(g => ({ g, at: g.at != null ? spot(g.at) : null }));
    const far = e => (e && e.at ? Math.hypot(e.at.x - player.x, e.at.y - player.y) : Infinity);
    let next = list[0] || null;
    for (const e of list) if (far(e) < far(next)) next = e;
    // Do not flip between two goals that are about as far away as each other.
    const kept = goal && list.find(e => e.g === goal.g);
    if (kept && far(kept) < far(next) + 64) next = kept;
    goal = next;
    const text = next ? fill(next.g.text || '', vars) : '';
    if (text !== goalText) {
      goalText = text;
      ui.setGoal(text, !!(next && next.g.side));
    }
    // The chime marks progress, not a change of which friend happens to be nearest.
    const all = list.map(e => fill(e.g.text || '', vars)).sort().join('|');
    if (all !== goalsKey) {
      if (goalsKey !== null && all) audio.play('goal');
      goalsKey = all;
    }
    const counts = (world.hud || []).filter(h => test(h.when, vars))
      .map(h => [h.label, h.of ? `${vars[h.var] || 0}/${h.of}` : vars[h.var] || 0]);
    ui.setStats(counts);
  }

  function point() {
    const at = goal && goal.at;
    let degrees = null;
    if (at && !busy) {
      const dx = at.x - player.x, dy = at.y - player.y;
      if (Math.hypot(dx, dy) > 40) degrees = Math.round(Math.atan2(dy, dx) * 180 / Math.PI / 5) * 5 + 90;
    }
    if (degrees === arrowAt) return;
    arrowAt = degrees;
    ui.setArrow(degrees);
  }

  function toggleMap() {
    if (ui.mapOpen) ui.closeMap();
    else if (!busy) { drawMap(); ui.openMap(); tipDone('map'); }
  }

  // ── The loop ───────────────────────────────────────────────────────────────

  function handle(press) {
    if (press === 'map') { toggleMap(); return; }
    if (press === 'full') { ui.full(); return; }
    if (ui.mapOpen) {
      if (press === 'action') ui.closeMap();
      return;
    }
    if (mini) {
      if (press === 'action') mini.press();
      return;
    }
    if (ui.waiting) {
      if (press === 'action') ui.press();
      else if (press === 'up' || press === 'left') ui.move(-1);
      else if (press === 'down' || press === 'right') ui.move(1);
      else if (typeof press === 'number') ui.pick(press - 1);
      return;
    }
    if (press === 'action' && !busy && target) {
      audio.play('next');
      tipDone('talk');
      if (parked && parked.talk === target.talk) resume();
      else trigger(target.talk, true);
    }
  }

  function update(dt) {
    mark();
    if (ui.mapOpen) return;
    time += dt;
    for (let i = timers.length - 1; i >= 0; i--) {
      if ((timers[i].left -= dt) <= 0) timers.splice(i, 1)[0].done();
    }
    if (mini) mini.update(dt);
    traffic(dt);
    for (const a of actors) tend(a, dt);
    actors.filter(a => a.ai === 'follow' && !a.hidden && !a.path).forEach((a, i) => follow(a, i, dt));
    if (chase.who) pursue(dt);
    shake = Math.max(0, shake - dt);
    player.flash = Math.max(0, player.flash - dt);
    if (player.bubble && (player.bubble.left -= dt) <= 0) player.bubble = null;
    if (tipLeft !== Infinity && (tipLeft -= dt) <= 0) { tipLeft = Infinity; tipUntil = null; ui.tip(''); }
    if ((hudIn -= dt) <= 0) {
      hudIn = 0.25;
      refreshHud();
    }
    point();
    if (busy) {
      player.speed = 0;
      stride(player, 0, dt);
      if (live) ui.setLive(live = false);
      // A fresh push on the stick or the keys, while a line is up, walks out of the conversation.
      if (convo && convo.open && ui.saying) {
        const push = input.axis();
        if (!push.x && !push.y) { armed = true; lean = 0; }
        else if (armed && (lean += dt) > 0.1) { armed = false; lean = 0; ui.leave(); }
      } else {
        lean = 0;
      }
      return;
    }

    if (parked) {
      // Nothing else in town starts while a conversation is waiting close by.
      walk(dt);
      secs += dt;
      if (player.flash <= 0 && struck(player)) crash();
      if (parked && Math.hypot(player.x - parked.x, player.y - parked.y) > FORGET) drop();
      target = busy ? null : findTarget();
      if (live !== !!target) ui.setLive(live = !!target);
      return;
    }

    walk(dt);
    secs += dt;
    clock += dt * (world.clock?.rate || 0);
    if (player.flash <= 0 && struck(player)) crash();
    gather();
    enterZones();
    bump();
    if (rules && !chase.who && test(rules.when, vars) && (chase.wait -= dt) <= 0) spring();
    target = busy ? null : findTarget();
    if (live !== !!target) ui.setLive(live = !!target);
    if ((saveIn -= dt) <= 0) {
      saveIn = 5;
      save();
    }
  }

  /** Where everything is as a tick begins, so a frame that falls between two ticks can be drawn between them. */
  function mark() {
    player.px = player.x;
    player.py = player.y;
    for (const a of actors) { a.px = a.x; a.py = a.y; }
    const c = chase.who;
    if (c) { c.px = c.x; c.py = c.y; c.pl = c.lift; }
    for (const lane of lanes) for (const car of lane.cars) car.py = car.y;
  }

  /** After anything is put somewhere outright: nothing is drawn on its way there, and the camera goes with it. */
  function settle() {
    mark();
    cam.cut = true;
  }

  /** Puts a body where it was `k` of the way through the last tick, and remembers where it really is. */
  function mix(b, k) {
    b.rx = b.x;
    b.ry = b.y;
    const dx = b.x - b.px, dy = b.y - b.py;
    if (Math.abs(dx) <= JUMP && Math.abs(dy) <= JUMP) {
      b.x = b.px + dx * k;
      b.y = b.py + dy * k;
    }
  }

  function blend(k) {
    mix(player, k);
    for (const a of actors) mix(a, k);
    const c = chase.who;
    if (c) {
      mix(c, k);
      c.rl = c.lift;
      if (Math.abs(c.lift - c.pl) <= JUMP) c.lift = c.pl + (c.lift - c.pl) * k;
    }
    for (const lane of lanes) {
      for (const car of lane.cars) {
        car.ry = car.y;
        if (Math.abs(car.y - car.py) <= JUMP) car.y = car.py + (car.y - car.py) * k;
      }
    }
  }

  function unblend() {
    player.x = player.rx;
    player.y = player.ry;
    for (const a of actors) { a.x = a.rx; a.y = a.ry; }
    const c = chase.who;
    if (c) { c.x = c.rx; c.y = c.ry; c.lift = c.rl; }
    for (const lane of lanes) for (const car of lane.cars) car.y = car.ry;
  }

  /**
   * One step of a spring with no bounce in it, pulling `at` (moving at `speed`)
   * after a mark that went from `was` to `to` in `dt` seconds. Worked out
   * exactly, so it comes out the same however long or uneven the frames are;
   * behind a mark that keeps moving it settles a fixed way back. Returns the
   * new place and leaves the new speed in `rate`.
   */
  function glide(at, speed, was, to, dt) {
    const u = (to - was) / dt, w = 2 / GLIDE, fade = Math.exp(-w * dt);
    const off = at - (was - u * GLIDE), slip = speed - u, push = (slip + w * off) * dt;
    rate = u + (slip - w * push) * fade;
    return to - u * GLIDE + (off + push) * fade;
  }

  /** Sends the camera after the player, and lands both on whole screen pixels. */
  function aim(dt) {
    const s = zoom;
    const maxX = Math.max(0, pxW - lens.w), maxY = Math.max(0, pxH - lens.h);
    const tx = clamp(player.x - lens.cx, 0, maxX);
    const ty = clamp(player.y - 12 - lens.cy, 0, maxY);
    const jumped = Math.abs(player.x - cam.px) > JUMP || Math.abs(player.y - cam.py) > JUMP;
    if (cam.cut || calm || jumped) {
      cam.x = tx;
      cam.y = ty;
      cam.vx = cam.vy = 0;
      cam.cut = false;
    } else if (dt > 0) {
      cam.x = glide(cam.x, cam.vx, cam.tx, tx, dt);
      cam.vx = rate;
      cam.y = glide(cam.y, cam.vy, cam.ty, ty, dt);
      cam.vy = rate;
      // It stops dead at the edge of town, and once it has all but arrived.
      if (cam.x < 0 || cam.x > maxX) { cam.x = clamp(cam.x, 0, maxX); cam.vx = 0; }
      else if (Math.abs(cam.x - tx) < 0.01 && Math.abs(cam.vx) < 0.5) { cam.x = tx; cam.vx = 0; }
      if (cam.y < 0 || cam.y > maxY) { cam.y = clamp(cam.y, 0, maxY); cam.vy = 0; }
      else if (Math.abs(cam.y - ty) < 0.01 && Math.abs(cam.vy) < 0.5) { cam.y = ty; cam.vy = 0; }
    }
    cam.tx = tx;
    cam.ty = ty;
    cam.px = player.x;
    cam.py = player.y;
    // The player is rounded to a screen pixel, and the camera to a whole number of them away from
    // the player, so while one follows the other at a steady pace neither trembles against the other.
    const x = Math.round(player.x * s), y = Math.round(player.y * s);
    cam.sx = x - Math.round((player.x - cam.x) * s);
    cam.sy = y - Math.round((player.y - cam.y) * s);
    player.x = x / s;
    player.y = y / s;
  }

  /**
   * Draws a frame. The game moves in ticks, sixty a second, and the screen
   * rarely keeps exact time with them, so everything that moves is drawn part
   * of the way from where the last tick found it to where it left it, then put
   * back: nothing in the game itself ever sees the in-between places.
   */
  function paint(dt) {
    const tick = time;
    blend(spare / TICK);
    aim(dt);
    // What sways and falls keeps the same in-between time, unless the map has stopped the clock.
    if (!ui.mapOpen) time += spare;
    render();
    time = tick;
    unblend();
  }

  function frame(at) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = clamp((at - last) / 1000, 0, 0.1);
    last = at;
    if (dt > 0) fps += (1 / dt - fps) * 0.1;
    for (const press of input.take()) handle(press);
    spare += dt;
    while (spare >= TICK) {
      update(TICK);
      spare -= TICK;
    }
    paint(dt);
    if (ui.mapOpen) drawMap();
  }

  // ── Drawing ────────────────────────────────────────────────────────────────

  /**
   * Everything that moves, as { y, draw } so it can be sorted in with the trees.
   * Whatever among it gives off light is added to `lights`.
   */
  function collect(g, box, lights = []) {
    const things = [];
    const seen = (x, y) => x > box.x - 40 && x < box.x + box.w + 40 && y > box.y - 30 && y < box.y + box.h + 70;
    for (const a of actors) {
      if (a.hidden) continue;
      if (a.window) {
        const at = windowOf(a);
        if (!at) continue;
        const { b, pane } = at;
        // Whoever is at a window leans a little way out of it, with the light on behind them once it is dark.
        const dark = skyAt(minutes()).night > 0.35;
        if (dark) lights.push({ kind: 'pane', x: pane.x - 2, y: pane.y - 6, w: pane.w + 4, h: pane.h + 5 });
        things.push({
          y: (b.y + b.h) * T - 1,
          draw: () => {
            g.fillStyle = dark ? '#ffd88c' : '#3d4b5e';
            g.fillRect(pane.x + 1, pane.y + 1, pane.w - 2, pane.h - 2);
            g.fillStyle = dark ? '#fff0c2' : '#4d5d72';
            g.fillRect(pane.x + 1, pane.y + 1, pane.w - 2, 2);
            g.save();
            g.beginPath();
            g.rect(pane.x - 2, pane.y - 6, pane.w + 4, pane.h + 5);
            g.clip();
            drawPerson(g, a.look, pane.x + pane.w / 2, pane.y + pane.h - 1, 'down', 0, { bust: true });
            g.restore();
          },
        });
        continue;
      }
      if (!seen(a.x, a.y)) continue;
      if (a.def.prop === 'car') {
        // A parked car lies along its two tiles, nose the way it points.
        const [[x0, y0], [x1, y1]] = propTiles(a.def);
        const cx = (x0 + x1 + 1) * T / 2, cy = (y0 + y1 + 1) * T / 2;
        const turn = { up: 0, down: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 }[a.def.dir] || 0;
        things.push({ y: cy + 8, draw: () => drawCar(g, cx, cy, turn, a.def.color || carColor(x0 + y0), a.def.roof) });
      } else if (a.def.prop) {
        things.push({ y: a.y, draw: () => drawProp(g, a.def.prop, a.x, a.y + 3) });
      } else if (a.def.dog) {
        const mood = a.mood === 'run' || a.vx || a.vy ? 'run' : a.ai === 'skittish' && a.mood !== 'pant' ? 'hyper' : 'calm';
        things.push({ y: a.y, draw: () => drawDog(g, a.look, a.x, a.y, a.dir, time, mood) });
      } else {
        things.push({ y: a.y, draw: () => drawPerson(g, a.look, a.x, a.y, a.dir, a.step, pose(a)) });
      }
    }
    for (const item of world.items || []) {
      const got = taken.has(item.id);
      if ((got && !item.stay) || !seen(mid(item.x), foot(item.y)) || !test(item.when, vars)) continue;
      things.push({ y: foot(item.y), draw: () => drawItem(g, item.kind, mid(item.x), foot(item.y), time, got) });
    }
    for (const lane of lanes) {
      const x = mid(lane.x);
      for (const car of lane.cars) {
        if (!seen(x, car.y)) continue;
        const alpha = solidity(lane, car);
        if (alpha > 0.5) lights.push({ kind: 'car', x, y: car.y, dir: lane.dir > 0 ? 1 : -1 });
        things.push({
          y: car.y + 11,
          draw: () => {
            g.globalAlpha = alpha;
            drawCar(g, x, car.y, lane.dir > 0 ? Math.PI : 0, car.color, car.roof);
            g.globalAlpha = 1;
          },
        });
      }
    }
    return things;
  }

  function headOf(a) {
    if (!a.window) return { x: a.x, y: a.y - tall(a) - 2 };
    const at = windowOf(a);
    return at ? { x: at.pane.x + at.pane.w / 2, y: at.pane.y - 5 } : { x: a.x, y: a.y };
  }

  /** Markers and speech bubbles, drawn over everything else in the world. */
  function overlay() {
    const at = goal && goal.at;
    const asking = target && !busy;
    if (at && !busy && !(asking && Math.abs(at.x - target.x) < 14)) drawMarker(ctx, at.x, at.y - at.top - 6, time, goal.g.side ? SIDE : MAIN);
    for (const a of actors) {
      if (!a.bubble || a.hidden) continue;
      const head = headOf(a);
      drawBubble(ctx, a.bubble.text, head.x, head.y);
    }
    const c = chase.who;
    if (c && c.bubble) drawBubble(ctx, c.bubble.text, c.x, c.y - c.lift - personHeight(c.look) - 2);
    if (player.bubble) drawBubble(ctx, player.bubble.text, player.x, player.y - personHeight(playerLook) - 2);
    if (asking) drawBubble(ctx, touchy ? 'TAP' : 'E', target.x, target.top, '#a5b4fc', '#11111c');
  }

  /**
   * The canvas has a dot for every screen pixel, and the town is drawn onto it
   * `zoom` times life size. Everything below still works in game pixels, from a
   * camera on a whole one (`at`); what is left over of where the camera really
   * is, a few screen pixels, is the nudge in the transform.
   */
  function render() {
    const { w, h } = view, s = zoom;
    setSnap(s);
    const jolt = shake > 0 && !calm ? 2 : 0;
    const left = Math.floor(cam.sx / s), top = Math.floor(cam.sy / s);
    const at = {
      x: left + Math.round((Math.random() * 2 - 1) * jolt),
      y: top + Math.round((Math.random() * 2 - 1) * jolt),
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0a14';
    ctx.fillRect(0, 0, w * s, h * s);
    ctx.setTransform(s, 0, 0, s, left * s - cam.sx, top * s - cam.sy);

    const lights = [{ kind: 'self', x: player.x, y: player.y }];
    const things = collect(ctx, { x: at.x, y: at.y, w, h }, lights);
    if (!(player.flash > 0 && Math.floor(time * 12) % 2)) {
      things.push({ y: player.y, draw: () => drawPerson(ctx, playerLook, player.x, player.y, player.dir, player.step, pose(player)) });
    }
    const c = chase.who;
    if (c) things.push({ y: c.y, draw: () => drawPerson(ctx, c.look, c.x, c.y - c.lift, c.dir, c.step, pose(c)) });
    const town = getScene();
    // The light follows the clock. Anyone who has asked for less motion gets still air and no rain.
    // `sub` is how many steps to a game pixel the wind and the weather may move in.
    const air = { minutes: minutes(), time: calm ? 0 : time, rain: calm ? 0 : rain(), sub: s };
    drawScene(ctx, town, at, w, h, things, air);
    town.air.apply(ctx, at, w, h, { ...air, lights, calm });
    ctx.save();
    ctx.translate(-at.x, -at.y);
    overlay();
    ctx.restore();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** The whole town, with the places to go marked. The player is a label laid over it. */
  function drawMap() {
    setSnap(1);
    const canvas = ui.mapCanvas, k = 4, r = 2;
    const { mini: small } = getScene();
    if (canvas.width !== map.w * k) {
      canvas.width = map.w * k;
      canvas.height = map.h * k;
    }
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(small, 0, 0, canvas.width, canvas.height);
    const blink = Math.floor(performance.now() / 350) % 2 === 0;
    for (const one of currentGoals(world.goals, vars)) {
      const at = one.at != null && spot(one.at);
      if (!at) continue;
      const x = Math.round(at.x / T * k), y = Math.round(at.y / T * k);
      g.fillStyle = '#11111c';
      g.fillRect(x - r - 1, y - r - 1, r * 2 + 3, r * 2 + 3);
      g.fillStyle = one.side ? (blink ? '#fbbf24' : '#d97706') : blink ? '#818cf8' : '#4f46e5';
      g.fillRect(x - r, y - r, r * 2 + 1, r * 2 + 1);
    }
    ui.mapYou(player.x / (map.w * T), (player.y - T / 2) / (map.h * T));
  }

  /** A picture of one building and whoever is standing outside it. */
  function snapshot(id) {
    const b = buildings.get(id);
    if (!b) return null;
    setSnap(1);
    const h = (b.h + 3) * T;
    const room = Math.min(ui ? ui.stage.clientWidth - 90 : 320, 390);
    let w = Math.max((b.w + 4) * T, Math.round(h * 1.3)), scale = Math.max(1, Math.floor(room / w));
    if (scale < 2 && room >= (b.w + 2) * T * 2) {
      // On a narrow screen, show less street rather than a smaller house.
      w = Math.floor(room / 2);
      scale = 2;
    }
    const box = {
      x: clamp(Math.round((b.x + b.w / 2) * T - w / 2), 0, pxW - w),
      y: clamp((b.y + b.h + 2) * T - h, 0, pxH - h),
      w, h,
    };
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d');
    const town = getScene(), lights = [];
    const air = { minutes: minutes(), time, rain: rain() };
    drawScene(g, town, box, w, h, collect(g, box, lights), air);
    town.air.apply(g, box, w, h, { ...air, lights, calm: true });
    canvas.style.width = `${w * scale}px`;
    return canvas;
  }

  /** A small still for the page that links to the game. */
  function paintCover(canvas) {
    setSnap(1);
    const spec = world.cover || {}, at = spec.at || [world.start.x, world.start.y];
    const w = spec.w || 88, h = spec.h || 50, k = 4;
    const small = document.createElement('canvas');
    small.width = w;
    small.height = h;
    const g = small.getContext('2d');
    const box = {
      x: clamp(Math.round(mid(at[0]) - w / 2), 0, pxW - w),
      y: clamp(Math.round(mid(at[1]) - h / 2), 0, pxH - h),
      w, h,
    };
    const cast = (spec.cast || []).map(([ref, x, y, dir]) => {
      const look = lookOf(ref);
      return {
        y: foot(y),
        draw: () => (look.coat
          ? drawDog(g, look, mid(x), foot(y), dir || 'right', 0, 'calm')
          : drawPerson(g, look, mid(x), foot(y), dir || 'down', 0)),
      };
    });
    const town = getScene();
    const air = { minutes: spec.minutes ?? world.clock?.start ?? 720, time: 0, rain: 0 };
    drawScene(g, town, box, w, h, cast, air);
    town.air.apply(g, box, w, h, { ...air, calm: true });
    canvas.width = w * k;
    canvas.height = h * k;
    const out = canvas.getContext('2d');
    out.imageSmoothingEnabled = false;
    out.drawImage(small, 0, 0, w * k, h * k);
  }

  function resize() {
    const w = ui.stage.clientWidth, h = ui.stage.clientHeight;
    if (!w || !h) return;
    // Whole-number zoom, picked so a phone and a big monitor both show about the same amount of town.
    zoom = clamp(Math.floor(Math.sqrt(w * h) / 270), 2, 6);
    // The canvas has a dot for every pixel of the stage, so the town can slide by one screen pixel
    // at a time. It is drawn a game pixel wider and taller than the stage needs, so a camera
    // sitting between two game pixels never shows an edge.
    view = { w: Math.ceil(w / zoom) + 1, h: Math.ceil(h / zoom) + 1 };
    lens.w = w / zoom;
    lens.h = h / zoom;
    lens.cx = Math.floor(w / 2) / zoom;
    lens.cy = Math.floor(h / 2) / zoom;
    if (ui.canvas.width !== view.w * zoom || ui.canvas.height !== view.h * zoom) {
      ui.canvas.width = view.w * zoom;
      ui.canvas.height = view.h * zoom;
      ui.canvas.style.width = `${view.w * zoom}px`;
      ui.canvas.style.height = `${view.h * zoom}px`;
    }
    // Sizing a canvas wipes its settings, so this is said again every time.
    ctx.imageSmoothingEnabled = false;
    cam.cut = true;
    paint(0);
  }

  // ── In and out ─────────────────────────────────────────────────────────────

  function mount(root, options = {}) {
    exit = options.onExit || exit;
    if (!ui) {
      ui = createUI(root, {
        map: toggleMap,
        sound: () => ui.setSound(!audio.toggle()),
        restart,
        tick: () => audio.play('talk'),
        exit: () => exit && exit(),
      });
      input = createInput({
        pad: ui.pad,
        button: ui.act,
        onStick: at => ui.stick(at),
        onTouch: () => { touchy = true; ui.setTouch(true); },
      });
      ctx = ui.canvas.getContext('2d');
      // The picture is pinned to the stage's top left corner, so what overhangs is all on the far sides.
      ui.canvas.style.placeSelf = 'start';
      // Sound may only start from inside a real press, so every press in the game knocks.
      const knock = () => { if (running) audio.wake(); };
      for (const type of ['pointerup', 'touchend', 'click']) root.addEventListener(type, knock, { capture: true, passive: true });
      window.addEventListener('keydown', knock, true);
      // Escape puts the map away again, or failing that leaves full screen.
      window.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || !running) return;
        if (ui.mapOpen) ui.closeMap();
        else ui.leaveFull();
      });
      ui.setSound(!audio.muted);
      ui.setTouch(touchy);
      ui.setMap(map.w / map.h, (world.labels || []).map(l => ({ ...l, left: l.x / map.w, top: l.y / map.h })));
      getScene();
      new ResizeObserver(resize).observe(ui.stage);
      reset();
      if (load()) refreshHud();
      else begin();
    } else if (vars.done) {
      restart();
    }
    input.live = true;
    settle();
    resize();
    if (!running) {
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  function pause() {
    if (!ui) return;
    running = false;
    cancelAnimationFrame(raf);
    input.live = false;
    ui.leaveFull();
    if (mini) mini.quiet();
    save();
  }

  return {
    title: world.title || '',
    paintCover,
    mount,
    pause,
    /** Going back closes the map first, then leaves full screen; says whether it had anything to do. */
    back() {
      if (!ui) return false;
      if (!ui.mapOpen) return ui.leaveFull();
      ui.closeMap();
      return true;
    },
    /** For trying a world out from the browser console. The page itself never calls these. */
    debug: {
      /** Where things stand: tiles, variables, and what the game is waiting for. */
      peek() {
        const tile = body => [Math.floor(body.x / T), Math.floor(body.y / T)];
        const c = chase.who;
        return {
          at: tile(player), px: [Math.round(player.x), Math.round(player.y)], dir: player.dir,
          vars: { ...now() }, secs: Math.round(secs),
          busy, parked: !!parked, open: !!(convo && convo.open), waiting: !!(ui && ui.waiting), mini: !!mini, game: mini && mini.peek ? mini.peek() : null,
          canTalk: !!target, goal: goalText, fps: Math.round(fps), scale: zoom,
          chaser: c ? { name: c.def.name, phase: c.phase, at: tile(c) } : null,
          actors: Object.fromEntries(actors.filter(a => a.id).map(a => [a.id, {
            at: tile(a), ai: a.ai, mood: a.mood, hidden: a.hidden, window: !!a.window,
          }])),
        };
      },
      /** Puts the player on a tile. */
      warp(tx, ty) {
        Object.assign(player, { x: mid(tx), y: foot(ty), speed: 0 });
        trail = [];
        settle();
      },
      /** Changes variables, the way a script's "set" does. */
      set(values) {
        Object.assign(vars, values);
        refreshHud();
      },
      /** Brings the next chaser out now. */
      spring() { chase.wait = 0; },
      /** Moves the clock on by some game minutes. */
      skip(minutes) { clock += minutes; refreshHud(); },
      /** Every look in the world, close up and on foot, on one sheet to check by eye. */
      sheet() {
        setSnap(1);
        const looks = { ...(world.looks || {}) };
        (rules ? rules.list : []).forEach((c, i) => { looks[`chaser ${i + 1}`] = lookOf(c.look); });
        const keys = Object.keys(looks), cols = 3, cw = 152, ch = 70;
        const canvas = document.createElement('canvas');
        canvas.width = cols * cw;
        canvas.height = Math.ceil(keys.length / cols) * ch;
        const g = canvas.getContext('2d');
        g.fillStyle = '#69727f';
        g.fillRect(0, 0, canvas.width, canvas.height);
        keys.forEach((key, i) => {
          const look = looks[key], x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
          const face = document.createElement('canvas');
          paintPortrait(face, look);
          g.drawImage(face, x + 2, y + 2);
          ['down', 'left', 'right', 'up'].forEach((dir, n) => (look.coat
            ? drawDog(g, look, x + 66 + n * 22, y + 60, n % 2 ? 'left' : 'right', n, n > 1 ? 'run' : 'calm')
            : drawPerson(g, look, x + 64 + n * 22, y + 62, dir, n === 3 ? 0 : n)));
          drawText(g, key, x + 54, y + 3, '#ffffff');
        });
        return canvas;
      },
    },
  };
}
