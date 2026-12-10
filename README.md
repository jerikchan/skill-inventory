<p align="left">
  <img src="./public/logo.svg" alt="Skillbox logo" width="64" height="64" />
</p>

# Skillbox (`skbox`)

Skillbox（`skbox`）是一个面向内部团队的自托管 Agent Skill Registry。团队成员可以通过 Web 界面创建、编辑、发布和版本化管理可复用的 Agent Skill；内部插件、Agent 和客户端则通过只读 HTTP API 读取已发布的 Skill 包。

> **项目状态。** 当前 `main` 分支已实现 MVP 核心能力，包括结构化 Skill 包、不可变版本与 `skbox-v1` 哈希、S3 内容寻址存储、Web 管理台与草稿工作台、PAT 与 Admin 治理，以及带 OpenAPI 3.1 的只读 `/api/v1` 接口。需求细节与二期路线图详见 [docs/requirements.md](./docs/requirements.md) 和 [docs/design.md](./docs/design.md)。

## 为什么选择 Skillbox

团队在快速引入编码 Agent 和内部自动化工具后，往往会遇到相同的分发难题。提示词和辅助脚本散落在 Wiki、聊天记录和个人目录中。Skillbox 为组织提供统一的内部 Registry，具备清晰的归属权、不可变的发布版本以及面向插件的稳定 HTTP API。

## 核心能力

- 结构化 Agent Skill 包，支持 `SKILL.md` frontmatter 校验、路径安全检查以及确定性的 `skbox-v1` SHA-256 包哈希。
- Web 文件树编辑、原子化替换草稿的 ZIP 导入，以及字节级精确的 ZIP 导出。
- 不可变语义化版本（`MAJOR.MINOR.PATCH`）、`latest` 通道回滚、版本弃用、草稿删除以及 Skill 归档。
- 零冷启动门槛的多人协作，支持单个 Skill 级别的 `Owner`（所有者）和 `Collaborator`（协作者）角色，以及全局 `Admin`（管理员）治理。
- 基于任意 S3 兼容存储的内容寻址文件存储（本地 Docker Compose 使用 RustFS，生产环境支持 AWS S3、Cloudflare R2 和阿里云 OSS）。
- 只读 `/api/v1` HTTP API，支持 `skbox_pat_` 个人访问令牌（PAT）、可选匿名只读模式、不可变文件缓存，以及位于 `/api/v1/openapi.json` 的 OpenAPI 3.1 规范。

二期将新增团队空间、多轮审核流、带 lockfile 的 `skbox` CLI、GitHub 导入以及紧急下架（Yank）。完整路线图见 [docs/requirements.md](./docs/requirements.md)。

## 技术栈

- Next.js 16 与 React 19
- tRPC v11，用于鉴权后的 Web 变更与查询
- Hono，用于只读 `/api/v1` REST API 与 OpenAPI 规范
- Drizzle ORM 与 PostgreSQL 17
- Better Auth，支持邮箱密码登录或 GitHub OAuth
- S3 兼容对象存储（本地使用 RustFS）
- Vitest，用于单元测试与 API 集成测试

## 使用 Docker Compose 快速运行

本地运行需要 Node.js 24+、pnpm，以及 Docker 或 Podman。

使用一条命令启动整套服务。

```bash
docker compose up --build
```

打开 `http://localhost:3000`。Docker Compose 会启动带持久化卷的 PostgreSQL 和 RustFS（S3 兼容对象存储），初始化 `skillbox` 存储桶，等待服务就绪，执行 Drizzle SQL 迁移，并启动 Web 应用。如果 `3000` 端口已被占用，可通过 `APP_PORT=3001 docker compose up --build` 指定其他端口。

在非本地开发环境中部署前，请务必修改 `compose.yaml` 中的 `BETTER_AUTH_SECRET`。

## 宿主机本地开发

在本地运行 `pnpm dev` 进行开发调试时，需要启动 [compose.dev.yaml](./compose.dev.yaml) 暴露数据库与 RustFS 端口。

```bash
pnpm install
cp .env.example .env
docker compose -f compose.yaml -f compose.dev.yaml up -d db s3 s3-init
pnpm db:migrate
pnpm dev
```

环境变量说明、测试数据库用法、代码分层与提交流程见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 本地演示流程

1. 打开 `/sign-in` 页面注册账号。未设置 `BOOTSTRAP_ADMIN_EMAIL` 时，空数据库中的首个注册用户自动成为 `Admin`；配置 `BETTER_AUTH_GITHUB_CLIENT_ID` 和 `BETTER_AUTH_GITHUB_CLIENT_SECRET` 后可使用 GitHub OAuth 登录。
2. 前往 `/skills/new` 创建 Skill，在草稿工作台编辑文件或导入 ZIP 包，并发布首个语义化版本（例如 `1.0.0`）。
3. 前往 `/settings/tokens` 生成个人只读 PAT（令牌前缀为 `skbox_pat_`）。
4. 携带请求头 `Authorization: Bearer <pat>` 调用只读接口读取数据。

   ```bash
   curl -H "Authorization: Bearer <pat>" http://localhost:3000/api/v1/skills/<slug>
   curl -H "Authorization: Bearer <pat>" http://localhost:3000/api/v1/skills/<slug>/versions/latest
   curl -H "Authorization: Bearer <pat>" -o skill.zip http://localhost:3000/api/v1/skills/<slug>/versions/latest/archive.zip
   ```

5. 访问 `GET /api/v1/openapi.json` 查看完整的 OpenAPI 3.1 接口规范。

## 验证命令

在仓库根目录执行以下检查。

```bash
pnpm check                                                                # ESLint 与 TypeScript 类型检查
pnpm test                                                                 # 单元测试（未设置 TEST_DATABASE_URL 时自动跳过集成测试）
TEST_DATABASE_URL="postgresql://postgres:password@localhost:5432/<db>" pnpm test  # 含数据库集成测试
pnpm build                                                                # Next.js 生产构建
```

## 文档

- [贡献与本地开发指南](./CONTRIBUTING.md)
- [产品需求与路线图（v0.5）](./docs/requirements.md)
- [架构与技术设计（v1.0）](./docs/design.md)
