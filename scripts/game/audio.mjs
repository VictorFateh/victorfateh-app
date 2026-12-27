/**
 * audio.mjs
 *
 * Every sound is built from a few beeps and a little hiss at the moment it is
 * needed, so there are no files to download. Nothing plays until the first
 * tap or key press (see wake), and the mute switch is remembered.
 */

const MUTE_KEY = 'squad:mute';

/** Each sound is a short recipe: `tone(pitch, when, length, options)` and `hiss(when, length, options)`. */
const SOUNDS = {
  talk: (tone) => tone(500 + Math.random() * 90, 0, 0.03, { gain: 0.03 }),
  next: (tone) => tone(660, 0, 0.05, { gain: 0.06 }),
  pick: (tone) => { tone(880, 0, 0.07); tone(1320, 0.07, 0.14); },
  good: (tone) => { tone(660, 0, 0.09); tone(880, 0.09, 0.09); tone(1320, 0.18, 0.2); },
  bad: (tone) => { tone(220, 0, 0.16, { type: 'sawtooth' }); tone(165, 0.16, 0.3, { type: 'sawtooth' }); },
  alert: (tone) => { tone(988, 0, 0.08); tone(1480, 0.09, 0.22); },
  honk: (tone) => { tone(392, 0, 0.32, { type: 'sawtooth', gain: 0.1 }); tone(494, 0, 0.32, { type: 'sawtooth', gain: 0.1 }); },
  bonk: (tone, hiss) => { tone(180, 0, 0.2, { to: 60, type: 'triangle', gain: 0.3 }); hiss(0, 0.12, { pitch: 500 }); },
  bark: (tone) => { tone(430, 0, 0.07, { to: 260, type: 'sawtooth' }); tone(470, 0.11, 0.08, { to: 280, type: 'sawtooth' }); },
  bell: (tone) => { tone(1047, 0, 0.5, { type: 'sine', gain: 0.14 }); tone(831, 0.32, 0.8, { type: 'sine', gain: 0.14 }); },
  // Arriving somewhere: three soft notes that end on a question.
  arrive: (tone) => {
    tone(523, 0, 0.16, { type: 'sine', gain: 0.12 });
    tone(659, 0.12, 0.16, { type: 'sine', gain: 0.12 });
    tone(932, 0.24, 0.5, { type: 'sine', gain: 0.1 });
  },
  goal: (tone) => { tone(784, 0, 0.08, { type: 'triangle', gain: 0.14 }); tone(1175, 0.08, 0.22, { type: 'triangle', gain: 0.14 }); },
  win: (tone) => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.1, i === 3 ? 0.45 : 0.1)),
  pop: (tone) => tone(300, 0, 0.09, { to: 900 }),
  buzz: (tone) => { for (let i = 0; i < 9; i++) tone(118 + (i % 2) * 7, i * 0.11, 0.1, { type: 'sawtooth', gain: 0.09 }); },
  whoosh: (tone, hiss) => hiss(0, 0.3, { pitch: 2400, gain: 0.07 }),
  cheers: (tone, hiss) => {
    hiss(0, 0.05, { pitch: 5000, gain: 0.2 });
    tone(2093, 0.02, 0.35, { type: 'sine', gain: 0.08 });
    tone(2637, 0.04, 0.45, { type: 'sine', gain: 0.06 });
  },
  fanfare: (tone) => [523, 523, 523, 659, 784, 659, 784, 1047]
    .forEach((f, i) => tone(f, i * 0.13, i === 7 ? 0.7 : 0.12, { type: 'triangle', gain: 0.16 })),
};

export const SOUND_NAMES = Object.keys(SOUNDS);

/** Ode to Joy, more or less. */
const TUNE = [330, 330, 349, 392, 392, 349, 330, 294, 262, 262, 294, 330, 330, 294, 294];

export function createAudio() {
  let ctx = null, master = null, muted = false, woke = 0;
  try { muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) {}

  /**
   * Browsers only let sound start from inside a real press: a key going down,
   * a click, a finger lifting. The game calls this from every one of those.
   * Asking from anywhere else (a timer, the game loop) is ignored by Safari,
   * which is why this is not simply done the first time a sound is needed.
   */
  function wake() {
    if (muted) return;
    try {
      if (!ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        ctx = new Ctx();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
      }
      if (ctx.state !== 'running') {
        woke = performance.now();
        const waking = ctx.resume();
        if (waking && waking.catch) waking.catch(() => {});
      }
    } catch (e) {}
  }

  /**
   * Whether a sound asked for now would be heard now. A browser that is still
   * holding sound back (no press yet, or the phone just came back from another
   * app) queues whatever it is given and plays the lot at once later, so those
   * are dropped. The moment just after a press counts as awake: it is about to be.
   */
  const awake = () => !muted && !!ctx && (ctx.state === 'running' || performance.now() - woke < 600);

  function tone(pitch, when, length, { type = 'square', gain = 0.12, to = 0, out = master } = {}) {
    const osc = ctx.createOscillator(), amp = ctx.createGain();
    const start = ctx.currentTime + when;
    osc.type = type;
    osc.frequency.setValueAtTime(pitch, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(gain, start + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(amp).connect(out);
    osc.start(start);
    osc.stop(start + length + 0.02);
    return osc;
  }

  function hiss(when, length, { gain = 0.1, pitch = 1200 } = {}) {
    const size = Math.ceil(ctx.sampleRate * length);
    const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(), band = ctx.createBiquadFilter(), amp = ctx.createGain();
    const start = ctx.currentTime + when;
    src.buffer = buffer;
    band.type = 'bandpass';
    band.frequency.value = pitch;
    amp.gain.setValueAtTime(gain, start);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + length);
    src.connect(band).connect(amp).connect(master);
    src.start(start);
  }

  function play(name) {
    if (!SOUNDS[name] || !awake()) return;
    try { SOUNDS[name](tone, hiss); } catch (e) {}
  }

  /**
   * A recital nobody asked for: the right tune, most of the right notes, a
   * wobble on every one. Returns a function that cuts it short.
   */
  function recital(seconds) {
    if (!awake()) return () => {};
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(master);
    const beat = 0.34;
    try {
      for (let i = 0; i * beat < seconds; i++) {
        const sour = Math.random() < 0.5 ? 2 ** ((Math.random() - 0.5) * 1.7 / 12) : 1;
        const pitch = TUNE[i % TUNE.length] * 2 * sour;
        const slide = pitch * (Math.random() < 0.3 ? 1.07 : 1.004);
        const osc = tone(pitch, i * beat, beat * 0.96, { type: 'sawtooth', gain: 0.07, to: slide, out });
        const wobble = ctx.createOscillator(), depth = ctx.createGain();
        wobble.frequency.value = 5 + Math.random() * 9;
        depth.gain.value = 6 + Math.random() * 32;
        wobble.connect(depth).connect(osc.frequency);
        wobble.start(ctx.currentTime + i * beat);
        wobble.stop(ctx.currentTime + (i + 1) * beat);
      }
    } catch (e) {}
    return () => { try { out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04); } catch (e) {} };
  }

  function setMuted(value) {
    muted = value;
    try { value ? localStorage.setItem(MUTE_KEY, '1') : localStorage.removeItem(MUTE_KEY); } catch (e) {}
    if (master) master.gain.value = muted ? 0 : 0.5;
  }

  return {
    wake,
    play,
    recital,
    get muted() { return muted; },
    /** Flips the mute switch (always from a click, so it can wake the sound too). Answers whether it is now muted. */
    toggle() { setMuted(!muted); wake(); play('next'); return muted; },
  };
}
