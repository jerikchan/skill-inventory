import { describe, expect, it } from "vitest";

import { computeSha256Hex } from "../core/hash";
import { InMemoryBlobStore } from "./memory-blob-store";
import { BlobNotFoundError, blobObjectKey } from "./types";

const encoder = new TextEncoder();

describe("blobObjectKey and InMemoryBlobStore", () => {
  it("formats sharded content-addressed object keys", () => {
    const sha = computeSha256Hex(encoder.encode("hello\n"));
    expect(blobObjectKey(sha)).toBe(`blobs/${sha.slice(0, 2)}/${sha}`);
  });

  it("supports put, has, get, idempotent overwrites, defensive copies, and missing key errors", async () => {
    const store = new InMemoryBlobStore();
    const content = encoder.encode("immutable blob bytes");
    const sha = computeSha256Hex(content);
    const expectedKey = blobObjectKey(sha);

    expect(await store.has(expectedKey)).toBe(false);
    await expect(store.get(expectedKey)).rejects.toBeInstanceOf(
      BlobNotFoundError,
    );

    const key1 = await store.put(sha, content);
    const key2 = await store.put(sha, content);
    expect(key1).toBe(expectedKey);
    expect(key2).toBe(expectedKey);
    expect(store.size).toBe(1);
    expect(await store.has(expectedKey)).toBe(true);

    content[0] = 0x00;
    const fetched = await store.get(expectedKey);
    expect(fetched).toEqual(encoder.encode("immutable blob bytes"));

    fetched[0] = 0x00;
    expect(await store.get(expectedKey)).toEqual(
      encoder.encode("immutable blob bytes"),
    );

    store.clear();
    expect(store.size).toBe(0);
    expect(await store.has(expectedKey)).toBe(false);
  });
});
