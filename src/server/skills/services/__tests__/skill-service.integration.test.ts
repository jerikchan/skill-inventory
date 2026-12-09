import { performance } from "node:perf_hooks";

import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import JSZip from "jszip";
import postgres from "postgres";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("~/env", () => ({ env: {} }));

import * as schema from "~/server/db/schema";
import {
  buildZipFromFiles,
  computePackageHash,
  computeSha256Hex,
  parseRelativePosixPath,
  type PackageFileInput,
  type ReadPrincipal,
  type WriteActor,
} from "../../core";
import {
  blobObjectKey,
  InMemoryBlobStore,
  S3BlobStore,
  type BlobStore,
} from "../../storage";
import {
  archiveSkill,
  createSkill,
  deleteUnpublishedSkill,
  deprecateVersion,
  diffSkillVersions,
  discardDraft,
  exportPublishedVersionZip,
  getDraftForEdit,
  getPublishedVersionFile,
  getPublishedVersionManifest,
  getSkillBySlug,
  importDraftZip,
  listBySkill,
  listSkills,
  publishDraft,
  rollbackLatest,
  saveDraftFiles,
  setSkillTags,
  SkillboxError,
  takeoverDraft,
  upsertSkillMember,
} from "../index";

const databaseUrl = process.env.TEST_DATABASE_URL;
const s3Endpoint = process.env.TEST_S3_ENDPOINT;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function makeSkillMd(slug: string, description: string, body = ""): Uint8Array {
  return encoder.encode(
    [
      "---",
      `name: ${slug}`,
      `description: ${JSON.stringify(description)}`,
      "license: MIT",
      "---",
      "",
      `# ${slug}`,
      "",
      body || `Instructions for ${slug}.`,
      "",
    ].join("\n"),
  );
}

function makeFile(
  path: string,
  content: string | Uint8Array,
  mode: "0644" | "0755" = "0644",
): PackageFileInput {
  return {
    path,
    mode,
    content: typeof content === "string" ? encoder.encode(content) : content,
  };
}

async function expectSkillboxError(
  promise: Promise<unknown>,
  code: SkillboxError["code"],
  field?: string,
): Promise<SkillboxError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(SkillboxError);
    const err = error as SkillboxError;
    expect(err.code).toBe(code);
    if (field !== undefined) {
      expect(err.field).toBe(field);
    }
    return err;
  }
  throw new Error(`Expected SkillboxError(${code}) but promise resolved`);
}

function createTestBlobStore(): {
  readonly store: BlobStore;
  readonly close: () => void;
} {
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

  const mem = new InMemoryBlobStore();
  return { store: mem, close: () => mem.clear() };
}

describe.skipIf(!databaseUrl)(
  `skill-service integration (PG17 + ${s3Endpoint ? "RustFS S3" : "InMemoryBlobStore"})`,
  () => {
    const conn = postgres(databaseUrl ?? "", {
      max: 10,
      onnotice: () => undefined,
    });
    const db = drizzle(conn, { schema });
    const { store: blobStore, close: closeBlobStore } = createTestBlobStore();

    const adminActor: WriteActor = { userId: "user-admin", role: "admin" };
    const ownerActor: WriteActor = { userId: "user-owner", role: "user" };
    const collabActor: WriteActor = { userId: "user-collab", role: "user" };
    const collab2Actor: WriteActor = { userId: "user-collab-2", role: "user" };
    const regularActor: WriteActor = { userId: "user-regular", role: "user" };

    const adminPrincipal: ReadPrincipal = {
      kind: "user",
      userId: adminActor.userId,
      role: "admin",
    };
    const ownerPrincipal: ReadPrincipal = {
      kind: "user",
      userId: ownerActor.userId,
      role: "user",
    };
    const collabPrincipal: ReadPrincipal = {
      kind: "user",
      userId: collabActor.userId,
      role: "user",
    };
    const regularPrincipal: ReadPrincipal = {
      kind: "user",
      userId: regularActor.userId,
      role: "user",
    };
    const patPrincipal: ReadPrincipal = {
      kind: "pat",
      tokenId: "pat-1",
      userId: ownerActor.userId,
    };
    const anonymousPrincipal: ReadPrincipal = { kind: "anonymous" };

    async function seedUsers() {
      await db.insert(schema.user).values([
        {
          id: adminActor.userId,
          name: "Admin User",
          email: "admin@example.com",
          role: "admin",
        },
        {
          id: ownerActor.userId,
          name: "Owner Alice",
          email: "alice@example.com",
          role: "user",
        },
        {
          id: collabActor.userId,
          name: "Collab Bob",
          email: "bob@example.com",
          role: "user",
        },
        {
          id: collab2Actor.userId,
          name: "Collab Carol",
          email: "carol@example.com",
          role: "user",
        },
        {
          id: regularActor.userId,
          name: "Regular Dave",
          email: "dave@example.com",
          role: "user",
        },
      ]);
    }

    beforeAll(async () => {
      await migrate(db, {
        migrationsFolder: "drizzle",
        migrationsSchema: "public",
        migrationsTable: "__drizzle_migrations",
      });
    });

    beforeEach(async () => {
      await conn`truncate table "audit_logs", "personal_access_tokens", "skill_tags", "tags", "skill_members", "skill_channels", "skill_version_files", "skill_versions", "blobs", "skills", "user" cascade`;
      await seedUsers();
    });

    afterAll(async () => {
      closeBlobStore();
      await conn.end();
    });

    describe("full lifecycle, immutable publish state machine, and audit logs", () => {
      it("runs create -> draft save -> zip import -> publish -> rollback -> deprecate -> archive -> unpublished delete", async () => {
        const slug = "code-reviewer";

        const created = await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Code Reviewer",
        });

        expect(created.skill.slug).toBe(slug);
        expect(created.skill.status).toBe("active");
        expect(created.draft.status).toBe("draft");
        expect(created.draft.draftOwnerId).toBe(ownerActor.userId);
        expect(created.files.map((f) => f.path)).toEqual(["SKILL.md"]);

        await expectSkillboxError(
          createSkill(db, blobStore, regularActor, {
            slug,
            displayName: "Duplicate Skill",
          }),
          "CONFLICT",
          "slug",
        );

        const v1Files: PackageFileInput[] = [
          makeFile("SKILL.md", makeSkillMd(slug, "Reviews pull requests v1")),
          makeFile(
            "scripts/check.sh",
            "#!/usr/bin/env bash\necho ok\n",
            "0755",
          ),
          makeFile("references/style.md", "# Style Guide\n"),
        ];

        const saved = await saveDraftFiles(db, blobStore, ownerActor, {
          slug,
          files: v1Files,
          version: "1.0.0",
          changelog: "Initial draft",
        });

        expect(saved.created).toBe(false);
        expect(saved.files).toHaveLength(3);
        for (const f of saved.files) {
          expect(await blobStore.has(blobObjectKey(f.sha256))).toBe(true);
        }

        const zipValidFiles = [
          {
            path: parseRelativePosixPath("SKILL.md"),
            mode: "0644" as const,
            content: makeSkillMd(slug, "Reviews pull requests from ZIP v1"),
          },
          {
            path: parseRelativePosixPath("scripts/run.sh"),
            mode: "0755" as const,
            content: encoder.encode("#!/bin/sh\nexit 0\n"),
          },
        ];
        const validZipBytes = await buildZipFromFiles(zipValidFiles);

        const imported = await importDraftZip(db, blobStore, ownerActor, {
          slug,
          zipBytes: validZipBytes,
        });
        expect(imported.files.map((f) => f.path)).toEqual([
          "SKILL.md",
          "scripts/run.sh",
        ]);
        expect(
          imported.files.find((f) => f.path === "scripts/run.sh")?.mode,
        ).toBe("0755");

        const traversalZip = new JSZip();
        traversalZip.file("../escape.txt", "bad");
        traversalZip.file("SKILL.md", makeSkillMd(slug, "bad zip"));
        const badZipBytes = await traversalZip.generateAsync({
          type: "uint8array",
        });

        await expectSkillboxError(
          importDraftZip(db, blobStore, ownerActor, {
            slug,
            zipBytes: badZipBytes,
          }),
          "BAD_REQUEST",
        );

        const draftAfterBadImport = await getDraftForEdit(
          db,
          blobStore,
          ownerActor,
          { slug },
        );
        expect(draftAfterBadImport.files.map((f) => f.path)).toEqual([
          "SKILL.md",
          "scripts/run.sh",
        ]);

        const published100 = await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
          changelog: "First stable release",
        });

        expect(published100.status).toBe("published");
        expect(published100.version).toBe("1.0.0");
        expect(published100.draftOwnerId).toBeNull();
        expect(published100.publishedBy).toBe(ownerActor.userId);
        expect(published100.publishedAt).toBeInstanceOf(Date);
        expect(published100.packageHash).toMatch(/^sha256:[0-9a-f]{64}$/);

        const expectedHash100 = computePackageHash(
          zipValidFiles.map((f) => ({
            path: f.path,
            mode: f.mode,
            sha256: computeSha256Hex(f.content),
          })),
        );
        expect(published100.packageHash).toBe(expectedHash100);

        const latestManifest100 = await getPublishedVersionManifest(db, {
          slug,
          ref: "latest",
        });
        const exactManifest100 = await getPublishedVersionManifest(db, {
          slug,
          ref: "1.0.0",
        });
        expect(latestManifest100.version).toBe("1.0.0");
        expect(latestManifest100.packageHash).toBe(
          exactManifest100.packageHash,
        );
        expect(latestManifest100.files).toEqual(exactManifest100.files);
        expect(latestManifest100.isLatestRef).toBe(true);
        expect(exactManifest100.isLatestRef).toBe(false);

        const detailAfter100 = await getSkillBySlug(db, regularPrincipal, {
          slug,
        });
        expect(detailAfter100.description).toBe(
          "Reviews pull requests from ZIP v1",
        );
        expect(detailAfter100.channels.latest).toBe("1.0.0");

        const scriptFile = await getPublishedVersionFile(db, blobStore, {
          slug,
          ref: "1.0.0",
          path: "scripts/run.sh",
        });
        expect(decoder.decode(scriptFile.bytes)).toBe("#!/bin/sh\nexit 0\n");
        expect(scriptFile.mode).toBe("0755");
        expect(scriptFile.isLatestRef).toBe(false);

        await expectSkillboxError(
          saveDraftFiles(db, blobStore, ownerActor, {
            slug,
            files: v1Files,
            versionId: published100.id,
          }),
          "CONFLICT",
          "versionId",
        );
        await expectSkillboxError(
          discardDraft(db, ownerActor, { slug, versionId: published100.id }),
          "CONFLICT",
          "versionId",
        );

        const v110Files: PackageFileInput[] = [
          makeFile("SKILL.md", makeSkillMd(slug, "Reviews pull requests v1.1")),
          makeFile("scripts/run.sh", "#!/bin/sh\necho v1.1\n", "0755"),
          makeFile("references/notes.md", "Release 1.1 notes\n"),
        ];
        await saveDraftFiles(db, blobStore, ownerActor, {
          slug,
          files: v110Files,
        });

        await expectSkillboxError(
          publishDraft(db, blobStore, ownerActor, { slug, version: "0.9.0" }),
          "BAD_REQUEST",
          "version",
        );
        await expectSkillboxError(
          publishDraft(db, blobStore, ownerActor, { slug, version: "1.0.0" }),
          "BAD_REQUEST",
          "version",
        );
        await expectSkillboxError(
          publishDraft(db, blobStore, ownerActor, {
            slug,
            version: "1.1.0-rc.1",
          }),
          "BAD_REQUEST",
          "version",
        );

        const published110 = await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.1.0",
          changelog: "Added release notes",
        });
        expect(published110.version).toBe("1.1.0");

        const rolledBack = await rollbackLatest(db, ownerActor, {
          slug,
          targetVersion: "1.0.0",
        });
        expect(rolledBack.version).toBe("1.0.0");
        expect(rolledBack.packageHash).toBe(published100.packageHash);

        const latestAfterRollback = await getPublishedVersionManifest(db, {
          slug,
          ref: "latest",
        });
        expect(latestAfterRollback.version).toBe("1.0.0");
        expect(latestAfterRollback.packageHash).toBe(published100.packageHash);

        const detailAfterRollback = await getSkillBySlug(db, regularPrincipal, {
          slug,
        });
        expect(detailAfterRollback.description).toBe(
          "Reviews pull requests from ZIP v1",
        );

        await expectSkillboxError(
          deprecateVersion(db, ownerActor, { slug, version: "1.0.0" }),
          "BAD_REQUEST",
          "version",
        );

        const deprecated110 = await deprecateVersion(db, ownerActor, {
          slug,
          version: "1.1.0",
        });
        expect(deprecated110.status).toBe("deprecated");
        expect(deprecated110.deprecatedBy).toBe(ownerActor.userId);
        expect(deprecated110.deprecatedAt).toBeInstanceOf(Date);

        const deprecatedManifest = await getPublishedVersionManifest(db, {
          slug,
          ref: "1.1.0",
        });
        expect(deprecatedManifest.status).toBe("deprecated");
        expect(deprecatedManifest.packageHash).toBe(published110.packageHash);

        await expectSkillboxError(
          rollbackLatest(db, ownerActor, { slug, targetVersion: "1.1.0" }),
          "BAD_REQUEST",
          "targetVersion",
        );

        await expectSkillboxError(
          deleteUnpublishedSkill(db, ownerActor, { slug }),
          "BAD_REQUEST",
          "slug",
        );

        const archived = await archiveSkill(db, ownerActor, { slug });
        expect(archived.status).toBe("archived");
        expect(archived.archivedBy).toBe(ownerActor.userId);
        expect(archived.archivedAt).toBeInstanceOf(Date);

        const defaultSearch = await listSkills(db, regularPrincipal, {
          q: "code-reviewer",
        });
        expect(defaultSearch.items).toHaveLength(0);

        const archivedSearch = await listSkills(db, regularPrincipal, {
          q: "code-reviewer",
          includeArchived: true,
        });
        expect(archivedSearch.items.map((i) => i.slug)).toEqual([slug]);

        await expectSkillboxError(
          saveDraftFiles(db, blobStore, ownerActor, { slug, files: v1Files }),
          "BAD_REQUEST",
          "slug",
        );
        await expectSkillboxError(
          rollbackLatest(db, ownerActor, { slug, targetVersion: "1.0.0" }),
          "BAD_REQUEST",
          "slug",
        );

        const archivedManifest = await getPublishedVersionManifest(db, {
          slug,
          ref: "1.0.0",
        });
        expect(archivedManifest.skillStatus).toBe("archived");
        expect(archivedManifest.packageHash).toBe(published100.packageHash);

        const auditTrail = await listBySkill(db, {
          skillId: created.skill.id,
          limit: 50,
        });
        const actions = auditTrail.items.map((item) => item.action);
        expect(actions).toContain("skill.create");
        expect(actions).toContain("draft.create");
        expect(actions).toContain("draft.update");
        expect(actions).toContain("draft.import_zip");
        expect(actions).toContain("version.publish");
        expect(actions).toContain("channel.rollback");
        expect(actions).toContain("version.deprecate");
        expect(actions).toContain("skill.archive");

        const ephemeralSlug = "ephemeral-draft";
        const ephemeral = await createSkill(db, blobStore, ownerActor, {
          slug: ephemeralSlug,
          displayName: "Ephemeral Draft",
        });
        const deleted = await deleteUnpublishedSkill(db, ownerActor, {
          slug: ephemeralSlug,
        });
        expect(deleted.deletedSkillId).toBe(ephemeral.skill.id);

        const deleteAudit = await listBySkill(db, {
          skillId: ephemeral.skill.id,
        });
        expect(deleteAudit.items.map((i) => i.action)).toContain(
          "skill.delete",
        );

        const recreated = await createSkill(db, blobStore, regularActor, {
          slug: ephemeralSlug,
          displayName: "Recreated With Same Slug",
        });
        expect(recreated.skill.slug).toBe(ephemeralSlug);
        expect(recreated.skill.id).not.toBe(ephemeral.skill.id);
      });
    });

    describe("permission matrix and draft isolation (R4, R6)", () => {
      it("enforces role boundaries for User, Collaborator, Owner, Admin, PAT, and Anonymous", async () => {
        const slug = "team-skill";
        const { skill } = await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Team Skill",
        });

        await upsertSkillMember(db, ownerActor, {
          skillId: skill.id,
          targetUserId: collabActor.userId,
          role: "collaborator",
        });
        await upsertSkillMember(db, ownerActor, {
          skillId: skill.id,
          targetUserId: collab2Actor.userId,
          role: "collaborator",
        });

        const baseFiles: PackageFileInput[] = [
          makeFile("SKILL.md", makeSkillMd(slug, "Team skill v1")),
        ];
        const validZip = await buildZipFromFiles([
          {
            path: parseRelativePosixPath("SKILL.md"),
            mode: "0644",
            content: makeSkillMd(slug, "Team skill zip"),
          },
        ]);

        await expectSkillboxError(
          saveDraftFiles(db, blobStore, regularActor, {
            slug,
            files: baseFiles,
          }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          importDraftZip(db, blobStore, regularActor, {
            slug,
            zipBytes: validZip,
          }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          takeoverDraft(db, regularActor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          discardDraft(db, regularActor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          publishDraft(db, blobStore, regularActor, { slug, version: "1.0.0" }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          deleteUnpublishedSkill(db, regularActor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          archiveSkill(db, regularActor, { slug }),
          "FORBIDDEN",
        );

        await expectSkillboxError(
          getDraftForEdit(db, blobStore, regularPrincipal, { slug }),
          "NOT_FOUND",
        );
        await expectSkillboxError(
          getDraftForEdit(db, blobStore, patPrincipal, { slug }),
          "NOT_FOUND",
        );
        await expectSkillboxError(
          getDraftForEdit(db, blobStore, anonymousPrincipal, { slug }),
          "NOT_FOUND",
        );
        await expectSkillboxError(
          getSkillBySlug(db, regularPrincipal, { slug, includeDraft: true }),
          "NOT_FOUND",
        );
        await expectSkillboxError(
          getSkillBySlug(db, patPrincipal, { slug, includeDraft: true }),
          "NOT_FOUND",
        );
        await expectSkillboxError(
          getSkillBySlug(db, anonymousPrincipal, { slug, includeDraft: true }),
          "NOT_FOUND",
        );

        const collabView = await getSkillBySlug(db, collabPrincipal, {
          slug,
          includeDraft: true,
        });
        expect(collabView.draft?.draftOwnerId).toBe(ownerActor.userId);

        await expectSkillboxError(
          saveDraftFiles(db, blobStore, collabActor, {
            slug,
            files: baseFiles,
          }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          importDraftZip(db, blobStore, collabActor, {
            slug,
            zipBytes: validZip,
          }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          discardDraft(db, collabActor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          publishDraft(db, blobStore, collabActor, { slug, version: "1.0.0" }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          takeoverDraft(db, collabActor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          deleteUnpublishedSkill(db, collabActor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          archiveSkill(db, collabActor, { slug }),
          "FORBIDDEN",
        );

        await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
        });

        await saveDraftFiles(db, blobStore, collabActor, {
          slug,
          files: [
            makeFile("SKILL.md", makeSkillMd(slug, "Collab Bob draft v1.1")),
          ],
        });

        const detailForRegular = await getSkillBySlug(db, regularPrincipal, {
          slug,
          includeDraft: true,
        });
        expect(detailForRegular.draft).toBeNull();
        const detailForPat = await getSkillBySlug(db, patPrincipal, {
          slug,
          includeDraft: true,
        });
        expect(detailForPat.draft).toBeNull();

        await expectSkillboxError(
          saveDraftFiles(db, blobStore, collab2Actor, {
            slug,
            files: baseFiles,
          }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          discardDraft(db, collab2Actor, { slug }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          publishDraft(db, blobStore, collab2Actor, {
            slug,
            version: "1.1.0",
          }),
          "FORBIDDEN",
        );

        const takenOverByOwner = await takeoverDraft(db, ownerActor, { slug });
        expect(takenOverByOwner.draftOwnerId).toBe(ownerActor.userId);

        const discardedByAdmin = await discardDraft(db, adminActor, { slug });
        expect(discardedByAdmin.deletedVersionId).toBe(takenOverByOwner.id);

        await saveDraftFiles(db, blobStore, collabActor, {
          slug,
          files: [
            makeFile(
              "SKILL.md",
              makeSkillMd(slug, "Collab Bob published v1.1"),
            ),
          ],
        });
        const collabPublished = await publishDraft(db, blobStore, collabActor, {
          slug,
          version: "1.1.0",
        });
        expect(collabPublished.publishedBy).toBe(collabActor.userId);

        await saveDraftFiles(db, blobStore, collabActor, {
          slug,
          files: [
            makeFile("SKILL.md", makeSkillMd(slug, "Admin published v1.2")),
          ],
        });
        const adminPublished = await publishDraft(db, blobStore, adminActor, {
          slug,
          version: "1.2.0",
        });
        expect(adminPublished.publishedBy).toBe(adminActor.userId);

        await expectSkillboxError(
          rollbackLatest(db, collabActor, { slug, targetVersion: "1.0.0" }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          deprecateVersion(db, collabActor, { slug, version: "1.1.0" }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          rollbackLatest(db, regularActor, { slug, targetVersion: "1.0.0" }),
          "FORBIDDEN",
        );
        await expectSkillboxError(
          deprecateVersion(db, regularActor, { slug, version: "1.1.0" }),
          "FORBIDDEN",
        );

        await rollbackLatest(db, adminActor, { slug, targetVersion: "1.0.0" });
        await deprecateVersion(db, adminActor, { slug, version: "1.1.0" });

        const audit = await listBySkill(db, { skillId: skill.id, limit: 50 });
        expect(audit.items.map((i) => i.action)).toContain("draft.takeover");
        expect(audit.items.map((i) => i.action)).toContain("draft.discard");
      });
    });

    describe("ZIP export/re-import roundtrip and version diff (R3, R7)", () => {
      it("preserves exact packageHash, raw bytes, and modes across export and re-import", async () => {
        const slug = "zip-roundtrip";
        const binaryBytes = new Uint8Array([0, 1, 2, 137, 80, 78, 71, 255, 0]);
        const v1Files: PackageFileInput[] = [
          makeFile(
            "SKILL.md",
            makeSkillMd(slug, "Roundtrip package", "Line 1\r\nLine 2\r\n"),
          ),
          makeFile("scripts/tool.sh", "#!/bin/sh\necho hi\n", "0755"),
          makeFile("assets/icon.bin", binaryBytes, "0644"),
          makeFile("references/guide.md", "Keep exact bytes\n", "0644"),
        ];

        const { skill } = await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Zip Roundtrip",
          files: v1Files,
        });
        const v1 = await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
        });

        const exported = await exportPublishedVersionZip(db, blobStore, {
          slug,
          ref: "1.0.0",
        });
        expect(exported.packageHash).toBe(v1.packageHash);
        expect(exported.resolvedVersion).toBe("1.0.0");

        await importDraftZip(db, blobStore, ownerActor, {
          slug,
          zipBytes: exported.zipBytes,
        });
        const v11 = await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.1.0",
        });
        expect(v11.packageHash).toBe(v1.packageHash);

        await db.delete(schema.skills).where(eq(schema.skills.id, skill.id));

        await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Zip Roundtrip Reimported",
          zipBytes: exported.zipBytes,
        });
        const reimportedV1 = await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
        });
        expect(reimportedV1.packageHash).toBe(v1.packageHash);

        for (const original of v1Files) {
          const fetched = await getPublishedVersionFile(db, blobStore, {
            slug,
            ref: "1.0.0",
            path: original.path,
          });
          expect(fetched.bytes).toEqual(original.content);
          expect(fetched.mode).toBe(original.mode);
        }
      });

      it("computes accurate added, removed, modified, and unchanged file diffs", async () => {
        const slug = "diff-demo";
        await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Diff Demo",
          files: [
            makeFile("SKILL.md", makeSkillMd(slug, "Version 1")),
            makeFile("scripts/run.sh", "#!/bin/sh\necho v1\n", "0755"),
            makeFile("references/old.md", "Deprecated doc\n"),
            makeFile("references/same.md", "Unchanged doc\n"),
          ],
        });
        await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
        });

        await saveDraftFiles(db, blobStore, ownerActor, {
          slug,
          files: [
            makeFile("SKILL.md", makeSkillMd(slug, "Version 2")),
            makeFile("scripts/run.sh", "#!/bin/sh\necho v2\n", "0755"),
            makeFile("references/new.md", "Brand new doc\n"),
            makeFile("references/same.md", "Unchanged doc\n"),
          ],
        });

        await expectSkillboxError(
          diffSkillVersions(db, blobStore, regularPrincipal, {
            slug,
            fromRef: "1.0.0",
            toRef: "draft",
          }),
          "NOT_FOUND",
        );

        const draftDiff = await diffSkillVersions(
          db,
          blobStore,
          ownerPrincipal,
          {
            slug,
            fromRef: "1.0.0",
            toRef: "draft",
          },
        );
        expect(draftDiff.diff.summary).toEqual({
          added: 1,
          removed: 1,
          modified: 2,
          unchanged: 1,
        });

        await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.1.0",
        });

        const releaseDiff = await diffSkillVersions(
          db,
          blobStore,
          regularPrincipal,
          {
            slug,
            fromRef: "1.0.0",
            toRef: "1.1.0",
          },
        );
        expect(releaseDiff.diff.summary).toEqual({
          added: 1,
          removed: 1,
          modified: 2,
          unchanged: 1,
        });
        expect(
          releaseDiff.diff.changedFiles.map((f) => `${f.status}:${f.path}`),
        ).toEqual([
          "modified:SKILL.md",
          "added:references/new.md",
          "removed:references/old.md",
          "modified:scripts/run.sh",
        ]);
      });
    });

    describe("search, tags, and visibility filtering (R6, R7)", () => {
      it("filters by query, tag, owner, publishedOnly, and preserves packageHash after tag updates", async () => {
        const pub = await createSkill(db, blobStore, ownerActor, {
          slug: "sql-helper",
          displayName: "SQL Query Helper",
          files: [
            makeFile("SKILL.md", makeSkillMd("sql-helper", "Writes SQL fast")),
          ],
        });
        const v1 = await publishDraft(db, blobStore, ownerActor, {
          slug: "sql-helper",
          version: "1.0.0",
        });

        await createSkill(db, blobStore, collabActor, {
          slug: "secret-draft",
          displayName: "Unpublished Draft Skill",
        });

        await setSkillTags(db, ownerActor, {
          skillId: pub.skill.id,
          tagNames: ["Database", "SQL"],
        });

        const manifestAfterTags = await getPublishedVersionManifest(db, {
          slug: "sql-helper",
          ref: "1.0.0",
        });
        expect(manifestAfterTags.packageHash).toBe(v1.packageHash);

        const byTag = await listSkills(db, regularPrincipal, {
          tag: "database",
        });
        expect(byTag.items.map((i) => i.slug)).toEqual(["sql-helper"]);
        expect(byTag.items[0]?.tags).toEqual(["database", "sql"]);

        const byOwnerEmail = await listSkills(db, regularPrincipal, {
          owner: "alice@example.com",
        });
        expect(byOwnerEmail.items.map((i) => i.slug)).toEqual(["sql-helper"]);

        const byOwnerQuery = await listSkills(db, regularPrincipal, {
          q: "Owner Alice",
        });
        expect(byOwnerQuery.items.map((i) => i.slug)).toEqual(["sql-helper"]);

        const regularList = await listSkills(db, regularPrincipal);
        expect(regularList.items.map((i) => i.slug)).toEqual(["sql-helper"]);

        const collabList = await listSkills(db, collabPrincipal);
        expect(collabList.items.map((i) => i.slug).sort()).toEqual([
          "secret-draft",
          "sql-helper",
        ]);
        expect(
          collabList.items.find((i) => i.slug === "secret-draft")?.hasDraft,
        ).toBe(true);

        const patList = await listSkills(db, patPrincipal, {
          publishedOnly: false,
        });
        expect(patList.items.map((i) => i.slug)).toEqual(["sql-helper"]);
        expect(patList.items[0]?.hasDraft).toBe(false);

        const adminPublishedOnly = await listSkills(db, adminPrincipal, {
          publishedOnly: true,
        });
        expect(adminPublishedOnly.items.map((i) => i.slug)).toEqual([
          "sql-helper",
        ]);

        const adminAll = await listSkills(db, adminPrincipal);
        expect(adminAll.items.map((i) => i.slug).sort()).toEqual([
          "secret-draft",
          "sql-helper",
        ]);

        await expectSkillboxError(
          getPublishedVersionManifest(db, {
            slug: "secret-draft",
            ref: "draft",
          }),
          "NOT_FOUND",
        );

        const [draftRow] = await db
          .select()
          .from(schema.skillVersions)
          .where(
            and(
              eq(schema.skillVersions.skillId, pub.skill.id),
              eq(schema.skillVersions.status, "published"),
            ),
          );
        expect(draftRow?.packageHash).toBe(v1.packageHash);
      });
    });

    describe("idempotency, transactional atomicity, and concurrency", () => {
      it("deduplicates blobs across saves, records takeover on Owner edit, and rolls back failed publishes atomically", async () => {
        const slug = "atomic-skill";
        const { skill } = await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Atomic Skill",
          files: [
            makeFile("SKILL.md", makeSkillMd(slug, "Initial description")),
            makeFile("references/shared.txt", "shared-content-blob\n"),
          ],
        });

        await upsertSkillMember(db, ownerActor, {
          skillId: skill.id,
          targetUserId: collabActor.userId,
          role: "collaborator",
        });

        await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
        });

        await saveDraftFiles(db, blobStore, collabActor, {
          slug,
          files: [
            makeFile("SKILL.md", makeSkillMd(slug, "Collab v1.1 draft")),
            makeFile("references/shared.txt", "shared-content-blob\n"),
          ],
        });

        const ownerTakeoverEdit = await saveDraftFiles(
          db,
          blobStore,
          ownerActor,
          {
            slug,
            files: [
              makeFile("SKILL.md", makeSkillMd(slug, "Owner took over v1.1")),
              makeFile("references/shared.txt", "shared-content-blob\n"),
            ],
          },
        );
        expect(ownerTakeoverEdit.takenOverFrom).toBe(collabActor.userId);
        expect(ownerTakeoverEdit.draft.draftOwnerId).toBe(ownerActor.userId);

        const sharedSha = computeSha256Hex(
          encoder.encode("shared-content-blob\n"),
        );
        const blobRows = await db
          .select()
          .from(schema.blobs)
          .where(eq(schema.blobs.sha256, sharedSha));
        expect(blobRows).toHaveLength(1);

        const emptyBlobStore = new InMemoryBlobStore();
        await expectSkillboxError(
          publishDraft(db, emptyBlobStore, ownerActor, {
            slug,
            version: "1.1.0",
          }),
          "BAD_REQUEST",
          "files",
        );

        const afterFailedPublish = await getSkillBySlug(db, ownerPrincipal, {
          slug,
          includeDraft: true,
        });
        expect(afterFailedPublish.channels.latest).toBe("1.0.0");
        expect(afterFailedPublish.description).toBe("Initial description");
        expect(afterFailedPublish.draft?.id).toBe(ownerTakeoverEdit.draft.id);
        expect(afterFailedPublish.versions).toHaveLength(1);

        const [firstResult, secondResult] = await Promise.allSettled([
          publishDraft(db, blobStore, ownerActor, { slug, version: "1.1.0" }),
          publishDraft(db, blobStore, adminActor, { slug, version: "1.2.0" }),
        ]);

        const fulfilled = [firstResult, secondResult].filter(
          (r) => r.status === "fulfilled",
        );
        const rejected = [firstResult, secondResult].filter(
          (r) => r.status === "rejected",
        );
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);

        const audit = await listBySkill(db, { skillId: skill.id, limit: 50 });
        expect(
          audit.items.filter((i) => i.action === "draft.takeover"),
        ).toHaveLength(1);
        expect(
          audit.items.filter((i) => i.action === "version.publish"),
        ).toHaveLength(2);
      });
    });

    describe("performance benchmark: 50-file package publishDraft", () => {
      it("publishes a 50-file package well below 400ms (p50/p95)", async () => {
        const slug = "perf-50-files";
        const build50Files = (revision: number): PackageFileInput[] => {
          const files: PackageFileInput[] = [
            makeFile(
              "SKILL.md",
              makeSkillMd(slug, `50-file benchmark revision ${revision}`),
            ),
          ];
          for (let i = 1; i < 50; i += 1) {
            files.push(
              makeFile(
                `references/file-${String(i).padStart(2, "0")}.txt`,
                `revision=${revision} index=${i} payload=${"x".repeat(512)}\n`,
                i % 10 === 0 ? "0755" : "0644",
              ),
            );
          }
          return files;
        };

        await createSkill(db, blobStore, ownerActor, {
          slug,
          displayName: "Perf 50 Files",
          files: build50Files(0),
        });
        await publishDraft(db, blobStore, ownerActor, {
          slug,
          version: "1.0.0",
        });

        const runs = 10;
        const durationsMs: number[] = [];

        for (let i = 1; i <= runs; i += 1) {
          await saveDraftFiles(db, blobStore, ownerActor, {
            slug,
            files: build50Files(i),
          });

          const start = performance.now();
          await publishDraft(db, blobStore, ownerActor, {
            slug,
            version: `1.${i}.0`,
            changelog: `Benchmark run ${i}`,
          });
          const elapsed = performance.now() - start;
          durationsMs.push(elapsed);
        }

        const sorted = [...durationsMs].sort((a, b) => a - b);
        const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
        const p95 =
          sorted[
            Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)
          ] ?? 0;
        const max = sorted[sorted.length - 1] ?? 0;

        console.log(
          `[perf] publishDraft (50 files, n=${runs}, ${s3Endpoint ? "PG17+RustFS" : "PG17+Memory"}): p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${max.toFixed(2)}ms`,
        );

        expect(p95).toBeLessThan(400);
      }, 30_000);
    });
  },
);
