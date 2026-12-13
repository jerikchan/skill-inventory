import { protectedProcedure, publicProcedure, router } from "../index";
import { skillRouter } from "./skill";

export const appRouter = router({
  healthCheck: publicProcedure.query(() => "OK"),
  privateData: protectedProcedure.query(({ ctx }) => ({
    message: "This is private",
    user: ctx.session.user,
  })),
  skill: skillRouter,
});
export type AppRouter = typeof appRouter;
