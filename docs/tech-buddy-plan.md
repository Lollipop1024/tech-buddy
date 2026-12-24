# Tech Buddy — 面试知识库技术与实施方案

> 状态：重构后方案（唯一权威）｜最后更新：2026-11-25
> 适用范围：Taro（微信小程序 + H5）前端、微信云开发后端、管理端页面。
> 内容组织参考：<https://www.quanxiaoha.com/java-interview>（专题分类 → 编号题目 → 答案详情）。

---

## 0. 定位与边界

Tech Buddy 是**面试知识库**，不是刷题/考试系统。产品只做一件事：把常见面试知识点按技术专题组织成可检索、可阅读、可收藏的长文知识库。

**已彻底移除的能力**（代码中不得再出现相关实现、类型、路由或数据字段）：

- 单选题 / 多选题 / 判断题 / 简答题等题型；
- 每日刷题、随机组卷、练习会话、判分、正确率、错题本；
- 题量目标、打卡刷题、干扰项与 LLM 出题/审核流水线；
- `quiz` / `options` / `answerKeys` / `sessions` / `dailyQuizzes` 等数据结构。

留存的能力只有：**浏览 → 阅读 → 检索 → 收藏 → 记录阅读历史 → 管理内容**。

---

## 1. 信息架构（对齐参考页面）

参考页面的组织形式为：

```text
站点导航
└── 面试题库总览（介绍 + 统计 + 组织方式切换）
    ├── 专题分类（如 Java 基础 / JVM / MySQL / Redis / Spring / RAG / AI Agent）
    │   └── 编号题目列表（序号 + 标题）
    │       └── 题目详情（答案正文 + 图解 + 相关阅读）
    └── 按发布时间浏览（最新更新入口）
```

本项目对应为：

| 层级 | 参考页面 | 本项目实现 |
| --- | --- | --- |
| 题库总览 | 介绍 + 统计 + 全部分类 | `pages/home/index` |
| 专题索引 | 25 个专题分类及题数 | `pages/categories/index` |
| 分类详情 | 单个专题下的编号题目列表 | `pages/category/index` |
| 帮助与反馈 | 常见问题、反馈提交与历史查看 | `pages/help/index` |
| 知识详情 | 题目标题 + 答案正文 | `pages/entry/index` |
| 按时间浏览 | 按发布时间 | 专题页「按更新时间」视图；首页仅保留直达入口 |
| 我的收藏 | 参考页面无此能力（本项目增值） | `pages/favorites/index` |

一级专题数量不设硬编码上限；种子数据按参考页面提供 25 个专题。每个条目只有一种形态：**知识点问答条目**（标题 + 摘要 + 答案正文），没有题型字段。

---

## 2. 页面与路由结构

`src/app.config.ts` 注册的主包页面：

| 路径 | 页面 | 职责 |
| --- | --- | --- |
| `pages/home/index` | 首页 | 日期问候、今日推荐（题目标题 + 换一篇）、今日阅读概览、14 天阅读日历、专题快捷入口、回头看看、当前阅读记录与恢复提示；最近更新只放入口 |
| `pages/categories/index` | 专题 | 专题行索引（仅展示专题名称与条目数，点击进入专题列表）、全站唯一搜索实现、按更新时间视图（承接首页「最近更新」） |
| `pages/category/index` | 分类详情 | 单个专题下的编号条目列表，支持按更新/按序号排序 |
| `pages/entry/index` | 知识详情 | 标题、摘要、答案正文、标签、上一篇/下一篇、收藏、阅读位置追踪与恢复 |
| `pages/favorites/index` | 收藏 | 收藏列表与阅读历史 |
| `pages/mine/index` | 我的 | 用户资料、阅读统计、整月阅读日历、阅读进度、外观统一配置（风格 × 明暗模式组合预览）、收藏/历史/专题索引等服务入口（带摘要说明） |

分包 `pages/admin`：

| 路径 | 职责 |
| --- | --- |
| `pages/admin/home/index` | 数据集文件批量导入发布（导入即生效）、反馈入口与待处理角标 |
| `pages/admin/feedback/index` | 用户反馈查看、筛选、状态标记与处理记录 |

管理台收敛为「导入发布 + 反馈处理」两个入口。内容唯一事实源是本机 Markdown，经控制台单向解析构建为数据集；手机端不再提供整包 JSON 粘贴、专题/条目编辑、站点设置与一键清空。

TabBar 为自绘四 tab：`首页 / 专题 / 收藏 / 我的`；桌面端隐藏底部 tab，改用顶部横向导航。

导航统一经 `src/router/index.ts` 的语义化函数，使用 Taro 路由，不引入 react-router。

**Tab 切换与防闪屏约束（不可回退）**：`app.config.ts` 注册 `tabBar.custom = true` 与四项 `list`，并放置 `src/custom-tab-bar/index.tsx` 空壳组件（不绘制原生底栏，底栏仍由 `AppShell` 自绘），以此启用 `wx.switchTab`。纯 tab 切换（`goTab`、无参 `goCategories` / `goFavorites`）必须走 `Taro.switchTab` 复用已打开的 tab 页面实例；**禁止回退到 `Taro.reLaunch`**，否则每次切 tab 都会销毁并重建页面，产生白屏帧、骨架屏二次闪烁并丢失页面状态。带初始参数的跨页跳转（`direction` / `keyword` / `mode` / `focus=1` / `tab=history`）仍经 query 透传并用 `reLaunch`。底栏「图标上跳」动画在首次进新 tab 时消费模块级待播标记，在复用已打开 tab 时订阅 `onTabSwitch` 事件驱动；`useCatalog` 用模块级同步缓存 `cachedCatalogResult` 让新页面首帧直接渲染目录，避免骨架屏闪现。

---

## 3. 响应式布局规范

目标是一套代码同时适配微信小程序、H5 手机与 H5 桌面。

| 断点 | 视口宽度 | 布局 |
| --- | --- | --- |
| 手机 | `< 640px` | 单列、顶部精简头、底部 TabBar、正文全宽 |
| 平板 | `640px–1023px` | 双列卡片、顶部导航仍可横向滚动 |
| 桌面 | `>= 960px` | 内容居中最大宽 1180px、三列卡片、顶部导航展开、隐藏底部 TabBar |

实现约束：

1. 新增页面样式使用 `px` / `%` / `flex` / `clamp()`，并通过 `src/styles/responsive.scss` 的 `bp.bp-medium` / `bp.bp-wide` mixin 编写断点；不再把桌面端强行约束成 400px 手机宽。
2. 内容容器统一 `.app-shell` 最大宽 1180px；卡片列宽用 `flex-wrap` + 断点百分比，避免依赖 CSS Grid 在小程序端的兼容性。
3. 交互热区不小于 `40px`；桌面端正文最大行宽 `72ch` 以保证长文可读性。
4. `app.scss` 不再使用 `!important` 覆写根字号为手机宽度；H5 根字号由 `app.tsx` 按视口同步，rpx 只在遗留设计组件内使用，新页面不写 rpx。
5. 移动端隐藏桌面导航，桌面端隐藏底部 TabBar。**断点必须双轨驱动**：真机（安卓/鸿蒙平板与部分 iPad 横屏）WebView 的 CSS 视口宽度与 `windowWidth` 不一致，`@media (min-width: 960px)` 可能永不命中。因此由 `useViewportClass` 用 `Taro.getWindowInfo().windowWidth` + `Taro.onWindowResize` 在页面级根节点（AppShell / AdminGate）挂 `vp-medium` / `vp-wide`，mixin 的 `:global(.vp-wide)` 后代选择器为真机权威，`@media` 仅作 H5 与首帧兜底；两者数值须与 `src/utils/viewport.ts` 常量一致。
6. 桌面断点取 `960px`（`WIDE_MIN_WIDTH`）：卡在手机横屏（≤932）与平板横屏（安卓/鸿蒙如 KJR-W09 = 1000、iPad ≥1024）之间。`app.config.ts` 顶层 `resizable: true` 仅对 iPad 生效，安卓/鸿蒙平板与手机旋转须配 `window.pageOrientation: 'auto'`；横屏后 `windowWidth` 变为长边即可命中双栏，竖屏（600~834）仍走移动布局。
7. 固定底栏的内容留白必须按视口等比缩放（底栏自身用 `rpx`）：`.shell` 依次写 `calc(3.75rem + env(...))`（H5）、`150rpx`（安卓真机兜底）、`calc(150rpx + env(...))`（iOS 安全区）。**安卓 WXSS 不支持 `calc(rpx + env())`，带 `env` 的声明会被整条丢弃**；缺少纯 `rpx` 兜底会导致平板滚到底时内容被底栏遮住。

---

## 4. 分层与数据流

```text
pages（渲染 / 交互）
  ↓
hooks/useKnowledge.ts（只读查询 + 本地用户态）
  ↓
services/knowledge.ts（目录加载 / 校验 / 检索 / 本地收藏与历史）
  ↓
services/cloud.ts（唯一后端出口 callCloud）
  ↓
cloudfunctions/admin（鉴权 + action 路由）
  ↓
云数据库 knowledge_catalog（单文档整包）
```

- 服务端内容不进 Zustand；用户收藏/历史/当前阅读记录/按日阅读计数经 `services/knowledge.ts` 持久化到 `app:knowledge-state`。阅读位置追踪只在详情页 `useReadingTracker` 中写入；首页「今日推荐」「回头看看」只从目录与本地历史派生，不请求网络。
- 云端无数据或校验失败时回退到 `src/mock/knowledge-catalog.json`，页面显示数据来源提示，不白屏。
- 页面只消费 hooks 派生视图，不自行拼接统计值。

---

## 5. 云端契约

云函数仍为 `admin`，仅开放以下 action：

| action | 权限 | 说明 |
| --- | --- | --- |
| `checkAdmin` | 公开 | 返回是否管理员；未配置 `ADMIN_OPENID` 时返回 `needsSetup` |
| `getCatalog` | 公开 | 读取已发布目录骨架（不含正文），无数据时返回 `null` |
| `getEntries` | 公开 | 按 `directionId` 读取正文分片 |
| `replaceCatalog` | 管理员 | 校验后整包覆盖写 `knowledge_catalog`，正文按方向写入分片 |
| `replaceDirection` | 管理员 | 只替换指定方向的内容，其余方向原样保留 |

鉴权沿用微信云开发 `cloud.getWXContext().OPENID`；开发期 `ADMIN_DEV_BYPASS=1` 跳过鉴权，生产配置 `ADMIN_OPENID`（二选一）。非管理员写操作静默失败并写审计。

云数据库集合：`knowledge_catalog`（骨架单文档 `_id='main'`）、`knowledge_entries`（正文按方向分片，`_id` 即方向 ID）、`admin_audit`（审计）。旧集合 `documents` / `questions` 不再使用，部署后由管理员手动清理。

### 5.1 云函数部署（不可回退约束）

`admin` 云函数只能通过**微信开发者工具**右键 `cloudfunctions/admin` →「上传并部署」到 `tech-buddy` 微信云环境（`CLOUD_ENV_ID=tech-buddy-d8geywwv03a755155`）。`tcb` CLI 与 CloudBase MCP 只能看到腾讯云侧的 `far-dragon` 环境，两套账号体系互不相通，**无法**用于小程序运行时云环境。

**依赖必须锁定精确版本**：`cloudfunctions/admin/package.json` 的依赖不得使用 `^` / `~` / `latest` / `*`。浮动版本会让云端每次部署解析到不同的传递依赖（如 `wx-server-sdk` 依赖的 `tcb-admin-node: latest`），可能拉到与函数运行时（Node 12/16）不兼容的包，在**加载期**直接崩溃 —— 客户端表现为 `errCode: -504002 functions execute fail`，且云开发控制台**没有任何业务日志**（函数根本没跑起来）。

**`package-lock.json` 必须提交且用 lockfileVersion ≤ 2**（位于 `cloudfunctions/admin/`）：让云端安装结果可复现。生成命令 `npm install --lockfile-version=2`。lockfileVersion 3 只有 npm 9+ 支持，微信云端安装依赖的 npm 可能较老、不识别 v3。

**传递依赖 `sax` 必须三重钉死（不可回退约束）**：真实事故（腾讯云开发官方公告 `sax@2.0.0 不兼容导致部分 Node.js 16 云函数部署异常`，2026-12-18）：`xml2js` 声明 `sax@>=0.6.0`，云端重装依赖时解析到最新的 `sax@2.0.0`——其 `engines` 要求 `node>=22`，加载期使用 `WritableStream`，Node 16 云函数冷启动加载失败，客户端报 `145 code exit unexpected` / `Status: 443`。

**为什么只加 `overrides` 不够**：仅用 `overrides` + lockfileVersion 3 重新部署后故障依旧——微信「上传并部署：云端安装依赖」的 npm 可能较老（不支持 `overrides`）或忽略 lock，只按 `dependencies` 安装，仍解析到 `sax@2.0.0`。因此必须三重保险：

```json
"dependencies": {
  "sax": "1.4.1"
},
"overrides": { "sax": "1.4.1" }
```

1. **显式声明 `sax:1.4.1` 为直接依赖**：云端 npm 即使不支持 `overrides`，按 `dependencies` 安装时也会装 1.4.1；`xml2js` 的 `sax@>=0.6.0` 会复用顶层 1.4.1，不会另装 2.0.0。
2. **保留 `overrides`**：支持 `overrides` 的 npm 强制所有传递依赖用 1.4.1。
3. **lockfileVersion 2 的 `package-lock.json`**：兼容云端较老的 npm。

**部署方式**：若「云端安装依赖」仍因旧依赖缓存失败，改用「上传并部署：所有文件」（全量上传本地 `node_modules`），云端不执行 `npm install`，直接用本地已验证的 `sax@1.4.1`。前提是本地 `node_modules` 已按上述 `package.json` 重装过。

**部署前置检查**：`npm run check:cloudfn`（`scripts/check-cloudfn-deps.mjs`）在本地模拟云端加载，逐项校验——依赖声明为精确版本、`sax` 显式声明为 1.x 直接依赖、lock 存在且 `lockfileVersion ≤ 2` 且 `sax` 为 1.x、本地依赖可解析、`index.js` 可加载且导出 `main`、**以及加载链上所有第三方包与云端 Node 运行时兼容**（检查 `engines.node` 上限 + 扫描入口源码里的新语法）。任一项不通过即返回非零退出码。**改动 `cloudfunctions/` 下任何文件后、部署之前必须先跑通该检查。**

**加载期失败 vs 执行期失败 vs 进程崩溃**：`-504002` 三义。加载期失败（依赖缺失、版本不兼容、语法错误）无业务日志，需按上述流程排查；进程崩溃（`145 code exit unexpected`）函数没能返回任何结果，也是加载期问题的典型表现；执行期失败（业务逻辑抛错）平台会正常返回 `success:false` 并留有日志。端上错误文案已按此分类可读化，见 `docs/data-model.md` §5.2。

---

## 6. 工程结构

```text
src/
  app.config.ts            路由表
  components/layout/       AppShell：顶部导航 / 响应式容器 / 移动底栏
  components/knowledge/    DirectionCard / EntryListItem / AnswerContent
  components/design/       Icon / SafeAreaTop / TabBar（仅移动端）
  components/ui/           Card / Tag / EmptyState 等基础件
  hooks/useKnowledge.ts    目录/方向/章节/条目/收藏/历史 hooks
  services/knowledge.ts    目录校验、检索、用户态持久化
  services/feedback.ts     反馈提交、云端同步与本机镜像
  services/cloud.ts        唯一后端出口
  mock/knowledge-catalog.json  本地种子内容（唯一数据源）
  types/knowledge.ts       知识库领域类型
  pages/                   home / categories / category / entry / favorites / mine / help / admin/*
scripts/                    正本登记、确定性解析、单包数据集构建
cloudfunctions/admin/       index.js + actions/catalog.js + actions/feedback.js
tests/                     node:test 契约、检索与内容管线测试
```

已删除的目录：`apps/`、`shared/`、`src/services/logic/`、`src/services/repository/`、`src/components/interview/`、`fixtures/`。当前 `scripts/` 仅保留内容解析与数据集构建工具，不得重新引入出题流水线或模型生成链路。

---

## 7. 质量门槛

- `npm run type-check`、`npm run lint`、`npm test`、`npm run build:weapp`、`npm run build:h5` 全绿。
- `tests/knowledge-catalog.test.mjs` 断言种子目录与 `types/knowledge.ts` 的字段契约、分类引用、序号唯一性。
- 新增内容必须先在 `knowledge-catalog.json` 中登记，再进入管理端发布流程。
- H5 验收需分别在 390px 与 1440px 视口检查：导航切换、列表换行、长文阅读、收藏状态保持一致。

---

## 8. 内容解析与原文展示

原始 Markdown 是唯一事实源，按 `scripts/sources.json` 区分四方向（前端/后端/AI/场景）、正本/派生/索引/手册与章节 profile；`scripts/parse-interview-md.mjs` 负责确定性切题、章节归属、去重、chunk 化与可选参考分类映射，`scripts/build-dataset.mjs` 只输出 `manifest + catalog` 单包数据集。参考站 25 类见 `scripts/reference-category-map.json`，只作为对齐标签，不作为主分类。不生成任何派生讲解或结构化版本，原文 `answer` 逐字保留。

方向判定由 `scripts/keyword-match.mjs` 统一实现：文本先做 BOM/全角/空白/Markdown 标记规范化，中文关键词按去空格短语匹配，英文关键词按 token 序列匹配（`ai` 不会命中 `chain`，`vue` 不会命中 `review`）；每个方向按命中关键词数量与长度加权，文件所属方向获得小幅先验。只有其他方向得分至少 2 且领先 1 分以上才改写章节方向，平票或弱证据沿用文件选定方向并给出警告，保证归类稳定可解释。文件级关键词校验优先使用文件自身的 `matchKeywords`，为空时回退到方向关键词；只有出现其他方向的明确证据才提示人工确认，避免空配置造成的误报。

解析容错：单文件读取或 profile 正则异常只产生警告并跳过该文件；兼容 BOM、CRLF、全角空格、行尾闭合 `#`、`~~~` 围栏与 Markdown 强调符；围栏内标题不参与切题，未识别到题目时也会留下警告。

详情页只使用 `AnswerContent` 渲染受限 Markdown 原文；正文（含通用内容块 `blocks`）按方向分片存于 `knowledge_entries` 并按需加载，骨架不含正文（以 `docs/data-model.md` §6 为准，此前的「正文随目录一起发布」描述已过时）。解析器通过 `::: <type> {meta}` 通用标记切出内容块，不识别具体业务类型；追问等扩展内容以 `followup` 块承载，新增块类型只登记注册表与渲染器，不改解析器。列表项会对「答案：…」式自动摘要与 `ref:` 对齐标签做展示层过滤，不改动存储内容。

---

## 9. 本机 Web 控制台

`tools/console/` 是内容处理的本机操作台，只监听 `127.0.0.1`。默认 `npm run console` 启动开发监督进程：Vite 在 8787 提供前端 HMR 并代理 `/api` 到 8788，API 进程用 `node --watch` 在代码变更后自动重启；`npm run console:prod` 保留构建静态产物后单进程服务的发布模式。管理员先选四方向，再批量上传 Markdown / 从源目录勾选文件；服务端生成临时 `console-sources.json` 并调用现有解析、数据集构建脚本。临时配置会继承用户 `sources.json` 中同名文件的 `matchKeywords` 与 profile，新上传文件回退到所选方向的关键词，因此「与所选方向不匹配」的提示只反映真实领域冲突。

解析范围严格由勾选决定：请求体带 `files`，服务端合并用户 `sources.json` 与临时 `console-sources.json` 的文件登记，并对源目录中实际存在但未登记的文件兜底构造配置，把**全部**勾选文件写入 `scripts/_gen/parse-scope.json`，通过 `SOURCES_FILE` 传给解析脚本逐一处理，绝不解析未勾选文档。解析脚本对每个文件打印 `[parse] 开始/完成/跳过/失败` 进度；接口返回 `scope`（实际处理文件）与 `missing`（未找到文件），前端据此提示。全部勾选均缺失时返回 400，部分缺失时只处理命中文件并明确告知缺失清单。解析成功后自动构建数据集，任务日志与状态可轮询查看，日志行数有上限，避免无界增长。

控制台提供「解析结果预览」：默认展示**全部方向**条目，可按需按方向、章节、关键词筛选；列表展示标题、章节、来源与行数，点击条目在 375px 手机框中查看完整原文，渲染子集与端上 `AnswerContent` 一致。方向筛选是预览区独立控件，不复用导入方向，避免误以为只解析了单一方向。分页由服务端按 `offset/limit` 切分，上一页/下一页携带 offset 重新请求并同步页码；当前页码保存在 ref 中，**状态轮询必须沿用该页码**，不得把用户翻页重置回首页；筛选条件变化时重置到首页，首页与末页按钮禁用，负 offset 钳制为 0，越界页码回退到末页，请求异常时展示明确错误。预览只读，不修改解析产物。

运行参数统一收敛到 `tools/console/console-config.json`，可从「运行参数」面板编辑并即时生效：源目录 `sourceDir`、sources 配置路径、页面标题与副标题、预览每页条数、轮询间隔、任务历史与日志上限。源目录留空时回退到 sources 配置。内容重置必须经界面二次确认并传 `confirm: true`，只清空解析结果、构建产物与任务历史，保留运行参数。

稳定发布路径为：控制台解析文档（成功后自动构建数据集）→ 下载数据集 JSON → 小程序管理台「批量导入数据包」发布目录。下载文件名遵循 `tech-buddy-{方向}-{类型}-{日期}.json`：方向取本次构建中有条目的方向 id（四方向齐全记为 `all`，无数据记为 `empty`），类型固定 `dataset`，日期取构建时间 `generatedAt` 的 `YYYYMMDD`，同一批数据多次下载文件名一致；界面同步展示预期文件名。管理台支持一次选择多个数据包：逐文件独立解析后按方向路由，单方向包调用 `replaceDirection` 增量更新该方向，四方向齐全的整包调用 `replaceCatalog` 整包发布；因此更新单个方向无需先把所有方向合并成整包。Web 直传云端为后续扩展，需先解决微信运行时云环境的本机凭据与调用链。

下载包只使用权威 `dataset-bundle.json`：构建时写出单包文件，下载端点优先返回该文件；旧产物回退也只包含 `manifest + catalog`。新构建会清理历史条目分包目录，避免残留混入。控制台不保存任何密钥，也不提供模型相关配置。
