export type Brand<T, Name extends string> = T & { readonly __brand: Name };

export type Slug = Brand<string, "Slug">;
export type Semver = Brand<string, "Semver">;
export type Sha256Hex = Brand<string, "Sha256Hex">;
export type PackageHash = Brand<`sha256:${string}`, "PackageHash">;
export type RelativePosixPath = Brand<string, "RelativePosixPath">;
export type FileMode = "0644" | "0755";
export type RawPatToken = Brand<`skbox_pat_${string}`, "RawPatToken">;

export type ReadPrincipal =
  | {
      readonly kind: "user";
      readonly userId: string;
      readonly role: "user" | "admin";
    }
  | {
      readonly kind: "pat";
      readonly tokenId: string;
      readonly userId: string;
    }
  | { readonly kind: "anonymous" };

export type WriteActor = {
  readonly userId: string;
  readonly role: "user" | "admin";
};

export type SkillLifecycle =
  | { readonly status: "active" }
  | {
      readonly status: "archived";
      readonly archivedAt: Date;
      readonly archivedBy: string;
    };

export type SkillVersionModel =
  | {
      readonly status: "draft";
      readonly id: string;
      readonly skillId: string;
      readonly version: Semver | null;
      readonly draftOwnerId: string;
      readonly packageHash: null;
    }
  | {
      readonly status: "published";
      readonly id: string;
      readonly skillId: string;
      readonly version: Semver;
      readonly packageHash: PackageHash;
      readonly publishedBy: string;
      readonly publishedAt: Date;
    }
  | {
      readonly status: "deprecated";
      readonly id: string;
      readonly skillId: string;
      readonly version: Semver;
      readonly packageHash: PackageHash;
      readonly publishedBy: string;
      readonly publishedAt: Date;
      readonly deprecatedBy: string;
      readonly deprecatedAt: Date;
    };

export interface SkillFrontmatter {
  readonly name: Slug;
  readonly description: string;
  readonly license?: unknown;
  readonly "allowed-tools"?: unknown;
  readonly metadata?: unknown;
}

export interface PackageLimits {
  readonly maxFiles: number;
  readonly maxFileBytes: number;
  readonly maxTotalBytes: number;
}

export const DEFAULT_PACKAGE_LIMITS: PackageLimits = {
  maxFiles: 200,
  maxFileBytes: 1024 * 1024,
  maxTotalBytes: 5 * 1024 * 1024,
};

export interface PackageFileInput {
  readonly path: string;
  readonly mode: FileMode;
  readonly content: Uint8Array;
}

export interface ValidatedPackageFile {
  readonly path: RelativePosixPath;
  readonly mode: FileMode;
  readonly sha256: Sha256Hex;
  readonly sizeBytes: number;
  readonly content: Uint8Array;
}

export interface ValidatedSkillPackage {
  readonly frontmatter: SkillFrontmatter;
  readonly files: readonly [ValidatedPackageFile, ...ValidatedPackageFile[]];
  readonly totalBytes: number;
  readonly packageHash: PackageHash;
}

export type PackageValidationErrorCode =
  | "INVALID_SLUG"
  | "INVALID_SEMVER"
  | "INVALID_SHA256"
  | "INVALID_PACKAGE_HASH"
  | "INVALID_PATH"
  | "INVALID_FILE_MODE"
  | "INVALID_PAT_TOKEN"
  | "EMPTY_PACKAGE"
  | "MISSING_SKILL_MD"
  | "INVALID_FRONTMATTER"
  | "SLUG_MISMATCH"
  | "DUPLICATE_PATH"
  | "CASE_COLLISION"
  | "TOO_MANY_FILES"
  | "FILE_TOO_LARGE"
  | "PACKAGE_TOO_LARGE"
  | "INVALID_ZIP"
  | "SYMLINK_NOT_ALLOWED"
  | "EMPTY_DIRECTORY_NOT_ALLOWED";

export class PackageValidationError extends Error {
  readonly code: PackageValidationErrorCode;
  readonly field: string;

  constructor(
    code: PackageValidationErrorCode,
    field: string,
    message: string,
  ) {
    super(message);
    this.name = "PackageValidationError";
    this.code = code;
    this.field = field;
  }
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const PACKAGE_HASH_RE = /^sha256:[0-9a-f]{64}$/;
const PAT_PREFIX = "skbox_pat_";

export function parseSlug(input: unknown, field = "slug"): Slug {
  if (
    typeof input !== "string" ||
    input.length < 1 ||
    input.length > 64 ||
    !SLUG_RE.test(input)
  ) {
    throw new PackageValidationError(
      "INVALID_SLUG",
      field,
      `Invalid slug: must be 1-64 lowercase alphanumeric characters separated by single hyphens`,
    );
  }
  return input as Slug;
}

export function parseSemver(input: unknown, field = "version"): Semver {
  if (typeof input !== "string" || !SEMVER_RE.test(input)) {
    throw new PackageValidationError(
      "INVALID_SEMVER",
      field,
      `Invalid semver: must be strict MAJOR.MINOR.PATCH without leading zeros or suffixes`,
    );
  }
  return input as Semver;
}

export function compareSemver(a: Semver, b: Semver): -1 | 0 | 1 {
  const partsA = a.split(".").map((segment) => BigInt(segment));
  const partsB = b.split(".").map((segment) => BigInt(segment));
  for (let i = 0; i < 3; i += 1) {
    const partA = partsA[i] ?? 0n;
    const partB = partsB[i] ?? 0n;
    if (partA < partB) return -1;
    if (partA > partB) return 1;
  }
  return 0;
}

export function parseSha256Hex(input: unknown, field = "sha256"): Sha256Hex {
  if (typeof input !== "string" || !SHA256_HEX_RE.test(input)) {
    throw new PackageValidationError(
      "INVALID_SHA256",
      field,
      `Invalid SHA-256 hex digest: must be 64 lowercase hexadecimal characters`,
    );
  }
  return input as Sha256Hex;
}

export function parsePackageHash(
  input: unknown,
  field = "packageHash",
): PackageHash {
  if (typeof input !== "string" || !PACKAGE_HASH_RE.test(input)) {
    throw new PackageValidationError(
      "INVALID_PACKAGE_HASH",
      field,
      `Invalid package hash: must match sha256:<64 lowercase hex>`,
    );
  }
  return input as PackageHash;
}

export function parseRelativePosixPath(
  input: unknown,
  field = "path",
): RelativePosixPath {
  if (typeof input !== "string" || input.length === 0) {
    throw new PackageValidationError(
      "INVALID_PATH",
      field,
      `Invalid path: must be a non-empty relative POSIX path`,
    );
  }
  if (input.includes("\0")) {
    throw new PackageValidationError(
      "INVALID_PATH",
      field,
      `Invalid path "${input}": NUL bytes are not allowed`,
    );
  }
  if (input.includes("\\")) {
    throw new PackageValidationError(
      "INVALID_PATH",
      field,
      `Invalid path "${input}": backslashes are not allowed`,
    );
  }
  if (input.startsWith("/") || input.endsWith("/")) {
    throw new PackageValidationError(
      "INVALID_PATH",
      field,
      `Invalid path "${input}": leading or trailing slashes are not allowed`,
    );
  }
  const segments = input.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new PackageValidationError(
        "INVALID_PATH",
        field,
        `Invalid path "${input}": contains forbidden segment "${segment}"`,
      );
    }
  }
  return input as RelativePosixPath;
}

export function parseFileMode(input: unknown, field = "mode"): FileMode {
  if (input !== "0644" && input !== "0755") {
    throw new PackageValidationError(
      "INVALID_FILE_MODE",
      field,
      `Invalid file mode: must be "0644" or "0755"`,
    );
  }
  return input;
}

export function parseRawPatToken(input: unknown, field = "token"): RawPatToken {
  if (typeof input !== "string" || !input.startsWith(PAT_PREFIX)) {
    throw new PackageValidationError(
      "INVALID_PAT_TOKEN",
      field,
      `Invalid PAT token: must start with "${PAT_PREFIX}"`,
    );
  }
  const suffix = input.slice(PAT_PREFIX.length);
  if (suffix.length === 0 || /\s/.test(suffix)) {
    throw new PackageValidationError(
      "INVALID_PAT_TOKEN",
      field,
      `Invalid PAT token: token suffix must be non-empty without whitespace`,
    );
  }
  return input as RawPatToken;
}
