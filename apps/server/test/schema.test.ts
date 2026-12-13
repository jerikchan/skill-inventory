import assert from "node:assert/strict";
import { test } from "node:test";

import {
  contentSchema,
  descriptionSchema,
  nameSchema,
  slugSchema,
  updateSkillInput,
} from "@skill-inventory/api/skill/schema";

const validId = "11111111-1111-4111-8111-111111111111";

const validFields = {
  name: "Code Review",
  description: "Reviews code",
  content: "Do the review.",
};

test("slug rejects malformed values", () => {
  for (const value of ["Bad Slug", "-a", "a-", "a--b", "a", "a".repeat(65)]) {
    assert.equal(slugSchema.safeParse(value).success, false);
  }
});

test("slug accepts code-review and a1", () => {
  assert.equal(slugSchema.parse("code-review"), "code-review");
  assert.equal(slugSchema.parse("a1"), "a1");
});

test("name, description and content reject whitespace and over-length input", () => {
  assert.equal(nameSchema.safeParse("   ").success, false);
  assert.equal(nameSchema.safeParse("a".repeat(101)).success, false);
  assert.equal(descriptionSchema.safeParse(" \n ").success, false);
  assert.equal(descriptionSchema.safeParse("a".repeat(501)).success, false);
  assert.equal(contentSchema.safeParse(" \n\t ").success, false);
  assert.equal(contentSchema.safeParse("a".repeat(50_001)).success, false);
});

test("content keeps leading and trailing newlines", () => {
  assert.equal(contentSchema.parse("\nhello\n"), "\nhello\n");
});

test("updateSkillInput drops a passed-in slug", () => {
  const parsed = updateSkillInput.parse({
    ...validFields,
    id: validId,
    slug: "code-review",
  });
  assert.equal("slug" in parsed, false);
});
