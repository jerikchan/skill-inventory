import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { PackageValidationError } from "~/server/skills/core";
import {
  SkillboxError,
  type SkillboxErrorCode,
} from "~/server/skills/services";
import { BlobNotFoundError } from "~/server/skills/storage/types";
import type { V1ErrorBody, V1ErrorCode } from "./types";

const SKILLBOX_ERROR_STATUS: Record<SkillboxErrorCode, ContentfulStatusCode> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  BAD_REQUEST: 400,
  CONFLICT: 409,
};

export function createErrorBody(
  code: V1ErrorCode,
  message: string,
): V1ErrorBody {
  return {
    error: {
      code,
      message,
    },
  };
}

export function jsonError(
  status: ContentfulStatusCode,
  code: V1ErrorCode,
  message: string,
  headers?: Record<string, string>,
): Response {
  return Response.json(createErrorBody(code, message), {
    status,
    headers,
  });
}

export function handleV1Error(err: unknown): Response {
  if (err instanceof SkillboxError) {
    const status = SKILLBOX_ERROR_STATUS[err.code];
    return jsonError(status, err.code, err.message);
  }

  if (err instanceof PackageValidationError) {
    return jsonError(400, "BAD_REQUEST", err.message);
  }

  if (err instanceof BlobNotFoundError) {
    return jsonError(404, "NOT_FOUND", "File content not found");
  }

  if (err instanceof HTTPException) {
    const status = err.status;
    if (status === 400) {
      return jsonError(400, "BAD_REQUEST", err.message || "Bad request");
    }
    if (status === 401) {
      return jsonError(401, "UNAUTHORIZED", err.message || "Unauthorized");
    }
    if (status === 403) {
      return jsonError(403, "FORBIDDEN", err.message || "Forbidden");
    }
    if (status === 404) {
      return jsonError(404, "NOT_FOUND", err.message || "Not found");
    }
    if (status === 405) {
      return jsonError(
        405,
        "METHOD_NOT_ALLOWED",
        err.message || "Method not allowed",
      );
    }
    return jsonError(500, "INTERNAL_ERROR", "Internal server error");
  }

  return jsonError(500, "INTERNAL_ERROR", "Internal server error");
}

export function handleV1NotFound(): Response {
  return jsonError(404, "NOT_FOUND", "Route not found");
}
