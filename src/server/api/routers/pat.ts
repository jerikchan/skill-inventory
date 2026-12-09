import { z } from "zod";

import {
  adminProcedure,
  createTRPCRouter,
  protectedProcedure,
} from "~/server/api/trpc";
import {
  adminRevokePat,
  createPat,
  listMine,
  revokePat,
} from "~/server/skills/services";

export const patRouter = createTRPCRouter({
  listMine: protectedProcedure.query(({ ctx }) => listMine(ctx.db, ctx.actor)),

  create: protectedProcedure
    .input(
      z.object({
        name: z.string().min(1).max(80),
        expiresInDays: z
          .union([z.literal(30), z.literal(90), z.literal(365), z.null()])
          .optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      createPat(ctx.db, ctx.actor, {
        name: input.name,
        expiresInDays: input.expiresInDays,
      }),
    ),

  revoke: protectedProcedure
    .input(
      z.object({
        tokenId: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) => revokePat(ctx.db, ctx.actor, input.tokenId)),

  adminRevoke: adminProcedure
    .input(
      z.object({
        tokenId: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) =>
      adminRevokePat(ctx.db, ctx.actor, input.tokenId),
    ),
});
