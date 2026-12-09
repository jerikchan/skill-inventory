import { sql } from "drizzle-orm";
import { z } from "zod";

import {
  assertSkillReadable,
  createTRPCRouter,
  protectedProcedure,
  readProcedure,
  resolveSkillByTarget,
} from "~/server/api/trpc";
import { user } from "~/server/db/schema";
import {
  getSkillMemberRole,
  listSkillMembers,
  removeSkillMember,
  SkillboxError,
  upsertSkillMember,
} from "~/server/skills/services";

const skillTargetSchema = z
  .object({
    skillId: z.string().min(1).optional(),
    slug: z.string().min(1).optional(),
  })
  .refine((value) => value.skillId !== undefined || value.slug !== undefined, {
    message: "Either skillId or slug must be provided",
  });

export const memberRouter = createTRPCRouter({
  list: readProcedure.input(skillTargetSchema).query(async ({ ctx, input }) => {
    const skill = await resolveSkillByTarget(ctx.db, input);
    await assertSkillReadable(ctx.db, skill.id, ctx.readPrincipal);
    return listSkillMembers(ctx.db, skill.id);
  }),

  upsert: protectedProcedure
    .input(
      z
        .object({
          skillId: z.string().min(1).optional(),
          slug: z.string().min(1).optional(),
          targetUserId: z.string().min(1).optional(),
          targetEmail: z.email().optional(),
          role: z.enum(["owner", "collaborator"]),
        })
        .refine(
          (value) => value.skillId !== undefined || value.slug !== undefined,
          { message: "Either skillId or slug must be provided" },
        )
        .refine(
          (value) =>
            value.targetUserId !== undefined || value.targetEmail !== undefined,
          { message: "Either targetUserId or targetEmail must be provided" },
        ),
    )
    .mutation(async ({ ctx, input }) => {
      const skill = await resolveSkillByTarget(ctx.db, input);

      if (ctx.actor.role !== "admin") {
        const actorRole = await getSkillMemberRole(
          ctx.db,
          skill.id,
          ctx.actor.userId,
        );
        if (actorRole !== "owner") {
          throw SkillboxError.forbidden(
            "Only skill owners or admins can manage skill members",
          );
        }
      }

      let targetUserId = input.targetUserId;
      if (targetUserId === undefined && input.targetEmail !== undefined) {
        const normalizedEmail = input.targetEmail.trim().toLowerCase();
        const [foundUser] = await ctx.db
          .select({ id: user.id })
          .from(user)
          .where(sql`lower(${user.email}) = ${normalizedEmail}`)
          .limit(1);

        if (!foundUser) {
          throw SkillboxError.notFound(
            `User with email "${input.targetEmail}" not found`,
            "targetEmail",
          );
        }
        targetUserId = foundUser.id;
      }

      if (!targetUserId) {
        throw SkillboxError.badRequest(
          "Either targetUserId or targetEmail must be provided",
        );
      }

      return upsertSkillMember(ctx.db, ctx.actor, {
        skillId: skill.id,
        targetUserId,
        role: input.role,
      });
    }),

  remove: protectedProcedure
    .input(
      z
        .object({
          skillId: z.string().min(1).optional(),
          slug: z.string().min(1).optional(),
          targetUserId: z.string().min(1),
        })
        .refine(
          (value) => value.skillId !== undefined || value.slug !== undefined,
          { message: "Either skillId or slug must be provided" },
        ),
    )
    .mutation(async ({ ctx, input }) => {
      const skill = await resolveSkillByTarget(ctx.db, input);
      return removeSkillMember(ctx.db, ctx.actor, {
        skillId: skill.id,
        targetUserId: input.targetUserId,
      });
    }),
});
