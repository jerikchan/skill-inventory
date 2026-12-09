import { and, desc, eq, sql, type SQL } from "drizzle-orm";

import { auditLogs, user } from "~/server/db/schema";
import {
  badRequest,
  forbidden,
  type DbClient,
  type ServiceActor,
} from "./errors";

export type AuditLogRow = typeof auditLogs.$inferSelect;

export interface RecordAuditInput {
  readonly actorId: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly beforeState?: unknown;
  readonly afterState?: unknown;
}

export interface AuditLogItem {
  readonly id: number;
  readonly actorId: string;
  readonly actorName: string;
  readonly actorEmail: string;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly beforeState: unknown;
  readonly afterState: unknown;
  readonly createdAt: Date;
}

export interface PaginatedAuditLogs {
  readonly items: AuditLogItem[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
}

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function parsePagination(
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
): { page: number; limit: number; offset: number } {
  if (!Number.isInteger(page) || page < 1) {
    throw badRequest("Page must be a positive integer", "page");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw badRequest(
      `Limit must be an integer between 1 and ${MAX_LIMIT}`,
      "limit",
    );
  }
  return { page, limit, offset: (page - 1) * limit };
}

export async function recordAudit(
  dbOrTx: DbClient,
  input: RecordAuditInput,
): Promise<AuditLogRow> {
  const [row] = await dbOrTx
    .insert(auditLogs)
    .values({
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      beforeState: input.beforeState ?? null,
      afterState: input.afterState ?? null,
    })
    .returning();

  if (!row) {
    throw new Error("Failed to insert audit log entry");
  }

  return row;
}

async function queryAuditLogs(
  db: DbClient,
  whereClause: SQL | undefined,
  page?: number,
  limit?: number,
): Promise<PaginatedAuditLogs> {
  const pagination = parsePagination(page, limit);

  const [items, countRows] = await Promise.all([
    db
      .select({
        id: auditLogs.id,
        actorId: auditLogs.actorId,
        actorName: user.name,
        actorEmail: user.email,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .innerJoin(user, eq(auditLogs.actorId, user.id))
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(pagination.limit)
      .offset(pagination.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(whereClause),
  ]);

  return {
    items,
    total: countRows[0]?.total ?? 0,
    page: pagination.page,
    limit: pagination.limit,
  };
}

export async function listBySkill(
  db: DbClient,
  input: {
    readonly skillId: string;
    readonly page?: number;
    readonly limit?: number;
  },
): Promise<PaginatedAuditLogs> {
  return queryAuditLogs(
    db,
    and(
      eq(auditLogs.targetType, "skill"),
      eq(auditLogs.targetId, input.skillId),
    ),
    input.page,
    input.limit,
  );
}

export async function listAll(
  db: DbClient,
  actor: ServiceActor,
  input: {
    readonly action?: string;
    readonly actorId?: string;
    readonly targetType?: string;
    readonly page?: number;
    readonly limit?: number;
  } = {},
): Promise<PaginatedAuditLogs> {
  if (actor.role !== "admin") {
    throw forbidden("Only admins can query site-wide audit logs");
  }

  const conditions: SQL[] = [];
  if (input.action) {
    conditions.push(eq(auditLogs.action, input.action));
  }
  if (input.actorId) {
    conditions.push(eq(auditLogs.actorId, input.actorId));
  }
  if (input.targetType) {
    conditions.push(eq(auditLogs.targetType, input.targetType));
  }

  return queryAuditLogs(
    db,
    conditions.length > 0 ? and(...conditions) : undefined,
    input.page,
    input.limit,
  );
}
