import { describe, expect, it } from "vitest";

import { diffPackages } from "./diff";
import { computeSha256Hex } from "./hash";
import { parseRelativePosixPath, type FileMode } from "./types";

const encoder = new TextEncoder();

function makeFile(path: string, content: Uint8Array, mode: FileMode = "0644") {
  return {
    path: parseRelativePosixPath(path),
    mode,
    sha256: computeSha256Hex(content),
    content,
  };
}

describe("diffPackages", () => {
  it("classifies added, removed, modified (content and mode), unchanged, and binary files", () => {
    const fromFiles = [
      makeFile("SKILL.md", encoder.encode("# v1\nhello\n")),
      makeFile("removed.txt", encoder.encode("bye\n")),
      makeFile(
        "scripts/run.sh",
        encoder.encode("#!/bin/sh\necho ok\n"),
        "0644",
      ),
      makeFile("unchanged.txt", encoder.encode("same\n")),
      makeFile("assets/logo.bin", new Uint8Array([0x00, 0x01, 0x02])),
    ];

    const toFiles = [
      makeFile("SKILL.md", encoder.encode("# v2\nhello\n")),
      makeFile("added.txt", encoder.encode("new file\n")),
      makeFile(
        "scripts/run.sh",
        encoder.encode("#!/bin/sh\necho ok\n"),
        "0755",
      ),
      makeFile("unchanged.txt", encoder.encode("same\n")),
      makeFile("assets/logo.bin", new Uint8Array([0x00, 0x01, 0x03])),
      makeFile("assets/new.bin", new Uint8Array([0xff, 0xfe, 0x00])),
    ];

    const result = diffPackages(fromFiles, toFiles);

    expect(result.summary).toEqual({
      added: 2,
      removed: 1,
      modified: 3,
      unchanged: 1,
    });
    expect(result.changedFiles).toHaveLength(6);

    const byPath = new Map(result.files.map((entry) => [entry.path, entry]));

    const skillDiff = byPath.get(parseRelativePosixPath("SKILL.md"));
    expect(skillDiff?.status).toBe("modified");
    expect(skillDiff?.isBinary).toBe(false);
    expect(skillDiff?.unifiedDiff).toContain("-# v1");
    expect(skillDiff?.unifiedDiff).toContain("+# v2");

    const modeOnlyDiff = byPath.get(parseRelativePosixPath("scripts/run.sh"));
    expect(modeOnlyDiff?.status).toBe("modified");
    expect(modeOnlyDiff?.fromMode).toBe("0644");
    expect(modeOnlyDiff?.toMode).toBe("0755");
    expect(modeOnlyDiff?.unifiedDiff).toBeNull();

    const addedText = byPath.get(parseRelativePosixPath("added.txt"));
    expect(addedText?.status).toBe("added");
    expect(addedText?.isBinary).toBe(false);
    expect(addedText?.unifiedDiff).toContain("+new file");

    const removedText = byPath.get(parseRelativePosixPath("removed.txt"));
    expect(removedText?.status).toBe("removed");
    expect(removedText?.unifiedDiff).toContain("-bye");

    const modifiedBin = byPath.get(parseRelativePosixPath("assets/logo.bin"));
    expect(modifiedBin?.status).toBe("modified");
    expect(modifiedBin?.isBinary).toBe(true);
    expect(modifiedBin?.unifiedDiff).toBeNull();

    const addedBin = byPath.get(parseRelativePosixPath("assets/new.bin"));
    expect(addedBin?.status).toBe("added");
    expect(addedBin?.isBinary).toBe(true);
    expect(addedBin?.unifiedDiff).toBeNull();

    const unchanged = byPath.get(parseRelativePosixPath("unchanged.txt"));
    expect(unchanged?.status).toBe("unchanged");
    expect(unchanged?.unifiedDiff).toBeNull();
  });
});
