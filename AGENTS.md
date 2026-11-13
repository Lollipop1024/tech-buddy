# AGENTS.md — 开发规范

本文件定义 `lollipop-mini-pat`（面试小程序）项目的开发规范，供团队成员与 AI 编码助手共同遵循。
项目技术栈：**Taro 4 + React 18 + TypeScript（strict）+ SCSS + 微信云开发（cloudfunctions）**。

> 与《`docs/interview-miniprogram-plan.md`》互为补充：本文定义「代码级规范」，规划文档定义「架构与业务约定」。涉及 §4.x 章节的内容以规划文档为准。

---

## 1. 总则

1. 所有提交、PR、AI 生成的代码都必须满足本规范；不满足规范视为未达标。
2. 改动若影响既有契约（云函数入参、REST/小程序 API、领域模型），必须先同步更新 `docs/`，再改代码。
3. 优先复用已有工具与模块（如 `services/request.ts`、`utils/`），禁止重复造轮子。
4. 保持「小步提交、可回滚、可审阅」；单文件改动若超过 400 行需拆分或说明。
5. 规范冲突时以「最新决策 + 文档同步」为准；本文档与 `docs/` 冲突时，以最新决策为准并同步修正两处。

---

# 第一部分：代码规范

## 2. 命名约定

| 对象 | 风格 | 示例 |
| --- | --- | --- |
| 文件/目录 | kebab-case | `request.ts`、`question-bank/` |
| 变量/函数 | camelCase | `fetchQuestions`、`rawList` |
| 常量 | UPPER_SNAKE_CASE | `STORAGE_RAW_PREFIX` |
| 类型/接口/枚举 | PascalCase | `QuestionItem`、`QuestionType` |
| React 组件 | PascalCase，与文件同名 | `QuestionCard.tsx` → `QuestionCard` |
| 自定义 Hook | camelCase，必须 `use` 开头 | `useInterview`、`useNetwork` |
| 云函数 | kebab-case | `parseOnUpload` |
| 云数据库集合 | 小写蛇形 | `questions`、`jobs` |
| 存储 key | 段式前缀 `用途/` | `questions-raw/<id>` |
| 测试文件 | `<subject>.test.ts(x)` | `parser-core.test.mjs` |

- 命名须语义清晰、可搜索，禁止 `data1`、`tmp`、`fn` 等无意义命名。
- 布尔变量用 `is/has/can/should` 前缀：`isLoading`、`hasError`。
- 事件处理函数用 `handleXxx` / `onXxx`：`handleSubmit`、`onChange`。
- 类型与值同名冲突时，类型加后缀 `Type`/`I`（本项目约定接口不加 `I`，保持 `QuestionItem` 风格）。
- 魔法数字定义为带语义的常量（见 `utils/constants.ts`），禁止裸写数字（见 §4.2）。

---

## 3. 目录结构

```
lollipop-mini-pat/
├── src/
│   ├── pages/         # 页面（按业务域分子目录：history/ interview/ question-bank/）
│   ├── components/    # 跨页面复用组件
│   ├── hooks/         # 自定义 Hooks（use* 命名）
│   ├── services/      # 云函数/API 封装（唯一网络出口）
│   ├── store/         # zustand 全局状态
│   ├── types/         # 领域模型与共享类型
│   ├── utils/         # 纯函数、常量、格式化
│   ├── router/        # 路由配置
│   ├── styles/        # 全局样式、变量、mixin
│   ├── theme/         # 主题系统
│   ├── config/        # 云开发等运行时配置
│   ├── mock/          # Mock 与种子数据（不含真实用户数据）
│   ├── assets/        # 静态资源（图标、图片）
│   ├── app.tsx        # 应用入口（Provider 装配）
│   └── app.config.ts  # 小程序全局配置
├── cloudfunctions/    # 微信云函数（每个函数独立目录 + 独立 package.json）
├── cloudbase/         # 云数据库迁移脚本（migrations/*.sql）
├── config/            # Taro/构建配置（dev/index/prod）
├── scripts/           # 构建/解析/校验脚本（node mjs）
├── tests/             # 单元测试与集成测试
├── docs/              # 规划与架构文档
└── AGENTS.md          # 本文档
```

- 新增业务域：在 `pages/` 下建 kebab-case 子目录，页面由 `index.tsx` + `index.scss` 组成。
- 新增云函数：在 `cloudfunctions/` 下建独立目录，含 `index.js/ts` 与 `package.json`。
- 公共能力优先放进 `utils/` / `components/`，避免散落在页面内。
- 迁移脚本按时间戳命名（`YYYYMMDDHHMMSS_描述.sql`），保证执行顺序可溯。

---

## 4. 注释要求（核心要求）

**所有代码必须包含详细注释，注释需说明「功能、逻辑、关键参数」。** 注释是代码可维护性的第一保障。

### 4.1 通用原则

- 注释解释 **「为什么」与「怎么做的」**，而非复述代码「做了什么」。
- 对函数/方法、复杂逻辑、魔法数字、外部依赖（云函数、第三方 API）必须注释。
- 关键参数在 JSDoc 的 `@param` 中逐项说明：含义、取值范围、是否必填、默认值。
- 返回值、可能抛出的异常用 `@returns` / `@throws` 标注。
- 改动历史只保留在 Git，不在文件内写 `// 2026-xx 修改` 之类的版本日志。

### 4.2 TypeScript / JavaScript 注释

- 导出的函数、类、接口、类型使用 JSDoc：

```ts
/**
 * 发起统一的网络请求（所有网络出口的唯一通道）
 * @param opts.url - 请求地址（相对或绝对），不含 baseURL
 * @param opts.method - HTTP 方法，默认 'GET'
 * @param opts.data - 请求体，云函数/REST 约定的字段对象
 * @param opts.header - 自定义请求头（鉴权 token 等）
 * @returns 解析后的响应数据（已剥离 statusCode 包装）
 * @throws 当状态码不在 [200, 300) 时抛出 Error，携带状态码
 */
export async function request<T = unknown>(opts: RequestOptions<T>): Promise<T> { /* ... */ }
```

- 行内复杂逻辑加 `//` 注释，说明分支判断的依据与边界条件。
- 魔法数字定义为带语义的常量（见 `utils/constants.ts`），禁止裸写数字：

```ts
// 错误示例
if (res.statusCode >= 200 && res.statusCode < 300) { /* ... */ }

// 正确示例：使用语义常量
const HTTP_OK_MIN = 200
const HTTP_OK_MAX = 300
```

### 4.3 云函数（cloudfunctions）注释

- 每个云函数入口必须说明：触发方式、入参 schema、出参 schema、依赖的云数据库集合/存储桶。
- 业务逻辑拆分的函数同样需 JSDoc，标注关键参数来源（event / 云环境）。

### 4.4 SCSS 注释

- 每个样式块/BEM 区块用 `//` 标注作用范围与适用组件。
- 全局变量、mixin 在 `styles/` 内集中定义并注释用途。

---

## 5. 格式与风格标准（核心要求）

统一风格通过工具链强制，提交前必须全部通过：

| 工具 | 命令 | 作用 |
| --- | --- | --- |
| TypeScript 类型检查 | `npm run type-check` | `tsc --noEmit`，strict 模式 |
| Lint | `npm run lint` | ESLint（含 `@typescript-eslint`、`react-hooks`） |
| 格式化 | Prettier | 保存即格式化，提交前统一 |
| 单元测试 | `npm test` | Node 内置测试运行器（`node --test tests`），改动需补测试 |

### 5.1 强制项

- TypeScript `strict: true`，**禁止 `any`**；未知类型用 `unknown` 后收窄。
- 使用路径别名 `@/*` 导入 `src/` 下模块，禁止相对路径跨层 `../../`（见 `tsconfig.json` `paths`）。
- 统一使用函数组件 + Hooks；状态管理用 `zustand`（`src/store`），服务端状态用 `@tanstack/react-query`。
- 所有网络请求经 `src/services/request.ts`，禁止在页面/hooks 内直接 `Taro.request`。
- 缩进 2 空格，单引号，行尾无分号由 Prettier 统一（以仓库 `.prettierrc` 为准），无未使用变量。
- 文件结尾保留单个换行符。

### 5.2 分层约定

```
页面层 (pages)       → 仅负责 UI 与交互编排，不含业务逻辑
  ↓ 调用
Hooks 层 (hooks)     → 抽取可复用状态/副作用逻辑
  ↓ 调用
服务层 (services)    → 封装云函数/API 调用（唯一网络出口）
  ↓ 使用
类型层 (types)       → 领域模型，驱动全链路类型安全
工具层 (utils)       → 纯函数、常量、格式化
状态层 (store)       → 全局客户端状态
```

---

## 6. 类型约定（核心要求）

1. 全程 `strict` 模式（`strictNullChecks`、`noImplicitAny` 等均开启），**禁止 `any`**；不确定类型用 `unknown` 并配合类型守卫收窄。
2. 对象形状优先用 `interface` 定义；状态机/枚举值用联合字面量类型（`type Status = 'idle' | 'loading' | 'done'`）。
3. 非空断言 `!` 仅在确有把握时使用，且必须 `//` 注释说明为何安全，禁止滥用。
4. 泛型命名语义化（`TData`、`TError`），避免单字母 `T` 造成可读性下降。
5. 云函数入参/出参必须有显式类型，**禁止 `any` 透传**；跨边界（前端↔云函数）的数据结构用共享 `types/` 收敛。
6. 类型与运行时校验分离：静态类型由 TS 保证，运行期契约由云函数入参校验（见 §7.3）与契约测试（见 §12.3）保证。

---

## 7. 错误处理约定

1. 所有 `services/` 调用必须处理 reject：UI 层用 `react-query` 的 `isError`/`onError` 或 `try/catch` 兜底。
2. 抛出的错误需携带**可定位信息**（状态码、操作上下文），禁止吞掉异常或只 `console.log` 后继续。
3. 云函数入参必须校验，非法参数返回明确错误码与 message（建议统一结构 `{ code, message }`），不依赖前端兜底。
4. 网络/云函数失败需给用户**可理解的中文提示**（如「网络异常，请重试」），不暴露原始堆栈。
5. 关键失败路径（支付、提交、解析）需记录日志（见 §8）以便追溯。
6. 不滥用 `any` 吞掉类型错误，类型错误应在编译期暴露。
7. 前端需设置全局错误边界（React ErrorBoundary），避免单点异常导致整页白屏。

---

## 8. 日志规范

1. 统一使用 `Taro.showToast` / `console` 分级输出；调试日志用 `console.debug`，发布前确认非敏感信息不外泄。
2. 日志级别：`debug`（开发期）、`info`（关键流程）、`warn`（可恢复异常）、`error`（阻断性错误）。
3. 禁止在日志中打印用户隐私（手机号、token、完整答案内容）。
4. 云函数日志需包含：函数名、入参摘要、耗时、结果状态，便于在云开发控制台排查。
5. 生产环境关闭 `debug` 级日志（通过 `process.env.NODE_ENV` 控制）。

---

# 第二部分：提交规范

## 9. 提交信息格式与结构

遵循 **Conventional Commits**：

```
<type>(<scope>): <subject>

[可选 body：说明「为什么」与影响范围]
[可选 footer：关联 issue（#123）/ BREAKING CHANGE]
```

- **type**：`feat`（新功能）｜`fix`（修复）｜`docs`（文档）｜`style`（格式）｜`refactor`（重构）｜`test`（测试）｜`chore`（构建/依赖）｜`perf`（性能）｜`build`（构建系统）｜`ci`（CI 配置）
- **scope**：受影响模块，如 `pages`、`services`、`cloudfunctions/parseOnUpload`、`docs`
- **subject**：祈使句、简洁、不超过 50 字，不加句号
- **body**：复杂/非常规改动须说明动机与影响，便于回溯（参考本仓库初始导入的 13 条分层提交）

示例：

```
feat(services): 新增 interview 批量拉取接口
fix(cloudfunctions/parseOnUpload): 修复空文件导致的解析异常
docs: 在 AGENTS.md 补充注释与命名规范
refactor(utils): 抽离格式化函数并补充 JSDoc
```

- 单次提交只解决一件事；大改动拆分为多个逻辑提交（如按「脚手架/文档/后端/页面」分层）。
- 禁止 `--no-verify` 跳过钩子；提交前确保 `type-check` + `lint` + `test` 通过。

---

## 10. 分支命名与管理策略

1. **主分支**：`main` 为保护分支，禁止直接 push，所有变更必须经 PR 合入。
2. **功能分支**：`feat/<kebab-case 描述>`，如 `feat/question-bank-filter`。
3. **修复分支**：`fix/<描述>`，如 `fix/parse-empty-file`。
4. **重构/文档/构建**：`refactor/<描述>`、`docs/<描述>`、`chore/<描述>`。
5. **紧急热修**：`hotfix/<描述>`，从 `main` 切出，验证后合回 `main` 并可打 Tag。
6. 分支描述一律 kebab-case，命名体现意图，避免 `test1`、`tmp` 等。
7. **生命周期**：功能分支合并入 `main` 后立即删除（本地与远程），保持仓库整洁。
8. 长期分支须定期 `rebase main` 或合并最新 `main`，避免大规模偏离导致合并冲突。
9. **版本发布**：用语义化版本 Tag `vX.Y.Z`（如 `v0.1.0`），重大不兼容变更升主版本并记录 BREAKING CHANGE。

---

## 11. 代码审查流程要求

1. 所有合入 `main` 的变更必须经 **PR + 至少 1 人 review**；个人项目可自审但须走 PR 留痕。
2. PR 标题使用 Conventional Commits 格式；描述须包含「背景 / 改动点 / 影响范围 / 验证方式」。
3. PR 必须通过 CI（`type-check` + `lint` + `test`）方可合并；CI 失败禁止合并。
4. 禁止 `--no-verify` 跳过 `pre-commit` / `commit-msg` 钩子。
5. 审查关注点：契约兼容性、类型安全（无 `any` 透传）、错误处理与中文提示、注释与文档同步、无硬编码密钥/敏感信息。
6. **合并策略**：优先 `squash merge` 保持 `main` 线性历史；功能分支合并后删除。
7. 大型 PR（>400 行或跨多模块）须拆分提交或附设计说明，降低审查成本。

---

# 第三部分：协作与质量保障规则

## 12. 测试要求

1. **改动必带测试**：新增/修改公共函数、解析逻辑、领域模型、服务层契约时，必须补或改对应测试。
2. **测试框架**：Node 内置测试运行器（`node --test tests`）；测试文件命名 `<subject>.test.mjs/ts`，置于 `tests/`。
3. **测试分层**：
   - 单元测试：纯函数 / `utils` / `parser-core` 等核心逻辑；
   - 集成测试：`services` 与云函数的契约一致性；
   - 契约测试：`schema-contract` 校验领域模型与云数据库 schema 对齐。
4. **覆盖率门槛**：核心逻辑（`utils/`、`scripts/parser-*`、`services/`）须有测试覆盖；新增公共函数必带测试。
5. 提交前 `npm test` 必须全绿；CI 失败禁止合并（见 §11）。
6. **Mock 数据**集中放 `src/mock/`，禁止提交真实用户隐私数据。
7. 推荐「红-绿-重构」节奏：先写失败测试，再实现，最后重构。

---

## 13. 文档更新约定

1. 架构/业务约定统一沉淀到 `docs/interview-miniprogram-plan.md`，新增能力先补文档再实现。
2. 领域模型（如 `QuestionItem`、存储前缀、集合名）的变更必须同步 `types/` 与 `utils/constants.ts`，并在文档对应 § 章节更新（当前约定见 §4.5 / §4.10 / §4.11）。
3. 重要设计决策、约束边界在文档中记录「为什么」，避免后人误改。
4. `AGENTS.md` 与 `docs/` 出现冲突时，以最新决策为准并同步修正两处。
5. README/规划文档随功能迭代更新，不保留过期示例与废弃接口说明；本文档章节调整时同步修订内部交叉引用。

---

## 14. 依赖管理原则

1. **锁定依赖**：`package-lock.json` 必须提交；修改依赖后必须重装并提交 lock，禁止手动改 lock 后不重装。
2. **新增评估**：优先复用已有依赖（查 `package.json`）；确需新增时选活跃维护、体积小、License 兼容的包，并在 PR 说明引入理由。
3. **分层归类**：仅运行时需要才放 `dependencies`；构建/类型/测试工具放 `devDependencies`。
4. **版本策略**：使用 `^` 主版本范围，禁止 `*`；安全更新走 `npm audit fix` 并复核影响。
5. **云函数依赖隔离**：每个 `cloudfunctions/*/package.json` 独立声明，不共享根 `node_modules`，部署时各自安装。
6. **禁止入库**：`node_modules/`、`.env`、构建产物（`dist/`、`.taro/`、`.lh/`、`.swc/`）一律忽略（见 `.gitignore`）。
7. **定期审查**：执行 `npm outdated` 检查过期依赖；重大升级单独 PR 并说明兼容性影响。

---

## 15. AI 编码助手约定

- 生成代码默认满足本规范（注释、命名、分层、无 `any`、类型与错误处理约定）。
- 涉及云函数/API/领域模型的改动，先检索 `docs/` 与现有 `types/` 是否已有约定，复用而非新建。
- 变更后主动运行 `npm run type-check && npm run lint && npm test`，确保全绿再交付。
- 不确定既有约定时，优先查阅 `docs/interview-miniprogram-plan.md` 或询问维护者，不臆造契约。
- 扩展/修订本文档时保持三大类别（代码规范 / 提交规范 / 协作与质量保障）结构，新增规则须清晰、可执行、与既有规则无冲突。

---

## 16. 管理平面（apps/admin-tool / shared）适用范围与例外

> 本节为通用规范的「适用范围澄清与例外」，不改变上述三大类别主体结构。涉及管理平面前端的改动，先读本节能界。

### 16.1 适用范围
- **`apps/admin-tool/`**：题库管理平面前端（Vite + React 18 + TypeScript），独立包、独立 `package.json` / `node_modules`，与小程序（`src/`）无构建耦合。职责：解析 Markdown → 规则/LLM 生成题 → LLM 审核 → 导出 `bank.json` + `quiz.json` → 上传 `cloudfunctions/admin`。
- **`shared/`**：跨端解析核心（单一源码 / single source of truth），被 `apps/admin-tool`、`scripts/`、`cloudfunctions/admin` 共同消费。属「共享层」，受全仓库通用规范约束（注释、契约、测试）。

### 16.2 规范例外（仅限 `apps/admin-tool/`）
- **格式化**：采用 4 空格缩进 + 分号（以其自身 `.prettierrc` 为准），与小程序「2 空格无分号」并存；以各自配置文件为最终依据，禁止跨项目套用。
- **`any` 使用**：`apps/admin-tool/src/core` 解析中间结构动态性强，允许在核心解析层局部使用 `any`；对外导出与 UI 层仍优先具体类型。其余模块遵循通用「禁 `any`」原则。
- **导入路径**：允许相对路径 `../../../shared/src`（跨 `apps/admin-tool` → `shared`），不强制 `@/*` 别名；根小程序 `src/` 仍须用 `@/*`。

### 16.3 共享核心铁律（阻断性）
- `shared/src` 下的 `parser-core` / `bundle-adapter` / `quiz-gen` / `validate` / `types` / `hash` 为**唯一权威实现**。`apps/admin-tool` 与 `scripts/` 必须引用 `shared/`，**禁止**在各自目录复制解析核心。
- **哈希单一实现**：统一使用 `shared/src/hash`（cyrb53，输出 14 位 hex），禁止在 `apps/admin-tool`、`scripts/` 另行实现或改用 `sha256`/`md5` 等，确保同一源文档三端 `sourceHash` 完全一致（幂等回归与端上校验的前提）。
- `scripts/` 不存放任何解析核心实现；通过 `scripts/sync-shared.mjs`（esbuild）把 `shared/` 编译为 `scripts/_gen/shared.{mjs,cjs}`（生成物，已被 `.gitignore` 忽略），由 CLI / 测试统一引用。**禁止**在 `scripts/` 手维护 `parser-core` / `bundle-adapter` / `quiz-gen` 等解析副本。
- **云函数已收敛**：云端 `parse` action、`parse-handler.cjs`、`parser-core.cjs`（手维护副本）已随「解析只留 shared + admin-tool 上传 bundle」下线移除；云端仅保留 `replaceBundle` action（接收 bundle 整包覆盖写库）。`cloudfunctions/admin` 不再含任何解析核心副本，共享核心铁律已完全落地。

### 16.4 命名澄清
- `apps/admin-tool`（管理平面前端）与 `cloudfunctions/admin`（管理平面云端接收端）是一对，共享 `docs/data-model.md` 的 `bank` / `quiz` 契约；其余 `cloudfunctions/*` 属消费平面。
- `shared/` 与 `scripts/` 分工：`shared/` 是跨端纯逻辑，`scripts/` 是 Node 下的编排/CLI/同步（引用 `shared/`）。

### 16.5 workspace 与 CI
- 根 `package.json` 已声明 `workspaces: ["apps/*", "shared/*"]`；各子包独立安装依赖。
- CI 须分别对各包执行 `type-check` / `lint` / `build`（含 `apps/admin-tool`），禁止只在根小程序维度漏检管理平面。
