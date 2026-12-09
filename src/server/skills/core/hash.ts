import { createHash } from "node:crypto";

import {
  parsePackageHash,
  parseSha256Hex,
  type PackageHash,
  type Sha256Hex,
  type ValidatedPackageFile,
} from "./types";

export const PACKAGE_HASH_FORMAT_VERSION = "skbox-v1";

export function compareUtf8ByteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function computeSha256Hex(bytes: Uint8Array): Sha256Hex {
  const digest = createHash("sha256").update(bytes).digest("hex");
  return parseSha256Hex(digest);
}

export function buildCanonicalManifest(
  files: readonly Pick<ValidatedPackageFile, "path" | "mode" | "sha256">[],
): string {
  const sorted = [...files].sort((a, b) =>
    compareUtf8ByteOrder(a.path, b.path),
  );
  const lines = [PACKAGE_HASH_FORMAT_VERSION];
  for (const file of sorted) {
    lines.push(`${file.mode} ${file.sha256} ${file.path}`);
  }
  return `${lines.join("\n")}\n`;
}

export function computePackageHash(
  files: readonly Pick<ValidatedPackageFile, "path" | "mode" | "sha256">[],
): PackageHash {
  const manifest = buildCanonicalManifest(files);
  const digest = createHash("sha256")
    .update(Buffer.from(manifest, "utf8"))
    .digest("hex");
  return parsePackageHash(`sha256:${digest}`);
}
