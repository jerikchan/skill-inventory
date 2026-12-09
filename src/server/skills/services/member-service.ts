import { and, asc, desc, eq, sql } from "drizzle-orm";

import { skillMembers, skills, user } from "~/server/db/schema";
import { recordAudit } from "./audit-service";
import {
  badRequest,
  conflict,
  forbidden,
  isUuid,
  notFound,
  type DbClient,
  type ServiceActor,
  type SkillMemberRole,
} from "./errors";

export type SkillMemberRow = typeof skillMembers.$inferSelect;

export interface SkillMemberDetail {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly role: SkillMemberRole;
}

export async function getSkillMemberRole(
  db: DbClient,
  skillId: string,
  userId: string,
): Promise<SkillMemberRole | null> {
  if (!isUuid(skillId)) return null;

  const [row] = await db
    .select({ role: skillMembers.role })
    .from(skillMembers)
    .where(
      and(eq(skillMembers.skillId, skillId), eq(skillMembers.userId, userId)),
    )
    .limit(1);

  return row?.role ?? null;
}

export async function listSkillMembers(
  db: DbClient,
  skillId: string,
): Promise<SkillMemberDetail[]> {
  if (!isUuid(skillId)) return [];

  return db
    .select({
      userId: user.id,
      name: user.name,
      email: user.email,
      role: skillMembers.role,
    })
    .from(skillMembers)
    .innerJoin(user, eq(skillMembers.userId, user.id))
    .where(eq(skillMembers.skillId, skillId))
    .orderBy(
      desc(sql`case when ${skillMembers.role} = 'owner' then 1 else 0 end`),
      asc(user.name),
      asc(user.email),
    );
}

export async function upsertSkillMember(
  db: DbClient,
  actor: ServiceActor,
  input: {
    readonly skillId: string;
    readonly targetUserId: string;
    readonly role: SkillMemberRole;
  },
): Promise<SkillMemberRow> {
  if (input.role !== "owner" && input.role !== "collaborator") {
    throw badRequest('Role must be "owner" or "collaborator"', "role");
  }

  if (!isUuid(input.skillId)) {
    throw notFound("Skill not found");
  }

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select({ id: skills.id, status: skills.status })
      .from(skills)
      .where(eq(skills.id, input.skillId))
      .for("update");

    if (!skill) {
      throw notFound("Skill not found");
    }

    const members = await tx
      .select({
        userId: skillMembers.userId,
        role: skillMembers.role,
      })
      .from(skillMembers)
      .where(eq(skillMembers.skillId, input.skillId))
      .for("update");

    if (actor.role !== "admin") {
      const actorMember = members.find((m) => m.userId === actor.userId);
      if (actorMember?.role !== "owner") {
        throw forbidden("Only skill owners or admins can manage skill members");
      }
    }

    const [targetUser] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, input.targetUserId))
      .limit(1);

    if (!targetUser) {
      throw notFound("Target user not found", "targetUserId");
    }

    const existing = members.find((m) => m.userId === input.targetUserId);
    if (
      skill.status === "active" &&
      existing?.role === "owner" &&
      input.role === "collaborator"
    ) {
      const ownerCount = members.filter((m) => m.role === "owner").length;
      if (ownerCount <= 1) {
        throw conflict(
          "An active skill must retain at least one owner",
          "role",
        );
      }
    }

    const [saved] = await tx
      .insert(skillMembers)
      .values({
        skillId: input.skillId,
        userId: input.targetUserId,
        role: input.role,
      })
      .onConflictDoUpdate({
        target: [skillMembers.skillId, skillMembers.userId],
        set: { role: input.role },
      })
      .returning();

    if (!saved) {
      throw new Error("Failed to upsert skill member");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "skill.member.upsert",
      targetType: "skill",
      targetId: input.skillId,
      beforeState: existing
        ? { userId: existing.userId, role: existing.role }
        : null,
      afterState: { userId: saved.userId, role: saved.role },
    });

    return saved;
  });
}

export async function removeSkillMember(
  db: DbClient,
  actor: ServiceActor,
  input: {
    readonly skillId: string;
    readonly targetUserId: string;
  },
): Promise<{
  readonly skillId: string;
  readonly userId: string;
  readonly removedRole: SkillMemberRole;
}> {
  if (!isUuid(input.skillId)) {
    throw notFound("Skill not found");
  }

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select({ id: skills.id, status: skills.status })
      .from(skills)
      .where(eq(skills.id, input.skillId))
      .for("update");

    if (!skill) {
      throw notFound("Skill not found");
    }

    const members = await tx
      .select({
        userId: skillMembers.userId,
        role: skillMembers.role,
      })
      .from(skillMembers)
      .where(eq(skillMembers.skillId, input.skillId))
      .for("update");

    if (actor.role !== "admin") {
      const actorMember = members.find((m) => m.userId === actor.userId);
      if (actorMember?.role !== "owner") {
        throw forbidden("Only skill owners or admins can remove skill members");
      }
    }

    const target = members.find((m) => m.userId === input.targetUserId);
    if (!target) {
      throw notFound("Skill member not found", "targetUserId");
    }

    if (skill.status === "active" && target.role === "owner") {
      const ownerCount = members.filter((m) => m.role === "owner").length;
      if (ownerCount <= 1) {
        throw conflict("Cannot remove the last owner of an active skill");
      }
    }

    await tx
      .delete(skillMembers)
      .where(
        and(
          eq(skillMembers.skillId, input.skillId),
          eq(skillMembers.userId, input.targetUserId),
        ),
      );

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "skill.member.remove",
      targetType: "skill",
      targetId: input.skillId,
      beforeState: { userId: target.userId, role: target.role },
      afterState: null,
    });

    return {
      skillId: input.skillId,
      userId: target.userId,
      removedRole: target.role,
    };
  });
}
