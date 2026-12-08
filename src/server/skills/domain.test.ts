import { describe, expect, it } from "vitest";
import { isPublicSkill, skillInput } from "./domain";

describe("skill input", () => {
  it("accepts a valid skill and defaults its description", () => {
    expect(
      skillInput.parse({
        name: "Review",
        slug: "code-review",
        content: "# Review",
      }),
    ).toMatchObject({ description: "" });
  });
  it("rejects malformed slugs and empty content", () => {
    expect(
      skillInput.safeParse({
        name: "Review",
        slug: "Code Review",
        content: "# Review",
      }).success,
    ).toBe(false);
    expect(
      skillInput.safeParse({ name: "Review", slug: "review", content: " " })
        .success,
    ).toBe(false);
  });
});

describe("public visibility", () => {
  it("exposes published skills only", () => {
    expect(isPublicSkill({ status: "published" })).toBe(true);
    expect(isPublicSkill({ status: "draft" })).toBe(false);
    expect(isPublicSkill(null)).toBe(false);
  });
});
