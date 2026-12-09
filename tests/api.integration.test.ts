import { TRPCError } from "@trpc/server";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import JSZip from "jszip";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import * as schema from "~/server/db/schema";
import type {
  createAuth as CreateAuth,
  Session,
} from "~/server/better-auth/config";
import type { createCaller as CreateCaller } from "~/server/api/root";
import type { handleImportDraftZip as HandleImportDraftZip } from "~/server/api/routers/skill";
import type { createTRPCContext as CreateTRPCContext } from "~/server/api/trpc";
import {
  buildZipFromFiles,
  parseRelativePosixPath,
} from "~/server/skills/core";
import type { BlobStore } from "~/server/skills/storage";

// Destructive: truncates all application tables before every test.
const databaseUrl = process.env.TEST_DATABASE_URL;
const s3Endpoint = process.env.TEST_S3_ENDPOINT;
const encoder = new TextEncoder();

function makeSkillMd(
  slug: string,
  description: string,
  body = `Instructions for ${slug}.`,
): string {
  return [
    "---",
    `name: ${slug}`,
    `description: ${JSON.stringify(description)}`,
    "license: MIT",
    "---",
    "",
    `# ${slug}`,
    "",
    body,
    "",
  ].join("\n");
}

async function expectTrpcError(
  promise: Promise<unknown>,
  code: TRPCError["code"],
): Promise<TRPCError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(TRPCError);
    const trpcError = error as TRPCError;
    expect(trpcError.code).toBe(code);
    return trpcError;
  }
  throw new Error(`Expected TRPCError(${code}) but promise resolved`);
}

async function createTestBlobStore(): Promise<{
  readonly store: BlobStore;
  readonly close: () => void;
}> {
  const { InMemoryBlobStore, S3BlobStore } =
    await import("~/server/skills/storage");
  if (s3Endpoint) {
    const s3 = new S3BlobStore({
      bucket: process.env.TEST_S3_BUCKET ?? "skillbox",
      region: process.env.TEST_S3_REGION ?? "us-east-1",
      endpoint: s3Endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "rustfsadmin",
        secretAccessKey: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "rustfsadmin",
      },
    });
    return { store: s3, close: () => s3.destroy() };
  }

  return { store: new InMemoryBlobStore(), close: () => undefined };
}

function buildMultipartRequest(
  slug: string,
  fields: {
    readonly file?: Blob | string;
    readonly fileName?: string;
    readonly version?: string;
    readonly changelog?: string;
  },
  headers?: HeadersInit,
): Request {
  const form = new FormData();
  if (fields.file !== undefined) {
    if (typeof fields.file === "string") {
      form.append("file", fields.file);
    } else {
      form.append("file", fields.file, fields.fileName ?? `${slug}.zip`);
    }
  }
  if (fields.version !== undefined) {
    form.append("version", fields.version);
  }
  if (fields.changelog !== undefined) {
    form.append("changelog", fields.changelog);
  }
  return new Request(
    `http://localhost:3000/api/internal/skills/${slug}/draft/import-zip`,
    {
      method: "POST",
      headers,
      body: form,
    },
  );
}

describe.skipIf(!databaseUrl)("Internal tRPC & ZIP import API", () => {
  const conn = postgres(databaseUrl ?? "", {
    max: 10,
    onnotice: () => undefined,
  });
  const db = drizzle(conn, { schema });
  let blobStoreHandle: {
    readonly store: BlobStore;
    readonly close: () => void;
  };
  let blobStore: BlobStore;

  let createAuth: typeof CreateAuth;
  let createCaller: typeof CreateCaller;
  let createTRPCContext: typeof CreateTRPCContext;
  let handleImportDraftZip: typeof HandleImportDraftZip;
  let testAuth: ReturnType<typeof CreateAuth>;

  interface TestUser {
    readonly id: string;
    readonly email: string;
    readonly name: string;
    readonly role: "user" | "admin";
    readonly cookie: string;
    readonly session: Session;
  }

  let adminUser: TestUser;
  let ownerUser: TestUser;
  let collaboratorUser: TestUser;
  let outsiderUser: TestUser;
  let coOwnerUser: TestUser;

  async function signUpTestUser(
    email: string,
    name: string,
  ): Promise<TestUser> {
    const { headers } = await testAuth.api.signUpEmail({
      body: { email, password: "test-password-123", name },
      returnHeaders: true,
    });
    const cookie = (headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const session = await testAuth.api.getSession({
      headers: new Headers({ cookie }),
    });
    if (!session?.user) {
      throw new Error(`Failed to establish session for ${email}`);
    }
    return {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      role: session.user.role === "admin" ? "admin" : "user",
      cookie,
      session,
    };
  }

  async function callerFor(
    user: TestUser | null,
    opts?: {
      readonly headers?: HeadersInit;
      readonly allowAnonymousRead?: boolean;
    },
  ) {
    const headers = new Headers(opts?.headers);
    if (user && !headers.has("cookie")) {
      headers.set("cookie", user.cookie);
    }
    const ctx = await createTRPCContext({
      headers,
      db,
      blobStore,
      session: user ? user.session : null,
      allowAnonymousRead: opts?.allowAnonymousRead ?? false,
    });
    return createCaller(ctx);
  }

  async function callImportZip(
    slug: string,
    request: Request,
  ): Promise<Response> {
    return handleImportDraftZip(
      request,
      { slug },
      {
        db,
        blobStore,
        getSession: (headers) => testAuth.api.getSession({ headers }),
      },
    );
  }

  beforeAll(async () => {
    process.env.DATABASE_URL ??= databaseUrl;
    process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
    process.env.S3_ACCESS_KEY_ID ??= "rustfsadmin";
    process.env.S3_SECRET_ACCESS_KEY ??= "rustfsadmin";
    process.env.S3_BUCKET ??= "skillbox";
    process.env.S3_REGION ??= "us-east-1";
    process.env.S3_FORCE_PATH_STYLE ??= "true";
    if (s3Endpoint) {
      process.env.S3_ENDPOINT ??= s3Endpoint;
    }

    ({ createAuth } = await import("~/server/better-auth/config"));
    ({ createCaller } = await import("~/server/api/root"));
    ({ createTRPCContext } = await import("~/server/api/trpc"));
    ({ handleImportDraftZip } = await import("~/server/api/routers/skill"));
    blobStoreHandle = await createTestBlobStore();
    blobStore = blobStoreHandle.store;

    await migrate(db, {
      migrationsFolder: "drizzle",
      migrationsSchema: "public",
      migrationsTable: "__drizzle_migrations",
    });

    testAuth = createAuth({
      db,
      baseURL: "http://localhost:3000",
      policy: { allowedEmailDomains: [] },
    });
  });

  beforeEach(async () => {
    await conn`truncate table "audit_logs", "personal_access_tokens", "skill_tags", "tags", "skill_channels", "skill_version_files", "blobs", "skill_versions", "skill_members", "skills", "session", "account", "verification", "user" cascade`;

    // First signed-up user becomes admin via bootstrap hook.
    adminUser = await signUpTestUser("admin@corp.example", "Admin User");
    ownerUser = await signUpTestUser("owner@corp.example", "Owner User");
    collaboratorUser = await signUpTestUser(
      "collab@corp.example",
      "Collab User",
    );
    outsiderUser = await signUpTestUser(
      "outsider@corp.example",
      "Outsider User",
    );
    coOwnerUser = await signUpTestUser("coowner@corp.example", "Co-Owner User");

    expect(adminUser.role).toBe("admin");
    expect(ownerUser.role).toBe("user");
  });

  afterAll(async () => {
    blobStoreHandle.close();
    await conn.end();
  });

  describe("authentication, ALLOW_ANONYMOUS_READ, and strict PAT rejection", () => {
    it("rejects PAT Bearer headers on all tRPC procedures and import-zip even with valid cookies", async () => {
      const ownerCaller = await callerFor(ownerUser);
      await ownerCaller.skill.create({
        slug: "pat-guard-skill",
        displayName: "PAT Guard Skill",
      });
      await ownerCaller.skill.publishDraft({
        slug: "pat-guard-skill",
        version: "1.0.0",
      });

      const createdPat = await ownerCaller.pat.create({
        name: "CLI Read Token",
        expiresInDays: 90,
      });
      expect(createdPat.token.startsWith("skbox_pat_")).toBe(true);

      const patOnlyCaller = await callerFor(null, {
        headers: { authorization: `Bearer ${createdPat.token}` },
        allowAnonymousRead: true,
      });
      await expectTrpcError(patOnlyCaller.health(), "UNAUTHORIZED");
      await expectTrpcError(patOnlyCaller.skill.list(), "UNAUTHORIZED");
      await expectTrpcError(
        patOnlyCaller.skill.create({
          slug: "pat-should-fail",
          displayName: "Nope",
        }),
        "UNAUTHORIZED",
      );

      // Even when accompanied by a valid Better Auth session cookie, PAT is strictly rejected.
      const patWithSessionCaller = await callerFor(ownerUser, {
        headers: {
          cookie: ownerUser.cookie,
          authorization: `Bearer ${createdPat.token}`,
        },
        allowAnonymousRead: true,
      });
      await expectTrpcError(patWithSessionCaller.health(), "UNAUTHORIZED");
      await expectTrpcError(patWithSessionCaller.skill.list(), "UNAUTHORIZED");
      await expectTrpcError(
        patWithSessionCaller.skill.create({
          slug: "pat-cookie-fail",
          displayName: "Nope",
        }),
        "UNAUTHORIZED",
      );

      // Arbitrary non-PAT Bearer token without a session is also rejected.
      const bearerOnlyCaller = await callerFor(null, {
        headers: { authorization: "Bearer some_other_token" },
        allowAnonymousRead: true,
      });
      await expectTrpcError(bearerOnlyCaller.skill.list(), "UNAUTHORIZED");

      // PAT rejected on multipart import-zip (alone and with cookie).
      const zipBytes = await buildZipFromFiles([
        {
          path: parseRelativePosixPath("SKILL.md"),
          mode: "0644",
          content: encoder.encode(makeSkillMd("pat-guard-skill", "Updated")),
        },
      ]);

      const patZipRes = await callImportZip(
        "pat-guard-skill",
        buildMultipartRequest(
          "pat-guard-skill",
          {
            file: new Blob([Buffer.from(zipBytes)], {
              type: "application/zip",
            }),
          },
          { authorization: `Bearer ${createdPat.token}` },
        ),
      );
      expect(patZipRes.status).toBe(401);

      const patCookieZipRes = await callImportZip(
        "pat-guard-skill",
        buildMultipartRequest(
          "pat-guard-skill",
          {
            file: new Blob([Buffer.from(zipBytes)], {
              type: "application/zip",
            }),
          },
          {
            cookie: ownerUser.cookie,
            authorization: `Bearer ${createdPat.token}`,
          },
        ),
      );
      expect(patCookieZipRes.status).toBe(401);
    });

    it("enforces ALLOW_ANONYMOUS_READ for read procedures while protecting writes and drafts", async () => {
      const ownerCaller = await callerFor(ownerUser);
      await ownerCaller.skill.create({
        slug: "public-skill",
        displayName: "Public Skill",
      });
      await ownerCaller.skill.publishDraft({
        slug: "public-skill",
        version: "1.0.0",
      });
      await ownerCaller.skill.saveDraftFiles({
        slug: "public-skill",
        files: [
          {
            path: "SKILL.md",
            mode: "0644",
            content: makeSkillMd("public-skill", "Secret Draft Desc"),
          },
        ],
      });
      await ownerCaller.skill.create({
        slug: "unpublished-skill",
        displayName: "Unpublished Skill",
      });

      const anonDenied = await callerFor(null, { allowAnonymousRead: false });
      await expectTrpcError(anonDenied.skill.list(), "UNAUTHORIZED");
      await expectTrpcError(
        anonDenied.skill.getBySlug({ slug: "public-skill" }),
        "UNAUTHORIZED",
      );
      await expectTrpcError(
        anonDenied.skill.getVersionManifest({
          slug: "public-skill",
          ref: "latest",
        }),
        "UNAUTHORIZED",
      );
      await expectTrpcError(
        anonDenied.skill.getVersionFile({
          slug: "public-skill",
          ref: "latest",
          path: "SKILL.md",
        }),
        "UNAUTHORIZED",
      );
      await expectTrpcError(
        anonDenied.member.list({ slug: "public-skill" }),
        "UNAUTHORIZED",
      );
      await expectTrpcError(anonDenied.tag.listAll(), "UNAUTHORIZED");
      await expectTrpcError(
        anonDenied.audit.listBySkill({ slug: "public-skill" }),
        "UNAUTHORIZED",
      );

      const anonAllowed = await callerFor(null, { allowAnonymousRead: true });
      const listRes = await anonAllowed.skill.list();
      expect(listRes.items.map((s) => s.slug)).toEqual(["public-skill"]);

      const detail = await anonAllowed.skill.getBySlug({
        slug: "public-skill",
      });
      expect(detail.slug).toBe("public-skill");
      expect(detail.draft).toBeNull();
      expect(detail.versions).toHaveLength(1);

      const manifest = await anonAllowed.skill.getVersionManifest({
        slug: "public-skill",
        ref: "latest",
      });
      expect(manifest.version).toBe("1.0.0");

      const file = await anonAllowed.skill.getVersionFile({
        slug: "public-skill",
        ref: "1.0.0",
        path: "SKILL.md",
      });
      expect(file.encoding).toBe("utf8");
      expect(file.content).toContain("name: public-skill");

      // Drafts and unpublished skills remain hidden from anonymous readers.
      await expectTrpcError(
        anonAllowed.skill.getBySlug({ slug: "unpublished-skill" }),
        "NOT_FOUND",
      );
      await expectTrpcError(
        anonAllowed.skill.getDraft({ slug: "public-skill" }),
        "UNAUTHORIZED",
      );
      await expectTrpcError(
        anonAllowed.skill.diffVersions({
          slug: "public-skill",
          fromRef: "1.0.0",
          toRef: "draft",
        }),
        "NOT_FOUND",
      );
      await expectTrpcError(
        anonAllowed.skill.create({
          slug: "anon-write",
          displayName: "Anon Write",
        }),
        "UNAUTHORIZED",
      );
    });
  });

  describe("skill router lifecycle, encoding, versioning, and diffing", () => {
    it("supports create, utf8/base64 draft editing, publish, manifest/file read, diff, rollback, deprecate, archive, and deleteUnpublished", async () => {
      const ownerCaller = await callerFor(ownerUser);
      const outsiderCaller = await callerFor(outsiderUser);
      const binaryBytes = Uint8Array.from([0x00, 0x89, 0x50, 0x4e, 0x47, 0xff]);
      const binaryBase64 = Buffer.from(binaryBytes).toString("base64");

      const created = await ownerCaller.skill.create({
        slug: "code-review",
        displayName: "Code Review",
        files: [
          {
            path: "SKILL.md",
            mode: "0644",
            content: makeSkillMd("code-review", "Reviews pull requests"),
          },
          {
            path: "scripts/check.sh",
            mode: "0755",
            content: "#!/usr/bin/env bash\necho ok\n",
          },
          {
            path: "assets/icon.bin",
            mode: "0644",
            content: binaryBase64,
            encoding: "base64",
          },
        ],
      });
      expect(created.skill.slug).toBe("code-review");
      expect(created.files).toHaveLength(3);

      // Outsider cannot see draft.
      await expectTrpcError(
        outsiderCaller.skill.getDraft({ slug: "code-review" }),
        "NOT_FOUND",
      );

      const draftView = await ownerCaller.skill.getDraft({
        slug: "code-review",
      });
      const mdFile = draftView.files.find((f) => f.path === "SKILL.md");
      const binFile = draftView.files.find((f) => f.path === "assets/icon.bin");
      expect(mdFile?.encoding).toBe("utf8");
      expect(mdFile?.isBinary).toBe(false);
      expect(mdFile?.content).toContain("Reviews pull requests");
      expect(binFile?.encoding).toBe("base64");
      expect(binFile?.isBinary).toBe(true);
      expect(binFile?.content).toBe(binaryBase64);

      // Validation error maps PackageValidationError -> BAD_REQUEST.
      await expectTrpcError(
        ownerCaller.skill.saveDraftFiles({
          slug: "code-review",
          files: [
            {
              path: "SKILL.md",
              mode: "0644",
              content: makeSkillMd("wrong-slug", "Mismatched name"),
            },
          ],
        }),
        "BAD_REQUEST",
      );

      const v1 = await ownerCaller.skill.publishDraft({
        slug: "code-review",
        version: "1.0.0",
        changelog: "Initial release",
      });
      expect(v1.status).toBe("published");
      expect(v1.version).toBe("1.0.0");
      expect(v1.packageHash).toMatch(/^sha256:[0-9a-f]{64}$/);

      // Cannot delete a published skill.
      await expectTrpcError(
        ownerCaller.skill.deleteUnpublished({ slug: "code-review" }),
        "BAD_REQUEST",
      );

      // Read published manifest & binary/text files via latest and explicit version.
      const manifestLatest = await outsiderCaller.skill.getVersionManifest({
        slug: "code-review",
        ref: "latest",
      });
      const manifestV1 = await outsiderCaller.skill.getVersionManifest({
        slug: "code-review",
        ref: "1.0.0",
      });
      expect(manifestLatest.packageHash).toBe(manifestV1.packageHash);
      expect(manifestLatest.isLatestRef).toBe(true);
      expect(manifestV1.isLatestRef).toBe(false);

      const binPublished = await outsiderCaller.skill.getVersionFile({
        slug: "code-review",
        ref: "1.0.0",
        path: "assets/icon.bin",
      });
      expect(binPublished.encoding).toBe("base64");
      expect(binPublished.content).toBe(binaryBase64);

      // Save v2 draft and diff against 1.0.0.
      await ownerCaller.skill.saveDraftFiles({
        slug: "code-review",
        version: "1.1.0",
        changelog: "Improve checks",
        files: [
          {
            path: "SKILL.md",
            mode: "0644",
            content: makeSkillMd(
              "code-review",
              "Reviews PRs deeply",
              "v2 body",
            ),
          },
          {
            path: "scripts/check.sh",
            mode: "0755",
            content: "#!/usr/bin/env bash\necho v2\n",
          },
        ],
      });

      const draftDiff = await ownerCaller.skill.diffVersions({
        slug: "code-review",
        fromRef: "1.0.0",
        toRef: "draft",
      });
      expect(draftDiff.diff.summary.modified).toBe(2);
      expect(draftDiff.diff.summary.removed).toBe(1);

      await expectTrpcError(
        outsiderCaller.skill.diffVersions({
          slug: "code-review",
          fromRef: "1.0.0",
          toRef: "draft",
        }),
        "NOT_FOUND",
      );

      // Publish 1.1.0, then rollback latest to 1.0.0 and deprecate 1.1.0.
      const v2 = await ownerCaller.skill.publishDraft({
        slug: "code-review",
        version: "1.1.0",
      });
      expect(v2.version).toBe("1.1.0");

      const pubDiff = await outsiderCaller.skill.diffVersions({
        slug: "code-review",
        fromRef: "1.0.0",
        toRef: "1.1.0",
      });
      expect(pubDiff.diff.summary.modified).toBe(2);
      expect(pubDiff.diff.summary.removed).toBe(1);

      // Cannot deprecate current latest.
      await expectTrpcError(
        ownerCaller.skill.deprecateVersion({
          slug: "code-review",
          version: "1.1.0",
        }),
        "BAD_REQUEST",
      );

      const rolled = await ownerCaller.skill.rollbackLatest({
        slug: "code-review",
        targetVersion: "1.0.0",
      });
      expect(rolled.version).toBe("1.0.0");
      expect(rolled.packageHash).toBe(v1.packageHash);

      const deprecated = await ownerCaller.skill.deprecateVersion({
        slug: "code-review",
        version: "1.1.0",
      });
      expect(deprecated.status).toBe("deprecated");

      // Archive hides skill from default listing unless includeArchived is true.
      const archived = await ownerCaller.skill.archiveSkill({
        slug: "code-review",
      });
      expect(archived.status).toBe("archived");

      const defaultList = await outsiderCaller.skill.list();
      expect(defaultList.items).toHaveLength(0);

      const allList = await outsiderCaller.skill.list({
        includeArchived: true,
      });
      expect(allList.items.map((i) => i.slug)).toEqual(["code-review"]);

      // Unpublished skill can be physically deleted and its slug reused.
      await ownerCaller.skill.create({
        slug: "temp-skill",
        displayName: "Temp Skill",
      });
      const deleted = await ownerCaller.skill.deleteUnpublished({
        slug: "temp-skill",
      });
      expect(deleted.slug).toBe("temp-skill");

      const recreated = await outsiderCaller.skill.create({
        slug: "temp-skill",
        displayName: "Reused Slug",
      });
      expect(recreated.skill.slug).toBe("temp-skill");
    });
  });

  describe("authorization matrix across User, Collaborator, Owner, and Admin", () => {
    it("enforces role permissions across all 5 routers", async () => {
      const adminCaller = await callerFor(adminUser);
      const ownerCaller = await callerFor(ownerUser);
      const collabCaller = await callerFor(collaboratorUser);
      const outsiderCaller = await callerFor(outsiderUser);

      // Owner creates and publishes v1.0.0, then invites collaborator by email.
      const created = await ownerCaller.skill.create({
        slug: "authz-skill",
        displayName: "Authz Skill",
      });
      const skillId = created.skill.id;

      await ownerCaller.skill.publishDraft({
        slug: "authz-skill",
        version: "1.0.0",
      });

      // Outsider & collaborator cannot manage members.
      await expectTrpcError(
        outsiderCaller.member.upsert({
          slug: "authz-skill",
          targetEmail: collaboratorUser.email,
          role: "collaborator",
        }),
        "FORBIDDEN",
      );

      // Owner adds collaborator via email (case-insensitive).
      await ownerCaller.member.upsert({
        slug: "authz-skill",
        targetEmail: collaboratorUser.email.toUpperCase(),
        role: "collaborator",
      });

      // Non-existent email returns NOT_FOUND for authorized owner.
      await expectTrpcError(
        ownerCaller.member.upsert({
          slug: "authz-skill",
          targetEmail: "missing@corp.example",
          role: "collaborator",
        }),
        "NOT_FOUND",
      );

      // Collaborator creates their own draft.
      await collabCaller.skill.saveDraftFiles({
        slug: "authz-skill",
        files: [
          {
            path: "SKILL.md",
            mode: "0644",
            content: makeSkillMd("authz-skill", "Collab draft"),
          },
        ],
      });

      // Outsider is forbidden from every write op.
      await expectTrpcError(
        outsiderCaller.skill.saveDraftFiles({
          slug: "authz-skill",
          files: [
            {
              path: "SKILL.md",
              mode: "0644",
              content: makeSkillMd("authz-skill", "Outsider edit"),
            },
          ],
        }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        outsiderCaller.skill.takeoverDraft({ slug: "authz-skill" }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        outsiderCaller.skill.discardDraft({ slug: "authz-skill" }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        outsiderCaller.skill.publishDraft({
          slug: "authz-skill",
          version: "1.1.0",
        }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        outsiderCaller.tag.setSkillTags({
          slug: "authz-skill",
          tagNames: ["ops"],
        }),
        "FORBIDDEN",
      );

      // Collaborator can set tags on the skill and discard/publish own draft,
      // but cannot takeover, rollback, deprecate, archive, or manage members.
      const collabTags = await collabCaller.tag.setSkillTags({
        slug: "authz-skill",
        tagNames: ["  DevOps ", "ci"],
      });
      expect(collabTags.map((t) => t.name)).toEqual(["ci", "devops"]);

      await expectTrpcError(
        collabCaller.skill.takeoverDraft({ slug: "authz-skill" }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        collabCaller.skill.rollbackLatest({
          slug: "authz-skill",
          targetVersion: "1.0.0",
        }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        collabCaller.skill.deprecateVersion({
          slug: "authz-skill",
          version: "1.0.0",
        }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        collabCaller.skill.archiveSkill({ slug: "authz-skill" }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        collabCaller.member.upsert({
          skillId,
          targetUserId: outsiderUser.id,
          role: "collaborator",
        }),
        "FORBIDDEN",
      );

      // Owner takes over collaborator's draft; then collaborator can no longer edit/discard/publish it.
      const taken = await ownerCaller.skill.takeoverDraft({
        slug: "authz-skill",
      });
      expect(taken.draftOwnerId).toBe(ownerUser.id);

      await expectTrpcError(
        collabCaller.skill.saveDraftFiles({
          slug: "authz-skill",
          files: [
            {
              path: "SKILL.md",
              mode: "0644",
              content: makeSkillMd("authz-skill", "Blocked collab edit"),
            },
          ],
        }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        collabCaller.skill.discardDraft({ slug: "authz-skill" }),
        "FORBIDDEN",
      );
      await expectTrpcError(
        collabCaller.skill.publishDraft({
          slug: "authz-skill",
          version: "1.1.0",
        }),
        "FORBIDDEN",
      );

      // Admin can take over any draft and discard it.
      const adminTaken = await adminCaller.skill.takeoverDraft({
        slug: "authz-skill",
      });
      expect(adminTaken.draftOwnerId).toBe(adminUser.id);
      await adminCaller.skill.discardDraft({ slug: "authz-skill" });

      // Last owner cannot be removed or demoted.
      await expectTrpcError(
        ownerCaller.member.remove({
          skillId,
          targetUserId: ownerUser.id,
        }),
        "CONFLICT",
      );

      // Adding co-owner allows removing original owner.
      await ownerCaller.member.upsert({
        skillId,
        targetUserId: coOwnerUser.id,
        role: "owner",
      });
      await ownerCaller.member.remove({
        slug: "authz-skill",
        targetUserId: ownerUser.id,
      });

      const members = await adminCaller.member.list({ slug: "authz-skill" });
      expect(members.map((m) => `${m.email}:${m.role}`)).toEqual([
        `${coOwnerUser.email}:owner`,
        `${collaboratorUser.email}:collaborator`,
      ]);

      // Admin-only procedures reject Owner, Collaborator, and Outsider.
      const tagId = collabTags[0]!.id;
      const otherTagId = collabTags[1]!.id;
      const ownerPat = await ownerCaller.pat.create({ name: "Owner Token" });

      for (const nonAdmin of [ownerCaller, collabCaller, outsiderCaller]) {
        await expectTrpcError(
          nonAdmin.tag.adminRename({ tagId, newName: "renamed" }),
          "FORBIDDEN",
        );
        await expectTrpcError(
          nonAdmin.tag.adminMerge({
            sourceTagId: tagId,
            targetTagId: otherTagId,
          }),
          "FORBIDDEN",
        );
        await expectTrpcError(nonAdmin.tag.adminDelete({ tagId }), "FORBIDDEN");
        await expectTrpcError(
          nonAdmin.pat.adminRevoke({ tokenId: ownerPat.record.id }),
          "FORBIDDEN",
        );
        await expectTrpcError(nonAdmin.audit.listAll(), "FORBIDDEN");
      }

      // Admin executes global tag governance, PAT admin revoke, and site-wide audit queries.
      const renamed = await adminCaller.tag.adminRename({
        tagId,
        newName: "continuous-integration",
      });
      expect(renamed.name).toBe("continuous-integration");

      const merged = await adminCaller.tag.adminMerge({
        sourceTagId: renamed.id,
        targetTagId: otherTagId,
      });
      expect(merged.targetTag.name).toBe("devops");

      const tagSearch = await outsiderCaller.tag.listAll({ query: "dev" });
      expect(tagSearch).toHaveLength(1);
      expect(tagSearch[0]?.skillCount).toBe(1);

      await adminCaller.tag.adminDelete({ tagId: otherTagId });
      expect(await outsiderCaller.tag.listAll()).toHaveLength(0);

      // Outsider cannot revoke owner's PAT; admin can.
      await expectTrpcError(
        outsiderCaller.pat.revoke({ tokenId: ownerPat.record.id }),
        "FORBIDDEN",
      );
      const revoked = await adminCaller.pat.adminRevoke({
        tokenId: ownerPat.record.id,
      });
      expect(revoked.revokedAt).not.toBeNull();
      expect(revoked.revokedBy).toBe(adminUser.id);

      // Owner can list & revoke own PAT.
      const secondPat = await ownerCaller.pat.create({
        name: "Short Token",
        expiresInDays: 30,
      });
      const mine = await ownerCaller.pat.listMine();
      expect(mine).toHaveLength(2);
      const selfRevoked = await ownerCaller.pat.revoke({
        tokenId: secondPat.record.id,
      });
      expect(selfRevoked.revokedBy).toBe(ownerUser.id);

      // Audit logs recorded for skill & site-wide actions.
      const skillAudit = await outsiderCaller.audit.listBySkill({
        slug: "authz-skill",
        limit: 50,
      });
      const skillActions = new Set(skillAudit.items.map((item) => item.action));
      expect(skillActions.has("skill.create")).toBe(true);
      expect(skillActions.has("version.publish")).toBe(true);
      expect(skillActions.has("skill.member.upsert")).toBe(true);
      expect(skillActions.has("skill.member.remove")).toBe(true);
      expect(skillActions.has("draft.takeover")).toBe(true);
      expect(skillActions.has("draft.discard")).toBe(true);
      expect(skillActions.has("skill.tags.update")).toBe(true);

      const patAudit = await adminCaller.audit.listAll({
        targetType: "pat",
        action: "pat.admin_revoke",
      });
      expect(patAudit.total).toBe(1);
      expect(patAudit.items[0]?.actorId).toBe(adminUser.id);
    });
  });

  describe("streaming multipart ZIP draft import", () => {
    it("atomically replaces draft on valid ZIP and leaves existing draft untouched on invalid ZIPs", async () => {
      const ownerCaller = await callerFor(ownerUser);
      await ownerCaller.skill.create({
        slug: "zip-skill",
        displayName: "Zip Skill",
        files: [
          {
            path: "SKILL.md",
            mode: "0644",
            content: makeSkillMd("zip-skill", "Original draft content"),
          },
          {
            path: "original.txt",
            mode: "0644",
            content: "keep-me-on-failure",
          },
        ],
      });

      // 1. Unauthenticated request -> 401.
      const unauthRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest("zip-skill", {
          file: new Blob([Buffer.from("not-a-zip")]),
        }),
      );
      expect(unauthRes.status).toBe(401);

      // 2. Missing file field -> 400.
      const missingFileRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest("zip-skill", {}, { cookie: ownerUser.cookie }),
      );
      expect(missingFileRes.status).toBe(400);
      const missingJson = (await missingFileRes.json()) as {
        error: { code: string; field?: string };
      };
      expect(missingJson.error.code).toBe("BAD_REQUEST");
      expect(missingJson.error.field).toBe("file");

      // 3. Invalid ZIP: path traversal `../escape.txt` -> 400 and preserves draft.
      const traversalZip = new JSZip();
      traversalZip.file("SKILL.md", makeSkillMd("zip-skill", "Bad zip"));
      traversalZip.file("../escape.txt", "pwned");
      const traversalBytes = await traversalZip.generateAsync({
        type: "uint8array",
      });

      const traversalRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest(
          "zip-skill",
          { file: new Blob([Buffer.from(traversalBytes)]) },
          { cookie: ownerUser.cookie },
        ),
      );
      expect(traversalRes.status).toBe(400);

      // 4. Invalid ZIP: symlink entry -> 400 and preserves draft.
      const symlinkZip = new JSZip();
      symlinkZip.file("SKILL.md", makeSkillMd("zip-skill", "Symlink zip"));
      symlinkZip.file("link.txt", "/etc/passwd", {
        unixPermissions: 0o120777,
      });
      const symlinkBytes = await symlinkZip.generateAsync({
        type: "uint8array",
        platform: "UNIX",
      });

      const symlinkRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest(
          "zip-skill",
          { file: new Blob([Buffer.from(symlinkBytes)]) },
          { cookie: ownerUser.cookie },
        ),
      );
      expect(symlinkRes.status).toBe(400);

      // 5. Invalid ZIP: SKILL.md name mismatch -> 400 with field and preserves draft.
      const mismatchBytes = await buildZipFromFiles([
        {
          path: parseRelativePosixPath("SKILL.md"),
          mode: "0644",
          content: encoder.encode(makeSkillMd("different-slug", "Wrong name")),
        },
      ]);
      const mismatchRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest(
          "zip-skill",
          { file: new Blob([Buffer.from(mismatchBytes)]) },
          { cookie: ownerUser.cookie },
        ),
      );
      expect(mismatchRes.status).toBe(400);
      const mismatchJson = (await mismatchRes.json()) as {
        error: { code: string; field?: string };
      };
      expect(mismatchJson.error.code).toBe("BAD_REQUEST");
      expect(mismatchJson.error.field).toBe("frontmatter.name");

      // Verify existing draft is completely untouched after all failed imports.
      const draftAfterFailures = await ownerCaller.skill.getDraft({
        slug: "zip-skill",
      });
      expect(draftAfterFailures.files.map((f) => f.path)).toEqual([
        "SKILL.md",
        "original.txt",
      ]);
      expect(
        draftAfterFailures.files.find((f) => f.path === "original.txt")
          ?.content,
      ).toBe("keep-me-on-failure");

      // 6. Outsider is rejected with 403.
      const validBytes = await buildZipFromFiles([
        {
          path: parseRelativePosixPath("SKILL.md"),
          mode: "0644",
          content: encoder.encode(makeSkillMd("zip-skill", "Imported v1")),
        },
        {
          path: parseRelativePosixPath("scripts/run.sh"),
          mode: "0755",
          content: encoder.encode("#!/usr/bin/env sh\necho imported\n"),
        },
      ]);

      const outsiderRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest(
          "zip-skill",
          { file: new Blob([Buffer.from(validBytes)]) },
          { cookie: outsiderUser.cookie },
        ),
      );
      expect(outsiderRes.status).toBe(403);

      // 7. Oversized Content-Length header rejected immediately with 400.
      const oversizedReq = new Request(
        "http://localhost:3000/api/internal/skills/zip-skill/draft/import-zip",
        {
          method: "POST",
          headers: {
            cookie: ownerUser.cookie,
            "content-type": "multipart/form-data; boundary=---test",
            "content-length": String(12 * 1024 * 1024),
          },
          body: "empty",
        },
      );
      const oversizedRes = await callImportZip("zip-skill", oversizedReq);
      expect(oversizedRes.status).toBe(400);

      // 8. Valid ZIP import by owner atomically replaces the draft tree.
      const okRes = await callImportZip(
        "zip-skill",
        buildMultipartRequest(
          "zip-skill",
          {
            file: new Blob([Buffer.from(validBytes)], {
              type: "application/zip",
            }),
            version: "1.0.0",
            changelog: "Imported from ZIP",
          },
          { cookie: ownerUser.cookie },
        ),
      );
      expect(okRes.status).toBe(200);
      const okJson = (await okRes.json()) as {
        draft: { version: string; changelog: string; fileCount: number };
        files: Array<{ path: string; mode: string }>;
      };
      expect(okJson.draft.version).toBe("1.0.0");
      expect(okJson.draft.changelog).toBe("Imported from ZIP");
      expect(okJson.draft.fileCount).toBe(2);
      expect(okJson.files.map((f) => `${f.path}:${f.mode}`)).toEqual([
        "SKILL.md:0644",
        "scripts/run.sh:0755",
      ]);

      const draftAfterSuccess = await ownerCaller.skill.getDraft({
        slug: "zip-skill",
      });
      expect(draftAfterSuccess.files.map((f) => f.path)).toEqual([
        "SKILL.md",
        "scripts/run.sh",
      ]);
      expect(
        draftAfterSuccess.files.find((f) => f.path === "SKILL.md")?.content,
      ).toContain("Imported v1");
    });
  });
});
