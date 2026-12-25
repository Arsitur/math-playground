import { createStore, promisifyRequest, type UseStore } from 'idb-keyval';

/** Records written together: all of them or none. */
export interface Batch {
  put?: readonly (readonly [key: string, value: unknown])[];
  drop?: readonly string[];
  /**
   * Looks at a record first, in the same transaction. When `ok` says no, nothing is written and
   * `write` answers false.
   */
  guard?: { key: string; ok(value: unknown): boolean };
}

/** Where boards and pictures are kept. The real one is IndexedDB; tests use a plain map. */
export interface Vault {
  /** Single records, and all whose key starts with `prefix` in the order of their keys, as they
   * were at one moment. */
  read(keys: readonly string[], prefix?: string): Promise<Found>;
  write(batch: Batch): Promise<boolean>;
}
export interface Found {
  values: unknown[];
  under: [key: string, value: unknown][];
}

const under = (prefix: string) => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

/** Waits until everything in a transaction is stored. Otherwise throws what went wrong. */
const stored = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    let problem: DOMException | null = null;
    // the transaction itself does not know yet why it will be undone
    transaction.onerror = (e) => (problem ??= (e.target as IDBRequest).error);
    transaction.onabort = () => reject(transaction.error ?? problem);
    transaction.oncomplete = () => resolve();
  });

/** The database of this browser. */
export class BrowserVault implements Vault {
  #store: UseStore | null = null;

  /** Opened on first use: where storage is forbidden, that throws, and saving reports it. */
  get #use(): UseStore {
    this.#store ??= createStore('math-playground', 'records');
    return this.#store;
  }

  async read(keys: readonly string[], prefix?: string): Promise<Found> {
    return this.#use('readonly', async (s) => {
      const range = prefix === undefined ? null : under(prefix);
      const [values, names, records] = await Promise.all([
        Promise.all(keys.map((k) => promisifyRequest(s.get(k)))),
        range ? promisifyRequest(s.getAllKeys(range)) : [],
        range ? promisifyRequest(s.getAll(range)) : []
      ]);
      return { values, under: names.map((k, i) => [String(k), records[i]]) };
    });
  }

  async write({ put = [], drop = [], guard }: Batch): Promise<boolean> {
    return this.#use('readwrite', async (s) => {
      const work = () => {
        for (const [key, value] of put) s.put(value, key);
        for (const key of drop) s.delete(key);
      };
      if (!guard) {
        const done = stored(s.transaction);
        work();
        // the page may be on its way out: send it off now instead of when the callbacks have run
        s.transaction.commit?.();
        await done;
        return true;
      }
      return new Promise<boolean>((resolve, reject) => {
        const look = s.get(guard.key);
        look.onsuccess = () => {
          const ok = guard.ok(look.result);
          stored(s.transaction).then(() => resolve(ok), reject);
          try {
            if (ok) work();
            s.transaction.commit?.();
          } catch (problem) {
            reject(problem);
          }
        };
        look.onerror = () => reject(look.error);
      });
    });
  }
}

/** Forgets everything when the page closes. For tests, and to go on where nothing can be saved. */
export class MemoryVault implements Vault {
  readonly records = new Map<string, unknown>();

  async read(keys: readonly string[], prefix?: string): Promise<Found> {
    const under = [...this.records]
      .filter(([k]) => prefix !== undefined && k.startsWith(prefix))
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return { values: keys.map((k) => this.records.get(k)), under };
  }
  async write({ put = [], drop = [], guard }: Batch): Promise<boolean> {
    if (guard && !guard.ok(this.records.get(guard.key))) return false;
    for (const [key, value] of put) this.records.set(key, structuredClone(value));
    for (const key of drop) this.records.delete(key);
    return true;
  }
}
