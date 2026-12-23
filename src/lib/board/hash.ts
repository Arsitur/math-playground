/**
 * A 128-bit fingerprint of some bytes (MurmurHash3), as 32 hex digits. Used to give a picture a
 * name that follows from its content. Not for secrets: the browser's own hashes are only there on
 * https, and an iPad opens the board over the local network without it.
 */
export function fingerprint(bytes: Uint8Array): string {
  const [c1, c2, c3, c4] = [0x239b961b, 0xab0e9789, 0x38b34ae5, 0xa1e38b93];
  let [h1, h2, h3, h4] = [0x9747b28c, 0x9747b28c, 0x9747b28c, 0x9747b28c];
  const { length } = bytes;
  const blocks = length >> 4;
  const view = new DataView(bytes.buffer, bytes.byteOffset, length);
  const mix = (k: number, a: number, turn: number, b: number) =>
    Math.imul(rotate(Math.imul(k, a), turn), b);

  for (let i = 0; i < blocks; i++) {
    const at = i * 16;
    h1 ^= mix(view.getInt32(at, true), c1, 15, c2);
    h1 = (Math.imul((rotate(h1, 19) + h2) | 0, 5) + 0x561ccd1b) | 0;
    h2 ^= mix(view.getInt32(at + 4, true), c2, 16, c3);
    h2 = (Math.imul((rotate(h2, 17) + h3) | 0, 5) + 0x0bcaa747) | 0;
    h3 ^= mix(view.getInt32(at + 8, true), c3, 17, c4);
    h3 = (Math.imul((rotate(h3, 15) + h4) | 0, 5) + 0x96cd1c35) | 0;
    h4 ^= mix(view.getInt32(at + 12, true), c4, 18, c1);
    h4 = (Math.imul((rotate(h4, 13) + h1) | 0, 5) + 0x32ac3b17) | 0;
  }

  const rest = [0, 0, 0, 0];
  for (let i = blocks * 16; i < length; i++) {
    const n = i & 15;
    rest[n >> 2] ^= bytes[i] << ((n & 3) * 8);
  }
  h4 ^= mix(rest[3], c4, 18, c1);
  h3 ^= mix(rest[2], c3, 17, c4);
  h2 ^= mix(rest[1], c2, 16, c3);
  h1 ^= mix(rest[0], c1, 15, c2);

  [h1, h2, h3, h4] = [h1 ^ length, h2 ^ length, h3 ^ length, h4 ^ length];
  h1 = (h1 + h2 + h3 + h4) | 0;
  [h2, h3, h4] = [(h2 + h1) | 0, (h3 + h1) | 0, (h4 + h1) | 0];
  [h1, h2, h3, h4] = [finish(h1), finish(h2), finish(h3), finish(h4)];
  h1 = (h1 + h2 + h3 + h4) | 0;
  [h2, h3, h4] = [(h2 + h1) | 0, (h3 + h1) | 0, (h4 + h1) | 0];
  return [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

const rotate = (v: number, by: number): number => (v << by) | (v >>> (32 - by));

function finish(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return h ^ (h >>> 16);
}
