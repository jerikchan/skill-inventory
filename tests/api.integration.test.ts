import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { GET } from "~/app/api/skills/[slug]/route";
import { db } from "~/server/db";
import { skills, user } from "~/server/db/schema";

const suffix = crypto.randomUUID();
const userId = `api-test-${suffix}`;
const publishedSlug = `api-test-published-${suffix}`;
const draftSlug = `api-test-draft-${suffix}`;

describe("published Skill API", () => {
  beforeAll(async () => {
    const now = new Date();
    await db.insert(user).values({
      id: userId,
      name: "API test",
      email: `${userId}@example.test`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(skills).values([
      {
        name: "Published fixture",
        slug: publishedSlug,
        description: "Public",
        content: "# Published",
        status: "published",
        createdById: userId,
      },
      {
        name: "Draft fixture",
        slug: draftSlug,
        description: "Private",
        content: "# Draft",
        status: "draft",
        createdById: userId,
      },
    ]);
  });

  afterAll(async () => {
    await db
      .delete(skills)
      .where(inArray(skills.slug, [publishedSlug, draftSlug]));
    await db.delete(user).where(eq(user.id, userId));
  });

  it("returns published content and hides drafts and unknown slugs", async () => {
    const published = await GET(new Request("http://localhost/api/skills"), {
      params: Promise.resolve({ slug: publishedSlug }),
    });
    expect(published.status).toBe(200);
    await expect(published.json()).resolves.toMatchObject({
      slug: publishedSlug,
      content: "# Published",
    });

    const draft = await GET(new Request("http://localhost/api/skills"), {
      params: Promise.resolve({ slug: draftSlug }),
    });
    expect(draft.status).toBe(404);
    const missing = await GET(new Request("http://localhost/api/skills"), {
      params: Promise.resolve({ slug: `${draftSlug}-missing` }),
    });
    expect(missing.status).toBe(404);
  });
});
