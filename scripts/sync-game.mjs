/**
 * sync-game.mjs — checks and encrypts the world the /squad game is played in.
 *
 *   npm run squad:game               check squad/game/world.json, write squad/game.json
 *   npm run squad:game -- --check    check only, write nothing
 *   npm run squad:game -- --map      print the map, one character per tile
 *   npm run squad:game -- --decrypt  write squad/game/world.json back out of squad/game.json
 *                                    (add --force to replace one that is already there)
 *
 * The world is about real people and places, so squad/game/ is gitignored and
 * only the encrypted squad/game.json is committed. It opens with the same
 * password as the videos: set SQUAD_PASSWORD or type it when asked.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOUND_NAMES } from './game/audio.mjs';
import { pack, unpack } from './game/pack.mjs';
import { buildMap, validateWorld } from './game/world.mjs';
import { askPassword } from './squad-password.mjs';
import { decryptVault, encryptVault } from './squad-vault.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORLD_FILE = path.join(ROOT, 'squad/game/world.json');
const GAME_VAULT = path.join(ROOT, 'squad/game.json');
const VIDEO_VAULT = path.join(ROOT, 'squad/vault.json');

const flags = new Set(process.argv.slice(2));
const kb = bytes => `${(bytes / 1024).toFixed(1)} KB`;
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

async function restore() {
  if (fs.existsSync(WORLD_FILE) && !flags.has('--force')) {
    throw new Error('squad/game/world.json is already there. Add --force to replace it.');
  }
  const { pack: packed } = await decryptVault(readJson(GAME_VAULT), await askPassword())
    .catch(() => { throw new Error('That password does not open squad/game.json.'); });
  fs.mkdirSync(path.dirname(WORLD_FILE), { recursive: true });
  fs.writeFileSync(WORLD_FILE, await unpack(packed));
  console.log('Wrote squad/game/world.json');
}

async function build() {
  if (!fs.existsSync(WORLD_FILE)) {
    throw new Error('squad/game/world.json is missing. Run with --decrypt to get it back from squad/game.json.');
  }
  const text = fs.readFileSync(WORLD_FILE, 'utf8');
  let world;
  try {
    world = JSON.parse(text);
  } catch (err) {
    throw new Error(`squad/game/world.json is not valid JSON: ${err.message}`);
  }

  if (flags.has('--map')) {
    const map = buildMap(world.map);
    console.log(`    ${Array.from({ length: map.w }, (_, x) => (x % 10 ? ' ' : String(x / 10 % 10))).join('')}`);
    map.rows.forEach((row, y) => console.log(`${String(y).padStart(3)} ${row}`));
    return;
  }

  const problems = validateWorld(world, { sounds: SOUND_NAMES });
  if (problems.length) {
    problems.forEach(problem => console.error(`  ✗ ${problem}`));
    throw new Error(`${problems.length} problem${problems.length === 1 ? '' : 's'} in squad/game/world.json. Nothing written.`);
  }
  const count = list => (list || []).length;
  console.log(`World is sound: ${world.map.w}×${world.map.h} tiles, ${count(world.buildings)} buildings, `
    + `${count(world.actors)} actors, ${count(world.items)} items, ${count(world.chasers?.list)} chasers.`);
  if (flags.has('--check')) return;

  const password = await askPassword();
  if (fs.existsSync(VIDEO_VAULT)) {
    // One password opens the page, so the game must use the one the videos use.
    await decryptVault(readJson(VIDEO_VAULT), password)
      .catch(() => { throw new Error('That is not the password the videos use. Nothing written.'); });
  }
  const vault = await encryptVault({ v: 1, pack: await pack(text) }, password);
  fs.writeFileSync(GAME_VAULT, `${JSON.stringify(vault)}\n`);
  console.log(`Wrote squad/game.json (${kb(text.length)} of world, ${kb(fs.statSync(GAME_VAULT).size)} encrypted).`);
}

(flags.has('--decrypt') ? restore() : build()).catch(err => {
  console.error(err.message);
  process.exit(1);
});
