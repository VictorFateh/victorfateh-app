/**
 * sprites.mjs
 *
 * Everything that moves: people, a dog, cars, things to pick up, and the
 * bubbles and arrows drawn over them. Nothing here is an image file. A person
 * is a description, and the same description paints both the small walking
 * figure here and the close-up in faces.mjs:
 *
 *   skin, hair, hairStyle   short | buzz | bald | receding | swept | wavy | mop | curlytop | curls | curly | bob | long | bun | back | quiff
 *   fade                    colour of the short sides under a curlytop
 *   beard, beardStyle       colour, and full | big | short | stubble | moustache  (short is trimmed close;
 *                           stubble: true adds a shadow under a moustache)
 *   glasses, glassesColor   round frames
 *   shirt, pattern, accent  stripes | plaid | apron | floral | knit | collar | open | quilt | hoodie | jersey | wrap
 *   sleeves, inked, watch   "short" bares the forearms; inked: true draws a sleeve down one of them, watch: true straps the other
 *   pants, shoes, skirt     skirt: true hangs the top over the legs
 *   build, height           slim | heavy, and a multiplier for the very tall
 *   hat, hatColor, shades   beret | cap | helmet; shades: "up" parks sunglasses in the hair
 *   hold                    can | glass | hammer | violin | loaf | tray | burrito | camera | box
 *
 * faces.mjs adds a few more that only a close-up can show.
 */

import { dot, shade, mix, stamp, outline, sheet, drawText, textWidth } from './pixels.mjs';

// ── People ───────────────────────────────────────────────────────────────────

// Hair, written out a row at a time. Twelve columns: the head's ten, and one
// spare each side. x is hair, l a highlight, d a shadow, f the faded sides.
// Each style has the view from the front, from the side (facing right) and
// from behind; `top` says how far above the head the first row starts.
const HAIR = {
  short: {
    top: -1,
    down: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xx......dx.', '.x........x.'],
    side: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxx..', '.xxxx.......', '.xxx........', '.xx.........'],
    back: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxd..'],
  },
  buzz: {
    top: 0,
    down: ['...xxxxxx...', '..xxxxxxxx..', '.x........x.'],
    side: ['...xxxxxx...', '..xxxxxxx...', '.xxx........', '.xx.........'],
    back: ['...xxxxxx...', '..xxxxxxxx..', '.xxxxxxxxxx.', '.xxxxxxxxxx.', '.xxxxxxxxxx.', '..xxxxxxxx..'],
  },
  bald: {
    top: 0,
    down: ['....l.......'],
    side: ['....l.......'],
    back: ['....l.......'],
  },
  receding: {
    top: -1,
    down: ['...xxxxxx...', '..xxlxxxxx..', '.xx..xx..dx.', '.x........x.', '.x........x.'],
    side: ['...xxxxx....', '..xxlxxxx...', '.xxxxxx.....', '.xxxx.......', '.xxx........', '.xx.........'],
    back: ['...xxxxxx...', '..xxlxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxd..'],
  },
  swept: {
    top: -2,
    down: ['....xxxxx...', '..xxlllxxxx.', '.xxlxxxxxdx.', '.xxxxxxxxdx.', '.xxx.....dx.', '.x........x.'],
    side: ['....xxxxxx..', '..xxxlllxxx.', '.xxxxxxxxxx.', '.xxxxxxxxx..', '.xxxx.......', '.xxx........', '.xx.........'],
    back: ['....xxxxx...', '..xxlllxxxx.', '.xxlxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxd..'],
  },
  wavy: {
    top: -2,
    down: ['...xxxxxx...', '..xlxxlxxx..', '.xxxxlxxxdx.', '.xxlxxxxxdx.', '.xx......dx.', '.x........x.'],
    side: ['...xxxxxxx..', '..xlxxlxxxx.', '.xxxxxlxxxx.', '.xxlxxxxxx..', '.xxxx.......', '.xxx........', '.xx.........'],
    back: ['...xxxxxx...', '..xlxxlxxx..', '.xxxxlxxxdx.', '.xxlxxxxxdx.', '.xxxxxlxxdx.', '.xxxxxxxxdx.', '.xxlxxxxxdx.', '..xxxxxxxd..'],
  },
  mop: {
    top: -3,
    down: ['...xx.xxx...', '..xlxxxlxx..', '.xxxxlxxxdx.', 'xxlxxxxxlxdx', 'xxxxdxxxxxdx', 'xxx......xdx', 'xx........xx', '.x........x.'],
    side: ['...xxxxxx...', '..xlxxxlxxx.', '.xxxxlxxxxxx', 'xxlxxxxxdxxx', 'xxxxdxxxxxx.', 'xxxxx.......', 'xxdx........', 'xxx.........', '.xx.........'],
    back: ['...xx.xxx...', '..xlxxxlxx..', '.xxxxlxxxdx.', 'xxlxxxxxlxdx', 'xxxxdxxxxxdx', 'xxlxxxxdxxdx', 'xxxxxlxxxxdx', 'xxxdxxxxxxdx', '.xxxxxxxxdx.', '..xxxxxxxx..'],
  },
  curlytop: {
    top: -4,
    down: ['....xxxx....', '..xxlxxlxx..', '.xxxxxlxxdx.', '.xlxxxxxxlx.', '.xxxdxxxxdx.', '.fxxxxxxxxf.', '.f........f.', '.f........f.'],
    side: ['....xxxxx...', '..xxlxxlxxx.', '.xxxxxlxxxxx', '.xlxxxxxdxx.', '.xxxdxxxxxx.', '.ffxx.......', '.fff........', '.ff.........'],
    back: ['....xxxx....', '..xxlxxlxx..', '.xxxxxlxxdx.', '.xlxxxxxxlx.', '.xxxdxxxxdx.', '.fxxxxxxxxf.', '.ffffffffff.', '.ffffffffff.', '.ffffffffff.', '..ffffffff..'],
  },
  // A curly top whose curls carry on down past the ears.
  curls: {
    top: -4,
    down: ['....xxxx....', '..xxlxxlxx..', '.xxxxxlxxdx.', 'xxlxxxxxxlxx', 'xxxxdxxxxdxx', 'xlxxxxxxxxdx', 'xx........xx', 'x..........x'],
    side: ['....xxxxx...', '..xxlxxlxxx.', '.xxxxxlxxxxx', 'xxlxxxxxdxx.', 'xxxxdxxxxxx.', 'xlxxxx......', 'xxdxx.......', 'xxlx........', '.xx.........'],
    back: ['....xxxx....', '..xxlxxlxx..', '.xxxxxlxxdx.', 'xxlxxxxxxlxx', 'xxxxdxxxxdxx', 'xlxxxxlxxxdx', 'xxxdxxxxxlxx', 'xxlxxxxdxxxx', '.xxxxlxxxxx.', '..xxxxxxxx..'],
  },
  curly: {
    top: -2,
    down: ['...xxxxxx...', '.xxlxxxxlxx.', 'xxxxxdxxxxdx', 'xxlxxxxxxldx', 'xxx......xdx', 'xx........xx', 'xx........xx', 'xxx......xxx', '.xx......xx.'],
    side: ['...xxxxxx...', '.xxlxxxxxxx.', 'xxxxxdxxxxx.', 'xxlxxxxxxx..', 'xxxxx.......', 'xxdx........', 'xxxx........', 'xxxxx.......', '.xxx........'],
    back: ['...xxxxxx...', '.xxlxxxxlxx.', 'xxxxxdxxxxdx', 'xxlxxxxxxldx', 'xxxxdxxxxxdx', 'xxxxxxlxxxdx', 'xxlxxxxxdxdx', 'xxxxxdxxxxdx', 'xxxlxxxxxxdx', '.xxxxxxxxxx.'],
  },
  bob: {
    top: -1,
    down: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxx....xdx.', '.xx......dx.', '.xx......dx.', '.xx......dx.', '.xxx....xxx.'],
    side: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxx..', '.xxxxx......', '.xxxx.......', '.xxxx.......', '.xxxx.......', '.xxxxx......'],
    back: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxxx.'],
  },
  long: {
    top: -1,
    down: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxx....xdx.', '.xx......dx.', '.xx......dx.', '.xx......dx.', '.xx......dx.', '.xx......dx.', '.xx......dx.', '.xx......dx.', '.x........x.'],
    side: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxx..', '.xxxxx......', '.xxxx.......', '.xxxx.......', '.xxxx.......', '.xxxx.......', '.xxxx.......', '.xxxx.......', '.xxx........', '.xx.........'],
    back: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxlxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxlxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxx..'],
  },
  bun: {
    top: -3,
    down: ['....xxxx....', '....xlxx....', '...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.x........x.'],
    side: ['.xxx........', 'xxlxxxxxx...', '.xxxxxxxxx..', '.xxxxxxxxx..', '.xxxx.......', '.xxx........'],
    back: ['....xxxx....', '....xlxx....', '...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxd..'],
  },
  back: {
    top: -1,
    down: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.x........x.'],
    side: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxx..', 'xxxxx.......', 'xxxx........', '.x..........'],
    back: ['...xxxxxx...', '..xlxxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxlxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxd..', '....xxxx....', '....xlxx....'],
  },
  quiff: {
    top: -3,
    down: ['....xxxx....', '...xlxxxx...', '...xxxxxx...', '..xxxxxxxx..', '.xxxxxxxxdx.', '.x........x.'],
    side: ['.....xxxxx..', '...xxxlxxxx.', '..xxxxxxxx..', '.xxxxxxxxx..', '.xxxx.......', '.xxx........'],
    back: ['....xxxx....', '...xlxxxx...', '...xxxxxx...', '..xxxxxxxx..', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '.xxxxxxxxdx.', '..xxxxxxxd..'],
  },
};

// Beards the same way, from the fourth row of the head down. b is beard, m the mouth showing through it.
const BEARD = {
  full: {
    down: ['.b........b.', '.b........b.', '.bbbbbbbbbb.', '..bbbmmbbb..', '...bbbbbb...'],
    side: ['....b.......', '....bb......', '.....bbbbbb.', '.....bbbbbb.', '......bbbb..'],
  },
  big: {
    down: ['.b........b.', '.bb......bb.', '.bbbbbbbbbb.', '.bbbbmmbbbb.', '..bbbbbbbb..', '...bbbbbb...', '....bbbb....'],
    side: ['....b.......', '....bbb.....', '.....bbbbbb.', '.....bbbbbbb', '.....bbbbbb.', '......bbbbb.', '.......bbb..'],
  },
  short: {
    down: ['............', '.b........b.', '.bbbbbbbbbb.', '..bbbmmbbb..'],
    side: ['............', '....b.......', '.....bbbbbb.', '.....bbbbb..'],
  },
  stubble: {
    down: ['............', '.b........b.', '.bbbbbbbbbb.', '..bbb..bbb..', '...bbbbbb...'],
    side: ['............', '....b.......', '.....bbbbbb.', '.....bbbbb..', '......bbbb..'],
  },
  moustache: {
    down: ['............', '............', '...bbbbbb...', '..bb....bb..'],
    side: ['............', '............', '........bbb.', '..........b.'],
  },
};

/** The hair styles drawn here. A test keeps them in step with the ones a world may ask for. */
export const HAIR_STYLES = Object.keys(HAIR);

// Thin frames, one row deep: a rim either side of each eye and a bridge between, level with the top
// of the eyes. The rest of the face still shows around them.
const SPECS = {
  down: ['............', '...g.gg.g...'],
  side: ['............', '....gggg.g..'],
};

const HEAD = ['..ssssss..', '.ssssssss.', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', 'ssssssssss', '.ssssssss.', '..ssssss..'];

const legsOf = tall => Math.max(3, Math.round(4 * tall + (tall - 1) * 5));
const torsoOf = tall => Math.max(5, Math.round(6 * tall));

function drawHeld(g, what, x, y) {
  if (what === 'can') {
    dot(g, '#ececf1', x, y - 3, 2, 4);
    dot(g, '#1f4fa8', x, y - 2, 2, 1);
    dot(g, '#c9ccd4', x, y - 4, 2, 1);
  } else if (what === 'glass') {
    dot(g, '#7b1e3a', x - 1, y - 4, 3, 2);
    dot(g, '#e8e8f0', x - 1, y - 5, 3, 1);
    dot(g, '#e8e8f0', x, y - 2, 1, 2);
  } else if (what === 'hammer') {
    dot(g, '#8b5a2b', x, y - 4, 1, 5);
    dot(g, '#9aa0a8', x - 1, y - 6, 3, 2);
  } else if (what === 'violin') {
    dot(g, '#8b4a22', x - 1, y - 3, 3, 4);
    dot(g, '#b56a34', x - 1, y - 3, 1, 4);
    dot(g, '#3a2414', x, y - 7, 1, 4);
  } else if (what === 'loaf') {
    for (let i = 0; i < 6; i++) dot(g, i % 2 ? '#c8924a' : '#dfb06a', x - 1 + i, y - 1 - i, 2, 2);
  } else if (what === 'tray') {
    dot(g, '#c9ccd4', x - 2, y - 3, 6, 1);
    dot(g, '#ececf1', x, y - 5, 2, 2);
  } else if (what === 'burrito') {
    dot(g, '#e6d3a4', x - 1, y - 5, 3, 5);
    dot(g, '#c9ccd4', x - 1, y - 2, 3, 2);
    dot(g, '#7a9a4a', x, y - 6, 1, 1);
  } else if (what === 'camera') {
    dot(g, '#22232b', x - 2, y - 5, 5, 4);
    dot(g, '#8fb0d0', x - 1, y - 4, 2, 2);
    dot(g, '#22232b', x, y - 6, 2, 1);
  } else if (what === 'box') {
    dot(g, '#b8442f', x - 2, y - 4, 6, 4);
    dot(g, '#e8cf9f', x - 2, y - 3, 6, 1);
    dot(g, '#8a2f20', x - 2, y - 1, 6, 1);
  }
}

function pattern(g, L, x, y, w, h, shirt) {
  const accent = L.accent, kind = L.pattern, mid = x + w / 2;
  if (kind === 'stripes') {
    for (let j = 1; j < h; j += 2) dot(g, accent || '#1f2a44', x, y + j, w, 1);
  } else if (kind === 'plaid') {
    const line = accent || shade(shirt, 0.62);
    for (let j = 2; j < h; j += 3) dot(g, line, x, y + j, w, 1);
    for (let i = 1; i < w; i += 3) dot(g, line, x + i, y, 1, h);
  } else if (kind === 'apron') {
    dot(g, accent || '#f1ede2', x + 1, y + 1, w - 2, h - 1);
    dot(g, shade(accent || '#f1ede2', 0.8), x + 1, y + h - 1, w - 2, 1);
  } else if (kind === 'floral') {
    for (let j = 0; j < h; j++) for (let i = (j % 2) * 2; i < w; i += 3) dot(g, accent || shade(shirt, 1.5), x + i, y + j);
    dot(g, L.collar || '#17171d', mid - 1, y, 2, 2);
  } else if (kind === 'knit') {
    for (let j = 1; j < h; j += 2) for (let i = j % 4 === 1 ? 0 : 1; i < w; i += 2) dot(g, shade(shirt, 0.9), x + i, y + j);
    dot(g, accent || shade(shirt, 0.8), mid - 2, y, 4, 1);
  } else if (kind === 'collar') {
    dot(g, accent || '#f4f1e8', mid - 2, y, 4, 1);
    dot(g, accent || '#f4f1e8', mid - 2, y + 1, 1, 1);
    dot(g, accent || '#f4f1e8', mid + 1, y + 1, 1, 1);
  } else if (kind === 'open') {
    dot(g, accent || '#55565f', mid - 1, y, 2, h);
    dot(g, shade(shirt, 0.7), mid - 2, y, 1, h);
    dot(g, shade(shirt, 0.7), mid + 1, y, 1, h);
  } else if (kind === 'quilt') {
    for (let j = 2; j < h; j += 2) dot(g, shade(shirt, 1.45), x, y + j, w, 1);
    dot(g, shade(shirt, 0.6), mid - 1, y, 1, h);
  } else if (kind === 'hoodie') {
    dot(g, shade(shirt, 1.3), x, y, w, 1);
    dot(g, accent || '#e9e6dc', mid - 2, y + 1, 1, 2);
    dot(g, accent || '#e9e6dc', mid + 1, y + 1, 1, 2);
    dot(g, shade(shirt, 0.7), x + 1, y + h - 3, w - 2, 1);
  } else if (kind === 'jersey') {
    dot(g, accent || '#1c4a34', mid - 2, y, 4, 1);
    dot(g, accent || '#1c4a34', x + w - 2, y + 2, 1, 1);
  } else if (kind === 'wrap') {
    dot(g, L.skin || '#e2b48c', mid - 1, y, 2, 2);
  }
}

// What only makes sense from the front.
const FRONT_ONLY = new Set(['collar', 'open', 'apron', 'hoodie', 'floral', 'knit', 'jersey', 'wrap']);

/** Paints one figure onto a small sheet of its own. (cx, fy) is where the feet meet the ground. */
function paintPerson(g, L, cx, fy, dir, step) {
  const skin = L.skin || '#e2b48c', shirt = L.shirt || '#5b6ee1', pants = L.pants || '#3a3f55';
  const hair = L.hair || '#3a2a1c', shoe = L.shoes || '#1f2029';
  const tall = L.height || 1, legH = legsOf(tall), torsoH = torsoOf(tall);
  const heavy = L.build === 'heavy', slim = L.build === 'slim';
  const side = dir === 'left' || dir === 'right', flip = dir === 'left', f = flip ? -1 : 1;
  const bob = step ? 1 : 0;
  const hipY = fy - legH - bob, ty = hipY - torsoH;
  const bw = heavy ? 8 : 6, arm = slim ? 1 : 2;
  const skinDark = shade(skin, 0.84), sleeve = shade(shirt, 0.86);
  const bareFrom = L.sleeves === 'short' ? 2 : torsoH;      // rows of sleeve before the arm is bare
  const armH = torsoH - 1;
  const swing = step === 1 ? 1 : step === 2 ? -1 : 0;

  // Legs.
  const legW = heavy ? 3 : 2;
  const leg = (x, lifted, color) => {
    const bottom = fy - (lifted ? 1 : 0);
    dot(g, color, x, hipY, legW, Math.max(1, bottom - hipY - 1));
    dot(g, shoe, x, bottom - 1, legW, 1);
    if (side) dot(g, shoe, flip ? x - 1 : x + legW, bottom - 1, 1, 1);
  };
  if (side) {
    leg(cx - 1 - swing * f, step === 2, shade(pants, 0.78));
    leg(cx - 1 + swing * f, step === 1, pants);
  } else {
    leg(cx - (heavy ? 4 : 3), step === 1, pants);
    leg(cx + 1, step === 2, pants);
    dot(g, shade(pants, 0.78), cx + legW, hipY, 1, Math.max(1, fy - hipY - 2));
  }

  // Body and arms.
  if (side) {
    const w = heavy ? 7 : 5, x = cx - (heavy ? 3 : 2) - (flip && heavy ? 1 : 0);
    dot(g, shirt, x, ty, w, torsoH);
    if (heavy) dot(g, shirt, flip ? x - 1 : x + w, ty + 2, 1, torsoH - 3);
    dot(g, shade(shirt, 0.76), x, ty + torsoH - 1, w, 1);
    if (!FRONT_ONLY.has(L.pattern)) pattern(g, L, x, ty, w, torsoH, shirt);
    if (L.skirt) dot(g, shirt, x, hipY, w, Math.max(1, legH - 2));
    const ax = cx - 1;
    for (let j = 0; j < armH; j++) dot(g, j < bareFrom ? sleeve : skin, ax + (j > 2 ? swing * f : 0), ty + 1 + j, 2, 1);
    dot(g, skin, ax + swing * f, ty + armH, 2, 1);
  } else {
    const tx = cx - bw / 2;
    dot(g, shirt, tx, ty, bw, torsoH);
    if (heavy) dot(g, shirt, tx - 1, ty + 2, bw + 2, torsoH - 3);
    dot(g, shade(shirt, 0.82), tx + bw - 1, ty + 1, 1, torsoH - 1);
    dot(g, shade(shirt, 0.76), tx, ty + torsoH - 1, bw, 1);
    if (dir === 'down' || !FRONT_ONLY.has(L.pattern)) pattern(g, L, tx, ty, bw, torsoH, shirt);
    if (L.skirt) dot(g, shirt, tx - 1, hipY, bw + 2, Math.max(1, legH - 2));
    const out = heavy ? 1 : 0;
    [[tx - arm - out, step === 1, true], [tx + bw + out, step === 2, false]].forEach(([ax, forward, left]) => {
      const drop = forward ? 1 : 0;
      for (let j = 0; j < armH; j++) {
        const bare = j >= bareFrom;
        dot(g, bare ? (left ? skin : skinDark) : (left ? sleeve : shade(shirt, 0.74)), ax, ty + 1 + j + drop, arm, 1);
        if (bare && L.inked && left === (dir === 'down') && j % 2 === 0) dot(g, '#3a4658', ax, ty + 1 + j + drop, arm, 1);
        if (bare && L.watch && left !== (dir === 'down') && j === armH - 1) dot(g, '#22232b', ax, ty + 1 + j + drop, arm, 1);
      }
      dot(g, left ? skin : skinDark, ax, ty + armH + drop, arm, 1);
    });
  }

  // Head.
  const hx = cx - 5, hy = ty - 8;
  stamp(g, HEAD, hx, hy, { s: skin });
  if (dir !== 'up') {
    dot(g, skinDark, hx + 2, hy + 8, 6, 1);
    if (!side) dot(g, skinDark, hx + 9, hy + 3, 1, 4);
  }
  const eye = '#1b1a24';
  if (dir === 'down') {
    dot(g, eye, hx + 3, hy + 3, 1, 2);
    dot(g, eye, hx + 6, hy + 3, 1, 2);
    if (!L.beard) dot(g, shade(skin, 0.7), hx + 4, hy + 6, 2, 1);
  } else if (side) {
    dot(g, eye, flip ? hx + 2 : hx + 7, hy + 3, 1, 2);
    dot(g, skin, flip ? hx - 1 : hx + 10, hy + 4, 1, 2);                // nose
    dot(g, skinDark, flip ? hx + 6 : hx + 3, hy + 4, 1, 2);             // ear
    if (!L.beard) dot(g, shade(skin, 0.7), flip ? hx + 1 : hx + 7, hy + 6, 2, 1);
  }

  const view = dir === 'up' ? 'back' : side ? 'side' : 'down';
  if (L.beard && dir !== 'up') {
    const cut = BEARD[L.beardStyle] || BEARD.full;
    const ink = L.beardStyle === 'stubble' ? mix(skin, L.beard, 0.42) : L.beardStyle === 'short' ? mix(skin, L.beard, 0.8) : L.beard;
    stamp(g, cut[view], hx - 1, hy + 4, { b: ink, m: shade(L.beard, 0.55) }, flip);
    if (L.stubble && L.beardStyle === 'moustache') {
      stamp(g, BEARD.stubble[view].slice(3), hx - 1, hy + 7, { b: mix(skin, L.beard, 0.3) }, flip);
    }
  }

  const style = HAIR[L.hairStyle] || HAIR.short;
  if (L.hat !== 'helmet') {
    stamp(g, style[view], hx - 1, hy + style.top, {
      x: hair, l: shade(hair, 1.45), d: shade(hair, 0.7), f: L.fade || mix(hair, skin, 0.35),
    }, flip);
  }

  if (L.glasses && dir !== 'up') {
    // A shade off the eyes, or frames and eyes run together into a visor.
    stamp(g, SPECS[view], hx - 1, hy + 2, { g: mix(L.glassesColor || '#2a2320', skin, 0.38) }, flip);
  }
  if (L.shades === 'up' && dir !== 'up') {
    dot(g, '#17171d', side ? (flip ? hx + 1 : hx + 4) : hx + 2, hy, side ? 5 : 6, 1);
    if (!side) dot(g, hair, hx + 4, hy, 2, 1);
  }

  if (L.hat === 'beret') {
    const c = L.hatColor || '#b3263a';
    dot(g, c, hx - 1, hy - 2, 11, 2);
    dot(g, c, hx + 1, hy - 3, 7, 1);
    dot(g, shade(c, 1.3), hx + 1, hy - 3, 3, 1);
    dot(g, shade(c, 0.6), hx + 4, hy - 4, 1, 1);
  } else if (L.hat === 'cap') {
    const c = L.hatColor || '#2b4b8f';
    dot(g, c, hx + 1, hy - 2, 8, 1);
    dot(g, c, hx, hy - 1, 10, 3);
    dot(g, shade(c, 1.25), hx + 1, hy - 2, 4, 1);
    if (dir === 'down') dot(g, shade(c, 0.7), hx, hy + 2, 10, 1);
    else if (side) dot(g, shade(c, 0.7), flip ? hx - 3 : hx + 7, hy + 1, 6, 1);
  } else if (L.hat === 'helmet') {
    const c = L.hatColor || '#17171d';
    dot(g, c, hx - 1, hy - 2, 12, 9);
    dot(g, c, hx, hy - 3, 10, 1);
    dot(g, '#8a8a94', hx + 1, hy + 6, 8, 1);
    dot(g, '#3a3a46', hx + 1, hy - 2, 3, 1);
  }

  if (L.hold && dir !== 'up') {
    const handX = side ? (flip ? cx - 3 : cx + 2) : cx + bw / 2 + (heavy ? 1 : 0) + arm - 1;
    drawHeld(g, L.hold, handX, ty + armH);
  }
}

const CX = 15, FY = 62, SHEET_W = 30, SHEET_H = 66;
const drawn = new WeakMap();
const NOBODY = {};

/** The finished, outlined figure for a look, a direction and a point in the stride. Each is drawn once. */
function figure(look, dir, step) {
  const L = look || NOBODY;
  let mine = drawn.get(L);
  if (!mine) drawn.set(L, mine = new Map());
  const key = `${dir}${step}`;
  if (!mine.has(key)) {
    const canvas = sheet(SHEET_W, SHEET_H);
    paintPerson(canvas.getContext('2d'), L, CX, FY, dir, step);
    mine.set(key, outline(canvas));
  }
  return mine.get(key);
}

/**
 * One person. (x, y) is where their feet meet the ground. `step` is 0 when
 * standing, 1 or 2 mid-stride. `bust` draws head and shoulders only, for
 * someone leaning out of a window.
 */
export function drawPerson(ctx, look, x, y, dir = 'down', step = 0, opt = {}) {
  const cx = Math.round(x), fy = Math.round(y);
  const before = ctx.globalAlpha;
  if (opt.alpha != null) ctx.globalAlpha = before * opt.alpha;
  if (opt.bust) {
    const tall = (look || NOBODY).height || 1;
    const chest = FY - legsOf(tall) - torsoOf(tall) + 2;
    ctx.drawImage(figure(look, 'down', 0), 0, 0, SHEET_W, chest, cx - CX, fy - chest, SHEET_W, chest);
  } else {
    ctx.fillStyle = 'rgba(6,8,18,0.3)';
    ctx.fillRect(cx - 5, fy - 1, 10, 2);
    ctx.fillRect(cx - 4, fy + 1, 8, 1);
    ctx.fillRect(cx - 4, fy - 2, 8, 1);
    ctx.drawImage(figure(look, dir, step), cx - CX, fy - FY);
  }
  ctx.globalAlpha = before;
}

/** How far above the feet someone's head ends, for placing bubbles. */
export function personHeight(look) {
  const tall = look?.height || 1;
  const hair = HAIR[look?.hairStyle] || HAIR.short;
  return legsOf(tall) + torsoOf(tall) + 8 - Math.min(0, hair.top) + (look?.hat ? 2 : 0);
}

// ── Animals, vehicles, things ────────────────────────────────────────────────

const dogs = new Map();

/**
 * A big curly dog, seen from the side: long legs, a long neck, a topknot,
 * ears that hang, a pompom on the tail and a collar. Everything is measured
 * forwards from the middle of the dog, so it faces either way.
 */
function paintDog(g, coat, f, hop, stride, wag, tongue, collar) {
  const light = shade(coat, 1.1), dark = shade(coat, 0.84), deep = shade(coat, 0.68);
  const cx = 14, fy = 28, by = fy - 11 - hop;
  const put = (color, dx, y, w = 1, h = 1) => dot(g, color, f > 0 ? cx + dx : cx - dx - w, y, w, h);
  // Legs: the far pair in shadow, a puff at each paw.
  put(dark, -4 + stride, by + 5, 2, 6);
  put(dark, 2 - stride, by + 5, 2, 6);
  put(coat, -6 - stride, by + 5, 2, 6);
  put(coat, 4 + stride, by + 5, 2, 6);
  put(light, -6 - stride, by + 9, 3, 2);
  put(light, 4 + stride, by + 9, 3, 2);
  // Body and chest, all curls.
  put(coat, -6, by, 12, 5);
  put(coat, -5, by - 1, 10, 1);
  put(coat, 5, by + 1, 2, 4);
  put(dark, -6, by + 4, 11, 1);
  for (let i = 0; i < 6; i++) {
    put(light, -5 + i * 2, by - 1 + (i % 2));
    put(dark, -4 + i * 2, by + 2 + (i % 2));
  }
  // Tail: a stalk with a pompom on the end, never still.
  put(coat, -7, by - 3 + wag, 1, 4);
  put(coat, -9, by - 6 + wag, 3, 3);
  put(light, -9, by - 6 + wag, 2, 1);
  put(dark, -7, by - 4 + wag);
  // Neck and collar.
  put(coat, 3, by - 4, 3, 5);
  put(dark, 3, by - 3);
  put(collar, 3, by - 1, 3, 1);
  put('#e2c66a', 5, by - 1);
  // Head: a topknot, a long muzzle, a dark nose, and an ear that hangs past the jaw.
  put(coat, 2, by - 9, 6, 5);
  put(light, 2, by - 11, 5, 2);
  put(coat, 3, by - 12, 3, 1);
  put(coat, 8, by - 7, 3, 3);
  put(light, 8, by - 7, 2, 1);
  put('#3b2a2c', 10, by - 7, 1, 2);
  put('#1b1b22', 6, by - 8);
  put(dark, 1, by - 8, 3, 6);
  put(deep, 1, by - 3, 3, 1);
  put(light, 2, by - 7);
  put(deep, 2, by - 5);
  if (tongue) put('#e8748a', 8, by - 4, 1, 2);
}

export function drawDog(ctx, look, x, y, dir, t, mood) {
  const coat = look?.coat || '#d9a95b', collar = look?.collar || '#b3263a';
  const f = dir === 'left' ? -1 : 1;
  const running = mood === 'run';
  const hop = running ? Math.round(Math.abs(Math.sin(t * 16)) * 3) : mood === 'hyper' ? Math.round(Math.abs(Math.sin(t * 10)) * 2) : 0;
  const stride = running ? Math.round(Math.sin(t * 32)) : 0;
  const wag = Math.round(Math.sin(t * 24) * 1.4);
  const tongue = Math.sin(t * 9) > -0.4 ? 1 : 0;
  const key = `${coat}|${collar}|${f}|${hop}|${stride}|${wag}|${tongue}`;
  if (!dogs.has(key)) {
    const canvas = sheet(28, 32);
    paintDog(canvas.getContext('2d'), coat, f, hop, stride, wag, tongue, collar);
    dogs.set(key, outline(canvas));
  }
  const cx = Math.round(x), fy = Math.round(y);
  ctx.fillStyle = 'rgba(6,8,18,0.3)';
  ctx.fillRect(cx - 7, fy - 1, 14, 2);
  ctx.fillRect(cx - 6, fy + 1, 12, 1);
  ctx.drawImage(dogs.get(key), cx - 14, fy - 28);
}

const CAR_COLORS = ['#b8443c', '#3d66b0', '#d6d8de', '#2b2c34', '#4a8a62', '#c9983f', '#6f5797', '#7e838e', '#2f5d57'];

export function carColor(n) {
  return CAR_COLORS[Math.floor(n * CAR_COLORS.length) % CAR_COLORS.length];
}

/** Top-down car, 12×22, pointing along `angle` (0 = up the screen). */
export function drawCar(ctx, x, y, angle, color, roof) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.rotate(angle);
  dot(ctx, 'rgba(6,8,18,0.32)', -5, -9, 13, 23);
  dot(ctx, '#111118', -7, -8, 2, 5);
  dot(ctx, '#111118', 5, -8, 2, 5);
  dot(ctx, '#111118', -7, 4, 2, 5);
  dot(ctx, '#111118', 5, 4, 2, 5);
  dot(ctx, shade(color, 0.55), -6, -10, 12, 21);
  dot(ctx, shade(color, 0.55), -5, -11, 10, 23);
  dot(ctx, color, -5, -10, 10, 21);
  dot(ctx, shade(color, 1.22), -5, -10, 2, 20);
  dot(ctx, shade(color, 0.78), 3, -9, 2, 19);
  dot(ctx, shade(color, 0.8), -5, 7, 10, 4);
  dot(ctx, '#26324a', -4, -6, 8, 4);
  dot(ctx, '#8fb4d6', -4, -6, 3, 1);
  dot(ctx, '#4a6388', -3, -5, 5, 1);
  dot(ctx, '#1e2638', -4, 5, 8, 2);
  dot(ctx, shade(color, 1.1), -4, -2, 8, 7);
  dot(ctx, shade(color, 1.3), -4, -2, 3, 1);
  dot(ctx, '#fff3c4', -5, -11, 2, 1);
  dot(ctx, '#fff3c4', 3, -11, 2, 1);
  dot(ctx, '#ff5145', -5, 11, 2, 1);
  dot(ctx, '#ff5145', 3, 11, 2, 1);
  if (roof === 'boat') {
    dot(ctx, '#d99a2f', -2, -8, 4, 17);
    dot(ctx, '#d99a2f', -1, -10, 2, 21);
    dot(ctx, '#f0c15a', -2, -8, 1, 17);
    dot(ctx, '#3a2f1a', -1, -1, 2, 4);
  } else if (roof === 'rack') {
    dot(ctx, '#1d1d25', -5, -3, 10, 1);
    dot(ctx, '#1d1d25', -5, 3, 10, 1);
    dot(ctx, '#63c9bc', -3, -2, 1, 5);
    dot(ctx, '#e2574c', 2, -2, 1, 5);
  }
  ctx.restore();
}

const INK = '#10101a';

export function drawItem(ctx, kind, x, y, t, lit = false) {
  const cx = Math.round(x), by = Math.round(y - 3 + Math.sin(t * 4 + x) * 1.5);
  dot(ctx, 'rgba(6,8,18,0.3)', cx - 3, Math.round(y) - 1, 6, 2);
  if (kind === 'beacon') {
    // A stone bowl of firewood that stays put: cold until somebody lights it.
    const fy = Math.round(y);
    dot(ctx, INK, cx - 4, fy - 6, 9, 7);
    dot(ctx, '#8d8f98', cx - 3, fy - 5, 7, 5);
    dot(ctx, '#b4b6be', cx - 3, fy - 5, 7, 1);
    dot(ctx, '#6c6e78', cx - 2, fy - 1, 5, 1);
    dot(ctx, '#6b4a2f', cx - 2, fy - 7, 5, 2);
    dot(ctx, '#8a6238', cx - 1, fy - 8, 3, 1);
    if (!lit) return;
    const flick = Math.round(Math.sin(t * 11 + x) * 1.2);
    dot(ctx, '#e2572c', cx - 2, fy - 11, 5, 4);
    dot(ctx, '#e2572c', cx - 1, fy - 13 + flick, 3, 3);
    dot(ctx, '#f6a13a', cx - 1, fy - 10, 3, 3);
    dot(ctx, '#f6a13a', cx, fy - 12 + flick, 1, 2);
    dot(ctx, '#ffe08a', cx, fy - 9, 1, 2);
    return;
  }
  if (kind === 'lime') {
    dot(ctx, INK, cx - 3, by - 7, 7, 7);
    dot(ctx, '#6fae3a', cx - 2, by - 6, 5, 5);
    dot(ctx, '#9ad05a', cx - 2, by - 6, 2, 2);
    dot(ctx, '#4d8427', cx + 1, by - 3, 2, 2);
  } else if (kind === 'can') {
    dot(ctx, INK, cx - 3, by - 9, 7, 10);
    dot(ctx, '#ececf1', cx - 2, by - 7, 5, 7);
    dot(ctx, '#c9ccd4', cx - 2, by - 8, 5, 1);
    dot(ctx, '#ffffff', cx - 2, by - 7, 1, 7);
    dot(ctx, '#1f4fa8', cx - 2, by - 5, 5, 2);
    dot(ctx, '#d9534f', cx, by - 5, 1, 2);
    dot(ctx, '#a9adb8', cx + 2, by - 7, 1, 7);
  } else if (kind === 'bottle') {
    dot(ctx, INK, cx - 2, by - 8, 5, 9);
    dot(ctx, INK, cx - 1, by - 11, 3, 3);
    dot(ctx, '#2f5d3a', cx - 1, by - 7, 3, 7);
    dot(ctx, '#3f7a4c', cx - 1, by - 7, 1, 7);
    dot(ctx, '#2f5d3a', cx, by - 10, 1, 3);
    dot(ctx, '#efe7d2', cx - 1, by - 5, 3, 3);
    dot(ctx, '#7b1e3a', cx, by - 4, 1, 1);
  } else if (kind === 'piece') {
    const c = '#d9534f';
    dot(ctx, INK, cx - 2, by - 9, 5, 4);
    dot(ctx, INK, cx - 4, by - 7, 9, 8);
    dot(ctx, c, cx - 1, by - 8, 3, 2);
    dot(ctx, c, cx - 3, by - 6, 7, 2);
    dot(ctx, c, cx - 2, by - 4, 5, 2);
    dot(ctx, c, cx - 3, by - 2, 2, 2);
    dot(ctx, c, cx + 2, by - 2, 2, 2);
    dot(ctx, shade(c, 1.35), cx - 1, by - 8, 1, 1);
    dot(ctx, shade(c, 1.35), cx - 3, by - 6, 2, 1);
  } else {
    dot(ctx, INK, cx - 3, by - 7, 7, 7);
    dot(ctx, '#f7dc6f', cx - 1, by - 6, 3, 5);
    dot(ctx, '#f7dc6f', cx - 2, by - 5, 5, 3);
  }
  if (Math.sin(t * 5 + x * 0.7) > 0.72) {
    dot(ctx, '#ffffff', cx + 3, by - 10, 1, 3);
    dot(ctx, '#ffffff', cx + 2, by - 9, 3, 1);
  }
}

export function drawProp(ctx, kind, x, y) {
  const cx = Math.round(x), fy = Math.round(y);
  if (kind === 'sign') {
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 3, fy - 1, 7, 2);
    dot(ctx, INK, cx - 7, fy - 16, 14, 10);
    dot(ctx, '#4d3a2c', cx - 1, fy - 9, 2, 9);
    dot(ctx, '#a07a4c', cx - 6, fy - 15, 12, 8);
    dot(ctx, '#b89260', cx - 6, fy - 15, 12, 1);
    dot(ctx, '#7a5a36', cx - 6, fy - 8, 12, 1);
    dot(ctx, '#4d3a2c', cx - 4, fy - 13, 8, 1);
    dot(ctx, '#4d3a2c', cx - 4, fy - 11, 6, 1);
  } else if (kind === 'table') {
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 8, fy - 1, 16, 3);
    dot(ctx, INK, cx - 9, fy - 11, 18, 8);
    dot(ctx, '#4d3a2c', cx - 7, fy - 5, 2, 5);
    dot(ctx, '#4d3a2c', cx + 5, fy - 5, 2, 5);
    dot(ctx, '#e9e4d6', cx - 8, fy - 10, 16, 6);
    dot(ctx, '#c9c3b2', cx - 8, fy - 5, 16, 1);
    dot(ctx, '#ffffff', cx - 5, fy - 9, 3, 2);
    dot(ctx, '#ffffff', cx + 2, fy - 9, 3, 2);
    dot(ctx, '#7b1e3a', cx - 1, fy - 9, 1, 2);
    dot(ctx, '#ffd88c', cx + 6, fy - 9, 1, 1);
  } else if (kind === 'lumber') {
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 7, fy - 1, 14, 2);
    dot(ctx, INK, cx - 9, fy - 14, 18, 8);
    dot(ctx, '#6a4f34', cx - 6, fy - 7, 1, 7);
    dot(ctx, '#6a4f34', cx + 5, fy - 7, 1, 7);
    dot(ctx, '#c9a874', cx - 8, fy - 9, 16, 2);
    dot(ctx, '#b89460', cx - 8, fy - 11, 14, 2);
    dot(ctx, '#d6b888', cx - 6, fy - 13, 13, 2);
    dot(ctx, '#8a6a42', cx - 8, fy - 9, 1, 2);
  } else if (kind === 'bench') {
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 7, fy - 1, 14, 2);
    dot(ctx, INK, cx - 8, fy - 11, 16, 8);
    dot(ctx, '#2e2f38', cx - 6, fy - 4, 1, 4);
    dot(ctx, '#2e2f38', cx + 5, fy - 4, 1, 4);
    dot(ctx, '#7a5a36', cx - 7, fy - 6, 14, 2);
    dot(ctx, '#7a5a36', cx - 7, fy - 10, 14, 2);
    dot(ctx, '#96724a', cx - 7, fy - 10, 14, 1);
  } else if (kind === 'swing') {
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 9, fy - 1, 18, 2);
    dot(ctx, INK, cx - 10, fy - 20, 20, 3);
    dot(ctx, INK, cx - 10, fy - 19, 3, 19);
    dot(ctx, INK, cx + 7, fy - 19, 3, 19);
    dot(ctx, '#c2453a', cx - 9, fy - 19, 18, 1);
    dot(ctx, '#8f2f28', cx - 9, fy - 18, 18, 1);
    dot(ctx, '#c2453a', cx - 9, fy - 18, 1, 18);
    dot(ctx, '#8f2f28', cx + 8, fy - 18, 1, 18);
    for (const sx of [cx - 5, cx + 2]) {
      dot(ctx, '#9aa0ae', sx, fy - 17, 1, 11);
      dot(ctx, '#9aa0ae', sx + 3, fy - 17, 1, 11);
      dot(ctx, INK, sx - 1, fy - 7, 6, 3);
      dot(ctx, '#2f6fb0', sx, fy - 6, 4, 1);
    }
  } else if (kind === 'slide') {
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 9, fy - 1, 19, 2);
    dot(ctx, INK, cx - 10, fy - 17, 8, 17);
    dot(ctx, '#8a8f9c', cx - 9, fy - 16, 1, 16);
    dot(ctx, '#8a8f9c', cx - 4, fy - 16, 1, 16);
    for (let r = 0; r < 4; r++) dot(ctx, '#8a8f9c', cx - 8, fy - 4 - r * 4, 4, 1);
    dot(ctx, '#3f8f5a', cx - 9, fy - 16, 6, 2);
    // The chute, a step at a time down to the ground.
    for (let i = 0; i < 7; i++) {
      dot(ctx, INK, cx - 3 + i * 2, fy - 16 + i * 2, 4, 5);
      dot(ctx, '#e8b23a', cx - 3 + i * 2, fy - 15 + i * 2, 3, 2);
      dot(ctx, '#b8862a', cx - 3 + i * 2, fy - 13 + i * 2, 3, 1);
    }
  } else if (kind === 'pole') {
    // A low round stage with a brass pole up the middle.
    dot(ctx, 'rgba(6,8,18,0.3)', cx - 9, fy, 18, 2);
    dot(ctx, INK, cx - 9, fy - 5, 18, 6);
    dot(ctx, INK, cx - 7, fy - 6, 14, 8);
    dot(ctx, '#5a1f4a', cx - 8, fy - 4, 16, 4);
    dot(ctx, '#b0307a', cx - 6, fy - 5, 12, 3);
    dot(ctx, '#d2569c', cx - 6, fy - 5, 12, 1);
    dot(ctx, '#f6c85a', cx - 7, fy - 1, 1, 1);
    dot(ctx, '#f6c85a', cx - 3, fy, 1, 1);
    dot(ctx, '#f6c85a', cx + 2, fy, 1, 1);
    dot(ctx, '#f6c85a', cx + 6, fy - 1, 1, 1);
    dot(ctx, INK, cx - 2, fy - 31, 4, 27);
    dot(ctx, '#c9a23e', cx - 1, fy - 30, 2, 26);
    dot(ctx, '#f3dc8a', cx - 1, fy - 30, 1, 26);
    dot(ctx, INK, cx - 3, fy - 32, 6, 2);
    dot(ctx, '#c9a23e', cx - 2, fy - 32, 4, 1);
  }
}

export function drawBubble(ctx, text, cx, bottom, bg = '#f4f1e8', fg = '#16161f') {
  const w = textWidth(text) + 6, h = 9;
  const x = Math.round(cx - w / 2), y = Math.round(bottom - h - 3);
  dot(ctx, INK, x, y - 1, w, h + 2);
  dot(ctx, INK, x - 1, y, w + 2, h);
  dot(ctx, INK, Math.round(cx) - 2, y + h, 5, 2);
  dot(ctx, INK, Math.round(cx) - 1, y + h + 2, 3, 1);
  dot(ctx, bg, x + 1, y, w - 2, h);
  dot(ctx, bg, x, y + 1, w, h - 2);
  dot(ctx, bg, Math.round(cx) - 1, y + h, 3, 1);
  dot(ctx, bg, Math.round(cx), y + h + 1, 1, 1);
  drawText(ctx, text, x + 3, y + 2, fg);
}

/** A small arrow that bobs above wherever you should go next. */
export function drawMarker(ctx, x, y, t, color = '#ffd27a') {
  const cx = Math.round(x), top = Math.round(y - 4 + Math.sin(t * 5) * 2);
  dot(ctx, INK, cx - 4, top - 1, 9, 3);
  dot(ctx, INK, cx - 3, top + 2, 7, 2);
  dot(ctx, INK, cx - 1, top + 4, 3, 2);
  dot(ctx, color, cx - 3, top, 7, 2);
  dot(ctx, color, cx - 2, top + 2, 5, 1);
  dot(ctx, color, cx - 1, top + 3, 3, 1);
  dot(ctx, color, cx, top + 4, 1, 1);
  dot(ctx, '#ffffff', cx - 3, top, 2, 1);
}
