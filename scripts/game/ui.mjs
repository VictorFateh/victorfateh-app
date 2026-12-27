/**
 * ui.mjs
 *
 * Everything on screen that is not the world itself: the goal, the speech box,
 * cards, the map, tips for the controls and the touch controls. These are ordinary
 * elements laid over the canvas, so words stay sharp at any size.
 */

import { paintPortrait, FACE } from './faces.mjs';

const ICONS = {
  sound: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="m17 9.5 4 5m0-5-4 5"/>',
  arrow: '<path d="M12 4 5 19l7-4 7 4-7-15Z" fill="currentColor" stroke="none"/>',
  more: '<path d="m6 9 6 6 6-6"/>',
  map: '<path d="m9 4-6 2.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Z"/><path d="M9 4v13.5M15 6.5V20"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  small: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
};

const icon = (name, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" `
  + `stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

function h(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(className, label, html) {
  const node = h('button', className);
  node.type = 'button';
  if (html) {
    node.innerHTML = html;
    node.setAttribute('aria-label', label);
  } else {
    node.textContent = label;
  }
  return node;
}

export function createUI(root, on) {
  const stage = h('div', 'game-stage');
  stage.tabIndex = -1;
  stage.setAttribute('autofocus', '');

  const canvas = h('canvas', 'game-canvas');
  const fadeEl = h('div', 'game-fade');

  // Touch: a thumb stick that appears wherever the screen is first touched.
  const pad = h('div', 'game-pad');
  const ring = h('div', 'game-ring'), knob = h('div', 'game-knob');
  ring.hidden = true;
  ring.append(knob);
  pad.append(ring);
  const act = button('game-act', 'Talk');

  // Along the top: where to go, the counts, and the map, size and sound buttons.
  const hud = h('div', 'game-hud');
  const goal = h('div', 'game-goal');
  const arrow = h('span', 'game-arrow');
  arrow.innerHTML = icon('arrow', 14);
  const goalText = h('span', 'game-goal-text');
  goal.append(arrow, goalText);
  goal.hidden = true;
  const stats = h('div', 'game-stats');
  const mapButton = button('game-icon', 'Map', icon('map'));
  const fullButton = button('game-icon', 'Full screen', icon('full'));
  const soundButton = button('game-icon', 'Sound', icon('sound'));
  const buttons = h('div', 'game-buttons');
  buttons.append(mapButton, fullButton, soundButton);
  const right = h('div', 'game-right');
  right.append(stats, buttons);
  hud.append(goal, right);

  const placeEl = h('div', 'game-place');
  const toastEl = h('div', 'game-toast');
  const tipEl = h('div', 'game-tip');

  // Arriving somewhere that matters: its name, and a line about it.
  const arriveEl = h('div', 'game-arrive');
  const arriveTitle = h('p', 'game-arrive-title'), arriveText = h('p', 'game-arrive-text');
  arriveEl.append(arriveTitle, arriveText);

  // A meter for the little games.
  const meterEl = h('div', 'game-meter');
  const meterTitle = h('p', 'game-meter-title'), meterHint = h('p', 'game-meter-hint');
  const meterBar = h('div', 'game-meter-bar'), meterFill = h('div', 'game-meter-fill');
  const meterTime = h('div', 'game-meter-time'), meterLeft = h('div', 'game-meter-left');
  meterBar.append(meterFill);
  meterTime.append(meterLeft);
  meterEl.append(meterTitle, meterBar, meterTime, meterHint);
  meterEl.hidden = true;

  // And a small picture, for the games that need more than a bar.
  const pourEl = h('div', 'game-meter game-pour');
  const pourTitle = h('p', 'game-meter-title'), pourHint = h('p', 'game-meter-hint');
  const pourView = h('canvas', 'game-pour-view');
  pourEl.append(pourTitle, pourView, pourHint);
  pourEl.hidden = true;

  // The speech box.
  const talk = h('div', 'game-talk');
  const face = h('canvas', 'game-face');
  face.width = face.height = FACE;
  const nameEl = h('p', 'game-name');
  const textEl = h('p', 'game-text'), shown = h('span'), rest = h('span', 'game-rest');
  textEl.append(shown, rest);
  const options = h('div', 'game-options');
  const more = h('span', 'game-more');
  const moreKey = h('span', 'game-more-key');
  more.innerHTML = icon('more', 14);
  more.prepend(moreKey);
  const talkBody = h('div', 'game-talk-body');
  talkBody.append(nameEl, textEl, options);
  talk.append(face, talkBody, more);
  talk.hidden = true;

  // Cards: titles, postcards and the ending.
  const cardEl = h('div', 'game-card');
  const panel = h('div', 'game-panel');
  cardEl.append(panel);
  cardEl.hidden = true;

  // The map doubles as the pause screen.
  const mapEl = h('div', 'game-map');
  const mapCanvas = h('canvas', 'game-map-canvas');
  const mapFrame = h('div', 'game-map-frame');
  const you = h('span', 'game-you');
  you.append(h('span', 'game-you-dot'), h('span', 'game-you-name', 'You'));
  mapFrame.append(mapCanvas, you);
  const help = h('p', 'game-help');
  const resumeButton = button('game-button', 'Back to it');
  const restartButton = button('game-button is-quiet', 'Start over');
  const mapBar = h('div', 'game-card-buttons');
  mapBar.append(resumeButton, restartButton);
  mapEl.append(mapFrame, help, mapBar);
  mapEl.hidden = true;

  stage.append(canvas, fadeEl, pad, hud, placeEl, arriveEl, toastEl, tipEl, act, meterEl, pourEl, talk, cardEl, mapEl);
  root.replaceChildren(stage);

  let cur = null;            // what is waiting for the player: a line, a choice or a card
  let timer = 0;
  let quietUntil = 0;        // ignore presses until then, so mashing does not skip things
  let shownAt = 0;
  let touch = false;
  let statsKey = '';
  let armed = false;
  let lines = 0;             // lines read so far; the first few say which key moves on

  // Filling the screen: the real thing where the browser has it, the whole window where it does not.
  const box = root.parentElement || root;
  const isFull = () => document.fullscreenElement === box || box.classList.contains('is-full');
  function syncFull() {
    // The page is told too, so nothing around the game holds it inside the column.
    document.documentElement.classList.toggle('game-is-full', box.classList.contains('is-full'));
    fullButton.innerHTML = icon(isFull() ? 'small' : 'full');
    fullButton.setAttribute('aria-label', isFull() ? 'Leave full screen' : 'Full screen');
  }
  function full() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (box.classList.contains('is-full')) box.classList.remove('is-full');
    else if (box.requestFullscreen) box.requestFullscreen().catch(() => { box.classList.add('is-full'); syncFull(); });
    else box.classList.add('is-full');
    syncFull();
  }
  /** Back to the page's own frame. Says whether there was anything to leave. */
  function leaveFull() {
    if (!isFull()) return false;
    if (document.fullscreenElement) document.exitFullscreen();
    box.classList.remove('is-full');
    syncFull();
    return true;
  }
  document.addEventListener('fullscreenchange', syncFull);

  const now = () => performance.now();
  const blurAfter = fn => e => { e.currentTarget.blur(); fn(e); };

  mapButton.addEventListener('click', blurAfter(() => on.map()));
  fullButton.addEventListener('click', blurAfter(full));
  soundButton.addEventListener('click', blurAfter(() => on.sound()));
  resumeButton.addEventListener('click', blurAfter(() => on.map()));
  restartButton.addEventListener('click', blurAfter(() => {
    if (!armed) {
      armed = true;
      restartButton.textContent = 'Sure? Tap again';
      return;
    }
    on.restart();
  }));
  talk.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    if (cur && cur.kind === 'choose' && !cur.typing) return;
    press();
  });
  cardEl.addEventListener('click', e => {
    if (e.target.closest('button') || !cur || cur.buttons.length !== 1) return;
    press();
  });

  // ── Lines, choices and cards ───────────────────────────────────────────────

  function open(next) {
    clearInterval(timer);
    cur = { typing: false, buttons: [], sel: -1, ...next };
    shownAt = now();
  }

  function close(value) {
    const done = cur.resolve;
    if (cur.kind === 'card') cardEl.hidden = true;
    cur = null;
    done(value);
  }

  function mark() {
    cur.buttons.forEach((b, i) => b.classList.toggle('is-picked', i === cur.sel));
  }

  function pickAt(index) {
    if (!cur || cur.typing || !cur.buttons[index] || now() - shownAt < 250) return;
    close(index);
  }

  function speaker(who, look) {
    nameEl.textContent = who || '';
    nameEl.hidden = !who;
    talk.classList.toggle('is-aside', !who);
    face.hidden = !look;
    if (look) paintPortrait(face, look);
    textEl.hidden = false;
    more.hidden = true;
    options.replaceChildren();
    talk.hidden = false;
  }

  function type(text, done) {
    const chars = Array.from(text);
    let n = 0;
    const put = () => {
      shown.textContent = chars.slice(0, n).join('');
      rest.textContent = chars.slice(n).join('');
    };
    cur.typing = true;
    cur.finish = () => {
      clearInterval(timer);
      n = chars.length;
      put();
      cur.typing = false;
      shownAt = now();
      done();
    };
    put();
    timer = setInterval(() => {
      n++;
      put();
      if (n % 3 === 1) on.tick();
      if (n >= chars.length) cur.finish();
    }, 18);
  }

  function say(who, text, look) {
    return new Promise(resolve => {
      open({ kind: 'say', resolve });
      speaker(who, look);
      moreKey.textContent = lines < 4 ? (touch ? 'Tap' : 'Space') : '';
      lines++;
      type(text, () => { more.hidden = false; });
    });
  }

  function choose(who, text, look, labels) {
    return new Promise(resolve => {
      open({ kind: 'choose', resolve });
      speaker(who, look);
      const show = () => {
        cur.buttons = labels.map((label, i) => {
          const b = button('game-option', label);
          b.prepend(h('span', 'game-key', String(i + 1)));
          b.addEventListener('click', () => pickAt(i));
          return b;
        });
        // Nothing is marked to begin with: an answer has to be chosen, not confirmed.
        cur.sel = -1;
        options.replaceChildren(...cur.buttons);
        mark();
      };
      if (text) {
        type(text, show);
      } else {
        textEl.hidden = true;
        show();
      }
    });
  }

  function card({ art, kicker, title, text, rows, buttons: labels }) {
    return new Promise(resolve => {
      quiet();
      open({ kind: 'card', resolve });
      panel.replaceChildren();
      if (art) {
        art.classList.add('game-art');
        panel.append(art);
      }
      if (kicker) panel.append(h('p', 'game-kicker', kicker));
      if (title) panel.append(h('h2', 'game-title', title));
      if (text) panel.append(h('p', 'game-copy', text));
      if (rows && rows.length) {
        const list = h('dl', 'game-rows');
        for (const [label, value] of rows) list.append(h('dt', '', label), h('dd', '', value));
        panel.append(list);
      }
      const bar = h('div', 'game-card-buttons');
      cur.buttons = (labels && labels.length ? labels : ['Continue']).map((label, i) => {
        const b = button(i ? 'game-button is-quiet' : 'game-button', label);
        b.addEventListener('click', () => pickAt(i));
        return b;
      });
      cur.sel = touch && cur.buttons.length > 1 ? -1 : 0;
      bar.append(...cur.buttons);
      panel.append(bar);
      mark();
      cardEl.hidden = false;
      quietUntil = now() + 350;
    });
  }

  /** The action key or a tap: finish the line, move on, or take the marked choice. */
  function press() {
    if (!cur || now() < quietUntil) return;
    if (cur.typing) return cur.finish();
    if (cur.kind === 'say') return close();
    pickAt(cur.sel);
  }

  /** Walks out on a line: the box goes away and whoever was waiting on it is told. */
  function leave() {
    if (!cur || cur.kind !== 'say') return;
    clearInterval(timer);
    talk.hidden = true;
    close('left');
  }

  function move(by) {
    if (!cur || cur.typing || !cur.buttons.length) return;
    const count = cur.buttons.length;
    cur.sel = cur.sel < 0 ? (by > 0 ? 0 : count - 1) : (cur.sel + by + count) % count;
    mark();
  }

  /** Puts the speech box away between conversations. */
  function quiet() {
    if (cur && cur.kind !== 'card') return;
    talk.hidden = true;
  }

  // ── Small notices ──────────────────────────────────────────────────────────

  /** Shows a notice for a while. A timer hides it, so it works with animations turned off too. */
  function flash(node, text, tone, seconds) {
    node.textContent = text;
    node.dataset.tone = tone || '';
    node.classList.add('is-on');
    clearTimeout(node.timer);
    node.timer = setTimeout(() => node.classList.remove('is-on'), seconds * 1000);
  }

  function setStats(counts) {
    const key = String(counts);
    if (key === statsKey) return;
    statsKey = key;
    stats.replaceChildren(...counts.map(([label, n]) => {
      const item = h('span', 'game-count');
      item.append(h('span', '', label), h('b', '', String(n)));
      return item;
    }));
    stats.hidden = !counts.length;
  }

  /** A tip that stays until it is taken away. Words in [square brackets] are drawn as keys. */
  function tip(text) {
    tipEl.classList.toggle('is-on', !!text);
    if (!text) return;
    tipEl.replaceChildren(...text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? h('kbd', 'game-key', part) : part)));
  }

  function arrive(title, text) {
    arriveTitle.textContent = title || '';
    arriveText.textContent = text || '';
    arriveText.hidden = !text;
    placeEl.classList.remove('is-on');
    arriveEl.classList.add('is-on');
    clearTimeout(arriveEl.timer);
    arriveEl.timer = setTimeout(() => arriveEl.classList.remove('is-on'), 4200);
  }

  function setTouch(value) {
    touch = value;
    stage.classList.toggle('is-touch', value);
    help.textContent = value
      ? 'Drag anywhere to walk. Tap to talk.'
      : 'WASD or arrows to walk. E to talk. M for this map. F for full screen.';
  }

  function reset() {
    clearInterval(timer);
    cur = null;
    armed = false;
    statsKey = '';
    lines = 0;
    restartButton.textContent = 'Start over';
    talk.hidden = cardEl.hidden = mapEl.hidden = meterEl.hidden = pourEl.hidden = goal.hidden = true;
    fadeEl.style.transitionDuration = '0s';
    fadeEl.style.opacity = '0';
    for (const node of [toastEl, placeEl, arriveEl, tipEl]) {
      clearTimeout(node.timer);
      node.classList.remove('is-on');
    }
  }

  setTouch(false);

  return {
    stage, canvas, pad, act, mapCanvas, full, leaveFull, tip, arrive,
    get touch() { return touch; },
    say, choose, card, press, move, leave, quiet,
    pick: index => pickAt(index),
    get waiting() { return !!cur; },
    get saying() { return !!cur && cur.kind === 'say'; },
    guard(ms) { quietUntil = now() + ms; },

    setGoal(text, side) {
      goal.hidden = !text;
      goal.classList.toggle('is-side', !!side);
      if (goalText.textContent === text) return;
      goalText.textContent = text;
      goal.classList.remove('is-new');
      void goal.offsetWidth;
      goal.classList.add('is-new');
    },
    setArrow(degrees) {
      arrow.hidden = degrees == null;
      if (degrees != null) arrow.style.transform = `rotate(${Math.round(degrees)}deg)`;
    },
    setStats,
    toast: (text, tone) => flash(toastEl, text, tone, 2.6),
    // A district's name gives way to an arrival that is still showing.
    place: text => { if (!arriveEl.classList.contains('is-on')) flash(placeEl, text, '', 2.4); },

    meter(title, hint) {
      meterEl.hidden = title == null;
      if (title == null) return;
      meterTitle.textContent = title;
      meterHint.textContent = `${hint ? `${hint} · ` : ''}${touch ? 'Tap, and keep tapping' : 'Mash E or Space'}`;
    },
    /** Opens a picture w by h to draw a game on and returns it to paint; no title puts it away. */
    picture(title, keys, touchKeys, w, h) {
      pourEl.hidden = title == null;
      if (title == null) return null;
      pourTitle.textContent = title;
      pourHint.textContent = touch ? touchKeys : keys;
      pourView.width = w;
      pourView.height = h;
      const g = pourView.getContext('2d');
      g.imageSmoothingEnabled = false;
      return g;
    },
    meterSet(value, left) {
      meterFill.style.width = `${Math.max(0, Math.min(1, value)) * 100}%`;
      meterFill.classList.toggle('is-hot', value > 0.7);
      meterLeft.style.width = `${Math.max(0, Math.min(1, left)) * 100}%`;
    },

    /** The map's shape, and its place names: each { text, left, top, tone }, left and top from 0 to 1. */
    setMap(ratio, list) {
      mapFrame.style.setProperty('--ratio', String(ratio));
      mapFrame.replaceChildren(mapCanvas, you, ...list.map(label => {
        const node = h('span', label.tone ? `game-label is-${label.tone}` : 'game-label', label.text);
        node.style.left = `${label.left * 100}%`;
        node.style.top = `${label.top * 100}%`;
        return node;
      }));
    },
    /** Where the player is on the map, left and top from 0 to 1. */
    mapYou(left, top) {
      you.style.left = `${left * 100}%`;
      you.style.top = `${top * 100}%`;
    },
    get mapOpen() { return !mapEl.hidden; },
    openMap() {
      armed = false;
      restartButton.textContent = 'Start over';
      mapEl.hidden = false;
      syncFull();
    },
    closeMap() { mapEl.hidden = true; },

    fade(to, seconds = 0.4) {
      fadeEl.style.transitionDuration = `${seconds}s`;
      fadeEl.style.opacity = String(to);
      return new Promise(done => setTimeout(done, seconds * 1000 + 30));
    },
    stick(at) {
      ring.hidden = !at;
      if (!at) return;
      ring.style.left = `${at.x}px`;
      ring.style.top = `${at.y}px`;
      knob.style.transform = `translate(${at.dx}px, ${at.dy}px)`;
    },
    setTouch,
    setSound(onNow) {
      soundButton.innerHTML = icon(onNow ? 'sound' : 'mute');
      soundButton.setAttribute('aria-label', onNow ? 'Sound on' : 'Sound off');
    },
    setLive(value) { act.classList.toggle('is-live', value); },
    reset,
  };
}
