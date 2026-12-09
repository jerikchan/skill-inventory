import type { Sha256Hex } from "../core/types";

export interface BlobStore {
  put(sha256: Sha256Hex, content: Uint8Array): Promise<string>;
  get(objectKey: string): Promise<Uint8Array>;
  has(objectKey: string): Promise<boolean>;
}

export class BlobNotFoundError extends Error {
  readonly objectKey: string;

  constructor(objectKey: string) {
    super(`Blob not found: ${objectKey}`);
    this.name = "BlobNotFoundError";
    this.objectKey = objectKey;
  }
}

export function blobObjectKey(sha256: Sha256Hex): string {
  return `blobs/${sha256.slice(0, 2)}/${sha256}`;
}
