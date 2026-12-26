/**
 * Lets the browser keep a copy of the app, so that it also opens without a connection, and when
 * the program that serves it is not running. See `scripts/offline`. Browsers only do this for
 * https and for pages from this very computer.
 */
export function keepOffline(): void {
  // Desktop app already serves bundled assets locally.
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) return;
  const { serviceWorker } = navigator;
  if (!serviceWorker) return;
  const worker = new URL('sw.js', document.baseURI);
  // first the board, then the copy
  addEventListener('load', () => {
    serviceWorker.register(worker).catch((problem: unknown) => {
      console.warn('No copy of the app could be kept.', problem);
    });
  });
}
