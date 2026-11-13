# 个人免费版面试小程序 — 技术与实施方案

> 状态：方案定型（持续更新）
> 最后更新：2026-11-08
> 维护人：luodi
> 视觉依据：页面布局 / 结构 / Tab 构成 / 路由以 Pixso 画布为唯一视觉依据；本文档仅定义技术与架构约束。

---

## 0. 定位与核心约束（个人免费版）

**最终方向**：以 **Taro 类原生小程序**为交付形态，在 Taro 之上**最大化使用 React 生态**（Hooks / 状态管理 / 路由 / 请求 / UI / 样式 / 构建），同时通过 Taro 一套代码可编译到微信小程序与 H5，H5 先发验证、原生后发。

| 约束 | 影响 |
|---|---|
| 个人主体（非企业） | 不能微信认证（免 300 元/年）、不能用支付/直播等 API；部分类目受限 |
| 合法请求域名需 ICP 备案 | 自建后端需备案域名 → 优先用云开发规避 |
| 内容安全审查 | 含 UGC / AI 输出的小程序必须接 `security.msgSecCheck`，否则上架被拒 |
| 原生端无浏览器环境 | **react-router-dom / react-dom 的 DOM 能力不可用** → 路由统一走 Taro 路由 |
| 免费额度 | 云开发免费配额 + AI 厂商免费 token / 额度 |

**核心架构决策**：前端 Taro(React) + 微信云开发(CloudBase) 后端 + 云函数内调用免费 AI。免服务器、免备案、密钥不落前端。

---

## 1. 技术栈清单（围绕 React 生态 + 与 Taro 的集成）

### 1.1 框架底座

| 技术 | 版本 | 选择理由 | 与 Taro 的集成方式 |
|---|---|---|---|
| **Taro** | 4.3.2（React 模式，Vite 编译） | 唯一能在「微信小程序原生运行时」上跑 React 的框架；同一份 React 代码可编译到 weapp / h5 / 支付宝 / 抖音 | Taro 内置 `react-reconciler`，把 React 组件树编译成小程序原生渲染指令 |
| **React** | 18.x（19 视 Taro 版本兼容情况） | React 官方本体，函数组件 + Hooks 是唯一推荐范式 | 由 Taro 作为渲染后端接管，Hooks / 组件模型与原生 React **完全一致** |
| **TypeScript** | 5.x（strict） | React 官方强烈推荐；类型即组件契约 | Taro 工程原生支持 TS，编译期类型检查 |

### 1.2 React 相关技术

| 维度 | 选型 | 版本 | 选择理由 | 与 Taro 的集成方式 |
|---|---|---|---|---|
| **Hooks** | React 内置 Hooks + 自定义 Hooks | React 18 | `useState/useEffect/useReducer/useContext/useMemo/useCallback/useRef` 是组件化与逻辑复用的核心；自定义 Hook 封装业务逻辑 | 原生 React 能力，Taro 下零差异；自定义 Hook 放在 `src/hooks/` |
| **状态管理（客户端）** | **Zustand** | 4.x/5.x | 轻量、贴合 Hooks（无样板代码），store 在 H5 与原生端通用 | 纯 JS 库，直接在 Taro 组件里 `useStore(selector)` 订阅，无需任何适配 |
| **状态管理（服务端）** | **TanStack Query** | 5.x | 把「异步/缓存/重试/分页」从组件剥离，是 React 官方生态主流的服务端状态方案 | 框架无关；`queryFn` 内调用 `services/cloud.ts` 的 `callCloud`，组件用 `useQuery/useMutation`，跨端通用 |
| **路由** | **Taro 内置路由** | Taro 4 | 原生小程序无 DOM history，**react-router-dom 不可用**；Taro 路由在 H5 与原生端通用，支持页面注册、动态参数、导航栈、分包懒加载 | `app.config.ts` 的 `pages` 即路由表；`Taro.navigateTo` 等做导航；`useRouter()` 取参。可封装 `router/` 服务层练「路由管理」 |
| **请求库** | 统一云函数调用出口 `services/cloud.ts`（+ TanStack Query） | Taro 4 | 小程序不能浏览器 `fetch` 直连；本项目**不设自定义 HTTP 端点**，所有能力经单一云函数按 `action` 分发 | `callCloud(action, data)` 封装 `Taro.cloud.callFunction`，统一错误与鉴权；`queryFn` 与页面均只依赖它（§3.1） |
| **UI 组件库** | **NutUI（React 版，Taro 适配）** | 4.x | React 组件化设计范例，Taro 官方适配，跨端样式一致；同时自写组件练封装 | 作为 Taro React 组件直接 `import` 使用，与普通 React 组件无异 |
| **样式方案** | **CSS Modules（.module.scss）+ 设计变量** | Taro 内置 | React 官方文档推荐的作用域样式，零额外心智；`rpx` 自动适配多屏 | Taro 编译期把 `*.module.scss` 转成局部类名，跨端无冲突；变量放 `styles/tokens.scss` |
| **构建工具** | **Taro CLI（底层 Vite / Webpack5）** | Taro 4 | Taro 4 支持 Vite 编译内核，开发/构建快；一条命令编译多端 | `taro build --type weapp` / `--type h5`；无需手写构建配置 |
| **测试** | **Node 内置 `node:test`**（解析器 / 云函数逻辑 / 前后端契约） | Node 20+ | 解析与云函数纯逻辑无需 DOM，零额外依赖、与云函数同运行时；React 组件测试后续按需引入 RTL | `npm test` 跑 `tests/*.test.mjs`；`npm run verify:parsing` 做真实题库回归；H5 关键流程后续补 Playwright E2E |
| **规范** | **ESLint（typescript-eslint）+ Prettier** | 最新 | 社区标配，约束即学习纪律 | Taro 工程内置 ESLint 配置，补充 React Hooks 规则 |

### 1.3 后端 / AI（非 React，但构成完整方案）

- **微信云开发 CloudBase（首选）**：云函数（Node.js）/ 云数据库 / 云存储；默认域名 `*.tcb.qclouduni.com` 已预置为合法域名、免备案。
- **AI（免费 / 开源，密钥在云函数）**：SiliconFlow（免费开源模型兜底）、DeepSeek（便宜）、智谱 GLM / 通义千问 / Kimi（免费 token）。封装 **AI Provider 抽象层** 便于切换兜底。

---

## 2. 项目目录结构（职责 + 关键文件）

```
tech-buddy/
├─ config/
│  ├─ index.ts                 # Taro 多端编译配置（weapp/h5），插件与别名
│  └─ dev.ts / prod.ts         # 环境差异化配置
├─ src/
│  ├─ app.config.ts            # ★路由表 + tabBar + subPackages（admin 独立分包）
│  ├─ app.tsx                  # ★App 根组件（React）：挂载 QueryClientProvider
│  ├─ app.scss                 # 全局样式（Taro 4 由 app.tsx 自动装配，无需 index.tsx）
│  ├─ index.html               # H5 入口模板（显式 /app.config.ts 入口）
│  ├─ pages/                   # 路由级页面（每个子目录 = 一个路由）
│  │  ├─ interview/ question-bank/ history/ mine/   # Tab 构成与页面视觉结构以 Pixso 画布为准（当前 4 Tab：首页/小试牛刀/题库/我的）；interview/history 为规划页
│  │  └─ admin/                # ★分包：upload / documents / questions
│  ├─ components/
│  │  ├─ AdminGate.tsx         # ★管理页唯一权限闸门
│  │  ├─ interview/            # 复合组件：Question / Answer
│  │  └─ ui/                   # 基础件：Card
│  ├─ hooks/
│  │  ├─ useInterview.ts       # 单页流程状态机（useReducer）
│  │  └─ useAdmin.ts           # 会话级管理员布尔（云端判定）
│  ├─ store/                   # Zustand 跨页 UI/会话态（session / user）
│  ├─ services/
│  │  ├─ cloud.ts              # ★唯一后端调用出口 callCloud
│  │  ├─ interview.api.ts      # TanStack Query 定义（前台只读）
│  │  ├─ admin.api.ts          # 管理台 action 封装
│  │  └─ ai.ts                 # AI 代理（§5.2 待接入）
│  ├─ router/index.ts          # 语义化导航收口
│  ├─ types/                   # 分层契约：domain.ts / admin.ts / index.ts
│  └─ styles/                  # tokens.scss / mixins.scss
├─ scripts/                    # 离线工具链
│  ├─ parser-core.cjs          # ★解析核心唯一源码（含 QUESTION_SCHEMA）
│  ├─ parser-core.mjs          # ESM 适配层
│  ├─ parse-md.mjs             # 首次批量导入 CLI
│  ├─ sync-parser.mjs          # 同步源码到云函数 + 哈希校验
│  ├─ verify-parsing.mjs       # 真实题库回归
│  └─ verify-env.mjs           # 环境 / 架构边界断言
├─ cloudfunctions/admin/
│  ├─ index.js                 # ★鉴权 + action 路由（薄）
│  ├─ parse-handler.cjs        # 解析纯逻辑（依赖注入）
│  ├─ parser-core.cjs          # 同步副本
│  └─ actions/                 # document.js / question.js
├─ tests/                      # node:test 用例（解析 / handler / 契约）
├─ project.config.json / tsconfig.json / babel.config.js / package.json
└─ docs/
```

**关键文件说明**
- `app.config.ts`：页面路由注册中心，新增页面必须在此登记（= 路由表）。
- `app.tsx`：应用根组件与全局 Provider 装配点（TanStack Query `QueryClientProvider`）；Zustand 为 Hook 式，无需 Provider。Taro 4 由框架据此自动装配应用，无需 `index.tsx`。
- `services/cloud.ts`：全项目唯一后端出口 `callCloud`，统一错误与 action 分发；不存在自定义 HTTP 端点。
- `src/index.html`：H5 入口模板，显式声明 `/app.config.ts`（由 `config/index.ts` 的精简兼容插件映射为 Taro 虚拟入口）。
- `babel.config.js`：`taro` preset 必须显式传 `framework: 'react'`、`ts: true`；小程序端 Babel 转换不会自动注入 framework。
- `components/AdminGate.tsx`：管理页唯一权限闸门，页面不再各自重定向。
- `types/`：领域契约分层，`index.ts` 统一导出；云端 `QUESTION_SCHEMA` 由测试做构建期比对。
- `router/index.ts`：把散落的 `Taro.navigateTo` 收敛为语义化函数，便于守卫/埋点/替换。
- `scripts/parse-md.mjs`：离线解析器，把多样化的面试题 Markdown 规范为统一数据（见 §4）。

---

## 3. 项目架构设计

### 3.1 分层设计（关注点分离）

```
表现层   pages/ + components/        ← React 组件，负责渲染与交互
逻辑层   hooks/                      ← 自定义 Hook，业务逻辑复用
状态层   store/(Zustand)             ← 跨页 UI/会话态
        services/+TanStack Query    ← 服务端数据缓存
服务层   services/cloud.ts           ← ★唯一出口 callCloud → 单一云函数按 action 分发
        services/*.api.ts + ai.ts   ← 按功能域封装 action
路由层   app.config + router/        ← 页面注册、subPackages 分包、导航收口
契约层   types/ + QUESTION_SCHEMA    ← 前后端字段/枚举一致（测试断言）
云端层   cloudfunctions/admin/       ← index 鉴权分发 → actions/ + parse-handler
平台层   Taro runtime                ← 编译到 weapp / h5
```

**依赖方向单向**：`pages → hooks/services → cloud.ts → 云函数`；组件层不直接调后端，store 层不混入 reducer 或网络调用，均由 `verify-env.mjs` 做静态断言（§3.7）。

每一层都是独立的 React 学习抓手：组件练封装、hooks 练逻辑复用、store 练状态、router 练路由管理。

### 3.2 数据流转（单向）

```
用户操作(页面事件)
  → 触发 Hook / Mutation（useInterview / useMutation）
  → services 调云函数（callCloud → Taro.cloud.callFunction → admin 鉴权+action → 云数据库）
  → TanStack Query 缓存结果 / Zustand 更新会话态
  → 组件通过 selector / useQuery 订阅 → 精准重渲染
```

原则：**事件向上、数据向下**；组件不直接发请求，全部经 `services` / `hooks`。

### 3.3 组件划分规范

- **页面组件（Container）**：位于 `pages/`，负责数据装配与编排，尽量薄。
- **展示组件（Presentational）**：位于 `components/ui/`，纯 `props` 驱动、无业务依赖，便于 RTL 测试。
- **复合组件（Compound）**：如 `<Interview><Interview.Question/><Interview.Answer/></Interview>`，用 Context 共享子状态，练组件组合。
- **约束**：单一职责；受控组件优先；通过显式 `Props` 类型定义契约；仅在性能热点用 `React.memo`。

### 3.4 状态管理方案（两类状态分开）

| 状态类型 | 方案 | 落点 | 用法 |
|---|---|---|---|
| 跨页 UI / 会话态 | **Zustand** | `src/store/` | `useStore(selector)` 订阅；如当前会话、用户资料 |
| 服务端数据 | **TanStack Query** | `src/services/*.api.ts` | `useQuery` 取数、`useMutation` 提交；自动缓存/重试/去重 |
| 单页流程态 | **`useReducer` / `useState`** | 页面内或该功能域 Hook | 仅生命周期内有效，如 `useInterview` 的多轮步骤 |

**铁律**：接口数据**不进** Zustand；Zustand **不存**服务端原始响应；单页流程态**不跨页复用、不进全局 store**。三者通过 `hooks` 组合，不互相嵌套。边界由 `verify-env.mjs` 静态断言：组件层不含 `callCloud`/`callFunction`，store 层不含 `useReducer`/网络调用。

### 3.5 跨端兼容策略（一套代码 → 多端）

- **只用 Taro 跨端 API**：后端调用统一走 `Taro.cloud.callFunction`（经 `services/cloud.ts`）、存储用 `Taro.getStorage`、导航用 `Taro.navigateTo`，避免直接写 `window`/`wx`。
- **Windows 构建兼容**：已升级 Taro 至 **4.3.2**，其 `getHtmlScript` / `vite-h5-entry` / `genRouterResource` 均用 `normalizePath` 处理路径，React 框架插件也改用 `@babel/plugin-transform-class-properties`。据此移除了 4.0.0 时期的 `transform` 路径归一化补丁与废弃 Babel 兼容包；但**实测**本机 Windows 下 `vite-h5-entry` 的入口 id 比较（盘符大小写差异）仍不命中，官方占位符与显式入口均产出空壳，故保留 `config/index.ts` 中仅 6 行的 `taro-h5-entry-fix` `resolveId` 插件，并配合 `src/index.html` 显式入口。待 Taro 后续版本修复或改用 webpack5 编译器时可移除。
- **条件编译**：平台差异用 `process.env.TARO_ENV` 分支（如 H5 用 `window`、小程序用 `Taro.getSystemInfo`）。
- **样式**：统一 `rpx` + CSS Modules，避免平台特有 CSS 选择器。
- **路由**：统一 Taro 路由，**不引入 react-router**（原生端不可用），H5 与原生共用一套导航服务层。
- **分包**：`subPackages` 拆分非首屏页面，控制主包 < 2MB。

### 3.6 性能优化要点

- **分包加载**：首屏仅主包；`pages/admin/*` 已移入 `subPackages` 独立分包，不占主包体积（§4.12.1）。
- **渲染优化**：`React.memo` + `useMemo/useCallback` 减少不必要重渲染；长列表虚拟滚动。
- **资源外置**：图片/题库静态资源走云存储 CDN，不打进包。
- **本地缓存**：题库等低频变数据用 `Taro.getStorage` 缓存，弱网可用。
- **AI 体验**：流式输出（分片/SSE）降低等待焦虑；骨架屏占位。
- **setData 控制**：Taro 已优化，但仍避免一次性 `setData` 大对象。

### 3.7 代码规范约束

- **类型**：`tsconfig` 开 `strict`，禁止 `any`；领域模型按 `types/domain.ts`（题目）/ `types/admin.ts`（管理台）分层，`types/index.ts` 统一导出；`QuestionItem` 必填字段须覆盖云端 `QUESTION_SCHEMA.required`（由 `tests/schema-contract.test.mjs` 断言）。
- **命名**：组件 `PascalCase`、Hook `useXxx`、文件 `kebab-case` 或 `camelCase` 统一约定；样式类用 CSS Modules。
- **目录**：组件/页面/store 分离提交，小步推进。
- **Lint**：ESLint（含 React Hooks 规则）+ Prettier，提交前 `lint-staged` 拦截。
- **测试**：解析器 / 云函数逻辑 / 前后端契约须有 `node:test` 用例；新 Hook / 关键组件后续按需补 RTL；H5 关键流程补 Playwright E2E。

---

## 4. 面试题文档解析与入库方案

> 设计原则：**detect, don't assume（识别差异、而非假设结构）**——不强改源文档，所有结构差异在解析期吸收，输出到统一数据模型。

### 4.1 文档现状与结构差异（A- 前缀文档）

已分析 `C:\Users\Lollipop\Nutstore\1\Lollipop` 下 7 个 `A-` 文档，识别出结构差异显著的家族：

| 类型 | 代表文件 | 结构特征 |
|---|---|---|
| **A. 编号题库** | Java 主 / 第1份 / 第2份 | `# 第一部分` + `## N. 问题？` + `###` 子点；第2份为**残篇续篇**（仅第8–14部分，无头无索引） |
| **B. 索引抽取版** | 速查索引-内容抽取 | `## N. 题` 全答案摊平；索引分类用 `###` |
| **C1. 宝典式** | AI 智能体统一参考手册 | `## 第N章` + `### N.M` + `### 🔥高频追问`(内嵌 `**Qn：**`+`参考答：`) + `### ⚠️易错陷阱` |
| **C2. 问答式** | 全栈AI应用开发岗_面试题 | `## 一、专题` + `### Qn. 问题` + `### §n` 代码补充 |
| **C3. 拆解式** | 简历技术点深度拆解 | `## 一、技术点` + `### A.拆解/B.口述` + `#### 1./一、` 细节（同层混用两种编号） |

**结构不一致的具体表现**
- 标题层级角色混乱：`#`/`##`/`###` 在不同文件承担相同语义（部分/索引/题）。
- 编号体系五花八门：中文「一、二、」、十进制「1.1」、`Qn.`、纯数字「1–97」、节符「§n」，甚至同层混用。
- 「题」粒度不一：有的 `##`、有的 `### Qn.`、有的藏在 `### 🔥追问` 内的 `**Qn：**` 行内文本。
- 完整性问题：第2份是残篇；第1份与主线开头高度重合，疑似副本/旧版，需去重。
- 标记体系不统一：索引用 🔥⭐💡🚀🎯🌐🤖📚；宝典用 🔥/⚠️。

### 4.2 需支持的文档类型与结构范围

- **In**：Markdown；标题驱动结构；上述 5 类家族；残篇/续篇（无头无索引仍可解析）。
- **Out / 降级处理**：代码围栏（```…```）内的 `#` **不算标题**（解析前剥离/标记，防误判层级）；表格、图片保留为正文内容（不单独结构化）；非 `.md` 文件跳过（或前置转换）。
- **不做**：不修改源文档、不强改标题层级——差异在解析期吸收。

### 4.3 解析流程组成与关键环节（管线）

```
发现(glob A-*.md)
  → ① 加载与预处理（去 BOM/归一换行/抽取 frontmatter/剥离代码围栏）
  → ② 结构分类（classify：选策略）
  → ③ 标题树切分（segment：跨 #/##/### 建相对层级树）
  → ④ 题目单元提取（extract：多启发式识别"题"）
  → ⑤ 规范化为统一 Schema（normalize）
  → ⑥ 富化（enrich：标签/难度/去重/岗位推断）
  → ⑦ 校验与报告（validate：计数+异常告警）
  → ⑧ 输出（emit：JSON → 云数据库导入 / tcb）
```

**关键环节**
- **② 分类**：用内容特征（非文件名）判定策略——`## 第N章`+`🔥追问` → C1；`### Qn.` → C2；`### A.拆解` → C3；`## N.题？`+索引 → A/B；匹配不到走**通用兜底策略**。
- **③ 标题树**：不依赖绝对 `#` 级数，用**相对深度 + 内容模式**推导语义角色（部分/章节 vs 小节 vs 题）。
- **④ 题目识别（多启发式，任一命中即视为题）**：① 标题以编号+问号结尾；② 行内加粗 `**Qn：**`；③ 处于 `🔥高频追问` / `⚠️易错陷阱` 下的条目分别归 `qa` / `trap`。
- **⑦ 校验**：输出统计（题数/陷阱数/知识块数）、重复文件检测（第1份 vs 主线内容哈希比对）。

### 4.4 准确性 / 容错性 / 可扩展性要求

| 维度 | 要求 |
|---|---|
| **准确性** | 题目边界召回率 ≥ 98%；内容保真 100%（不截断/改写）；`id` 确定性（hash）保证重跑幂等；跨文件按内容哈希去重 |
| **容错性** | 单文档失败不中断（每文件 try/catch）；缺字段给安全默认值（无 frontmatter → 岗位从文件名推断；无答案 → 留空仍入库）；无法归类块降级为 `knowledge`，绝不丢弃；产出 `report.json`（每文件解析数/警告/跳过原因） |
| **可扩展性** | **策略注册表**：新增文档类型 = 新增实现 `supports(ast)`/`parse(ast)` 的模块；模式配置化（编号/标记正则在 `config/patterns.ts`）；Sink 可插拔（云数据库/JSON/CSV）；后置处理器链（标签/难度推断为可选插件） |

### 4.5 统一数据模型（QuestionItem）

```ts
interface QuestionItem {
  id: string;          // hash(docId + 章节路径 + 序) —— 幂等
  docId: string;       // 源文件 slug
  sourceFile: string;
  jobRole: string;     // 推断岗位（Java全栈 / AI智能体 …）
  part: string;        // 部分/章节名
  partOrder: number;
  section?: string;    // 1.1 / Q组
  type: 'qa' | 'trap' | 'knowledge' | 'index';
  title: string;
  content: string;     // markdown 正文（原样）
  answer?: string;     // 仅 qa 有
  tags: string[];
  difficulty?: 'easy'|'medium'|'hard';
  order: number;
}
```

### 4.6 示例：不一致文档 → 统一数据

- **输入 A（Java 编号题库）** `## 9. HashMap的底层原理？` → `{ type:'qa', title:'HashMap的底层原理？', content:'…', tags:['Java','集合'], order:9 }`
- **输入 C1（AI 宝典内嵌追问）** `### 🔥 第 1 章高频追问` 下 `**Q1：ReAct 循环什么时候该停？**` + `参考答：三道护栏…` → `{ type:'qa', title:'ReAct 循环什么时候该停？', answer:'三道护栏…', tags:['ReAct'], order:1 }`
- **输入 C3（简历拆解，无标准题）** `## 一、ReAct Agent 引擎` + `### A. 技术深度拆解` + `#### 1. 整体架构` → 降级 `{ type:'knowledge', title:'ReAct Agent 引擎 · 技术深度拆解', content:'#### 1. 整体架构\n…', tags:['ReAct'] }`

三种完全不同结构 → 同一 `QuestionItem`，小程序端用一套渲染/检索逻辑消费。

### 4.7 架构评估与复杂结构适配能力

- **完整性**：覆盖「题」的三种形态（标题级编号题、`### Qn.`、`**Qn：**` 内嵌）及残篇/缺字段降级，闭环较完整；但**题目识别锚定标题+加粗 Q 行**，未覆盖列表项题、表格行题、引用内题。
- **模块划分**：8 段管线职责单一；策略注册表隔离家族差异；分类(②)与提取(④)存在隐性耦合，应明确"分类只管 enrich、提取统一走多启发式"。
- **可扩展性**：已知新家族（注册表+配置化正则）成本低；但"通用兜底"实质仍是标题切分，遇"题藏列表/表格"的未知结构会失效。
- **复杂/多样结构适配**：
  - 嵌套列表 / 表格行 / 引用内 Q&A：当前会漏检或整段吞掉 ❌
  - 代码块：作为内容透传（正确），但需渲染期套 `highlight.js` 行内样式 ✅（待落实）
  - 脚注：不消解，入库后 `RichText` 留悬挂 `[^1]` ❌（待归一化）
  - 自定义扩展语法（Alerts/Math/Mermaid）：小程序 `RichText` 不支持，须剥离/标注/转图 ❌（待处理）

### 4.8 开源工具调研与架构适配

**解析底座（离线脚本，Node）**
| 工具 | 机制 | 覆盖 | 性能 | 采用建议 |
|---|---|---|---|---|
| **remark / unified（micromark）** | AST | GFM/frontmatter/footnotes/directive 均有插件；可遍历树 | 中（AST 开销） | **首选**：替换正则底座，树遍历识别多形态题 |
| markdown-it / markdown-it-ts(2025) | Token 流 | 插件丰富、快 | 极高 | 备选（追求速度） |
| marked | 词法器 | 轻量、快 | 高 | 仅渲染侧用 |

**渲染组件（小程序客户端，按端）**
| 工具 | 跨端 | 结论 |
|---|---|---|
| **react-markdown** | H5 ✅ / 原生 ⚠️ | **H5 端首选**（纯 React、sanitize XSS、契合学 React） |
| **marked + highlight.js → RichText** | 原生 ✅ | **原生端务实首选**（社区实测：外部 React markdown 组件编译到微信常报错，改走"转 HTML→RichText"） |
| taro_rich_text / towxml / wemark | 跨端或仅微信 | taro_rich_text 停留在 Taro 1.x 已过时；towxml 支持 LaTex/echarts 但非跨端 |

**兼容性结论**：remark/unified 作为 AST 底座**高度兼容**现有管线——替换 ③切分+④提取 底座，保留管线/策略注册表/Schema/emit；"分类"改基于 AST 特征；"通用兜底"升级为 AST 分块。领域"题目单元检测"需自建一个自定义 remark 插件（`remark-extract-questions`），这正是策略注册表已预留的扩展点。

**可复用 / 需自建**
- 复用：micromark 分词器、remark-gfm（表格/脚注）、remark-frontmatter、remark-directive（扩展块）、react-markdown（H5）、marked+highlight.js（原生）。
- 自建：自定义 remark 题目提取插件；策略注册表改为消费 mdast；渲染归一化层（脚注消解 / mermaid·数学 剥离标注 / 代码高亮）；按 `TARO_ENV` 切换渲染组件。

### 4.9 解析器架构最终确认（梳理）

**整体架构设计**
```
[源 Markdown] 
  → 预处理（frontmatter/代码围栏剥离）
  → remark AST 解析（micromark + gfm/frontmatter/directive 插件）
  → 策略注册表（按 AST 特征选家族策略，含通用兜底）
  → 题目单元提取插件（标题/列表/表格/引用/加粗Q 多 detector）
  → 规范化 → 富化 → 校验（report.json）
  → 输出 QuestionItem[] → 云数据库 / JSON
[客户端渲染] H5: react-markdown ｜ 原生: marked+highlight.js → RichText
```

**各模块职责与交互**
- `preprocess`：清洗输入，隔离代码围栏避免误判。
- `parse(AST)`：remark 产出 mdast，供下游消费（替代正则扫描）。
- `classify` + `StrategyRegistry`：每策略 `supports(ast)` 命中则 `enrich()`，决定岗位/标签/难度等家族级富化。
- `remark-extract-questions`：纯结构检测，产出题目节点（与家族无关）。
- `normalize/enrich/validate/emit`：顺序管线，emit 支持多 Sink。
- 交互：**AST 是各模块唯一数据契约**，策略与提取解耦。

**关键数据流**：`文件 → 预处理 → mdast → (分类+提取) → QuestionItem[] → 校验报告 → 持久化`。客户端经 TanStack Query 读云数据库 → 渲染组件按 `TARO_ENV` 选择渲染路径。

**边界与异常处理**
- 单文件异常 → 记录 `report.json` 并跳过，不阻断批处理。
- 缺元数据 → 文件名/默认推断；无答案 → 留空；无法归类 → `knowledge` 降级。
- 内容哈希去重 → 第1份/主线重复题合并。
- 渲染侧：脚注/未知扩展语法 → 剥离+告警，避免 `RichText` 渲染破裂或悬挂引用。

**扩展性与性能**
- 扩展性：插件化 detector（每种结构一插件）+ 策略注册表；新文档家族零改主干。
- 性能：解析在**构建期/离线**跑，不计运行时；原生渲染用 `marked`（非 react-markdown）以控包体与协调开销；结果可缓存。

**仍需明确 / 存在争议的部分（标注）**
1. ⚠️ **原生端渲染组件选型**：`marked→RichText`（务实、包体小）vs `towxml`（支持公式/图表但非跨端）vs 自研 markdown-it→受控原生组件（结构保真但工作量大）——**倾向 marked→RichText，待原型验证**。
2. ⚠️ **Mermaid / 数学公式**：小程序无原生支持，处理方式（剥离标注 / 服务端转图 / 放弃）未定；当前 5 类源文档**未见**此类语法，可暂缓。
3. ⚠️ **残篇（第2份）与主线题号连续性 / 去重策略**：续篇无独立 `docId` 语义，是否并入主线文档或单列，待定。
4. ⚠️ **难度 / 标签推断规则**：目前仅靠 🔥⭐💡 与关键词，需细化映射表。
5. ⚠️ **是否引入 remark-directive**：取决于源文档是否真用 `:::note` 等扩展块；当前 5 类**未见**，按需引入。

**结论性最终确认说明**
> 解析器架构**定稿**：采用「remark/unified AST 底座 + 策略注册表 + 统一 QuestionItem Schema + 多 detector 题目提取 + 渲染归一化」的分层管线；开源生态（remark 系 + react-markdown/marked）可直接复用，领域提取自建在 AST 之上，无需从零自研解析器。架构骨架（管线/注册表/Schema/emit）与现有前端方案一致，落地风险低。
> **遗留事项**（非阻塞，按实现阶段推进）：① 原生渲染组件最终选型验证；② 脚注/Mermaid/公式渲染归一化策略；③ 残篇去重与题号连续性规则；④ 难度/标签推断映射表；⑤ **remark AST 底座升级**（当前落地为零依赖块级 AST，接口已预留，见 §4.11.6）。解析实现、fixture 与真实题库回归验证均已于 §4.11.6 完成。

### 4.10 新文档接入规范（入库流程）

面向「后续新增面试题库文档」的可操作流程，确保新文档能被解析器正确识别并生效。

#### 4.10.1 存放位置与命名规范
- **位置**：`C:\Users\Lollipop\Nutstore\1\Lollipop`（与现有 `A-` 文档同目录，作为统一题库源仓）。
- **命名**：`A-{岗位或方向}-{可选版本}.md`，如 `A-Go后端工程师面试题.md`、`A-前端性能优化专项.md`。前缀 `A-` 是解析器 glob（`A-*.md`）的匹配规则，**必须保留**；文件名即 `docId` slug 的来源。
- **拆分原则**：单份建议 ≤ 1MB、层级清晰；超大主题按方向拆多份，而非单份巨文件，便于增量更新与去重。

#### 4.10.2 格式与结构规范（须遵循）
- 编码 UTF-8 无 BOM；Markdown（CommonMark + GFM 表格）。
- 可选顶部 frontmatter：`--- title / jobRole / version / tags ---`（缺失则由文件名与内容推断）。
- 推荐结构（任一已知家族皆可，解析器兼容；详见 §4.1）：
  - 部分/章节：用一级或二级标题标识主题。
  - 题目单元（解析器多启发式识别，满足其一即可）：
    - 标题级编号题：`## 9. 问题？` 或 `### Q1. 问题？`
    - 追问块：`### 🔥高频追问` 下 `**Q1：问题**` + `参考答：...`
    - 陷阱块：`### ⚠️易错陷阱` 下子弹点
  - 每题建议带标签与难度信号：🔥必考 / ⭐高频 等 emoji 或 `easy/medium/hard` 关键词（解析器据 §4.4 富化）。
- **禁止**：在代码围栏（```…```）内写 `#`（会被误判为标题）；同一题跨多份文档重复（去重靠内容哈希）。

#### 4.10.3 添加入口与操作流程
1. **准备**：按 4.10.1 / 4.10.2 写好新 `A-*.md`，放入源仓目录。
2. **解析**：本地运行 `node scripts/parse-md.mjs`（glob `A-*.md` → 输出 `questions.json` + `report.json`）。
3. **校验**：查看 `report.json` —— 确认新文档**题目数 > 0**、无 `warning`/跳过、去重未误并；必要时补 fixture（见 §4.9）。
4. **入库**：将 `questions.json` 增量导入云数据库 `questions` 集合（云开发控制台「导入」或 `tcb` CLI 脚本）。
5. **生效**：数据库写入即生效，小程序端列表/搜索自动覆盖新题，**无需重新发版**。

> **数据后端说明（2026-11-10）**：生产数据后端为**微信云开发环境 `tech-buddy`（微信体验版，NoSQL 文档库）**，由微信开发者工具创建与管理（小程序 appid `wx64dfe9b78a74fea1` 专属）。原因：「微信云开发」与「腾讯云 CloudBase」是两套账号体系，小程序 `wx.cloud` 只能调用自身 appid 名下的环境；此前在腾讯云侧创建的 `far-dragon` 体验版虽已完成 PostgreSQL 移植并验证，但小程序无法绑定调用，已回退（回退记录：`cloudbase/migrations/20261110153000_init_schema.sql` 保留作参考，云函数代码恢复 `cloud.database()` 原生实现）。云函数部署方式：开发者工具中 `cloudfunctions/admin` 右键「上传并部署：云端安装依赖」（MCP 无法触达微信侧环境）。

#### 4.10.4 需更新的索引 / 清单
- `questions.json`：解析器自动生成，即题库清单（按 `docId` / `chapter` / `type` / `tags` 组织），无需手工维护。
- 岗位映射：若新增岗位维度（用于小程序岗位筛选），在 `config/` 或云数据库 `jobs` 集合登记新岗位与对应 `docId`。
- 溯源字段：新文档的版本/来源写入每条题目的 `sourceFile` 字段，便于增量更新与回查。

#### 4.10.5 审核要求
- **内容审核**：题目不得含违规/敏感/歧视性内容；上线前 `msgSecCheck` 兜底，新文档入库前人工抽检。
- **结构审核**：新文档须能被解析器识别（题目召回率 ≥ 98%，见 §4.4），否则打回补结构。
- **类目资质**：若新增岗位涉及受管类目（金融/医疗等），确认无个人主体资质风险后再上架。

#### 4.10.6 验证新文档已成功纳入
- **自动化**：`report.json` 中该 `sourceFile` 的题目计数与预期一致；云数据库按 `sourceFile` 查询条数匹配。
- **功能验证**：小程序题库列表按 `docId`/岗位筛选可见新题；详情经 `RichText` 正常渲染；搜索/标签可命中。
- **回归**：重跑解析脚本，确认既有文档题目数未因新增而异常波动（去重未误伤）。

### 4.11 云端解析方案（日常新增，推荐）

> 针对"每次新增文档都要开本机跑脚本"的痛点：将解析逻辑搬上云，做到**上传即解析、入库即生效**，日常新增不再依赖本机程序。

#### 4.11.1 目标
- 消除手动本地解析负担，实现"上传 `.md` → 管理台显式触发云端解析 → upsert 入 `questions` 集合（`draft`）→ 发布后小程序可见"的闭环。
- 解析语义与现有解析器（§4.3–§4.9）完全一致，仅运行位置从本机移到云端。

#### 4.11.2 范围
- **日常新增**：云存储上传 `.md` → 管理台显式触发 `parse` action 解析 → upsert 入库（本机脚本退出日常流程）。
- **首次批量**：现有 7 份文档仍用本地 `scripts/parse-md.mjs` 一次性导入（§4.10.3）。
- **测试 / 回归**：解析规则改动时，本地脚本 + fixture 验证（§4.9），不依赖云端。

#### 4.11.3 关键设计决策
1. **解析核心共享（`parser-core`）**：唯一源码为 `scripts/parser-core.cjs`（CommonJS、零第三方依赖）；本地 CLI / 测试经 `scripts/parser-core.mjs` 的 ESM 适配层消费，云函数 `cloudfunctions/admin` 的 `parse` action 经 `npm run sync:parser` 同步同一份副本后 `require`，两端行为严格一致（有哈希一致性自检）。
2. **触发方式**：存储上传事件触发为可选项；**由管理台「解析」按钮显式调用 `admin` 云函数的 `parse` action**（见 §4.12），把解析控制权交给管理员，避免盲解析。小程序内「管理员上传」页（`Taro.cloud.uploadFile`）作为上传入口。
3. **幂等写入**：按 `id = hash(docId + 章节路径 + 序)` 做 upsert，重复上传/重跑不灌重复题；保留内容哈希去重（§4.4）。
4. **审核闸门**：新解析题默认 `status: 'draft'`，管理员抽检合规后翻 `published`，前台才可见，避免误传违规内容直接上线。
5. **依赖与限额**：云函数 Node 环境直接跑 remark 系；单份 500KB 解析远在超时/内存限额内；超大/批量走异步队列（后续扩展）。

#### 4.11.4 与现有架构的对应关系
| 现有架构要素 | 在云端解析方案中的落点 |
|---|---|
| §4 解析管线（预处理→AST→分类→提取→规范化→富化→校验→输出） | 完整搬入 `parser-core`，云函数内顺序执行 |
| 策略注册表 / 多 detector 题目提取 | `parser-core` 内复用，新增文档家族零改 |
| 统一 QuestionItem Schema（§4.5） | 云函数输出字段与本地完全一致，小程序消费层无感 |
| 云数据库 `questions` 集合（§4.10.4） | upsert 目标，触发后即时生效，无需发版 |
| 前端 TanStack Query 读库（§3.2） | 不变，自动覆盖新题 |
| `scripts/parse-md.mjs`（本地） | 仅保留为首次批量 + 测试用途，与云函数共用 `parser-core` |

#### 4.11.5 实施要点
- **部署前必做**：`npm run build:shared`（用 esbuild 把 `shared/src` 编译为 `scripts/_gen/shared.{mjs,cjs}`，供 `scripts` CLI 与测试引用；解析核心单一源码在 `shared/`，不再有手维护副本）。
- 云函数部署：`tcb fn deploy admin` 或控制台上传；环境变量配 `ADMIN_OPENID`、`ADMIN_DEV_BYPASS`（开发）、`AI_API_KEY`。
- 触发：不绑定存储触发器；题库由 `admin-tool` 解析后导出 `bundle JSON`，在管理台「导入题库 Bundle」经 `replaceBundle` action 整包上传（§4.12.2）。
- 管理页：`pages/admin/upload` 选 `bundle JSON` 文件 → 读为文本 → `importBundle` → `replaceBundle` action（需鉴权）整包覆盖写库（云端不再解析 `.md`）。

#### 4.11.6 解析实现落地与验证

**实现形态**：当前为**零第三方依赖的块级 AST**（不是最终 remark 底座，但接口与管线完全对齐 §4.9）——`预处理(BOM/CRLF/frontmatter/代码围栏隔离) → 策略分类 → 多 detector 提取(标题题 / `Qn.` / `**Qn：**` / 列表 / 引用 / 表格 Q&A / 🔥追问 / ⚠️陷阱) → 规范化 QuestionItem → 富化(标签/难度/岗位) → 内容哈希去重 → 校验报告 → 幂等 upsert`。零依赖使云函数无需额外 `node_modules`，部署更轻；日后替换 tokenize 层接 remark 不影响下游。

| 文件 | 职责 |
|---|---|
| `shared/src/*` | **唯一解析源码**（预处理 / 分类 / detector / 规范化 / `planUpsert` / `QUESTION_SCHEMA` / `bundle-adapter` / `quiz-gen`），`apps/admin-tool` 与 `scripts/_gen` 共用 |
| `scripts/sync-shared.mjs` | 用 esbuild 把 `shared/src` 编译为 `scripts/_gen/shared.{mjs,cjs}`（生成物，已被 `.gitignore` 忽略） |
| `scripts/parser-core.*` / `bundle-adapter.mjs` / `quiz-gen.mjs` | **已删除**：解析核心统一收归 `shared/`，不再有 scripts 副本 |
| `cloudfunctions/admin/actions/replaceBundle.js` | `replaceBundle` action 纯逻辑层（接收 bundle → 整包覆盖写库，云端不再解析） |
| `cloudfunctions/admin/db-helpers.cjs` | 云函数共享 DB 辅助（`fetchExisting` / `runBatch` / `DOC_ID_RE`） |
| `tests/schema-contract.test.mjs` | 前后端契约断言（TS 必填字段 ↔ `QUESTION_SCHEMA.required`） |
| `scripts/verify-parsing.mjs` | 真实题库回归校验（每文档题数 / family / id 唯一性 / skipped） |

**错误处理与边界**（解析侧由 `shared` 解析核心收敛进 `report`；上传侧 `replaceBundle` 不抛异常、返回 `{ success:false, message }`）：解析侧覆盖：空/非字符串输入、BOM、CRLF、未闭合 frontmatter 与代码围栏（围栏内 `#` 不误判、内容原样保真）、重复题合并、小数编号/中文专题标题不误判、Mermaid/脚注/公式/directive 仅标注不改写、无题文档降级 `knowledge` 不丢内容、id 幂等；`replaceBundle` 写入按 20 条分批，单条失败计数后继续；既有题分页取全（单次 100 上限）避免漏判重复插入。

**验证结果**（2026-11-08）
- `npm test` → **38/38 通过**（`pretest` 自动同步解析源码）：5 类家族 + 结构差异 + 边界 + `planUpsert` + `parse-handler` 注入 mock + 契约淘汰与字段一致性共 38 例。
- `npm run verify-env` → **全绿**，含「解析核心源码与云函数副本一致」「parse action 无占位」「调用范式统一」「组件/store 边界」「admin 分包」等架构断言。
- `node scripts/verify-parsing.mjs <源仓>` → **PASSED**：7 份真实文档共 **654 题**，家族归类 A×4 / C1 / C2 / C3，`qa=643 trap=4 knowledge=7`，**唯一 id 654**、含答案 462、`status` 全为 `draft`、无 skipped 文档。

### 4.12 管理控制台方案（整合进小程序）

> 把"新增文档 → 解析 → 入库"的全流程控制台整合进 Taro 工程（「我的」页条件渲染入口 + `pages/admin/*` 管理页），仅管理员可见；安全边界在云端，覆盖上传、重命名/分类、显式解析、题型配置、发布与撤销、文档更新。

#### 4.12.1 定位与形态
- **入口（方案 B，条件渲染）**：「我的」页 `pages/mine/index`（已进 tabBar）中，仅当云端 `checkAdmin` 返回 `{ isAdmin: true }` 时才渲染「管理控制台」入口；其他用户**根本不渲染该节点**，也不显示任何「非管理员」提示。管理页 `pages/admin/*` 已移入 `subPackages` 独立分包（不进 tabBar、不占主包体积），页面内权限守卫统一由 `AdminGate` 承担。
- 不采用「连点头像」隐藏入口：小程序包可反编译，阈值与路由皆可见，且每次连点对唯一管理员是负担；条件渲染对其他用户的实际暴露面更小。
- 个人主体限制：无法用 `web-view` 内嵌外部网页后台，故管理台必须**原生内嵌**；后续如需桌面级编辑体验，可另起独立 Web 后台（云静态托管），共用同一套云函数与集合。

#### 4.12.2 权限闸门（三层解耦，定稿）
> **入口显隐（UI）≠ 会话身份（布尔）≠ 操作授权（云端）**。任一层被突破都不至于全盘失守。

| 层 | 职责 | 实现 |
|---|---|---|
| UI 层 | 只管体验与降噪，不承担安全 | `pages/mine/index` 条件渲染；显隐状态不落盘 |
| 会话层 | 提供当前是否管理员的布尔 | `useAdmin` 调 `checkAdmin`，**不落 storage、不进 Zustand**；`useDidShow` 每次 onShow 重校；admin 页非管理员静默 `reLaunch` |
| 云端层 | 真正的授权边界 | **单一 `cloudfunctions/admin`**，所有写操作 action 统一经 `isAdmin()`；身份只取 `cloud.getWXContext().OPENID`（微信会话注入，客户端无法伪造），**绝不采信 `event` 传入的 openid**；失败静默返回 `{ success:false }` 并写 `admin_audit` 日志 |

- **名单不进代码包**：管理员 openid 存云函数环境变量 `ADMIN_OPENID`（云开发控制台配置），代码里无白名单常量。
- **首次初始化**：未配置 `ADMIN_OPENID` 时，`checkAdmin` 返回调用者**自己**的 `openid`（`needsSetup: true`）供填入环境变量；配置后不再返回该字段。
- **开发摩擦**：`ADMIN_DEV_BYPASS=1` 时云函数跳过鉴权、前端 `isAdmin=true`；**仅开发环境生效，上线前必须关闭**。
- **纵深防御**：`documents` / `questions` / `admin_audit` 集合权限设为「仅云函数可写」，堵死绕过云函数直连改库；前台读题统一走免鉴权 `listPublishedQuestions` action（仅 `published` + `PUBLIC_FIELDS` 白名单裁剪），`draft` / `archived` 不下发。
- **字段白名单**：`updateQuestion` 仅允许 `kind/options/answerKeys/answer/title/content/tags/difficulty/status/order/section`，防止夹带 `_openid` / `docId` 越权字段。

#### 4.12.3 端到端流程（含重命名与更新文档）
1. **解析与导出**：在 `admin-tool` 导入 `.md` → 本地解析生成 Bundle → 导出 `bundle JSON`（含 `quiz` 练习题与 `bank` 单元）。
2. **导入**：管理台「导入题库 Bundle」选 `bundle JSON` → `importBundle` → `replaceBundle` action（需鉴权）整包覆盖写库（`questions` 集合填入 `quiz`、整包 `bundle` 存 `documents`、文档登记 `status:'parsed'`）。云端不再解析 `.md`。
3. **重命名 / 分类**：随时改 `documents.displayName` / `category`（纯元数据）。
4. **题型配置**：题目编辑页逐题/批量改 `kind`（问答→单选/多选/判断）、填 `options` / `answerKeys`、编辑答案。
5. **发布**：点「发布」→ 该 `docId` 下 `questions` 翻 `'published'` → 前台可见（无需发版）。
6. **更新题库**：重新在 `admin-tool` 导出新 `bundle JSON` → 再次「导入」→ `replaceBundle` 整包覆盖（旧题移除、新题插入）。
7. **撤销 / 删除**：「撤销」置 `archived`（前台隐藏）；「删除」按 `docId` 物理移除 `documents` + `questions`。

#### 4.12.4 数据模型
- `documents`：`{ docId, fileName, displayName, category, status:'parsed'|'published'|'archived', questionCount, sourceHash, bundle, createdAt }`（文档级清单、分类、状态机；`bundle` 存储整包 JSON，`sourceHash` 用于幂等/保真校验）。
- `questions`（§4.5 扩展）：`status:'draft'|'published'|'archived'`；新增 `kind:'essay'|'single'|'multiple'|'judge'`、`options?:{key,text}[]`、`answerKeys?:string[]`。
- `admin_audit`：`{ action, openid, ts }`，记录非管理员的越权尝试（仅云函数可写）。

#### 4.12.5 云函数清单
> 合并为**单一 `cloudfunctions/admin`**：`index.js` 只做初始化、鉴权、`PUBLIC_ACTIONS` 白名单与 action 路由表；业务逻辑拆到 `actions/` 与 `db-helpers.cjs`。鉴权只写一处，新增 action 不会漏挂，且避免云函数目录隔离导致的公共代码复制。

| action | 鉴权 | 说明 |
|---|---|---|
| `checkAdmin` | 免鉴权（只读） | 返回 `{ isAdmin }`，不返回名单 |
| `listPublishedQuestions` | 免鉴权（只读） | 前台题库：仅 `published` + 字段白名单裁剪 |
| `askAI` | 免鉴权（计算类） | §5.2 MVP 待接入，返回明确结果 |
| `replaceBundle` | 需鉴权 | 接收 admin-tool 导出的 `bundle JSON`，整包覆盖写库（`questions` 填入 `quiz`、`documents` 存整包、状态置 `parsed`）；云端不再解析 `.md` |
| `listDocuments` / `renameDocument` / `setDocumentStatus` / `removeDocument` | 需鉴权 | 文档清单、重命名/分类、发布/撤销、删除 |
| `listQuestions` / `updateQuestion` | 需鉴权 | 题目清单、题型配置与发布 |

- 环境变量：`ADMIN_OPENID`（生产必填）、`ADMIN_DEV_BYPASS`（仅开发）、`AI_API_KEY`。
- 部署：`npm run deploy:admin`（自动触发 `predeploy:admin` 同步解析源码）；数据库权限按 §4.12.2 设置。
- 目录：`index.js`（鉴权 + 路由）、`actions/document.js` / `actions/question.js`（业务）、`parse-handler.cjs`（解析纯逻辑）、`parser-core.cjs`（同步副本）。

#### 4.12.6 与 §4.11 的关系
§4.11 提供解析底层能力（`parser-core` + 云函数 + 存储）；§4.12 在其之上加"管理台入口 + 显式触发 + 重命名/更新/发布/撤销 + 题型配置"，把 §4.11 的"自动触发"收敛为管理台可控流程。

#### 4.12.7 开发配置与上线检查
1. **部署前**：`npm run deploy:admin`（`predeploy:admin` 自动执行 `sync:parser`）→ 部署 `admin` 云函数；`documents` / `questions` / `admin_audit` 权限设「仅云函数可写」。
2. 首次：不配 `ADMIN_OPENID`，用你自己的微信进「我的」页，从 `checkAdmin` 返回（或云函数日志）取得**自己**的 `openid`，填入环境变量 `ADMIN_OPENID` 并重新部署。
3. 本地开发：`ADMIN_DEV_BYPASS=1`，可跳过鉴权直接调试管理页。
4. **上线前检查**：关闭 `ADMIN_DEV_BYPASS`、`ADMIN_OPENID` 已配置、集合权限已收紧、已执行 `npm run verify-env`（含源码同步一致性与架构边界断言）。
5. 回归命令：`npm test`（38 例，`pretest` 自动同步）、`node scripts/verify-parsing.mjs <源仓>`（7 份真实文档）、`npm run verify-env`。
6. 遗留事项：云存储 `questions-raw/` 目录权限收紧；`askAI` 接入模型（§5.2）；remark AST 底座升级（§4.11.6）。

---

## 5. 后端 / AI 与关键注意点（沿用）

### 5.1 成本控制
- 全部免费配额起步；云函数设并发/额度上限防爆。
- AI 调用结果缓存（同题/同简历解析落云数据库），限制每人每日次数。
- 静态资源走云存储/CDN，减少读库。

### 5.2 功能取舍（MVP）
- **必做**：AI 模拟面试（多轮）、题库（按岗位）、回答点评评分、历史记录。
- **二期**：简历解析、语音输入（同声传译插件）、离线题库。
- **暂缓**：实时语音对练、视频面试（需企业资质）、复杂多端账号。

### 5.3 数据安全与隐私
- 强制配置《小程序隐私保护指引》；敏感数据加密存储、最小化收集；提供「删除我的数据」入口。
- 身份用 `openid`，不要求手机号/实名。

### 5.4 AI 调用限制与容错
- 超时 + 指数退避重试；主模型失败切兜底（DeepSeek → SiliconFlow）。
- 降级：AI 不可用返回模板点评或「AI 繁忙」。
- 输出经 `msgSecCheck` 后再展示；限输入长度/对话轮数防刷。

---

## 6. 待办 / 里程碑（TODO）

- [ ] 确认账号类型（个人主体微信小程序）+ 注册 AppID + 开通云开发
- [ ] 初始化 Taro(React+TS) 工程脚手架（含 Vite 编译）
- [ ] 搭建分层目录 + 全局 Provider（Zustand + TanStack Query）
- [x] 封装 `services/cloud.ts` 唯一云调用出口与 `router/` 服务层
- [ ] **编写 `scripts/parse-md.mjs` v2：remark AST 底座 + 题目提取插件（覆盖 5 类家族）**
- [ ] **为 5 类 A- 文档建 fixture 测试，验证题目召回率 ≥ 98% 与去重**
- [ ] **确定原生端渲染组件（marked→RichText 验证）并落实渲染归一化（脚注/高亮）**
- [ ] 云函数：鉴权(openid) + AI 代理 + 内容安全
- [ ] MVP 页面：模拟面试、题库、点评、历史
- [ ] `taro build --type h5` 先发验证；具备资质后 `--type weapp` 上架
- [ ] 配置隐私保护指引 + 内容安全接入
- [ ] 落地 §4.10 新文档接入 SOP：源仓目录约定、`A-*.md` 命名/结构规范、`report.json` 校验与增量入库脚本
- [x] 落地 §4.11：`parse` action 接入 `parser-core` 单一源码 + `parse-handler` 纯逻辑层 + `QUESTION_SCHEMA` 契约 + 38 例测试 + 真实题库回归（§4.11.6）
- [x] 落地 §4.12 前台读题：统一 `callCloud('listPublishedQuestions')`，仅 published + 字段白名单裁剪
- [ ] 落地 §4.12 剩余项：云存储 `questions-raw/` 权限收紧、前台选择题按 `kind` 渲染、`askAI` 接入模型（§5.2）
- [ ] 部署前配置（§4.12.7）：云开发控制台设 `ADMIN_OPENID`（首次绑定）、关闭 `ADMIN_DEV_BYPASS`、`documents`/`questions`/`admin_audit` 权限改为「仅云函数可写」

---

## 7. 更新记录

| 日期 | 内容 |
|---|---|
| 2026-11-08 | 初版方案落地 |
| 2026-11-08 | 方向定型：Taro 类原生 + 最大化 React 生态；补全技术栈清单、目录结构、架构设计 |
| 2026-11-08 | 新增 §4 面试题文档解析与入库方案：A- 文档结构差异分析、兼容式解析设计、流程/要求/统一模型/示例、架构评估、开源工具调研与适配、架构最终确认（含遗留事项） |
| 2026-11-08 | 新增 §4.10 新文档接入规范：源仓位置、`A-*.md` 命名/格式/结构规范、添加入口与入库流程、需更新清单、审核要求、纳入验证方式；同步 §6 TODO 与 §7 更新记录 |
| 2026-11-08 | 新增 §4.11 云端自动解析方案：目标/范围/关键设计决策（parser-core 共享、存储触发、upsert 幂等、审核闸门）/ 与现有架构对应关系 / 实施要点 |
| 2026-11-08 | 新增 §4.12 管理控制台方案：整合进小程序（隐藏 admin 路由）、openid 权限闸门、上传→重命名/分类→显式解析→题型配置→发布/撤销→更新文档流程、documents 集合与 questions 题型扩展、云函数清单；并微调 §4.11 触发方式改为管理台显式触发 |
| 2026-11-08 | 按 §4.12.2 三层解耦落定安全模型：合并为单一 `cloudfunctions/admin`（统一 `isAdmin()` + `getWXContext().OPENID` + 审计 + 字段白名单）、`ADMIN_OPENID` 环境变量与 `ADMIN_DEV_BYPASS`、`pages/mine` 条件渲染入口、`checkAdmin` 布尔不持久化且 onShow 重校、`admin_audit` 集合、集合仅云函数可写；同步 §4.11.3/§4.11.5/§4.12.1/§4.12.3/§4.12.4/§4.12.5，新增 §4.12.7 |
| 2026-11-08 | 实现 `parse` action 真实解析：`scripts/parser-core.cjs` 单一零依赖块级 AST 源码（5 类家族 + 列表/引用/表格题 + 代码围栏隔离 + 去重 + knowledge 降级）、ESM 适配层与 `sync:parser` 同步脚本、`parse-handler.cjs` 依赖注入纯逻辑层（分阶段错误处理 / 分批写入 / 分页取全 / 幂等 upsert）、33 例单测、`verify-parsing` 真实题库回归（7 文档 654 题，id 全唯一）；新增 §4.11.6，同步 §4.9/§4.11.3/§4.11.5/§4.12.5/§4.12.7 与 TODO |
| 2026-11-08 | 按架构审查 10 项问题全面修订：① 统一 `services/cloud.ts` 唯一云调用出口（移除悬空 HTTP 端点与 `request.ts`）；② 上传改由 `uploadDocument` 云函数鉴权写入并原子登记；③ `QUESTION_SCHEMA` 前后端契约 + 入库前校验 + 契约测试；④ `AdminGate` 统一守卫；⑤ 三套状态边界写入 §3.4 并加静态断言；⑥ 云函数拆为薄 `index.js` + `actions/`；⑦ admin 独立 `subPackages` 分包；⑧ `pretest`/`predeploy:admin` 自动同步；⑨ 类型拆 `domain`/`admin`/`index`；⑩ 清理无引用占位。测试 38/38、环境自检全绿、真实题库 654 题回归保持通过；同步 §1–§3、§4.11–§4.12、TODO |
| 2026-11-08 | 完成依赖安装与完整编译验证：修正 `vite` 为 `^4`（Taro 4.0.0 peer 要求）、移除未使用的 Vitest/RTL、补 `@babel/plugin-proposal-class-properties`（Taro 4.0.0 隐含依赖）；`type-check` 0 错误（修正 `defineAppConfig` 全局宏、删除多余 `index.tsx`、为 `showModal(editable)` 加局部类型扩展）；`build:h5` 成功产出 762 模块 / 330KB vendors / 7 个页面 chunk。新增 `src/index.html` 与 `taro-windows-entry-fix` 插件解决 Taro 4.0.0 在 Windows 下的入口路径缺陷；同步 §1–§3、自检断言与测试方案表述 |
| 2026-11-08 | 升级 Taro 全家桶至 **4.3.2**（12 包同步，`vite ^4` 不变）：移除废弃 `@babel/plugin-proposal-class-properties` 与 `transform` 路径归一化补丁；`babel.config.js` 补 `framework: 'react'`、`ts: true` 并装 `@babel/preset-react`，使 `build:weapp` 通过。**实测修正**：4.3.2 在本机 Windows 下 `vite-h5-entry` 的入口 id 比较仍不命中（官方占位符与显式入口均产出空壳），故评估结论「补丁可全部移除」不成立，保留仅 6 行的 `taro-h5-entry-fix` `resolveId` 插件 + 显式 `index.html` 入口，待 Taro 后续修复或改用 webpack5 编译器时再移除。验收：type-check 0 错误、38/38 测试、自检全绿、题库 654 题、`build:h5` 718 模块 / 319KB vendors、`build:weapp` 224 模块产出完整小程序目录；同步 §1.2/§2/§3.5 与自检断言 |
