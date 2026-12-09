import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  buildCanonicalManifest,
  compareUtf8ByteOrder,
  computePackageHash,
  computeSha256Hex,
} from "./hash";
import { parseRelativePosixPath } from "./types";

const encoder = new TextEncoder();

describe("computeSha256Hex", () => {
  it("matches standard SHA-256 test vectors", () => {
    expect(computeSha256Hex(new Uint8Array())).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(computeSha256Hex(encoder.encode("hello\n"))).toBe(
      "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03",
    );
  });
});

describe("computePackageHash", () => {
  it("matches the exact skbox-v1 canonical manifest hash vector", () => {
    const skillBytes = encoder.encode(
      "---\nname: hello-world\ndescription: Demo skill\n---\n# Hello\n",
    );
    const scriptBytes = encoder.encode("#!/bin/sh\necho hi\n");

    const skillSha = computeSha256Hex(skillBytes);
    const scriptSha = computeSha256Hex(scriptBytes);

    const files = [
      {
        path: parseRelativePosixPath("scripts/run.sh"),
        mode: "0755" as const,
        sha256: scriptSha,
      },
      {
        path: parseRelativePosixPath("SKILL.md"),
        mode: "0644" as const,
        sha256: skillSha,
      },
    ];

    const expectedManifest =
      `skbox-v1\n` +
      `0644 ${skillSha} SKILL.md\n` +
      `0755 ${scriptSha} scripts/run.sh\n`;
    const expectedHash = `sha256:${createHash("sha256").update(Buffer.from(expectedManifest, "utf8")).digest("hex")}`;

    expect(buildCanonicalManifest(files)).toBe(expectedManifest);
    expect(computePackageHash(files)).toBe(expectedHash);
    expect(computePackageHash([...files].reverse())).toBe(expectedHash);
  });

  it("sorts paths strictly in UTF-8 byte order", () => {
    const paths = ["z.txt", "a.txt", "B.txt", "中文.txt", "SKILL.md"];
    const sorted = [...paths].sort(compareUtf8ByteOrder);
    expect(sorted).toEqual(["B.txt", "SKILL.md", "a.txt", "z.txt", "中文.txt"]);
  });

  it("changes hash when file mode or line endings differ", () => {
    const lfSha = computeSha256Hex(encoder.encode("line1\nline2\n"));
    const crlfSha = computeSha256Hex(encoder.encode("line1\r\nline2\r\n"));
    const path = parseRelativePosixPath("SKILL.md");

    const hLf644 = computePackageHash([{ path, mode: "0644", sha256: lfSha }]);
    const hLf755 = computePackageHash([{ path, mode: "0755", sha256: lfSha }]);
    const hCrlf644 = computePackageHash([
      { path, mode: "0644", sha256: crlfSha },
    ]);

    expect(hLf644).not.toBe(hLf755);
    expect(hLf644).not.toBe(hCrlf644);
  });
});
