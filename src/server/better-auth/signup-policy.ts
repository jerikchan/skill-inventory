import { AsyncLocalStorage } from "node:async_hooks";

import { APIError } from "better-auth/api";
import { sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type * as schema from "~/server/db/schema";
import { user } from "~/server/db/schema";

export type Database = PostgresJsDatabase<typeof schema>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type UserRole = "user" | "admin";

export interface SignupPolicy {
  readonly bootstrapAdminEmail?: string;
  readonly allowedEmailDomains: readonly string[];
}

// Arbitrary constant key that serializes first-user role resolution.
const BOOTSTRAP_LOCK_KEY = 7_405_135_201;

export function parseEmailDomains(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter((domain) => domain.length > 0);
}

export function isEmailDomainAllowed(
  email: string,
  allowedDomains: readonly string[],
): boolean {
  if (allowedDomains.length === 0) return true;
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  return allowedDomains.includes(domain);
}

export async function resolveInitialRole(args: {
  readonly email: string;
  readonly bootstrapAdminEmail?: string;
  readonly hasExistingUsers: () => Promise<boolean>;
}): Promise<UserRole> {
  if (args.bootstrapAdminEmail) {
    return args.email.toLowerCase() === args.bootstrapAdminEmail.toLowerCase()
      ? "admin"
      : "user";
  }
  return (await args.hasExistingUsers()) ? "user" : "admin";
}

/**
 * Better Auth runs user creation inside `db.transaction` but does not expose
 * the raw transaction to hooks. Recording it lets the user-create hook take an
 * advisory lock that is held until the user row commits.
 */
export function trackTransactions(db: Database) {
  const current = new AsyncLocalStorage<Transaction>();
  const transaction: Database["transaction"] = (run, config) =>
    db.transaction((tx) => current.run(tx, () => run(tx)), config);
  const trackedDb = new Proxy(db, {
    get: (target, prop, receiver) =>
      prop === "transaction"
        ? transaction
        : (Reflect.get(target, prop, receiver) as unknown),
  });
  return { db: trackedDb, currentTransaction: () => current.getStore() };
}

export function createUserCreateHook(args: {
  readonly db: Database;
  readonly currentTransaction: () => Transaction | undefined;
  readonly policy: SignupPolicy;
}) {
  const { db, currentTransaction, policy } = args;

  const lockAndCheckUsers = async (tx: Transaction) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);
    const existing = await tx.select({ id: user.id }).from(user).limit(1);
    return existing.length > 0;
  };

  return async <T extends { email: string }>(data: T) => {
    if (!isEmailDomainAllowed(data.email, policy.allowedEmailDomains)) {
      throw new APIError("FORBIDDEN", {
        message: "Email domain is not allowed to register",
      });
    }
    const role = await resolveInitialRole({
      email: data.email,
      bootstrapAdminEmail: policy.bootstrapAdminEmail,
      hasExistingUsers: () => {
        const tx = currentTransaction();
        return tx ? lockAndCheckUsers(tx) : db.transaction(lockAndCheckUsers);
      },
    });
    return { data: { ...data, role } };
  };
}

export async function isGithubOrgMember(
  accessToken: string,
  org: string,
): Promise<boolean> {
  const response = await fetch(
    `https://api.github.com/user/memberships/orgs/${encodeURIComponent(org)}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${accessToken}`,
        "User-Agent": "skillbox",
      },
    },
  );
  if (!response.ok) return false;
  const membership = (await response.json()) as { state?: string };
  return membership.state === "active";
}
