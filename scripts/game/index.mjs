/**
 * index.mjs
 *
 * The way in to the game. The page loads this only after the password has
 * worked, so nobody without it downloads any of the game.
 */

import vault from '../../squad/game.json';
import { decryptVault } from '../squad-vault.mjs';
import { createGame } from './engine.mjs';
import { unpack } from './pack.mjs';

/** Rejects if the password does not open the game, or this browser cannot unpack it. */
export async function openGame(password) {
  const { pack } = await decryptVault(vault, password);
  return createGame(JSON.parse(await unpack(pack)));
}
