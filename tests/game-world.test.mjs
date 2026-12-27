import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SOUND_NAMES } from '../scripts/game/audio.mjs';
import { pack, unpack } from '../scripts/game/pack.mjs';
import {
  buildMap, clockText, currentGoals, distanceField, doorStep, fill, flood, LOOK_WORDS, parseLine, propTiles, rainAt,
  solidGrid, speakerLooks, test as holds, validateWorld, worldRev,
} from '../scripts/game/world.mjs';
import { skyAt } from '../scripts/game/light.mjs';
import { decryptVault, encryptVault } from '../scripts/squad-vault.mjs';

/**
 * A made-up town, just big enough to use every rule. West bank on the left,
 * a river down the middle with one bridge, a fenced yard with a gate on the right:
 *
 *    0 ..........~~........
 *    4 ::::::::::~~::::::::
 *    5 ==========##========
 *    7 ::::::::::~~:==:::::
 *    8 ..........~~:==:fdff
 *    9 .T.T......~~:==:f..f
 *   11 TT........~~:==:ffff
 */
const town = () => ({
  title: 'Test Town',
  player: { name: 'Pat', look: 'pat' },
  start: { x: 2, y: 7, dir: 'down' },
  looks: { pat: { shirt: '#ffffff' }, sam: { shirt: '#000000' } },
  voices: { Radio: null },
  vars: { coins: 0 },
  map: { w: 20, h: 12, ops: [
    ['line', '~', 10, 0, 10, 11, 2],
    ['road', 0, 5, 20, 2],
    ['road', 13, 5, 2, 7],
    ['frame', 'f', 16, 8, 4, 4],
    ['set', 'd', 17, 8],
    ['scatter', 'T', 0, 9, 5, 3, 0.4, 3],
  ] },
  buildings: [{ id: 'shop', kind: 'shop', x: 3, y: 1, w: 3, h: 3, door: 1, talk: 'shop' }],
  actors: [
    { id: 'sam', name: 'Sam', look: 'sam', x: 7, y: 8, talk: 'sam' },
    { id: 'kit', name: 'Kit', look: { shirt: '#336699' }, x: 17, y: 9, touch: [{ play: 'steady', win: ['Kit: Nice.'], lose: ['Kit: Oh well.'] }] },
    { id: 'post', prop: 'sign', x: 8, y: 4, block: true, talk: ['A sign. It says SIGN.'] },
  ],
  items: [{ id: 'coin', kind: 'other', x: 18, y: 10, script: 'coin' }],
  zones: [{ id: 'yard', x: 16, y: 8, w: 4, h: 4, name: 'The yard' }],
  lanes: [{ x: 13, y0: 7, y1: 11, dir: 1, speed: 60, gap: [1, 2] }],
  goals: [
    { text: 'Check the radio', when: { started: 0 } },
    { text: 'Find Sam', at: 'sam', near: true, when: { sam: 0 } },
    { text: 'Try the shop', at: 'shop', near: true, when: { shop: 0 } },
    { text: 'Grab the coin', at: [18, 10], when: { coins: '<1' } },
  ],
  chasers: { when: { started: 1 }, first: 5, every: [5, 9], time: 6, list: [
    { name: 'Old flame', look: 'sam', say: ['Old flame: Well, well.', 'Pat: Hello.'] },
  ] },
  scripts: {
    start: ['Radio: Testing, one two.', { set: { started: 1 } }, { toast: 'Off you go' }],
    sam: [{ cases: [
      { when: { sam: 0 }, do: [
        'Sam: Hello, Pat.',
        { prompt: 'Sam: Tea?', choose: [
          { text: 'Yes', do: [{ add: { coins: 1 } }, { sfx: 'good' }] },
          { text: 'No', do: ['Sam: Suit yourself.'] },
        ] },
        { set: { sam: 1 } },
      ] },
      { do: ['Sam: Still here.'] },
    ] }],
    shop: ['The shop is shut.', { if: { coins: '>=1' }, then: [{ run: 'coin' }], else: ['You have no coins.'] }, { set: { shop: 1 } }],
    coin: [{ add: { coins: 1 } }, { sfx: 'pick' }, { toast: 'Coins: {coins}' }],
  },
});

const problemsWith = change => {
  const world = town();
  change(world);
  return validateWorld(world, { sounds: SOUND_NAMES });
};

test('a map is drawn from a short list of shapes', () => {
  const map = buildMap(town().map);
  assert.equal(map.rows.length, 12);
  assert.ok(map.rows.every(row => row.length === 20));
  assert.equal(map.rows[5], '==========##========', 'a road turns into a bridge where it crosses water');
  assert.equal(map.rows[4], '::::::::::~~::::::::', 'and grows a pavement along grass, but not over the river');
  assert.equal(map.rows[8].slice(16), 'fdff', 'a frame is an outline, and one tile was swapped for a gate');
  assert.equal(map.rows[9].slice(16), 'f..f');
  assert.deepEqual(buildMap(town().map).rows, map.rows, 'scattered trees land in the same place every time');
  assert.throws(() => buildMap({ w: 2, h: 2, ops: [['spiral', '.', 0, 0]] }), /Unknown map step/);
});

test('water, fences, buildings and fixed props are in the way', () => {
  const world = town();
  const map = buildMap(world.map);
  const solid = solidGrid(world, map);
  const blocked = (x, y) => solid[y * map.w + x] === 1;
  assert.ok(blocked(10, 2), 'river');
  assert.ok(!blocked(10, 5), 'bridge');
  assert.ok(blocked(16, 9), 'fence');
  assert.ok(!blocked(17, 8), 'gate');
  assert.ok(blocked(4, 2), 'inside the shop');
  assert.ok(blocked(8, 4), 'the signpost');
  assert.ok(!blocked(7, 8), 'people do not block the way');

  const reach = flood(map, solid, world.start.x, world.start.y);
  const canStand = (x, y) => reach[y * map.w + x] === 1;
  assert.deepEqual(doorStep(world.buildings[0]), { x: 4, y: 4 });
  assert.ok(canStand(4, 4), 'the shop door');
  assert.ok(canStand(18, 10), 'the far side of the yard, through the gate');
  assert.ok(!canStand(10, 0));
});

test('walking distance goes round by the bridge', () => {
  const world = town();
  const map = buildMap(world.map);
  const field = distanceField(map, solidGrid(world, map), 9, 8, 4);
  assert.equal(field.at(9, 8), 0);
  assert.equal(field.at(9, 9), 1);
  assert.equal(field.at(10, 8), -1, 'water');
  assert.equal(field.at(12, 8), 7, 'three tiles away as the crow flies, seven on foot');
  assert.equal(field.at(5, 8), 4);
  assert.equal(field.at(4, 8), -1, 'only counted out to four tiles each way');
});

test('conditions compare variables, and unset ones count as zero', () => {
  const vars = { coins: 3, mood: 'grumpy', done: 0 };
  assert.ok(holds(null, vars));
  assert.ok(holds({}, vars));
  assert.ok(holds({ coins: 3 }, vars));
  assert.ok(!holds({ coins: 2 }, vars));
  assert.ok(holds({ coins: '>=3', done: 0 }, vars));
  assert.ok(!holds({ coins: '>3' }, vars));
  assert.ok(holds({ coins: '<4' }, vars));
  assert.ok(holds({ coins: '!=1' }, vars));
  assert.ok(holds({ coins: '=3' }, vars));
  assert.ok(holds({ coins: '<=3' }, vars));
  assert.ok(holds({ mood: 'grumpy' }, vars));
  assert.ok(!holds({ mood: 'sunny' }, vars));
  assert.ok(holds({ never: 0 }, vars));
  assert.ok(holds({ never: '<1' }, vars));
  assert.ok(!holds({ never: 1 }, vars));
  assert.ok(holds([{ coins: 9 }, { mood: 'grumpy' }], vars), 'a list passes when any one of them does');
  assert.ok(!holds([{ coins: 9 }, { mood: 'sunny' }], vars));
});

test('lines fill in variables and the clock reads like a clock', () => {
  assert.equal(fill('{coins} of {total}, {missing} lost', { coins: 2, total: 5 }), '2 of 5, 0 lost');
  assert.equal(clockText(1020), '5:00 PM');
  assert.equal(clockText(1035.9), '5:15 PM');
  assert.equal(clockText(0), '12:00 AM');
  assert.equal(clockText(12 * 60 + 5), '12:05 PM');
  assert.equal(clockText(24 * 60 + 61), '1:01 AM');
});

test('the goal on screen is the first one that applies', () => {
  const { goals } = town();
  const texts = vars => currentGoals(goals, vars).map(goal => goal.text);
  assert.deepEqual(texts({}), ['Check the radio']);
  assert.deepEqual(texts({ started: 1 }), ['Find Sam', 'Try the shop'], 'errands that can be done in any order come as a set');
  assert.deepEqual(texts({ started: 1, sam: 1 }), ['Try the shop']);
  assert.deepEqual(texts({ started: 1, sam: 1, shop: 1 }), ['Grab the coin']);
  assert.deepEqual(texts({ started: 1, sam: 1, shop: 1, coins: 1 }), []);
});

test('an errand for one friend crowds out the other stops until it is done', () => {
  const goals = [
    { text: 'Go home', when: { all: 1 } },
    { text: 'Find Sam', near: true, when: { sam: 0 } },
    { text: 'Find Pat', near: true, when: { pat: 0 } },
    { text: 'Fetch the key for Sam', near: true, side: true, when: { sam: 1 } },
    { text: 'Bring Sam the key', near: true, side: true, when: { sam: 2 } },
  ];
  const texts = vars => currentGoals(goals, vars).map(goal => goal.text);
  assert.deepEqual(texts({}), ['Find Sam', 'Find Pat']);
  assert.deepEqual(texts({ sam: 1 }), ['Fetch the key for Sam'], 'Pat can wait');
  assert.deepEqual(texts({ sam: 2 }), ['Bring Sam the key']);
  assert.deepEqual(texts({ sam: 3 }), ['Find Pat'], 'and the story picks up where it left off');
  assert.deepEqual(texts({ sam: 1, all: 1 }), ['Go home']);
});

test('a line belongs to a speaker only when someone has that name', () => {
  const names = speakerLooks(town());
  assert.deepEqual([...names.keys()].sort(), ['Kit', 'Old flame', 'Pat', 'Radio', 'Sam']);
  assert.equal(names.get('Radio'), null, 'a voice with no face');
  assert.deepEqual(names.get('Sam'), { shirt: '#000000' });
  assert.deepEqual(parseLine('Sam: Hello, Pat.', names), { who: 'Sam', text: 'Hello, Pat.' });
  assert.deepEqual(parseLine('Note to self: buy milk.', names), { who: '', text: 'Note to self: buy milk.' });
  assert.deepEqual(parseLine('The shop is shut.', names), { who: '', text: 'The shop is shut.' });
});

test('a sound world passes the checks', () => {
  assert.deepEqual(validateWorld(town(), { sounds: SOUND_NAMES }), []);
});

test('the checks catch the mistakes that would strand a player', () => {
  const cases = [
    [w => { w.map.ops = w.map.ops.filter(op => op[0] !== 'set'); }, /Nobody can reach the item "coin"/, 'a yard with no gate'],
    [w => { w.map.ops = w.map.ops.filter(op => op[0] !== 'set'); }, /Nobody can reach "kit"/, 'and whoever is waiting inside it'],
    [w => { w.map.ops.push(['set', 'T', 4, 4]); }, /Nobody can reach the door of "shop"/, 'a tree on the doorstep'],
    [w => { w.map.ops.push(['set', 'T', 4, 2]); }, /growing through "shop"/, 'a tree inside a building'],
    [w => { w.actors[0].x = 10; }, /"sam" is standing inside something solid/, 'someone in the river'],
    [w => { w.start = { x: 10, y: 0 }; }, /start position is not on walkable ground/, 'starting in the river'],
    [w => { w.lanes[0].y0 = 3; }, /Traffic lane at x=13 leaves the road at y=3/, 'traffic on the grass'],
    [w => { w.goals[1].at = 'nobody'; }, /"Find Sam" points at something that does not exist/, 'a goal with no target'],
    [w => { w.items[0].id = 'sam'; }, /share the id "sam"/, 'two things with one id'],
    [w => { w.buildings[0].door = 5; }, /door outside its walls/, 'a door past the end of the wall'],
    [w => { w.actors[0].look = 'ghost'; }, /uses a look that does not exist: ghost/, 'a missing look'],
    [w => { w.map.ops.push(['set', '?', 0, 0]); }, /Unknown tile "\?" at 0,0/, 'a tile nobody defined'],
    [w => { w.map.ops.push(['spiral', '.', 0, 0]); }, /Unknown map step "spiral"/, 'a shape nobody defined'],
  ];
  for (const [change, expected, why] of cases) {
    const problems = problemsWith(change);
    assert.ok(problems.some(problem => expected.test(problem)), `${why}: got ${JSON.stringify(problems)}`);
  }
});

test('the checks catch scripts that point at nothing', () => {
  const cases = [
    [w => { w.scripts.shop.push('Stranger: Psst.'); }, /scripts\.shop: nobody is called "Stranger"/, 'a line from someone who does not exist'],
    [w => { w.scripts.sam[0].cases[0].do[1].prompt = 'Stranger: Tea?'; }, /nobody is called "Stranger"/, 'even inside a question'],
    [w => { w.scripts.shop.push({ run: 'missing' }); }, /runs a script that does not exist: missing/, 'a missing script'],
    [w => { w.buildings[0].talk = 'missing'; }, /shop\.talk names a script that does not exist: missing/, 'a door wired to nothing'],
    [w => { w.scripts.coin.push({ sfx: 'kazoo' }); }, /no sound called "kazoo"/, 'a sound that was never made'],
    [w => { w.actors[1].touch[0].play = 'chess'; }, /no game called "chess"/, 'a game that was never built'],
    [w => { w.actors[1].touch[0].lose.push({ place: 'ghost' }); }, /"place" names an actor that does not exist: ghost/, 'an instruction for nobody, in a branch'],
    [w => { w.scripts.shop.push({ card: { building: 'castle', title: 'x' } }); }, /card shows a building that does not exist/, 'a postcard of nowhere'],
    [w => { w.scripts.shop.push({ dance: true }); }, /unknown step \{"dance":true\}/, 'a step that means nothing'],
    [w => { w.scripts.sam[0].cases[0].do[1].choose.push({ do: [] }); }, /a choice has no text/, 'a blank answer'],
    [w => { w.chasers.list.push({ name: 'Mime', say: [] }); }, /Chaser 2 needs a name and something to say/, 'a chaser with nothing to say'],
  ];
  for (const [change, expected, why] of cases) {
    const problems = problemsWith(change);
    assert.ok(problems.some(problem => expected.test(problem)), `${why}: got ${JSON.stringify(problems)}`);
  }
});

test('a look can only ask for what somebody knows how to draw', async () => {
  const problems = problemsWith(w => { w.looks.sam = { hairStyle: 'mullet', mouth: 'grin', hold: 'trombone' }; });
  assert.ok(problems.some(problem => /The look "sam" has a hairStyle nobody can draw: mullet/.test(problem)), JSON.stringify(problems));
  assert.ok(problems.some(problem => /The look "sam" has a hold nobody can draw: trombone/.test(problem)), JSON.stringify(problems));
  assert.equal(problems.length, 2, 'and nothing is said about the words that are fine');

  // The walking figure and the close-up each keep their own table of hair. Both must know every style.
  const wanted = [...LOOK_WORDS.hairStyle].sort();
  const small = await import('../scripts/game/sprites.mjs');
  const close = await import('../scripts/game/faces.mjs');
  assert.deepEqual([...small.HAIR_STYLES].sort(), wanted, 'the walking figure');
  assert.deepEqual([...close.HAIR_STYLES].sort(), wanted, 'the close-up');
});

test('a saved game is only good for the world it was saved in', () => {
  const world = town();
  const changed = town();
  changed.scripts.shop[0] = 'The shop is open.';
  assert.equal(worldRev(world), worldRev(town()));
  assert.notEqual(worldRev(world), worldRev(changed));
  assert.match(worldRev(world), /^[0-9a-z]+$/);
});

test('a world is squeezed, locked, and comes back byte for byte', async () => {
  const text = `${JSON.stringify(town(), null, 2)}\n// “curly” quotes, café, 東京\n`;
  const packed = await pack(text);
  assert.ok(packed.length < text.length, 'smaller than it went in');
  assert.equal(await unpack(packed), text);

  const vault = await encryptVault({ v: 1, pack: packed }, 'open sesame', { iterations: 1000 });
  const raw = JSON.stringify(vault);
  assert.ok(!raw.includes('Test Town') && !raw.includes(packed.slice(0, 24)), 'nothing readable is left');
  assert.equal(await unpack((await decryptVault(vault, 'open sesame')).pack), text);
  await assert.rejects(decryptVault(vault, 'open says me'));
});

test('only the locked copy of the game is in the repository', () => {
  const raw = fs.readFileSync(new URL('../squad/game.json', import.meta.url), 'utf8');
  const vault = JSON.parse(raw);
  assert.deepEqual(Object.keys(vault).sort(), ['data', 'iterations', 'iv', 'salt', 'v']);
  assert.ok(vault.iterations >= 300000, 'locked with the slow setting, not a quick test one');
  assert.match(vault.data, /^[A-Za-z0-9+/]+=*$/);
  assert.ok(vault.data.length > 1000);

  const ignored = fs.readFileSync(new URL('../.gitignore', import.meta.url), 'utf8').split('\n').map(line => line.trim());
  assert.ok(ignored.includes('squad/game/'), 'the readable world stays on this machine');
  assert.ok(ignored.includes('squad/videos.txt'));
});

test('the game loads without a browser until someone starts it', async () => {
  const { createGame } = await import('../scripts/game/engine.mjs');
  assert.equal(typeof createGame, 'function');
  const game = createGame(town());
  assert.equal(game.title, 'Test Town');
  for (const name of ['paintCover', 'mount', 'pause', 'back']) assert.equal(typeof game[name], 'function', name);
  assert.equal(game.back(), false, 'nothing to go back from before it is on screen');
});

test('the light follows the clock: bright through the day, dark only at night', () => {
  for (const minutes of [600, 780, 960]) {
    const { tint, night } = skyAt(minutes);
    assert.equal(night, 0);
    assert.ok(Math.min(...tint) > 235, `${minutes} should be bright`);
  }
  assert.equal(skyAt(0).night, 1);
  assert.equal(skyAt(1380).night, 1);
  assert.ok(skyAt(1200).night > 0 && skyAt(1200).night < 1);
});

test('rain is steady, or comes and goes in showers that build and ease', () => {
  assert.equal(rainAt('clear', 700), 0);
  assert.equal(rainAt(undefined, 700), 0);
  assert.equal(rainAt('drizzle', 700), 1);
  const showers = { showers: [[800, 860]] };
  assert.equal(rainAt(showers, 700), 0);
  assert.equal(rainAt(showers, 830), 1);
  assert.equal(rainAt(showers, 900), 0);
  assert.ok(rainAt(showers, 805) > 0 && rainAt(showers, 805) < 1);
});

test('a parked car takes up two tiles the way it points', () => {
  assert.deepEqual(propTiles({ prop: 'bench', x: 3, y: 4 }), [[3, 4]]);
  assert.deepEqual(propTiles({ prop: 'car', x: 3, y: 4, dir: 'right' }), [[3, 4], [4, 4]]);
  assert.deepEqual(propTiles({ prop: 'car', x: 3, y: 4, dir: 'down' }), [[3, 4], [3, 5]]);
});
