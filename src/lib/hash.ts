// Deterministic, dependency-free hashing for content-based identity (spec §6.1).
// This is for dedup, not security: a small non-cryptographic hash is sufficient.

import type { ContentHash } from "../domain/types.ts";

/**
 * cyrb53: a fast, well-distributed non-cryptographic 53-bit string hash.
 * Deterministic for a given (str, seed). Returns a non-negative integer.
 */
export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * Produce a deterministic JSON-like string for any value:
 * - object keys are sorted recursively, so key insertion order is irrelevant;
 * - object properties whose value is `undefined` are OMITTED, so a missing
 *   field and an explicit `undefined` canonicalize identically;
 * - arrays preserve order and length; `undefined`/holes serialize as `null`
 *   (matching JSON semantics) so they remain positional;
 * - `null`, numbers, strings, booleans serialize as in JSON.
 *
 * This is the determinism backbone: equal content => equal canonical string.
 */
export function canonicalize(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    const parts = value.map((element) => (element === undefined ? "null" : canonicalize(element)));
    return `[${parts.join(",")}]`;
  }
  const type = typeof value;
  if (type === "object") {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const child = record[key];
      if (child === undefined) {
        continue; // omit undefined properties => missing === explicit undefined
      }
      parts.push(`${JSON.stringify(key)}:${canonicalize(child)}`);
    }
    return `{${parts.join(",")}}`;
  }
  if (type === "string" || type === "number" || type === "boolean") {
    return JSON.stringify(value);
  }
  // undefined / function / symbol at the top level: no meaningful content.
  return "null";
}

/** Encode an arbitrary string as a stable branded ContentHash (base36 of cyrb53). */
export function toContentHash(str: string): ContentHash {
  return cyrb53(str).toString(36) as ContentHash;
}
