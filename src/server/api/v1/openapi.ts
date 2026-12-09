export interface OpenApiDocument {
  readonly openapi: "3.1.0";
  readonly info: {
    readonly title: string;
    readonly version: string;
    readonly description: string;
  };
  readonly servers: readonly {
    readonly url: string;
    readonly description: string;
  }[];
  readonly tags: readonly {
    readonly name: string;
    readonly description: string;
  }[];
  readonly paths: Record<string, unknown>;
  readonly components: Record<string, unknown>;
}

const ERROR_RESPONSES = {
  "400": {
    description: "Invalid request parameters",
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ErrorResponse" },
      },
    },
  },
  "401": {
    description:
      "Missing, invalid, expired, or revoked authentication credentials",
    headers: {
      "WWW-Authenticate": {
        schema: { type: "string" },
        description: "Authentication challenge header",
      },
    },
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ErrorResponse" },
      },
    },
  },
  "404": {
    description: "Requested skill, published version, or file was not found",
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ErrorResponse" },
      },
    },
  },
} as const;

const READ_SECURITY = [{ bearerAuth: [] }, { sessionCookie: [] }] as const;

export function buildOpenApiSpec(): OpenApiDocument {
  return {
    openapi: "3.1.0",
    info: {
      title: "Skillbox Read-Only API",
      version: "1.0.0",
      description:
        "Read-only HTTP API for discovering and fetching immutable published Agent Skill packages from Skillbox (skbox). Supports Personal Access Tokens (skbox_pat_*), Better Auth session cookies, and optional anonymous read access when ALLOW_ANONYMOUS_READ=true.",
    },
    servers: [
      {
        url: "/",
        description: "Current Skillbox server",
      },
    ],
    tags: [
      {
        name: "Skills",
        description:
          "Discover and fetch published skills, manifests, files, and archives",
      },
      {
        name: "Discovery",
        description: "OpenAPI contract metadata",
      },
    ],
    paths: {
      "/api/v1/skills": {
        get: {
          operationId: "listPublishedSkills",
          summary: "List and search published skills",
          description:
            "Returns a paginated list of published skills. Draft-only skills are excluded, and archived skills are hidden unless includeArchived=true.",
          tags: ["Skills"],
          security: READ_SECURITY,
          parameters: [
            {
              name: "q",
              in: "query",
              required: false,
              description:
                "Case-insensitive search across display name, slug, description, tags, and owners.",
              schema: { type: "string" },
            },
            {
              name: "tag",
              in: "query",
              required: false,
              description: "Filter by exact normalized tag name.",
              schema: { type: "string" },
            },
            {
              name: "owner",
              in: "query",
              required: false,
              description: "Filter by owner user ID, email, or name substring.",
              schema: { type: "string" },
            },
            {
              name: "includeArchived",
              in: "query",
              required: false,
              description: "Include archived skills when set to true.",
              schema: {
                type: "string",
                enum: ["true", "false"],
                default: "false",
              },
            },
            {
              name: "page",
              in: "query",
              required: false,
              description: "1-based page number.",
              schema: { type: "integer", minimum: 1, default: 1 },
            },
            {
              name: "limit",
              in: "query",
              required: false,
              description: "Maximum items per page (1 to 100).",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 20,
              },
            },
          ],
          responses: {
            "200": {
              description: "Paginated list of published skills",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/SkillListResponse" },
                },
              },
            },
            "400": ERROR_RESPONSES["400"],
            "401": ERROR_RESPONSES["401"],
          },
        },
      },
      "/api/v1/skills/{slug}": {
        get: {
          operationId: "getPublishedSkill",
          summary: "Get published skill metadata and released versions",
          description:
            "Returns skill metadata, status, tags, channel pointers (latest), and all published or deprecated versions. Never exposes drafts or unpublished skills.",
          tags: ["Skills"],
          security: READ_SECURITY,
          parameters: [{ $ref: "#/components/parameters/SkillSlug" }],
          responses: {
            "200": {
              description: "Skill metadata and released version summaries",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/SkillDetailResponse" },
                },
              },
            },
            "400": ERROR_RESPONSES["400"],
            "401": ERROR_RESPONSES["401"],
            "404": ERROR_RESPONSES["404"],
          },
        },
      },
      "/api/v1/skills/{slug}/versions/{ref}": {
        get: {
          operationId: "getSkillVersionManifest",
          summary: "Get manifest for a published version or latest channel",
          description:
            "Returns the deterministic manifest, parsed SKILL.md frontmatter, packageHash, and file metadata for a specific 3-part Semver version or the latest channel. Requesting latest returns the exact same JSON body as requesting its resolved Semver.",
          tags: ["Skills"],
          security: READ_SECURITY,
          parameters: [
            { $ref: "#/components/parameters/SkillSlug" },
            { $ref: "#/components/parameters/VersionRef" },
          ],
          responses: {
            "200": {
              description: "Published version manifest",
              headers: {
                "Cache-Control": {
                  $ref: "#/components/headers/CacheControl",
                },
                "X-Skill-Version": {
                  $ref: "#/components/headers/XSkillVersion",
                },
                "X-Skill-Version-Status": {
                  $ref: "#/components/headers/XSkillVersionStatus",
                },
                "X-Skill-Status": {
                  $ref: "#/components/headers/XSkillStatus",
                },
              },
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/VersionManifestResponse",
                  },
                },
              },
            },
            "400": ERROR_RESPONSES["400"],
            "401": ERROR_RESPONSES["401"],
            "404": ERROR_RESPONSES["404"],
          },
        },
      },
      "/api/v1/skills/{slug}/versions/{ref}/files/{path}": {
        get: {
          operationId: "getSkillVersionFile",
          summary: "Fetch raw bytes of a single file in a published version",
          description:
            "Returns exact raw bytes without text re-encoding. Exact Semver references include strong ETag and immutable caching headers; latest uses Cache-Control: no-cache. Supports conditional If-None-Match requests returning 304 Not Modified.",
          tags: ["Skills"],
          security: READ_SECURITY,
          parameters: [
            { $ref: "#/components/parameters/SkillSlug" },
            { $ref: "#/components/parameters/VersionRef" },
            {
              name: "path",
              in: "path",
              required: true,
              description:
                "Relative POSIX file path within the skill package (e.g. SKILL.md or scripts/run.sh).",
              schema: { type: "string", minLength: 1 },
            },
            {
              name: "If-None-Match",
              in: "header",
              required: false,
              description:
                "Conditional ETag header to receive 304 Not Modified.",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Raw file bytes",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Cache-Control": {
                  $ref: "#/components/headers/CacheControl",
                },
                "X-Skill-Version": {
                  $ref: "#/components/headers/XSkillVersion",
                },
                "X-Skill-Version-Status": {
                  $ref: "#/components/headers/XSkillVersionStatus",
                },
                "X-Skill-Status": {
                  $ref: "#/components/headers/XSkillStatus",
                },
                "X-Skill-File-Mode": {
                  $ref: "#/components/headers/XSkillFileMode",
                },
              },
              content: {
                "application/octet-stream": {
                  schema: {
                    type: "string",
                    contentEncoding: "binary",
                  },
                },
              },
            },
            "304": {
              description: "Not Modified (ETag matched If-None-Match)",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Cache-Control": {
                  $ref: "#/components/headers/CacheControl",
                },
                "X-Skill-Version": {
                  $ref: "#/components/headers/XSkillVersion",
                },
                "X-Skill-Version-Status": {
                  $ref: "#/components/headers/XSkillVersionStatus",
                },
                "X-Skill-Status": {
                  $ref: "#/components/headers/XSkillStatus",
                },
                "X-Skill-File-Mode": {
                  $ref: "#/components/headers/XSkillFileMode",
                },
              },
            },
            "400": ERROR_RESPONSES["400"],
            "401": ERROR_RESPONSES["401"],
            "404": ERROR_RESPONSES["404"],
          },
        },
      },
      "/api/v1/skills/{slug}/versions/{ref}/archive.zip": {
        get: {
          operationId: "downloadSkillVersionArchive",
          summary: "Download a published skill version as a ZIP archive",
          description:
            "Downloads the full skill package as a deterministic ZIP archive preserving POSIX file modes (0644 or 0755) and returns X-Skill-Package-Hash for verification.",
          tags: ["Skills"],
          security: READ_SECURITY,
          parameters: [
            { $ref: "#/components/parameters/SkillSlug" },
            { $ref: "#/components/parameters/VersionRef" },
            {
              name: "If-None-Match",
              in: "header",
              required: false,
              description:
                "Conditional ETag header to receive 304 Not Modified.",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Skill version ZIP archive",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Cache-Control": {
                  $ref: "#/components/headers/CacheControl",
                },
                "Content-Disposition": {
                  description: "Attachment filename for the downloaded archive",
                  schema: { type: "string" },
                },
                "X-Skill-Package-Hash": {
                  $ref: "#/components/headers/XSkillPackageHash",
                },
                "X-Skill-Version": {
                  $ref: "#/components/headers/XSkillVersion",
                },
                "X-Skill-Version-Status": {
                  $ref: "#/components/headers/XSkillVersionStatus",
                },
                "X-Skill-Status": {
                  $ref: "#/components/headers/XSkillStatus",
                },
              },
              content: {
                "application/zip": {
                  schema: {
                    type: "string",
                    contentEncoding: "binary",
                  },
                },
              },
            },
            "304": {
              description: "Not Modified (ETag matched If-None-Match)",
              headers: {
                ETag: { $ref: "#/components/headers/ETag" },
                "Cache-Control": {
                  $ref: "#/components/headers/CacheControl",
                },
                "X-Skill-Package-Hash": {
                  $ref: "#/components/headers/XSkillPackageHash",
                },
                "X-Skill-Version": {
                  $ref: "#/components/headers/XSkillVersion",
                },
                "X-Skill-Version-Status": {
                  $ref: "#/components/headers/XSkillVersionStatus",
                },
                "X-Skill-Status": {
                  $ref: "#/components/headers/XSkillStatus",
                },
              },
            },
            "400": ERROR_RESPONSES["400"],
            "401": ERROR_RESPONSES["401"],
            "404": ERROR_RESPONSES["404"],
          },
        },
      },
      "/api/v1/openapi.json": {
        get: {
          operationId: "getOpenApiSpec",
          summary: "Get the OpenAPI 3.1 specification document",
          description:
            "Returns the OpenAPI 3.1.0 JSON schema for all /api/v1 read-only endpoints.",
          tags: ["Discovery"],
          security: [],
          responses: {
            "200": {
              description: "OpenAPI 3.1.0 specification JSON",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    additionalProperties: true,
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "skbox_pat_<token>",
          description:
            "Read-only Personal Access Token prefixed with skbox_pat_.",
        },
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
          description: "Better Auth browser session cookie.",
        },
      },
      parameters: {
        SkillSlug: {
          name: "slug",
          in: "path",
          required: true,
          description:
            "Unique skill slug (1-64 lowercase alphanumeric characters separated by single hyphens).",
          schema: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            pattern: "^[a-z0-9]+(?:-[a-z0-9]+)*$",
          },
        },
        VersionRef: {
          name: "ref",
          in: "path",
          required: true,
          description:
            'Either the channel pointer "latest" or an exact 3-part Semver (e.g. 1.2.0).',
          schema: {
            type: "string",
            pattern:
              "^(?:latest|(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*))$",
          },
        },
      },
      headers: {
        ETag: {
          description:
            "Strong entity tag containing the file SHA-256 hex digest or package hash.",
          schema: { type: "string" },
        },
        CacheControl: {
          description:
            'Immutable long-lived caching for exact Semver refs ("public, max-age=31536000, immutable") and "no-cache" for mutable refs ("latest" and manifests).',
          schema: { type: "string" },
        },
        XSkillVersion: {
          description: "Resolved 3-part Semver version.",
          schema: { type: "string" },
        },
        XSkillVersionStatus: {
          description: "Release status of the resolved version.",
          schema: { type: "string", enum: ["published", "deprecated"] },
        },
        XSkillStatus: {
          description: "Lifecycle status of the skill.",
          schema: { type: "string", enum: ["active", "archived"] },
        },
        XSkillFileMode: {
          description: "POSIX file permission mode preserved in the package.",
          schema: { type: "string", enum: ["0644", "0755"] },
        },
        XSkillPackageHash: {
          description:
            "Deterministic skbox-v1 package hash in the form sha256:<64-lowercase-hex>.",
          schema: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
        },
      },
      schemas: {
        ErrorResponse: {
          type: "object",
          required: ["error"],
          properties: {
            error: {
              type: "object",
              required: ["code", "message"],
              properties: {
                code: {
                  type: "string",
                  enum: [
                    "UNAUTHORIZED",
                    "FORBIDDEN",
                    "NOT_FOUND",
                    "BAD_REQUEST",
                    "CONFLICT",
                    "METHOD_NOT_ALLOWED",
                    "INTERNAL_ERROR",
                  ],
                },
                message: { type: "string" },
              },
            },
          },
        },
        SkillSummary: {
          type: "object",
          required: [
            "slug",
            "displayName",
            "description",
            "status",
            "tags",
            "latestVersion",
            "latestPackageHash",
            "latestPublishedAt",
            "updatedAt",
            "archivedAt",
          ],
          properties: {
            slug: { type: "string" },
            displayName: { type: "string" },
            description: { type: "string" },
            status: { type: "string", enum: ["active", "archived"] },
            tags: { type: "array", items: { type: "string" } },
            latestVersion: { type: ["string", "null"] },
            latestPackageHash: { type: ["string", "null"] },
            latestPublishedAt: {
              type: ["string", "null"],
              format: "date-time",
            },
            updatedAt: { type: "string", format: "date-time" },
            archivedAt: { type: ["string", "null"], format: "date-time" },
          },
        },
        SkillListResponse: {
          type: "object",
          required: ["items", "total", "page", "limit"],
          properties: {
            items: {
              type: "array",
              items: { $ref: "#/components/schemas/SkillSummary" },
            },
            total: { type: "integer", minimum: 0 },
            page: { type: "integer", minimum: 1 },
            limit: { type: "integer", minimum: 1, maximum: 100 },
          },
        },
        PublishedVersionSummary: {
          type: "object",
          required: [
            "version",
            "status",
            "changelog",
            "packageHash",
            "fileCount",
            "totalBytes",
            "publishedAt",
            "deprecatedAt",
          ],
          properties: {
            version: { type: "string" },
            status: { type: "string", enum: ["published", "deprecated"] },
            changelog: { type: "string" },
            packageHash: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
            fileCount: { type: "integer", minimum: 1 },
            totalBytes: { type: "integer", minimum: 0 },
            publishedAt: { type: "string", format: "date-time" },
            deprecatedAt: { type: ["string", "null"], format: "date-time" },
          },
        },
        SkillDetailResponse: {
          type: "object",
          required: [
            "slug",
            "displayName",
            "description",
            "status",
            "tags",
            "channels",
            "versions",
            "createdAt",
            "updatedAt",
            "archivedAt",
          ],
          properties: {
            slug: { type: "string" },
            displayName: { type: "string" },
            description: { type: "string" },
            status: { type: "string", enum: ["active", "archived"] },
            tags: { type: "array", items: { type: "string" } },
            channels: {
              type: "object",
              required: ["latest"],
              properties: {
                latest: { type: ["string", "null"] },
              },
            },
            versions: {
              type: "array",
              items: { $ref: "#/components/schemas/PublishedVersionSummary" },
            },
            createdAt: { type: "string", format: "date-time" },
            updatedAt: { type: "string", format: "date-time" },
            archivedAt: { type: ["string", "null"], format: "date-time" },
          },
        },
        PackageFileMetadata: {
          type: "object",
          required: ["path", "mode", "sizeBytes", "sha256"],
          properties: {
            path: { type: "string" },
            mode: { type: "string", enum: ["0644", "0755"] },
            sizeBytes: { type: "integer", minimum: 0 },
            sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
          },
        },
        VersionManifestResponse: {
          type: "object",
          required: [
            "slug",
            "version",
            "status",
            "skillStatus",
            "packageHash",
            "frontmatter",
            "changelog",
            "fileCount",
            "totalBytes",
            "publishedAt",
            "deprecatedAt",
            "files",
          ],
          properties: {
            slug: { type: "string" },
            version: { type: "string" },
            status: { type: "string", enum: ["published", "deprecated"] },
            skillStatus: { type: "string", enum: ["active", "archived"] },
            packageHash: { type: "string", pattern: "^sha256:[0-9a-f]{64}$" },
            frontmatter: {
              type: "object",
              additionalProperties: true,
            },
            changelog: { type: "string" },
            fileCount: { type: "integer", minimum: 1 },
            totalBytes: { type: "integer", minimum: 0 },
            publishedAt: { type: "string", format: "date-time" },
            deprecatedAt: { type: ["string", "null"], format: "date-time" },
            files: {
              type: "array",
              items: { $ref: "#/components/schemas/PackageFileMetadata" },
            },
          },
        },
      },
    },
  };
}
