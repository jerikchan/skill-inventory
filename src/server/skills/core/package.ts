import { parse as parseYaml } from "yaml";

import {
  compareUtf8ByteOrder,
  computePackageHash,
  computeSha256Hex,
} from "./hash";
import {
  DEFAULT_PACKAGE_LIMITS,
  PackageValidationError,
  parseFileMode,
  parseRelativePosixPath,
  parseSlug,
  type PackageFileInput,
  type PackageLimits,
  type RelativePosixPath,
  type SkillFrontmatter,
  type Slug,
  type ValidatedPackageFile,
  type ValidatedSkillPackage,
} from "./types";

const MAX_DESCRIPTION_LENGTH = 1024;
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseSkillFrontmatter(rawBytes: Uint8Array): SkillFrontmatter {
  let content: string;
  try {
    content = STRICT_UTF8_DECODER.decode(rawBytes);
  } catch {
    throw new PackageValidationError(
      "INVALID_FRONTMATTER",
      "SKILL.md",
      "SKILL.md must be valid UTF-8",
    );
  }

  const match = FRONTMATTER_RE.exec(content);
  if (!match?.[1]) {
    throw new PackageValidationError(
      "INVALID_FRONTMATTER",
      "frontmatter",
      "SKILL.md must start with YAML frontmatter delimited by ---",
    );
  }

  let parsed: unknown;
  try {
    parsed = parseYaml(match[1]);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid YAML";
    throw new PackageValidationError(
      "INVALID_FRONTMATTER",
      "frontmatter",
      `Failed to parse SKILL.md YAML frontmatter: ${detail}`,
    );
  }

  if (!isRecord(parsed)) {
    throw new PackageValidationError(
      "INVALID_FRONTMATTER",
      "frontmatter",
      "SKILL.md frontmatter must be a YAML mapping",
    );
  }

  const name = parseSlug(parsed.name, "frontmatter.name");

  const rawDescription = parsed.description;
  if (
    typeof rawDescription !== "string" ||
    rawDescription.trim().length === 0 ||
    rawDescription.length > MAX_DESCRIPTION_LENGTH
  ) {
    throw new PackageValidationError(
      "INVALID_FRONTMATTER",
      "frontmatter.description",
      `frontmatter.description must be a non-empty string of at most ${MAX_DESCRIPTION_LENGTH} characters`,
    );
  }

  return {
    name,
    description: rawDescription,
    ...(Object.hasOwn(parsed, "license") && parsed.license !== undefined
      ? { license: parsed.license }
      : {}),
    ...(Object.hasOwn(parsed, "allowed-tools") &&
    parsed["allowed-tools"] !== undefined
      ? { "allowed-tools": parsed["allowed-tools"] }
      : {}),
    ...(Object.hasOwn(parsed, "metadata") && parsed.metadata !== undefined
      ? { metadata: parsed.metadata }
      : {}),
  };
}

export function validateSkillPackage(args: {
  readonly expectedSlug: Slug;
  readonly files: readonly PackageFileInput[];
  readonly limits?: PackageLimits;
}): ValidatedSkillPackage {
  const limits = args.limits ?? DEFAULT_PACKAGE_LIMITS;

  if (args.files.length === 0) {
    throw new PackageValidationError(
      "EMPTY_PACKAGE",
      "files",
      "Skill package must contain at least one file",
    );
  }

  if (args.files.length > limits.maxFiles) {
    throw new PackageValidationError(
      "TOO_MANY_FILES",
      "files",
      `Skill package contains ${args.files.length} files, exceeding limit of ${limits.maxFiles}`,
    );
  }

  const seenExact = new Set<string>();
  const seenLower = new Map<string, RelativePosixPath>();
  const validated: ValidatedPackageFile[] = [];
  let totalBytes = 0;
  let skillMd: ValidatedPackageFile | undefined;

  for (const input of args.files) {
    const path = parseRelativePosixPath(input.path, "path");
    const mode = parseFileMode(input.mode, "mode");

    if (seenExact.has(path)) {
      throw new PackageValidationError(
        "DUPLICATE_PATH",
        "path",
        `Duplicate file path "${path}"`,
      );
    }

    const lower = path.toLowerCase();
    const colliding = seenLower.get(lower);
    if (colliding !== undefined) {
      throw new PackageValidationError(
        "CASE_COLLISION",
        "path",
        `Case-colliding file paths "${colliding}" and "${path}"`,
      );
    }

    seenExact.add(path);
    seenLower.set(lower, path);

    const sizeBytes = input.content.byteLength;
    if (sizeBytes > limits.maxFileBytes) {
      throw new PackageValidationError(
        "FILE_TOO_LARGE",
        path,
        `File "${path}" is ${sizeBytes} bytes, exceeding limit of ${limits.maxFileBytes} bytes`,
      );
    }

    totalBytes += sizeBytes;
    if (totalBytes > limits.maxTotalBytes) {
      throw new PackageValidationError(
        "PACKAGE_TOO_LARGE",
        "files",
        `Total package size ${totalBytes} bytes exceeds limit of ${limits.maxTotalBytes} bytes`,
      );
    }

    const file: ValidatedPackageFile = {
      path,
      mode,
      sha256: computeSha256Hex(input.content),
      sizeBytes,
      content: input.content,
    };

    validated.push(file);
    if (path === "SKILL.md") {
      skillMd = file;
    }
  }

  if (!skillMd) {
    throw new PackageValidationError(
      "MISSING_SKILL_MD",
      "SKILL.md",
      "Skill package must include a root SKILL.md file",
    );
  }

  const frontmatter = parseSkillFrontmatter(skillMd.content);
  if (frontmatter.name !== args.expectedSlug) {
    throw new PackageValidationError(
      "SLUG_MISMATCH",
      "frontmatter.name",
      `frontmatter.name "${frontmatter.name}" does not match expected slug "${args.expectedSlug}"`,
    );
  }

  validated.sort((a, b) => compareUtf8ByteOrder(a.path, b.path));
  const [first, ...rest] = validated;
  if (!first) {
    throw new PackageValidationError(
      "EMPTY_PACKAGE",
      "files",
      "Skill package must contain at least one file",
    );
  }

  const sortedFiles: readonly [
    ValidatedPackageFile,
    ...ValidatedPackageFile[],
  ] = [first, ...rest];
  const packageHash = computePackageHash(sortedFiles);

  return {
    frontmatter,
    files: sortedFiles,
    totalBytes,
    packageHash,
  };
}
