// A minimal in-memory `Storage` fake for tests. Implements the slice of the Web
// Storage API our store layer touches (getItem / setItem / removeItem) plus the
// index/length surface so it satisfies the `Storage` interface. An optional
// `failOnSet` hook lets a test simulate a quota / security error on write.

export interface FakeStorageOptions {
  /** When set, every setItem throws this error (simulates quota/security). */
  readonly failOnSet?: Error;
}

export function createFakeStorage(options: FakeStorageOptions = {}): Storage {
  const map = new Map<string, string>();
  const keys = (): string[] => Array.from(map.keys());
  return {
    get length(): number {
      return map.size;
    },
    clear(): void {
      map.clear();
    },
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    key(index: number): string | null {
      return keys()[index] ?? null;
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    setItem(key: string, value: string): void {
      if (options.failOnSet) {
        throw options.failOnSet;
      }
      map.set(key, String(value));
    },
  };
}
