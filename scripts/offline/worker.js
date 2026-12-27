/*
 * Keeps a copy of everything the app is made of, so that it opens without a connection, and also
 * when the program that served it is not running. Boards are not in here: they live in a database
 * of the browser. `plugin.ts` fills in the version and the names of all files.
 */
const VERSION = '%VERSION%';
const FILES = ['%FILES%'];

const OURS = 'math-playground/';
const NAME = OURS + VERSION;
/** Nobody waits longer than this (ms) for a page that is here already. */
const PATIENCE = 3000;
/** Maximum parallel fetches while warming the offline cache on install. */
const CONCURRENCY = 6;

const addressOf = (file) => new URL(file, self.registration.scope).href;
/** The name of a file in here says what is in it, so a copy from any version will do. */
const ASSETS = addressOf('assets/');
const addresses = new Set(FILES.map(addressOf));

self.addEventListener('install', (event) => event.waitUntil(collect()));
self.addEventListener('activate', (event) => event.waitUntil(takeOver()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') event.respondWith(page(request));
  else if (request.url.startsWith(ASSETS) || addresses.has(request.url)) event.respondWith(file(request));
});

async function collect() {
  const cache = await caches.open(NAME);
  const queue = FILES.map(addressOf);
  let next = 0;
  async function worker() {
    while (next < queue.length) {
      const address = queue[next++];
      const known = address.startsWith(ASSETS) && (await caches.match(address));
      if (known) await cache.put(address, known);
      else await cache.add(new Request(address, { cache: 'no-cache' }));
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
}

/** This runs once no page uses an older version any more, so nobody misses what goes. */
async function takeOver() {
  for (const name of await caches.keys()) {
    if (name.startsWith(OURS) && name !== NAME) await caches.delete(name);
  }
  await self.clients.claim();
}

/** The page itself is asked for first, so that a new version is there at once. */
async function page(request) {
  const asked = fetch(request).catch(() => null);
  const late = new Promise((done) => setTimeout(done, PATIENCE, null));
  const answer = await Promise.race([asked, late]);
  if (answer?.ok || answer?.type === 'opaqueredirect') return answer;
  const copy = await (await caches.open(NAME)).match(addressOf('./'));
  return copy ?? (await asked) ?? Response.error();
}

async function file(request) {
  const cache = await caches.open(NAME);
  const copy = await cache.match(request, { ignoreVary: true });
  if (copy) return copy;
  // a page that is newer than this worker: the next one has collected its files already
  const other = request.url.startsWith(ASSETS) && (await caches.match(request, { ignoreVary: true }));
  if (other) return other;
  const response = await fetch(request);
  if (response.ok && request.url.startsWith(ASSETS)) {
    void cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}
