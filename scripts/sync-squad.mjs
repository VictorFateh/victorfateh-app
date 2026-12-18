/**
 * sync-squad.mjs — builds the encrypted video list for /squad.
 *
 *   npm run squad              read squad/videos.txt, fetch titles, dates and
 *                              thumbnails from Vimeo, write squad/vault.json
 *   npm run squad -- --decrypt print the list stored in squad/vault.json, in
 *                              videos.txt format, to recover or edit it
 *
 * squad/videos.txt holds the unlisted links in plain text, so it is gitignored.
 * Only squad/vault.json is committed. The password is never stored in the repo:
 * set SQUAD_PASSWORD or type it when asked.
 */

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  decryptVault, encryptVault, monthLabel, parseVideoList, parseVimeoRef, sortVideos, titleDate,
} from './squad-vault.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIST_FILE = path.join(ROOT, 'squad/videos.txt');
const VAULT_FILE = path.join(ROOT, 'squad/vault.json');

async function askPassword() {
  if (process.env.SQUAD_PASSWORD) return process.env.SQUAD_PASSWORD;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('Squad password: ');
  rl.close();
  if (!answer) throw new Error('No password given.');
  return answer;
}

/** Custom names (vimeo.com/user/name) redirect to the numeric share link. */
async function resolveCustomUrl(entry) {
  const res = await fetch(entry.url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  const html = res.ok ? await res.text() : '';
  const og = html.match(/property="og:url" content="([^"]+)"/);
  const resolved = parseVimeoRef(res.url) || (og && parseVimeoRef(og[1]));
  if (!resolved?.id) throw new Error(`could not resolve custom link (HTTP ${res.status})`);
  return { ...entry, id: resolved.id, hash: resolved.hash };
}

async function fetchVideo(entry) {
  if (!entry.id) entry = await resolveCustomUrl(entry);
  const canonical = `https://vimeo.com/${entry.id}${entry.hash ? `/${entry.hash}` : ''}`;
  const url = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(canonical)}&width=640`;
  const res = await fetch(url);
  if (!res.ok) {
    const why = res.status === 403
      ? 'embedding is restricted to other domains (Vimeo: Privacy > Where can this be embedded?)'
      : entry.hash
        ? 'video is private or embedding is turned off'
        : 'link has no private hash; copy the share link for unlisted videos';
    throw new Error(`HTTP ${res.status}: ${why}`);
  }
  const meta = await res.json();
  const embedHash = (meta.html || '').match(/[?&](?:amp;)?h=([0-9a-f]{6,})/i);
  const title = entry.title || meta.title;
  // Date priority: override in videos.txt, then a month/quarter in the title, then upload date.
  const fromTitle = entry.date ? null : titleDate(title);
  const date = entry.date || fromTitle?.date || meta.upload_date || '';
  return {
    id: entry.id,
    h: entry.hash || (embedHash ? embedHash[1] : ''),
    title,
    date,
    duration: meta.duration || 0,
    thumb: meta.thumbnail_url || '',
  };
}

async function sync() {
  if (!fs.existsSync(LIST_FILE)) {
    throw new Error('Missing squad/videos.txt. Add one Vimeo link per line, or run with --decrypt to recover it.');
  }
  const entries = parseVideoList(fs.readFileSync(LIST_FILE, 'utf8'));
  const unknown = entries.filter(e => !e.id && !e.url);
  unknown.forEach(e => console.warn(`  ✗ line ${e.line}: not a Vimeo link: ${e.source}`));

  const videos = [];
  const seen = new Set();
  for (const entry of entries.filter(e => e.id || e.url)) {
    try {
      const video = await fetchVideo(entry);
      if (seen.has(video.id)) continue;
      seen.add(video.id);
      videos.push(video);
      const when = titleDate(video.title)?.label || monthLabel(video.date);
      console.log(`  ✓ ${when.padEnd(8)}  ${video.title}`);
    } catch (err) {
      unknown.push(entry);
      console.warn(`  ✗ line ${entry.line}: ${entry.source}\n      ${err.message}`);
    }
  }

  const sorted = sortVideos(videos);
  const password = await askPassword();
  const vault = await encryptVault({ videos: sorted }, password);
  fs.writeFileSync(VAULT_FILE, `${JSON.stringify(vault, null, 2)}\n`);
  console.log(`\n[squad] encrypted ${videos.length} videos into squad/vault.json`);
  if (unknown.length) {
    console.warn(`[squad] skipped ${unknown.length} line(s); fix them and run again`);
    process.exitCode = 1;
  }
}

async function decrypt() {
  const vault = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8'));
  const password = await askPassword();
  const { videos } = await decryptVault(vault, password).catch(() => {
    throw new Error('Wrong password.');
  });
  // Titles can contain "|", so they go in a comment line; a sync re-fetches them.
  videos.forEach(v => {
    console.log(`# ${v.title} (${v.date})\nhttps://vimeo.com/${v.id}${v.h ? `/${v.h}` : ''}`);
  });
}

(process.argv.includes('--decrypt') ? decrypt() : sync()).catch(err => {
  console.error(`[squad] ${err.message}`);
  process.exit(1);
});
