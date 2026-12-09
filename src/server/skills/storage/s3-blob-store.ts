import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { env } from "~/env";
import type { Sha256Hex } from "../core/types";
import { BlobNotFoundError, blobObjectKey, type BlobStore } from "./types";

export interface S3BlobStoreConfig {
  readonly bucket: string;
  readonly region: string;
  readonly endpoint?: string;
  readonly forcePathStyle?: boolean;
  readonly credentials: {
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
  };
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  if ("name" in error) {
    const name = error.name;
    if (name === "NotFound" || name === "NoSuchKey") {
      return true;
    }
  }
  if ("$metadata" in error) {
    const metadata = error.$metadata;
    if (
      typeof metadata === "object" &&
      metadata !== null &&
      "httpStatusCode" in metadata &&
      metadata.httpStatusCode === 404
    ) {
      return true;
    }
  }
  return false;
}

export interface S3BlobStoreClient {
  send(command: PutObjectCommand): Promise<unknown>;
  send(command: HeadObjectCommand): Promise<unknown>;
  send(command: GetObjectCommand): Promise<{
    readonly Body?: { transformToByteArray(): Promise<Uint8Array> };
  }>;
  destroy(): void;
}

export class S3BlobStore implements BlobStore {
  private readonly client: S3BlobStoreClient;
  private readonly bucket: string;

  constructor(config: S3BlobStoreConfig, client?: S3BlobStoreClient) {
    this.bucket = config.bucket;
    this.client =
      client ??
      new S3Client({
        region: config.region,
        ...(config.endpoint ? { endpoint: config.endpoint } : {}),
        forcePathStyle: config.forcePathStyle ?? false,
        credentials: {
          accessKeyId: config.credentials.accessKeyId,
          secretAccessKey: config.credentials.secretAccessKey,
        },
      });
  }

  async put(sha256: Sha256Hex, content: Uint8Array): Promise<string> {
    const objectKey = blobObjectKey(sha256);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: objectKey,
        Body: content,
        ContentType: "application/octet-stream",
        ContentLength: content.byteLength,
      }),
    );
    return objectKey;
  }

  async get(objectKey: string): Promise<Uint8Array> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
        }),
      );
      if (!response.Body) {
        throw new Error(`S3 object "${objectKey}" returned an empty body`);
      }
      return await response.Body.transformToByteArray();
    } catch (error) {
      if (isNotFoundError(error)) {
        throw new BlobNotFoundError(objectKey);
      }
      throw error;
    }
  }

  async has(objectKey: string): Promise<boolean> {
    try {
      await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: objectKey,
        }),
      );
      return true;
    } catch (error) {
      if (isNotFoundError(error)) {
        return false;
      }
      throw error;
    }
  }

  destroy(): void {
    this.client.destroy();
  }
}

export function createS3BlobStoreFromEnv(): S3BlobStore {
  return new S3BlobStore({
    bucket: env.S3_BUCKET,
    region: env.S3_REGION,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
  });
}
