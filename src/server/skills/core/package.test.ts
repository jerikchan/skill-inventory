import { describe, expect, it } from "vitest";

import { parseSkillFrontmatter, validateSkillPackage } from "./package";
import {
  PackageValidationError,
  parseSlug,
  type PackageFileInput,
} from "./types";

const encoder = new TextEncoder();

function validSkillMd(
  slug = "demo-skill",
  extraYaml = "",
  eol: "\n" | "\r\n" = "\n",
): Uint8Array {
  const lines = [
    "---",
    `name: ${slug}`,
    "description: Helpful demo skill",
    ...(extraYaml ? [extraYaml] : []),
    "---",
    "# Demo Skill",
    "",
  ];
  return encoder.encode(lines.join(eol));
}

function expectCode(fn: () => unknown, code: string, field?: string) {
  try {
    fn();
    expect.unreachable("Expected PackageValidationError");
  } catch (error) {
    expect(error).toBeInstanceOf(PackageValidationError);
    if (error instanceof PackageValidationError) {
      expect(error.code).toBe(code);
      if (field !== undefined) {
        expect(error.field).toBe(field);
      }
    }
  }
}

describe("parseSkillFrontmatter", () => {
  it("parses LF and CRLF frontmatter and preserves optional fields verbatim", () => {
    const raw = validSkillMd(
      "demo-skill",
      [
        "license: Apache-2.0",
        "allowed-tools: Bash(git:*) Read",
        "metadata:",
        "  author: team-a",
        "  version: 2",
      ].join("\r\n"),
      "\r\n",
    );

    expect(parseSkillFrontmatter(raw)).toEqual({
      name: "demo-skill",
      description: "Helpful demo skill",
      license: "Apache-2.0",
      "allowed-tools": "Bash(git:*) Read",
      metadata: { author: "team-a", version: 2 },
    });
  });

  it("omits optional keys when absent", () => {
    const fm = parseSkillFrontmatter(validSkillMd());
    expect(fm).toEqual({
      name: "demo-skill",
      description: "Helpful demo skill",
    });
    expect("license" in fm).toBe(false);
    expect("allowed-tools" in fm).toBe(false);
    expect("metadata" in fm).toBe(false);
  });

  it("rejects missing frontmatter, bad YAML, invalid UTF-8, bad name, and bad description", () => {
    expectCode(
      () => parseSkillFrontmatter(encoder.encode("# No frontmatter\n")),
      "INVALID_FRONTMATTER",
      "frontmatter",
    );
    expectCode(
      () =>
        parseSkillFrontmatter(encoder.encode("---\nname: [unclosed\n---\n")),
      "INVALID_FRONTMATTER",
      "frontmatter",
    );
    expectCode(
      () => parseSkillFrontmatter(new Uint8Array([0xff, 0xfe, 0xfd])),
      "INVALID_FRONTMATTER",
      "SKILL.md",
    );
    expectCode(
      () =>
        parseSkillFrontmatter(
          encoder.encode("---\nname: Bad_Slug\ndescription: ok\n---\n"),
        ),
      "INVALID_SLUG",
      "frontmatter.name",
    );
    expectCode(
      () =>
        parseSkillFrontmatter(
          encoder.encode("---\nname: valid-slug\ndescription: '   '\n---\n"),
        ),
      "INVALID_FRONTMATTER",
      "frontmatter.description",
    );
    expectCode(
      () =>
        parseSkillFrontmatter(
          encoder.encode(
            `---\nname: valid-slug\ndescription: ${"x".repeat(1025)}\n---\n`,
          ),
        ),
      "INVALID_FRONTMATTER",
      "frontmatter.description",
    );
  });

  it("accepts a description of exactly 1024 characters", () => {
    const desc = "x".repeat(1024);
    const fm = parseSkillFrontmatter(
      encoder.encode(`---\nname: valid-slug\ndescription: ${desc}\n---\n`),
    );
    expect(fm.description).toBe(desc);
  });
});

describe("validateSkillPackage", () => {
  const slug = parseSlug("demo-skill");

  it("validates a package, sorts canonically, and preserves raw CRLF bytes", () => {
    const crlfSkill = validSkillMd("demo-skill", "", "\r\n");
    const scriptBytes = encoder.encode("#!/bin/sh\r\necho ok\r\n");

    const pkg = validateSkillPackage({
      expectedSlug: slug,
      files: [
        { path: "scripts/run.sh", mode: "0755", content: scriptBytes },
        { path: "SKILL.md", mode: "0644", content: crlfSkill },
      ],
    });

    expect(pkg.files.map((f) => f.path)).toEqual([
      "SKILL.md",
      "scripts/run.sh",
    ]);
    expect(pkg.files[0].content).toEqual(crlfSkill);
    expect(pkg.files[1]?.mode).toBe("0755");
    expect(pkg.files[1]?.content).toEqual(scriptBytes);
    expect(pkg.totalBytes).toBe(crlfSkill.byteLength + scriptBytes.byteLength);
    expect(pkg.packageHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("rejects empty packages and packages missing root SKILL.md", () => {
    expectCode(
      () => validateSkillPackage({ expectedSlug: slug, files: [] }),
      "EMPTY_PACKAGE",
      "files",
    );
    expectCode(
      () =>
        validateSkillPackage({
          expectedSlug: slug,
          files: [
            { path: "nested/SKILL.md", mode: "0644", content: validSkillMd() },
          ],
        }),
      "MISSING_SKILL_MD",
      "SKILL.md",
    );
  });

  it("rejects frontmatter name mismatch with field frontmatter.name", () => {
    expectCode(
      () =>
        validateSkillPackage({
          expectedSlug: parseSlug("other-slug"),
          files: [
            {
              path: "SKILL.md",
              mode: "0644",
              content: validSkillMd("demo-skill"),
            },
          ],
        }),
      "SLUG_MISMATCH",
      "frontmatter.name",
    );
  });

  it("rejects duplicate paths and case-colliding paths", () => {
    const skillFile: PackageFileInput = {
      path: "SKILL.md",
      mode: "0644",
      content: validSkillMd(),
    };
    expectCode(
      () =>
        validateSkillPackage({
          expectedSlug: slug,
          files: [
            skillFile,
            { path: "notes.md", mode: "0644", content: encoder.encode("a") },
            { path: "notes.md", mode: "0644", content: encoder.encode("b") },
          ],
        }),
      "DUPLICATE_PATH",
      "path",
    );
    expectCode(
      () =>
        validateSkillPackage({
          expectedSlug: slug,
          files: [
            skillFile,
            { path: "Readme.md", mode: "0644", content: encoder.encode("a") },
            { path: "README.md", mode: "0644", content: encoder.encode("b") },
          ],
        }),
      "CASE_COLLISION",
      "path",
    );
  });

  it("enforces maxFiles, maxFileBytes, and maxTotalBytes limits", () => {
    const skillBytes = validSkillMd();
    const skillFile: PackageFileInput = {
      path: "SKILL.md",
      mode: "0644",
      content: skillBytes,
    };

    const manyFiles: PackageFileInput[] = [skillFile];
    for (let i = 1; i <= 200; i += 1) {
      manyFiles.push({
        path: `refs/file-${i}.txt`,
        mode: "0644",
        content: encoder.encode("ok"),
      });
    }
    expectCode(
      () => validateSkillPackage({ expectedSlug: slug, files: manyFiles }),
      "TOO_MANY_FILES",
      "files",
    );

    expectCode(
      () =>
        validateSkillPackage({
          expectedSlug: slug,
          files: [
            skillFile,
            {
              path: "big.bin",
              mode: "0644",
              content: new Uint8Array(1024 * 1024 + 1),
            },
          ],
        }),
      "FILE_TOO_LARGE",
      "big.bin",
    );

    const oneMiB = new Uint8Array(1024 * 1024);
    expectCode(
      () =>
        validateSkillPackage({
          expectedSlug: slug,
          files: [
            skillFile,
            { path: "a.bin", mode: "0644", content: oneMiB },
            { path: "b.bin", mode: "0644", content: oneMiB },
            { path: "c.bin", mode: "0644", content: oneMiB },
            { path: "d.bin", mode: "0644", content: oneMiB },
            { path: "e.bin", mode: "0644", content: oneMiB },
          ],
        }),
      "PACKAGE_TOO_LARGE",
      "files",
    );
  });
});
