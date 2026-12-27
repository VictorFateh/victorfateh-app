/**
 * pack.mjs
 *
 * Squeezes text before it is encrypted and unsqueezes it afterwards, so the
 * game's world is a small download. Works the same in Node and in a browser.
 */

function toBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const fromBase64 = text => Uint8Array.from(atob(text), ch => ch.charCodeAt(0));

async function through(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function pack(text) {
  return toBase64(await through(new TextEncoder().encode(text), new CompressionStream('gzip')));
}

export async function unpack(packed) {
  return new TextDecoder().decode(await through(fromBase64(packed), new DecompressionStream('gzip')));
}
