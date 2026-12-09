import { createTwoFilesPatch } from "diff";

import { compareUtf8ByteOrder } from "./hash";
import type {
  FileMode,
  RelativePosixPath,
  Sha256Hex,
  ValidatedPackageFile,
} from "./types";

const STRICT_UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export type DiffFileInput = Pick<
  ValidatedPackageFile,
  "path" | "mode" | "sha256" | "content"
>;

export type FileDiffStatus = "added" | "removed" | "modified" | "unchanged";

export interface FileDiffEntry {
  readonly path: RelativePosixPath;
  readonly status: FileDiffStatus;
  readonly fromMode: FileMode | null;
  readonly toMode: FileMode | null;
  readonly fromSha256: Sha256Hex | null;
  readonly toSha256: Sha256Hex | null;
  readonly isBinary: boolean;
  readonly unifiedDiff: string | null;
}

export interface PackageDiffSummary {
  readonly added: number;
  readonly removed: number;
  readonly modified: number;
  readonly unchanged: number;
}

export interface PackageDiff {
  readonly summary: PackageDiffSummary;
  readonly files: readonly FileDiffEntry[];
  readonly changedFiles: readonly FileDiffEntry[];
}

function decodeUtf8Text(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) {
    return null;
  }
  try {
    return STRICT_UTF8_DECODER.decode(bytes);
  } catch {
    return null;
  }
}

export function diffPackages(
  fromFiles: readonly DiffFileInput[],
  toFiles: readonly DiffFileInput[],
): PackageDiff {
  const fromMap = new Map<RelativePosixPath, DiffFileInput>();
  for (const file of fromFiles) {
    fromMap.set(file.path, file);
  }

  const toMap = new Map<RelativePosixPath, DiffFileInput>();
  for (const file of toFiles) {
    toMap.set(file.path, file);
  }

  const allPaths = Array.from(
    new Set<RelativePosixPath>([...fromMap.keys(), ...toMap.keys()]),
  ).sort(compareUtf8ByteOrder);

  const files: FileDiffEntry[] = [];
  let added = 0;
  let removed = 0;
  let modified = 0;
  let unchanged = 0;

  for (const path of allPaths) {
    const fromFile = fromMap.get(path);
    const toFile = toMap.get(path);

    if (!fromFile && toFile) {
      added += 1;
      const toText = decodeUtf8Text(toFile.content);
      const isBinary = toText === null;
      files.push({
        path,
        status: "added",
        fromMode: null,
        toMode: toFile.mode,
        fromSha256: null,
        toSha256: toFile.sha256,
        isBinary,
        unifiedDiff: isBinary
          ? null
          : createTwoFilesPatch("/dev/null", `b/${path}`, "", toText),
      });
      continue;
    }

    if (fromFile && !toFile) {
      removed += 1;
      const fromText = decodeUtf8Text(fromFile.content);
      const isBinary = fromText === null;
      files.push({
        path,
        status: "removed",
        fromMode: fromFile.mode,
        toMode: null,
        fromSha256: fromFile.sha256,
        toSha256: null,
        isBinary,
        unifiedDiff: isBinary
          ? null
          : createTwoFilesPatch(`a/${path}`, "/dev/null", fromText, ""),
      });
      continue;
    }

    if (fromFile && toFile) {
      const contentChanged = fromFile.sha256 !== toFile.sha256;
      const modeChanged = fromFile.mode !== toFile.mode;

      if (!contentChanged && !modeChanged) {
        unchanged += 1;
        files.push({
          path,
          status: "unchanged",
          fromMode: fromFile.mode,
          toMode: toFile.mode,
          fromSha256: fromFile.sha256,
          toSha256: toFile.sha256,
          isBinary: decodeUtf8Text(toFile.content) === null,
          unifiedDiff: null,
        });
        continue;
      }

      modified += 1;
      const fromText = decodeUtf8Text(fromFile.content);
      const toText = decodeUtf8Text(toFile.content);
      const isBinary = fromText === null || toText === null;
      files.push({
        path,
        status: "modified",
        fromMode: fromFile.mode,
        toMode: toFile.mode,
        fromSha256: fromFile.sha256,
        toSha256: toFile.sha256,
        isBinary,
        unifiedDiff:
          contentChanged && !isBinary
            ? createTwoFilesPatch(`a/${path}`, `b/${path}`, fromText, toText)
            : null,
      });
    }
  }

  return {
    summary: { added, removed, modified, unchanged },
    files,
    changedFiles: files.filter((entry) => entry.status !== "unchanged"),
  };
}
