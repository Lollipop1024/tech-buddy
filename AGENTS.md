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

---

## 2. 注释规范（核心要求）

**所有代码必须包含详细注释，注释需说明「功能、逻辑、关键参数」。** 注释是代码可维护性的第一保障。

### 2.1 通用原则

- 注释解释 **「为什么」与「怎么做的」**，而非复述代码「做了什么」。
- 对函数/方法、复杂逻辑、魔法数字、外部依赖（云函数、第三方 API）必须注释。
- 关键参数在 JSDoc 的 `@param` 中逐项说明：含义、取值范围、是否必填、默认值。
- 返回值、可能抛出的异常用 `@returns` / `@throws` 标注。
- 改动历史只保留在 Git，不在文件内写 `// 2026-xx 修改` 之类的版本日志。

### 2.2 TypeScript / JavaScript 注释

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

### 2.3 云函数（cloudfunctions）注释

- 每个云函数入口必须说明：触发方式、入参 schema、出参 schema、依赖的云数据库集合/存储桶。
- 业务逻辑拆分的函数同样需 JSDoc，标注关键参数来源（event / 云环境）。

### 2.4 SCSS 注释

- 每个样式块/BEM 区块用 `//` 标注作用范围与适用组件。
- 全局变量、mixin 在 `styles/` 内集中定义并注释用途。

---

## 3. 代码风格规范（核心要求）

统一风格通过工具链强制，提交前必须全部通过：

| 工具 | 命令 | 作用 |
| --- | --- | --- |
| TypeScript 类型检查 | `npm run type-check` | `tsc --noEmit`，strict 模式 |
| Lint | `npm run lint` | ESLint（含 `@typescript-eslint`、`react-hooks`） |
| 格式化 | Prettier | 保存即格式化，提交前统一 |
| 单元测试 | `npm test` | Vitest，改动需补测试 |

### 3.1 强制项

- TypeScript `strict: true`，**禁止 `any`**；未知类型用 `unknown` 后收窄。
- 使用路径别名 `@/*` 导入 `src/` 下模块，禁止相对路径跨层 `../../`（见 `tsconfig.json` `paths`）。
- 统一使用函数组件 + Hooks；状态管理用 `zustand`（`src/store`），服务端状态用 `@tanstack/react-query`。
- 所有网络请求经 `src/services/request.ts`，禁止在页面/hooks 内直接 `Taro.request`。
- 缩进 2 空格，单引号，行尾无分号由 Prettier 统一（以仓库 `.prettierrc` 为准），无未使用变量。
- 文件结尾保留单个换行符。

### 3.2 分层约定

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

## 4. 命名规范

| 对象 | 风格 | 示例 |
| --- | --- | --- |
| 文件/目录 | kebab-case | `request.ts`、`question-bank/` |
| 变量/函数 | camelCase | `fetchQuestions`、`rawList` |
| 常量 | UPPER_SNAKE_CASE | `STORAGE_RAW_PREFIX` |
| 类型/接口/枚举 | PascalCase | `QuestionItem`、`QuestionType` |
| React 组件 | PascalCase，与文件同名 | `QuestionCard.tsx` → `QuestionCard` |
| 云函数 | kebab-case | `parseOnUpload` |
| 云数据库集合 | 小写蛇形 | `questions`、`jobs` |
| 存储 key | 段式前缀 `用途/` | `questions-raw/<id>` |

- 命名须语义清晰、可搜索，禁止 `data1`、`tmp`、`fn` 等无意义命名。
- 布尔变量用 `is/has/can/should` 前缀：`isLoading`、`hasError`。
- 类型与值同名冲突时，类型加后缀 `Type`/`I`（本项目约定接口不加 `I`，保持 `QuestionItem` 风格）。

---

## 5. 目录结构规范

```
lollipop-mini-pat/
├── src/
│   ├── pages/         # 页面（按业务域分子目录：history/ interview/ question-bank/）
│   ├── components/    # 跨页面复用组件
│   ├── hooks/         # 自定义 Hooks
│   ├── services/      # 云函数/API 封装（统一出口）
│   ├── store/         # zustand 全局状态
│   ├── types/         # 领域模型与共享类型
│   ├── utils/         # 纯函数、常量、格式化
│   ├── router/        # 路由配置
│   ├── styles/        # 全局样式、变量、mixin
│   ├── app.tsx        # 应用入口（Provider 装配）
│   └── app.config.ts  # 小程序全局配置
├── cloudfunctions/    # 微信云函数（每个函数独立目录）
├── config/            # Taro/构建配置
├── scripts/           # 构建/校验脚本（node mjs）
├── tests/             # 单元测试与集成测试
├── docs/              # 规划与架构文档
└── AGENTS.md          # 本文档
```

- 新增业务域：在 `pages/` 下建 kebab-case 子目录，页面由 `index.tsx` + `index.scss` 组成。
- 新增云函数：在 `cloudfunctions/` 下建独立目录，含 `index.js/ts` 与 `package.json`。
- 公共能力优先放进 `utils/` / `components/`，避免散落在页面内。

---

## 6. 提交信息规范

遵循 **Conventional Commits**：

```
<type>(<scope>): <subject>
```

- **type**：`feat`（新功能）｜`fix`（修复）｜`docs`（文档）｜`style`（格式）｜`refactor`（重构）｜`test`（测试）｜`chore`（构建/依赖）｜`perf`（性能）
- **scope**：受影响模块，如 `pages`、`services`、`cloudfunctions/parseOnUpload`、`docs`
- **subject**：祈使句、简洁、不超过 50 字，不加句号

示例：

```
feat(services): 新增 interview 批量拉取接口
fix(cloudfunctions/parseOnUpload): 修复空文件导致的解析异常
docs: 在 AGENTS.md 补充注释与命名规范
refactor(utils): 抽离格式化函数并补充 JSDoc
```

- 单次提交只解决一件事；大改动拆分为多个逻辑提交。
- 禁止 `--no-verify` 跳过钩子；提交前确保 `type-check` + `lint` + `test` 通过。

---

## 7. 错误处理规范

1. 所有 `services/` 调用必须处理 reject：UI 层用 `react-query` 的 `isError`/`onError` 或 `try/catch` 兜底。
2. 抛出的错误需携带**可定位信息**（状态码、操作上下文），禁止吞掉异常或只 `console.log` 后继续。
3. 云函数入参必须校验，非法参数返回明确错误码与 message，不依赖前端兜底。
4. 网络/云函数失败需给用户**可理解的中文提示**（如「网络异常，请重试」），不暴露原始堆栈。
5. 关键失败路径（支付、提交、解析）需记录日志（见 §8）以便追溯。
6. 不滥用 `any` 吞掉类型错误，类型错误应在编译期暴露。

---

## 8. 日志规范

1. 统一使用 `Taro.showToast` / `console` 分级输出；调试日志用 `console.debug`，发布前确认非敏感信息不外泄。
2. 日志级别：`debug`（开发期）、`info`（关键流程）、`warn`（可恢复异常）、`error`（阻断性错误）。
3. 禁止在日志中打印用户隐私（手机号、token、完整答案内容）。
4. 云函数日志需包含：函数名、入参摘要、耗时、结果状态，便于在云开发控制台排查。
5. 生产环境关闭 `debug` 级日志（通过 `process.env.NODE_ENV` 控制）。

---

## 9. 文档维护规范

1. 架构/业务约定统一沉淀到 `docs/interview-miniprogram-plan.md`，新增能力先补文档再实现。
2. 领域模型（如 `QuestionItem`、存储前缀、集合名）的变更必须同步 `types/` 与 `utils/constants.ts`，并在文档对应 § 章节更新（当前约定见 §4.5 / §4.10 / §4.11）。
3. 重要设计决策、约束边界在文档中记录「为什么」，避免后人误改。
4. `AGENTS.md` 与 `docs/` 出现冲突时，以最新决策为准并同步修正两处。
5. README/规划文档随功能迭代更新，不保留过期示例与废弃接口说明。

---

## 10. AI 编码助手约定

- 生成代码默认满足本规范（注释、命名、分层、无 `any`）。
- 涉及云函数/API/领域模型的改动，先检索 `docs/` 与现有 `types/` 是否已有约定，复用而非新建。
- 变更后主动运行 `npm run type-check && npm run lint && npm test`，确保全绿再交付。
- 不确定既有约定时，优先查阅 `docs/interview-miniprogram-plan.md` 或询问维护者，不臆造契约。
