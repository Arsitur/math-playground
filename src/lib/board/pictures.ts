import { SvelteMap } from 'svelte/reactivity';
import { board, vault } from './current.svelte';
import { fingerprint } from './hash';
import type { ImageObject } from './types';

/** Pictures are scaled down until neither side is longer than this, in pixels. */
export const LONGEST = 2400;
/** Files larger than this are refused before they are even opened. */
export const HEAVIEST = 60 * 1024 * 1024;

/** Formats every browser shows, which can be kept as they came. */
const KNOWN = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']);

export const pictureKey = (id: string): string => `picture/${id}`;

/** A picture in the store. Bare bytes, because Safari refuses to store files in private windows. */
interface Kept {
  type: string;
  bytes: ArrayBuffer;
}

/** Addresses of the pictures that have been read. Null: there is no such picture. */
const urls = new SvelteMap<string, string | null>();
const reading = new Set<string>();

/**
 * An address to show a picture with. Undefined while it is being read, null when it is missing.
 * Reactive.
 */
export function pictureUrl(id: string): string | null | undefined {
  const known = urls.get(id);
  if (known === undefined && !reading.has(id)) void open(id);
  return known;
}

async function open(id: string): Promise<void> {
  reading.add(id);
  try {
    const blob = await pictureBlob(id);
    urls.set(id, blob ? URL.createObjectURL(blob) : null);
  } catch {
    urls.set(id, null);
  } finally {
    reading.delete(id);
  }
}

/** The picture itself, or null when it is missing. */
export async function pictureBlob(id: string): Promise<Blob | null> {
  const { values } = await vault.read([pictureKey(id)]);
  // the first ones were stored as files
  if (values[0] instanceof Blob) return values[0];
  const kept = values[0] as Kept | undefined;
  return kept ? new Blob([kept.bytes], { type: kept.type }) : null;
}

/** Puts a picture into the store as it is and returns its id, which follows from its content. */
export async function keepPicture(blob: Blob): Promise<string> {
  const kept: Kept = { type: blob.type, bytes: await blob.arrayBuffer() };
  const id = fingerprint(new Uint8Array(kept.bytes));
  await vault.write({ put: [[pictureKey(id), kept]] });
  // not the file that came, which may change or go away
  if (!urls.get(id)) urls.set(id, URL.createObjectURL(new Blob([kept.bytes], { type: kept.type })));
  return id;
}

/** Reads an image file, makes it smaller if it is huge, and stores it. Throws a plain sentence. */
export async function takeIn(file: Blob): Promise<Pick<ImageObject, 'picture' | 'of'>> {
  if (file.size > HEAVIEST) throw new Error('This picture is too large. Try one below 60 MB.');
  const image = await decode(file);
  const { naturalWidth: w, naturalHeight: h } = image;
  if (!w || !h) throw new Error('This picture is empty.');
  const k = Math.min(1, LONGEST / Math.max(w, h));
  const of: [number, number] = [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
  // anything unusual is redrawn: it becomes plain pixels, which show everywhere
  const small = k < 1 || !KNOWN.has(file.type) ? await redraw(image, of, file.type) : file;
  return { picture: await keepPicture(small), of };
}

async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new Error('This picture cannot be read here. Save it as PNG or JPG and try again.');
  } finally {
    // the decoded image keeps what it needs
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

async function redraw(image: HTMLImageElement, [w, h]: [number, number], type: string) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, w, h);
  // photos stay photos; everything else may have see-through parts
  const [format, quality] = type === 'image/jpeg' ? ['image/jpeg', 0.9] : ['image/webp', 0.92];
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, format as string, quality as number)
  );
  if (!blob) throw new Error('This picture could not be made smaller.');
  return blob;
}

// another board has other pictures: give the memory back
board.watch((news) => {
  if (news.k !== 'open') return;
  const used = new Set<string>();
  for (const o of board.objects.values()) if (o.type === 'image') used.add(o.picture);
  for (const [id, url] of urls) {
    if (used.has(id)) continue;
    if (url) URL.revokeObjectURL(url);
    urls.delete(id);
  }
});
