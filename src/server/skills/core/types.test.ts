import { describe, expect, it } from "vitest";

import {
  DEFAULT_PACKAGE_LIMITS,
  PackageValidationError,
  compareSemver,
  parseFileMode,
  parsePackageHash,
  parseRawPatToken,
  parseRelativePosixPath,
  parseSemver,
  parseSha256Hex,
  parseSlug,
} from "./types";

function expectValidationError(
  fn: () => unknown,
  expected: { code: string; field?: string },
) {
  try {
    fn();
    expect.unreachable("Expected PackageValidationError to be thrown");
  } catch (error) {
    expect(error).toBeInstanceOf(PackageValidationError);
    if (error instanceof PackageValidationError) {
      expect(error.code).toBe(expected.code);
      if (expected.field !== undefined) {
        expect(error.field).toBe(expected.field);
      }
    }
  }
}

describe("DEFAULT_PACKAGE_LIMITS", () => {
  it("matches D1 defaults (200 files, 1 MiB per file, 5 MiB total)", () => {
    expect(DEFAULT_PACKAGE_LIMITS).toEqual({
      maxFiles: 200,
      maxFileBytes: 1024 * 1024,
      maxTotalBytes: 5 * 1024 * 1024,
    });
  });
});

describe("parseSlug", () => {
  it("accepts valid lowercase slugs up to 64 characters", () => {
    expect(parseSlug("a")).toBe("a");
    expect(parseSlug("code-review-2")).toBe("code-review-2");
    expect(parseSlug("a".repeat(64))).toBe("a".repeat(64));
  });

  it("rejects invalid slugs with field and code", () => {
    for (const bad of [
      "",
      "a".repeat(65),
      "Upper",
      "with_underscore",
      "-leading",
      "trailing-",
      "double--hyphen",
      "has space",
      123,
      null,
    ]) {
      expectValidationError(() => parseSlug(bad), {
        code: "INVALID_SLUG",
        field: "slug",
      });
    }
  });
});

describe("parseSemver and compareSemver", () => {
  it("accepts strict 3-part MAJOR.MINOR.PATCH versions", () => {
    expect(parseSemver("0.0.0")).toBe("0.0.0");
    expect(parseSemver("1.2.3")).toBe("1.2.3");
    expect(parseSemver("10.200.3000")).toBe("10.200.3000");
  });

  it("rejects leading zeros, prereleases, build metadata, and malformed versions", () => {
    for (const bad of [
      "",
      "1.0",
      "1.0.0.0",
      "v1.0.0",
      "01.0.0",
      "1.02.0",
      "1.0.03",
      "1.0.0-alpha.1",
      "1.0.0+build.1",
      "-1.0.0",
      "1.0.0 ",
      null,
    ]) {
      expectValidationError(() => parseSemver(bad), {
        code: "INVALID_SEMVER",
        field: "version",
      });
    }
  });

  it("orders semver versions numerically across major, minor, and patch", () => {
    const v = (s: string) => parseSemver(s);
    expect(compareSemver(v("1.0.0"), v("1.0.0"))).toBe(0);
    expect(compareSemver(v("2.0.0"), v("1.9.9"))).toBe(1);
    expect(compareSemver(v("1.10.0"), v("1.2.0"))).toBe(1);
    expect(compareSemver(v("1.2.10"), v("1.2.2"))).toBe(1);
    expect(compareSemver(v("0.1.0"), v("0.2.0"))).toBe(-1);
    expect(compareSemver(v("1.0.0"), v("1.0.1"))).toBe(-1);
  });
});

describe("parseSha256Hex and parsePackageHash", () => {
  const validHex = "a".repeat(64);

  it("accepts valid lowercase SHA-256 hex and package hashes", () => {
    expect(parseSha256Hex(validHex)).toBe(validHex);
    expect(parsePackageHash(`sha256:${validHex}`)).toBe(`sha256:${validHex}`);
  });

  it("rejects uppercase, wrong length, or missing prefix", () => {
    expectValidationError(() => parseSha256Hex("A".repeat(64)), {
      code: "INVALID_SHA256",
    });
    expectValidationError(() => parseSha256Hex("a".repeat(63)), {
      code: "INVALID_SHA256",
    });
    expectValidationError(() => parsePackageHash(validHex), {
      code: "INVALID_PACKAGE_HASH",
    });
    expectValidationError(() => parsePackageHash(`sha256:${"G".repeat(64)}`), {
      code: "INVALID_PACKAGE_HASH",
    });
  });
});

describe("parseRelativePosixPath", () => {
  it("accepts clean relative POSIX paths including dotfiles and UTF-8", () => {
    expect(parseRelativePosixPath("SKILL.md")).toBe("SKILL.md");
    expect(parseRelativePosixPath("scripts/run.sh")).toBe("scripts/run.sh");
    expect(parseRelativePosixPath("assets/.keep")).toBe("assets/.keep");
    expect(parseRelativePosixPath("docs/说明.md")).toBe("docs/说明.md");
  });

  it("rejects absolute paths, traversal, backslashes, empty segments, and NUL", () => {
    for (const bad of [
      "",
      "/",
      "/etc/passwd",
      "scripts/",
      "scripts//run.sh",
      ".",
      "..",
      "./SKILL.md",
      "scripts/./run.sh",
      "../escape.txt",
      "scripts/../escape.txt",
      "scripts\\run.sh",
      "scripts/run\0.sh",
      42,
    ]) {
      expectValidationError(() => parseRelativePosixPath(bad), {
        code: "INVALID_PATH",
        field: "path",
      });
    }
  });
});

describe("parseFileMode and parseRawPatToken", () => {
  it("accepts only 0644 and 0755", () => {
    expect(parseFileMode("0644")).toBe("0644");
    expect(parseFileMode("0755")).toBe("0755");
    for (const bad of ["0600", "755", "644", 644, null]) {
      expectValidationError(() => parseFileMode(bad), {
        code: "INVALID_FILE_MODE",
      });
    }
  });

  it("accepts skbox_pat_ tokens with non-empty non-whitespace suffix", () => {
    expect(parseRawPatToken("skbox_pat_abcDEF123_-")).toBe(
      "skbox_pat_abcDEF123_-",
    );
    for (const bad of [
      "",
      "skbox_pat_",
      "skbox_pat_ ",
      "skbox_pat_a b",
      "pat_abc",
      null,
    ]) {
      expectValidationError(() => parseRawPatToken(bad), {
        code: "INVALID_PAT_TOKEN",
      });
    }
  });
});
