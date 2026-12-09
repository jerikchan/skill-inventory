import { relations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  char,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified")
    .$defaultFn(() => false)
    .notNull(),
  image: text("image"),
  role: text("role").$type<"user" | "admin">().notNull().default("user"),
  createdAt: timestamp("created_at")
    .$defaultFn(() => /* @__PURE__ */ new Date())
    .notNull(),
  updatedAt: timestamp("updated_at")
    .$defaultFn(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").$defaultFn(
    () => /* @__PURE__ */ new Date(),
  ),
  updatedAt: timestamp("updated_at").$defaultFn(
    () => /* @__PURE__ */ new Date(),
  ),
});

export const userRelations = relations(user, ({ many }) => ({
  account: many(account),
  session: many(session),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, { fields: [account.userId], references: [user.id] }),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, { fields: [session.userId], references: [user.id] }),
}));

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const skills = pgTable("skills", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  displayName: varchar("display_name", { length: 120 }).notNull(),
  description: varchar("description", { length: 1024 }).notNull().default(""),
  status: varchar("status", { length: 16 })
    .$type<"active" | "archived">()
    .notNull()
    .default("active"),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  archivedAt: timestamptz("archived_at"),
  archivedBy: text("archived_by").references(() => user.id),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});

export const skillMembers = pgTable(
  "skill_members",
  {
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
    role: varchar("role", { length: 16 })
      .$type<"owner" | "collaborator">()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.skillId, t.userId] }),
    index("skill_members_user_id_idx").on(t.userId),
  ],
);

export const skillVersions = pgTable(
  "skill_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 32 }),
    status: varchar("status", { length: 16 })
      .$type<"draft" | "published" | "deprecated">()
      .notNull(),
    changelog: text("changelog").notNull().default(""),
    packageHash: varchar("package_hash", { length: 71 }),
    frontmatter: jsonb("frontmatter").$type<Record<string, unknown>>().notNull(),
    fileCount: integer("file_count").notNull().default(0),
    totalBytes: integer("total_bytes").notNull().default(0),
    draftOwnerId: text("draft_owner_id").references(() => user.id),
    publishedBy: text("published_by").references(() => user.id),
    publishedAt: timestamptz("published_at"),
    deprecatedBy: text("deprecated_by").references(() => user.id),
    deprecatedAt: timestamptz("deprecated_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("skill_versions_one_draft_per_skill_idx")
      .on(t.skillId)
      .where(sql`${t.status} = 'draft'`),
    uniqueIndex("skill_versions_skill_id_version_idx")
      .on(t.skillId, t.version)
      .where(sql`${t.version} is not null`),
  ],
);

export const blobs = pgTable("blobs", {
  sha256: char("sha256", { length: 64 }).primaryKey(),
  sizeBytes: integer("size_bytes").notNull(),
  objectKey: text("object_key").notNull().unique(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});

export const skillVersionFiles = pgTable(
  "skill_version_files",
  {
    versionId: uuid("version_id")
      .notNull()
      .references(() => skillVersions.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    mode: varchar("mode", { length: 4 }).$type<"0644" | "0755">().notNull(),
    blobSha256: char("blob_sha256", { length: 64 })
      .notNull()
      .references(() => blobs.sha256),
    sizeBytes: integer("size_bytes").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.versionId, t.path] }),
    index("skill_version_files_blob_sha256_idx").on(t.blobSha256),
  ],
);

export const skillChannels = pgTable(
  "skill_channels",
  {
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 32 }).$type<"latest">().notNull(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => skillVersions.id),
    updatedBy: text("updated_by")
      .notNull()
      .references(() => user.id),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.skillId, t.name] })],
);

export const tags = pgTable("tags", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 32 }).notNull().unique(),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});

export const skillTags = pgTable(
  "skill_tags",
  {
    skillId: uuid("skill_id")
      .notNull()
      .references(() => skills.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.skillId, t.tagId] })],
);

export const personalAccessTokens = pgTable("personal_access_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 80 }).notNull(),
  tokenPrefix: varchar("token_prefix", { length: 16 }).notNull(),
  tokenHash: char("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamptz("expires_at"),
  revokedAt: timestamptz("revoked_at"),
  revokedBy: text("revoked_by").references(() => user.id),
  lastUsedAt: timestamptz("last_used_at"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});

export const auditLogs = pgTable("audit_logs", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  actorId: text("actor_id")
    .notNull()
    .references(() => user.id),
  action: varchar("action", { length: 64 }).notNull(),
  targetType: varchar("target_type", { length: 32 }).notNull(),
  targetId: text("target_id").notNull(),
  beforeState: jsonb("before_state"),
  afterState: jsonb("after_state"),
  createdAt: timestamptz("created_at").notNull().defaultNow(),
});
