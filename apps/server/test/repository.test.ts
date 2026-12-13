import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import {
  createSkill,
  deleteSkill,
  getPublished,
  getSkill,
  listPublished,
  setSkillStatus,
  updateSkill,
} from "@skill-inventory/api/skill/repository";
import type { Slug } from "@skill-inventory/api/skill/schema";
import {
  createSkillInput,
  slugSchema,
  updateSkillInput,
} from "@skill-inventory/api/skill/schema";
import { createDb } from "@skill-inventory/db";
import { skill } from "@skill-inventory/db/schema/index";
import { like } from "drizzle-orm";

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, "DATABASE_URL is required");
const host = new URL(databaseUrl).hostname;
assert.ok(
  host === "localhost" || host === "127.0.0.1",
  `refusing to run against host ${host}`
);

const db = createDb({ DATABASE_URL: databaseUrl });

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

after(async () => {
  await db.delete(skill).where(like(skill.slug, `zz-test-${runId}-%`));
});

test("create returns a draft and a second create with the same slug is slug_taken", async () => {
  const input = createSkillInput.parse({ slug: nextSlug(), ...fields("a") });
  const created = await createSkill(db, input);
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.skill.status, "draft");
    assert.equal(created.skill.slug, input.slug);
  }
  const duplicate = await createSkill(db, input);
  assert.deepEqual(duplicate, { ok: false, reason: "slug_taken" });
});

test("20 concurrent creates with one slug yield exactly one success", async () => {
  const input = createSkillInput.parse({ slug: nextSlug(), ...fields("race") });
  const results = await Promise.all(
    Array.from({ length: 20 }, () => createSkill(db, input))
  );
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(
    results.filter((result) => !result.ok && result.reason === "slug_taken")
      .length,
    19
  );
});

test("10 concurrent deletes of one id yield exactly one true", async () => {
  const created = await createSkill(
    db,
    createSkillInput.parse({ slug: nextSlug(), ...fields("del") })
  );
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const results = await Promise.all(
    Array.from({ length: 10 }, () => deleteSkill(db, created.skill.id))
  );
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await deleteSkill(db, created.skill.id), false);
  assert.equal(await getSkill(db, created.skill.id), undefined);
});

test("publishing an already published skill leaves updatedAt unchanged", async () => {
  const created = await createSkill(
    db,
    createSkillInput.parse({ slug: nextSlug(), ...fields("pub") })
  );
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const published = await setSkillStatus(db, created.skill.id, "published");
  assert.ok(published);
  const again = await setSkillStatus(db, created.skill.id, "published");
  assert.ok(again);
  assert.equal(again.updatedAt.getTime(), published.updatedAt.getTime());
});

test("a draft is hidden, visible once published, hidden again once unpublished", async () => {
  const created = await createSkill(
    db,
    createSkillInput.parse({ slug: nextSlug(), ...fields("vis") })
  );
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const { id } = created.skill;
  const skillSlug: Slug = slugSchema.parse(created.skill.slug);
  const listed = async () =>
    (await listPublished(db)).some((row) => row.slug === skillSlug);
  assert.equal(await listed(), false);
  assert.equal(await getPublished(db, skillSlug), undefined);
  await setSkillStatus(db, id, "published");
  assert.equal(await listed(), true);
  assert.ok(await getPublished(db, skillSlug));
  await setSkillStatus(db, id, "draft");
  assert.equal(await listed(), false);
  assert.equal(await getPublished(db, skillSlug), undefined);
});

test("getPublished returns no id and no status", async () => {
  const created = await createSkill(
    db,
    createSkillInput.parse({ slug: nextSlug(), ...fields("shape") })
  );
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  await setSkillStatus(db, created.skill.id, "published");
  const published = await getPublished(
    db,
    slugSchema.parse(created.skill.slug)
  );
  assert.ok(published);
  assert.equal("id" in published, false);
  assert.equal("status" in published, false);
});

test("updateSkill keeps the slug and increases updatedAt", async () => {
  const created = await createSkill(
    db,
    createSkillInput.parse({ slug: nextSlug(), ...fields("upd") })
  );
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const updated = await updateSkill(
    db,
    updateSkillInput.parse({
      id: created.skill.id,
      ...fields("upd"),
      name: "Renamed",
    })
  );
  assert.ok(updated);
  assert.equal(updated.slug, created.skill.slug);
  assert.equal(updated.name, "Renamed");
  assert.ok(updated.updatedAt.getTime() > created.skill.updatedAt.getTime());
});
