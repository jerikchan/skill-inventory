import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type * as schema from "~/server/db/schema";

export type Database = PostgresJsDatabase<typeof schema>;
export type DbTransaction = Parameters<
  Parameters<Database["transaction"]>[0]
>[0];
export type DbClient = Database | DbTransaction;

export type ServiceActor = {
  readonly userId: string;
  readonly role: "user" | "admin";
};

export type SkillMemberRole = "owner" | "collaborator";

export type SkillboxErrorCode =
  "UNAUTHORIZED" | "FORBIDDEN" | "NOT_FOUND" | "BAD_REQUEST" | "CONFLICT";

export class SkillboxError extends Error {
  readonly code: SkillboxErrorCode;
  readonly field?: string;

  constructor(code: SkillboxErrorCode, message: string, field?: string) {
    super(message);
    this.name = "SkillboxError";
    this.code = code;
    this.field = field;
  }

  static unauthorized(message = "Unauthorized", field?: string): SkillboxError {
    return new SkillboxError("UNAUTHORIZED", message, field);
  }

  static forbidden(message = "Forbidden", field?: string): SkillboxError {
    return new SkillboxError("FORBIDDEN", message, field);
  }

  static notFound(message = "Not found", field?: string): SkillboxError {
    return new SkillboxError("NOT_FOUND", message, field);
  }

  static badRequest(message: string, field?: string): SkillboxError {
    return new SkillboxError("BAD_REQUEST", message, field);
  }

  static conflict(message: string, field?: string): SkillboxError {
    return new SkillboxError("CONFLICT", message, field);
  }
}

export function unauthorized(
  message = "Unauthorized",
  field?: string,
): SkillboxError {
  return SkillboxError.unauthorized(message, field);
}

export function forbidden(
  message = "Forbidden",
  field?: string,
): SkillboxError {
  return SkillboxError.forbidden(message, field);
}

export function notFound(message = "Not found", field?: string): SkillboxError {
  return SkillboxError.notFound(message, field);
}

export function badRequest(message: string, field?: string): SkillboxError {
  return SkillboxError.badRequest(message, field);
}

export function conflict(message: string, field?: string): SkillboxError {
  return SkillboxError.conflict(message, field);
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function isPgErrorCode(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && (error as { code?: unknown }).code === code) {
    return true;
  }
  if ("cause" in error) {
    return isPgErrorCode((error as { cause?: unknown }).cause, code);
  }
  return false;
}
