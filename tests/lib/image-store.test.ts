// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createImageStore } from "../../src/lib/image-store.ts";
import { createFakeIndexedDB } from "../fakes/indexed-db.ts";

function makeBlob(text: string): Blob {
  return new Blob([text], { type: "image/png" });
}

async function bytes(blob: Blob): Promise<string> {
  return await blob.text();
}

describe("image-store", () => {
  it("round-trips a blob: put then get returns the same bytes", async () => {
    const store = createImageStore(createFakeIndexedDB());
    const blob = makeBlob("pixels-1");
    await store.put("ex-1", blob);
    const got = await store.get("ex-1");
    expect(got).toBeInstanceOf(Blob);
    expect(got && (await bytes(got))).toBe("pixels-1");
  });

  it("returns undefined for a missing key (no throw)", async () => {
    const store = createImageStore(createFakeIndexedDB());
    const got = await store.get("nope");
    expect(got).toBeUndefined();
  });

  it("delete removes a stored blob", async () => {
    const store = createImageStore(createFakeIndexedDB());
    await store.put("ex-1", makeBlob("pixels-1"));
    await store.delete("ex-1");
    expect(await store.get("ex-1")).toBeUndefined();
  });

  it("overwrites the same id with new bytes", async () => {
    const store = createImageStore(createFakeIndexedDB());
    await store.put("ex-1", makeBlob("first"));
    await store.put("ex-1", makeBlob("second"));
    const got = await store.get("ex-1");
    expect(got && (await bytes(got))).toBe("second");
  });
});
