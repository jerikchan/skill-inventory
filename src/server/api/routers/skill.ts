import { TRPCError } from "@trpc/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "~/server/api/trpc";
import { skills } from "~/server/db/schema";
import { skillInput, skillStatus } from "~/server/skills/domain";

export const skillRouter = createTRPCRouter({
  listPublished: publicProcedure.query(({ ctx }) =>
    ctx.db.query.skills.findMany({
      where: eq(skills.status, "published"),
      orderBy: [desc(skills.updatedAt)],
      columns: {
        id: true,
        name: true,
        slug: true,
        description: true,
        content: true,
        status: true,
        updatedAt: true,
      },
    }),
  ),
  list: protectedProcedure.query(({ ctx }) =>
    ctx.db.query.skills.findMany({ orderBy: [desc(skills.updatedAt)] }),
  ),
  get: protectedProcedure
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const skill = await ctx.db.query.skills.findFirst({
        where: eq(skills.id, input.id),
      });
      if (!skill) throw new TRPCError({ code: "NOT_FOUND" });
      return skill;
    }),
  create: protectedProcedure
    .input(skillInput)
    .mutation(async ({ ctx, input }) => {
      const [skill] = await ctx.db
        .insert(skills)
        .values({ ...input, createdById: ctx.session.user.id })
        .returning();
      return skill;
    }),
  update: protectedProcedure
    .input(z.object({ id: z.number().int(), data: skillInput }))
    .mutation(async ({ ctx, input }) => {
      const [skill] = await ctx.db
        .update(skills)
        .set(input.data)
        .where(eq(skills.id, input.id))
        .returning();
      if (!skill) throw new TRPCError({ code: "NOT_FOUND" });
      return skill;
    }),
  setStatus: protectedProcedure
    .input(z.object({ id: z.number().int(), status: skillStatus }))
    .mutation(async ({ ctx, input }) => {
      const [skill] = await ctx.db
        .update(skills)
        .set({ status: input.status })
        .where(eq(skills.id, input.id))
        .returning();
      if (!skill) throw new TRPCError({ code: "NOT_FOUND" });
      return skill;
    }),
  delete: protectedProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const [skill] = await ctx.db
        .delete(skills)
        .where(eq(skills.id, input.id))
        .returning({ id: skills.id });
      if (!skill) throw new TRPCError({ code: "NOT_FOUND" });
      return skill;
    }),
});
