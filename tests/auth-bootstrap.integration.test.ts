import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { AuthConfig, createAuth as CreateAuth } from "~/server/better-auth/config";
import * as schema from "~/server/db/schema";

// Destructive: every test truncates "user" (and dependent tables) in this database.
const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("Better Auth first-admin bootstrap", () => {
  const conn = postgres(databaseUrl ?? "", { max: 10, onnotice: () => undefined });
  const db = drizzle(conn, { schema });
  let createAuth: typeof CreateAuth;

  const authWith = (policy: Partial<AuthConfig["policy"]> = {}) =>
    createAuth({
      db,
      baseURL: "http://localhost:3000",
      policy: { allowedEmailDomains: [], ...policy },
    });

  const signUp = (auth: ReturnType<typeof CreateAuth>, email: string) =>
    auth.api.signUpEmail({
      body: { email, password: "test-password-123", name: email },
    });

  const roleOf = async (email: string) => {
    const [row] = await db
      .select({ role: schema.user.role })
      .from(schema.user)
      .where(eq(schema.user.email, email));
    return row?.role;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL ??= databaseUrl;
    process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
    process.env.S3_ACCESS_KEY_ID ??= "test";
    process.env.S3_SECRET_ACCESS_KEY ??= "test";
    ({ createAuth } = await import("~/server/better-auth/config"));
    await migrate(db, {
      migrationsFolder: "drizzle",
      migrationsSchema: "public",
      migrationsTable: "__drizzle_migrations",
    });
  });

  beforeEach(async () => {
    await conn`truncate table "user" cascade`;
  });

  afterAll(async () => {
    await conn.end();
  });

  it("makes the first user admin and later users regular users", async () => {
    const auth = authWith();
    const a = await signUp(auth, "a@example.com");
    const b = await signUp(auth, "b@example.com");

    expect(a.user.role).toBe("admin");
    expect(b.user.role).toBe("user");
    expect(await roleOf("a@example.com")).toBe("admin");
    expect(await roleOf("b@example.com")).toBe("user");
  });

  it("exposes role on the session", async () => {
    const auth = authWith();
    const { headers } = await auth.api.signUpEmail({
      body: { email: "a@example.com", password: "test-password-123", name: "A" },
      returnHeaders: true,
    });
    const cookie = (headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const session = await auth.api.getSession({
      headers: new Headers({ cookie }),
    });

    expect(session?.user.role).toBe("admin");
  });

  it("promotes exactly one admin when first sign-ups race", async () => {
    const auth = authWith();
    const emails = Array.from({ length: 6 }, (_, i) => `racer${i}@example.com`);
    await Promise.all(emails.map((email) => signUp(auth, email)));

    const admins = await db
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.role, "admin"));
    expect(admins).toHaveLength(1);
  });

  it("promotes only BOOTSTRAP_ADMIN_EMAIL when configured", async () => {
    const auth = authWith({ bootstrapAdminEmail: "boss@example.com" });
    const first = await signUp(auth, "first@example.com");
    const boss = await signUp(auth, "Boss@Example.com");
    const third = await signUp(auth, "third@example.com");

    expect(first.user.role).toBe("user");
    expect(boss.user.role).toBe("admin");
    expect(third.user.role).toBe("user");
  });

  it("rejects sign-up outside ALLOWED_EMAIL_DOMAINS", async () => {
    const auth = authWith({ allowedEmailDomains: ["corp.example"] });

    await expect(signUp(auth, "mallory@other.example")).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(await roleOf("mallory@other.example")).toBeUndefined();

    const allowed = await signUp(auth, "alice@CORP.example");
    expect(allowed.user.role).toBe("admin");
  });

  it("rejects sign-up over HTTP with 403 outside the allowlist", async () => {
    const auth = authWith({ allowedEmailDomains: ["corp.example"] });
    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "mallory@other.example",
          password: "test-password-123",
          name: "Mallory",
        }),
      }),
    );

    expect(response.status).toBe(403);
  });
});
