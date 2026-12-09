import { initTRPC, TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";
import superjson from "superjson";
import { ZodError } from "zod";

import { env } from "~/env";
import { auth } from "~/server/better-auth";
import type { Session } from "~/server/better-auth/config";
import { db } from "~/server/db";
import { skills, skillVersions } from "~/server/db/schema";
import {
  PackageValidationError,
  parseSlug,
  type ReadPrincipal,
  type WriteActor,
} from "~/server/skills/core";
import {
  getSkillMemberRole,
  isUuid,
  PAT_PREFIX,
  SkillboxError,
  type Database,
  type DbClient,
} from "~/server/skills/services";
import {
  createS3BlobStoreFromEnv,
  type BlobStore,
} from "~/server/skills/storage";

let defaultBlobStore: BlobStore | null = null;

export function getDefaultBlobStore(): BlobStore {
  defaultBlobStore ??= createS3BlobStoreFromEnv();
  return defaultBlobStore;
}

export function getAuthorizationBearerToken(headers: Headers): string | null {
  const authorization = headers.get("authorization");
  if (!authorization) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1] ?? null;
}

export function isPatBearerRequest(headers: Headers): boolean {
  const token = getAuthorizationBearerToken(headers);
  return token?.startsWith(PAT_PREFIX) ?? false;
}

export function resolveUserRole(role: unknown): "user" | "admin" {
  return role === "admin" ? "admin" : "user";
}

export function mapDomainErrorToTRPCError(error: unknown): TRPCError | null {
  if (error instanceof SkillboxError) {
    return new TRPCError({
      code: error.code,
      message: error.message,
      cause: error,
    });
  }
  if (error instanceof PackageValidationError) {
    return new TRPCError({
      code: "BAD_REQUEST",
      message: error.message,
      cause: error,
    });
  }
  return null;
}

export interface CreateTRPCContextOptions {
  readonly headers: Headers;
  readonly db?: Database;
  readonly blobStore?: BlobStore;
  readonly session?: Session | null;
  readonly allowAnonymousRead?: boolean;
}

export const createTRPCContext = async (opts: CreateTRPCContextOptions) => {
  const patRejected = isPatBearerRequest(opts.headers);
  const session = patRejected
    ? null
    : opts.session !== undefined
      ? opts.session
      : await auth.api.getSession({
          headers: opts.headers,
        });

  return {
    headers: opts.headers,
    db: opts.db ?? db,
    blobStore: opts.blobStore ?? getDefaultBlobStore(),
    session,
    allowAnonymousRead: opts.allowAnonymousRead ?? env.ALLOW_ANONYMOUS_READ,
  };
};

const t = initTRPC.context<typeof createTRPCContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    const field =
      error.cause instanceof SkillboxError ||
      error.cause instanceof PackageValidationError
        ? (error.cause.field ?? null)
        : null;
    const validationCode =
      error.cause instanceof PackageValidationError ? error.cause.code : null;

    return {
      ...shape,
      data: {
        ...shape.data,
        field,
        validationCode,
        zodError:
          error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

export const createCallerFactory = t.createCallerFactory;
export const createTRPCRouter = t.router;

const errorMappingMiddleware = t.middleware(async ({ next }) => {
  const result = await next();
  if (!result.ok) {
    const mapped = mapDomainErrorToTRPCError(result.error.cause);
    if (mapped) {
      throw mapped;
    }
  }
  return result;
});

const rejectPatMiddleware = t.middleware(({ ctx, next }) => {
  if (isPatBearerRequest(ctx.headers)) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Personal access tokens are not accepted on internal endpoints",
    });
  }
  if (getAuthorizationBearerToken(ctx.headers) !== null && !ctx.session?.user) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Bearer tokens are not accepted on internal endpoints",
    });
  }
  return next();
});

const baseProcedure = t.procedure
  .use(errorMappingMiddleware)
  .use(rejectPatMiddleware);

export const publicProcedure = baseProcedure;

export const readProcedure = baseProcedure.use(({ ctx, next }) => {
  if (ctx.session?.user) {
    const readPrincipal: ReadPrincipal = {
      kind: "user",
      userId: ctx.session.user.id,
      role: resolveUserRole(ctx.session.user.role),
    };
    return next({
      ctx: {
        readPrincipal,
      },
    });
  }

  if (ctx.allowAnonymousRead) {
    const readPrincipal: ReadPrincipal = { kind: "anonymous" };
    return next({
      ctx: {
        readPrincipal,
      },
    });
  }

  throw new TRPCError({
    code: "UNAUTHORIZED",
    message: "Authentication required",
  });
});

export const protectedProcedure = baseProcedure.use(({ ctx, next }) => {
  if (!ctx.session?.user) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Authentication required",
    });
  }

  const actor: WriteActor = {
    userId: ctx.session.user.id,
    role: resolveUserRole(ctx.session.user.role),
  };

  return next({
    ctx: {
      session: { ...ctx.session, user: ctx.session.user },
      actor,
    },
  });
});

export const adminProcedure = protectedProcedure.use(({ ctx, next }) => {
  if (ctx.actor.role !== "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Admin privileges required",
    });
  }

  return next({
    ctx: {
      actor: {
        userId: ctx.actor.userId,
        role: "admin" as const,
      },
    },
  });
});

export interface SkillTargetInput {
  readonly skillId?: string;
  readonly slug?: string;
}

export async function resolveSkillByTarget(
  dbClient: DbClient,
  target: SkillTargetInput,
): Promise<{
  readonly id: string;
  readonly slug: string;
  readonly status: "active" | "archived";
}> {
  if (target.skillId !== undefined) {
    if (!isUuid(target.skillId)) {
      throw SkillboxError.notFound("Skill not found", "skillId");
    }

    const [row] = await dbClient
      .select({
        id: skills.id,
        slug: skills.slug,
        status: skills.status,
      })
      .from(skills)
      .where(eq(skills.id, target.skillId))
      .limit(1);

    if (!row) {
      throw SkillboxError.notFound("Skill not found", "skillId");
    }

    if (target.slug !== undefined) {
      const parsedSlug = parseSlug(target.slug);
      if (row.slug !== parsedSlug) {
        throw SkillboxError.notFound("Skill not found", "slug");
      }
    }

    return row;
  }

  if (target.slug !== undefined) {
    const parsedSlug = parseSlug(target.slug);
    const [row] = await dbClient
      .select({
        id: skills.id,
        slug: skills.slug,
        status: skills.status,
      })
      .from(skills)
      .where(eq(skills.slug, parsedSlug))
      .limit(1);

    if (!row) {
      throw SkillboxError.notFound(`Skill "${parsedSlug}" not found`, "slug");
    }

    return row;
  }

  throw SkillboxError.badRequest("Either skillId or slug must be provided");
}

export async function assertSkillReadable(
  dbClient: DbClient,
  skillId: string,
  principal: ReadPrincipal,
): Promise<void> {
  if (principal.kind === "user" && principal.role === "admin") {
    return;
  }

  const [released] = await dbClient
    .select({ id: skillVersions.id })
    .from(skillVersions)
    .where(
      and(
        eq(skillVersions.skillId, skillId),
        inArray(skillVersions.status, ["published", "deprecated"]),
      ),
    )
    .limit(1);

  if (released) {
    return;
  }

  if (principal.kind === "user") {
    const role = await getSkillMemberRole(dbClient, skillId, principal.userId);
    if (role === "owner" || role === "collaborator") {
      return;
    }
  }

  throw SkillboxError.notFound("Skill not found");
}
