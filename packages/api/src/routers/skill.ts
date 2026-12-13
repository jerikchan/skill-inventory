import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure, router } from "../index";
import {
  createSkill,
  deleteSkill,
  getSkill,
  listSkills,
  setSkillStatus,
  updateSkill,
} from "../skill/repository";
import {
  createSkillInput,
  idSchema,
  setStatusInput,
  updateSkillInput,
} from "../skill/schema";

const orNotFound = <T>(value: T | undefined | false): T => {
  if (value === undefined || value === false) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Skill 不存在" });
  }
  return value;
};

const idInput = z.object({ id: idSchema });

export const skillRouter = router({
  list: protectedProcedure.query(({ ctx }) => listSkills(ctx.db)),

  get: protectedProcedure
    .input(idInput)
    .query(async ({ ctx, input }) =>
      orNotFound(await getSkill(ctx.db, input.id))
    ),

  create: protectedProcedure
    .input(createSkillInput)
    .mutation(async ({ ctx, input }) => {
      const result = await createSkill(ctx.db, input);
      if (!result.ok) {
        throw new TRPCError({ code: "CONFLICT", message: "slug 已存在" });
      }
      return result.skill;
    }),

  update: protectedProcedure
    .input(updateSkillInput)
    .mutation(async ({ ctx, input }) =>
      orNotFound(await updateSkill(ctx.db, input))
    ),

  setStatus: protectedProcedure
    .input(setStatusInput)
    .mutation(async ({ ctx, input }) =>
      orNotFound(await setSkillStatus(ctx.db, input.id, input.status))
    ),

  delete: protectedProcedure.input(idInput).mutation(async ({ ctx, input }) => {
    orNotFound(await deleteSkill(ctx.db, input.id));
    return { id: input.id };
  }),
});
