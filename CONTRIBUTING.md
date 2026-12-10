# 贡献与本地开发指南

本文面向需要在宿主机开发、调试并向 Skillbox 提交代码的贡献者。部署或体验整体服务请先看 [README.md](./README.md)，产品需求与架构背景见 [docs/requirements.md](./docs/requirements.md) 与 [docs/design.md](./docs/design.md)。

## 前置条件

- Node.js 24 或更高版本
- pnpm（仓库在 `package.json` 中声明 `pnpm@12.26.0`，建议通过 `corepack enable` 启用）
- Docker 或 Podman（用于运行本地 PostgreSQL 17 与 RustFS S3 兼容对象存储）

## 宿主机本地开发上手

按以下步骤在本地启动开发服务器。

1. 安装依赖。

   ```bash
   pnpm install
   ```

2. 创建环境变量文件。

   ```bash
   cp .env.example .env
   ```

   `.env` 中的环境变量由 [src/env.js](./src/env.js) 在启动和构建时校验。主要配置说明如下。

   - 必填变量包括 `BETTER_AUTH_URL`、`DATABASE_URL`、`S3_ACCESS_KEY_ID` 和 `S3_SECRET_ACCESS_KEY`；在 `NODE_ENV=production` 下还需要 `BETTER_AUTH_SECRET`。
   - 开发与调试常用变量包括 `S3_ENDPOINT`（本地 RustFS 为 `http://localhost:9000`）、`S3_REGION`、`S3_BUCKET`（默认 `skillbox`）和 `S3_FORCE_PATH_STYLE`（RustFS 需设为 `"true"`）。
   - 认证与准入可选变量包括 `BETTER_AUTH_GITHUB_CLIENT_ID`、`BETTER_AUTH_GITHUB_CLIENT_SECRET`、`BOOTSTRAP_ADMIN_EMAIL`、`ALLOWED_EMAIL_DOMAINS`、`ALLOWED_GITHUB_ORG` 和 `ALLOW_ANONYMOUS_READ`。

   新增或修改任何环境变量时，必须同步更新 [src/env.js](./src/env.js) 与 [.env.example](./.env.example)。

3. 启动本地数据库与对象存储。

   [compose.yaml](./compose.yaml) 默认不向宿主机暴露 `db` 和 `s3` 端口。宿主机运行 `pnpm dev` 时需叠加 [compose.dev.yaml](./compose.dev.yaml)，将 PostgreSQL 与 RustFS 分别绑定到 `127.0.0.1:5432` 与 `127.0.0.1:9000`，并自动初始化 `skillbox` 存储桶。

   ```bash
   docker compose -f compose.yaml -f compose.dev.yaml up -d db s3 s3-init
   ```

   如果只需要 PostgreSQL（例如仅跑数据库相关测试而不连接 S3），可以运行 [start-database.sh](./start-database.sh)，该脚本不会启动 RustFS。

4. 执行数据库迁移。

   ```bash
   pnpm db:migrate
   ```

5. 启动 Next.js 开发服务器。

   ```bash
   pnpm dev
   ```

   启动后访问 `http://localhost:3000`。

## 常用脚本一览

所有脚本定义在 [package.json](./package.json) 中。

| 命令 | 用途 |
|---|---|
| `pnpm dev` | 启动带 Turbopack 的 Next.js 开发服务器 |
| `pnpm build` | 执行生产构建（无本地 `.env` 时可传 `SKIP_ENV_VALIDATION=1`） |
| `pnpm preview` | 先构建再以生产模式启动 |
| `pnpm check` | 运行 ESLint（`src`）与 TypeScript 类型检查 |
| `pnpm lint` | 仅运行 ESLint（`src`） |
| `pnpm lint:fix` | 运行 ESLint 并自动修复 |
| `pnpm typecheck` | 运行 `tsc --noEmit` |
| `pnpm format:check` | 检查 TS/JS/MDX 文件的 Prettier 格式 |
| `pnpm format:write` | 使用 Prettier 自动格式化 |
| `pnpm db:generate` | 根据 Schema 变更生成 Drizzle SQL 迁移文件 |
| `pnpm db:migrate` | 应用 `drizzle/` 下的数据库迁移 |
| `pnpm db:push` | 将 Schema 直接推送到数据库（仅适合本地试验） |
| `pnpm db:studio` | 启动 Drizzle Studio 查看本地数据 |
| `pnpm test` | 运行 Vitest（覆盖 `src/**/*.test.ts` 与 `tests/**/*.test.ts`） |
| `pnpm test:api` | 仅运行 `tests/api.integration.test.ts` |

## 运行测试

[vitest.config.ts](./vitest.config.ts) 会同时加载 `.env` 并匹配 `src/**/*.test.ts` 与 `tests/**/*.test.ts`。

### 单元测试

不设置 `TEST_DATABASE_URL` 时，`pnpm test` 仅执行不依赖外部服务的单元测试，所有集成测试文件会通过 `describe.skipIf(!databaseUrl)` 自动跳过。

```bash
pnpm test
```

### 数据库与对象存储集成测试

> **注意。** 集成测试会在每个用例执行前 `TRUNCATE` 应用表或 `"user"` 表。绝对不要把 `TEST_DATABASE_URL` 指向包含重要数据的数据库。

建议使用独立的测试库（或全新拉起的本地容器）运行集成测试。

1. 仅连接 PostgreSQL 运行集成测试（Skill 文件存储默认回退为 `InMemoryBlobStore`）。

   ```bash
   TEST_DATABASE_URL="postgresql://postgres:password@localhost:5432/skill_inventory_test" pnpm test
   ```

2. 连同本地 RustFS 一起运行真实 S3 集成测试。

   ```bash
   TEST_DATABASE_URL="postgresql://postgres:password@localhost:5432/skill_inventory_test" \
   TEST_S3_ENDPOINT="http://localhost:9000" \
   pnpm test
   ```

   需要覆盖测试桶或凭证时，可额外设置 `TEST_S3_BUCKET`（默认 `skillbox`）、`TEST_S3_REGION`（默认 `us-east-1`）、`TEST_S3_ACCESS_KEY_ID`（默认 `rustfsadmin`）与 `TEST_S3_SECRET_ACCESS_KEY`（默认 `rustfsadmin`）。

3. 单独运行指定的集成测试文件。

   ```bash
   pnpm test:api
   pnpm vitest run tests/api-v1.integration.test.ts
   pnpm vitest run tests/auth-bootstrap.integration.test.ts
   ```

## 项目目录与分层约定

代码分层与核心约束来自 [docs/design.md](./docs/design.md)。改动代码时请保持各层职责边界清晰。

- `src/server/skills/core/` 存放纯函数核心，负责品牌类型、路径与 `SKILL.md` 校验、`skbox-v1` 哈希、ZIP 编解码以及文本 diff，不依赖数据库或 S3。
- `src/server/skills/storage/` 定义 `BlobStore` 接口，并提供 `S3BlobStore` 与测试用的 `InMemoryBlobStore`。
- `src/server/skills/services/` 是状态独占的业务服务层（包括 Skill、成员、PAT、标签与审计服务），统一承载权限检查、数据库事务与审计记录。
- `src/server/api/routers/` 与 `src/app/api/internal/skills/` 提供 Web 端鉴权 tRPC 接口和流式 ZIP 导入接口。
- `src/server/api/v1/` 与 `src/app/api/v1/[[...route]]/` 实现 Hono 只读 `/api/v1` REST API 与 `/api/v1/openapi.json` 规范。
- `src/server/db/` 与 `drizzle/` 存放 Drizzle Schema 与迁移 SQL。修改 [src/server/db/schema.ts](./src/server/db/schema.ts) 后，运行 `pnpm db:generate` 并一并提交生成的迁移文件。
- `src/app/` 与 `src/components/` 为 Next.js 16 App Router 页面与 React 19 组件。编写前端或路由代码前，请先阅读 [AGENTS.md](./AGENTS.md) 的 Next.js 16 注意事项。

## 提交与 PR 规范

1. 从最新的 `main` 分支拉取特性分支，每次 PR 聚焦单一明确的问题或功能。
2. Commit 信息采用 Conventional Commits 格式，并带清晰的模块作用域，例如 `feat(web): ...`、`fix(api): ...`、`docs(readme): ...`、`chore(infra): ...`。
3. 提交 PR 前在本地跑通以下检查。

   ```bash
   pnpm check
   pnpm test
   ```

   修改 TS、JS 或 MDX 文件时，建议针对改动文件运行 `pnpm prettier --check <文件>`（或 `pnpm prettier --write <文件>`），避免被仓库历史未格式化文件干扰。涉及服务端、数据库或 API 变更时，请补充带上 `TEST_DATABASE_URL` 的集成测试，并确认 `pnpm build`（或参照 [Dockerfile](./Dockerfile) 传入 `SKIP_ENV_VALIDATION=1`）能够通过。
