import { z } from "zod";

import {
  createTRPCRouter,
  getDefaultBlobStore,
  isPatBearerRequest,
  protectedProcedure,
  readProcedure,
  resolveUserRole,
} from "~/server/api/trpc";
import { auth } from "~/server/better-auth";
import type { Session } from "~/server/better-auth/config";
import { db } from "~/server/db";
import {
  PackageValidationError,
  type PackageFileInput,
  type WriteActor,
} from "~/server/skills/core";
import {
  archiveSkill,
  createSkill,
  deleteUnpublishedSkill,
  deprecateVersion,
  diffSkillVersions,
  discardDraft,
  getDraftForEdit,
  getPublishedVersionFile,
  getPublishedVersionManifest,
  getSkillBySlug,
  importDraftZip,
  listSkills,
  publishDraft,
  rollbackLatest,
  saveDraftFiles,
  SkillboxError,
  takeoverDraft,
  type Database,
  type SkillboxErrorCode,
} from "~/server/skills/services";
import type { BlobStore } from "~/server/skills/storage";

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
const BASE64_REGEX =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export const MAX_ZIP_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_MULTIPART_BODY_BYTES = MAX_ZIP_UPLOAD_BYTES + 256 * 1024;

const draftFileInputSchema = z.object({
  path: z.string().min(1),
  mode: z.enum(["0644", "0755"]).default("0644"),
  content: z.string(),
  encoding: z.enum(["utf8", "base64"]).default("utf8"),
});

type DraftFileInput = z.infer<typeof draftFileInputSchema>;

function decodeFileInput(file: DraftFileInput): PackageFileInput {
  if (file.encoding === "base64") {
    const compact = file.content.replace(/\s+/g, "");
    if (!BASE64_REGEX.test(compact)) {
      throw SkillboxError.badRequest(
        `Invalid base64 content for "${file.path}"`,
        file.path,
      );
    }
    const decoded = Buffer.from(compact, "base64");
    return {
      path: file.path,
      mode: file.mode,
      content: new Uint8Array(
        decoded.buffer,
        decoded.byteOffset,
        decoded.byteLength,
      ),
    };
  }

  return {
    path: file.path,
    mode: file.mode,
    content: UTF8_ENCODER.encode(file.content),
  };
}

function encodeFileBytes(bytes: Uint8Array): {
  readonly encoding: "utf8" | "base64";
  readonly content: string;
  readonly isBinary: boolean;
} {
  if (!bytes.includes(0)) {
    try {
      return {
        encoding: "utf8",
        content: UTF8_DECODER.decode(bytes),
        isBinary: false,
      };
    } catch {
      // Fall through to base64 for non-UTF-8 binary content.
    }
  }

  return {
    encoding: "base64",
    content: Buffer.from(bytes).toString("base64"),
    isBinary: true,
  };
}

export const skillRouter = createTRPCRouter({
  list: readProcedure
    .input(
      z
        .object({
          q: z.string().optional(),
          tag: z.string().optional(),
          owner: z.string().optional(),
          includeArchived: z.boolean().optional(),
          publishedOnly: z.boolean().optional(),
          page: z.number().int().min(1).optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .optional(),
    )
    .query(({ ctx, input }) =>
      listSkills(ctx.db, ctx.readPrincipal, input ?? {}),
    ),

  getBySlug: readProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        includeDraft: z.boolean().optional(),
      }),
    )
    .query(({ ctx, input }) =>
      getSkillBySlug(ctx.db, ctx.readPrincipal, {
        slug: input.slug,
        includeDraft: input.includeDraft ?? true,
      }),
    ),

  getDraft: protectedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .query(async ({ ctx, input }) => {
      const result = await getDraftForEdit(ctx.db, ctx.blobStore, ctx.actor, {
        slug: input.slug,
      });

      return {
        skill: result.skill,
        draft: result.draft,
        files: result.files.map((file) => {
          const encoded = encodeFileBytes(file.content);
          return {
            path: file.path,
            mode: file.mode,
            sizeBytes: file.sizeBytes,
            sha256: file.sha256,
            encoding: encoded.encoding,
            content: encoded.content,
            isBinary: encoded.isBinary,
          };
        }),
      };
    }),

  getVersionManifest: readProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        ref: z.string().min(1),
      }),
    )
    .query(({ ctx, input }) =>
      getPublishedVersionManifest(ctx.db, {
        slug: input.slug,
        ref: input.ref,
      }),
    ),

  getVersionFile: readProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        ref: z.string().min(1),
        path: z.string().min(1),
      }),
    )
    .query(async ({ ctx, input }) => {
      const file = await getPublishedVersionFile(ctx.db, ctx.blobStore, {
        slug: input.slug,
        ref: input.ref,
        path: input.path,
      });
      const encoded = encodeFileBytes(file.bytes);

      return {
        path: file.path,
        mode: file.mode,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        resolvedVersion: file.resolvedVersion,
        isLatestRef: file.isLatestRef,
        versionStatus: file.versionStatus,
        skillStatus: file.skillStatus,
        encoding: encoded.encoding,
        content: encoded.content,
        isBinary: encoded.isBinary,
      };
    }),

  create: protectedProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        displayName: z.string().min(1),
        files: z.array(draftFileInputSchema).optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      createSkill(ctx.db, ctx.blobStore, ctx.actor, {
        slug: input.slug,
        displayName: input.displayName,
        files: input.files?.map(decodeFileInput),
      }),
    ),

  saveDraftFiles: protectedProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        files: z.array(draftFileInputSchema),
        version: z.string().nullable().optional(),
        changelog: z.string().optional(),
        versionId: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      saveDraftFiles(ctx.db, ctx.blobStore, ctx.actor, {
        slug: input.slug,
        files: input.files.map(decodeFileInput),
        version: input.version,
        changelog: input.changelog,
        versionId: input.versionId,
      }),
    ),

  takeoverDraft: protectedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      takeoverDraft(ctx.db, ctx.actor, { slug: input.slug }),
    ),

  discardDraft: protectedProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        versionId: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      discardDraft(ctx.db, ctx.actor, {
        slug: input.slug,
        versionId: input.versionId,
      }),
    ),

  publishDraft: protectedProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        version: z.string().min(1),
        changelog: z.string().optional(),
        versionId: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      publishDraft(ctx.db, ctx.blobStore, ctx.actor, {
        slug: input.slug,
        version: input.version,
        changelog: input.changelog,
        versionId: input.versionId,
      }),
    ),

  rollbackLatest: protectedProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        targetVersion: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) =>
      rollbackLatest(ctx.db, ctx.actor, {
        slug: input.slug,
        targetVersion: input.targetVersion,
      }),
    ),

  deprecateVersion: protectedProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        version: z.string().min(1),
      }),
    )
    .mutation(({ ctx, input }) =>
      deprecateVersion(ctx.db, ctx.actor, {
        slug: input.slug,
        version: input.version,
      }),
    ),

  archiveSkill: protectedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      archiveSkill(ctx.db, ctx.actor, { slug: input.slug }),
    ),

  deleteUnpublished: protectedProcedure
    .input(z.object({ slug: z.string().min(1) }))
    .mutation(({ ctx, input }) =>
      deleteUnpublishedSkill(ctx.db, ctx.actor, { slug: input.slug }),
    ),

  diffVersions: readProcedure
    .input(
      z.object({
        slug: z.string().min(1),
        fromRef: z.string().min(1),
        toRef: z.string().min(1),
      }),
    )
    .query(({ ctx, input }) =>
      diffSkillVersions(ctx.db, ctx.blobStore, ctx.readPrincipal, {
        slug: input.slug,
        fromRef: input.fromRef,
        toRef: input.toRef,
      }),
    ),
});

const ERROR_STATUS_BY_CODE: Record<SkillboxErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  BAD_REQUEST: 400,
  CONFLICT: 409,
};

function jsonErrorResponse(
  status: number,
  code: SkillboxErrorCode | "INTERNAL_SERVER_ERROR",
  message: string,
  field?: string,
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(field ? { field } : {}),
      },
    },
    { status },
  );
}

async function readBoundedBlobBytes(
  blob: Blob,
  maxBytes: number,
): Promise<Uint8Array> {
  if (blob.size > maxBytes) {
    throw SkillboxError.badRequest(
      `Uploaded ZIP exceeds the ${Math.floor(maxBytes / (1024 * 1024))} MiB upload limit`,
      "file",
    );
  }

  const reader = blob.stream().getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw SkillboxError.badRequest(
            `Uploaded ZIP exceeds the ${Math.floor(maxBytes / (1024 * 1024))} MiB upload limit`,
            "file",
          );
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = Buffer.concat(chunks, totalBytes);
  return new Uint8Array(
    combined.buffer,
    combined.byteOffset,
    combined.byteLength,
  );
}

export interface ImportDraftZipHandlerDeps {
  readonly db?: Database;
  readonly blobStore?: BlobStore;
  readonly getSession?: (headers: Headers) => Promise<Session | null>;
}

export async function handleImportDraftZip(
  request: Request,
  params: { readonly slug: string },
  deps: ImportDraftZipHandlerDeps = {},
): Promise<Response> {
  if (isPatBearerRequest(request.headers)) {
    return jsonErrorResponse(
      401,
      "UNAUTHORIZED",
      "Personal access tokens are not accepted on internal write endpoints",
    );
  }

  const resolveSession =
    deps.getSession ?? ((headers: Headers) => auth.api.getSession({ headers }));

  let session: Session | null;
  try {
    session = await resolveSession(request.headers);
  } catch {
    return jsonErrorResponse(401, "UNAUTHORIZED", "Authentication required");
  }

  if (!session?.user) {
    return jsonErrorResponse(401, "UNAUTHORIZED", "Authentication required");
  }

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > MAX_MULTIPART_BODY_BYTES
    ) {
      return jsonErrorResponse(
        400,
        "BAD_REQUEST",
        "Uploaded ZIP exceeds the 10 MiB upload limit",
        "file",
      );
    }
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      "Request must use multipart/form-data",
      "file",
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      "Invalid multipart/form-data payload",
      "file",
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof Blob)) {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      'Missing required "file" upload field',
      "file",
    );
  }

  if (fileEntry.size === 0) {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      "Uploaded ZIP file is empty",
      "file",
    );
  }

  if (fileEntry.size > MAX_ZIP_UPLOAD_BYTES) {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      "Uploaded ZIP exceeds the 10 MiB upload limit",
      "file",
    );
  }

  const rawVersion = formData.get("version");
  if (rawVersion !== null && typeof rawVersion !== "string") {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      'Form field "version" must be a string',
      "version",
    );
  }
  const trimmedVersion = rawVersion?.trim();
  const version =
    trimmedVersion && trimmedVersion.length > 0 ? trimmedVersion : undefined;

  const rawChangelog = formData.get("changelog");
  if (rawChangelog !== null && typeof rawChangelog !== "string") {
    return jsonErrorResponse(
      400,
      "BAD_REQUEST",
      'Form field "changelog" must be a string',
      "changelog",
    );
  }
  const changelog = rawChangelog ?? undefined;

  const actor: WriteActor = {
    userId: session.user.id,
    role: resolveUserRole(session.user.role),
  };

  try {
    const zipBytes = await readBoundedBlobBytes(
      fileEntry,
      MAX_ZIP_UPLOAD_BYTES,
    );
    const result = await importDraftZip(
      deps.db ?? db,
      deps.blobStore ?? getDefaultBlobStore(),
      actor,
      {
        slug: params.slug,
        zipBytes,
        version,
        changelog,
      },
    );

    return Response.json(
      {
        draft: result.draft,
        files: result.files,
      },
      { status: 200 },
    );
  } catch (error) {
    if (error instanceof SkillboxError) {
      return jsonErrorResponse(
        ERROR_STATUS_BY_CODE[error.code],
        error.code,
        error.message,
        error.field,
      );
    }
    if (error instanceof PackageValidationError) {
      return jsonErrorResponse(400, "BAD_REQUEST", error.message, error.field);
    }
    console.error("[import-zip] Unexpected error:", error);
    return jsonErrorResponse(
      500,
      "INTERNAL_SERVER_ERROR",
      "Internal server error",
    );
  }
}
