// IndexedDB wrapper for pasted exercise image blobs (spec §6.1).
//
// Pasted images can be large, so their bytes live in IndexedDB keyed by exercise
// id, while the lightweight JSON entities stay in localStorage (`store.ts`).
//
// The `IDBFactory` is injected (defaulting to the browser `globalThis.indexedDB`)
// so tests drive a small hand-rolled in-memory fake — we depend on no global IDB
// and add no `fake-indexeddb` dependency. Production code uses the real built-in.

const DB_NAME = "workout-planner";
const DB_VERSION = 1;
const STORE_NAME = "exercise-images";

/** Thin async API over IndexedDB for image blobs keyed by exercise id. */
export interface ImageStore {
  put(id: string, blob: Blob): Promise<void>;
  /** Resolves to the stored blob, or `undefined` if the key is absent. */
  get(id: string): Promise<Blob | undefined>;
  delete(id: string): Promise<void>;
}

function openDb(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (): void => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = (): void => resolve(request.result);
    request.onerror = (): void => reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

/**
 * Run `work` against the image object store inside a transaction, resolving with
 * the value extracted from the request once the transaction completes.
 */
function withStore<T>(
  factory: IDBFactory,
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest,
  extract: (request: IDBRequest) => T,
): Promise<T> {
  return openDb(factory).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const request = work(tx.objectStore(STORE_NAME));
        let value: T;
        request.onsuccess = (): void => {
          value = extract(request);
        };
        request.onerror = (): void =>
          reject(request.error ?? new Error("IndexedDB request failed"));
        tx.oncomplete = (): void => {
          db.close();
          resolve(value);
        };
        tx.onerror = (): void => reject(tx.error ?? new Error("IndexedDB transaction failed"));
      }),
  );
}

/** Create an image store backed by the given IDB factory (default: browser's). */
export function createImageStore(factory: IDBFactory = globalThis.indexedDB): ImageStore {
  return {
    put(id: string, blob: Blob): Promise<void> {
      return withStore(
        factory,
        "readwrite",
        (store) => store.put(blob, id),
        () => undefined,
      );
    },
    get(id: string): Promise<Blob | undefined> {
      return withStore(
        factory,
        "readonly",
        (store) => store.get(id),
        (request) => {
          const result = request.result;
          return result instanceof Blob ? result : undefined;
        },
      );
    },
    delete(id: string): Promise<void> {
      return withStore(
        factory,
        "readwrite",
        (store) => store.delete(id),
        () => undefined,
      );
    },
  };
}
