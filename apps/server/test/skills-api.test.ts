import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import {
  createSkill,
  getSkill,
  setSkillStatus,
  updateSkill,
} from "@skill-inventory/api/skill/repository";
import {
  createSkillInput,
  slugSchema,
  updateSkillInput,
} from "@skill-inventory/api/skill/schema";
import { createDb } from "@skill-inventory/db";
import { skill } from "@skill-inventory/db/schema/index";
import { like } from "drizzle-orm";

import { createSkillsApi } from "../src/skills-api";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is required");
const host = new URL(databaseUrl).hostname;
assert.ok(
  host === "localhost" || host === "127.0.0.1",
  `refusing to run against host ${host}`
);

const db = createDb({ DATABASE_URL: databaseUrl });

const token = "test-token-value-1";
const app = createSkillsApi({ db, token });

const runId = randomUUID().slice(0, 8);
let sequence = 0;

const nextSlug = () => {
  sequence += 1;
  return slugSchema.parse(`zz-test-${runId}-${sequence}`);
};

const fields = (suffix: string) => ({
  name: `Name ${suffix}`,
  description: `Description ${suffix}`,
  content: `Content ${suffix}`,
});

const insert = async (suffix: string) => {
  const input = createSkillInput.parse({ slug: nextSlug(), ...fields(suffix) });
  const created = await createSkill(db, input);
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("unreachable");
  }
  return created.skill;
};

after(async () => {
  await db.delete(skill).where(like(skill.slug, `zz-test-${runId}-%`));
});

const bearer = (value: string) => ({ authorization: `Bearer ${value}` });

const base = "http://localhost";

const request = (path: string, authorization?: string) =>
  app.request(`${base}${path}`, {
    headers: authorization === undefined ? {} : { authorization },
  });

const publishedFields = ["slug", "name", "description", "updatedAt"];

test("GET /api/v1/skills returns only published rows without content, ordered by slug", async () => {
  const draft = await insert("draft");
  const later = await insert("later");
  const earlier = await insert("earlier");
  await setSkillStatus(db, later.id, "published");
  await setSkillStatus(db, earlier.id, "published");

  const response = await request("/", bearer(token).authorization);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = (await response.json()) as {
    skills: Record<string, unknown>[];
  };
  const mine = body.skills.filter(
    (row) =>
      typeof row.slug === "string" && row.slug.startsWith(`zz-test-${runId}-`)
  );
  assert.deepEqual(
    mine.map((row) => row.slug),
    [earlier.slug, later.slug].sort()
  );
  for (const row of mine) {
    assert.equal("content" in row, false);
    assert.equal("id" in row, false);
    assert.equal("status" in row, false);
    for (const field of publishedFields) {
      assert.equal(typeof row[field], "string");
    }
    assert.equal(Number.isNaN(Date.parse(row.updatedAt as string)), false);
  }
  assert.equal(
    mine.some((row) => row.slug === draft.slug),
    false
  );
});

test("GET /api/v1/skills/:slug returns 404 for a draft and 200 with content for a published skill", async () => {
  const draft = await insert("hidden");
  const published = await insert("visible");
  await setSkillStatus(db, published.id, "published");

  const hidden = await request(`/${draft.slug}`, bearer(token).authorization);
  assert.equal(hidden.status, 404);
  assert.equal(hidden.headers.get("cache-control"), "no-store");

  const shown = await request(
    `/${published.slug}`,
    bearer(token).authorization
  );
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get("cache-control"), "no-store");
  const body = (await shown.json()) as Record<string, unknown>;
  assert.equal(body.slug, published.slug);
  assert.equal(body.content, published.content);
  assert.equal("id" in body, false);
  assert.equal("status" in body, false);
  assert.equal(typeof body.updatedAt, "string");
});

test("unpublishing removes a skill from both endpoints while the row remains", async () => {
  const row = await insert("toggle");
  await setSkillStatus(db, row.id, "published");
  await setSkillStatus(db, row.id, "draft");

  const list = await request("/", bearer(token).authorization);
  const body = (await list.json()) as { skills: { slug: string }[] };
  assert.equal(
    body.skills.some((item) => item.slug === row.slug),
    false
  );
  const detail = await request(`/${row.slug}`, bearer(token).authorization);
  assert.equal(detail.status, 404);
  const stored = await getSkill(db, row.id);
  assert.ok(stored);
  assert.equal(stored.status, "draft");
  assert.equal(stored.content, row.content);
});

test("editing a published skill is reflected by the next read", async () => {
  const row = await insert("edit");
  await setSkillStatus(db, row.id, "published");
  const updated = await updateSkill(
    db,
    updateSkillInput.parse({
      id: row.id,
      name: row.name,
      description: row.description,
      content: "Content revised",
    })
  );
  assert.ok(updated);

  const response = await request(`/${row.slug}`, bearer(token).authorization);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { content: string };
  assert.equal(body.content, "Content revised");
});

const unauthorizedCases: Record<string, string | undefined> = {
  "no header": undefined,
  "basic scheme": "Basic xxx",
  "missing bearer prefix": token,
  "wrong token": "wrong-token-value",
  "empty token": "Bearer ",
  "different length": "Bearer short-token",
};

for (const [name, authorization] of Object.entries(unauthorizedCases)) {
  test(`${name} returns 401 with WWW-Authenticate and no skill fields`, async () => {
    const row = await insert(name);
    await setSkillStatus(db, row.id, "published");
    const paths = ["/", `/${row.slug}`];
    const responses = await Promise.all(
      paths.map((path) => request(path, authorization))
    );
    const texts = await Promise.all(
      responses.map((response) => response.text())
    );
    for (const [index, response] of responses.entries()) {
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("www-authenticate"), "Bearer");
      assert.equal(response.headers.get("cache-control"), "no-store");
      const text = texts[index] ?? "";
      for (const field of ["slug", "name", "description", "content"]) {
        assert.equal(text.includes(field), false);
      }
      assert.equal(text.includes(row.slug), false);
      assert.equal(text.includes(row.content), false);
    }
  });
}

test("a slug that fails slugSchema returns the same 404 body as a missing slug", async () => {
  const missing = await request(`/${nextSlug()}`, bearer(token).authorization);
  const invalid = await request("/Bad%20Slug", bearer(token).authorization);
  assert.equal(missing.status, 404);
  assert.equal(invalid.status, 404);
  assert.equal(invalid.headers.get("cache-control"), "no-store");
  assert.deepEqual(await invalid.json(), await missing.json());
});
