import type { Sha256Hex } from "../core/types";
import { BlobNotFoundError, blobObjectKey, type BlobStore } from "./types";

export class InMemoryBlobStore implements BlobStore {
  private readonly objects = new Map<string, Uint8Array>();

  async put(sha256: Sha256Hex, content: Uint8Array): Promise<string> {
    const key = blobObjectKey(sha256);
    this.objects.set(key, new Uint8Array(content));
    return key;
  }

  async get(objectKey: string): Promise<Uint8Array> {
    const stored = this.objects.get(objectKey);
    if (!stored) {
      throw new BlobNotFoundError(objectKey);
    }
    return new Uint8Array(stored);
  }

  async has(objectKey: string): Promise<boolean> {
    return this.objects.has(objectKey);
  }

  get size(): number {
    return this.objects.size;
  }

  clear(): void {
    this.objects.clear();
  }
}
