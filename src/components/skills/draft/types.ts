export type FileMode = "0644" | "0755";

export interface DraftEditorFile {
  path: string;
  mode: FileMode;
  content: string;
  encoding: "utf8" | "base64";
  isBinary: boolean;
  sizeBytes?: number;
  sha256?: string;
}

export interface WorkbenchUser {
  id: string;
  name: string;
  email: string;
  role: "user" | "admin";
}

export interface InlineServerError {
  message: string;
  field?: string | null;
  validationCode?: string | null;
}

interface TRPCErrorLike {
  message?: string;
  data?: {
    field?: string | null;
    validationCode?: string | null;
    zodError?: {
      fieldErrors?: Record<string, string[] | undefined>;
      formErrors?: string[];
    } | null;
  } | null;
}

export function extractTrpcError(error: unknown): InlineServerError {
  if (typeof error === "object" && error !== null) {
    const err = error as TRPCErrorLike;
    const zodErrors = err.data?.zodError;
    if (zodErrors) {
      const fieldEntries = Object.entries(zodErrors.fieldErrors ?? {}).filter(
        (entry): entry is [string, string[]] =>
          Array.isArray(entry[1]) && entry[1].length > 0,
      );
      const firstField = fieldEntries[0];
      if (firstField?.[1][0]) {
        return {
          message: firstField[1][0],
          field: firstField[0],
        };
      }
      const firstFormError = zodErrors.formErrors?.[0];
      if (firstFormError) {
        return { message: firstFormError };
      }
    }

    return {
      message:
        typeof err.message === "string" && err.message.length > 0
          ? err.message
          : "Request failed",
      field: err.data?.field ?? null,
      validationCode: err.data?.validationCode ?? null,
    };
  }

  return {
    message: error instanceof Error ? error.message : "Request failed",
  };
}

export function buildStarterSkillMd(slug: string, displayName: string): string {
  const safeName = displayName.trim() || slug;
  return [
    "---",
    `name: ${slug}`,
    `description: Describe what ${safeName} does and when agents should use it.`,
    "---",
    "",
    `# ${safeName}`,
    "",
    "Add instructions, workflows, and usage examples for this skill.",
    "",
  ].join("\n");
}

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export function comparePosixPaths(a: string, b: string): number {
  if (a === "SKILL.md" && b !== "SKILL.md") return -1;
  if (b === "SKILL.md" && a !== "SKILL.md") return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

interface ParsedSemverParts {
  major: number;
  minor: number;
  patch: number;
}

function parseSemverParts(version: string): ParsedSemverParts | null {
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  return { major, minor, patch };
}

export function findHighestSemver(versions: readonly string[]): string | null {
  let highest: { raw: string; parts: ParsedSemverParts } | null = null;

  for (const raw of versions) {
    const parts = parseSemverParts(raw);
    if (!parts) continue;
    if (
      highest === null ||
      parts.major > highest.parts.major ||
      (parts.major === highest.parts.major &&
        parts.minor > highest.parts.minor) ||
      (parts.major === highest.parts.major &&
        parts.minor === highest.parts.minor &&
        parts.patch > highest.parts.patch)
    ) {
      highest = { raw, parts };
    }
  }

  return highest?.raw ?? null;
}

export function suggestNextVersion(highestVersion: string | null): string {
  if (!highestVersion) return "1.0.0";
  const parts = parseSemverParts(highestVersion);
  if (!parts) return "1.0.0";
  return `${parts.major}.${parts.minor}.${parts.patch + 1}`;
}

export function computeFileBytes(file: DraftEditorFile): number {
  if (file.isBinary) {
    if (typeof file.sizeBytes === "number") return file.sizeBytes;
    const compact = file.content.replace(/\s+/g, "");
    const padding = compact.endsWith("==") ? 2 : compact.endsWith("=") ? 1 : 0;
    return Math.max(0, Math.floor((compact.length * 3) / 4) - padding);
  }
  return utf8ByteLength(file.content);
}
