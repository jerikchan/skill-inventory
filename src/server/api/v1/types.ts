import type { ReadPrincipal } from "~/server/skills/core";
import type { DbClient } from "~/server/skills/services";
import type { BlobStore } from "~/server/skills/storage/types";

export type V1ErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "BAD_REQUEST"
  | "CONFLICT"
  | "METHOD_NOT_ALLOWED"
  | "INTERNAL_ERROR";

export interface V1ErrorBody {
  readonly error: {
    readonly code: V1ErrorCode;
    readonly message: string;
  };
}

export interface V1SessionUser {
  readonly id: string;
  readonly role?: string | null;
}

export interface V1Session {
  readonly user: V1SessionUser;
}

export interface V1AppDeps {
  readonly db: DbClient;
  readonly blobStore: BlobStore;
  readonly allowAnonymousRead: boolean;
  readonly getSession: (headers: Headers) => Promise<V1Session | null>;
  readonly now?: () => Date;
}

export interface V1Variables {
  principal: ReadPrincipal;
}

export interface V1Env {
  Variables: V1Variables;
}
