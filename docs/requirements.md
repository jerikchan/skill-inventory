# Skillbox (`skbox`) 需求文档

状态：v0.5（2026-12-09）。已确定产品定位为开源自托管的轻量 Agent Skill Registry。一期聚焦核心管理台、不可变发布、S3 对象存储与标准化只读 HTTP API（含极简只读 PAT 与 OpenAPI）；团队空间、审核流、CLI、GitHub 导入与紧急下架纳入第 8 节二期规划。

## 1. 产品定位与目标

Skillbox（简称 `skbox`）是一个开箱即用、可自托管的内部 Agent Skill 服务器平台（Skill Registry）。公司内部人员通过 Web 界面创建、查看、更新、发布和管理可复用的 Skill 包；内部插件、客户端和 Agent 通过标准化的只读 HTTP API 读取指定版本的 Skill 内容。

当前版本只能存一段 Markdown，版本和权限都没有。一期原型重点解决以下四个问题：

1. Skill 要能以 Agent Skills 结构化包的形式保存、浏览、导入和导出，不再只是一段文本。
2. 发布出去的内容不能被改写。每个版本都带确定性包哈希，可追溯，出问题时可以回滚。
3. 零冷启动门槛的多人协作权限：登录即可创建 Skill 并邀请同事协作，所有关键变更留有审计记录。
4. 内部插件与客户端可以通过带 Token 认证（或可选内网免密只读）的标准化 `/api/v1` 接口与 OpenAPI 契约读取 Skill 内容。

## 2. 非目标（一期）

- 不做对外公开的 Skill 市场，也不做多组织 SaaS。
- 不做私有仅自己可见的 Skill。已发布版本默认全组织可见（按配置决定是否需要登录或 PAT）。
- 不在服务端执行 Skill 附带的脚本，也不做脚本沙箱。
- 不做多人实时协同编辑。
- 一期不做团队空间管理后台、审核流、命令行工具 `skbox`、GitHub 导入、紧急下架（Yank）、MCP Server 和 Git 镜像。
- 不迁移现有数据。重建时清空数据库，旧表和旧迁移全部删除。
- 不更换技术栈。继续使用 Next.js 16、tRPC、Drizzle、PostgreSQL、Better Auth 和 Docker Compose（内置 MinIO 提供本地 S3 兼容对象存储）。

## 3. 用户与角色

一期采用 **Skill 级所有权与协作者 + 全局 Admin** 模型，取消团队管理后台，做到零冷启动门槛。二期可平滑叠加 `Team` 空间与团队级审核流（见第 8 节）。

- **零配置首个 Admin**：若设置了环境变量 `BOOTSTRAP_ADMIN_EMAIL`，该邮箱首次注册或通过 GitHub 登录时自动赋予 `Admin`；若未设置该环境变量，空数据库中的**首个注册用户**自动成为 `Admin`。
- **可选注册准入白名单**：通过可选环境变量（`ALLOWED_EMAIL_DOMAINS` 或 `ALLOWED_GITHUB_ORG`）限制注册来源；内网或本地演示留空放行。
- **匿名只读开关**：提供环境变量 `ALLOW_ANONYMOUS_READ`（默认 `false`）。为 `false` 时，所有读取接口均需有效登录会话或 PAT；为 `true` 时，允许插件与客户端免鉴权只读访问 `/api/v1` 中的已发布版本（草稿仍严格受权保护）。

| 角色 | 范围 | 能做什么 |
|---|---|---|
| 普通登录用户（User） | 组织 | 读取所有已发布 Skill，创建自己的只读 PAT，新建 Skill（自动成为该 Skill 的 Owner） |
| 协作者（Collaborator） | 单个 Skill | 查看该 Skill 草稿，编辑和废弃自己创建的草稿，直接发布新版本，维护该 Skill 的标签 |
| 所有者（Owner） | 单个 Skill | 协作者的全部权限，再加上管理该 Skill 的协作者与共同 Owner、接管或废弃该 Skill 任意草稿、回滚、弃用版本、删除未发布 Skill、归档已发布 Skill |
| 管理员（Admin） | 组织 | 拥有全部 Skill 的 Owner 权限（含离职交接）、全局治理标签、吊销任意用户的 PAT |

## 4. 核心概念

- **Skill**：一个长期存在的条目。`slug` 在组织内唯一，归属至少一名 `Owner`。
- **Skill 包**：一棵文件树。根目录必须有 `SKILL.md`，可以包含 `scripts/`、`references/`、`assets/` 等目录。
- **版本（Version）**：Skill 包的一个快照，版本号使用标准三段语义化版本（如 `1.2.0`）。发布后内容不可变。
- **包哈希（Package hash）**：按规范化清单算出的确定性哈希。将包内所有常规文件按相对 POSIX 路径（`/` 分隔，UTF-8）字节序升序排列，拼出文本 `skbox-v1\n` 后接每行 `<mode> <file_sha256> <path>\n`（`mode` 仅取 `0644` 或 `0755`），对整段文本求 `SHA-256` 得到 `sha256:<hex>`。纯函数实现独立封装，供二期 CLI 直接复用。
- **渠道（Channel）**：指向某个已发布版本的可移动指针。一期只有 `latest`。回滚就是把 `latest` 指回旧版本。
- **个人访问令牌（PAT）**：用户为内部插件、客户端和脚本生成的只读凭据，带固定前缀 `skbox_pat_`。

## 5. 一期功能需求（MVP）

每条需求后面附验收标准。验收标准必须能写成自动化测试或可复现的操作步骤。

### R1 Skill 包格式与校验

系统按 Agent Skills 规范解析 Skill 包。

- `SKILL.md` 必须以 YAML frontmatter 开头，包含 `name` 和 `description`。
- `name` 必须等于 Skill 的 `slug`：小写字母、数字和单个连字符，最长 64 个字符。
- `description` 不能为空，最长 1024 个字符。
- 可选字段 `license`、`allowed-tools`、`metadata` 原样保存。
- 文件内容逐字节原样存储，不做换行符转换。校验阶段拒绝符号链接、空目录和大小写冲突路径（如同时存在 `Readme.md` 和 `README.md`）。
- 单个包的文件数、单文件大小、总大小都有上限，默认值见第 7 节。

验收标准：

- 缺少 `SKILL.md`、frontmatter 解析失败、`name` 与 `slug` 不一致时，保存失败，并返回指明具体字段的错误。
- 存在大小写冲突路径、空目录或超过任一大小上限时，保存失败。
- 一个合法包保存后再读取，文件路径、文件权限位（`0644` 或 `0755`）、文件内容和 frontmatter 字段完全一致。

### R2 导入与编辑

Skill 的 `Owner`、`Collaborator` 或 `Admin` 可以通过以下方式创建或更新草稿版本：

1. 在网页里直接编辑文件树。
2. 上传 ZIP。

对已有草稿执行 ZIP 导入为事务内全量替换文件树。

验收标准：

- ZIP 中出现 `../`、绝对路径或符号链接时，导入被拒绝，并且不写入任何文件；`.DS_Store` 和 `__MACOSX/` 在导入时被忽略或拒绝。
- 导入失败不留下半成品草稿，已有草稿内容保持原状。

### R3 导出

任何具备读取权限的用户或客户端都可以把一个已发布版本下载成 ZIP。

验收标准：

- 把导出的 ZIP 重新导入为新 Skill，得到的文件树与原版本逐字节一致。

### R4 版本与不可变发布

一期版本状态按以下顺序流转（二期将在 `draft` 与 `published` 之间接入 `in_review`）：

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published: 发布
  published --> deprecated: 弃用
```

- 每个 Skill 同一时间最多有一个草稿版本。草稿记录所有者，协作者仅能编辑、废弃和发布自己的草稿；该 Skill 的 `Owner` 和 `Admin` 可接管、废弃或发布任意草稿并记入审计日志。
- 一期仅支持标准三段正式语义化版本号（`MAJOR.MINOR.PATCH`，不支持预发布后缀）。草稿阶段版本号可留空或暂存，发布时必填且必须大于该 Skill 已发布的最高版本号。
- 发布时计算包哈希，将版本状态改为 `published`，`latest` 指向该版本，并写入审计记录。三者在一个数据库事务内完成。
- 发布后，文件、frontmatter 和哈希都不能再修改。每个版本记录变更说明、发布人和发布时间。

验收标准：

- 对已发布版本调用任何写操作都返回错误，数据库和对象存储中的内容与哈希不变。
- 填写不大于当前最高版本或带预发布后缀的版本号时，发布失败。
- 发布成功后，版本状态、`latest` 指针和审计记录要么全部更新，要么全部不更新。

### R5 回滚、弃用、删除与归档

- `Owner` 或 `Admin` 可以把 `latest` 指向任意一个未弃用的已发布版本。
- `Owner` 或 `Admin` 可以弃用某个版本（`published -> deprecated`，单向不可逆）。弃用后，该版本仍可按版本号拉取，但不能再成为 `latest`。
- 从未发布过任何版本的 Skill（仅含草稿）允许 `Owner` 或 `Admin` 物理删除并释放 `slug`。
- 一旦发布过至少一个版本，Skill 不允许物理删除，只能由 `Owner` 或 `Admin` 执行**归档（Archive）**。归档后默认从搜索结果隐藏、禁止新建草稿、`slug` 永久保留，但历史版本仍可按版本号拉取（响应带归档标记）。

验收标准：

- 回滚后，按 `latest` 拉取得到旧版本的内容，且包哈希与该版本发布时一致。
- 当前的 `latest` 版本不能直接弃用，必须先把 `latest` 移走；若 Skill 仅有一个已发布版本需要下线，通过发布新版本后弃用旧版或归档整个 Skill 完成。
- 对已发布过版本的 Skill 调用物理删除接口被拒绝。

### R6 权限与协作者管理

- 所有写操作都在服务端校验用户角色和 Skill 成员身份，不依赖前端隐藏按钮。
- `Owner` 和 `Admin` 可以增删该 Skill 的 `Collaborator` 与共同 `Owner`（系统保证每个未归档 Skill 至少保留一名 `Owner`）。
- 当 `ALLOW_ANONYMOUS_READ=false` 时，所有读取接口要求有效登录会话或有效 PAT；当 `ALLOW_ANONYMOUS_READ=true` 时，允许匿名只读访问已发布版本。
- 草稿仅对该 Skill 的 `Owner`、`Collaborator` 和 `Admin` 可见。

验收标准：

- 对每个写接口，都有测试证明无权限用户调用会被拒绝且数据不变。
- `ALLOW_ANONYMOUS_READ=false` 时，未登录、PAT 无效、过期或已吊销调用读取接口返回 `401`。
- 非该 Skill 成员读取草稿时返回 `404`。
- 尝试移除某个 Skill 的最后一名 `Owner` 时被拒绝。

### R7 浏览、搜索与标签

- 用户可以按名称、slug、描述、标签、所有者搜索 Skill；归档后的 Skill 默认不在搜索结果中显示。
- 标签作为纯数据库元数据挂在 Skill 实体上，与 `SKILL.md` 的 `metadata` 解耦。修改标签不升版本号、不影响已发布包哈希。
- 标签支持自由输入并自动规范化（转小写、去首尾空格、单 Skill 最多 10 个标签），输入时提供已有标签联想。该 Skill 的 `Owner`、`Collaborator` 和 `Admin` 可增删标签；`Admin` 可全局重命名、合并或删除标签。
- Skill 详情页展示文件树、渲染后的 `SKILL.md`、版本历史、成员列表和任意两个版本之间的差异。

验收标准：

- 任意两个版本之间的差异按文件列出新增、删除和修改。
- 修改标签后立即在搜索结果中生效，且所有已发布版本的包哈希保持不变。

### R8 审计日志

创建、接管或废弃草稿、发布、回滚、弃用、归档、删除、协作者变更、标签变更、PAT 创建和吊销，都写入审计日志，记录操作人、时间、对象和前后状态。

验收标准：

- 上述每种操作执行后，审计日志中都有对应的一条记录。
- 审计日志不能通过应用接口修改或删除。

### R9 只读 HTTP API、个人访问令牌与 OpenAPI

用户在网页中创建只读 PAT。创建时必填名称，并选择有效期（默认 90 天，可选 30 天、90 天、365 天或永不过期）。PAT 带固定前缀 `skbox_pat_`，只在创建时显示一次，服务端只保存其 SHA-256 哈希并节流记录最近使用时间 `last_used_at`。用户可以随时吊销自己的 PAT，`Admin` 可以吊销任意用户的 PAT。

只读 HTTP API 放在 `/api/v1` 下，接受 `Authorization: Bearer <PAT>` 或登录会话（`ALLOW_ANONYMOUS_READ=true` 时允许匿名访问）。API 提供以下端点：

1. `GET /api/v1/skills`：分页列出与搜索已发布 Skill（返回摘要、`latest` 版本号与标签）。
2. `GET /api/v1/skills/:slug`：读取 Skill 元数据、渠道指针（`latest`）和全部已发布版本列表。
3. `GET /api/v1/skills/:slug/versions/:ref`：读取指定版本（具体版本号或 `latest`）的清单：解析后的 frontmatter、每个文件的路径、权限位（`0644` 或 `0755`）、大小和 `SHA-256`，以及 `packageHash`。
4. `GET /api/v1/skills/:slug/versions/:ref/files/*path`：读取单个文件原始内容；具体版本号响应带 `ETag` 与不可变缓存头。
5. `GET /api/v1/skills/:slug/versions/:ref/archive.zip`：下载该版本的 ZIP，响应头附带 `X-Skill-Package-Hash`。
6. `GET /api/v1/openapi.json`：返回完整的 OpenAPI 3.1 规范文档。

已弃用版本和已归档 Skill 在响应中带状态标记，但仍然可以读取。旧接口 `/api/skills/:slug` 删除。

验收标准：

- 用 `latest` 和用它当前指向的版本号请求清单，返回的内容完全相同。
- 清单中的 `packageHash` 与 ZIP 解压后重新计算的哈希一致。
- PAT 过期或吊销后，用它发出的下一个请求返回 `401`。
- PAT 不能调用任何写操作。
- `GET /api/v1/openapi.json` 返回合法的 OpenAPI 3.1 JSON，覆盖全部 `/api/v1` 只读端点。

## 6. 非功能需求

- **一致性**：发布、回滚等涉及多张表的操作在一个数据库事务内完成。
- **存储**：包文件按内容寻址存储，相同内容只存一份，使用 S3 兼容对象存储（本地 Docker Compose 集成 MinIO 并自动创建 bucket，生产通过环境变量无缝对接 AWS S3、Cloudflare R2 或阿里云 OSS），数据库保存元数据与对象引用。
- **部署**：`docker compose up --build` 从空数据库和空对象存储启动到可用状态。
- **重建**：新数据库结构从零开始，旧的 `post`、`skill` 表及其迁移文件全部删除。
- **可验证性**：每条功能需求的验收标准都有对应的自动化测试或验证脚本。

## 7. 默认值（设计阶段可调整）

| 编号 | 问题 | 默认值 |
|---|---|---|
| D1 | 包大小上限 | 最多 200 个文件，单文件不超过 1 MiB，整包不超过 5 MiB |
| D2 | 登录方式 | 保留 GitHub 登录和邮箱密码登录 |
| D3 | 匿名只读开关 | `ALLOW_ANONYMOUS_READ=false` |

## 8. 二期规划（已确认设计结论，一期不实现）

以下能力在需求审核中已敲定设计方案，一期保持数据结构兼容，二期按增量接入：

1. **团队空间（Team）与归属迁移**：
   - 新增 `teams` 和 `team_members` 表，为 `skills` 增加可选字段 `team_id`，支持把成熟的 Skill 从个人/协作者归属迁入正式团队（保留“个人/小组轻量 Skill”与“团队生产 Skill”共存）。
2. **审核流与 Reviewer 角色**：
   - 在版本状态机中接入 `in_review`（`draft -> in_review -> draft / published`），引入 `Reviewer` 角色。
   - 每次提交审核创建独立审核轮次，支持整包与单文件留言，打回重提后历史轮次只读保留。
   - 正常审核禁止草稿 `contributors` 列表中的任何人自审；仅 Admin 拥有显式的“跳过审核发布（Bypass）”动作（必填理由、`reviewer` 留空、强审计）。
3. **命令行工具 `skbox`**：
   - 拆分为同仓库 pnpm workspace（与服务端共用纯函数哈希校验库），提供 `login`、`search`、`install`、`update`、`list`、`remove`、`verify` 命令。
   - 支持精确版本、`^`、`~` 和 `latest` 范围解析、lockfile、多 Agent 目录消歧（冲突时中止提示 `--dir`，全不存在默认 `.agents/skills/`）、临时目录校验后原子替换，以及本地修改防覆盖（需 `--force`）。
4. **GitHub 与内部 Git 导入**：
   - 优先通过 GitHub REST API 拉取 ref 对应 commit SHA 与子目录文件，通过可选环境变量 `GITHUB_TOKEN` 支持私有仓库，代码层保留 `GitSourceProvider` 扩展接口以便后续接入内部 Git。
5. **紧急下架（Yank）**：
   - 仅 Admin 可对严重违规或密钥泄露的已发布 Skill 执行紧急下架，清空对象存储中的文件内容，保留 `slug` 占位与审计记录，API 返回 `410 Gone`。
