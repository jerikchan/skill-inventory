import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { t } from "@skill-inventory/api";
import { appRouter } from "@skill-inventory/api/routers/index";
import { slugSchema } from "@skill-inventory/api/skill/schema";
import { createDb } from "@skill-inventory/db";
import { skill } from "@skill-inventory/db/schema/index";
import { TRPCError } from "@trpc/server";
import { eq, like } from "drizzle-orm";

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

const caller = t.createCallerFactory(appRouter)({
  session: { user: { id: "user-1" } } as never,
  db,
});

const loggedOut = t.createCallerFactory(appRouter)({
  session: null,
  db,
});

const codeOf = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (error) {
    assert.ok(error instanceof TRPCError);
    return error.code;
  }
  assert.fail("expected a TRPCError");
};

const unknownId = "00000000-0000-4000-8000-000000000000";

after(async () => {
  await db.delete(skill).where(like(skill.slug, `zz-test-${runId}-%`));
});

test("a logged-out caller gets UNAUTHORIZED from skill.list", async () => {
  assert.equal(await codeOf(() => loggedOut.skill.list()), "UNAUTHORIZED");
});

test("skill.create with a duplicate slug throws CONFLICT", async () => {
  const input = { slug: nextSlug(), ...fields("dup") };
  const created = await caller.skill.create(input);
  assert.equal(created.status, "draft");
  assert.equal(await codeOf(() => caller.skill.create(input)), "CONFLICT");
});

test("get, update, setStatus and delete on an unknown id throw NOT_FOUND", async () => {
  assert.equal(
    await codeOf(() => caller.skill.get({ id: unknownId })),
    "NOT_FOUND"
  );
  assert.equal(
    await codeOf(() => caller.skill.update({ id: unknownId, ...fields("x") })),
    "NOT_FOUND"
  );
  assert.equal(
    await codeOf(() =>
      caller.skill.setStatus({ id: unknownId, status: "published" })
    ),
    "NOT_FOUND"
  );
  assert.equal(
    await codeOf(() => caller.skill.delete({ id: unknownId })),
    "NOT_FOUND"
  );
});

test("skill.create returns a draft and skill.delete returns the id", async () => {
  const created = await caller.skill.create({
    slug: nextSlug(),
    ...fields("ok"),
  });
  assert.equal(created.status, "draft");
  assert.deepEqual(await caller.skill.delete({ id: created.id }), {
    id: created.id,
  });
});

test("a slug that breaks the schema throws BAD_REQUEST and creates no row", async () => {
  const before = await db
    .select({ id: skill.id })
    .from(skill)
    .where(eq(skill.slug, "Bad Slug"));
  assert.equal(
    await codeOf(() =>
      caller.skill.create({ slug: "Bad Slug" as never, ...fields("bad") })
    ),
    "BAD_REQUEST"
  );
  const afterRows = await db
    .select({ id: skill.id })
    .from(skill)
    .where(eq(skill.slug, "Bad Slug"));
  assert.deepEqual(afterRows, before);
});
