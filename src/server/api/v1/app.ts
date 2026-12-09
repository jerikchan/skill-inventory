import { Hono } from "hono";

import {
  badRequest,
  exportPublishedVersionZip,
  getPublishedVersionFile,
  getPublishedVersionManifest,
  getSkillBySlug,
  listSkills,
} from "~/server/skills/services";
import { createReadAuthMiddleware } from "./auth";
import { handleV1Error, handleV1NotFound, jsonError } from "./errors";
import { buildOpenApiSpec } from "./openapi";
import type { V1AppDeps, V1Env } from "./types";

const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const NO_CACHE_CONTROL = "no-cache";
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const STRICT_DIGITS_RE = /^\d+$/;
const OPENAPI_DOCUMENT = buildOpenApiSpec();

function parseBooleanQuery(
  raw: string | undefined,
  name: string,
  defaultValue: boolean,
): boolean {
  if (raw === undefined || raw === "") return defaultValue;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw badRequest(`Query parameter "${name}" must be "true" or "false"`, name);
}

function parseIntegerQuery(
  raw: string | undefined,
  name: string,
  defaultValue: number,
  min: number,
  max?: number,
): number {
  if (raw === undefined || raw === "") return defaultValue;
  if (!STRICT_DIGITS_RE.test(raw)) {
    throw badRequest(`Query parameter "${name}" must be an integer`, name);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < min) {
    throw badRequest(
      `Query parameter "${name}" must be an integer >= ${min}`,
      name,
    );
  }
  if (max !== undefined && value > max) {
    throw badRequest(
      `Query parameter "${name}" must be an integer between ${min} and ${max}`,
      name,
    );
  }
  return value;
}

function parseOptionalStringQuery(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function formatStrongEtag(value: string): string {
  return `"${value}"`;
}

function matchesIfNoneMatch(
  headerValue: string | undefined,
  etag: string,
): boolean {
  if (!headerValue) return false;
  for (const part of headerValue.split(",")) {
    const candidate = part.trim();
    if (candidate === "*") return true;
    const normalized = candidate.startsWith("W/")
      ? candidate.slice(2).trim()
      : candidate;
    if (normalized === etag) return true;
  }
  return false;
}

function toResponseBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes as Uint8Array<ArrayBuffer>;
  }
  return new Uint8Array(bytes);
}

export function createV1App(deps: V1AppDeps): Hono<V1Env> {
  const app = new Hono<V1Env>().basePath("/api/v1");

  app.onError((c) => handleV1Error(c.error));
  app.notFound(() => handleV1NotFound());

  app.use("*", async (c, next) => {
    if (!READ_METHODS.has(c.req.method)) {
      return jsonError(
        405,
        "METHOD_NOT_ALLOWED",
        "Method not allowed; /api/v1 is read-only",
        { Allow: "GET, HEAD, OPTIONS" },
      );
    }
    if (c.req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: { Allow: "GET, HEAD, OPTIONS" },
      });
    }
    await next();
  });

  app.get("/openapi.json", (c) => {
    c.header("Cache-Control", "public, max-age=300");
    return c.json(OPENAPI_DOCUMENT);
  });

  const readAuth = createReadAuthMiddleware(deps);
  app.use("/skills", readAuth);
  app.use("/skills/*", readAuth);

  app.get("/skills", async (c) => {
    const principal = c.get("principal");
    const q = parseOptionalStringQuery(c.req.query("q"));
    const tag = parseOptionalStringQuery(c.req.query("tag"));
    const owner = parseOptionalStringQuery(c.req.query("owner"));
    const includeArchived = parseBooleanQuery(
      c.req.query("includeArchived"),
      "includeArchived",
      false,
    );
    const page = parseIntegerQuery(c.req.query("page"), "page", 1, 1);
    const limit = parseIntegerQuery(c.req.query("limit"), "limit", 20, 1, 100);

    const result = await listSkills(deps.db, principal, {
      q,
      tag,
      owner,
      includeArchived,
      publishedOnly: true,
      page,
      limit,
    });

    c.header("Cache-Control", NO_CACHE_CONTROL);
    return c.json({
      items: result.items.map((item) => ({
        slug: item.slug,
        displayName: item.displayName,
        description: item.description,
        status: item.status,
        tags: item.tags,
        latestVersion: item.latestVersion,
        latestPackageHash: item.latestPackageHash,
        latestPublishedAt: item.latestPublishedAt?.toISOString() ?? null,
        updatedAt: item.updatedAt.toISOString(),
        archivedAt: item.archivedAt?.toISOString() ?? null,
      })),
      total: result.total,
      page: result.page,
      limit: result.limit,
    });
  });

  app.get("/skills/:slug", async (c) => {
    const slug = c.req.param("slug");
    // Enforce published-only visibility on /api/v1 even for authenticated skill members.
    const detail = await getSkillBySlug(
      deps.db,
      { kind: "anonymous" },
      {
        slug,
        includeDraft: false,
      },
    );

    c.header("Cache-Control", NO_CACHE_CONTROL);
    return c.json({
      slug: detail.slug,
      displayName: detail.displayName,
      description: detail.description,
      status: detail.status,
      tags: detail.tags,
      channels: {
        latest: detail.channels.latest,
      },
      versions: detail.versions.map((version) => ({
        version: version.version,
        status: version.status,
        changelog: version.changelog,
        packageHash: version.packageHash,
        fileCount: version.fileCount,
        totalBytes: version.totalBytes,
        publishedAt: version.publishedAt.toISOString(),
        deprecatedAt: version.deprecatedAt?.toISOString() ?? null,
      })),
      createdAt: detail.createdAt.toISOString(),
      updatedAt: detail.updatedAt.toISOString(),
      archivedAt: detail.archivedAt?.toISOString() ?? null,
    });
  });

  app.get("/skills/:slug/versions/:ref", async (c) => {
    const slug = c.req.param("slug");
    const ref = c.req.param("ref");

    const manifest = await getPublishedVersionManifest(deps.db, { slug, ref });

    c.header("Cache-Control", NO_CACHE_CONTROL);
    c.header("X-Skill-Version", manifest.version);
    c.header("X-Skill-Version-Status", manifest.status);
    c.header("X-Skill-Status", manifest.skillStatus);

    return c.json({
      slug: manifest.slug,
      version: manifest.version,
      status: manifest.status,
      skillStatus: manifest.skillStatus,
      packageHash: manifest.packageHash,
      frontmatter: manifest.frontmatter,
      changelog: manifest.changelog,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalBytes,
      publishedAt: manifest.publishedAt.toISOString(),
      deprecatedAt: manifest.deprecatedAt?.toISOString() ?? null,
      files: manifest.files.map((file) => ({
        path: file.path,
        mode: file.mode,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      })),
    });
  });

  app.get("/skills/:slug/versions/:ref/files/:filePath{.+}", async (c) => {
    const slug = c.req.param("slug");
    const ref = c.req.param("ref");
    const path = c.req.param("filePath");

    const file = await getPublishedVersionFile(deps.db, deps.blobStore, {
      slug,
      ref,
      path,
    });

    const etag = formatStrongEtag(file.sha256);
    const cacheControl = file.isLatestRef
      ? NO_CACHE_CONTROL
      : IMMUTABLE_CACHE_CONTROL;

    const baseHeaders: Record<string, string> = {
      ETag: etag,
      "Cache-Control": cacheControl,
      "X-Skill-Version": file.resolvedVersion,
      "X-Skill-Version-Status": file.versionStatus,
      "X-Skill-Status": file.skillStatus,
      "X-Skill-File-Mode": file.mode,
    };

    if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
      return new Response(null, {
        status: 304,
        headers: baseHeaders,
      });
    }

    const headers: Record<string, string> = {
      ...baseHeaders,
      "Content-Type": "application/octet-stream",
      "Content-Length": String(file.bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
    };

    return new Response(
      c.req.method === "HEAD" ? null : toResponseBytes(file.bytes),
      {
        status: 200,
        headers,
      },
    );
  });

  app.get("/skills/:slug/versions/:ref/archive.zip", async (c) => {
    const slug = c.req.param("slug");
    const ref = c.req.param("ref");

    const exported = await exportPublishedVersionZip(deps.db, deps.blobStore, {
      slug,
      ref,
    });

    const etag = formatStrongEtag(exported.packageHash);
    const cacheControl = exported.isLatestRef
      ? NO_CACHE_CONTROL
      : IMMUTABLE_CACHE_CONTROL;

    const baseHeaders: Record<string, string> = {
      ETag: etag,
      "Cache-Control": cacheControl,
      "X-Skill-Package-Hash": exported.packageHash,
      "X-Skill-Version": exported.resolvedVersion,
      "X-Skill-Version-Status": exported.versionStatus,
      "X-Skill-Status": exported.skillStatus,
    };

    if (matchesIfNoneMatch(c.req.header("if-none-match"), etag)) {
      return new Response(null, {
        status: 304,
        headers: baseHeaders,
      });
    }

    const headers: Record<string, string> = {
      ...baseHeaders,
      "Content-Type": "application/zip",
      "Content-Length": String(exported.zipBytes.byteLength),
      "Content-Disposition": `attachment; filename="${slug}-${exported.resolvedVersion}.zip"`,
      "X-Content-Type-Options": "nosniff",
    };

    return new Response(
      c.req.method === "HEAD" ? null : toResponseBytes(exported.zipBytes),
      {
        status: 200,
        headers,
      },
    );
  });

  return app;
}
