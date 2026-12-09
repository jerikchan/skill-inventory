import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createV1App } from "~/server/api/v1";
import type { createAuth as CreateAuth } from "~/server/better-auth/config";
import * as schema from "~/server/db/schema";
import {
  computePackageHash,
  computeSha256Hex,
  extractZipToPackageFiles,
  parseFileMode,
  parseRelativePosixPath,
  type PackageFileInput,
  type WriteActor,
} from "~/server/skills/core";
import {
  archiveSkill,
  createPat,
  createSkill,
  deprecateVersion,
  publishDraft,
  revokePat,
  rollbackLatest,
  saveDraftFiles,
  setSkillTags,
} from "~/server/skills/services";
import { InMemoryBlobStore } from "~/server/skills/storage/memory-blob-store";
import type { S3BlobStore as S3BlobStoreClass } from "~/server/skills/storage/s3-blob-store";
import type { BlobStore } from "~/server/skills/storage/types";

const databaseUrl = process.env.TEST_DATABASE_URL;
const s3Endpoint = process.env.TEST_S3_ENDPOINT;
const encoder = new TextEncoder();

function buildSkillMd(slug: string, description: string): Uint8Array {
  return encoder.encode(
    [
      "---",
      `name: ${slug}`,
      `description: ${JSON.stringify(description)}`,
      "license: MIT",
      "metadata:",
      "  category: automation",
      "---",
      "",
      `# ${slug}`,
      "",
      "Line 1\r\nLine 2\n",
    ].join("\n"),
  );
}

describe.skipIf(!databaseUrl)("/api/v1 read-only HTTP API integration", () => {
  const conn = postgres(databaseUrl ?? "", {
    max: 10,
    onnotice: () => undefined,
  });
  const db = drizzle(conn, { schema });

  let blobStore: BlobStore;
  let s3StoreToDestroy: S3BlobStoreClass | undefined;
  let createAuth: typeof CreateAuth;

  const makeAuth = () =>
    createAuth({
      db,
      baseURL: "http://localhost:3000",
      policy: { allowedEmailDomains: [] },
    });

  const signUpUser = async (
    auth: ReturnType<typeof CreateAuth>,
    email: string,
    name: string,
  ): Promise<{
    readonly actor: WriteActor;
    readonly cookie: string;
  }> => {
    const { response, headers } = await auth.api.signUpEmail({
      body: { email, password: "test-password-123", name },
      returnHeaders: true,
    });
    const cookie = (headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    return {
      actor: {
        userId: response.user.id,
        role: response.user.role === "admin" ? "admin" : "user",
      },
      cookie,
    };
  };

  const makeApp = (
    auth: ReturnType<typeof CreateAuth>,
    options: {
      readonly allowAnonymousRead: boolean;
      readonly now?: () => Date;
    },
  ) =>
    createV1App({
      db,
      blobStore,
      allowAnonymousRead: options.allowAnonymousRead,
      getSession: (headers) => auth.api.getSession({ headers }),
      now: options.now,
    });

  beforeAll(async () => {
    process.env.DATABASE_URL ??= databaseUrl;
    process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
    process.env.S3_ACCESS_KEY_ID ??=
      process.env.TEST_S3_ACCESS_KEY_ID ?? "rustfsadmin";
    process.env.S3_SECRET_ACCESS_KEY ??=
      process.env.TEST_S3_SECRET_ACCESS_KEY ?? "rustfsadmin";

    if (s3Endpoint) {
      const { S3BlobStore } =
        await import("~/server/skills/storage/s3-blob-store");
      s3StoreToDestroy = new S3BlobStore({
        bucket: process.env.TEST_S3_BUCKET ?? "skillbox",
        region: process.env.TEST_S3_REGION ?? "us-east-1",
        endpoint: s3Endpoint,
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "rustfsadmin",
          secretAccessKey:
            process.env.TEST_S3_SECRET_ACCESS_KEY ?? "rustfsadmin",
        },
      });
      blobStore = s3StoreToDestroy;
    } else {
      blobStore = new InMemoryBlobStore();
    }

    ({ createAuth } = await import("~/server/better-auth/config"));
    await migrate(db, {
      migrationsFolder: "drizzle",
      migrationsSchema: "public",
      migrationsTable: "__drizzle_migrations",
    });
  });

  beforeEach(async () => {
    await conn`truncate table "user", skills, tags, blobs, audit_logs restart identity cascade`;
  });

  afterAll(async () => {
    s3StoreToDestroy?.destroy();
    await conn.end();
  });

  it("enforces ReadPrincipal auth when ALLOW_ANONYMOUS_READ=false (unauth, PAT lifecycle, session, read-only methods)", async () => {
    const auth = makeAuth();
    const admin = await signUpUser(auth, "admin@example.com", "Admin User");
    const regular = await signUpUser(auth, "alice@example.com", "Alice");

    await createSkill(db, blobStore, admin.actor, {
      slug: "auth-skill",
      displayName: "Auth Skill",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("auth-skill", "Published skill for auth tests"),
        },
      ],
    });
    await publishDraft(db, blobStore, admin.actor, {
      slug: "auth-skill",
      version: "1.0.0",
      changelog: "Initial release",
    });

    let currentNow = new Date("2026-06-01T00:00:00.000Z");
    const app = makeApp(auth, {
      allowAnonymousRead: false,
      now: () => currentNow,
    });

    // Unauthenticated requests to all skill endpoints must return 401
    for (const path of [
      "/api/v1/skills",
      "/api/v1/skills/auth-skill",
      "/api/v1/skills/auth-skill/versions/latest",
      "/api/v1/skills/auth-skill/versions/1.0.0/files/SKILL.md",
      "/api/v1/skills/auth-skill/versions/1.0.0/archive.zip",
    ]) {
      const res = await app.fetch(new Request(`http://localhost${path}`));
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toContain("Bearer");
      expect(await res.json()).toMatchObject({
        error: { code: "UNAUTHORIZED" },
      });
    }

    // Invalid / malformed Authorization headers return 401
    for (const header of [
      "Bearer skbox_pat_doesnotexist",
      "Bearer invalid_prefix_token",
      "Bearer ",
      "Basic dXNlcjpwYXNz",
    ]) {
      const res = await app.fetch(
        new Request("http://localhost/api/v1/skills", {
          headers: { Authorization: header },
        }),
      );
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({
        error: { code: "UNAUTHORIZED" },
      });
    }

    // Valid Better Auth session cookie succeeds
    const sessionRes = await app.fetch(
      new Request("http://localhost/api/v1/skills", {
        headers: { Cookie: regular.cookie },
      }),
    );
    expect(sessionRes.status).toBe(200);
    const sessionBody = (await sessionRes.json()) as {
      items: Array<{ slug: string }>;
      total: number;
    };
    expect(sessionBody.total).toBe(1);
    expect(sessionBody.items[0]?.slug).toBe("auth-skill");

    // Valid PAT succeeds
    const createdPat = await createPat(db, regular.actor, {
      name: "CLI reader",
      expiresInDays: 30,
      now: currentNow,
    });
    const patRes = await app.fetch(
      new Request("http://localhost/api/v1/skills/auth-skill", {
        headers: { Authorization: `Bearer ${createdPat.token}` },
      }),
    );
    expect(patRes.status).toBe(200);

    // PAT cannot call non-read methods
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const writeRes = await app.fetch(
        new Request("http://localhost/api/v1/skills", {
          method,
          headers: { Authorization: `Bearer ${createdPat.token}` },
        }),
      );
      expect(writeRes.status).toBe(405);
      expect(writeRes.headers.get("allow")).toContain("GET");
    }

    // Revoked PAT immediately fails on the next request with 401
    await revokePat(db, regular.actor, createdPat.record.id, currentNow);
    const revokedRes = await app.fetch(
      new Request("http://localhost/api/v1/skills", {
        headers: { Authorization: `Bearer ${createdPat.token}` },
      }),
    );
    expect(revokedRes.status).toBe(401);

    // Expired PAT fails with 401
    const expiringPat = await createPat(db, regular.actor, {
      name: "Short-lived PAT",
      expiresInDays: 30,
      now: currentNow,
    });
    const beforeExpiry = await app.fetch(
      new Request("http://localhost/api/v1/skills", {
        headers: { Authorization: `Bearer ${expiringPat.token}` },
      }),
    );
    expect(beforeExpiry.status).toBe(200);

    currentNow = new Date("2026-07-02T00:00:00.000Z");
    const afterExpiry = await app.fetch(
      new Request("http://localhost/api/v1/skills", {
        headers: { Authorization: `Bearer ${expiringPat.token}` },
      }),
    );
    expect(afterExpiry.status).toBe(401);
  });

  it("allows anonymous reads of published skills when ALLOW_ANONYMOUS_READ=true while still rejecting bad Bearer tokens and hiding drafts", async () => {
    const auth = makeAuth();
    const admin = await signUpUser(auth, "admin@example.com", "Admin");

    await createSkill(db, blobStore, admin.actor, {
      slug: "public-skill",
      displayName: "Public Skill",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("public-skill", "Readable anonymously"),
        },
      ],
    });
    await publishDraft(db, blobStore, admin.actor, {
      slug: "public-skill",
      version: "1.0.0",
    });

    // Unpublished draft-only skill
    await createSkill(db, blobStore, admin.actor, {
      slug: "draft-only-skill",
      displayName: "Draft Only",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("draft-only-skill", "Never exposed in /api/v1"),
        },
      ],
    });

    // Draft created on top of published skill
    await saveDraftFiles(db, blobStore, admin.actor, {
      slug: "public-skill",
      version: "2.0.0",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("public-skill", "Unpublished v2 draft"),
        },
      ],
    });

    const app = makeApp(auth, { allowAnonymousRead: true });

    // Anonymous list sees only published skill
    const listRes = await app.fetch(
      new Request("http://localhost/api/v1/skills"),
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      items: Array<{ slug: string }>;
      total: number;
    };
    expect(listBody.total).toBe(1);
    expect(listBody.items.map((i) => i.slug)).toEqual(["public-skill"]);

    // Even admin session on /api/v1 sees only published skills and gets 404 on draft-only skill
    const adminListRes = await app.fetch(
      new Request("http://localhost/api/v1/skills", {
        headers: { Cookie: admin.cookie },
      }),
    );
    expect(adminListRes.status).toBe(200);
    const adminListBody = (await adminListRes.json()) as {
      items: Array<{ slug: string }>;
    };
    expect(adminListBody.items.map((i) => i.slug)).toEqual(["public-skill"]);

    const draftOnlyAdminRes = await app.fetch(
      new Request("http://localhost/api/v1/skills/draft-only-skill", {
        headers: { Cookie: admin.cookie },
      }),
    );
    expect(draftOnlyAdminRes.status).toBe(404);

    // Draft ref and draft version number both return 404
    const draftRefRes = await app.fetch(
      new Request("http://localhost/api/v1/skills/public-skill/versions/draft"),
    );
    expect(draftRefRes.status).toBe(404);

    const draftVersionRes = await app.fetch(
      new Request("http://localhost/api/v1/skills/public-skill/versions/2.0.0"),
    );
    expect(draftVersionRes.status).toBe(404);

    // Bad Bearer token must STILL return 401 (no fallback to anonymous!)
    const badTokenRes = await app.fetch(
      new Request("http://localhost/api/v1/skills", {
        headers: { Authorization: "Bearer skbox_pat_badtoken" },
      }),
    );
    expect(badTokenRes.status).toBe(401);
  });

  it("covers all 6 endpoints: search/filters/archive, detail, manifest equality, raw binary bytes + caching, ZIP hash verification, deprecated & archived reads, and OpenAPI 3.1", async () => {
    const auth = makeAuth();
    const owner = await signUpUser(auth, "owner@example.com", "Owner One");
    const other = await signUpUser(auth, "other@example.com", "Other User");

    const binaryBytes = new Uint8Array([
      0x00, 0x01, 0x7f, 0x80, 0xfe, 0xff, 0x0d, 0x0a,
    ]);
    const scriptBytes = encoder.encode("#!/usr/bin/env bash\r\necho 'hello'\n");
    const v1SkillMd = buildSkillMd(
      "code-review",
      "Automated code review helper v1",
    );
    const v2SkillMd = buildSkillMd(
      "code-review",
      "Automated code review helper v2",
    );

    const v1Files: PackageFileInput[] = [
      { path: "SKILL.md", mode: "0644", content: v1SkillMd },
      { path: "scripts/run.sh", mode: "0755", content: scriptBytes },
      { path: "assets/sample.bin", mode: "0644", content: binaryBytes },
    ];

    const createdPrimary = await createSkill(db, blobStore, owner.actor, {
      slug: "code-review",
      displayName: "Code Review",
      files: v1Files,
    });
    await setSkillTags(db, owner.actor, {
      skillId: createdPrimary.skill.id,
      tagNames: ["review", "quality"],
    });
    await publishDraft(db, blobStore, owner.actor, {
      slug: "code-review",
      version: "1.0.0",
      changelog: "First release",
    });

    // Publish 2.0.0, then deprecate 1.0.0
    await saveDraftFiles(db, blobStore, owner.actor, {
      slug: "code-review",
      files: [
        { path: "SKILL.md", mode: "0644", content: v2SkillMd },
        { path: "scripts/run.sh", mode: "0755", content: scriptBytes },
        { path: "assets/sample.bin", mode: "0644", content: binaryBytes },
      ],
    });
    await publishDraft(db, blobStore, owner.actor, {
      slug: "code-review",
      version: "2.0.0",
      changelog: "Second release",
    });
    await deprecateVersion(db, owner.actor, {
      slug: "code-review",
      version: "1.0.0",
    });

    // Create an active second skill owned by other user (for filtering & pagination)
    const createdSecondary = await createSkill(db, blobStore, other.actor, {
      slug: "sql-helper",
      displayName: "SQL Helper",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("sql-helper", "Writes PostgreSQL queries"),
        },
      ],
    });
    await setSkillTags(db, other.actor, {
      skillId: createdSecondary.skill.id,
      tagNames: ["database"],
    });
    await publishDraft(db, blobStore, other.actor, {
      slug: "sql-helper",
      version: "1.0.0",
    });

    // Create and archive a third skill
    await createSkill(db, blobStore, owner.actor, {
      slug: "legacy-linter",
      displayName: "Legacy Linter",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("legacy-linter", "Deprecated linter skill"),
        },
      ],
    });
    await publishDraft(db, blobStore, owner.actor, {
      slug: "legacy-linter",
      version: "1.0.0",
    });
    await archiveSkill(db, owner.actor, { slug: "legacy-linter" });

    const pat = await createPat(db, owner.actor, {
      name: "Integration PAT",
      expiresInDays: 90,
    });
    const authHeaders = { Authorization: `Bearer ${pat.token}` };
    const app = makeApp(auth, { allowAnonymousRead: false });

    // 1. GET /api/v1/skills — search, tag, owner, includeArchived, pagination, validation
    const defaultListRes = await app.fetch(
      new Request("http://localhost/api/v1/skills", { headers: authHeaders }),
    );
    expect(defaultListRes.status).toBe(200);
    const defaultList = (await defaultListRes.json()) as {
      items: Array<{
        slug: string;
        displayName: string;
        description: string;
        status: string;
        tags: string[];
        latestVersion: string | null;
        updatedAt: string;
      }>;
      total: number;
      page: number;
      limit: number;
    };
    expect(defaultList.total).toBe(2);
    expect(defaultList.page).toBe(1);
    expect(defaultList.limit).toBe(20);
    expect(defaultList.items.map((i) => i.slug).sort()).toEqual([
      "code-review",
      "sql-helper",
    ]);

    const withArchivedRes = await app.fetch(
      new Request("http://localhost/api/v1/skills?includeArchived=true", {
        headers: authHeaders,
      }),
    );
    expect(withArchivedRes.status).toBe(200);
    const withArchived = (await withArchivedRes.json()) as {
      items: Array<{ slug: string; status: string }>;
      total: number;
    };
    expect(withArchived.total).toBe(3);
    expect(
      withArchived.items.find((i) => i.slug === "legacy-linter")?.status,
    ).toBe("archived");

    const filteredRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills?q=review&tag=quality&owner=owner@example.com&page=1&limit=1",
        { headers: authHeaders },
      ),
    );
    expect(filteredRes.status).toBe(200);
    const filtered = (await filteredRes.json()) as {
      items: Array<{ slug: string; latestVersion: string; tags: string[] }>;
      total: number;
      limit: number;
    };
    expect(filtered.total).toBe(1);
    expect(filtered.limit).toBe(1);
    expect(filtered.items[0]?.slug).toBe("code-review");
    expect(filtered.items[0]?.latestVersion).toBe("2.0.0");
    expect(filtered.items[0]?.tags).toEqual(["quality", "review"]);

    const badQueryRes = await app.fetch(
      new Request("http://localhost/api/v1/skills?limit=101", {
        headers: authHeaders,
      }),
    );
    expect(badQueryRes.status).toBe(400);
    expect(await badQueryRes.json()).toMatchObject({
      error: { code: "BAD_REQUEST" },
    });

    // 2. GET /api/v1/skills/:slug
    const detailRes = await app.fetch(
      new Request("http://localhost/api/v1/skills/code-review", {
        headers: authHeaders,
      }),
    );
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      slug: string;
      status: string;
      tags: string[];
      channels: { latest: string | null };
      versions: Array<{ version: string; status: string }>;
    };
    expect(detail.slug).toBe("code-review");
    expect(detail.status).toBe("active");
    expect(detail.tags).toEqual(["quality", "review"]);
    expect(detail.channels).toEqual({ latest: "2.0.0" });
    expect(detail.versions.map((v) => `${v.version}:${v.status}`)).toEqual([
      "2.0.0:published",
      "1.0.0:deprecated",
    ]);

    // 3. GET /api/v1/skills/:slug/versions/:ref — latest === explicit semver payload
    const [latestManifestRes, explicitManifestRes] = await Promise.all([
      app.fetch(
        new Request(
          "http://localhost/api/v1/skills/code-review/versions/latest",
          { headers: authHeaders },
        ),
      ),
      app.fetch(
        new Request(
          "http://localhost/api/v1/skills/code-review/versions/2.0.0",
          { headers: authHeaders },
        ),
      ),
    ]);
    expect(latestManifestRes.status).toBe(200);
    expect(explicitManifestRes.status).toBe(200);
    const latestManifest = (await latestManifestRes.json()) as {
      slug: string;
      version: string;
      status: string;
      skillStatus: string;
      packageHash: string;
      frontmatter: Record<string, unknown>;
      changelog: string;
      publishedAt: string;
      files: Array<{
        path: string;
        mode: string;
        sizeBytes: number;
        sha256: string;
      }>;
    };
    const explicitManifest =
      (await explicitManifestRes.json()) as typeof latestManifest;
    expect(latestManifest).toEqual(explicitManifest);
    expect(latestManifest.version).toBe("2.0.0");
    expect(latestManifest.status).toBe("published");
    expect(latestManifest.skillStatus).toBe("active");
    expect(latestManifest.changelog).toBe("Second release");
    expect(latestManifest.frontmatter.name).toBe("code-review");
    expect(latestManifest.files.map((f) => `${f.path}:${f.mode}`)).toEqual([
      "SKILL.md:0644",
      "assets/sample.bin:0644",
      "scripts/run.sh:0755",
    ]);

    // Deprecated version is still readable with status=deprecated
    const deprecatedManifestRes = await app.fetch(
      new Request("http://localhost/api/v1/skills/code-review/versions/1.0.0", {
        headers: authHeaders,
      }),
    );
    expect(deprecatedManifestRes.status).toBe(200);
    const deprecatedManifest = (await deprecatedManifestRes.json()) as {
      version: string;
      status: string;
      skillStatus: string;
    };
    expect(deprecatedManifest.version).toBe("1.0.0");
    expect(deprecatedManifest.status).toBe("deprecated");
    expect(deprecatedManifest.skillStatus).toBe("active");

    // Archived skill version is still readable with skillStatus=archived
    const archivedManifestRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/legacy-linter/versions/1.0.0",
        { headers: authHeaders },
      ),
    );
    expect(archivedManifestRes.status).toBe(200);
    const archivedManifest = (await archivedManifestRes.json()) as {
      status: string;
      skillStatus: string;
    };
    expect(archivedManifest.status).toBe("published");
    expect(archivedManifest.skillStatus).toBe("archived");

    // Invalid semver returns 400
    const invalidSemverRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/1.0.0-alpha.1",
        { headers: authHeaders },
      ),
    );
    expect(invalidSemverRes.status).toBe(400);

    // 4. GET /api/v1/skills/:slug/versions/:ref/files/*path — raw bytes, ETag, Cache-Control, 304
    const binFileRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/2.0.0/files/assets/sample.bin",
        { headers: authHeaders },
      ),
    );
    expect(binFileRes.status).toBe(200);
    const binFileBytes = new Uint8Array(await binFileRes.arrayBuffer());
    expect(binFileBytes).toEqual(binaryBytes);
    const expectedBinSha = computeSha256Hex(binaryBytes);
    expect(binFileRes.headers.get("etag")).toBe(`"${expectedBinSha}"`);
    expect(binFileRes.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(binFileRes.headers.get("x-skill-version")).toBe("2.0.0");
    expect(binFileRes.headers.get("x-skill-version-status")).toBe("published");
    expect(binFileRes.headers.get("x-skill-status")).toBe("active");
    expect(binFileRes.headers.get("x-skill-file-mode")).toBe("0644");

    // Conditional If-None-Match -> 304 Not Modified
    const notModifiedRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/2.0.0/files/assets/sample.bin",
        {
          headers: {
            ...authHeaders,
            "If-None-Match": `"${expectedBinSha}"`,
          },
        },
      ),
    );
    expect(notModifiedRes.status).toBe(304);
    expect(notModifiedRes.headers.get("etag")).toBe(`"${expectedBinSha}"`);
    expect(notModifiedRes.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect((await notModifiedRes.arrayBuffer()).byteLength).toBe(0);

    // Executable script via latest ref -> Cache-Control: no-cache & mode 0755
    const latestScriptRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/latest/files/scripts/run.sh",
        { headers: authHeaders },
      ),
    );
    expect(latestScriptRes.status).toBe(200);
    expect(new Uint8Array(await latestScriptRes.arrayBuffer())).toEqual(
      scriptBytes,
    );
    expect(latestScriptRes.headers.get("cache-control")).toBe("no-cache");
    expect(latestScriptRes.headers.get("etag")).toBe(
      `"${computeSha256Hex(scriptBytes)}"`,
    );
    expect(latestScriptRes.headers.get("x-skill-file-mode")).toBe("0755");

    // HEAD request on file returns headers and empty body
    const headFileRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/2.0.0/files/scripts/run.sh",
        { method: "HEAD", headers: authHeaders },
      ),
    );
    expect(headFileRes.status).toBe(200);
    expect(headFileRes.headers.get("x-skill-file-mode")).toBe("0755");
    expect((await headFileRes.arrayBuffer()).byteLength).toBe(0);

    // Path traversal returns 400; missing file returns 404
    const traversalRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/2.0.0/files/..%2fSKILL.md",
        { headers: authHeaders },
      ),
    );
    expect(traversalRes.status).toBe(400);

    const missingFileRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/2.0.0/files/does-not-exist.txt",
        { headers: authHeaders },
      ),
    );
    expect(missingFileRes.status).toBe(404);

    // 5. GET /api/v1/skills/:slug/versions/:ref/archive.zip — ZIP download + X-Skill-Package-Hash
    const zipRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/2.0.0/archive.zip",
        { headers: authHeaders },
      ),
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get("content-type")).toBe("application/zip");
    expect(zipRes.headers.get("content-disposition")).toBe(
      'attachment; filename="code-review-2.0.0.zip"',
    );
    expect(zipRes.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(zipRes.headers.get("x-skill-version")).toBe("2.0.0");
    expect(zipRes.headers.get("x-skill-version-status")).toBe("published");
    expect(zipRes.headers.get("x-skill-status")).toBe("active");

    const zipPackageHash = zipRes.headers.get("x-skill-package-hash");
    expect(zipPackageHash).toBe(explicitManifest.packageHash);
    expect(zipRes.headers.get("etag")).toBe(
      `"${explicitManifest.packageHash}"`,
    );

    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    const extracted = await extractZipToPackageFiles(zipBytes);
    const recomputedHash = computePackageHash(
      extracted.map((file) => ({
        path: parseRelativePosixPath(file.path),
        mode: parseFileMode(file.mode),
        sha256: computeSha256Hex(file.content),
      })),
    );
    expect(recomputedHash).toBe(zipPackageHash);
    expect(extracted.find((f) => f.path === "scripts/run.sh")?.mode).toBe(
      "0755",
    );
    expect(
      extracted.find((f) => f.path === "assets/sample.bin")?.content,
    ).toEqual(binaryBytes);

    // ZIP via latest ref uses Cache-Control: no-cache
    const latestZipRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/latest/archive.zip",
        { headers: authHeaders },
      ),
    );
    expect(latestZipRes.status).toBe(200);
    expect(latestZipRes.headers.get("cache-control")).toBe("no-cache");
    expect(latestZipRes.headers.get("x-skill-package-hash")).toBe(
      explicitManifest.packageHash,
    );

    // ZIP for deprecated version & archived skill still readable with status headers
    const archivedZipRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/legacy-linter/versions/1.0.0/archive.zip",
        { headers: authHeaders },
      ),
    );
    expect(archivedZipRes.status).toBe(200);
    expect(archivedZipRes.headers.get("x-skill-status")).toBe("archived");

    // Publish 2.1.0 then rollback latest to 2.0.0 and verify latest follows rollback
    await saveDraftFiles(db, blobStore, owner.actor, {
      slug: "code-review",
      files: [
        {
          path: "SKILL.md",
          mode: "0644",
          content: buildSkillMd("code-review", "v2.1.0 release"),
        },
      ],
    });
    await publishDraft(db, blobStore, owner.actor, {
      slug: "code-review",
      version: "2.1.0",
    });
    await rollbackLatest(db, owner.actor, {
      slug: "code-review",
      targetVersion: "2.0.0",
    });
    const rolledBackManifestRes = await app.fetch(
      new Request(
        "http://localhost/api/v1/skills/code-review/versions/latest",
        { headers: authHeaders },
      ),
    );
    expect(rolledBackManifestRes.status).toBe(200);
    const rolledBackManifest = (await rolledBackManifestRes.json()) as {
      version: string;
      packageHash: string;
    };
    expect(rolledBackManifest.version).toBe("2.0.0");
    expect(rolledBackManifest.packageHash).toBe(explicitManifest.packageHash);

    // 6. GET /api/v1/openapi.json — public OpenAPI 3.1.0 document covering all 6 endpoints
    const openApiRes = await app.fetch(
      new Request("http://localhost/api/v1/openapi.json"),
    );
    expect(openApiRes.status).toBe(200);
    const spec = (await openApiRes.json()) as {
      openapi: string;
      info: { title: string; version: string };
      paths: Record<string, Record<string, unknown>>;
      components: {
        securitySchemes: Record<string, Record<string, unknown>>;
        headers: Record<string, unknown>;
        schemas: Record<string, unknown>;
      };
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.title).toBeTruthy();
    expect(Object.keys(spec.paths).sort()).toEqual([
      "/api/v1/openapi.json",
      "/api/v1/skills",
      "/api/v1/skills/{slug}",
      "/api/v1/skills/{slug}/versions/{ref}",
      "/api/v1/skills/{slug}/versions/{ref}/archive.zip",
      "/api/v1/skills/{slug}/versions/{ref}/files/{path}",
    ]);
    expect(spec.components.securitySchemes.bearerAuth).toMatchObject({
      type: "http",
      scheme: "bearer",
    });
    expect(spec.components.headers).toHaveProperty("XSkillPackageHash");
    expect(spec.components.headers).toHaveProperty("ETag");
    expect(spec.components.headers).toHaveProperty("CacheControl");
    expect(spec.components.schemas).toHaveProperty("ErrorResponse");
  });
});
