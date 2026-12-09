import JSZip from "jszip";

import { compareUtf8ByteOrder } from "./hash";
import {
  DEFAULT_PACKAGE_LIMITS,
  PackageValidationError,
  parseRelativePosixPath,
  type FileMode,
  type PackageFileInput,
  type PackageLimits,
  type RelativePosixPath,
  type ValidatedPackageFile,
} from "./types";

const DETERMINISTIC_ZIP_DATE = new Date(0);
const UNIX_FILE_TYPE_MASK = 0o170000;
const UNIX_SYMLINK_TYPE = 0o120000;
const UNIX_EXEC_BITS = 0o111;
const UNIX_MADE_BY = 3;
const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIR_SIGNATURE = 0x02014b50;
const MAX_ZIP_COMMENT_BYTES = 65535;
const EOCD_MIN_BYTES = 22;
const UTF8_DECODER = new TextDecoder("utf-8");

interface RawCentralDirEntry {
  readonly rawName: string;
  readonly isDir: boolean;
  readonly unixPermissions: number | null;
}

function parseUnixPermissions(
  raw: number | string | null | undefined,
): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string" && /^[0-7]+$/.test(raw)) {
    return Number.parseInt(raw, 8);
  }
  return null;
}

function isSymlinkMode(unixPermissions: number | null): boolean {
  return (
    unixPermissions !== null &&
    (unixPermissions & UNIX_FILE_TYPE_MASK) === UNIX_SYMLINK_TYPE
  );
}

function toFileMode(unixPermissions: number | null): FileMode {
  return unixPermissions !== null && (unixPermissions & UNIX_EXEC_BITS) !== 0
    ? "0755"
    : "0644";
}

function isIgnoredMacOsPath(rawName: string, isDir: boolean): boolean {
  if (
    rawName.length === 0 ||
    rawName.startsWith("/") ||
    rawName.includes("\\") ||
    rawName.includes("\0")
  ) {
    return false;
  }
  const normalized =
    isDir && rawName.endsWith("/") ? rawName.slice(0, -1) : rawName;
  if (normalized.length === 0) return false;
  const segments = normalized.split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") {
      return false;
    }
  }
  if (segments[0] === "__MACOSX") {
    return true;
  }
  return !isDir && segments[segments.length - 1] === ".DS_Store";
}

function validateEntryPath(rawName: string, isDir: boolean): RelativePosixPath {
  if (isDir) {
    const trimmed = rawName.endsWith("/") ? rawName.slice(0, -1) : rawName;
    return parseRelativePosixPath(trimmed, "path");
  }
  return parseRelativePosixPath(rawName, "path");
}

function scanCentralDirectory(
  zipBytes: Uint8Array,
): RawCentralDirEntry[] | null {
  if (zipBytes.byteLength < EOCD_MIN_BYTES) {
    return null;
  }
  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength,
  );
  const minOffset = Math.max(
    0,
    zipBytes.byteLength - EOCD_MIN_BYTES - MAX_ZIP_COMMENT_BYTES,
  );
  let eocdOffset = -1;
  for (let i = zipBytes.byteLength - EOCD_MIN_BYTES; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    return null;
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  if (
    entryCount === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    return null;
  }
  if (cdOffset + cdSize > eocdOffset) {
    return null;
  }

  const entries: RawCentralDirEntry[] = [];
  let cursor = cdOffset;
  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      return null;
    }
    if (view.getUint32(cursor, true) !== CENTRAL_DIR_SIGNATURE) {
      return null;
    }
    const versionMadeBy = view.getUint16(cursor + 4, true);
    const fileNameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const externalAttrs = view.getUint32(cursor + 38, true);
    const nameStart = cursor + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd + extraLen + commentLen > cdOffset + cdSize) {
      return null;
    }

    const rawName = UTF8_DECODER.decode(zipBytes.subarray(nameStart, nameEnd));
    const isDir = (externalAttrs & 0x10) !== 0 || rawName.endsWith("/");
    const madeBy = versionMadeBy >> 8;
    const unixPermissions =
      madeBy === UNIX_MADE_BY ? (externalAttrs >>> 16) & 0xffff : null;

    entries.push({ rawName, isDir, unixPermissions });
    cursor = nameEnd + extraLen + commentLen;
  }
  return entries;
}

function isDestroyableStream(
  stream: NodeJS.ReadableStream,
): stream is NodeJS.ReadableStream & { destroy(): void } {
  return "destroy" in stream && typeof stream.destroy === "function";
}

function readEntryBounded(args: {
  readonly entry: JSZip.JSZipObject;
  readonly path: RelativePosixPath;
  readonly maxFileBytes: number;
  readonly remainingTotalBytes: number;
}): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const stream = args.entry.nodeStream("nodebuffer");
    const chunks: Buffer[] = [];
    let entryBytes = 0;
    let settled = false;

    const abortWith = (error: Error) => {
      if (settled) return;
      settled = true;
      stream.pause();
      stream.removeAllListeners();
      stream.on("error", () => undefined);
      if (isDestroyableStream(stream)) {
        stream.destroy();
      }
      reject(error);
    };

    stream.on("data", (chunk: Buffer | Uint8Array) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      entryBytes += buf.byteLength;

      if (entryBytes > args.maxFileBytes) {
        abortWith(
          new PackageValidationError(
            "FILE_TOO_LARGE",
            args.path,
            `ZIP entry "${args.path}" exceeds max file size of ${args.maxFileBytes} bytes`,
          ),
        );
        return;
      }

      if (entryBytes > args.remainingTotalBytes) {
        abortWith(
          new PackageValidationError(
            "PACKAGE_TOO_LARGE",
            "files",
            `ZIP archive exceeds max total extracted size`,
          ),
        );
        return;
      }

      chunks.push(buf);
    });

    stream.on("error", (error: unknown) => {
      const detail = error instanceof Error ? error.message : "corrupt stream";
      abortWith(
        new PackageValidationError(
          "INVALID_ZIP",
          args.path,
          `Failed to decompress ZIP entry "${args.path}": ${detail}`,
        ),
      );
    });

    stream.on("end", () => {
      if (settled) return;
      settled = true;
      if (chunks.length === 0) {
        resolve(new Uint8Array(0));
        return;
      }
      const combined =
        chunks.length === 1 && chunks[0]
          ? chunks[0]
          : Buffer.concat(chunks, entryBytes);
      resolve(
        new Uint8Array(
          combined.buffer,
          combined.byteOffset,
          combined.byteLength,
        ),
      );
    });
  });
}

export async function extractZipToPackageFiles(
  zipBytes: Uint8Array,
  limits: PackageLimits = DEFAULT_PACKAGE_LIMITS,
): Promise<PackageFileInput[]> {
  const rawEntries = scanCentralDirectory(zipBytes);
  if (rawEntries !== null) {
    const seenRawFiles = new Set<string>();
    let nonIgnoredFileCount = 0;
    for (const rawEntry of rawEntries) {
      if (isSymlinkMode(rawEntry.unixPermissions)) {
        throw new PackageValidationError(
          "SYMLINK_NOT_ALLOWED",
          rawEntry.rawName,
          `Symlink entry "${rawEntry.rawName}" is not allowed in skill ZIP`,
        );
      }
      if (isIgnoredMacOsPath(rawEntry.rawName, rawEntry.isDir)) {
        continue;
      }
      const validatedPath = validateEntryPath(rawEntry.rawName, rawEntry.isDir);
      if (!rawEntry.isDir) {
        if (seenRawFiles.has(validatedPath)) {
          throw new PackageValidationError(
            "DUPLICATE_PATH",
            "path",
            `Duplicate ZIP entry "${validatedPath}"`,
          );
        }
        seenRawFiles.add(validatedPath);
        nonIgnoredFileCount += 1;
        if (nonIgnoredFileCount > limits.maxFiles) {
          throw new PackageValidationError(
            "TOO_MANY_FILES",
            "files",
            `ZIP archive contains more than ${limits.maxFiles} files`,
          );
        }
      }
    }
  }

  let archive: JSZip;
  try {
    archive = await JSZip.loadAsync(zipBytes, { createFolders: false });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "corrupt archive";
    throw new PackageValidationError(
      "INVALID_ZIP",
      "file",
      `Invalid ZIP archive: ${detail}`,
    );
  }

  const directoryPaths: RelativePosixPath[] = [];
  const fileEntries: {
    readonly path: RelativePosixPath;
    readonly mode: FileMode;
    readonly entry: JSZip.JSZipObject;
  }[] = [];
  const populatedDirs = new Set<string>();

  for (const entry of Object.values(archive.files)) {
    const rawName = entry.unsafeOriginalName ?? entry.name;
    const unixMode = parseUnixPermissions(entry.unixPermissions);

    if (isSymlinkMode(unixMode)) {
      throw new PackageValidationError(
        "SYMLINK_NOT_ALLOWED",
        rawName,
        `Symlink entry "${rawName}" is not allowed in skill ZIP`,
      );
    }

    if (isIgnoredMacOsPath(rawName, entry.dir)) {
      continue;
    }

    const validatedPath = validateEntryPath(rawName, entry.dir);

    if (entry.dir) {
      directoryPaths.push(validatedPath);
      continue;
    }

    fileEntries.push({
      path: validatedPath,
      mode: toFileMode(unixMode),
      entry,
    });

    const segments = validatedPath.split("/");
    for (let i = 1; i < segments.length; i += 1) {
      populatedDirs.add(segments.slice(0, i).join("/"));
    }
  }

  if (fileEntries.length > limits.maxFiles) {
    throw new PackageValidationError(
      "TOO_MANY_FILES",
      "files",
      `ZIP archive contains ${fileEntries.length} files, exceeding limit of ${limits.maxFiles}`,
    );
  }

  for (const dirPath of directoryPaths) {
    if (!populatedDirs.has(dirPath)) {
      throw new PackageValidationError(
        "EMPTY_DIRECTORY_NOT_ALLOWED",
        dirPath,
        `Empty directory "${dirPath}" is not allowed in skill ZIP`,
      );
    }
  }

  fileEntries.sort((a, b) => compareUtf8ByteOrder(a.path, b.path));

  const extracted: PackageFileInput[] = [];
  let totalBytes = 0;

  for (const item of fileEntries) {
    const content = await readEntryBounded({
      entry: item.entry,
      path: item.path,
      maxFileBytes: limits.maxFileBytes,
      remainingTotalBytes: limits.maxTotalBytes - totalBytes,
    });
    totalBytes += content.byteLength;
    extracted.push({
      path: item.path,
      mode: item.mode,
      content,
    });
  }

  return extracted;
}

export async function buildZipFromFiles(
  files: readonly Pick<ValidatedPackageFile, "path" | "mode" | "content">[],
): Promise<Uint8Array> {
  const zip = new JSZip();
  const sorted = [...files].sort((a, b) =>
    compareUtf8ByteOrder(a.path, b.path),
  );

  for (const file of sorted) {
    zip.file(file.path, file.content, {
      binary: true,
      createFolders: false,
      date: DETERMINISTIC_ZIP_DATE,
      unixPermissions: file.mode === "0755" ? 0o100755 : 0o100644,
      compression: "DEFLATE",
    });
  }

  return zip.generateAsync({
    type: "uint8array",
    platform: "UNIX",
    compression: "DEFLATE",
  });
}
