import crypto from "node:crypto";

import { desc, eq } from "drizzle-orm";

import { personalAccessTokens } from "~/server/db/schema";
import { recordAudit } from "./audit-service";
import {
  badRequest,
  forbidden,
  isUuid,
  notFound,
  type DbClient,
  type ServiceActor,
} from "./errors";

export const PAT_PREFIX = "skbox_pat_";
export const PAT_PREFIX_STORE_LENGTH = 16;
export const PAT_LAST_USED_THROTTLE_MS = 5 * 60 * 1000;

const MAX_PAT_NAME_LENGTH = 80;
const DAY_MS = 24 * 60 * 60 * 1000;
const ALLOWED_EXPIRES_IN_DAYS = new Set([30, 90, 365]);

export type PatExpiresInDays = 30 | 90 | 365 | null;

export type PatRecord = Omit<
  typeof personalAccessTokens.$inferSelect,
  "tokenHash"
>;

export interface CreatePatResult {
  readonly token: string;
  readonly record: PatRecord;
}

export interface VerifiedPat {
  readonly tokenId: string;
  readonly userId: string;
}

const patPublicColumns = {
  id: personalAccessTokens.id,
  userId: personalAccessTokens.userId,
  name: personalAccessTokens.name,
  tokenPrefix: personalAccessTokens.tokenPrefix,
  expiresAt: personalAccessTokens.expiresAt,
  revokedAt: personalAccessTokens.revokedAt,
  revokedBy: personalAccessTokens.revokedBy,
  lastUsedAt: personalAccessTokens.lastUsedAt,
  createdAt: personalAccessTokens.createdAt,
};

export function hashPatToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

function validatePatName(rawName: string): string {
  const trimmed = rawName.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_PAT_NAME_LENGTH) {
    throw badRequest(
      `PAT name must be between 1 and ${MAX_PAT_NAME_LENGTH} characters`,
      "name",
    );
  }
  return trimmed;
}

function resolveExpiresAt(
  expiresInDays: PatExpiresInDays | undefined,
  now: Date,
): Date | null {
  const days = expiresInDays === undefined ? 90 : expiresInDays;
  if (days === null) return null;
  if (!ALLOWED_EXPIRES_IN_DAYS.has(days)) {
    throw badRequest(
      "expiresInDays must be 30, 90, 365, or null",
      "expiresInDays",
    );
  }
  return new Date(now.getTime() + days * DAY_MS);
}

export async function createPat(
  db: DbClient,
  actor: ServiceActor,
  input: {
    readonly name: string;
    readonly expiresInDays?: PatExpiresInDays;
    readonly now?: Date;
  },
): Promise<CreatePatResult> {
  const name = validatePatName(input.name);
  const now = input.now ?? new Date();
  const expiresAt = resolveExpiresAt(input.expiresInDays, now);

  const rawToken = `${PAT_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
  const tokenPrefix = rawToken.slice(0, PAT_PREFIX_STORE_LENGTH);
  const tokenHash = hashPatToken(rawToken);

  const record = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(personalAccessTokens)
      .values({
        userId: actor.userId,
        name,
        tokenPrefix,
        tokenHash,
        expiresAt,
      })
      .returning(patPublicColumns);

    if (!inserted) {
      throw new Error("Failed to insert personal access token");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "pat.create",
      targetType: "pat",
      targetId: inserted.id,
      beforeState: null,
      afterState: {
        id: inserted.id,
        userId: inserted.userId,
        name: inserted.name,
        tokenPrefix: inserted.tokenPrefix,
        expiresAt: inserted.expiresAt?.toISOString() ?? null,
      },
    });

    return inserted;
  });

  return { token: rawToken, record };
}

export async function listMine(
  db: DbClient,
  actor: ServiceActor,
): Promise<PatRecord[]> {
  return db
    .select(patPublicColumns)
    .from(personalAccessTokens)
    .where(eq(personalAccessTokens.userId, actor.userId))
    .orderBy(desc(personalAccessTokens.createdAt));
}

export async function revokePat(
  db: DbClient,
  actor: ServiceActor,
  tokenId: string,
  now = new Date(),
): Promise<PatRecord> {
  if (!isUuid(tokenId)) {
    throw notFound("Personal access token not found");
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select(patPublicColumns)
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.id, tokenId))
      .for("update");

    if (!existing) {
      throw notFound("Personal access token not found");
    }

    if (existing.userId !== actor.userId) {
      throw forbidden("You can only revoke your own personal access tokens");
    }

    if (existing.revokedAt !== null) {
      return existing;
    }

    const [updated] = await tx
      .update(personalAccessTokens)
      .set({
        revokedAt: now,
        revokedBy: actor.userId,
      })
      .where(eq(personalAccessTokens.id, tokenId))
      .returning(patPublicColumns);

    if (!updated) {
      throw notFound("Personal access token not found");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "pat.revoke",
      targetType: "pat",
      targetId: updated.id,
      beforeState: {
        revokedAt: null,
        revokedBy: null,
      },
      afterState: {
        revokedAt: updated.revokedAt?.toISOString() ?? null,
        revokedBy: updated.revokedBy,
      },
    });

    return updated;
  });
}

export async function adminRevokePat(
  db: DbClient,
  actor: ServiceActor,
  tokenId: string,
  now = new Date(),
): Promise<PatRecord> {
  if (actor.role !== "admin") {
    throw forbidden("Only admins can revoke another user's PAT");
  }

  if (!isUuid(tokenId)) {
    throw notFound("Personal access token not found");
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select(patPublicColumns)
      .from(personalAccessTokens)
      .where(eq(personalAccessTokens.id, tokenId))
      .for("update");

    if (!existing) {
      throw notFound("Personal access token not found");
    }

    if (existing.revokedAt !== null) {
      return existing;
    }

    const [updated] = await tx
      .update(personalAccessTokens)
      .set({
        revokedAt: now,
        revokedBy: actor.userId,
      })
      .where(eq(personalAccessTokens.id, tokenId))
      .returning(patPublicColumns);

    if (!updated) {
      throw notFound("Personal access token not found");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "pat.admin_revoke",
      targetType: "pat",
      targetId: updated.id,
      beforeState: {
        userId: existing.userId,
        revokedAt: null,
        revokedBy: null,
      },
      afterState: {
        userId: updated.userId,
        revokedAt: updated.revokedAt?.toISOString() ?? null,
        revokedBy: updated.revokedBy,
      },
    });

    return updated;
  });
}

export async function verifyPat(
  db: DbClient,
  rawToken: string,
  now = new Date(),
): Promise<VerifiedPat | null> {
  if (
    !rawToken.startsWith(PAT_PREFIX) ||
    rawToken.length <= PAT_PREFIX.length
  ) {
    return null;
  }

  const tokenHash = hashPatToken(rawToken);
  const [row] = await db
    .select({
      id: personalAccessTokens.id,
      userId: personalAccessTokens.userId,
      expiresAt: personalAccessTokens.expiresAt,
      revokedAt: personalAccessTokens.revokedAt,
      lastUsedAt: personalAccessTokens.lastUsedAt,
    })
    .from(personalAccessTokens)
    .where(eq(personalAccessTokens.tokenHash, tokenHash))
    .limit(1);

  if (!row) return null;
  if (row.revokedAt !== null) return null;
  if (row.expiresAt !== null && row.expiresAt.getTime() <= now.getTime()) {
    return null;
  }

  if (
    row.lastUsedAt === null ||
    now.getTime() - row.lastUsedAt.getTime() > PAT_LAST_USED_THROTTLE_MS
  ) {
    await db
      .update(personalAccessTokens)
      .set({ lastUsedAt: now })
      .where(eq(personalAccessTokens.id, row.id));
  }

  return {
    tokenId: row.id,
    userId: row.userId,
  };
}
