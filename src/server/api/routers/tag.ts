import { z } from "zod";

import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
  readProcedure,
  resolveSkillByTarget,
} from "~/server/api/trpc";
import {
  adminDeleteTag,
  adminMergeTags,
  adminRenameTag,
  listAllTags,
  setSkillTags,
} from "~/server/skills/services";

export const tagRouter = createTRPCRouter({
  listAll: readProcedure
    .input(
      z
        .object({
          query: z.string().optional(),
          limit: z.number().int().min(1).max(200).optional(),
        })
        .optional(),
    )
    .query(({ ctx, input }) => listAllTags(ctx.db, input ?? {})),

  setSkillTags: protectedProcedure
    .input(
      z
        .object({
          skillId: z.string().min(1).optional(),
          slug: z.string().min(1).optional(),
          tagNames: z.array(z.string()),
        })
        .refine(
          (value) => value.skillId !== undefined || value.slug !== undefined,
          { message: "Either skillId or slug must be provided" },
        ),
    )
    .mutation(async ({ ctx, input }) => {
      const skill = await resolveSkillByTarget(ctx.db, input);
      return setSkillTags(ctx.db, ctx.actor, {
        skillId: skill.id,
        tagNames: input.tagNames,
      });
    }),

  adminRename: adminProcedure
    .input(
      z.object({
        tagId: z.string().min(1),
        newName: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) =>
      adminRenameTag(ctx.db, ctx.actor, {
        tagId: input.tagId,
        newName: input.newName,
      }),
    ),

  adminMerge: adminProcedure
    .input(
      z.object({
        sourceTagId: z.string().min(1),
        targetTagId: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) =>
      adminMergeTags(ctx.db, ctx.actor, {
        sourceTagId: input.sourceTagId,
        targetTagId: input.targetTagId,
      }),
    ),

  adminDelete: adminProcedure
    .input(
      z.object({
        tagId: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) =>
      adminDeleteTag(ctx.db, ctx.actor, {
        tagId: input.tagId,
      }),
    ),
});
