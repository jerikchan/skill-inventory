# Skillbox (`skbox`) 架构与技术设计

版本 v1.0（2026-12-09）。本设计对应需求文档 [requirements.md](./requirements.md) v0.5，覆盖一期原型（MVP）的模块边界、类型系统、数据库模型、对象存储、权限边界和接口契约。

## 1. 变更波及范围与先删后建清单

在构建新系统前，先移除所有遗留演示代码与旧表，避免新旧两套模型并存。

### 待删除的遗留文件与表
- 路由与接口包括 `src/server/api/routers/post.ts` 和 `src/app/api/skills/[slug]/route.ts`。
- 遗留页面组件为 `src/app/_components/post.tsx`。
- 遗留数据库结构包括 `drizzle/0001_init.sql`、`drizzle/meta/` 中的旧快照，以及 `src/server/db/schema.ts` 中的 `pg-drizzle_post`、`pg-drizzle_skill` 表和 `createTable` 前缀构造器。
- 遗留校验与集成测试包括 `src/server/skills/domain.ts`、`src/server/skills/domain.test.ts` 和 `tests/api.integration.test.ts`（按新契约重写）。

### 受影响的现有系统模块
- `src/server/better-auth/config.ts` 新增首个 Admin 引导 hook 和可选注册白名单校验。
- `src/env.js` 新增引导邮箱、白名单、匿名只读开关和 S3 配置校验。
- `compose.yaml` 新增 MinIO 服务与初始化容器，`Dockerfile` 在启动前执行数据库迁移。
- `src/server/api/root.ts` 注册新 tRPC 路由，`src/app/` 重构 Web 管理台页面并新增 `/api/v1`。

## 2. 架构选型对比（两种形态）

在落盘前对比两种模块与通信边界形态，按三项标准裁决。第一，每份状态只有唯一所有者。第二，每类任务只有唯一做法。第三，调用方需要知道的细节最少。

### 形态 A，纯函数核心、状态独占服务与读写分离（采用）
- **核心层**（`src/server/skills/core/`）由零框架依赖的纯函数构成，负责 frontmatter 解析、路径安全、三段 Semver、ZIP 校验、`skbox-v1` 包哈希和版本差异计算。
- **存储层**（`src/server/skills/storage/`）提供 `BlobStore` 接口与 `S3BlobStore` 实现。
- **领域服务层**（`src/server/skills/services/`）包含 5 个服务，各自独占自己的状态表，不依赖 HTTP 或 tRPC 上下文。
- **传输层**按职责分为三条固定通道：
	- Web 端结构化读写走现有 tRPC v11（复用仓库已配好的 React Query 与端到端类型推导）。
	- 二进制 ZIP 导入固定走 `POST /api/internal/skills/[slug]/draft/import-zip`（受 Session 鉴权，直接流式读取 `multipart/form-data`，避免在 tRPC JSON 中做 base64 编码）。
	- 外部插件与客户端只读协议全部挂载于 `src/app/api/v1/[[...route]]/route.ts`（Hono），附带 OpenAPI 3.1 文档。

### 形态 B，弃用 tRPC，全部读写走 Hono REST 并增加独立 Repository 层
- 将 Web 写操作与只读协议全部收进 Hono REST 路由，并在服务层下再拆一层 Repository 包装 Drizzle 查询。
- **放弃原因。** 仓库已深度集成 tRPC v11 与 React Query，放弃后需要手写前端请求客户端与响应类型，增加维护成本。单应用直接由领域服务持有 Drizzle 事务已足够清晰，额外的 Repository 层只增加透传样板。

### 架构总览（形态 A）

```mermaid
flowchart LR
	Web["Web 管理台 (Next.js App Router)"] --> TRPC["tRPC 接口 (/api/trpc)"]
	Web --> Upload["ZIP 导入端点 (/api/internal/skills/:slug/draft/import-zip)"]
	Plugin["内部插件或 Agent 客户端"] --> API["只读 REST API (/api/v1, Hono)"]
	TRPC --> Auth["Session 认证"]
	Upload --> Auth
	API --> ReadAuth["PAT、Session 或匿名开关认证"]
	Auth --> Services["领域服务层 (Skill、Member、Tag、PAT、Audit)"]
	ReadAuth --> Services
	Services --> Core["纯函数核心层 (src/server/skills/core)"]
	Services --> PG["PostgreSQL (Drizzle ORM)"]
	Services --> S3["BlobStore (MinIO 或 S3)"]
```

## 3. 核心类型与函数签名

所有外部输入（HTTP 参数、表单、ZIP 条目、YAML、环境变量）必须在边界解析为品牌类型或判别联合。内部领域逻辑信任这些类型，不再重复做空值或格式兜底。

### 3.1 品牌原语与解析边界（`src/server/skills/core/types.ts`）

```ts
export type Brand<T, Name extends string> = T & { readonly __brand: Name };

export type Slug = Brand<string, "Slug">;
export type Semver = Brand<string, "Semver">;
export type Sha256Hex = Brand<string, "Sha256Hex">;
export type PackageHash = Brand<`sha256:${string}`, "PackageHash">;
export type RelativePosixPath = Brand<string, "RelativePosixPath">;
export type FileMode = "0644" | "0755";
export type RawPatToken = Brand<`skbox_pat_${string}`, "RawPatToken">;
```

每个品牌类型都由对应的解析函数（如 `parseSlug(input: unknown): Slug`、`parseSemver(input: unknown): Semver`、`parseRelativePosixPath(input: unknown): RelativePosixPath`）在校验通过后返回，禁止在业务代码中用 `as` 强转构造。

### 3.2 判别联合（使非法状态不可表示）

```ts
export type ReadPrincipal =
	| { readonly kind: "user"; readonly userId: string; readonly role: "user" | "admin" }
	| { readonly kind: "pat"; readonly tokenId: string; readonly userId: string }
	| { readonly kind: "anonymous" };

export type WriteActor = {
	readonly userId: string;
	readonly role: "user" | "admin";
};

export type SkillLifecycle =
	| { readonly status: "active" }
	| { readonly status: "archived"; readonly archivedAt: Date; readonly archivedBy: string };

export type SkillVersionModel =
	| {
			readonly status: "draft";
			readonly id: string;
			readonly skillId: string;
			readonly version: Semver | null;
			readonly draftOwnerId: string;
			readonly packageHash: null;
	  }
	| {
			readonly status: "published";
			readonly id: string;
			readonly skillId: string;
			readonly version: Semver;
			readonly packageHash: PackageHash;
			readonly publishedBy: string;
			readonly publishedAt: Date;
	  }
	| {
			readonly status: "deprecated";
			readonly id: string;
			readonly skillId: string;
			readonly version: Semver;
			readonly packageHash: PackageHash;
			readonly publishedBy: string;
			readonly publishedAt: Date;
			readonly deprecatedBy: string;
			readonly deprecatedAt: Date;
	  };
```

### 3.3 核心纯函数与存储边界签名

```ts
export interface PackageFileInput {
	readonly path: string;
	readonly mode: FileMode;
	readonly content: Uint8Array;
}

export interface ValidatedPackageFile {
	readonly path: RelativePosixPath;
	readonly mode: FileMode;
	readonly sha256: Sha256Hex;
	readonly sizeBytes: number;
	readonly content: Uint8Array;
}

export interface ValidatedSkillPackage {
	readonly frontmatter: SkillFrontmatter;
	readonly files: readonly [ValidatedPackageFile, ...ValidatedPackageFile[]];
	readonly totalBytes: number;
	readonly packageHash: PackageHash;
}

export function validateSkillPackage(args: {
	readonly expectedSlug: Slug;
	readonly files: readonly PackageFileInput[];
	readonly limits: PackageLimits;
}): ValidatedSkillPackage;

export function computePackageHash(
	files: readonly Pick<ValidatedPackageFile, "path" | "mode" | "sha256">[],
): PackageHash;

export interface BlobStore {
	put(sha256: Sha256Hex, content: Uint8Array): Promise<string>;
	get(objectKey: string): Promise<Uint8Array>;
	has(objectKey: string): Promise<boolean>;
}
```

## 4. 数据库 Schema 与状态所有权

保留 Better Auth 的 `user`、`session`、`account`、`verification` 四张表，在 `user` 表扩展 `role` 列。其余业务表全部采用清晰无前缀命名，每张表由唯一领域服务负责写入。

```mermaid
erDiagram
	user ||--o{ skill_members : joins
	skills ||--o{ skill_members : has
	skills ||--o{ skill_versions : owns
	skills ||--o| skill_channels : points
	skill_versions ||--o{ skill_version_files : contains
	blobs ||--o{ skill_version_files : stores
	skills ||--o{ skill_tags : tagged
	tags ||--o{ skill_tags : maps
	user ||--o{ personal_access_tokens : owns
	user ||--o{ audit_logs : acts
```

### 表定义与核心不变量

1. **`user`**（认证层拥有）
	- 在现有 Better Auth 列基础上新增 `role text not null default 'user'`（取值 `'user'` 或 `'admin'`）。
	- 首个 Admin 引导在注册 hook 的数据库事务内执行。若配置了 `BOOTSTRAP_ADMIN_EMAIL` 且邮箱匹配，则设为 `'admin'`；若未配置该环境变量且当前表内无记录，则首个注册用户自动成为 `'admin'`。

2. **`skills`**（`skill-service` 拥有）
	- `id uuid primary key default gen_random_uuid()`
	- `slug varchar(64) not null unique`
	- `display_name varchar(120) not null`
	- `description varchar(1024) not null default ''`（随 `latest` 发布或回滚同步更新）
	- `status varchar(16) not null default 'active'`（`'active'` 或 `'archived'`）
	- `created_by text not null references user(id)`
	- `archived_at timestamptz`、`archived_by text references user(id)`
	- `created_at timestamptz not null default now()`、`updated_at timestamptz not null default now()`
	- 二期引入团队时只需新增可空外键 `team_id`，不破坏现有查询。

3. **`skill_members`**（`member-service` 拥有）
	- 联合主键 `(skill_id, user_id)`，索引 `(user_id)`。
	- `role varchar(16) not null`（`'owner'` 或 `'collaborator'`）。
	- 写入事务强制校验每个 `active` 状态的 Skill 至少保留 1 名 `owner`。

4. **`skill_versions`**（`skill-service` 拥有）
	- `id uuid primary key default gen_random_uuid()`
	- `skill_id uuid not null references skills(id) on delete cascade`
	- `version varchar(32)`（草稿可为空，发布时必填）
	- `status varchar(16) not null`（`'draft'`、`'published'` 或 `'deprecated'`）
	- `changelog text not null default ''`
	- `package_hash varchar(71)`（发布时写入，形如 `sha256:<64位小写hex>`）
	- `frontmatter jsonb not null`
	- `file_count integer not null default 0`、`total_bytes integer not null default 0`
	- `draft_owner_id text references user(id)`
	- `published_by text references user(id)`、`published_at timestamptz`
	- `deprecated_by text references user(id)`、`deprecated_at timestamptz`
	- `created_at timestamptz not null default now()`、`updated_at timestamptz not null default now()`
	- **部分唯一索引**：
		- `UNIQUE (skill_id) WHERE status = 'draft'`，在数据库层保证每个 Skill 同一时间最多一个草稿。
		- `UNIQUE (skill_id, version) WHERE version IS NOT NULL`，防止同 Skill 重复版本号。

5. **`blobs`**（`skill-service` 经由 `BlobStore` 拥有）
	- `sha256 char(64) primary key`、`size_bytes integer not null`、`object_key text not null unique`、`created_at timestamptz not null default now()`。

6. **`skill_version_files`**（`skill-service` 拥有）
	- 联合主键 `(version_id, path)`，索引 `(blob_sha256)`。
	- `mode varchar(4) not null`（`'0644'` 或 `'0755'`）、`blob_sha256 char(64) not null references blobs(sha256)`、`size_bytes integer not null`。

7. **`skill_channels`**（`skill-service` 拥有）
	- 联合主键 `(skill_id, name)`（一期 `name` 固定为 `'latest'`）。
	- `version_id uuid not null references skill_versions(id)`、`updated_by text not null references user(id)`、`updated_at timestamptz not null default now()`。

8. **`tags` 与 `skill_tags`**（`tag-service` 拥有）
	- `tags` 含 `id uuid primary key`、`name varchar(32) not null unique`、`created_at timestamptz`。
	- `skill_tags` 联合主键 `(skill_id, tag_id)`，应用层限制单个 Skill 最多 10 个标签。

9. **`personal_access_tokens`**（`pat-service` 拥有）
	- `id uuid primary key default gen_random_uuid()`、`user_id text not null references user(id) on delete cascade`、`name varchar(80) not null`、`token_prefix varchar(16) not null`、`token_hash char(64) not null unique`、`expires_at timestamptz`、`revoked_at timestamptz`、`revoked_by text references user(id)`、`last_used_at timestamptz`、`created_at timestamptz not null default now()`。

10. **`audit_logs`**（`audit-service` 拥有，只追加）
	- `id bigint primary key generated always as identity`、`actor_id text not null references user(id)`、`action varchar(64) not null`、`target_type varchar(32) not null`、`target_id text not null`、`before_state jsonb`、`after_state jsonb`、`created_at timestamptz not null default now()`。

所有数据库行类型直接通过 Drizzle 的 `typeof table.$inferSelect` 推导，不再手写平行接口。

## 5. 包校验、`skbox-v1` 哈希与对象存储协议

### 包校验规则
- 根目录必须包含 `SKILL.md`，且以 YAML frontmatter 开头。`name` 必须等于 Skill 的 `slug`（正则 `^[a-z0-9]+(?:-[a-z0-9]+)*$`，长度 1 到 64），`description` 非空且不超过 1024 字符。`license`、`allowed-tools` 和 `metadata` 原样保留。
- 路径统一使用 POSIX `/` 分隔符和 UTF-8 编码，禁止以 `/` 开头，禁止 `.` 和 `..` 段，禁止空路径段和 NUL 字符，拒绝符号链接和空目录。
- 对所有路径执行 `toLowerCase()` 去重检查，存在大小写冲突则拒绝保存。
- ZIP 解压跳过 `__MACOSX/` 和 `.DS_Store`，其余非法条目整包拒绝。
- 文件内容逐字节原样存储，不做换行符转换。大小上限默认最多 200 个文件、单文件不超过 1 MiB、整包不超过 5 MiB。

### `skbox-v1` 包哈希算法
1. 对包内每个常规文件的原始字节求 `SHA-256`（64 位小写 hex）。
2. 将文件按 `path` 的 UTF-8 字节序（`Buffer.compare`）升序排列。
3. 拼接规范化清单文本：
	```text
	skbox-v1\n
	0644 <file_sha256_1> SKILL.md\n
	0755 <file_sha256_2> scripts/run.sh\n
	```
4. 对清单文本的 UTF-8 字节再求 `SHA-256`，加前缀输出 `sha256:<64位小写hex>`。

### 幂等对象写入顺序
Object Key 格式固定为 `blobs/${sha256.slice(0, 2)}/${sha256}`。每次保存草稿或导入 ZIP 按以下顺序执行，确保数据库永远不会指向不存在的对象：
1. 调用 `validateSkillPackage` 完成全包校验并算出所有文件的 `sha256`。
2. 查询 `blobs` 表，筛出尚未落库的新 `sha256`。
3. 并发调用 `blobStore.put` 上传新文件到 MinIO 或 S3（同键重复上传天然幂等）。
4. 在单个 PostgreSQL 事务内先以 `ON CONFLICT DO NOTHING` 写入 `blobs`，再全量替换草稿的 `skill_version_files`。

## 6. 权限矩阵与认证边界

### 写操作权限矩阵

| 操作 | 普通 User | Collaborator | Owner | Admin |
|---|---|---|---|---|
| 新建 Skill（自动成为 Owner） | 允许 | 允许 | 允许 | 允许 |
| 编辑、废弃或发布自己的草稿 | 拒绝 | 允许 | 允许 | 允许 |
| 接管、废弃或发布他人草稿 | 拒绝 | 拒绝 | 允许 | 允许 |
| 增删该 Skill 的标签 | 拒绝 | 允许 | 允许 | 允许 |
| 回滚 `latest` 或弃用版本 | 拒绝 | 拒绝 | 允许 | 允许 |
| 物理删除未发布 Skill | 拒绝 | 拒绝 | 允许 | 允许 |
| 归档已发布 Skill | 拒绝 | 拒绝 | 允许 | 允许 |
| 管理该 Skill 协作者与 Owner | 拒绝 | 拒绝 | 允许 | 允许 |
| 全局重命名、合并或删除标签 | 拒绝 | 拒绝 | 拒绝 | 允许 |
| 吊销他人 PAT | 拒绝 | 拒绝 | 拒绝 | 允许 |

### 读取与 PAT 认证规则
- `ALLOW_ANONYMOUS_READ=false` 时，`/api/v1` 要求有效的 Better Auth Session 或有效 `Authorization: Bearer skbox_pat_...`，无效、过期或已吊销均返回 `401`。
- `ALLOW_ANONYMOUS_READ=true` 时，`/api/v1` 允许匿名读取已发布版本。
- 草稿在任何配置下均只对该 Skill 的 `Owner`、`Collaborator` 和 `Admin` 可见；其他已登录用户访问草稿返回 `404`。
- PAT 生成 32 字节密码学随机数（base64url）并加前缀 `skbox_pat_`，数据库仅存完整令牌的 `SHA-256` 哈希。`last_used_at` 距上次写入超过 5 分钟才更新一次。PAT 禁止调用任何 tRPC 或写端点。

## 7. 接口契约

### 7.1 只读 HTTP API（`/api/v1`，Hono）

统一错误体为 `{ "error": { "code": "UNAUTHORIZED" | "NOT_FOUND" | "BAD_REQUEST", "message": "..." } }`。

| 方法与路径 | 功能 | 响应与缓存策略 |
|---|---|---|
| `GET /api/v1/skills` | 分页搜索已发布 Skill（参数 `q`、`tag`、`owner`、`includeArchived`、`page`、`limit`） | 返回 `items[]` 与 `total`；默认隐藏已归档 Skill |
| `GET /api/v1/skills/:slug` | 获取 Skill 元数据、渠道与全部已发布版本 | 返回 `slug`、`status`、`tags`、`channels.latest` 和 `versions[]` |
| `GET /api/v1/skills/:slug/versions/:ref` | 获取版本清单（`:ref` 为具体版本号或 `latest`） | 返回 `version`、`status`、`skillStatus`、`packageHash`、`frontmatter` 和 `files[]`（含 `path`、`mode`、`sizeBytes`、`sha256`） |
| `GET /api/v1/skills/:slug/versions/:ref/files/*path` | 读取单文件原始字节 | 具体版本号返回 `ETag` 与 `Cache-Control: public, max-age=31536000, immutable`；`latest` 返回 `Cache-Control: no-cache` |
| `GET /api/v1/skills/:slug/versions/:ref/archive.zip` | 下载整包 ZIP | `Content-Type: application/zip`，响应头附带 `X-Skill-Package-Hash` |
| `GET /api/v1/openapi.json` | 获取 OpenAPI 3.1 规范 | 标准 OpenAPI 3.1 JSON，覆盖全部 `/api/v1` 端点 |

### 7.2 内部写接口（tRPC 与 ZIP 上传）

tRPC 路由（受 Better Auth Session 鉴权，不接受 PAT）：
- `skill` 路由包含 `list`、`getBySlug`、`create`、`saveDraftFiles`、`takeoverDraft`、`discardDraft`、`publishDraft`、`rollbackLatest`、`deprecateVersion`、`archiveSkill`、`deleteUnpublished`、`diffVersions`。
- `member` 路由包含 `list`、`upsert`、`remove`。
- `tag` 路由包含 `listAll`、`setSkillTags`、`adminRename`、`adminMerge`、`adminDelete`。
- `pat` 路由包含 `listMine`、`create`、`revoke`、`adminRevoke`。
- `audit` 路由包含 `listBySkill`、`listAll`。

ZIP 上传端点（受 Better Auth Session 鉴权）：
- `POST /api/internal/skills/[slug]/draft/import-zip` 接收 `multipart/form-data`（字段 `file`），校验后在事务内全量替换草稿文件树，返回更新后的草稿元数据与文件清单。

## 8. Web 页面与环境变量

### 页面路由

| 路由 | 核心职责 |
|---|---|
| `/` | Skill 目录与搜索首页（支持关键词、标签与归档筛选） |
| `/skills/new` | 新建 Skill（输入 `slug` 与展示名，选择模板创建或上传 ZIP） |
| `/skills/[slug]` | 详情页（文件树、渲染后的 `SKILL.md`、版本切换、下载 ZIP、版本差异对比、协作者管理、审计日志） |
| `/skills/[slug]/draft` | 草稿工作台（编辑文件树与可执行位、ZIP 全量导入、实时校验提示、填写版本号并发布） |
| `/settings/tokens` | PAT 管理页（创建并一次性展示令牌、查看使用记录、吊销） |
| `/admin` | 管理员面板（全局标签治理、全站审计日志、代为吊销 PAT） |

### 环境变量与容器拓扑

在 [src/env.js](../src/env.js) 中新增以下服务端环境变量校验：
- `BOOTSTRAP_ADMIN_EMAIL`（可选）用于指定初始 Admin 邮箱。
- `ALLOWED_EMAIL_DOMAINS`（可选）为逗号分隔的允许注册邮箱域名。
- `ALLOWED_GITHUB_ORG`（可选）用于限制允许登录的 GitHub 组织。
- `ALLOW_ANONYMOUS_READ`（默认 `false`）控制 `/api/v1` 是否允许匿名读取已发布版本。
- `S3_ENDPOINT`、`S3_REGION`、`S3_BUCKET`、`S3_ACCESS_KEY_ID`、`S3_SECRET_ACCESS_KEY`、`S3_FORCE_PATH_STYLE` 用于连接 MinIO 或云端 S3 对象存储。

`compose.yaml` 编排四个容器，包括 `db`（PostgreSQL 17）、`minio`（对象存储）、`minio-init`（一次性初始化默认 bucket `skillbox`）和 `app`（启动前自动执行 `drizzle-kit migrate`，确保空库空桶一步启动可用）。
