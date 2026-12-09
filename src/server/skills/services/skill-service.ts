import {
  and,
  asc,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import {
  blobs,
  skillChannels,
  skillMembers,
  skills,
  skillTags,
  skillVersionFiles,
  skillVersions,
  tags,
  user,
} from "~/server/db/schema";
import {
  buildZipFromFiles,
  compareSemver,
  compareUtf8ByteOrder,
  computePackageHash,
  diffPackages,
  extractZipToPackageFiles,
  PackageValidationError,
  parseFileMode,
  parsePackageHash,
  parseRelativePosixPath,
  parseSemver,
  parseSha256Hex,
  parseSlug,
  validateSkillPackage,
  type DiffFileInput,
  type FileMode,
  type PackageDiff,
  type PackageFileInput,
  type PackageHash,
  type PackageLimits,
  type ReadPrincipal,
  type RelativePosixPath,
  type Semver,
  type Sha256Hex,
  type SkillFrontmatter,
  type Slug,
  type ValidatedPackageFile,
  type ValidatedSkillPackage,
  type WriteActor,
} from "../core";
import { blobObjectKey, type BlobStore } from "../storage/types";
import { recordAudit } from "./audit-service";
import {
  badRequest,
  conflict,
  forbidden,
  isPgErrorCode,
  isUuid,
  notFound,
  type DbClient,
  type SkillMemberRole,
} from "./errors";
import {
  getSkillMemberRole,
  listSkillMembers,
  type SkillMemberDetail,
} from "./member-service";

export type SkillRow = typeof skills.$inferSelect;
export type SkillVersionRow = typeof skillVersions.$inferSelect;
export type SkillChannelRow = typeof skillChannels.$inferSelect;

const MAX_DISPLAY_NAME_LENGTH = 120;
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const BLOB_IO_CONCURRENCY = 16;
const UTF8_ENCODER = new TextEncoder();

export interface PackageFileMetadata {
  readonly path: RelativePosixPath;
  readonly mode: FileMode;
  readonly sizeBytes: number;
  readonly sha256: Sha256Hex;
}

export interface DraftFileWithContent extends PackageFileMetadata {
  readonly content: Uint8Array;
}

export interface CreateSkillInput {
  readonly slug: string;
  readonly displayName: string;
  readonly files?: readonly PackageFileInput[];
  readonly zipBytes?: Uint8Array;
  readonly limits?: PackageLimits;
}

export interface CreateSkillResult {
  readonly skill: SkillRow;
  readonly draft: SkillVersionRow;
  readonly files: readonly PackageFileMetadata[];
}

export interface SaveDraftFilesInput {
  readonly slug: string;
  readonly files: readonly PackageFileInput[];
  readonly version?: string | null;
  readonly changelog?: string;
  readonly versionId?: string;
  readonly limits?: PackageLimits;
}

export interface ImportDraftZipInput {
  readonly slug: string;
  readonly zipBytes: Uint8Array;
  readonly version?: string | null;
  readonly changelog?: string;
  readonly versionId?: string;
  readonly limits?: PackageLimits;
}

export interface SaveDraftResult {
  readonly skill: SkillRow;
  readonly draft: SkillVersionRow;
  readonly files: readonly PackageFileMetadata[];
  readonly created: boolean;
  readonly takenOverFrom: string | null;
}

export interface PublishDraftInput {
  readonly slug: string;
  readonly version: string;
  readonly changelog?: string;
  readonly versionId?: string;
}

export interface RollbackLatestResult {
  readonly skillId: string;
  readonly slug: Slug;
  readonly channel: "latest";
  readonly versionId: string;
  readonly version: Semver;
  readonly packageHash: PackageHash;
}

export interface ListSkillsInput {
  readonly q?: string;
  readonly tag?: string;
  readonly owner?: string;
  readonly includeArchived?: boolean;
  readonly publishedOnly?: boolean;
  readonly page?: number;
  readonly limit?: number;
}

export interface SkillOwnerSummary {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}

export interface SkillListItem {
  readonly id: string;
  readonly slug: Slug;
  readonly displayName: string;
  readonly description: string;
  readonly status: "active" | "archived";
  readonly latestVersion: Semver | null;
  readonly latestPackageHash: PackageHash | null;
  readonly latestPublishedAt: Date | null;
  readonly tags: readonly string[];
  readonly owners: readonly SkillOwnerSummary[];
  readonly hasDraft: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly archivedAt: Date | null;
}

export interface PaginatedSkills {
  readonly items: readonly SkillListItem[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
}

export interface PublishedVersionSummary {
  readonly id: string;
  readonly version: Semver;
  readonly status: "published" | "deprecated";
  readonly changelog: string;
  readonly packageHash: PackageHash;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly publishedBy: string;
  readonly publishedAt: Date;
  readonly deprecatedBy: string | null;
  readonly deprecatedAt: Date | null;
}

export interface DraftSummary {
  readonly id: string;
  readonly version: Semver | null;
  readonly changelog: string;
  readonly draftOwnerId: string;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly frontmatter: Record<string, unknown>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface SkillDetail {
  readonly id: string;
  readonly slug: Slug;
  readonly displayName: string;
  readonly description: string;
  readonly status: "active" | "archived";
  readonly createdBy: string;
  readonly archivedAt: Date | null;
  readonly archivedBy: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly tags: readonly string[];
  readonly channels: {
    readonly latest: Semver | null;
  };
  readonly versions: readonly PublishedVersionSummary[];
  readonly members: readonly SkillMemberDetail[];
  readonly draft: DraftSummary | null;
}

export interface DraftForEdit {
  readonly skill: {
    readonly id: string;
    readonly slug: Slug;
    readonly displayName: string;
    readonly status: "active" | "archived";
  };
  readonly draft: DraftSummary;
  readonly files: readonly DraftFileWithContent[];
}

export interface PublishedVersionManifest {
  readonly slug: Slug;
  readonly skillStatus: "active" | "archived";
  readonly version: Semver;
  readonly status: "published" | "deprecated";
  readonly packageHash: PackageHash;
  readonly frontmatter: Record<string, unknown>;
  readonly changelog: string;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly publishedAt: Date;
  readonly publishedBy: string;
  readonly deprecatedAt: Date | null;
  readonly deprecatedBy: string | null;
  readonly isLatestRef: boolean;
  readonly files: readonly PackageFileMetadata[];
}

export interface PublishedVersionFileResult {
  readonly path: RelativePosixPath;
  readonly bytes: Uint8Array;
  readonly sha256: Sha256Hex;
  readonly mode: FileMode;
  readonly sizeBytes: number;
  readonly resolvedVersion: Semver;
  readonly isLatestRef: boolean;
  readonly versionStatus: "published" | "deprecated";
  readonly skillStatus: "active" | "archived";
}

export interface ExportedVersionZip {
  readonly zipBytes: Uint8Array;
  readonly packageHash: PackageHash;
  readonly resolvedVersion: Semver;
  readonly isLatestRef: boolean;
  readonly versionStatus: "published" | "deprecated";
  readonly skillStatus: "active" | "archived";
}

export interface DiffRefSummary {
  readonly ref: string;
  readonly versionId: string;
  readonly resolvedVersion: Semver | null;
  readonly status: "draft" | "published" | "deprecated";
}

export interface SkillVersionDiffResult {
  readonly slug: Slug;
  readonly from: DiffRefSummary;
  readonly to: DiffRefSummary;
  readonly diff: PackageDiff;
}

interface PreparedBlobRow {
  readonly sha256: Sha256Hex;
  readonly sizeBytes: number;
  readonly objectKey: string;
}

interface PreparedPackageUpload {
  readonly validated: ValidatedSkillPackage;
  readonly blobRows: readonly PreparedBlobRow[];
}

function wrapValidation<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof PackageValidationError) {
      throw badRequest(error.message, error.field);
    }
    throw error;
  }
}

async function wrapValidationAsync<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof PackageValidationError) {
      throw badRequest(error.message, error.field);
    }
    throw error;
  }
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      const item = items[current];
      if (item !== undefined) {
        results[current] = await worker(item);
      }
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

function parseDisplayName(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_DISPLAY_NAME_LENGTH) {
    throw badRequest(
      `Display name must be between 1 and ${MAX_DISPLAY_NAME_LENGTH} characters`,
      "displayName",
    );
  }
  return trimmed;
}

function parsePagination(
  page = DEFAULT_PAGE,
  limit = DEFAULT_LIMIT,
): { readonly page: number; readonly limit: number; readonly offset: number } {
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

function escapeLikePattern(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
}

function buildDefaultSkillFiles(
  slug: Slug,
  displayName: string,
): PackageFileInput[] {
  const content = [
    "---",
    `name: ${slug}`,
    `description: ${JSON.stringify(displayName)}`,
    "---",
    "",
    `# ${displayName}`,
    "",
    "Describe how to use this skill.",
    "",
  ].join("\n");

  return [
    {
      path: "SKILL.md",
      mode: "0644",
      content: UTF8_ENCODER.encode(content),
    },
  ];
}

function toFileMetadata(
  files: readonly ValidatedPackageFile[],
): PackageFileMetadata[] {
  return files.map((file) => ({
    path: file.path,
    mode: file.mode,
    sizeBytes: file.sizeBytes,
    sha256: file.sha256,
  }));
}

function frontmatterToJson(
  frontmatter: SkillFrontmatter,
): Record<string, unknown> {
  return { ...frontmatter };
}

function extractFrontmatterDescription(
  frontmatter: Record<string, unknown>,
): string {
  const description = frontmatter.description;
  if (typeof description !== "string" || description.trim().length === 0) {
    throw badRequest(
      "Draft SKILL.md frontmatter is missing a valid description",
      "frontmatter.description",
    );
  }
  return description;
}

function isReadPrincipal(
  actor: WriteActor | ReadPrincipal,
): actor is ReadPrincipal {
  return "kind" in actor;
}

async function resolveActorRoleForSkill(
  db: DbClient,
  skillId: string,
  actor: WriteActor,
): Promise<"admin" | SkillMemberRole | null> {
  if (actor.role === "admin") {
    return "admin";
  }
  return getSkillMemberRole(db, skillId, actor.userId);
}

async function canPrincipalAccessDraft(
  db: DbClient,
  skillId: string,
  principal: WriteActor | ReadPrincipal,
): Promise<boolean> {
  if (isReadPrincipal(principal)) {
    if (principal.kind !== "user") {
      return false;
    }
    if (principal.role === "admin") {
      return true;
    }
    const role = await getSkillMemberRole(db, skillId, principal.userId);
    return role === "owner" || role === "collaborator";
  }

  if (principal.role === "admin") {
    return true;
  }
  const role = await getSkillMemberRole(db, skillId, principal.userId);
  return role === "owner" || role === "collaborator";
}

function requireOwnerOrAdmin(
  effectiveRole: "admin" | SkillMemberRole | null,
  message: string,
): void {
  if (effectiveRole !== "admin" && effectiveRole !== "owner") {
    throw forbidden(message);
  }
}

function requireMemberOrAdmin(
  effectiveRole: "admin" | SkillMemberRole | null,
  message: string,
): void {
  if (
    effectiveRole !== "admin" &&
    effectiveRole !== "owner" &&
    effectiveRole !== "collaborator"
  ) {
    throw forbidden(message);
  }
}

async function assertTargetVersionMutable(
  tx: DbClient,
  skillId: string,
  versionId: string | undefined,
): Promise<void> {
  if (versionId === undefined) return;
  if (!isUuid(versionId)) {
    throw notFound("Skill version not found", "versionId");
  }

  const [target] = await tx
    .select({ id: skillVersions.id, status: skillVersions.status })
    .from(skillVersions)
    .where(
      and(eq(skillVersions.id, versionId), eq(skillVersions.skillId, skillId)),
    )
    .limit(1);

  if (!target) {
    throw notFound("Skill version not found", "versionId");
  }

  if (target.status !== "draft") {
    throw conflict(
      "Published and deprecated versions are immutable",
      "versionId",
    );
  }
}

/**
 * Validates the package, checks which blobs already exist in DB, and uploads
 * missing objects concurrently before any DB write transaction begins.
 */
async function prepareAndUploadPackage(
  db: DbClient,
  blobStore: BlobStore,
  args: {
    readonly expectedSlug: Slug;
    readonly files: readonly PackageFileInput[];
    readonly limits?: PackageLimits;
  },
): Promise<PreparedPackageUpload> {
  const validated = wrapValidation(() => validateSkillPackage(args));

  const uniqueBlobs = new Map<
    Sha256Hex,
    {
      readonly sha256: Sha256Hex;
      readonly sizeBytes: number;
      readonly content: Uint8Array;
    }
  >();

  for (const file of validated.files) {
    if (!uniqueBlobs.has(file.sha256)) {
      uniqueBlobs.set(file.sha256, {
        sha256: file.sha256,
        sizeBytes: file.sizeBytes,
        content: file.content,
      });
    }
  }

  const allShas = Array.from(uniqueBlobs.keys());
  const existingRows =
    allShas.length > 0
      ? await db
          .select({ sha256: blobs.sha256 })
          .from(blobs)
          .where(inArray(blobs.sha256, allShas))
      : [];

  const existingSet = new Set(existingRows.map((row) => row.sha256));
  const missingBlobs = Array.from(uniqueBlobs.values()).filter(
    (blob) => !existingSet.has(blob.sha256),
  );

  await runWithConcurrency(missingBlobs, BLOB_IO_CONCURRENCY, async (blob) => {
    await blobStore.put(blob.sha256, blob.content);
  });

  const blobRows: PreparedBlobRow[] = Array.from(uniqueBlobs.values()).map(
    (blob) => ({
      sha256: blob.sha256,
      sizeBytes: blob.sizeBytes,
      objectKey: blobObjectKey(blob.sha256),
    }),
  );

  return { validated, blobRows };
}

async function replaceDraftFilesInTx(
  tx: DbClient,
  versionId: string,
  prepared: PreparedPackageUpload,
): Promise<void> {
  if (prepared.blobRows.length > 0) {
    await tx
      .insert(blobs)
      .values(
        prepared.blobRows.map((row) => ({
          sha256: row.sha256,
          sizeBytes: row.sizeBytes,
          objectKey: row.objectKey,
        })),
      )
      .onConflictDoNothing({ target: blobs.sha256 });
  }

  await tx
    .delete(skillVersionFiles)
    .where(eq(skillVersionFiles.versionId, versionId));

  await tx.insert(skillVersionFiles).values(
    prepared.validated.files.map((file) => ({
      versionId,
      path: file.path,
      mode: file.mode,
      blobSha256: file.sha256,
      sizeBytes: file.sizeBytes,
    })),
  );
}

async function precheckDraftWriteAccess(
  db: DbClient,
  actor: WriteActor,
  slug: Slug,
  versionId: string | undefined,
): Promise<void> {
  const [skill] = await db
    .select({ id: skills.id, status: skills.status })
    .from(skills)
    .where(eq(skills.slug, slug))
    .limit(1);

  if (!skill) {
    throw notFound(`Skill "${slug}" not found`, "slug");
  }

  if (skill.status === "archived") {
    throw badRequest("Cannot modify drafts of an archived skill", "slug");
  }

  const effectiveRole = await resolveActorRoleForSkill(db, skill.id, actor);
  requireMemberOrAdmin(
    effectiveRole,
    "Only skill owners, collaborators, or admins can modify drafts",
  );

  await assertTargetVersionMutable(db, skill.id, versionId);

  const [draft] = await db
    .select({
      id: skillVersions.id,
      draftOwnerId: skillVersions.draftOwnerId,
    })
    .from(skillVersions)
    .where(
      and(
        eq(skillVersions.skillId, skill.id),
        eq(skillVersions.status, "draft"),
      ),
    )
    .limit(1);

  if (
    draft &&
    effectiveRole === "collaborator" &&
    draft.draftOwnerId !== actor.userId
  ) {
    throw forbidden("Collaborators can only edit their own drafts");
  }
}

async function saveDraftPrepared(
  db: DbClient,
  actor: WriteActor,
  args: {
    readonly slug: Slug;
    readonly prepared: PreparedPackageUpload;
    readonly parsedVersion: Semver | null | undefined;
    readonly changelog: string | undefined;
    readonly versionId: string | undefined;
    readonly updateAction: "draft.update" | "draft.import_zip";
  },
): Promise<SaveDraftResult> {
  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select()
      .from(skills)
      .where(eq(skills.slug, args.slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${args.slug}" not found`, "slug");
    }

    if (skill.status === "archived") {
      throw badRequest("Cannot modify drafts of an archived skill", "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireMemberOrAdmin(
      effectiveRole,
      "Only skill owners, collaborators, or admins can modify drafts",
    );

    await assertTargetVersionMutable(tx, skill.id, args.versionId);

    const [existingDraft] = await tx
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          eq(skillVersions.status, "draft"),
        ),
      )
      .for("update");

    const now = new Date();
    const frontmatterJson = frontmatterToJson(
      args.prepared.validated.frontmatter,
    );

    if (!existingDraft) {
      let createdDraft: SkillVersionRow | undefined;
      try {
        [createdDraft] = await tx
          .insert(skillVersions)
          .values({
            skillId: skill.id,
            version: args.parsedVersion ?? null,
            status: "draft",
            changelog: args.changelog ?? "",
            packageHash: null,
            frontmatter: frontmatterJson,
            fileCount: args.prepared.validated.files.length,
            totalBytes: args.prepared.validated.totalBytes,
            draftOwnerId: actor.userId,
            createdAt: now,
            updatedAt: now,
          })
          .returning();
      } catch (error) {
        if (isPgErrorCode(error, "23505")) {
          throw conflict(
            "A version conflict occurred while creating the draft",
            "version",
          );
        }
        throw error;
      }

      if (!createdDraft) {
        throw new Error("Failed to create draft version");
      }

      await replaceDraftFilesInTx(tx, createdDraft.id, args.prepared);

      await recordAudit(tx, {
        actorId: actor.userId,
        action: "draft.create",
        targetType: "skill",
        targetId: skill.id,
        beforeState: null,
        afterState: {
          versionId: createdDraft.id,
          version: createdDraft.version,
          draftOwnerId: createdDraft.draftOwnerId,
          fileCount: createdDraft.fileCount,
          totalBytes: createdDraft.totalBytes,
        },
      });

      if (args.updateAction === "draft.import_zip") {
        await recordAudit(tx, {
          actorId: actor.userId,
          action: "draft.import_zip",
          targetType: "skill",
          targetId: skill.id,
          beforeState: null,
          afterState: {
            versionId: createdDraft.id,
            fileCount: createdDraft.fileCount,
            totalBytes: createdDraft.totalBytes,
          },
        });
      }

      return {
        skill,
        draft: createdDraft,
        files: toFileMetadata(args.prepared.validated.files),
        created: true,
        takenOverFrom: null,
      };
    }

    if (
      effectiveRole === "collaborator" &&
      existingDraft.draftOwnerId !== actor.userId
    ) {
      throw forbidden("Collaborators can only edit their own drafts");
    }

    const previousOwnerId = existingDraft.draftOwnerId;
    const takenOverFrom =
      previousOwnerId !== null && previousOwnerId !== actor.userId
        ? previousOwnerId
        : null;

    let updatedDraft: SkillVersionRow | undefined;
    try {
      [updatedDraft] = await tx
        .update(skillVersions)
        .set({
          ...(args.parsedVersion !== undefined
            ? { version: args.parsedVersion }
            : {}),
          ...(args.changelog !== undefined
            ? { changelog: args.changelog }
            : {}),
          frontmatter: frontmatterJson,
          fileCount: args.prepared.validated.files.length,
          totalBytes: args.prepared.validated.totalBytes,
          draftOwnerId: actor.userId,
          updatedAt: now,
        })
        .where(
          and(
            eq(skillVersions.id, existingDraft.id),
            eq(skillVersions.status, "draft"),
          ),
        )
        .returning();
    } catch (error) {
      if (isPgErrorCode(error, "23505")) {
        throw conflict(
          `Version "${args.parsedVersion}" already exists for this skill`,
          "version",
        );
      }
      throw error;
    }

    if (!updatedDraft) {
      throw conflict("Draft version is no longer editable");
    }

    await replaceDraftFilesInTx(tx, updatedDraft.id, args.prepared);

    if (takenOverFrom !== null) {
      await recordAudit(tx, {
        actorId: actor.userId,
        action: "draft.takeover",
        targetType: "skill",
        targetId: skill.id,
        beforeState: {
          versionId: existingDraft.id,
          draftOwnerId: takenOverFrom,
        },
        afterState: {
          versionId: updatedDraft.id,
          draftOwnerId: actor.userId,
        },
      });
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: args.updateAction,
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        versionId: existingDraft.id,
        version: existingDraft.version,
        fileCount: existingDraft.fileCount,
        totalBytes: existingDraft.totalBytes,
      },
      afterState: {
        versionId: updatedDraft.id,
        version: updatedDraft.version,
        fileCount: updatedDraft.fileCount,
        totalBytes: updatedDraft.totalBytes,
      },
    });

    return {
      skill,
      draft: updatedDraft,
      files: toFileMetadata(args.prepared.validated.files),
      created: false,
      takenOverFrom,
    };
  });
}

export async function createSkill(
  db: DbClient,
  blobStore: BlobStore,
  actor: WriteActor,
  input: CreateSkillInput,
): Promise<CreateSkillResult> {
  const slug = wrapValidation(() => parseSlug(input.slug));
  const displayName = parseDisplayName(input.displayName);

  if (input.files !== undefined && input.zipBytes !== undefined) {
    throw badRequest("Provide either files or zipBytes, not both", "files");
  }

  const [existing] = await db
    .select({ id: skills.id })
    .from(skills)
    .where(eq(skills.slug, slug))
    .limit(1);

  if (existing) {
    throw conflict(`Skill "${slug}" already exists`, "slug");
  }

  let initialFiles: readonly PackageFileInput[];
  if (input.zipBytes !== undefined) {
    initialFiles = await wrapValidationAsync(() =>
      extractZipToPackageFiles(input.zipBytes!, input.limits),
    );
  } else if (input.files !== undefined) {
    initialFiles = input.files;
  } else {
    initialFiles = buildDefaultSkillFiles(slug, displayName);
  }

  const prepared = await prepareAndUploadPackage(db, blobStore, {
    expectedSlug: slug,
    files: initialFiles,
    limits: input.limits,
  });

  return db.transaction(async (tx) => {
    const now = new Date();
    let skill: SkillRow | undefined;

    try {
      [skill] = await tx
        .insert(skills)
        .values({
          slug,
          displayName,
          description: "",
          status: "active",
          createdBy: actor.userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
    } catch (error) {
      if (isPgErrorCode(error, "23505")) {
        throw conflict(`Skill "${slug}" already exists`, "slug");
      }
      throw error;
    }

    if (!skill) {
      throw new Error("Failed to insert skill");
    }

    await tx.insert(skillMembers).values({
      skillId: skill.id,
      userId: actor.userId,
      role: "owner",
    });

    const [draft] = await tx
      .insert(skillVersions)
      .values({
        skillId: skill.id,
        version: null,
        status: "draft",
        changelog: "",
        packageHash: null,
        frontmatter: frontmatterToJson(prepared.validated.frontmatter),
        fileCount: prepared.validated.files.length,
        totalBytes: prepared.validated.totalBytes,
        draftOwnerId: actor.userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!draft) {
      throw new Error("Failed to create initial draft");
    }

    await replaceDraftFilesInTx(tx, draft.id, prepared);

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "skill.create",
      targetType: "skill",
      targetId: skill.id,
      beforeState: null,
      afterState: {
        id: skill.id,
        slug: skill.slug,
        displayName: skill.displayName,
        status: skill.status,
      },
    });

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "draft.create",
      targetType: "skill",
      targetId: skill.id,
      beforeState: null,
      afterState: {
        versionId: draft.id,
        draftOwnerId: actor.userId,
        fileCount: draft.fileCount,
        totalBytes: draft.totalBytes,
      },
    });

    return {
      skill,
      draft,
      files: toFileMetadata(prepared.validated.files),
    };
  });
}

export async function saveDraftFiles(
  db: DbClient,
  blobStore: BlobStore,
  actor: WriteActor,
  input: SaveDraftFilesInput,
): Promise<SaveDraftResult> {
  const slug = wrapValidation(() => parseSlug(input.slug));
  const parsedVersion =
    input.version === undefined
      ? undefined
      : input.version === null
        ? null
        : wrapValidation(() => parseSemver(input.version, "version"));

  await precheckDraftWriteAccess(db, actor, slug, input.versionId);

  const prepared = await prepareAndUploadPackage(db, blobStore, {
    expectedSlug: slug,
    files: input.files,
    limits: input.limits,
  });

  return saveDraftPrepared(db, actor, {
    slug,
    prepared,
    parsedVersion,
    changelog: input.changelog,
    versionId: input.versionId,
    updateAction: "draft.update",
  });
}

export async function importDraftZip(
  db: DbClient,
  blobStore: BlobStore,
  actor: WriteActor,
  input: ImportDraftZipInput,
): Promise<SaveDraftResult> {
  const slug = wrapValidation(() => parseSlug(input.slug));
  const parsedVersion =
    input.version === undefined
      ? undefined
      : input.version === null
        ? null
        : wrapValidation(() => parseSemver(input.version, "version"));

  await precheckDraftWriteAccess(db, actor, slug, input.versionId);

  const files = await wrapValidationAsync(() =>
    extractZipToPackageFiles(input.zipBytes, input.limits),
  );

  const prepared = await prepareAndUploadPackage(db, blobStore, {
    expectedSlug: slug,
    files,
    limits: input.limits,
  });

  return saveDraftPrepared(db, actor, {
    slug,
    prepared,
    parsedVersion,
    changelog: input.changelog,
    versionId: input.versionId,
    updateAction: "draft.import_zip",
  });
}

export async function takeoverDraft(
  db: DbClient,
  actor: WriteActor,
  input: { readonly slug: string },
): Promise<SkillVersionRow> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select({ id: skills.id, status: skills.status })
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    if (skill.status === "archived") {
      throw badRequest("Cannot take over a draft on an archived skill", "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireOwnerOrAdmin(
      effectiveRole,
      "Only skill owners or admins can take over a draft",
    );

    const [draft] = await tx
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          eq(skillVersions.status, "draft"),
        ),
      )
      .for("update");

    if (!draft) {
      throw notFound("No active draft found for this skill");
    }

    if (draft.draftOwnerId === actor.userId) {
      return draft;
    }

    const now = new Date();
    const [updated] = await tx
      .update(skillVersions)
      .set({
        draftOwnerId: actor.userId,
        updatedAt: now,
      })
      .where(
        and(eq(skillVersions.id, draft.id), eq(skillVersions.status, "draft")),
      )
      .returning();

    if (!updated) {
      throw conflict("Draft version is no longer active");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "draft.takeover",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        versionId: draft.id,
        draftOwnerId: draft.draftOwnerId,
      },
      afterState: {
        versionId: updated.id,
        draftOwnerId: updated.draftOwnerId,
      },
    });

    return updated;
  });
}

export async function discardDraft(
  db: DbClient,
  actor: WriteActor,
  input: { readonly slug: string; readonly versionId?: string },
): Promise<{ readonly deletedVersionId: string; readonly skillId: string }> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select({ id: skills.id })
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireMemberOrAdmin(
      effectiveRole,
      "Only skill owners, collaborators, or admins can discard drafts",
    );

    await assertTargetVersionMutable(tx, skill.id, input.versionId);

    const [draft] = await tx
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          eq(skillVersions.status, "draft"),
        ),
      )
      .for("update");

    if (!draft) {
      throw notFound("No active draft found for this skill");
    }

    if (
      effectiveRole === "collaborator" &&
      draft.draftOwnerId !== actor.userId
    ) {
      throw forbidden("Collaborators can only discard their own drafts");
    }

    await tx
      .delete(skillVersions)
      .where(
        and(eq(skillVersions.id, draft.id), eq(skillVersions.status, "draft")),
      );

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "draft.discard",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        versionId: draft.id,
        version: draft.version,
        draftOwnerId: draft.draftOwnerId,
        fileCount: draft.fileCount,
        totalBytes: draft.totalBytes,
      },
      afterState: null,
    });

    return {
      deletedVersionId: draft.id,
      skillId: skill.id,
    };
  });
}

export async function publishDraft(
  db: DbClient,
  blobStore: BlobStore,
  actor: WriteActor,
  input: PublishDraftInput,
): Promise<SkillVersionRow> {
  const slug = wrapValidation(() => parseSlug(input.slug));
  const version = wrapValidation(() => parseSemver(input.version, "version"));

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select()
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    if (skill.status === "archived") {
      throw badRequest(
        "Cannot publish a version for an archived skill",
        "slug",
      );
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireMemberOrAdmin(
      effectiveRole,
      "Only skill owners, collaborators, or admins can publish drafts",
    );

    await assertTargetVersionMutable(tx, skill.id, input.versionId);

    const [draft] = await tx
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          eq(skillVersions.status, "draft"),
        ),
      )
      .for("update");

    if (!draft) {
      throw notFound("No active draft found to publish");
    }

    if (
      effectiveRole === "collaborator" &&
      draft.draftOwnerId !== actor.userId
    ) {
      throw forbidden("Collaborators can only publish their own drafts");
    }

    const releasedRows = await tx
      .select({ version: skillVersions.version })
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          inArray(skillVersions.status, ["published", "deprecated"]),
        ),
      );

    let highestVersion: Semver | null = null;
    for (const row of releasedRows) {
      if (row.version === null) continue;
      const parsed = wrapValidation(() => parseSemver(row.version));
      if (
        highestVersion === null ||
        compareSemver(parsed, highestVersion) > 0
      ) {
        highestVersion = parsed;
      }
    }

    if (
      highestVersion !== null &&
      compareSemver(version, highestVersion) <= 0
    ) {
      throw badRequest(
        `Version "${version}" must be strictly greater than highest published version "${highestVersion}"`,
        "version",
      );
    }

    const fileRows = await tx
      .select({
        path: skillVersionFiles.path,
        mode: skillVersionFiles.mode,
        blobSha256: skillVersionFiles.blobSha256,
        sizeBytes: skillVersionFiles.sizeBytes,
        objectKey: blobs.objectKey,
      })
      .from(skillVersionFiles)
      .innerJoin(blobs, eq(skillVersionFiles.blobSha256, blobs.sha256))
      .where(eq(skillVersionFiles.versionId, draft.id));

    if (fileRows.length === 0) {
      throw badRequest("Draft package has no files", "files");
    }

    const hasSkillMd = fileRows.some((file) => file.path === "SKILL.md");
    if (!hasSkillMd) {
      throw badRequest("Draft package must contain SKILL.md", "SKILL.md");
    }

    const uniqueObjectKeys = Array.from(
      new Set(fileRows.map((file) => file.objectKey)),
    );
    const existenceChecks = await runWithConcurrency(
      uniqueObjectKeys,
      BLOB_IO_CONCURRENCY,
      async (objectKey) => ({
        objectKey,
        exists: await blobStore.has(objectKey),
      }),
    );

    const missingObject = existenceChecks.find((check) => !check.exists);
    if (missingObject) {
      throw badRequest(
        `Missing stored blob object "${missingObject.objectKey}"`,
        "files",
      );
    }

    const packageHash = wrapValidation(() =>
      computePackageHash(
        fileRows.map((file) => ({
          path: parseRelativePosixPath(file.path),
          mode: parseFileMode(file.mode),
          sha256: parseSha256Hex(file.blobSha256),
        })),
      ),
    );

    const description = extractFrontmatterDescription(draft.frontmatter);

    const [prevChannel] = await tx
      .select({ versionId: skillChannels.versionId })
      .from(skillChannels)
      .where(
        and(
          eq(skillChannels.skillId, skill.id),
          eq(skillChannels.name, "latest"),
        ),
      )
      .limit(1);

    const now = new Date();
    const finalChangelog = input.changelog ?? draft.changelog;

    let published: SkillVersionRow | undefined;
    try {
      [published] = await tx
        .update(skillVersions)
        .set({
          status: "published",
          version,
          changelog: finalChangelog,
          packageHash,
          publishedBy: actor.userId,
          publishedAt: now,
          draftOwnerId: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(skillVersions.id, draft.id),
            eq(skillVersions.status, "draft"),
          ),
        )
        .returning();
    } catch (error) {
      if (isPgErrorCode(error, "23505")) {
        throw conflict(
          `Version "${version}" already exists for this skill`,
          "version",
        );
      }
      throw error;
    }

    if (!published) {
      throw conflict("Draft version was already published or discarded");
    }

    await tx
      .insert(skillChannels)
      .values({
        skillId: skill.id,
        name: "latest",
        versionId: published.id,
        updatedBy: actor.userId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [skillChannels.skillId, skillChannels.name],
        set: {
          versionId: published.id,
          updatedBy: actor.userId,
          updatedAt: now,
        },
      });

    await tx
      .update(skills)
      .set({
        description,
        updatedAt: now,
      })
      .where(eq(skills.id, skill.id));

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "version.publish",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        versionId: draft.id,
        status: "draft",
        draftOwnerId: draft.draftOwnerId,
        latestVersionId: prevChannel?.versionId ?? null,
      },
      afterState: {
        versionId: published.id,
        version: published.version,
        status: "published",
        packageHash: published.packageHash,
        latestVersionId: published.id,
      },
    });

    return published;
  });
}

export async function rollbackLatest(
  db: DbClient,
  actor: WriteActor,
  input: { readonly slug: string; readonly targetVersion: string },
): Promise<RollbackLatestResult> {
  const slug = wrapValidation(() => parseSlug(input.slug));
  const targetVersion = wrapValidation(() =>
    parseSemver(input.targetVersion, "targetVersion"),
  );

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select()
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    if (skill.status === "archived") {
      throw badRequest("Cannot roll back an archived skill", "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireOwnerOrAdmin(
      effectiveRole,
      "Only skill owners or admins can roll back latest",
    );

    const [target] = await tx
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          eq(skillVersions.version, targetVersion),
        ),
      )
      .for("update");

    if (!target) {
      throw notFound(
        `Version "${targetVersion}" not found for skill "${slug}"`,
        "targetVersion",
      );
    }

    if (target.status !== "published") {
      throw badRequest(
        `Cannot roll back latest to a ${target.status} version`,
        "targetVersion",
      );
    }

    if (target.packageHash === null) {
      throw badRequest("Target version is missing a package hash");
    }

    const [prevChannel] = await tx
      .select({
        versionId: skillChannels.versionId,
        version: skillVersions.version,
      })
      .from(skillChannels)
      .innerJoin(skillVersions, eq(skillChannels.versionId, skillVersions.id))
      .where(
        and(
          eq(skillChannels.skillId, skill.id),
          eq(skillChannels.name, "latest"),
        ),
      )
      .limit(1);

    const description = extractFrontmatterDescription(target.frontmatter);
    const now = new Date();

    await tx
      .insert(skillChannels)
      .values({
        skillId: skill.id,
        name: "latest",
        versionId: target.id,
        updatedBy: actor.userId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [skillChannels.skillId, skillChannels.name],
        set: {
          versionId: target.id,
          updatedBy: actor.userId,
          updatedAt: now,
        },
      });

    await tx
      .update(skills)
      .set({
        description,
        updatedAt: now,
      })
      .where(eq(skills.id, skill.id));

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "channel.rollback",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        channel: "latest",
        versionId: prevChannel?.versionId ?? null,
        version: prevChannel?.version ?? null,
      },
      afterState: {
        channel: "latest",
        versionId: target.id,
        version: target.version,
        packageHash: target.packageHash,
      },
    });

    return {
      skillId: skill.id,
      slug,
      channel: "latest",
      versionId: target.id,
      version: targetVersion,
      packageHash: wrapValidation(() => parsePackageHash(target.packageHash)),
    };
  });
}

export async function deprecateVersion(
  db: DbClient,
  actor: WriteActor,
  input: { readonly slug: string; readonly version: string },
): Promise<SkillVersionRow> {
  const slug = wrapValidation(() => parseSlug(input.slug));
  const version = wrapValidation(() => parseSemver(input.version, "version"));

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select({ id: skills.id })
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireOwnerOrAdmin(
      effectiveRole,
      "Only skill owners or admins can deprecate versions",
    );

    const [target] = await tx
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          eq(skillVersions.version, version),
        ),
      )
      .for("update");

    if (!target) {
      throw notFound(
        `Version "${version}" not found for skill "${slug}"`,
        "version",
      );
    }

    if (target.status === "draft") {
      throw badRequest("Cannot deprecate a draft version", "version");
    }

    if (target.status === "deprecated") {
      throw badRequest(`Version "${version}" is already deprecated`, "version");
    }

    const [latestChannel] = await tx
      .select({ versionId: skillChannels.versionId })
      .from(skillChannels)
      .where(
        and(
          eq(skillChannels.skillId, skill.id),
          eq(skillChannels.name, "latest"),
        ),
      )
      .limit(1);

    if (latestChannel?.versionId === target.id) {
      throw badRequest(
        "Cannot deprecate the current latest version; move latest to another version first",
        "version",
      );
    }

    const now = new Date();
    const [updated] = await tx
      .update(skillVersions)
      .set({
        status: "deprecated",
        deprecatedBy: actor.userId,
        deprecatedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(skillVersions.id, target.id),
          eq(skillVersions.status, "published"),
        ),
      )
      .returning();

    if (!updated) {
      throw conflict("Version status changed concurrently");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "version.deprecate",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        versionId: target.id,
        version: target.version,
        status: "published",
      },
      afterState: {
        versionId: updated.id,
        version: updated.version,
        status: "deprecated",
        deprecatedBy: updated.deprecatedBy,
        deprecatedAt: updated.deprecatedAt?.toISOString() ?? null,
      },
    });

    return updated;
  });
}

export async function deleteUnpublishedSkill(
  db: DbClient,
  actor: WriteActor,
  input: { readonly slug: string },
): Promise<{ readonly deletedSkillId: string; readonly slug: Slug }> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select()
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireOwnerOrAdmin(
      effectiveRole,
      "Only skill owners or admins can delete an unpublished skill",
    );

    const [released] = await tx
      .select({ id: skillVersions.id })
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          inArray(skillVersions.status, ["published", "deprecated"]),
        ),
      )
      .limit(1);

    if (released) {
      throw badRequest(
        "Cannot delete a skill that has published versions; archive it instead",
        "slug",
      );
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "skill.delete",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        id: skill.id,
        slug: skill.slug,
        displayName: skill.displayName,
        status: skill.status,
      },
      afterState: null,
    });

    await tx.delete(skills).where(eq(skills.id, skill.id));

    return {
      deletedSkillId: skill.id,
      slug,
    };
  });
}

export async function archiveSkill(
  db: DbClient,
  actor: WriteActor,
  input: { readonly slug: string },
): Promise<SkillRow> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  return db.transaction(async (tx) => {
    const [skill] = await tx
      .select()
      .from(skills)
      .where(eq(skills.slug, slug))
      .for("update");

    if (!skill) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    const effectiveRole = await resolveActorRoleForSkill(tx, skill.id, actor);
    requireOwnerOrAdmin(
      effectiveRole,
      "Only skill owners or admins can archive a skill",
    );

    if (skill.status === "archived") {
      throw badRequest("Skill is already archived", "slug");
    }

    const now = new Date();
    const [updated] = await tx
      .update(skills)
      .set({
        status: "archived",
        archivedAt: now,
        archivedBy: actor.userId,
        updatedAt: now,
      })
      .where(eq(skills.id, skill.id))
      .returning();

    if (!updated) {
      throw notFound(`Skill "${slug}" not found`, "slug");
    }

    await recordAudit(tx, {
      actorId: actor.userId,
      action: "skill.archive",
      targetType: "skill",
      targetId: skill.id,
      beforeState: {
        status: "active",
        archivedAt: null,
        archivedBy: null,
      },
      afterState: {
        status: "archived",
        archivedAt: updated.archivedAt?.toISOString() ?? null,
        archivedBy: updated.archivedBy,
      },
    });

    return updated;
  });
}

export async function listSkills(
  db: DbClient,
  principal: ReadPrincipal,
  input: ListSkillsInput = {},
): Promise<PaginatedSkills> {
  const pagination = parsePagination(input.page, input.limit);
  const includeArchived = input.includeArchived ?? false;
  const effectivePublishedOnly =
    input.publishedOnly ?? principal.kind !== "user";

  const conditions: SQL[] = [];

  if (!includeArchived) {
    conditions.push(eq(skills.status, "active"));
  }

  const hasReleasedVersion = exists(
    db
      .select({ one: sql`1` })
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skills.id),
          inArray(skillVersions.status, ["published", "deprecated"]),
        ),
      ),
  );

  if (effectivePublishedOnly || principal.kind !== "user") {
    conditions.push(hasReleasedVersion);
  } else if (principal.role !== "admin") {
    const isSkillMember = exists(
      db
        .select({ one: sql`1` })
        .from(skillMembers)
        .where(
          and(
            eq(skillMembers.skillId, skills.id),
            eq(skillMembers.userId, principal.userId),
          ),
        ),
    );
    const visibilityClause = or(hasReleasedVersion, isSkillMember);
    if (visibilityClause) {
      conditions.push(visibilityClause);
    }
  }

  const trimmedQuery = input.q?.trim();
  if (trimmedQuery && trimmedQuery.length > 0) {
    const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
    const tagMatch = exists(
      db
        .select({ one: sql`1` })
        .from(skillTags)
        .innerJoin(tags, eq(skillTags.tagId, tags.id))
        .where(
          and(eq(skillTags.skillId, skills.id), ilike(tags.name, pattern)),
        ),
    );
    const ownerMatch = exists(
      db
        .select({ one: sql`1` })
        .from(skillMembers)
        .innerJoin(user, eq(skillMembers.userId, user.id))
        .where(
          and(
            eq(skillMembers.skillId, skills.id),
            eq(skillMembers.role, "owner"),
            or(ilike(user.name, pattern), ilike(user.email, pattern)),
          ),
        ),
    );
    const searchClause = or(
      ilike(skills.displayName, pattern),
      ilike(skills.slug, pattern),
      ilike(skills.description, pattern),
      tagMatch,
      ownerMatch,
    );
    if (searchClause) {
      conditions.push(searchClause);
    }
  }

  const normalizedTag = input.tag?.trim().toLowerCase();
  if (normalizedTag && normalizedTag.length > 0) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(skillTags)
          .innerJoin(tags, eq(skillTags.tagId, tags.id))
          .where(
            and(eq(skillTags.skillId, skills.id), eq(tags.name, normalizedTag)),
          ),
      ),
    );
  }

  const trimmedOwner = input.owner?.trim();
  if (trimmedOwner && trimmedOwner.length > 0) {
    const ownerPattern = `%${escapeLikePattern(trimmedOwner)}%`;
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(skillMembers)
          .innerJoin(user, eq(skillMembers.userId, user.id))
          .where(
            and(
              eq(skillMembers.skillId, skills.id),
              eq(skillMembers.role, "owner"),
              or(
                eq(user.id, trimmedOwner),
                sql`lower(${user.email}) = lower(${trimmedOwner})`,
                ilike(user.name, ownerPattern),
              ),
            ),
          ),
      ),
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, countRows] = await Promise.all([
    db
      .select()
      .from(skills)
      .where(whereClause)
      .orderBy(desc(skills.updatedAt), asc(skills.slug))
      .limit(pagination.limit)
      .offset(pagination.offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(skills)
      .where(whereClause),
  ]);

  const total = countRows[0]?.total ?? 0;
  if (rows.length === 0) {
    return {
      items: [],
      total,
      page: pagination.page,
      limit: pagination.limit,
    };
  }

  const skillIds = rows.map((row) => row.id);
  const canInspectDrafts = !effectivePublishedOnly && principal.kind === "user";

  const [latestRows, tagRows, ownerRows, draftRows, callerMemberRows] =
    await Promise.all([
      db
        .select({
          skillId: skillChannels.skillId,
          version: skillVersions.version,
          packageHash: skillVersions.packageHash,
          publishedAt: skillVersions.publishedAt,
        })
        .from(skillChannels)
        .innerJoin(skillVersions, eq(skillChannels.versionId, skillVersions.id))
        .where(
          and(
            inArray(skillChannels.skillId, skillIds),
            eq(skillChannels.name, "latest"),
          ),
        ),
      db
        .select({
          skillId: skillTags.skillId,
          name: tags.name,
        })
        .from(skillTags)
        .innerJoin(tags, eq(skillTags.tagId, tags.id))
        .where(inArray(skillTags.skillId, skillIds))
        .orderBy(asc(tags.name)),
      db
        .select({
          skillId: skillMembers.skillId,
          userId: user.id,
          name: user.name,
          email: user.email,
        })
        .from(skillMembers)
        .innerJoin(user, eq(skillMembers.userId, user.id))
        .where(
          and(
            inArray(skillMembers.skillId, skillIds),
            eq(skillMembers.role, "owner"),
          ),
        )
        .orderBy(asc(user.name), asc(user.email)),
      canInspectDrafts
        ? db
            .select({ skillId: skillVersions.skillId })
            .from(skillVersions)
            .where(
              and(
                inArray(skillVersions.skillId, skillIds),
                eq(skillVersions.status, "draft"),
              ),
            )
        : Promise.resolve([]),
      canInspectDrafts && principal.role !== "admin"
        ? db
            .select({ skillId: skillMembers.skillId })
            .from(skillMembers)
            .where(
              and(
                inArray(skillMembers.skillId, skillIds),
                eq(skillMembers.userId, principal.userId),
              ),
            )
        : Promise.resolve([]),
    ]);

  const latestMap = new Map(latestRows.map((row) => [row.skillId, row]));
  const tagsMap = new Map<string, string[]>();
  for (const row of tagRows) {
    const list = tagsMap.get(row.skillId) ?? [];
    list.push(row.name);
    tagsMap.set(row.skillId, list);
  }

  const ownersMap = new Map<string, SkillOwnerSummary[]>();
  for (const row of ownerRows) {
    const list = ownersMap.get(row.skillId) ?? [];
    list.push({ userId: row.userId, name: row.name, email: row.email });
    ownersMap.set(row.skillId, list);
  }

  const draftSet = new Set(draftRows.map((row) => row.skillId));
  const callerMemberSet = new Set(callerMemberRows.map((row) => row.skillId));

  const items: SkillListItem[] = rows.map((row) => {
    const latest = latestMap.get(row.id);
    const hasDraft =
      canInspectDrafts &&
      draftSet.has(row.id) &&
      (principal.role === "admin" || callerMemberSet.has(row.id));

    return {
      id: row.id,
      slug: wrapValidation(() => parseSlug(row.slug)),
      displayName: row.displayName,
      description: row.description,
      status: row.status,
      latestVersion:
        latest?.version != null
          ? wrapValidation(() => parseSemver(latest.version))
          : null,
      latestPackageHash:
        latest?.packageHash != null
          ? wrapValidation(() => parsePackageHash(latest.packageHash))
          : null,
      latestPublishedAt: latest?.publishedAt ?? null,
      tags: tagsMap.get(row.id) ?? [],
      owners: ownersMap.get(row.id) ?? [],
      hasDraft,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      archivedAt: row.archivedAt,
    };
  });

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
  };
}

export async function getSkillBySlug(
  db: DbClient,
  principal: ReadPrincipal,
  input: { readonly slug: string; readonly includeDraft?: boolean },
): Promise<SkillDetail> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  const [skill] = await db
    .select()
    .from(skills)
    .where(eq(skills.slug, slug))
    .limit(1);

  if (!skill) {
    throw notFound(`Skill "${slug}" not found`, "slug");
  }

  const [releasedRows, canSeeDraft] = await Promise.all([
    db
      .select()
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skill.id),
          inArray(skillVersions.status, ["published", "deprecated"]),
        ),
      ),
    canPrincipalAccessDraft(db, skill.id, principal),
  ]);

  if (releasedRows.length === 0 && !canSeeDraft) {
    throw notFound(`Skill "${slug}" not found`, "slug");
  }

  const shouldLoadDraft = Boolean(input.includeDraft) && canSeeDraft;

  const [tagRows, latestRows, members, draftRows] = await Promise.all([
    db
      .select({ name: tags.name })
      .from(skillTags)
      .innerJoin(tags, eq(skillTags.tagId, tags.id))
      .where(eq(skillTags.skillId, skill.id))
      .orderBy(asc(tags.name)),
    db
      .select({ version: skillVersions.version })
      .from(skillChannels)
      .innerJoin(skillVersions, eq(skillChannels.versionId, skillVersions.id))
      .where(
        and(
          eq(skillChannels.skillId, skill.id),
          eq(skillChannels.name, "latest"),
        ),
      )
      .limit(1),
    principal.kind === "user"
      ? listSkillMembers(db, skill.id)
      : Promise.resolve([]),
    shouldLoadDraft
      ? db
          .select()
          .from(skillVersions)
          .where(
            and(
              eq(skillVersions.skillId, skill.id),
              eq(skillVersions.status, "draft"),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  const versions: PublishedVersionSummary[] = releasedRows
    .map((row) => ({
      id: row.id,
      version: wrapValidation(() => parseSemver(row.version)),
      status: row.status as "published" | "deprecated",
      changelog: row.changelog,
      packageHash: wrapValidation(() => parsePackageHash(row.packageHash)),
      fileCount: row.fileCount,
      totalBytes: row.totalBytes,
      publishedBy: row.publishedBy ?? "",
      publishedAt: row.publishedAt ?? row.createdAt,
      deprecatedBy: row.deprecatedBy,
      deprecatedAt: row.deprecatedAt,
    }))
    .sort((a, b) => compareSemver(b.version, a.version));

  const latestRow = latestRows[0];
  const draftRow = draftRows[0];

  const draft: DraftSummary | null =
    draftRow && draftRow.draftOwnerId !== null
      ? {
          id: draftRow.id,
          version:
            draftRow.version !== null
              ? wrapValidation(() => parseSemver(draftRow.version))
              : null,
          changelog: draftRow.changelog,
          draftOwnerId: draftRow.draftOwnerId,
          fileCount: draftRow.fileCount,
          totalBytes: draftRow.totalBytes,
          frontmatter: draftRow.frontmatter,
          createdAt: draftRow.createdAt,
          updatedAt: draftRow.updatedAt,
        }
      : null;

  return {
    id: skill.id,
    slug,
    displayName: skill.displayName,
    description: skill.description,
    status: skill.status,
    createdBy: skill.createdBy,
    archivedAt: skill.archivedAt,
    archivedBy: skill.archivedBy,
    createdAt: skill.createdAt,
    updatedAt: skill.updatedAt,
    tags: tagRows.map((row) => row.name),
    channels: {
      latest:
        latestRow?.version != null
          ? wrapValidation(() => parseSemver(latestRow.version))
          : null,
    },
    versions,
    members,
    draft,
  };
}

export async function getDraftForEdit(
  db: DbClient,
  blobStore: BlobStore,
  actor: WriteActor | ReadPrincipal,
  input: { readonly slug: string },
): Promise<DraftForEdit> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  const [skill] = await db
    .select({
      id: skills.id,
      slug: skills.slug,
      displayName: skills.displayName,
      status: skills.status,
    })
    .from(skills)
    .where(eq(skills.slug, slug))
    .limit(1);

  if (!skill) {
    throw notFound(`Draft not found for skill "${slug}"`);
  }

  const allowed = await canPrincipalAccessDraft(db, skill.id, actor);
  if (!allowed) {
    throw notFound(`Draft not found for skill "${slug}"`);
  }

  const [draft] = await db
    .select()
    .from(skillVersions)
    .where(
      and(
        eq(skillVersions.skillId, skill.id),
        eq(skillVersions.status, "draft"),
      ),
    )
    .limit(1);

  if (draft?.draftOwnerId == null) {
    throw notFound(`No active draft found for skill "${slug}"`);
  }

  const fileRows = await db
    .select({
      path: skillVersionFiles.path,
      mode: skillVersionFiles.mode,
      sizeBytes: skillVersionFiles.sizeBytes,
      blobSha256: skillVersionFiles.blobSha256,
      objectKey: blobs.objectKey,
    })
    .from(skillVersionFiles)
    .innerJoin(blobs, eq(skillVersionFiles.blobSha256, blobs.sha256))
    .where(eq(skillVersionFiles.versionId, draft.id));

  fileRows.sort((a, b) => compareUtf8ByteOrder(a.path, b.path));

  const files = await runWithConcurrency(
    fileRows,
    BLOB_IO_CONCURRENCY,
    async (file): Promise<DraftFileWithContent> => {
      const content = await blobStore.get(file.objectKey);
      return {
        path: wrapValidation(() => parseRelativePosixPath(file.path)),
        mode: wrapValidation(() => parseFileMode(file.mode)),
        sizeBytes: file.sizeBytes,
        sha256: wrapValidation(() => parseSha256Hex(file.blobSha256)),
        content,
      };
    },
  );

  return {
    skill: {
      id: skill.id,
      slug,
      displayName: skill.displayName,
      status: skill.status,
    },
    draft: {
      id: draft.id,
      version:
        draft.version !== null
          ? wrapValidation(() => parseSemver(draft.version))
          : null,
      changelog: draft.changelog,
      draftOwnerId: draft.draftOwnerId,
      fileCount: draft.fileCount,
      totalBytes: draft.totalBytes,
      frontmatter: draft.frontmatter,
      createdAt: draft.createdAt,
      updatedAt: draft.updatedAt,
    },
    files,
  };
}

async function resolvePublishedVersion(
  db: DbClient,
  slugInput: string,
  ref: string,
): Promise<{
  readonly skill: SkillRow;
  readonly versionRow: SkillVersionRow;
  readonly resolvedVersion: Semver;
  readonly isLatestRef: boolean;
}> {
  const slug = wrapValidation(() => parseSlug(slugInput));

  const [skill] = await db
    .select()
    .from(skills)
    .where(eq(skills.slug, slug))
    .limit(1);

  if (!skill) {
    throw notFound(`Skill "${slug}" not found`, "slug");
  }

  if (ref === "draft") {
    throw notFound(
      `Draft versions are not accessible via published endpoints for skill "${slug}"`,
      "ref",
    );
  }

  if (ref === "latest") {
    const [row] = await db
      .select({ versionRow: skillVersions })
      .from(skillChannels)
      .innerJoin(skillVersions, eq(skillChannels.versionId, skillVersions.id))
      .where(
        and(
          eq(skillChannels.skillId, skill.id),
          eq(skillChannels.name, "latest"),
          inArray(skillVersions.status, ["published", "deprecated"]),
        ),
      )
      .limit(1);

    if (!row?.versionRow.version) {
      throw notFound(`No published latest version for skill "${slug}"`, "ref");
    }

    return {
      skill,
      versionRow: row.versionRow,
      resolvedVersion: wrapValidation(() =>
        parseSemver(row.versionRow.version),
      ),
      isLatestRef: true,
    };
  }

  const semver = wrapValidation(() => parseSemver(ref, "ref"));
  const [versionRow] = await db
    .select()
    .from(skillVersions)
    .where(
      and(
        eq(skillVersions.skillId, skill.id),
        eq(skillVersions.version, semver),
        inArray(skillVersions.status, ["published", "deprecated"]),
      ),
    )
    .limit(1);

  if (!versionRow) {
    throw notFound(`Version "${semver}" not found for skill "${slug}"`, "ref");
  }

  return {
    skill,
    versionRow,
    resolvedVersion: semver,
    isLatestRef: false,
  };
}

export async function getPublishedVersionManifest(
  db: DbClient,
  input: { readonly slug: string; readonly ref: string },
): Promise<PublishedVersionManifest> {
  const { skill, versionRow, resolvedVersion, isLatestRef } =
    await resolvePublishedVersion(db, input.slug, input.ref);

  const fileRows = await db
    .select({
      path: skillVersionFiles.path,
      mode: skillVersionFiles.mode,
      sizeBytes: skillVersionFiles.sizeBytes,
      blobSha256: skillVersionFiles.blobSha256,
    })
    .from(skillVersionFiles)
    .where(eq(skillVersionFiles.versionId, versionRow.id));

  fileRows.sort((a, b) => compareUtf8ByteOrder(a.path, b.path));

  return {
    slug: wrapValidation(() => parseSlug(skill.slug)),
    skillStatus: skill.status,
    version: resolvedVersion,
    status: versionRow.status as "published" | "deprecated",
    packageHash: wrapValidation(() => parsePackageHash(versionRow.packageHash)),
    frontmatter: versionRow.frontmatter,
    changelog: versionRow.changelog,
    fileCount: versionRow.fileCount,
    totalBytes: versionRow.totalBytes,
    publishedAt: versionRow.publishedAt ?? versionRow.createdAt,
    publishedBy: versionRow.publishedBy ?? "",
    deprecatedAt: versionRow.deprecatedAt,
    deprecatedBy: versionRow.deprecatedBy,
    isLatestRef,
    files: fileRows.map((file) => ({
      path: wrapValidation(() => parseRelativePosixPath(file.path)),
      mode: wrapValidation(() => parseFileMode(file.mode)),
      sizeBytes: file.sizeBytes,
      sha256: wrapValidation(() => parseSha256Hex(file.blobSha256)),
    })),
  };
}

export async function getPublishedVersionFile(
  db: DbClient,
  blobStore: BlobStore,
  input: { readonly slug: string; readonly ref: string; readonly path: string },
): Promise<PublishedVersionFileResult> {
  const validatedPath = wrapValidation(() =>
    parseRelativePosixPath(input.path, "path"),
  );
  const { skill, versionRow, resolvedVersion, isLatestRef } =
    await resolvePublishedVersion(db, input.slug, input.ref);

  const [fileRow] = await db
    .select({
      mode: skillVersionFiles.mode,
      sizeBytes: skillVersionFiles.sizeBytes,
      blobSha256: skillVersionFiles.blobSha256,
      objectKey: blobs.objectKey,
    })
    .from(skillVersionFiles)
    .innerJoin(blobs, eq(skillVersionFiles.blobSha256, blobs.sha256))
    .where(
      and(
        eq(skillVersionFiles.versionId, versionRow.id),
        eq(skillVersionFiles.path, validatedPath),
      ),
    )
    .limit(1);

  if (!fileRow) {
    throw notFound(
      `File "${validatedPath}" not found in version "${resolvedVersion}"`,
      "path",
    );
  }

  const bytes = await blobStore.get(fileRow.objectKey);

  return {
    path: validatedPath,
    bytes,
    sha256: wrapValidation(() => parseSha256Hex(fileRow.blobSha256)),
    mode: wrapValidation(() => parseFileMode(fileRow.mode)),
    sizeBytes: fileRow.sizeBytes,
    resolvedVersion,
    isLatestRef,
    versionStatus: versionRow.status as "published" | "deprecated",
    skillStatus: skill.status,
  };
}

export async function exportPublishedVersionZip(
  db: DbClient,
  blobStore: BlobStore,
  input: { readonly slug: string; readonly ref: string },
): Promise<ExportedVersionZip> {
  const { skill, versionRow, resolvedVersion, isLatestRef } =
    await resolvePublishedVersion(db, input.slug, input.ref);

  const fileRows = await db
    .select({
      path: skillVersionFiles.path,
      mode: skillVersionFiles.mode,
      objectKey: blobs.objectKey,
    })
    .from(skillVersionFiles)
    .innerJoin(blobs, eq(skillVersionFiles.blobSha256, blobs.sha256))
    .where(eq(skillVersionFiles.versionId, versionRow.id));

  fileRows.sort((a, b) => compareUtf8ByteOrder(a.path, b.path));

  const uniqueKeys = Array.from(new Set(fileRows.map((row) => row.objectKey)));
  const loadedBlobs = new Map<string, Uint8Array>();
  await runWithConcurrency(uniqueKeys, BLOB_IO_CONCURRENCY, async (key) => {
    loadedBlobs.set(key, await blobStore.get(key));
  });

  const zipFiles = fileRows.map((file) => {
    const content = loadedBlobs.get(file.objectKey);
    if (!content) {
      throw new Error(`Missing loaded blob for object key "${file.objectKey}"`);
    }
    return {
      path: wrapValidation(() => parseRelativePosixPath(file.path)),
      mode: wrapValidation(() => parseFileMode(file.mode)),
      content,
    };
  });

  const zipBytes = await buildZipFromFiles(zipFiles);

  return {
    zipBytes,
    packageHash: wrapValidation(() => parsePackageHash(versionRow.packageHash)),
    resolvedVersion,
    isLatestRef,
    versionStatus: versionRow.status as "published" | "deprecated",
    skillStatus: skill.status,
  };
}

async function resolveDiffRef(
  db: DbClient,
  skillId: string,
  slug: Slug,
  principal: ReadPrincipal,
  ref: string,
  field: "fromRef" | "toRef",
): Promise<DiffRefSummary> {
  if (ref === "draft") {
    const allowed = await canPrincipalAccessDraft(db, skillId, principal);
    if (!allowed) {
      throw notFound(`Draft not found for skill "${slug}"`, field);
    }

    const [draft] = await db
      .select({
        id: skillVersions.id,
        version: skillVersions.version,
      })
      .from(skillVersions)
      .where(
        and(
          eq(skillVersions.skillId, skillId),
          eq(skillVersions.status, "draft"),
        ),
      )
      .limit(1);

    if (!draft) {
      throw notFound(`No active draft found for skill "${slug}"`, field);
    }

    return {
      ref: "draft",
      versionId: draft.id,
      resolvedVersion:
        draft.version !== null
          ? wrapValidation(() => parseSemver(draft.version))
          : null,
      status: "draft",
    };
  }

  if (ref === "latest") {
    const [row] = await db
      .select({
        id: skillVersions.id,
        version: skillVersions.version,
        status: skillVersions.status,
      })
      .from(skillChannels)
      .innerJoin(skillVersions, eq(skillChannels.versionId, skillVersions.id))
      .where(
        and(
          eq(skillChannels.skillId, skillId),
          eq(skillChannels.name, "latest"),
          inArray(skillVersions.status, ["published", "deprecated"]),
        ),
      )
      .limit(1);

    if (!row?.version) {
      throw notFound(`No published latest version for skill "${slug}"`, field);
    }

    return {
      ref: "latest",
      versionId: row.id,
      resolvedVersion: wrapValidation(() => parseSemver(row.version)),
      status: row.status,
    };
  }

  const semver = wrapValidation(() => parseSemver(ref, field));
  const [row] = await db
    .select({
      id: skillVersions.id,
      status: skillVersions.status,
    })
    .from(skillVersions)
    .where(
      and(
        eq(skillVersions.skillId, skillId),
        eq(skillVersions.version, semver),
        inArray(skillVersions.status, ["published", "deprecated"]),
      ),
    )
    .limit(1);

  if (!row) {
    throw notFound(`Version "${semver}" not found for skill "${slug}"`, field);
  }

  return {
    ref: semver,
    versionId: row.id,
    resolvedVersion: semver,
    status: row.status,
  };
}

export async function diffSkillVersions(
  db: DbClient,
  blobStore: BlobStore,
  principal: ReadPrincipal,
  input: {
    readonly slug: string;
    readonly fromRef: string;
    readonly toRef: string;
  },
): Promise<SkillVersionDiffResult> {
  const slug = wrapValidation(() => parseSlug(input.slug));

  const [skill] = await db
    .select({ id: skills.id })
    .from(skills)
    .where(eq(skills.slug, slug))
    .limit(1);

  if (!skill) {
    throw notFound(`Skill "${slug}" not found`, "slug");
  }

  const [fromMeta, toMeta] = await Promise.all([
    resolveDiffRef(db, skill.id, slug, principal, input.fromRef, "fromRef"),
    resolveDiffRef(db, skill.id, slug, principal, input.toRef, "toRef"),
  ]);

  const versionIds =
    fromMeta.versionId === toMeta.versionId
      ? [fromMeta.versionId]
      : [fromMeta.versionId, toMeta.versionId];

  const fileRows = await db
    .select({
      versionId: skillVersionFiles.versionId,
      path: skillVersionFiles.path,
      mode: skillVersionFiles.mode,
      blobSha256: skillVersionFiles.blobSha256,
      objectKey: blobs.objectKey,
    })
    .from(skillVersionFiles)
    .innerJoin(blobs, eq(skillVersionFiles.blobSha256, blobs.sha256))
    .where(inArray(skillVersionFiles.versionId, versionIds));

  const uniqueKeys = Array.from(new Set(fileRows.map((row) => row.objectKey)));
  const loadedBlobs = new Map<string, Uint8Array>();
  await runWithConcurrency(uniqueKeys, BLOB_IO_CONCURRENCY, async (key) => {
    loadedBlobs.set(key, await blobStore.get(key));
  });

  const toDiffInputs = (targetVersionId: string): DiffFileInput[] =>
    fileRows
      .filter((row) => row.versionId === targetVersionId)
      .map((row) => {
        const content = loadedBlobs.get(row.objectKey);
        if (!content) {
          throw new Error(
            `Missing loaded blob for object key "${row.objectKey}"`,
          );
        }
        return {
          path: wrapValidation(() => parseRelativePosixPath(row.path)),
          mode: wrapValidation(() => parseFileMode(row.mode)),
          sha256: wrapValidation(() => parseSha256Hex(row.blobSha256)),
          content,
        };
      });

  const diff = diffPackages(
    toDiffInputs(fromMeta.versionId),
    toDiffInputs(toMeta.versionId),
  );

  return {
    slug,
    from: fromMeta,
    to: toMeta,
    diff,
  };
}
