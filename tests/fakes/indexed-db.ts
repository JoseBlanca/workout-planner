// A tiny hand-rolled in-memory IndexedDB fake implementing only the slice the
// image-store module uses: open (with onupgradeneeded/onsuccess), a single
// object store, and request-based put/get/delete on a transaction. It mimics the
// event-driven IDB API closely enough to exercise the real production code path
// without a real browser or `fake-indexeddb`.

type RequestHandler = ((this: unknown, ev: unknown) => void) | null;

class FakeRequest<T> {
  onsuccess: RequestHandler = null;
  onerror: RequestHandler = null;
  result: T | undefined = undefined;
  error: Error | null = null;

  succeed(result: T): void {
    this.result = result;
    queueMicrotask(() => this.onsuccess?.call(this, { target: this }));
  }

  fail(error: Error): void {
    this.error = error;
    queueMicrotask(() => this.onerror?.call(this, { target: this }));
  }
}

class FakeObjectStore {
  private readonly map: Map<IDBValidKey, unknown>;

  constructor(map: Map<IDBValidKey, unknown>) {
    this.map = map;
  }

  put(value: unknown, key: IDBValidKey): FakeRequest<IDBValidKey> {
    const req = new FakeRequest<IDBValidKey>();
    this.map.set(key, value);
    req.succeed(key);
    return req;
  }

  get(key: IDBValidKey): FakeRequest<unknown> {
    const req = new FakeRequest<unknown>();
    req.succeed(this.map.has(key) ? this.map.get(key) : undefined);
    return req;
  }

  delete(key: IDBValidKey): FakeRequest<undefined> {
    const req = new FakeRequest<undefined>();
    this.map.delete(key);
    req.succeed(undefined);
    return req;
  }
}

class FakeTransaction {
  oncomplete: RequestHandler = null;
  onerror: RequestHandler = null;

  private readonly map: Map<IDBValidKey, unknown>;
  private readonly known: ReadonlySet<string>;

  constructor(map: Map<IDBValidKey, unknown>, known: ReadonlySet<string>) {
    this.map = map;
    this.known = known;
    // Signal completion after the current microtask batch (requests resolve first).
    queueMicrotask(() => queueMicrotask(() => this.oncomplete?.call(this, { target: this })));
  }

  objectStore(name: string): FakeObjectStore {
    if (!this.known.has(name)) {
      throw new Error(`NotFoundError: object store "${name}" not found`);
    }
    return new FakeObjectStore(this.map);
  }
}

class FakeDatabase {
  readonly objectStoreNames: { contains(name: string): boolean };
  private readonly stores = new Set<string>();
  private readonly data = new Map<IDBValidKey, unknown>();

  constructor() {
    this.objectStoreNames = { contains: (name: string) => this.stores.has(name) };
  }

  createObjectStore(name: string): void {
    this.stores.add(name);
  }

  transaction(_storeNames: string | string[], _mode?: IDBTransactionMode): FakeTransaction {
    return new FakeTransaction(this.data, this.stores);
  }

  close(): void {
    /* no-op for the fake */
  }
}

class FakeOpenRequest extends FakeRequest<FakeDatabase> {
  onupgradeneeded: RequestHandler = null;
}

export function createFakeIndexedDB(): IDBFactory {
  // One shared db instance per factory, like a real named database.
  const db = new FakeDatabase();
  let opened = false;

  const factory = {
    open(_name: string, _version?: number): FakeOpenRequest {
      const req = new FakeOpenRequest();
      queueMicrotask(() => {
        if (!opened) {
          opened = true;
          req.result = db;
          req.onupgradeneeded?.call(req, { target: req });
        }
        req.result = db;
        req.onsuccess?.call(req, { target: req });
      });
      return req;
    },
    deleteDatabase(_name: string): FakeRequest<undefined> {
      const req = new FakeRequest<undefined>();
      req.succeed(undefined);
      return req;
    },
    // The image-store only uses `open`; cmp is part of the interface but unused.
    cmp(_a: unknown, _b: unknown): number {
      return 0;
    },
    databases(): Promise<IDBDatabaseInfo[]> {
      return Promise.resolve([]);
    },
  };
  // The fake intentionally implements only the slice used by image-store.
  return factory as unknown as IDBFactory;
}
