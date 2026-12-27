/**
 * squad-password.mjs — asks for the /squad password, which is never stored in
 * the repo. Set SQUAD_PASSWORD to skip the question.
 */

import readline from 'node:readline/promises';

export async function askPassword() {
  if (process.env.SQUAD_PASSWORD) return process.env.SQUAD_PASSWORD;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Squad password: ');
  rl.close();
  if (!answer) throw new Error('No password given.');
  return answer;
}
