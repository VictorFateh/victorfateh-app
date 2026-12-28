/**
 * input.mjs
 *
 * Turns keys and touches into two things the game asks for each frame: which
 * way to walk, and what was pressed since last time.
 *
 *   keyboard  WASD or arrows to walk, Shift to run, E / Space / Enter to act, M for the map
 *   touch     drag anywhere to walk, further out to run, tap (or the round button) to act
 */

const WALK = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
};
const ACT = new Set(['KeyE', 'Space', 'Enter']);
const REACH = 44;        // how far the thumb travels for a full push
const TAP_MS = 260;
const DEAD = 0.3;        // a push shorter than this, as a share of the reach, is no push at all
const RUN_AT = 0.85;     // push the thumb this far out and walking turns into running
const RUN_OFF = 0.72;    // and it stays running until the thumb comes back in past here

export function createInput({ pad, button, onStick = () => {}, onTouch = () => {} }) {
  const held = new Set();
  let events = [];
  let stick = null;
  let shift = false;
  let touch = false;
  let live = true;

  function keyDown(e) {
    // Shift is read off every key, so one let go while the page was not looking cannot stay stuck.
    if (live) shift = e.shiftKey;
    if (!live || e.metaKey || e.ctrlKey || e.altKey) return;
    const dir = WALK[e.code];
    if (dir) {
      if (!e.repeat) { held.add(dir); events.push(dir); }
      e.preventDefault();
      return;
    }
    if (ACT.has(e.code)) {
      // A focused button answers Space and Enter itself.
      if (e.code !== 'KeyE' && e.target instanceof Element && e.target.closest('button')) return;
      if (!e.repeat) events.push('action');
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyM') events.push('map');
    if (e.code === 'KeyF' && !e.metaKey && !e.ctrlKey) events.push('full');
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) events.push(Number(digit[1]));
  }

  function keyUp(e) {
    shift = live && e.shiftKey;
    const dir = WALK[e.code];
    if (dir) held.delete(dir);
  }

  function clear() {
    held.clear();
    shift = false;
    stick = null;
    onStick(null);
  }

  function seenTouch(e) {
    if (touch || e.pointerType === 'mouse') return;
    touch = true;
    onTouch();
  }

  function padDown(e) {
    seenTouch(e);
    if (!live || e.pointerType === 'mouse' || stick) return;
    const box = pad.getBoundingClientRect();
    stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0, at: performance.now(), far: 0, run: false };
    try { pad.setPointerCapture(e.pointerId); } catch (err) {}
    onStick({ x: e.clientX - box.left, y: e.clientY - box.top, dx: 0, dy: 0, run: false });
    e.preventDefault();
  }

  function padMove(e) {
    if (!stick || e.pointerId !== stick.id) return;
    const box = pad.getBoundingClientRect();
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const length = Math.hypot(dx, dy);
    stick.far = Math.max(stick.far, length);
    if (length > REACH) { dx *= REACH / length; dy *= REACH / length; }
    stick.x = dx / REACH;
    stick.y = dy / REACH;
    stick.run = Math.min(length, REACH) / REACH > (stick.run ? RUN_OFF : RUN_AT);
    onStick({ x: stick.ox - box.left, y: stick.oy - box.top, dx, dy, run: stick.run });
  }

  function padUp(e) {
    if (!stick || e.pointerId !== stick.id) return;
    if (live && stick.far < 9 && performance.now() - stick.at < TAP_MS) events.push('action');
    stick = null;
    onStick(null);
  }

  function buttonDown(e) {
    seenTouch(e);
    if (live) events.push('action');
    e.preventDefault();
  }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  window.addEventListener('blur', clear);
  pad.addEventListener('pointerdown', padDown);
  pad.addEventListener('pointermove', padMove);
  pad.addEventListener('pointerup', padUp);
  pad.addEventListener('pointercancel', padUp);
  button.addEventListener('pointerdown', buttonDown);

  const keyX = () => (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
  const keyY = () => (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0);

  return {
    /** Which way to walk, as a direction of length 1 (or nothing). How hard the push is does not change it. */
    axis() {
      let x = keyX(), y = keyY();
      if (!x && !y && stick && Math.hypot(stick.x, stick.y) > DEAD) {
        // Snap the thumb to eight directions, so walking along a street is easy.
        const angle = Math.round(Math.atan2(stick.y, stick.x) / (Math.PI / 4)) * (Math.PI / 4);
        return { x: Math.round(Math.cos(angle) * 1000) / 1000, y: Math.round(Math.sin(angle) * 1000) / 1000 };
      }
      if (x && y) { x *= Math.SQRT1_2; y *= Math.SQRT1_2; }
      return { x, y };
    },
    /** Whether that walk is a run: Shift held with the keys, or the thumb pushed nearly all the way out. */
    run() {
      return keyX() || keyY() ? shift : !!stick && stick.run;
    },
    /** Everything pressed since the last call: 'action', 'map', 'up', 'down', or a number key. */
    take() {
      const out = events;
      events = [];
      return out;
    },
    get touch() { return touch; },
    set live(value) { live = value; if (!value) { clear(); events = []; } },
    clear,
  };
}
