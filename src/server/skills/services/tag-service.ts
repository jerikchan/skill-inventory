import { asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";

import { skills, skillTags, tags } from "~/server/db/schema";
import { recordAudit } from "./audit-service";
import {
  badRequest,
  conflict,
  forbidden,
  isPgErrorCode,
  isUuid,
  notFound,
  type DbClient,
  type ServiceActor,
} from "./errors";
import { getSkillMemberRole } from "./member-service";

export const MAX_TAG_LENGTH = 32;
export const MAX_TAGS_PER_SKILL = 10;

const DEFAULT_TAG_LIST_LIMIT = 50;
const MAX_TAG_LIST_LIMIT = 200;

export type TagRow = typeof tags.$inferSelect;

export interface TagWithUsage {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
  readonly skillCount: number;
}

export function normalizeTagName(raw: string): string {
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) {
    throw badRequest("Tag name cannot be empty", "tagName");
  }
  if (normalized.length > MAX_TAG_LENGTH) {
    throw badRequest(
      `Tag name must be at most ${MAX_TAG_LENGTH} characters`,
      "tagName",
    );
  }
  return normalized;
}

function escapeLikePattern(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
}

export async function listAllTags(
  db: DbClient,
  options: { readonly query?: string; readonly limit?: number } = {},
): Promise<TagWithUsage[]> {
  const limit = options.limit ?? DEFAULT_TAG_LIST_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_TAG_LIST_LIMIT) {
    throw badRequest(
      `Limit must be an integer between 1 and ${MAX_TAG_LIST_LIMIT}`,
      "limit",
    );
  }

  const trimmedQuery = options.query?.trim().toLowerCase();
  const whereClause =
    trimmedQuery && trimmedQuery.length > 0
      ? ilike(tags.name, `%${escapeLikePattern(trimmedQuery)}%`)
      : undefined;

  return db
    .select({
      id: tags.id,
      name: tags.name,
      createdAt: tags.createdAt,
      skillCount: sql<number>`count(${skillTags.skillId})::int`,
    })
    .from(tags)
    .leftJoin(skillTags, eq(tags.id, skillTags.tagId))
    .where(whereClause)
    .groupBy(tags.id)
    .orderBy(desc(sql`count(${skillTags.skillId})`), asc(tags.name))
    .limit(limit);
}

export async function setSkillTags(
  db: DbClient,
  actor: ServiceActor,
  input: {
    readonly skillId: string;
    readonly tagNames: readonly string[];
  },
): Promise<Array<{ readonly id: string; readonly name: string }>> {
  if (!isUuid(input.skillId)) {
    throw notFound("Skill not found");
  }

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select({ id: skills.id })
      .from(skills)
      .where(eq(skills.id, input.skillId))
      .for("update");

    if (!skill) {
      throw notFound("Skill not found");
    }

    if (actor.role !== "admin") {
      const role = await getSkillMemberRole(tx, input.skillId, actor.userId);
      if (role !== "owner" && role !== "collaborator") {
        throw forbidden(
          "Only skill owners, collaborators, or admins can manage skill tags",
        );
      }
    }

    const uniqueNames = new Set<string>();
    for (const rawName of input.tagNames) {
      uniqueNames.add(normalizeTagName(rawName));
    }

    if (uniqueNames.size > MAX_TAGS_PER_SKILL) {
      throw badRequest(
        `A skill can have at most ${MAX_TAGS_PER_SKILL} tags`,
        "tagNames",
      );
    }

    const normalizedNames = Array.from(uniqueNames).sort();

    const beforeRows = await tx
      .select({ name: tags.name })
      .from(skillTags)
      .innerJoin(tags, eq(skillTags.tagId, tags.id))
      .where(eq(skillTags.skillId, input.skillId))
      .orderBy(asc(tags.name));

    const beforeTagNames = beforeRows.map((row) => row.name);

    let nextTagRows: Array<{ id: string; name: string }> = [];
    if (normalizedNames.length > 0) {
      await tx
        .insert(tags)
        .values(normalizedNames.map((name) => ({ name })))
        .onConflictDoNothing({ target: tags.name });

      nextTagRows = await tx
        .select({ id: tags.id, name: tags.name })
        .from(tags)
        .where(inArray(tags.name, normalizedNames))
        .orderBy(asc(tags.name));
    }

    await tx.delete(skillTags).where(eq(skillTags.skillId, input.skillId));

    if (nextTagRows.length > 0) {
      await tx.insert(skillTags).values(
        nextTagRows.map((tag) => ({
          skillId: input.skillId,
          tagId: tag.id,
        })),
      );
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "skill.tags.update",
      targetType: "skill",
      targetId: input.skillId,
      beforeState: { tags: beforeTagNames },
      afterState: { tags: nextTagRows.map((tag) => tag.name) },
    });

    return nextTagRows;
  });
}

export async function adminRenameTag(
  db: DbClient,
  actor: ServiceActor,
  input: { readonly tagId: string; readonly newName: string },
): Promise<TagRow> {
  if (actor.role !== "admin") {
    throw forbidden("Only admins can rename tags");
  }

  const normalized = normalizeTagName(input.newName);
  if (!isUuid(input.tagId)) {
    throw notFound("Tag not found");
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tags)
      .where(eq(tags.id, input.tagId))
      .for("update");

    if (!existing) {
      throw notFound("Tag not found");
    }

    if (existing.name === normalized) {
      return existing;
    }

    const [duplicate] = await tx
      .select({ id: tags.id })
      .from(tags)
      .where(eq(tags.name, normalized))
      .limit(1);

    if (duplicate) {
      throw conflict(`Tag "${normalized}" already exists`, "newName");
    }

    let updated: TagRow | undefined;
    try {
      [updated] = await tx
        .update(tags)
        .set({ name: normalized })
        .where(eq(tags.id, input.tagId))
        .returning();
    } catch (error) {
      if (isPgErrorCode(error, "23505")) {
        throw conflict(`Tag "${normalized}" already exists`, "newName");
      }
      throw error;
    }

    if (!updated) {
      throw notFound("Tag not found");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "tag.rename",
      targetType: "tag",
      targetId: updated.id,
      beforeState: { name: existing.name },
      afterState: { name: updated.name },
    });

    return updated;
  });
}

export async function adminMergeTags(
  db: DbClient,
  actor: ServiceActor,
  input: { readonly sourceTagId: string; readonly targetTagId: string },
): Promise<{ readonly targetTag: TagRow; readonly mergedSkillCount: number }> {
  if (actor.role !== "admin") {
    throw forbidden("Only admins can merge tags");
  }

  if (input.sourceTagId === input.targetTagId) {
    throw badRequest("Source and target tags must be different", "targetTagId");
  }

  if (!isUuid(input.sourceTagId)) {
    throw notFound("Source tag not found", "sourceTagId");
  }
  if (!isUuid(input.targetTagId)) {
    throw notFound("Target tag not found", "targetTagId");
  }

  return db.transaction(async (tx) => {
    const lockedTags = await tx
      .select()
      .from(tags)
      .where(inArray(tags.id, [input.sourceTagId, input.targetTagId]))
      .orderBy(asc(tags.id))
      .for("update");

    const source = lockedTags.find((tag) => tag.id === input.sourceTagId);
    if (!source) {
      throw notFound("Source tag not found", "sourceTagId");
    }

    const target = lockedTags.find((tag) => tag.id === input.targetTagId);
    if (!target) {
      throw notFound("Target tag not found", "targetTagId");
    }

    const sourceMappings = await tx
      .select({ skillId: skillTags.skillId })
      .from(skillTags)
      .where(eq(skillTags.tagId, source.id));

    if (sourceMappings.length > 0) {
      await tx
        .insert(skillTags)
        .values(
          sourceMappings.map((mapping) => ({
            skillId: mapping.skillId,
            tagId: target.id,
          })),
        )
        .onConflictDoNothing({
          target: [skillTags.skillId, skillTags.tagId],
        });
    }

    await tx.delete(tags).where(eq(tags.id, source.id));

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "tag.merge",
      targetType: "tag",
      targetId: target.id,
      beforeState: {
        sourceTag: { id: source.id, name: source.name },
        targetTag: { id: target.id, name: target.name },
        movedSkillCount: sourceMappings.length,
      },
      afterState: {
        targetTag: { id: target.id, name: target.name },
        deletedSourceTagId: source.id,
      },
    });

    return {
      targetTag: target,
      mergedSkillCount: sourceMappings.length,
    };
  });
}

export async function adminDeleteTag(
  db: DbClient,
  actor: ServiceActor,
  input: { readonly tagId: string },
): Promise<{ readonly deletedTagId: string; readonly name: string }> {
  if (actor.role !== "admin") {
    throw forbidden("Only admins can delete tags");
  }

  if (!isUuid(input.tagId)) {
    throw notFound("Tag not found");
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tags)
      .where(eq(tags.id, input.tagId))
      .for("update");

    if (!existing) {
      throw notFound("Tag not found");
    }

    const [usage] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(skillTags)
      .where(eq(skillTags.tagId, existing.id));

    await tx.delete(tags).where(eq(tags.id, existing.id));

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "tag.delete",
      targetType: "tag",
      targetId: existing.id,
      beforeState: {
        id: existing.id,
        name: existing.name,
        skillCount: usage?.count ?? 0,
      },
      afterState: null,
    });

    return {
      deletedTagId: existing.id,
      name: existing.name,
    };
  });
}
