import crypto from "node:crypto";
import { performance } from "node:perf_hooks";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import * as schema from "~/server/db/schema";
import { listAll, listBySkill, recordAudit } from "../audit-service";
import { type ServiceActor, SkillboxError } from "../errors";
import {
  getSkillMemberRole,
  listSkillMembers,
  removeSkillMember,
  upsertSkillMember,
} from "../member-service";
import {
  adminRevokePat,
  createPat,
  hashPatToken,
  listMine,
  PAT_PREFIX,
  revokePat,
  verifyPat,
} from "../pat-service";
import {
  adminDeleteTag,
  adminMergeTags,
  adminRenameTag,
  listAllTags,
  setSkillTags,
} from "../tag-service";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)(
  "Auxiliary domain services (PostgreSQL 17)",
  () => {
    const conn = postgres(databaseUrl ?? "", {
      max: 10,
      onnotice: () => undefined,
    });
    const db = drizzle(conn, { schema });

    const adminActor: ServiceActor = { userId: "user-admin", role: "admin" };
    const ownerActor: ServiceActor = { userId: "user-owner", role: "user" };
    const owner2Actor: ServiceActor = { userId: "user-owner-2", role: "user" };
    const collabActor: ServiceActor = { userId: "user-collab", role: "user" };
    const regularActor: ServiceActor = { userId: "user-regular", role: "user" };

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
          name: "Owner One",
          email: "owner1@example.com",
          role: "user",
        },
        {
          id: owner2Actor.userId,
          name: "Owner Two",
          email: "owner2@example.com",
          role: "user",
        },
        {
          id: collabActor.userId,
          name: "Collaborator User",
          email: "collab@example.com",
          role: "user",
        },
        {
          id: regularActor.userId,
          name: "Regular User",
          email: "regular@example.com",
          role: "user",
        },
      ]);
    }

    async function seedSkill(options?: {
      slug?: string;
      status?: "active" | "archived";
      ownerIds?: string[];
      collaboratorIds?: string[];
    }) {
      const slug = options?.slug ?? "demo-skill";
      const status = options?.status ?? "active";
      const ownerIds = options?.ownerIds ?? [ownerActor.userId];
      const collaboratorIds = options?.collaboratorIds ?? [collabActor.userId];

      const [skill] = await db
        .insert(schema.skills)
        .values({
          slug,
          displayName: `Skill ${slug}`,
          description: "Test skill",
          status,
          createdBy: ownerIds[0] ?? adminActor.userId,
        })
        .returning();

      if (!skill) {
        throw new Error("Failed to seed skill");
      }

      const memberRows = [
        ...ownerIds.map((userId) => ({
          skillId: skill.id,
          userId,
          role: "owner" as const,
        })),
        ...collaboratorIds.map((userId) => ({
          skillId: skill.id,
          userId,
          role: "collaborator" as const,
        })),
      ];

      if (memberRows.length > 0) {
        await db.insert(schema.skillMembers).values(memberRows);
      }

      return skill;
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
      await conn.end();
    });

    describe("pat-service", () => {
      it("creates PAT with skbox_pat_ prefix, stores only SHA-256 hash, omits raw token from DB and audit logs", async () => {
        const now = new Date("2026-12-10T00:00:00.000Z");
        const { token, record } = await createPat(db, regularActor, {
          name: "  CI Reader  ",
          expiresInDays: 30,
          now,
        });

        expect(token.startsWith(PAT_PREFIX)).toBe(true);
        expect(record.name).toBe("CI Reader");
        expect(record.tokenPrefix).toBe(token.slice(0, 16));
        expect(record.expiresAt?.toISOString()).toBe(
          "2027-01-09T00:00:00.000Z",
        );
        expect("tokenHash" in record).toBe(false);

        const [dbRow] = await db
          .select()
          .from(schema.personalAccessTokens)
          .where(eq(schema.personalAccessTokens.id, record.id));
        expect(dbRow).toBeDefined();
        expect(dbRow?.tokenHash).toBe(hashPatToken(token));
        expect(JSON.stringify(dbRow)).not.toContain(token);

        const mine = await listMine(db, regularActor);
        expect(mine).toHaveLength(1);
        expect(mine[0]?.id).toBe(record.id);
        expect("tokenHash" in (mine[0] ?? {})).toBe(false);

        const logs = await listAll(db, adminActor, { action: "pat.create" });
        expect(logs.total).toBe(1);
        expect(logs.items[0]?.targetId).toBe(record.id);
        expect(JSON.stringify(logs.items[0])).not.toContain(token);
        expect(JSON.stringify(logs.items[0])).not.toContain(
          dbRow?.tokenHash ?? "",
        );
      });

      it("supports default 90-day, 365-day, and never-expiring PATs and validates inputs", async () => {
        const now = new Date("2026-12-10T00:00:00.000Z");

        const defaultPat = await createPat(db, regularActor, {
          name: "Default TTL",
          now,
        });
        expect(defaultPat.record.expiresAt?.getTime()).toBe(
          now.getTime() + 90 * 24 * 60 * 60 * 1000,
        );

        const neverPat = await createPat(db, regularActor, {
          name: "Never Expires",
          expiresInDays: null,
          now,
        });
        expect(neverPat.record.expiresAt).toBeNull();

        await expect(
          createPat(db, regularActor, { name: "   " }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST", field: "name" });

        await expect(
          createPat(db, regularActor, {
            name: "Bad TTL",
            expiresInDays: 7 as unknown as 30,
          }),
        ).rejects.toMatchObject({
          code: "BAD_REQUEST",
          field: "expiresInDays",
        });
      });

      it("verifies valid PATs, throttles last_used_at by 5 minutes, and rejects invalid/expired/revoked PATs", async () => {
        const createdAt = new Date("2026-12-10T00:00:00.000Z");
        const { token, record } = await createPat(db, regularActor, {
          name: "Verify Test",
          expiresInDays: 30,
          now: createdAt,
        });

        expect(
          await verifyPat(db, "invalid_prefix_token", createdAt),
        ).toBeNull();
        expect(
          await verifyPat(db, `${PAT_PREFIX}unknown_token_value`, createdAt),
        ).toBeNull();

        const t1 = new Date("2026-12-10T01:00:00.000Z");
        const v1 = await verifyPat(db, token, t1);
        expect(v1).toEqual({ tokenId: record.id, userId: regularActor.userId });

        const getLastUsed = async () => {
          const [row] = await db
            .select({ lastUsedAt: schema.personalAccessTokens.lastUsedAt })
            .from(schema.personalAccessTokens)
            .where(eq(schema.personalAccessTokens.id, record.id));
          return row?.lastUsedAt;
        };
        expect((await getLastUsed())?.toISOString()).toBe(t1.toISOString());

        // Within 5 minutes (2m and exactly 5m): must NOT update last_used_at
        const t2 = new Date(t1.getTime() + 2 * 60 * 1000);
        expect(await verifyPat(db, token, t2)).toEqual(v1);
        expect((await getLastUsed())?.toISOString()).toBe(t1.toISOString());

        const tExact5m = new Date(t1.getTime() + 5 * 60 * 1000);
        expect(await verifyPat(db, token, tExact5m)).toEqual(v1);
        expect((await getLastUsed())?.toISOString()).toBe(t1.toISOString());

        // Beyond 5 minutes (5m + 1ms): MUST update last_used_at
        const t3 = new Date(t1.getTime() + 5 * 60 * 1000 + 1);
        expect(await verifyPat(db, token, t3)).toEqual(v1);
        expect((await getLastUsed())?.toISOString()).toBe(t3.toISOString());

        // At exact expiry or after expiry: must reject
        expect(await verifyPat(db, token, record.expiresAt!)).toBeNull();
        expect(
          await verifyPat(
            db,
            token,
            new Date(record.expiresAt!.getTime() + 1000),
          ),
        ).toBeNull();

        // Revoke and verify rejection
        await revokePat(db, regularActor, record.id, t3);
        expect(await verifyPat(db, token, t3)).toBeNull();
      });

      it("enforces PAT revocation ownership and admin revocation with audit logs", async () => {
        const { token: userToken, record: userPat } = await createPat(
          db,
          regularActor,
          { name: "Regular PAT" },
        );

        // Another non-admin user cannot revoke someone else's PAT
        await expect(
          revokePat(db, ownerActor, userPat.id),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        // Non-admin cannot call adminRevokePat
        await expect(
          adminRevokePat(db, ownerActor, userPat.id),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        // Still valid after rejected attempts
        expect(await verifyPat(db, userToken)).toEqual({
          tokenId: userPat.id,
          userId: regularActor.userId,
        });

        // Admin can revoke any user's PAT
        const revoked = await adminRevokePat(db, adminActor, userPat.id);
        expect(revoked.revokedAt).not.toBeNull();
        expect(revoked.revokedBy).toBe(adminActor.userId);
        expect(await verifyPat(db, userToken)).toBeNull();

        // Re-revoking is idempotent and does not write a duplicate audit entry
        const revokedAgain = await adminRevokePat(db, adminActor, userPat.id);
        expect(revokedAgain.revokedAt?.toISOString()).toBe(
          revoked.revokedAt?.toISOString(),
        );

        const adminRevokeLogs = await listAll(db, adminActor, {
          action: "pat.admin_revoke",
        });
        expect(adminRevokeLogs.total).toBe(1);
        expect(adminRevokeLogs.items[0]?.beforeState).toMatchObject({
          userId: regularActor.userId,
          revokedAt: null,
        });
        expect(adminRevokeLogs.items[0]?.afterState).toMatchObject({
          userId: regularActor.userId,
          revokedBy: adminActor.userId,
        });

        // Self-revocation writes pat.revoke audit log
        const { record: ownPat } = await createPat(db, ownerActor, {
          name: "Owner PAT",
        });
        await revokePat(db, ownerActor, ownPat.id);
        const selfRevokeLogs = await listAll(db, adminActor, {
          action: "pat.revoke",
        });
        expect(selfRevokeLogs.total).toBe(1);
        expect(selfRevokeLogs.items[0]?.targetId).toBe(ownPat.id);
      });
    });

    describe("tag-service", () => {
      it("normalizes, deduplicates, enforces 10-tag limit, checks permissions, and leaves skill_versions untouched", async () => {
        const skill = await seedSkill();
        const [version] = await db
          .insert(schema.skillVersions)
          .values({
            skillId: skill.id,
            version: "1.0.0",
            status: "published",
            packageHash: `sha256:${"a".repeat(64)}`,
            frontmatter: { name: skill.slug, description: "Initial" },
            publishedBy: ownerActor.userId,
            publishedAt: new Date(),
          })
          .returning();

        // Ordinary user rejected
        await expect(
          setSkillTags(db, regularActor, {
            skillId: skill.id,
            tagNames: ["ai"],
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        // Collaborator allowed; normalizes and deduplicates
        const afterCollab = await setSkillTags(db, collabActor, {
          skillId: skill.id,
          tagNames: ["  AI ", "ai", "DevOps", "  devops  "],
        });
        expect(afterCollab.map((t) => t.name)).toEqual(["ai", "devops"]);

        // Owner allowed; 10 unique tags allowed (even with duplicates in input)
        const tenTagsWithDupes = [
          "t1",
          "t2",
          "t3",
          "t4",
          "t5",
          "t6",
          "t7",
          "t8",
          "t9",
          "t10",
          "T1",
        ];
        const afterOwner = await setSkillTags(db, ownerActor, {
          skillId: skill.id,
          tagNames: tenTagsWithDupes,
        });
        expect(afterOwner).toHaveLength(10);

        // > 10 unique tags rejected
        await expect(
          setSkillTags(db, ownerActor, {
            skillId: skill.id,
            tagNames: [
              "t1",
              "t2",
              "t3",
              "t4",
              "t5",
              "t6",
              "t7",
              "t8",
              "t9",
              "t10",
              "t11",
            ],
          }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST", field: "tagNames" });

        // Admin allowed
        const afterAdmin = await setSkillTags(db, adminActor, {
          skillId: skill.id,
          tagNames: ["agent", "registry"],
        });
        expect(afterAdmin.map((t) => t.name)).toEqual(["agent", "registry"]);

        // Published version and package_hash are completely unchanged
        const [versionAfter] = await db
          .select()
          .from(schema.skillVersions)
          .where(eq(schema.skillVersions.id, version!.id));
        expect(versionAfter?.packageHash).toBe(version?.packageHash);
        expect(versionAfter?.version).toBe("1.0.0");

        // Audit logs captured before/after tag lists
        const skillLogs = await listBySkill(db, { skillId: skill.id });
        expect(skillLogs.total).toBe(3);
        expect(skillLogs.items[0]?.action).toBe("skill.tags.update");
        expect(skillLogs.items[0]?.afterState).toEqual({
          tags: ["agent", "registry"],
        });
        expect(skillLogs.items[0]?.beforeState).toEqual({
          tags: ["t1", "t10", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9"],
        });
      });

      it("supports listAllTags with usage counts and query, and admin rename/merge/delete with non-admin rejection", async () => {
        const skillA = await seedSkill({ slug: "skill-a" });
        const skillB = await seedSkill({ slug: "skill-b" });

        const tagsA = await setSkillTags(db, ownerActor, {
          skillId: skillA.id,
          tagNames: ["llm", "ai-agent"],
        });
        await setSkillTags(db, ownerActor, {
          skillId: skillB.id,
          tagNames: ["llm", "ops"],
        });

        const all = await listAllTags(db);
        expect(all.find((t) => t.name === "llm")?.skillCount).toBe(2);
        expect(all.find((t) => t.name === "ai-agent")?.skillCount).toBe(1);

        const filtered = await listAllTags(db, { query: "AI-" });
        expect(filtered.map((t) => t.name)).toEqual(["ai-agent"]);

        const llmTag = tagsA.find((t) => t.name === "llm")!;
        const aiAgentTag = tagsA.find((t) => t.name === "ai-agent")!;
        const opsTag = all.find((t) => t.name === "ops")!;

        // Non-admins rejected on all admin tag operations
        await expect(
          adminRenameTag(db, ownerActor, {
            tagId: llmTag.id,
            newName: "models",
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          adminMergeTags(db, ownerActor, {
            sourceTagId: aiAgentTag.id,
            targetTagId: llmTag.id,
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
        await expect(
          adminDeleteTag(db, collabActor, { tagId: opsTag.id }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        // Admin rename conflict rejected
        await expect(
          adminRenameTag(db, adminActor, { tagId: llmTag.id, newName: "OPS" }),
        ).rejects.toMatchObject({ code: "CONFLICT", field: "newName" });

        // Admin rename succeeds
        const renamed = await adminRenameTag(db, adminActor, {
          tagId: llmTag.id,
          newName: "  LLM-Core ",
        });
        expect(renamed.name).toBe("llm-core");

        // Admin merge moves ai-agent -> llm-core (skillA already has llm-core, ON CONFLICT DO NOTHING)
        const merged = await adminMergeTags(db, adminActor, {
          sourceTagId: aiAgentTag.id,
          targetTagId: llmTag.id,
        });
        expect(merged.targetTag.name).toBe("llm-core");
        expect(merged.mergedSkillCount).toBe(1);

        // Also merge ops -> llm-core to verify non-overlapping skill_tags transfer
        const skillC = await seedSkill({ slug: "skill-c" });
        await setSkillTags(db, ownerActor, {
          skillId: skillC.id,
          tagNames: ["ops"],
        });
        await adminMergeTags(db, adminActor, {
          sourceTagId: opsTag.id,
          targetTagId: llmTag.id,
        });

        const afterMerge = await listAllTags(db);
        expect(afterMerge.map((t) => t.name)).toEqual(["llm-core"]);
        expect(afterMerge[0]?.skillCount).toBe(3);

        // Admin delete cascades skill_tags
        const deleted = await adminDeleteTag(db, adminActor, {
          tagId: llmTag.id,
        });
        expect(deleted.deletedTagId).toBe(llmTag.id);
        expect(await listAllTags(db)).toEqual([]);

        const remainingSkillTags = await db.select().from(schema.skillTags);
        expect(remainingSkillTags).toHaveLength(0);

        // Audit logs exist for rename, merge, delete
        const tagAudits = await listAll(db, adminActor, { targetType: "tag" });
        const actions = tagAudits.items.map((item) => item.action);
        expect(actions).toContain("tag.rename");
        expect(actions).toContain("tag.merge");
        expect(actions).toContain("tag.delete");
      });
    });

    describe("member-service", () => {
      it("allows Owner and Admin to upsert/remove members, rejects Collaborator and regular User, and protects last Owner", async () => {
        const skill = await seedSkill({
          ownerIds: [ownerActor.userId],
          collaboratorIds: [collabActor.userId],
        });

        expect(await getSkillMemberRole(db, skill.id, ownerActor.userId)).toBe(
          "owner",
        );
        expect(await getSkillMemberRole(db, skill.id, collabActor.userId)).toBe(
          "collaborator",
        );
        expect(
          await getSkillMemberRole(db, skill.id, regularActor.userId),
        ).toBeNull();

        // Collaborator and ordinary user cannot upsert or remove members
        await expect(
          upsertSkillMember(db, collabActor, {
            skillId: skill.id,
            targetUserId: regularActor.userId,
            role: "collaborator",
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        await expect(
          upsertSkillMember(db, regularActor, {
            skillId: skill.id,
            targetUserId: regularActor.userId,
            role: "owner",
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        await expect(
          removeSkillMember(db, collabActor, {
            skillId: skill.id,
            targetUserId: collabActor.userId,
          }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });

        // Cannot demote or remove the last owner of an active skill
        await expect(
          upsertSkillMember(db, ownerActor, {
            skillId: skill.id,
            targetUserId: ownerActor.userId,
            role: "collaborator",
          }),
        ).rejects.toMatchObject({ code: "CONFLICT" });

        await expect(
          removeSkillMember(db, adminActor, {
            skillId: skill.id,
            targetUserId: ownerActor.userId,
          }),
        ).rejects.toMatchObject({ code: "CONFLICT" });

        // Owner adds second owner
        await upsertSkillMember(db, ownerActor, {
          skillId: skill.id,
          targetUserId: owner2Actor.userId,
          role: "owner",
        });

        // Now demoting first owner succeeds
        await upsertSkillMember(db, adminActor, {
          skillId: skill.id,
          targetUserId: ownerActor.userId,
          role: "collaborator",
        });
        expect(await getSkillMemberRole(db, skill.id, ownerActor.userId)).toBe(
          "collaborator",
        );

        // Removing a collaborator succeeds
        await removeSkillMember(db, owner2Actor, {
          skillId: skill.id,
          targetUserId: collabActor.userId,
        });

        const members = await listSkillMembers(db, skill.id);
        expect(members).toEqual([
          {
            userId: owner2Actor.userId,
            name: "Owner Two",
            email: "owner2@example.com",
            role: "owner",
          },
          {
            userId: ownerActor.userId,
            name: "Owner One",
            email: "owner1@example.com",
            role: "collaborator",
          },
        ]);

        // Audit logs recorded for upsert and remove
        const logs = await listBySkill(db, { skillId: skill.id });
        expect(logs.total).toBe(3);
        expect(logs.items[0]).toMatchObject({
          action: "skill.member.remove",
          actorId: owner2Actor.userId,
          actorEmail: "owner2@example.com",
          beforeState: { userId: collabActor.userId, role: "collaborator" },
          afterState: null,
        });
      });

      it("prevents concurrent removals from leaving an active skill with zero owners", async () => {
        const skill = await seedSkill({
          slug: "race-skill",
          ownerIds: [ownerActor.userId, owner2Actor.userId],
          collaboratorIds: [],
        });

        const results = await Promise.allSettled([
          removeSkillMember(db, adminActor, {
            skillId: skill.id,
            targetUserId: ownerActor.userId,
          }),
          removeSkillMember(db, adminActor, {
            skillId: skill.id,
            targetUserId: owner2Actor.userId,
          }),
        ]);

        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter(
          (r): r is PromiseRejectedResult => r.status === "rejected",
        );

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(rejected[0]?.reason).toBeInstanceOf(SkillboxError);
        expect(rejected[0]?.reason).toMatchObject({ code: "CONFLICT" });

        const remaining = await listSkillMembers(db, skill.id);
        expect(remaining.filter((m) => m.role === "owner")).toHaveLength(1);
      });

      it("allows removing the last owner on an archived skill", async () => {
        const archivedSkill = await seedSkill({
          slug: "archived-skill",
          status: "archived",
          ownerIds: [ownerActor.userId],
          collaboratorIds: [],
        });

        await removeSkillMember(db, adminActor, {
          skillId: archivedSkill.id,
          targetUserId: ownerActor.userId,
        });

        expect(await listSkillMembers(db, archivedSkill.id)).toEqual([]);
      });
    });

    describe("audit-service", () => {
      it("enforces admin-only listAll, supports filters/pagination, and composes inside transactions", async () => {
        const skill = await seedSkill();

        await recordAudit(db, {
          actorId: ownerActor.userId,
          action: "skill.create",
          targetType: "skill",
          targetId: skill.id,
          afterState: { slug: skill.slug },
        });

        await expect(listAll(db, regularActor)).rejects.toMatchObject({
          code: "FORBIDDEN",
        });

        const page1 = await listAll(db, adminActor, {
          actorId: ownerActor.userId,
          targetType: "skill",
          page: 1,
          limit: 1,
        });
        expect(page1.total).toBe(1);
        expect(page1.items[0]).toMatchObject({
          action: "skill.create",
          actorName: "Owner One",
          actorEmail: "owner1@example.com",
        });

        // Composes inside an outer transaction: rollback leaves no rows
        await expect(
          db.transaction(async (tx) => {
            await setSkillTags(tx, ownerActor, {
              skillId: skill.id,
              tagNames: ["rollback-tag"],
            });
            throw new Error("force rollback");
          }),
        ).rejects.toThrow("force rollback");

        expect(await listAllTags(db)).toEqual([]);
        expect((await listBySkill(db, { skillId: skill.id })).total).toBe(1);
      });
    });

    describe("performance benchmark", () => {
      it("verifies PAT lookup p95 latency < 25ms across 1,000 seeded PAT rows", async () => {
        const totalRows = 1000;
        const sampleTokens: string[] = [];
        const rowsToInsert: Array<
          typeof schema.personalAccessTokens.$inferInsert
        > = [];

        for (let i = 0; i < totalRows; i++) {
          const raw = `${PAT_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
          if (i % 20 === 0) {
            sampleTokens.push(raw);
          }
          rowsToInsert.push({
            userId: regularActor.userId,
            name: `Seed PAT ${i}`,
            tokenPrefix: raw.slice(0, 16),
            tokenHash: hashPatToken(raw),
            expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
          });
        }

        await db.insert(schema.personalAccessTokens).values(rowsToInsert);
        expect(sampleTokens).toHaveLength(50);

        // Warm up one lookup
        await verifyPat(db, sampleTokens[0]!);

        const latenciesMs: number[] = [];
        for (const token of sampleTokens) {
          const start = performance.now();
          const verified = await verifyPat(db, token);
          const elapsed = performance.now() - start;
          expect(verified).not.toBeNull();
          latenciesMs.push(elapsed);
        }

        const sorted = [...latenciesMs].sort((a, b) => a - b);
        const p50 = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
        const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
        const max = sorted[sorted.length - 1] ?? 0;

        console.info(
          `[perf] verifyPat over 1,000 PATs (50 lookups): p50=${p50.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${max.toFixed(2)}ms`,
        );

        expect(p95).toBeLessThan(25);
      });
    });
  },
);
