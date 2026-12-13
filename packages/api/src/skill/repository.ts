import type { Database } from "@skill-inventory/db";
import type {
  PublishedSkill,
  PublishedSummary,
  Skill,
  SkillStatus,
  SkillSummary,
} from "@skill-inventory/db/schema/index";
import { skill } from "@skill-inventory/db/schema/index";
import { and, asc, desc, eq, sql } from "drizzle-orm";

import type { Slug } from "./schema";

type CreateSkillInput = Pick<
  Skill,
  "slug" | "name" | "description" | "content"
>;
type UpdateSkillInput = Pick<Skill, "id" | "name" | "description" | "content">;

const summaryColumns = {
  id: skill.id,
  slug: skill.slug,
  name: skill.name,
  description: skill.description,
  status: skill.status,
  createdAt: skill.createdAt,
  updatedAt: skill.updatedAt,
};

const publishedSummaryColumns = {
  slug: skill.slug,
  name: skill.name,
  description: skill.description,
  updatedAt: skill.updatedAt,
};

const publishedColumns = {
  ...publishedSummaryColumns,
  content: skill.content,
};

const firstRow = <T>(rows: T[]): T | undefined => rows[0];

export const createSkill = async (
  db: Database,
  input: CreateSkillInput
): Promise<
  { ok: true; skill: Skill } | { ok: false; reason: "slug_taken" }
> => {
  const rows = await db
    .insert(skill)
    .values(input)
    .onConflictDoNothing({ target: skill.slug })
    .returning();
  const row = firstRow(rows);
  if (!row) {
    return { ok: false, reason: "slug_taken" };
  }
  return { ok: true, skill: row };
};

export const listSkills = async (db: Database): Promise<SkillSummary[]> =>
  db.select(summaryColumns).from(skill).orderBy(desc(skill.updatedAt));

export const getSkill = async (
  db: Database,
  id: string
): Promise<Skill | undefined> =>
  firstRow(await db.select().from(skill).where(eq(skill.id, id)));

export const updateSkill = async (
  db: Database,
  input: UpdateSkillInput
): Promise<Skill | undefined> =>
  firstRow(
    await db
      .update(skill)
      .set({
        name: input.name,
        description: input.description,
        content: input.content,
        updatedAt: sql`now()`,
      })
      .where(eq(skill.id, input.id))
      .returning()
  );

export const setSkillStatus = async (
  db: Database,
  id: string,
  status: SkillStatus
): Promise<Skill | undefined> =>
  firstRow(
    await db
      .update(skill)
      .set({
        status,
        updatedAt: sql`case when ${skill.status} = ${status} then ${skill.updatedAt} else now() end`,
      })
      .where(eq(skill.id, id))
      .returning()
  );

export const deleteSkill = async (
  db: Database,
  id: string
): Promise<boolean> => {
  const rows = await db
    .delete(skill)
    .where(eq(skill.id, id))
    .returning({ id: skill.id });
  return rows.length > 0;
};

export const listPublished = async (
  db: Database
): Promise<PublishedSummary[]> =>
  db
    .select(publishedSummaryColumns)
    .from(skill)
    .where(eq(skill.status, "published"))
    .orderBy(asc(skill.slug));

export const getPublished = async (
  db: Database,
  slug: Slug
): Promise<PublishedSkill | undefined> =>
  firstRow(
    await db
      .select(publishedColumns)
      .from(skill)
      .where(and(eq(skill.slug, slug), eq(skill.status, "published")))
  );
