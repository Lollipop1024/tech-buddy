# AGENTS.md — 开发规范

本文件定义 `lollipop-mini-pat`（面试小程序）项目的开发规范，供团队成员与 AI 编码助手共同遵循。
项目技术栈：**Taro 4 + React 18 + TypeScript（strict）+ SCSS + 微信云开发（cloudfunctions）**。

> 与《`docs/tech-buddy-plan.md`》互为补充：本文定义「代码级规范」，规划文档定义「架构与业务约定」。涉及 §4.x 章节的内容以规划文档为准。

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
| 文件/目录 | kebab-case | `knowledge.ts`、`category-card/` |
| 变量/函数 | camelCase | `fetchCatalog`、`rawList` |
| 常量 | UPPER_SNAKE_CASE | `STORAGE_KNOWLEDGE_STATE` |
| 类型/接口/枚举 | PascalCase | `KnowledgeEntry`、`CategoryKey` |
| React 组件 | PascalCase，与文件同名 | `EntryListItem.tsx` → `EntryListItem` |
| 自定义 Hook | camelCase，必须 `use` 开头 | `useKnowledge`、`useNetwork` |
| 云函数 | kebab-case | `admin` |
| 云数据库集合 | 小写蛇形 | `knowledge_catalog`、`knowledge_entries`、`admin_audit` |
| 存储 key | 段式前缀 `用途/` | `app:knowledge-state` |
| 测试文件 | `<subject>.test.mjs` | `knowledge-catalog.test.mjs` |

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
│   ├── pages/         # 页面（home/ categories/ category/ entry/ favorites/ mine/ admin/）
│   ├── components/    # 跨页面复用组件（layout/ knowledge/ design/ ui/）
│   ├── hooks/         # 自定义 Hooks（useKnowledge 等）
│   ├── services/      # 云函数封装（唯一网络出口）+ 知识库检索/校验
│   ├── store/         # zustand 全局状态（仅 UI/用户态）
│   ├── types/         # 领域模型（knowledge.ts 为权威）
│   ├── utils/         # 纯函数、常量、格式化
│   ├── router/        # 路由配置
│   ├── styles/        # 全局样式、变量、mixin
│   ├── theme/         # 主题系统
│   ├── config/        # 云开发等运行时配置
│   ├── mock/          # 种子知识目录 JSON（不含真实用户数据）
│   ├── assets/        # 静态资源（图标、图片）
│   ├── app.tsx        # 应用入口（主题/错误边界装配）
│   └── app.config.ts  # 小程序全局配置
├── cloudfunctions/    # 微信云函数（admin：鉴权 + catalog action）
├── cloudbase/         # 云数据库初始化脚本
├── config/            # Taro/构建配置（dev/index/prod）
├── tests/             # node:test 契约与逻辑测试
├── docs/              # 规划与架构文档
└── AGENTS.md          # 本文档
```

- 新增业务域：在 `pages/` 下建 kebab-case 子目录，页面由 `index.tsx` + `index.module.scss` 组成。
- 内容只允许一种实体形态：知识点条目；禁止引入题型、选项、判分或组卷概念。
- 公共能力优先放进 `utils/` / `components/`，避免散落在页面内。
- 新页面样式必须写移动端优先的响应式断点（见 `docs/tech-buddy-plan.md` §3）。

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
   - 单元测试：目录校验 / 检索 / `utils` 等纯逻辑；
   - 集成测试：`services/knowledge.ts` 与 `cloudfunctions/admin` 的 action 契约一致性；
   - 契约测试：`knowledge-catalog.test.mjs` 校验种子 JSON、类型字段与分类引用。
4. **覆盖率门槛**：核心逻辑（`services/knowledge.ts`、`utils/`）须有测试覆盖；新增公共函数必带测试。
5. 提交前 `npm test` 必须全绿；CI 失败禁止合并（见 §11）。
6. **Mock 数据**集中放 `src/mock/`，禁止提交真实用户隐私数据。
7. 推荐「红-绿-重构」节奏：先写失败测试，再实现，最后重构。

---

## 13. 文档更新约定

1. 架构/业务约定统一沉淀到 `docs/tech-buddy-plan.md`，数据契约沉淀到 `docs/data-model.md`；新增能力先补文档再实现。
2. 领域模型（如 `KnowledgeEntry`、存储键、集合名）的变更必须同步 `src/types/knowledge.ts` 与 `src/mock/knowledge-catalog.json`，并在文档对应章节更新。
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
- 不确定既有约定时，优先查阅 `docs/tech-buddy-plan.md` 与 `docs/data-model.md` 或询问维护者，不臆造契约。
- 扩展/修订本文档时保持三大类别（代码规范 / 提交规范 / 协作与质量保障）结构，新增规则须清晰、可执行、与既有规则无冲突。

---

## 16. 内容管理平面（小程序内 admin 分包）

> 本节明确重构后的管理端边界；旧版 `apps/` / `shared/` 与旧出题流水线已整体删除，禁止恢复。当前 `scripts/` 仅允许放置内容解析与数据集构建工具。

### 16.1 适用范围
- **管理端**仅在 `src/pages/admin/` 分包中实现，复用同一套 Taro + React 技术栈与设计组件，不再维护独立 Vite 子应用。
- 管理端职责：数据集文件批量导入发布（导入即生效）与用户反馈管理（查看/筛选/状态标记）。内容唯一事实源是本机 Markdown，经控制台单向解析构建；手机端不提供整包 JSON 粘贴、专题/条目编辑、站点设置与一键清空。
- `cloudfunctions/admin` 是唯一云端入口，提供目录、反馈与账户三组 action：目录侧 `checkAdmin` / `getCatalog` / `getEntries` / `replaceCatalog` / `replaceDirection` / `clearCatalog`；反馈侧公开 `submitFeedback` / `getMyFeedback`，管理端 `getFeedback` / `updateFeedbackStatus`；账户侧公开 `login` / `sendPhoneCode` / `loginByPhone` / `getUserState` / `saveUserState`（登录与同步契约见 docs/data-model.md §5.3）。骨架存 `knowledge_catalog` 单文档，正文按方向分片存 `knowledge_entries`，用户反馈逐条存 `feedback` 集合，账户存 `users` / `phone_codes` / `phone_bindings`，同步态存 `user_knowledge_state`，不存在条目级集合。`clearCatalog` 为破坏性操作：必须显式 `confirm: true`，管理台入口需二次确认，无论成败都写审计；反馈的读取与处理不在公开白名单内，云函数侧二次鉴权，联系方式仅管理员可见。

### 16.2 数据与契约边界
- 内容数据源为 `src/mock/knowledge-catalog.json`（本地种子，结构完整的最小样本）与云端 `knowledge_catalog`（骨架）+ `knowledge_entries`（正文按方向分片），类型契约在 `src/types/knowledge.ts`。
- 内容格式、字段约束、存储键与迁移规则见 `docs/data-model.md`；任何字段变更必须先改文档与 JSON，再改类型与页面。
- 目录写入由 `services/knowledge.ts` 的 `normalizeCatalog` 与云函数 `actions/catalog.js` 双重校验；不允许部分更新或绕过校验。

### 16.3 禁止引入的概念
- 不得新增题型、选项、正确答案、判分、组卷、练习会话、每日任务、错题本等相关字段、组件、路由或依赖。
- 不得重新引入 `apps/`、`shared/` 或任何题型/判分流水线；当前 `scripts/` 仅保留 `parse-interview-md.mjs`、`keyword-match.mjs`、`render-mermaid.mjs`、`build-dataset.mjs` 等内容整理工具，渲染器实现统一放在 `scripts/lib/`，端上不引入 Mermaid 运行时。
- 不得引入模型生成的结构化大纲、条目级正文存储或模型密钥配置；原文逐字展示，内容组织只来自源文档标题与四方向配置。
- 管理端写操作必须经 `AdminGate` 鉴权；开发期可用 `ADMIN_DEV_BYPASS=1`，生产必须配置 `ADMIN_OPENID`。

---

## 17. 内容解析与发布约定

- 面试题 Markdown 的结构模板、字段顺序、新增题与追问扩展规则统一以 `docs/content-authoring-spec.md` 为准；新增或修改源文档前先读该规范，提交前执行 `npm run content:validate`，新增文件必须 0 警告、修改文件不得增加警告。
- 源文档正本/派生关系与四方向配置统一登记在 `scripts/sources.json`；参考站 25 类映射放在 `scripts/reference-category-map.json`，只作为可选对齐标签，不作为主分类。禁止把索引或手册当题库直接导入。
- 主分类是管理员上传时选定的四方向：`frontend / backend / ai / scenario`；解析器可按章节标题自动纠正混装文档中的方向，并在报告中留下警告。关键词匹配统一走 `scripts/keyword-match.mjs`：英文按 token 边界匹配（禁止 `ai` 命中 `chain`），中文按规范化短语匹配，弱证据/平票沿用文件方向；禁止在解析脚本里另写一套 `includes` 匹配。
- 章节层级来自原文标题（如 `第一部分：Java基础（40-50分钟）`）自动解析，保留 `timeBudget`；解析器不得改写原文 `answer`，也不得生成任何派生讲解。
- `scripts/parse-interview-md.mjs` 负责切题、去重、生成 `sourceHash` 与 chunk，`scripts/build-dataset.mjs` 只输出单包目录（`manifest + catalog`），不得再产出条目分包或其他派生内容。
- 端上唯一内容形态是原文：详情页使用 `AnswerContent` 渲染受限 Markdown，不提供任何结构化版本切换；目录字段中不得再出现大纲标记。
- 本机 Web 控制台位于 `tools/console/`，只监听本机；默认 `npm run console` 使用 Vite HMR + API watch，不再需要改代码后手动重启。源目录、sources 路径、页面标题、预览条数与轮询/日志上限等运行参数统一从 `tools/console/console-config.json` 读取，禁止在页面或服务端新增同类写死常量；控制台不保存任何密钥或模型配置。
- 控制台生成临时 `scripts/_gen/console-sources.json` 驱动解析器，必须继承用户 `sources.json` 中同名文件的关键词与 profile，新上传文件回退到所选方向关键词；禁止写入空 `matchKeywords` 造成方向不匹配误报。恢复默认源必须清理该文件。
- 解析范围必须绑定用户勾选文件；解析成功后自动构建数据集。内容重置必须显式确认，只清除解析结果、构建产物与任务历史，不得删除运行参数。预览只读，不修改解析产物。
- 稳定发布路径：控制台解析文档 → 下载数据集 JSON → 小程序管理台「批量导入数据包」发布目录。支持一次选择多个文件（`chooseMessageFile` 的 `count` 上限 100），逐文件独立解析后按方向发布：单方向包走 `replaceDirection` 增量更新该方向（其余方向线上内容保持不变），四方向齐全的整包走 `replaceCatalog` 整包发布；因此更新单个方向无需先把所有方向合并成整包。批量导入时单个文件失败不影响其它文件，同一方向多文件后选者覆盖先选者。Web 直传云端为后续扩展，需先解决微信运行时云环境的本机凭据与调用链。
- 本地种子仅作离线兜底，体积受主包预算约束：`npm run dataset:slim-seed` 按「保留全部分类与章节、每章节保留 2 条代表性条目、剔除 diagrams 与 highlightedBlocks」的口径瘦身。种子瘦身不得削减构建期产物能力的测试覆盖——图表与高亮改用固定 fixture 验证。
