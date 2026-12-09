import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/env", () => ({
  env: {
    S3_BUCKET: "skillbox-test",
    S3_REGION: "us-east-1",
    S3_ENDPOINT: "http://127.0.0.1:9000",
    S3_FORCE_PATH_STYLE: true,
    S3_ACCESS_KEY_ID: "rustfsadmin",
    S3_SECRET_ACCESS_KEY: "rustfsadmin",
  },
}));

import { computeSha256Hex } from "../core/hash";
import {
  createS3BlobStoreFromEnv,
  S3BlobStore,
  type S3BlobStoreClient,
} from "./s3-blob-store";
import { BlobNotFoundError, blobObjectKey } from "./types";

const encoder = new TextEncoder();

function createMockClient(
  sendImpl: (
    command: PutObjectCommand | HeadObjectCommand | GetObjectCommand,
  ) => Promise<{ Body?: { transformToByteArray(): Promise<Uint8Array> } }>,
): S3BlobStoreClient {
  return {
    send: vi.fn(sendImpl),
    destroy: vi.fn(),
  };
}

describe("S3BlobStore", () => {
  const config = {
    bucket: "skillbox",
    region: "us-east-1",
    endpoint: "http://127.0.0.1:9000",
    forcePathStyle: true,
    credentials: {
      accessKeyId: "rustfsadmin",
      secretAccessKey: "rustfsadmin",
    },
  };

  it("puts, checks, and gets objects with content-addressed keys", async () => {
    const objects = new Map<string, Uint8Array>();
    const client = createMockClient(async (command) => {
      if (command instanceof PutObjectCommand) {
        const key = command.input.Key ?? "";
        const body = command.input.Body;
        expect(command.input.Bucket).toBe("skillbox");
        expect(body).toBeInstanceOf(Uint8Array);
        if (body instanceof Uint8Array) {
          objects.set(key, new Uint8Array(body));
        }
        return {};
      }
      if (command instanceof HeadObjectCommand) {
        const key = command.input.Key ?? "";
        if (!objects.has(key)) {
          const err = new Error("NotFound");
          err.name = "NotFound";
          throw err;
        }
        return {};
      }
      if (command instanceof GetObjectCommand) {
        const key = command.input.Key ?? "";
        const found = objects.get(key);
        if (!found) {
          const err = new Error("NoSuchKey");
          err.name = "NoSuchKey";
          throw err;
        }
        return {
          Body: {
            transformToByteArray: async () => new Uint8Array(found),
          },
        };
      }
      throw new Error("Unexpected command");
    });

    const store = new S3BlobStore(config, client);
    const bytes = encoder.encode("s3 payload");
    const sha = computeSha256Hex(bytes);
    const key = blobObjectKey(sha);

    expect(await store.has(key)).toBe(false);
    await expect(store.get(key)).rejects.toBeInstanceOf(BlobNotFoundError);

    expect(await store.put(sha, bytes)).toBe(key);
    expect(await store.has(key)).toBe(true);
    expect(await store.get(key)).toEqual(bytes);
    store.destroy();
  });

  it("rethrows non-404 errors on has() and get()", async () => {
    const client = createMockClient(async () => {
      const err = Object.assign(new Error("AccessDenied"), {
        name: "AccessDenied",
        $metadata: { httpStatusCode: 403 },
      });
      throw err;
    });

    const store = new S3BlobStore(config, client);
    await expect(store.has("blobs/aa/missing")).rejects.toThrow("AccessDenied");
    await expect(store.get("blobs/aa/missing")).rejects.toThrow("AccessDenied");
  });

  it("constructs an S3BlobStore from validated env", () => {
    const store = createS3BlobStoreFromEnv();
    expect(store).toBeInstanceOf(S3BlobStore);
    store.destroy();
  });
});
