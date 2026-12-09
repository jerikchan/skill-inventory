import { z } from "zod";

import {
  adminProcedure,
  assertSkillReadable,
  createTRPCRouter,
  readProcedure,
  resolveSkillByTarget,
} from "~/server/api/trpc";
import { listAll, listBySkill } from "~/server/skills/services";

export const auditRouter = createTRPCRouter({
  listBySkill: readProcedure
    .input(
      z
        .object({
          skillId: z.string().min(1).optional(),
          slug: z.string().min(1).optional(),
          page: z.number().int().min(1).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .refine(
          (value) => value.skillId !== undefined || value.slug !== undefined,
          { message: "Either skillId or slug must be provided" },
        ),
    )
    .query(async ({ ctx, input }) => {
      const skill = await resolveSkillByTarget(ctx.db, input);
      await assertSkillReadable(ctx.db, skill.id, ctx.readPrincipal);
      return listBySkill(ctx.db, {
        skillId: skill.id,
        page: input.page,
        limit: input.limit,
      });
    }),

  listAll: adminProcedure
    .input(
      z
        .object({
          action: z.string().min(1).optional(),
          actorId: z.string().min(1).optional(),
          targetType: z.string().min(1).optional(),
          page: z.number().int().min(1).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .optional(),
    )
    .query(({ ctx, input }) => listAll(ctx.db, ctx.actor, input ?? {})),
});
