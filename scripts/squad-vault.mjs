/**
 * squad-vault.mjs
 *
 * Shared by the /squad page (browser) and scripts/sync-squad.mjs (Node).
 * The video list is encrypted with the squad password (PBKDF2 + AES-GCM), so
 * the public repo and the deployed page only ever contain ciphertext. Both
 * sides use the Web Crypto API.
 */

const ITERATIONS = 310000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), ch => ch.charCodeAt(0));
}

async function deriveKey(password, salt, iterations) {
  const material = await crypto.subtle.importKey(
    'raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptVault(payload, password, { iterations = ITERATIONS } = {}) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv }, key, encoder.encode(JSON.stringify(payload)),
  );
  return {
    v: 1,
    iterations,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  };
}

/** Resolves to the payload, or rejects when the password is wrong. */
export async function decryptVault(vault, password) {
  const key = await deriveKey(password, fromBase64(vault.salt), vault.iterations);
  const data = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(vault.iv) }, key, fromBase64(vault.data),
  );
  return JSON.parse(decoder.decode(data));
}

/**
 * Pulls the video ID and private hash out of anything Vimeo hands you:
 * share links, manage links, player URLs or a pasted embed code.
 */
export function parseVimeoRef(text) {
  const id = text.match(/(?:vimeo\.com\/(?:manage\/videos\/|video\/|channels\/[^/\s]+\/)?)(\d{5,})/i);
  if (!id) {
    // Custom names (vimeo.com/user/name) are resolved by the sync script.
    const custom = text.match(/https?:\/\/(?:www\.)?vimeo\.com\/[\w-]+\/[\w-]+/i);
    return custom ? { id: null, hash: '', url: custom[0] } : null;
  }
  const after = text.slice(id.index + id[0].length);
  const hash = after.match(/^\/([0-9a-f]{6,})/i) || text.match(/[?&](?:amp;)?h=([0-9a-f]{6,})/i);
  return { id: id[1], hash: hash ? hash[1] : '' };
}

/**
 * One video per line: a link or embed code, optionally followed by
 * "| Title override | YYYY-MM-DD override". Lines starting with # are notes.
 */
export function parseVideoList(raw) {
  return raw.split('\n').map((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return null;
    const [ref, title = '', date = ''] = trimmed.replace(/^[*-]\s+/, '').split(/\s*\|\s*/);
    const parsed = parseVimeoRef(ref);
    return {
      line: index + 1,
      source: ref,
      id: null,
      hash: '',
      url: '',
      ...parsed,
      title: title.trim(),
      date: /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(date.trim()) ? date.trim() : '',
    };
  }).filter(Boolean);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = 'January|February|March|April|May|June|July|August|September|October|November|December'
  + '|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec';
const pad = n => String(n).padStart(2, '0');

/**
 * Some videos were bulk-uploaded long after they were made, so a title like
 * "Q2 2020 | Review" or "Dec 2019 | Review" wins over Vimeo's upload date.
 * A quarter or month needs a year; "Q3 Trailer" or "Raiders 2022" don't count.
 */
export function titleDate(title) {
  const quarter = title.match(/\bQ([1-4])\s+((?:19|20)\d{2})\b/i);
  if (quarter) {
    return { date: `${quarter[2]}-${pad((quarter[1] - 1) * 3 + 1)}-01`, label: `Q${quarter[1]} ${quarter[2]}` };
  }
  const month = title.match(new RegExp(`\\b(${MONTH_NAMES})\\.?\\s+((?:19|20)\\d{2})\\b`, 'i'));
  if (month) {
    const index = MONTHS.findIndex(m => m.toLowerCase() === month[1].slice(0, 3).toLowerCase());
    return { date: `${month[2]}-${pad(index + 1)}-01`, label: `${MONTHS[index]} ${month[2]}` };
  }
  return null;
}

/** "2025-08-30 09:21:08" → "Aug 2025" */
export function monthLabel(date) {
  const [y, m] = (date || '').split('-').map(Number);
  return y && m ? `${MONTHS[m - 1]} ${y}` : '';
}

export function matchesQuery(video, query) {
  const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const haystack = fold(video.title);
  return fold(query).split(/\s+/).filter(Boolean).every(word => haystack.includes(word));
}

/** 319 → "5:19", 3723 → "1:02:03" */
export function formatDuration(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = pad(s % 60);
  return h ? `${h}:${pad(m)}:${rest}` : `${m}:${rest}`;
}

/** Upload order, newest first by default; ties fall back to title. */
export function sortVideos(videos, order = 'newest') {
  const sign = order === 'oldest' ? -1 : 1;
  return [...videos].sort((a, b) => sign * b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

/**
 * Where an address on the squad page points, from the part after the #:
 *
 *   (nothing)   the landing, where you pick       { view: 'home' }
 *   videos      the library                       { view: 'videos' }
 *   <video id>  the library, with a video playing { view: 'videos', video }
 *   game        the game                          { view: 'game' }
 *
 * Until the game has loaded, and for anything unrecognised, it is the landing.
 */
/**
 * Whether the game can be played yet. Until it is switched on it only runs on
 * the machine it is being made on, and `?soon` there shows what everyone else sees.
 */
export function gameOpen(live, hostname = '', search = '') {
  if (live) return true;
  return ['localhost', '127.0.0.1'].includes(hostname) && !/[?&]soon\b/.test(search);
}

/** Whether a typed code is the one whose SHA-256 (as hex) is `hash`. Case and stray spaces do not matter. */
export async function codeMatches(code, hash) {
  const typed = new TextEncoder().encode(String(code ?? '').trim().toLowerCase());
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', typed));
  return [...digest].map(b => b.toString(16).padStart(2, '0')).join('') === hash;
}

export function squadRoute(hash, videos = [], gameReady = false) {
  const id = String(hash || '').replace(/^#/, '');
  if (id === 'game') return { view: gameReady ? 'game' : 'home' };
  if (id === 'videos') return { view: 'videos' };
  const video = id ? videos.find(v => v.id === id) : null;
  return video ? { view: 'videos', video } : { view: 'home' };
}
