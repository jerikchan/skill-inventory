# Skill Inventory 设计文档

状态：v1 草案，待确认。输入是 `docs/requirements.md` v2。本文决定怎么实现，不修改需求。文中的 F 编号和 A 编号指需求文档里的流程和验收项。

## 1. 约束

- 不新增依赖。脚手架里的 Next.js、Hono、tRPC、Drizzle、Better Auth、TanStack Form 和 `packages/ui` 够用。
- 每个写操作是一条 SQL 语句，不做先读后写。并发和重试的正确性由数据库保证，不用应用层锁。
- 管理端和客户端两个入口共用一个数据访问模块。可见性规则只写一次。
- 浏览器和服务端共用同一份字段校验规则，只写一次。

## 2. 脚手架现状

| 项 | 现状 | 本设计的处理 |
| --- | --- | --- |
| 仓库 | pnpm 加 turbo。`apps/web` 是 Next.js，端口 3001。`apps/server` 是 Hono，端口 3000。`packages/` 下有 api、auth、db、ui | 沿用 |
| 鉴权 | Better Auth 邮箱密码登录。`protectedProcedure` 已存在 | 管理端接口全部用 `protectedProcedure` |
| 数据库 | Drizzle。Postgres 容器监听 5432。库里只有 4 张认证表 | 新增 `skill` 表 |
| 页面 | 登录、注册、Dashboard、首页（ASCII 标题） | 删除 Dashboard。首页按登录态跳转 |
| 环境变量 | varlock。`.env.schema` 入库，`.env` 被 git 忽略，没有 `.env.example` | 新增 `SKILL_API_TOKEN`，补两个 `.env.example` |
| 测试 | 没有测试脚本 | 用 `node:test`，通过 `tsx --test` 运行。`apps/server` 已装 tsx |
| lint | `ultracite check` 对现有文件报 252 条 | 不清理。新增和修改的文件不引入新诊断 |

## 3. 总体结构

```text
浏览器 --tRPC，Cookie 会话--> skillRouter --+
                                            +--> repository --> Postgres 表 skill
客户端 --REST，Bearer token--> skillsApi ---+
```

| 模块 | 位置 | 职责 | 不做 |
| --- | --- | --- | --- |
| schema | `packages/api/src/skill/schema.ts` | 字段规则的 zod 定义。浏览器和服务端都导入它 | 只依赖 zod 和 `skill-status.ts`，不导入 drizzle |
| repository | `packages/api/src/skill/repository.ts` | 查询和写入，返回行或判别联合 | 不抛 tRPC 或 HTTP 错误，不认识会话和 token |
| skillRouter | `packages/api/src/routers/skill.ts` | 解析输入，调用 repository，把结果映射成 tRPC 错误 | 不写 SQL |
| skillsApi | `apps/server/src/skills-api.ts` | 导出 `createSkillsApi({ db, token })`。校验 token，解析 slug，调用 repository，映射成 HTTP 响应 | 不读环境变量，不写 SQL |
| 页面 | `apps/web/src/app/skills/` | 展示和表单 | 不重写字段规则，从 schema 导入 |

`createSkillsApi` 不自己读环境变量。`apps/server/src/index.ts` 把 `ENV.SKILL_API_TOKEN` 传进去。测试因此可以直接构造它，不需要加载 varlock。

## 4. 数据模型

### 4.1 表 `skill`

文件：`packages/db/src/schema/skill.ts`。用 `pnpm db:push` 建表，和 README 现有流程一致，不生成迁移文件。

| 列 | 类型 | 约束 |
| --- | --- | --- |
| `id` | uuid | 主键，默认随机生成 |
| `slug` | text | 非空，唯一 |
| `name` | text | 非空 |
| `description` | text | 非空 |
| `content` | text | 非空 |
| `status` | 枚举 `skill_status`，取值 `draft`、`published` | 非空，默认 `draft` |
| `createdAt` | timestamptz | 非空，默认当前时间 |
| `updatedAt` | timestamptz | 非空，默认当前时间 |

几点取舍：

- 长度和格式规则只在 zod 里写一次，数据库不加 check。两个入口都先经过 zod，再加 check 会让规则有两份。
- 状态只有 `status` 一个来源。不设 `published` 布尔列和 `publishedAt`，避免两列不同步。
- 没有 `createdBy`。需求没有创建人展示，也没有审计要求。以后要加，是一次加可空列的迁移。
- `updatedAt` 用 timestamptz。认证表用不带时区的 timestamp，但 `skill` 表不与它们联表，两种类型不会混用。
- 除唯一索引外不建索引。按 slug 读取走唯一索引，列表全表扫描几十行。

### 4.2 类型

类型从表推导，不手写第二份。

| 类型 | 来源 | 用途 |
| --- | --- | --- |
| `skillStatuses` | `["draft", "published"] as const`，定义在 `packages/db/src/schema/skill-status.ts`。该文件只含这个常量，不导入 drizzle。`skill.ts` 把它传给 `pgEnum`，`schema.ts` 把它传给 `z.enum` | 状态取值只在这里写一次，浏览器导入时不会带上 drizzle |
| `SkillStatus` | `skillStatuses` 的元素类型 | 函数参数 |
| `Skill` | `typeof skill.$inferSelect` | 管理端完整记录 |
| `SkillSummary` | `Skill` 去掉 `content` | 管理端列表 |
| `PublishedSkill` | `Pick<Skill, "slug" \| "name" \| "description" \| "content" \| "updatedAt">` | 读取接口详情 |
| `PublishedSummary` | `PublishedSkill` 去掉 `content` | 读取接口列表 |
| `Slug` | zod `.brand("Slug")` 的输出类型 | repository 里按 slug 查询的参数 |

`Slug` 是品牌类型。repository 只接受 `Slug`，没有经过 `slugSchema` 解析的字符串编译不过。REST 路径参数是唯一没有经过 tRPC 输入解析的外部字符串，这个类型保证它必须先解析。

状态之间互相可达（草稿到已发布，已发布到草稿，都允许），需求里的转换表就退化成“把状态设为目标值”。所以不引入状态机，只有一个 `setStatus(id, status)`。

## 5. 字段规则

文件：`packages/api/src/skill/schema.ts`。需求第 5.1 节的规则只在这里写一次，浏览器表单和服务端接口都导入它。

| 导出 | 内容 |
| --- | --- |
| `slugSchema` | 正则 `^[a-z0-9]+(-[a-z0-9]+)*$`，长度 2 到 64，不去空白，输出品牌类型 `Slug` |
| `nameSchema` | 先去掉首尾空白，再要求 1 到 100 个字符 |
| `descriptionSchema` | 先去掉首尾空白，再要求 1 到 500 个字符 |
| `contentSchema` | 不去空白，原样保存。最多 50000 个字符，且至少含一个非空白字符 |
| `idSchema` | `z.uuid()`。Postgres 对格式错误的 uuid 会抛错，不先拦住就变成 500 |
| `skillFieldsSchema` | `{ name, description, content }`，创建和修改共用 |
| `createSkillInput` | `skillFieldsSchema` 加 `slug` |
| `updateSkillInput` | `skillFieldsSchema` 加 `id`。没有 `slug`，所以通过接口无法修改 slug |
| `setStatusInput` | `{ id, status }`，`status` 用 `z.enum(skillStatuses)` |

长度按 JavaScript 的 `string.length` 计数，即 UTF-16 码元。汉字每个算 1，少数表情符号算 2。

品牌类型只出现在输出侧。tRPC 客户端的入参类型取 zod 的输入类型，仍然是 `string`，表单不需要转换。

## 6. 数据访问

文件：`packages/api/src/skill/repository.ts`。每个函数的第一个参数是 `Database`，只发一条 SQL，不开事务。两个入口都通过它读写。

| 函数 | 返回 | SQL 要点 |
| --- | --- | --- |
| `createSkill(db, input)` | `{ ok: true, skill }` 或 `{ ok: false, reason: "slug_taken" }` | `INSERT ... ON CONFLICT (slug) DO NOTHING RETURNING *`。没有返回行就是 slug 已存在 |
| `listSkills(db)` | `SkillSummary[]`，按 `updatedAt` 倒序 | 不选 `content` |
| `getSkill(db, id)` | `Skill` 或 `undefined` | 按主键查 |
| `updateSkill(db, input)` | `Skill` 或 `undefined` | `UPDATE ... SET name, description, content, updated_at = now() WHERE id = $1 RETURNING *` |
| `setSkillStatus(db, id, status)` | `Skill` 或 `undefined` | 见下 |
| `deleteSkill(db, id)` | `boolean` | `DELETE ... WHERE id = $1 RETURNING id`，有返回行为 true |
| `listPublished(db)` | `PublishedSummary[]`，按 `slug` 升序 | `WHERE status = 'published'`，只选 `slug, name, description, updatedAt` |
| `getPublished(db, slug)` | `PublishedSkill` 或 `undefined` | `WHERE slug = $1 AND status = 'published'`，只选 `slug, name, description, content, updatedAt` |

找不到记录统一返回 `undefined` 或 `false`。调用方决定映射成哪种错误。

- 可见性规则只在 `listPublished` 和 `getPublished` 的 `WHERE` 里写一次。管理端函数不按状态过滤。
- 读取接口的响应形状由 `SELECT` 的列决定，不靠序列化时删字段。`id` 和 `status` 不会进入响应。
- `setSkillStatus` 只在状态真的变化时更新 `updated_at`。语句为 `SET status = $1, updated_at = CASE WHEN status = $1 THEN updated_at ELSE now() END`。`UPDATE` 里的列引用读到的是旧值，一条语句就能完成判断。重复发布因此和只发布一次的结果相同。
- 更新时间用数据库的 `now()`，不用 Drizzle 的 `$onUpdate`。`$onUpdate` 用应用端时钟，也表达不了上面的条件。
- 并发正确性靠语句本身。两个请求同时用同一个 slug 创建，唯一索引保证只有一个返回行。两个请求同时删除同一条记录，只有一个得到 `true`。

## 7. 管理端接口（tRPC）

文件：`packages/api/src/routers/skill.ts`，在 `routers/index.ts` 里注册为 `skill`。所有过程都用 `protectedProcedure`，未登录返回 `UNAUTHORIZED`。

| 过程 | 类型 | 输入 | repository 调用 | 结果映射 |
| --- | --- | --- | --- | --- |
| `skill.list` | query | 无 | `listSkills` | 直接返回 |
| `skill.get` | query | `{ id }` | `getSkill` | `undefined` 映射为 `NOT_FOUND` |
| `skill.create` | mutation | `createSkillInput` | `createSkill` | `slug_taken` 映射为 `CONFLICT` |
| `skill.update` | mutation | `updateSkillInput` | `updateSkill` | `undefined` 映射为 `NOT_FOUND` |
| `skill.setStatus` | mutation | `setStatusInput` | `setSkillStatus` | `undefined` 映射为 `NOT_FOUND` |
| `skill.delete` | mutation | `{ id }` | `deleteSkill` | `false` 映射为 `NOT_FOUND`，成功返回 `{ id }` |

- 输入不合规时，tRPC 自动返回 `BAD_REQUEST`。router 里不写校验代码。
- 错误消息固定为“Skill 不存在”和“slug 已存在”。前端按错误码分支，不比较消息文本。
- 三个过程共用一个 `orNotFound(value)` 小函数，把 `undefined` 转成 `NOT_FOUND`。映射只写一次。

## 8. 客户端读取接口（REST）

文件：`apps/server/src/skills-api.ts`，在 `apps/server/src/index.ts` 里挂到 `/api/v1/skills`。选 REST 而不是 tRPC，因为客户端不一定是 TypeScript。

| 请求 | 成功响应 |
| --- | --- |
| `GET /api/v1/skills` | `200`，`{ "skills": [{ slug, name, description, updatedAt }] }` |
| `GET /api/v1/skills/:slug` | `200`，`{ slug, name, description, content, updatedAt }` |

| 条件 | 状态码 | 响应体 |
| --- | --- | --- |
| 缺 Authorization 头、格式不对、token 错误 | 401 | `{ "error": { "code": "unauthorized", "message": "..." } }`，并带 `WWW-Authenticate: Bearer` |
| slug 不合规、不存在或是草稿 | 404 | `{ "error": { "code": "not_found", "message": "..." } }`，三种情况的响应体相同 |
| 未预期的异常 | 500 | `{ "error": { "code": "internal", "message": "..." } }`，不含堆栈和数据库错误 |

设计决定：

- 自己写 token 检查，不用 Hono 的 `bearerAuth`。我在本机探测过，它对 `Basic xxx` 和不带 `Bearer` 前缀的头返回 400，而需求 F10 要求一律返回未授权。自写的检查约 10 行。
- 比较时先对两边各做 SHA-256，再用 `crypto.timingSafeEqual`。长度不同时不会抛错，也没有时序差异。
- 先验证 token，后解析 slug。没带 token 的请求探测不出哪些 slug 存在。
- 不合规的 slug 返回 404，不返回 400。它不可能存在，客户端也不该靠状态码区分。
- 所有响应带 `Cache-Control: no-store`，保证需求 F4 的“修改立即生效”不被中间缓存破坏。
- 时间字段是 ISO 8601 字符串。

## 9. 管理端页面

| 路径 | 文件 | 说明 |
| --- | --- | --- |
| `/` | `app/page.tsx` | 服务端组件。已登录跳转 `/skills`，未登录跳转 `/login`。替换现有的 ASCII 标题首页 |
| `/skills` | `app/skills/page.tsx` 加 `skill-list.tsx` | 列表、状态筛选、“新建”入口 |
| `/skills/new` | `app/skills/new/page.tsx` | 渲染 `SkillForm` 的创建模式 |
| `/skills/[id]` | `app/skills/[id]/page.tsx` | 渲染 `SkillForm` 的编辑模式，含发布和删除。`params` 是 Promise，需要 `await` |

登录检查放在 `apps/web/src/lib/require-session.ts`，导出 `requireSession()`。内容照搬现有 `dashboard/page.tsx` 的 `getSession` 加 `redirect("/login")`。三个 skills 页面和首页各自调用。不放进 `layout.tsx`，因为 Next 文档说明布局在客户端导航时不重新渲染，检查会被跳过（`node_modules/next/dist/docs/app/guides/authentication.md` 第 1357 行）。数据的真正边界仍是 `protectedProcedure`，页面检查只负责跳转。

组件：

| 组件 | 职责 |
| --- | --- |
| `SkillList` | 调用 `skill.list`。三个按钮做状态筛选（`aria-pressed`），在客户端过滤。用 `<table>` 展示。处理加载中和空列表 |
| `SkillForm` | 参数是判别联合：`{ mode: "create" }` 或 `{ mode: "edit", skill }`。编辑模式下 slug 输入框只读。用 TanStack Form，提交时用第 5 节的 schema 校验，和现有登录表单一致 |
| `DeleteSkillDialog` | 原生 `<dialog>` 加 `showModal()`，写明 Skill 名称，有“取消”和“删除”两个按钮。不引入新组件 |

状态的展示和下一步动作放进一张表，不写条件分支：

```ts
const statusPresentation = {
  draft: { label: "草稿", actionLabel: "发布", next: "published" },
  published: { label: "已发布", actionLabel: "取消发布", next: "draft" },
} as const satisfies Record<SkillStatus, { label: string; actionLabel: string; next: SkillStatus }>;
```

错误处理：

| 场景 | 行为 |
| --- | --- |
| 创建时 `CONFLICT` | 在 slug 输入框旁显示“slug 已存在”，保留已填内容 |
| 打开编辑页时 `NOT_FOUND` | 页面显示“Skill 不存在”和返回列表的链接 |
| 删除时 `NOT_FOUND` | toast 提示“Skill 不存在”，跳转列表 |
| 其他错误 | `toast.error`，只显示 tRPC 返回的消息，不显示堆栈 |

成功创建后跳转 `/skills/${id}`。创建、修改、发布、删除成功后，让 `skill.*` 的查询缓存失效，列表和编辑页因此读到最新数据。

其他改动：

- `components/header.tsx`：把 Dashboard 链接换成 Skills 链接，指向 `/skills`。
- `sign-in-form.tsx` 和 `sign-up-form.tsx`：登录成功后 `router.push("/skills")`，不再去 `/dashboard`。
- 删除 `app/dashboard/` 目录。`healthCheck` 和 `privateData` 两个 tRPC 过程不动，它们不在本期范围。
- `next.config.ts` 开了 `typedRoutes`。动态路径 `/skills/${id}` 如果被类型检查拒绝，在调用处做一次类型转换。

可访问性：所有输入有 `Label`。需求 F3 写“点击某一行进入编辑页”，实现为名称单元格里的 `Link`，不做整行点击。`AGENTS.md` 要求可点击元素必须是链接或按钮。

## 10. 配置

| 项 | 改动 |
| --- | --- |
| `apps/server/.env.schema` | 新增必填变量 `SKILL_API_TOKEN`，类型 `string(minLength=16)`。该文件默认所有变量必填且敏感，不用另加标记 |
| `apps/server/.env` | 本地加一个随机值。文件被 git 忽略，不入库 |
| `apps/server/.env.example` | 新增，写 `SKILL_API_TOKEN` 的占位值。该目录的 `.gitignore` 第 34 行已放行这个文件名。web 本期不新增变量，不加 |
| `apps/server/src/index.ts` | 把 `/api/v1/**` 加入 `createAuthMiddleware` 的 `exclude`，客户端请求不需要查会话。挂载 `createSkillsApi({ db, token: ENV.SKILL_API_TOKEN })` |
| `README.md` | 增加运行步骤，见第 12 节第 6 步 |

不改 CORS 配置。客户端是非浏览器程序，不受 CORS 限制，现有的 `GET` 方法已经放行。

`SKILL_API_TOKEN` 缺失时，varlock 在服务启动时报错，服务不会以无认证的状态启动。

## 11. 测试

范围：只给有真实逻辑的部分写自动化测试。页面用验收表手工验证。

按你的选择，测试直接使用开发库。有两条规则保护你的开发数据：

- 测试创建的 Skill，slug 一律以 `zz-test-` 开头，后面接一次运行的随机串。清理时只执行 `DELETE ... WHERE slug LIKE 'zz-test-%'`，从不清空整张表。
- 测试开始前先检查 `DATABASE_URL` 的主机是 `localhost` 或 `127.0.0.1`，否则直接失败。

位置：测试放在 `apps/server/test/`，因为 `apps/server` 已有 `tsx`，不用新增依赖。命令是 `pnpm --filter server test`，脚本为 `varlock run -- tsx --test test/*.test.ts`。

| 文件 | 类型 | 覆盖 |
| --- | --- | --- |
| `schema.test.ts` | 纯函数 | slug：`Bad Slug`、`-a`、`a-`、`a--b`、1 个字符、65 个字符被拒绝，`code-review` 和 `a1` 通过。名称、描述、正文：纯空白被拒绝，超长被拒绝。正文保留首尾换行（A4）。`updateSkillInput` 解析后的结果不含 `slug`，传入的 `slug` 被丢弃 |
| `repository.test.ts` | 真实数据库 | A2、A3、A5、A10、A13 的数据层部分，并发创建，并发删除，状态幂等，可见性 |
| `skills-api.test.ts` | 进程内 HTTP | 用 `app.request()` 调用 `createSkillsApi`，数据库用真实的。覆盖 A6、A7、A8、A9、A11、A12 |
| `router.test.ts` | 进程内 tRPC | 用 `t.createCallerFactory(appRouter)` 创建 caller，传入假会话。覆盖 A1 的接口部分，`CONFLICT` 和 `NOT_FOUND` 的映射 |

`repository.test.ts` 里必须有的用例，每条都对应一个会让它失败的错误实现：

| 用例 | 如果实现错了会怎样 |
| --- | --- |
| 20 个并发 `createSkill` 用同一个 slug，恰好 1 个成功，19 个返回 `slug_taken` | 先查后写的实现会出现 2 个以上成功，或者抛唯一约束错误 |
| 10 个并发 `deleteSkill` 删同一个 id，恰好 1 个返回 `true` | 先查后删的实现会返回多个 `true` |
| 对已发布的 Skill 再次发布，`updatedAt` 不变 | 无条件更新的实现会让 `updatedAt` 变大 |
| 草稿创建后，`listPublished` 和 `getPublished` 都看不到它。发布后能看到。取消发布后又看不到 | 可见性漏写 `WHERE` |
| `getPublished` 的返回值没有 `id` 和 `status` 字段 | 用 `SELECT *` 的实现会泄露这两个字段 |
| `updateSkill` 之后 `slug` 不变，`updatedAt` 变大 | 误改 slug，或没刷新时间 |

`skills-api.test.ts` 要覆盖 F10 的全部输入：没有头、`Basic xxx`、没有 `Bearer` 前缀、错误 token、空 token、长度不同的 token。它们都必须是 401，响应体里不含任何 Skill 的字段。

测试断言返回值和错误码，不断言消息文本，也不断言 SQL 的写法。

已知缺口：开发库里可能已有已发布的 Skill，所以“没有已发布的 Skill 时返回空列表”（A16）无法稳定地自动化复现。A16 靠 `docs/demo.sh` 在新建的空库上检查，或者在演示前手工确认。

## 12. 任务拆解

每一步都以一次可执行的检查结束，检查通过才开始下一步。测试先于实现：第 2 步和第 3 步先写测试，看它失败，再写实现。每一步结束时的状态可以单独提交，提交由你决定。

| 步骤 | 内容 | 文件 | 结束检查 |
| --- | --- | --- | --- |
| 1 | 定义 `skillStatuses`、`skill` 表和导出类型，加 `SKILL_API_TOKEN`，推送表结构 | `packages/db/src/schema/skill-status.ts`，`skill.ts`，`schema/index.ts`，`apps/server/.env.schema`，`.env.example`，本地 `.env` | `pnpm db:push` 后 `\d skill` 显示第 4.1 节的列。`pnpm check-types` 通过 |
| 2 | 写字段规则和它的测试 | `packages/api/src/skill/schema.ts`，`apps/server/test/schema.test.ts` | 先看到测试失败，实现后全部通过 |
| 3 | 写数据访问和它的测试，包括并发用例 | `packages/api/src/skill/repository.ts`，`apps/server/test/repository.test.ts` | 第 11 节表里 6 个用例全部通过 |
| 4a | 接入 `skill.*` tRPC 路由 | `packages/api/src/routers/skill.ts`，`routers/index.ts`，`apps/server/test/router.test.ts` | 测试通过。A1、A3、A4 用 `curl` 在运行的服务上再确认一次 |
| 4b | 写 REST 读取接口并挂载 | `apps/server/src/skills-api.ts`，`apps/server/src/index.ts`，`apps/server/test/skills-api.test.ts` | 测试通过。A6 到 A12 用 `curl` 在运行的服务上再确认一次 |
| 5 | 做列表页、新建页、编辑页，改首页、头部、登录跳转，删除 Dashboard | 第 9 节列出的文件 | 浏览器走一遍 A1、A2、A3、A5、A8、A13、A14、A15 |
| 6 | 写运行说明和演示脚本 | `README.md`，`docs/demo.sh` | `docs/demo.sh` 对运行中的服务退出码为 0 |
| 7 | 收尾检查 | 无新文件 | `pnpm check-types` 通过。`pnpm exec ultracite check` 对本次新增和修改的文件无诊断。`pnpm --filter server test` 全部通过 |

并行和串行的划分：

- 第 1 步必须最先做，后面所有步骤都依赖表和类型。第 2 步和第 3 步依次进行，第 3 步用到第 2 步的类型。
- 第 4a 和 4b 在第 3 步之后可以并行。4a 只改 `packages/api`，4b 只改 `apps/server/src`，文件不重叠，不共享写入目标。测试文件各自独立。
- 第 5 步需要 4a 的路由类型，所以在 4a 之后开始，可以和 4b 并行。
- 第 5 步的三个页面共用 `SkillForm`，先写 `SkillForm`，再写依赖它的两个页面。
- 第 6 步最后做，因为演示脚本要对完整系统运行。

## 13. 风险和已按默认处理的事项

| 编号 | 事项 | 处理 |
| --- | --- | --- |
| R1 | 测试直接使用开发库（你的选择）。测试或清理代码有 bug 时，可能误删开发数据 | 清理只按 `zz-test-%` 前缀删除。启动前检查 `DATABASE_URL` 指向本机。并发用例的 slug 全部带随机后缀 |
| R2 | A16（没有已发布 Skill 时返回空列表）无法在开发库里稳定地自动化 | 靠 `docs/demo.sh` 在空库上检查，或演示前手工确认 |
| R3 | 注册页开放，加上单个共享 token，任何知道 token 的人都能读已发布的 Skill | 需求已确认接受。README 注明部署在内网，token 泄露要手工更换 `.env` 并重启服务 |
| R4 | 读取接口没有限流 | 不做。内部使用，题目不要求 |
| R5 | `pnpm db:push` 会修改开发库 | 只新增一张表和一个枚举，不改现有认证表。执行前我会先打印 drizzle-kit 给出的变更列表 |
| R6 | 删除 Dashboard 后，`app/dashboard/` 下的代码丢失 | 它只是脚手架示例，git 历史里仍有，可以恢复 |
| R7 | 并发编辑时，后保存的覆盖先保存的 | 需求已确认接受，没有冲突提示 |
| R8 | 未验证：web 在运行时导入 `@skill-inventory/api/skill/schema`，这要求 Next 能转译 workspace 包里的 TS 源码。`@skill-inventory/ui` 以同样方式导入，`next.config.ts` 没有 `transpilePackages`，所以大概率可行，但 api 包没有试过 | 第 5 步的第一个动作是让 `SkillForm` 导入 schema 并跑 `pnpm --filter web build`。失败时改为在 `next.config.ts` 加 `transpilePackages` |
| R9 | 未验证：`tsx --test` 与 `varlock run --` 组合运行，以及 `createCallerFactory` 的具体写法。两者分别验证过一半 | 第 2 步先跑一个空测试确认脚本可用，再写用例 |

## 14. 本设计对原则的应用

- 把字段规则只写一次（第 5 节），可见性规则只写一次（第 6 节），状态取值只写一次（第 4.2 节）。同一个决定不出现在两个地方。
- 外部输入在边界解析成带类型的值。tRPC 输入用 zod，REST 的 slug 用品牌类型，repository 内部不再校验。
- 写操作每个只用一条语句，重复执行结果相同，并发正确性不靠应用层锁。
- 状态转换表退化成“设为目标值”，所以不建状态机。前端的状态展示用一张表，不写条件分支。
- 不新增依赖，不新增迁移文件，不改认证表，不清理基线 lint。

