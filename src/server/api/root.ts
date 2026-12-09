import { auditRouter } from "~/server/api/routers/audit";
import { memberRouter } from "~/server/api/routers/member";
import { patRouter } from "~/server/api/routers/pat";
import { skillRouter } from "~/server/api/routers/skill";
import { tagRouter } from "~/server/api/routers/tag";
import {
  createCallerFactory,
  createTRPCRouter,
  publicProcedure,
} from "~/server/api/trpc";

export const appRouter = createTRPCRouter({
  health: publicProcedure.query(() => ({ ok: true as const })),
  skill: skillRouter,
  member: memberRouter,
  tag: tagRouter,
  pat: patRouter,
  audit: auditRouter,
});

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
