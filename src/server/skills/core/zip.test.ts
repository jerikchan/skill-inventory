import JSZip from "jszip";
import { describe, expect, it } from "vitest";

import { validateSkillPackage } from "./package";
import { PackageValidationError, parseSlug } from "./types";
import { buildZipFromFiles, extractZipToPackageFiles } from "./zip";

const encoder = new TextEncoder();

const SAMPLE_SKILL_MD = encoder.encode(
  "---\r\nname: zip-demo\r\ndescription: ZIP roundtrip demo\r\nlicense: MIT\r\n---\r\n# Zip Demo\r\n",
);

async function expectAsyncCode(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  try {
    await promise;
    expect.unreachable(`Expected PackageValidationError(${code})`);
  } catch (error) {
    expect(error).toBeInstanceOf(PackageValidationError);
    if (error instanceof PackageValidationError) {
      expect(error.code).toBe(code);
    }
  }
}

describe("extractZipToPackageFiles", () => {
  it("rejects invalid/corrupt ZIP bytes cleanly", async () => {
    await expectAsyncCode(
      extractZipToPackageFiles(encoder.encode("not a zip archive")),
      "INVALID_ZIP",
    );
  });

  it("ignores .DS_Store and __MACOSX/ entries while preserving valid files and modes", async () => {
    const zip = new JSZip();
    zip.file("SKILL.md", SAMPLE_SKILL_MD, {
      binary: true,
      unixPermissions: 0o100644,
    });
    zip.file("scripts/", null, { dir: true, unixPermissions: 0o040755 });
    zip.file("scripts/run.sh", encoder.encode("#!/bin/sh\necho ok\n"), {
      binary: true,
      unixPermissions: 0o100755,
    });
    zip.file(".DS_Store", new Uint8Array([1, 2, 3]), { binary: true });
    zip.file("scripts/.DS_Store", new Uint8Array([4, 5, 6]), { binary: true });
    zip.file("__MACOSX/", null, { dir: true });
    zip.file("__MACOSX/._SKILL.md", new Uint8Array([7, 8]), { binary: true });

    const bytes = await zip.generateAsync({
      type: "uint8array",
      platform: "UNIX",
    });

    const files = await extractZipToPackageFiles(bytes);
    expect(files.map((f) => ({ path: f.path, mode: f.mode }))).toEqual([
      { path: "SKILL.md", mode: "0644" },
      { path: "scripts/run.sh", mode: "0755" },
    ]);
    expect(files[0]?.content).toEqual(SAMPLE_SKILL_MD);
  });

  it("rejects symlinks in ZIP entries", async () => {
    const zip = new JSZip();
    zip.file("SKILL.md", SAMPLE_SKILL_MD, {
      binary: true,
      unixPermissions: 0o100644,
    });
    zip.file("scripts/link.sh", encoder.encode("/etc/passwd"), {
      binary: true,
      unixPermissions: 0o120777,
    });

    const bytes = await zip.generateAsync({
      type: "uint8array",
      platform: "UNIX",
    });

    await expectAsyncCode(
      extractZipToPackageFiles(bytes),
      "SYMLINK_NOT_ALLOWED",
    );
  });

  it("rejects path traversal, absolute paths, dot segments, backslashes, and unsafe directories", async () => {
    for (const badPath of [
      "../escape.txt",
      "sub/../../escape.txt",
      "/etc/passwd",
      "./SKILL.md",
      "scripts\\run.sh",
    ]) {
      const zip = new JSZip();
      zip.file("SKILL.md", SAMPLE_SKILL_MD, { binary: true });
      zip.file(badPath, encoder.encode("bad"), { binary: true });
      const bytes = await zip.generateAsync({
        type: "uint8array",
        platform: "UNIX",
      });
      await expectAsyncCode(extractZipToPackageFiles(bytes), "INVALID_PATH");
    }

    const dirZip = new JSZip();
    dirZip.file("SKILL.md", SAMPLE_SKILL_MD, { binary: true });
    dirZip.file("../evil-dir/", null, { dir: true });
    const dirBytes = await dirZip.generateAsync({
      type: "uint8array",
      platform: "UNIX",
    });
    await expectAsyncCode(extractZipToPackageFiles(dirBytes), "INVALID_PATH");
  });

  it("rejects empty directories including directories containing only .DS_Store", async () => {
    const emptyZip = new JSZip();
    emptyZip.file("SKILL.md", SAMPLE_SKILL_MD, { binary: true });
    emptyZip.file("empty/", null, { dir: true });
    await expectAsyncCode(
      extractZipToPackageFiles(
        await emptyZip.generateAsync({ type: "uint8array", platform: "UNIX" }),
      ),
      "EMPTY_DIRECTORY_NOT_ALLOWED",
    );

    const dsOnlyZip = new JSZip();
    dsOnlyZip.file("SKILL.md", SAMPLE_SKILL_MD, { binary: true });
    dsOnlyZip.file("empty/", null, { dir: true });
    dsOnlyZip.file("empty/.DS_Store", new Uint8Array([0]), { binary: true });
    await expectAsyncCode(
      extractZipToPackageFiles(
        await dsOnlyZip.generateAsync({ type: "uint8array", platform: "UNIX" }),
      ),
      "EMPTY_DIRECTORY_NOT_ALLOWED",
    );
  });

  it("guards against ZIP bombs by enforcing maxFiles, maxFileBytes, and maxTotalBytes", async () => {
    const tooMany = new JSZip();
    for (let i = 0; i < 4; i += 1) {
      tooMany.file(`f${i}.txt`, "x");
    }
    await expectAsyncCode(
      extractZipToPackageFiles(
        await tooMany.generateAsync({ type: "uint8array", platform: "UNIX" }),
        { maxFiles: 3, maxFileBytes: 1024, maxTotalBytes: 4096 },
      ),
      "TOO_MANY_FILES",
    );

    const bigFileZip = new JSZip();
    bigFileZip.file("bomb.txt", new Uint8Array(2 * 1024 * 1024), {
      binary: true,
      compression: "DEFLATE",
    });
    const bigFileZipBytes = await bigFileZip.generateAsync({
      type: "uint8array",
      platform: "UNIX",
      compression: "DEFLATE",
    });
    expect(bigFileZipBytes.byteLength).toBeLessThan(16 * 1024);
    await expectAsyncCode(
      extractZipToPackageFiles(bigFileZipBytes),
      "FILE_TOO_LARGE",
    );

    const bigTotalZip = new JSZip();
    const oneMiB = new Uint8Array(1024 * 1024);
    for (let i = 0; i < 6; i += 1) {
      bigTotalZip.file(`part-${i}.bin`, oneMiB, {
        binary: true,
        compression: "DEFLATE",
      });
    }
    const bigTotalZipBytes = await bigTotalZip.generateAsync({
      type: "uint8array",
      platform: "UNIX",
      compression: "DEFLATE",
    });
    expect(bigTotalZipBytes.byteLength).toBeLessThan(32 * 1024);
    await expectAsyncCode(
      extractZipToPackageFiles(bigTotalZipBytes),
      "PACKAGE_TOO_LARGE",
    );
  });
});

describe("buildZipFromFiles roundtrip (R3)", () => {
  it("produces deterministic ZIPs that roundtrip with identical bytes, modes, and packageHash", async () => {
    const slug = parseSlug("zip-demo");
    const binaryAsset = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const scriptBytes = encoder.encode(
      "#!/usr/bin/env bash\nset -euo pipefail\n",
    );

    const original = validateSkillPackage({
      expectedSlug: slug,
      files: [
        { path: "scripts/run.sh", mode: "0755", content: scriptBytes },
        { path: "assets/icon.png", mode: "0644", content: binaryAsset },
        { path: "SKILL.md", mode: "0644", content: SAMPLE_SKILL_MD },
      ],
    });

    const exportedA = await buildZipFromFiles(original.files);
    const exportedB = await buildZipFromFiles([...original.files].reverse());
    expect(exportedA).toEqual(exportedB);

    const reimportedFiles = await extractZipToPackageFiles(exportedA);
    const revalidated = validateSkillPackage({
      expectedSlug: slug,
      files: reimportedFiles,
    });

    expect(revalidated.packageHash).toBe(original.packageHash);
    expect(revalidated.frontmatter).toEqual(original.frontmatter);
    expect(revalidated.files).toEqual(original.files);
  });
});
