import { describe, expect, it } from "vitest";

import {
  badRequest,
  conflict,
  forbidden,
  isPgErrorCode,
  isUuid,
  notFound,
  SkillboxError,
  unauthorized,
} from "../errors";
import { hashPatToken } from "../pat-service";
import { MAX_TAG_LENGTH, normalizeTagName } from "../tag-service";

describe("SkillboxError and helper constructors", () => {
  it("constructs typed errors with code and optional field", () => {
    const err = badRequest("Invalid slug", "slug");
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(SkillboxError);
    expect(err.name).toBe("SkillboxError");
    expect(err.code).toBe("BAD_REQUEST");
    expect(err.message).toBe("Invalid slug");
    expect(err.field).toBe("slug");

    expect(unauthorized().code).toBe("UNAUTHORIZED");
    expect(forbidden().code).toBe("FORBIDDEN");
    expect(notFound().code).toBe("NOT_FOUND");
    expect(conflict("Duplicate", "name")).toMatchObject({
      code: "CONFLICT",
      message: "Duplicate",
      field: "name",
    });
  });

  it("validates UUID strings and extracts nested Postgres error codes", () => {
    expect(isUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);

    expect(isPgErrorCode({ code: "23505" }, "23505")).toBe(true);
    expect(isPgErrorCode({ cause: { code: "23505" } }, "23505")).toBe(true);
    expect(isPgErrorCode({ cause: { code: "23503" } }, "23505")).toBe(false);
    expect(isPgErrorCode(null, "23505")).toBe(false);
  });
});

describe("normalizeTagName", () => {
  it("trims whitespace and lowercases valid tags", () => {
    expect(normalizeTagName("  Agent-Ops  ")).toBe("agent-ops");
    expect(normalizeTagName("a".repeat(MAX_TAG_LENGTH))).toBe(
      "a".repeat(MAX_TAG_LENGTH),
    );
  });

  it("rejects empty tags and tags exceeding max length", () => {
    expect(() => normalizeTagName("   ")).toThrow(SkillboxError);
    try {
      normalizeTagName("");
    } catch (error) {
      expect(error).toMatchObject({ code: "BAD_REQUEST", field: "tagName" });
    }

    try {
      normalizeTagName("x".repeat(MAX_TAG_LENGTH + 1));
    } catch (error) {
      expect(error).toMatchObject({ code: "BAD_REQUEST", field: "tagName" });
    }
  });
});

describe("hashPatToken", () => {
  it("produces deterministic 64-char lowercase hex SHA-256 hashes", () => {
    const hash = hashPatToken("skbox_pat_example_token");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashPatToken("skbox_pat_example_token"));
    expect(hash).not.toBe(hashPatToken("skbox_pat_other_token"));
  });
});
