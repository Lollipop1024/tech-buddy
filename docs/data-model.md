# 知识库数据模型（唯一权威）

> 状态：重构后契约｜最后更新：2026-11-25
> 类型投影：`src/types/knowledge.ts`｜种子数据：`src/mock/knowledge-catalog.json`
> 本模型取代旧的 `Bundle` / `QuizItem` / `PracticeSession` 等出题模型。

---

## 0. 实体总览

```text
KnowledgeCatalog（整包目录）
├── meta: CatalogMeta          站点介绍、统计、更新时间
├── categories: Category[]     一级专题（Java 基础 / JVM / MySQL / …）
└── entries: Entry[]           知识点条目（标题 + 摘要 + 答案）

UserKnowledgeState（本地用户态）
├── favorites: string[]        收藏的 entryId
├── titleSnapshots: Record<string, FavoriteSnapshot>  收藏的标题快照（ID 漂移自愈用）
├── history: HistoryItem[]     最近阅读
├── readingRecords: ReadingProgress[]  当前阅读位置（按用户 + 题库分键）
├── dailyReads: Record<string, number>  按本地日期聚合的阅读次数
└── updatedAt: number
```

只有一种内容实体 `Entry`，没有题型、选项、答案键或判分信息。

---

## 1. CatalogMeta

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `title` | string | 非空，站点标题 |
| `description` | string | 非空，题库介绍 |
| `updatedAt` | string | `YYYY-MM-DD`，最近更新时间 |
| `schemaVersion` | string | 形如 `1.0.0`，主版本不匹配时端上拒绝加载 |

统计值（分类数、条目数）由端上从数组实时计算，不落库，避免与内容漂移。

---

## 2. Category（一级专题）

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `id` | string | 非空，`^[a-z0-9-]+$`，目录内唯一 |
| `name` | string | 非空，展示名（如「Java 基础」） |
| `summary` | string | 可空，一句话说明 |
| `order` | number | ≥ 1 整数，决定展示顺序；v2 数据集中 `categories` 即章节，`order` 只需在所属 `directionId` 内唯一 |
| `icon` | string | `src/assets/images` 中已登记的文件名，可空 |

分类数量不设上限；当前本地种子来自桌面数据集 `tech-buddy-dataset.json`，提供 4 个方向、43 个章节、84 条代表性知识点（详见 §6.1 种子瘦身）。

---

## 3. Entry（知识点条目）

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `id` | string | 非空，目录内唯一；建议 `<categoryId>-<序号>` |
| `categoryId` | string | 必须命中 `categories[].id` |
| `title` | string | 非空，问题式标题；源文档中的多级编号（如 `23.9`、`1.2.3`）必须完整保留，一级编号前缀仍在解析时剥离 |
| `summary` | string | 可空，列表副标题 |
| `answer` | string | 非空，Markdown 风格答案正文（见 §4） |
| `tags` | string[] | 可空，去重后的短标签 |
| `order` | number | ≥ 1，同一分类内唯一，决定「序号 + 标题」列表 |
| `minutes` | number | ≥ 1，预计阅读分钟数 |
| `updatedAt` | string | `YYYY-MM-DD` |
| `source` | string | 可空，内容来源说明 |
| `diagrams` | `MermaidDiagram[]` | 可空，构建期预渲染的 Mermaid 图表产物；仅用于加速展示，不改写 `answer` |
| `highlightedBlocks` | `HighlightedBlock[]` | 可空，构建期预生成的代码高亮产物；仅用于展示，不改写 `answer` |

> **存储位置**：`answer`、`blocks`、`diagrams`、`highlightedBlocks` 在云端只存于 `knowledge_entries` 正文分片，**不写入骨架**（见 §6）。本表描述领域模型本身，骨架与分片的字段归属以 §6 为准。

**禁止字段**：`kind`、`type`（题型语义）、`options`、`answerKeys`、`score`、`correct` 等任何出题/判分字段。注意 `ContentBlock.type` 是**内容块类型标签**（如 `body` / `followup`），不是题型字段。

### 3.1 ContentBlock（通用内容块）

正文除扁平 `answer` 外，可携带 `blocks` 数组表达语义分区。**解析器只识别 `::: <type> {meta}` 通用容器标记，把 `<type>` 当作不透明字符串，不内嵌任何业务分支**；新增内容类型只需在 `scripts/lib/block-types.mjs` 登记、提供端上渲染器与校验规则，无需改解析器。这是「追加追问无需改解析器」的契约基础。

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `id` | string | 非空，`${type}-${sourceLine}-${body 哈希}`，与标题改动解耦 |
| `type` | string | 内容块类型标签，不透明；未知类型端上按 `body` 原文回退渲染 |
| `sourceLine` | number | ≥ 1，原文起始行号，用于溯源 |
| `meta` | object | 可空，简单字符串/数字/布尔值；属性规则由类型注册表定义 |
| `body` | string | 该块的受限 Markdown 原文，不含 `:::` 标记行 |
| `codeStartIndex` | number | ≥ 0，该块之前已出现的代码围栏数；块内第 N 个代码围栏对应 `highlightedBlocks[codeStartIndex + N]` |
| `diagramStartIndex` | number | ≥ 0，该块之前已出现的 Mermaid 围栏数；语义同上 |

**锚点关系**：`answer` 仍是**完整原文**（各块 `body` 按原文顺序拼接，仅剔除 `:::` 标记行），因此 `diagrams` / `highlightedBlocks` 的全局 `index` 语义不变，构建期按最新 `answer` 生成产物即可自动对齐；`codeStartIndex` / `diagramStartIndex` 只用于端上分块渲染时把块内局部序号换算成全局序号。旧数据无 `blocks` 时端上走原有扁平渲染，行为完全不变。

**追问语义边界**：`followup` 块表达「对主问题的解释性深入补充」，由 `meta.title` 提供追问标题、`body` 写回答原文。它**不是**题目、选项或判分对象，不得引入正确答案、分值、作答状态等题型概念（AGENTS.md §16.3）。已知类型与属性规则见 `scripts/lib/block-types.mjs`；未登记类型在控制台上传时只告警放行，不阻断发布。

`MermaidDiagram`（`diagrams[]` 元素）契约：

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `index` | number | ≥ 0，对应 `answer` 中第 `index + 1` 个 `mermaid` 围栏（按出现顺序） |
| `sourceHash` | string | 非空，Mermaid 源码的稳定哈希，用于识别源码是否变化 |
| `svg` | string | `data:image/svg+xml;charset=utf-8,` 前缀的 URL 编码 SVG，端上直接交给 `Image` |
| `rendererVersion` | string | 非空，渲染器版本；版本变化时端上缓存失效并回退源码 |
| `width` / `height` | number | SVG 逻辑宽高，> 0，用于计算容器比例 |

`diagrams` 是**可选加速字段**：缺失、版本不符或 `index/sourceHash` 对不上时，端上按 `answer` 中的围栏原文展示代码块，不影响内容完整性。云函数与端上 `normalizeCatalog` 都会校验此字段的形状与体积（单图 `svg` 上限 256 KB，单条最多 20 张）。

`HighlightedBlock`（`highlightedBlocks[]` 元素）：`index`（与围栏顺序一致，含 mermaid 占位）、`lang`（声明或自动识别的语言）、`tokens`（`[{ text, color }]` 扁平数组，文本保留缩进与换行）、`rendererVersion`。不存储 HTML：端上用原生 `Text` + `white-space:pre` 渲染，避免 RichText 折叠空白导致缩进丢失。单块源码超过 32000 字符、超过 2000 个 token 或文本总量超过 64 KB 时不生成产物，端上回退源码；构建期、云函数与端上三处闸门（块数 50、token 2000、文本 64KB）保持一致，避免「构建有产物、发布或加载后被丢弃」的分歧行为；构建期每条最多高亮 50 个块（显式声明语言的优先，其余按出现顺序补齐）。云函数与端上都校验 token 形状与颜色白名单。

---

## 4. 答案正文格式

`answer` 使用受限 Markdown 子集，由 `AnswerContent` 组件渲染：

- `## 标题` → 小节标题；
- `> 文本` → 引用块：连续 `>` 行合并，展示时去掉 `>` 前缀，左侧主色竖线 + 浅主色底；原文 answer 仍逐字保留 `>`；
- `- 文本` → 无序列表项；
- 数字序号行 `1. 文本` → 有序列表项；
- 连续 ` ```lang ` … ` ``` ` 或 `~~~lang` … `~~~` → 代码块（逐字保留缩进与内容）；
- Markdown 表格（表头行 + `| --- |` 分隔行 + 数据行）→ 横向可滚动表格；
- 独立一行 `![说明](地址)` → 图片，等比展示并以 alt 作为说明；地址只允许 http(s)、站内绝对路径、相对路径或 `assets/` 前缀，其他地址按原文展示；
- 空行分段；`**粗体**` 与 `` `行内代码` `` 为行内标记；
- 其余原文按段落输出。

` ```mermaid ` 围栏在 `answer` 中仍是逐字保留的源码；端上把语言标签为 `mermaid` 的片段识别为图表片段，并按 `diagrams[index]` 展示构建期预渲染的 SVG。图表展示失败时回退成原有代码块（含语言标签与源码），因此正文始终可完整阅读。`answer` 本身不嵌入图片数据，图表产物只放在 `diagrams` 字段。

当前预渲染器仅覆盖数据集实际使用的 `flowchart` / `graph` 子集（TD/LR 方向、常见节点形状、边标签、`:::class` 样式与 `<br/>` 换行）；不能解析的源码不生成 `diagrams` 项，端上按源码展示。此约束保证渲染逻辑零运行时依赖、主包不引入 Mermaid JS。

正文渲染器支持受限 Markdown：多级标题 `#`~`######`、无序与有序列表（保留原文序号）、`---`/`***`/`___` 分隔线、表格、引用块、行内粗体/行内代码/链接，以及围栏代码块。链接只识别 `http(s)`，点击后复制地址并提示，不内嵌打开外部页面；表格单元格复用行内解析。

**扩展块标记语法**：以独立一行 `::: <type> {meta}` 开始、独立一行 `:::` 结束，包裹的内容作为该块的 `body`。标记行在围栏（ ``` / ~~~ ）内不生效；未闭合的标记在构建报告中告警，并把剩余正文作为一个块保留，不丢内容。无标记的正文整体归入单个 `body` 块。示例：

```md
**答案：** 负载因子取 0.75 是空间与时间的折中……

::: followup {title="为什么不是 0.5 或 1.0？"}
取 0.5 时扩容太频繁，取 1.0 时哈希冲突概率上升。
:::
```

端上渲染时，`followup` 块显示为可折叠追问卡片（默认收起，点击展开），标题取 `meta.title`，内部 `body` 复用同一套受限 Markdown 渲染；未知 `type` 按 `body` 原文平铺展示。块标记不改写 `answer` 的语义：`answer` 中追问正文仍在原位，旧端上版本按普通段落/标题完整可读。

**代码块高亮采用端上运行时优先**：`AnswerContent` 用 `highlight.js/lib/core` 按需注册 html/xml/js/ts/java/python/sql/json/bash/css，对每个代码块直接运行时高亮为 token（`src/utils/code-highlight.ts`）。构建期 `highlightedBlocks` 仅作端上高亮失败时的兜底，两者都失败才逐字展示源码。这样所有代码块走同一条路径，不受数据集解析/发布/分片同步影响——**同一页面不会出现前几块高亮、后几块不高亮**，`npm run console` 解析发布也不再是高亮生效的前提。

**真机正则兼容约束（不可回退）**：highlight.js 11.x 的 xml/python 语言模块在模块顶层构造了 ES2018 Unicode 属性转义正则（`/[\p{L}_]/u`、`\p{XID_Start}` / `\p{XID_Continue}`）。安卓微信 JS 引擎不支持字符类内的属性名，会在 `vendors.js` 加载阶段抛 `Invalid property name in character class`，进而使 `taro.js` 依赖链断裂、整页白屏（PC 微信与开发者工具因 V8 较新不受影响）。构建期由 `config/weapp-regex-compat.mjs` 在 Vite `transform` 阶段把这些属性转义替换为等价的显式 Unicode 范围，`closeBundle` 再对产物兜底扫描；`tests/weapp-regex-compat.test.mjs` 守卫该契约。升级 highlight.js 或改动高亮语言注册时必须保留此插件，且 `npm run build:weapp` 后产物不得出现 `\p{`。

不引入 HTML，避免 XSS 与小程序渲染差异。行内图片不做解析，按原文输出；解析器只切分题目边界，不改写原文中的代码块、表格与图片标记。正文或代码围栏中出现的代码尖括号（如 Java 泛型 `<T>`、Vue `<template>`、MyBatis `<cache/>`、Mermaid `<br/>`）属于纯文本，组件不做 HTML 解析，契约测试只拦截代码围栏外的真实 HTML 标签名，不改写原文。

---

## 5. 本地用户态

存储键：`app:knowledge-state`（单一键，写入前做形状校验与容量裁剪）。

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `schemaVersion` | string | 用户态当前 `1.2.0`；目录 `meta.schemaVersion` 仍为 `1.0.0`，两者独立 |
| `favorites` | string[] | `entryId` 数组，去重，最多 500 条 |
| `titleSnapshots` | Record<string, FavoriteSnapshot> | `entryId` → 收藏瞬间的标题与方向；只保留仍在 `favorites` 里的条目 |
| `history` | HistoryItem[] | 最近阅读，最多 100 条 |
| `readingRecords` | ReadingProgress[] | 当前阅读位置，最多 8 条 |
| `dailyReads` | Record<string, number> | key 为本地日期 `YYYY-MM-DD`，value 为当天打开知识点次数；最多保留最近 180 天 |
| `updatedAt` | number | Unix 毫秒 |

`HistoryItem`：`{ entryId, readAt }`，同一条目重复阅读只保留最新一条。

`FavoriteSnapshot`：`{ title, directionId? }`，记录收藏瞬间的条目标题与所属方向。

**版本迁移**：用户态 `1.0.0` → `1.1.0` 时，按 `history[].readAt` 的**本地日期**一次性回填 `dailyReads`（每个 history 条目记 1 次）；新版本读取时只使用存储值，不再从 history 重复派生。日期键必须用本地时区 `getFullYear/getMonth/getDate`，禁止 `toISOString`（UTC 会把早上 8 点前的阅读算到前一天）。用户态 `1.0.0 / 1.1.0 / 1.2.0` 均可读取（`USER_STATE_ACCEPTED_VERSIONS`），升级不会丢弃存量数据。

### 5.1.1 收藏与条目 ID 漂移（不可回退约束）

**问题**：条目 ID 由内容派生（`方向 + 源文件名 + 章节 + 标题` 的哈希，见 `scripts/parse-interview-md.mjs`）。源文件改名（如 `1.前端.md` → `1.前端-增强版.md`）或内容重新发布都会让**全部**条目 ID 变化，而收藏只存 `entryId`，于是收藏页出现「计数显示 N、列表一条都渲染不出来」的悬空状态。

**为什么不能改 ID 公式**：ID 公式一旦变更，线上已发布目录的 300 条 ID、存量用户的收藏与阅读历史会同时失效，属于不可回退的破坏性改动。因此**保留现有 ID 公式**，改在收藏一侧自愈。

**自愈机制**（`src/utils/favorite-resolve.ts`，纯函数）：

1. **按 ID 直接命中**当前目录 —— 最快且最精确；
2. **按快照的「方向 + 标题」回退**：收藏时写入的 `titleSnapshots` 允许在 ID 漂移后按标题找回同一条目；
3. **按遗留别名表回退**：`src/utils/favorite-resolve.ts` 内置 `LEGACY_FAVORITE_ALIASES`（历史种子条目的旧 ID → 标题与方向），覆盖本机升级前收藏、当时还没有快照的老用户；
4. 三条都不命中则判为**失效收藏**：不计入收藏计数，界面单独提示并提供一键清理。

**配套约束**：

- 收藏计数与列表**必须同源**：计数用解析后的收藏条目数（`favoriteEntries.length`），列表渲染同一份数据，杜绝「计数有数、列表为空」。我的页、首页与详情页的收藏状态一律走同一口径。
- **取消收藏必须整组删除**：ID 漂移后收藏里可能同时存在旧 ID 与新 ID，只删新 ID 会让旧 ID 残留、下次打开又变回「已收藏」（见 `findFavoriteIdsForEntry`）。
- **快照只增不覆盖**：已有快照记录的是收藏瞬间的标题，覆盖会丢失「同题不同版」的区分；目录就绪后回填缺失快照（`backfillFavoriteSnapshots`）并把旧 ID 迁移为当前目录的正式 ID（`migrateFavoriteIds`）。
- 云端同步（§5.2）同样携带并合并 `titleSnapshots`，否则跨设备后又会丢失自愈依据。

### 5.1 当前阅读记录（ReadingProgress）

与 `history` 的分工：`history` 回答「读过哪些条目」，`readingRecords` 回答「上次读到哪里」，`dailyReads` 回答「哪天读过、读了多少次」。三者共用单一存储键但语义独立，避免清空历史时误删正在进行的阅读位置，也避免恢复阅读时污染统计。

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `catalogKey` | string | `` `${meta.schemaVersion}|${meta.title}` ``，题库身份；内容 `updatedAt` 变化不改变身份 |
| `ownerKey` | string | 用户作用域：登录后为 openid，未登录为 `local` |
| `entryId` | string | 命中 `catalog.entries[].id` |
| `directionId` | DirectionId | 四方向之一 |
| `sectionId` | string | 等于 `entry.categoryId` |
| `sectionTitle` | string | 章节标题快照 |
| `position` | number | 章节内序号，从 1 开始；无法定位为 0 |
| `total` | number | 章节条目总数；无法定位为 0 |
| `scrollTop` | number | 离开页面时的滚动位置（px），>= 0 |
| `updatedAt` | number | 快照写入时间，Unix 毫秒 |

唯一键为 `` `${ownerKey}|${catalogKey}` ``，同名记录只保留最新一条；超过 8 条按 `updatedAt` 保留最新。本项目不引入题型、选项、作答或判分字段（§0 与 AGENTS.md §16.3），进度仅表示阅读位置。

**保存时机**（`src/hooks/useReadingTracker.ts` 统一收口）：

1. 详情页条目加载完成：写入条目 / 方向 / 章节 / 章节内序号等元数据，`scrollTop` 取恢复值或 0；
2. 页面滚动：500ms 节流写入 `scrollTop`，避免频繁触发本地存储；
3. 页面隐藏（`useDidHide`）、卸载（`useUnload`）与组件清理：立即落盘尚未写入的滚动位置；
4. 点击「下一篇 / 上一篇」：按新条目覆盖同一条记录，`scrollTop` 重置为 0；
5. 收藏、标记已读、切主题等操作不写阅读记录，彼此互不影响。

**恢复与清除**：

- 首页入口卡片展示当前记录；冷启动首次进入首页时弹窗提示，提供「继续上次阅读 / 从头开始 / 暂不提示」。
- 「继续上次阅读」按 `entryId` 打开详情页并滚到 `scrollTop`；「从头开始」先清除该记录再从顶部打开；卡片上的「清除」只删除记录、停止展示，不删除收藏与 `history`。
- 收藏页的「清空历史」同时清空 `history`、全部 `readingRecords` 与 `dailyReads`，避免出现悬空记录与失效热力。
- 题库身份或 `entryId` 已不在当前目录中时记录视为失效，首页不展示也不弹窗；用户可通过「清空历史」清理。
- 记录随 `app:knowledge-state` 落在本机，是所有操作的即时暂存区；跨设备同步由 §5.2 的可控同步机制完成，本机权威态不因同步失败而丢失。

主题与用户资料仍分别存于 `useThemeStore` / `user:profile`，不属于本模型。

### 5.2 用户可控跨设备同步（v1）

用户态默认仅本机生效。用户可在「我的 → 数据同步」主动开启云同步后，收藏 / 阅读历史 / 阅读位置 / 阅读日历才会在设备间合并。**开关默认关闭**，关闭时零云端用户态请求；开启后也只在触发点同步，不做后台常驻。

**存储分层**：

| 存储键 | 角色 | 说明 |
| --- | --- | --- |
| `app:knowledge-state` | 本地权威态 + 暂存区 | 所有用户操作立即写入；离线可用；同步上传的完整快照取自这里 |
| `app:sync-meta` | 同步配置与运行状态 | 开关、间隔档位、上次/下次同步时间、`dirty` 标记、状态、失败次数、最近错误 |

`SyncMeta` 字段：`schemaVersion`（`1.0.0`）、`enabled`（boolean）、`intervalMs`（`3600000` / `21600000` / `86400000`，即 1h / 6h / 24h）、`lastSyncedAt`（number|null）、`nextSyncAt`（number|null）、`dirty`（boolean，有未上传变更）、`status`（`idle` / `syncing` / `success` / `failed`）、`lastError`（可选）、`retryCount`（number）。

**云端契约**：`admin` 云函数新增两个公开 action（加入 `PUBLIC_ACTIONS`）：

| action | 入参 | 出参 | 身份 |
| --- | --- | --- | --- |
| `getUserState` | 无 | `{ state: UserKnowledgeState\|null }` | 只信 `cloud.getWXContext().OPENID`，按它查文档；无 openid 返回 `null` |
| `saveUserState` | `{ state: UserKnowledgeState }` | `{ state: UserKnowledgeState }`（合并后的权威态） | 只信 `OPENID` 作文档 `_id`，忽略客户端传入的 `ownerKey` / openid |

集合 `user_knowledge_state` 每个 openid 一条文档，首次写入自动建集合。云端对入参做 schema 校验与体积裁剪（与端上 `normalizeUserKnowledgeState` 同口径），非法字段拒绝，不写脏数据。

**字段合并规则**（云端执行，返回合并后权威态供本机覆盖）：

| 字段 | 规则 |
| --- | --- |
| `favorites` | 并集去重，上限 500 |
| `titleSnapshots` | 本地优先，云端补齐本地缺失项；只保留合并后仍在 `favorites` 里的条目 |
| `history` | 按 `entryId` 去重，`readAt` 取并集，按时间倒序保留最近 100 |
| `dailyReads` | 每个日期键取 `max(local, remote)`，保留最近 180 天 |
| `readingRecords` | 按 `ownerKey + catalogKey` 分组，每组保留 `updatedAt` 较新者，上限 8 |
| `historyClearedAt` | tombstone 时间戳；合并时以该值较新一侧的 history/dailyReads 为权威整块覆盖另一侧，防止清空后被旧设备复活（不用 UTC 日期比本地日期键，避免跨时区误判一天） |

**触发条件与优先级**（同时只运行一个同步任务，`syncing` 期间忽略其它触发）：

1. 手动「立即同步」：最高优先级，忽略间隔限制；
2. 自动到期：`enabled && dirty && now >= nextSyncAt`；由前台轮询 + `App.onShow` 检查实现（小程序后台无可靠定时器，语义为「到期后在使用时同步」）；
3. 失败重试：`status=failed` 且退避时间到，退避序列 1min → 5min → 15min，最多 3 次后暂停，等下次手动或启动触发。

**档位切换**：切换间隔立即把 `nextSyncAt` 重置为 `now + 新间隔`，不改 `lastSyncedAt`；关闭开关清空 `nextSyncAt` 但保留 `dirty` 与最后同步时间；重新开启时 `nextSyncAt = now + 当前间隔`，不立即同步。`dirty` 在每次本地写入时置 true，同步成功后置 false。

**异常处理**：网络/云函数失败时保留本机权威态与 `dirty`，状态置 `failed` 并记录中文错误摘要，不阻断阅读；未登录时只本机可用，UI 明示并引导登录。同步完成后用云端返回的合并态覆盖本机 `app:knowledge-state`（保留 `dirty=false`），使多设备最终一致。

**失败文案可读化（不可回退约束）**：微信云开发的失败 errMsg 形如 `cloud.callFunction:fail Error: errCode: -504002 functions execute fail | errMsg: Error: Cannot find module 'wx-server-sdk'`。**根因在 `errMsg:` 之后**，直接展示会暴露英文堆栈，直接截断则会把根因整段切掉，只剩「functions execute fail」这种无信息量的壳——用户看不懂、开发者也定位不到。因此统一走 `src/utils/cloud-error.ts`：

- `extractFailureReason`：取最后一段 `errMsg:` 之后的内容作为根因（内层才是真因），并剔除文档链接、`callId`、`trace` 三类噪音；
- `classifyCloudFailure`：分类为 `function-load`（依赖缺失/加载崩溃）、`function-crash`（进程异常退出）、`function-execute`（业务抛错）、`timeout` / `network` / `forbidden` / `unknown`；
- `describeCloudFailure`：按分类给出中文提示，**必须含错误码 + 根因片段 + 可操作的下一步**（加载期失败与进程崩溃明确提示「在微信开发者工具重新上传部署 admin 云函数」）。

展示分工：Toast 只放短提示「同步失败」（微信 Toast 标题有长度上限，过长会被截断）；完整详情落进 `app:sync-meta.lastError`，由「我的 → 数据同步」区块内联展示。禁止对错误文案做「从开头截断」式的处理。

**`-504002` 的三类成因与区分**：该错误码既可能是**加载期失败**（云端依赖缺失/版本不兼容，函数没跑起来，控制台无业务日志），也可能是**进程崩溃**（`145 code exit unexpected`，函数没能返回任何结果，同样无业务日志），还可能是**执行期失败**（函数跑起来了但业务抛错，控制台有日志）。端上无法区分，必须查云开发控制台的函数日志。部署侧的前置防线见 `docs/tech-buddy-plan.md` §5.1。

### 5.3 用户登录与账户绑定（v1）

同步数据按账户隔离的前提是「先登录」：云端身份只取 `cloud.getWXContext().OPENID`，客户端不传也不信 openid。登录并不改变这个信任模型，只是把「当前微信身份」显式登记为账户，并据此放行用户态读写。

**云端契约**：`admin` 云函数新增三个公开 action（加入 `PUBLIC_ACTIONS` 与 `BOOTSTRAP_SKIP_ACTIONS`）：

| action | 入参 | 出参 | 说明 |
| --- | --- | --- | --- |
| `login` | `{ code, nickname?, nicknameConsent? }` | `AuthUser` | 微信授权登录。`code` 来自 `Taro.login()`，仅用于确认授权时序；身份仍取云上下文 openid。`nickname` 来自 `input type="nickname"`（用户点「使用微信昵称」并在微信官方确认弹窗同意后填入，可手动修改），仅作展示资料并云端归一化（去首尾空白、按 Unicode 码点截断至 20 字），不参与鉴权。`nicknameConsent` 表示该次登录用户是否同意提供昵称，仅 `true` 放行跨设备同步；手机号登录路径恒为 `true`（手机号本身即强身份标识）。openid 缺失或 code 为空返回明确错误 |
| `sendPhoneCode` | `{ phone }` | `{ expiresIn, resendIn, devCode? }` | 手机号验证码下发。手机号须为大陆 11 位；60s 重发间隔、5 分钟有效、单日 5 次；验证码以 SHA-256 哈希落库，不明文存储 |
| `loginByPhone` | `{ phone, code }` | `AuthUser` | 验证码登录。校验通过后把手机号绑定到当前 openid，号码已绑其它账户时拒绝，避免跨账户串数据；该路径视为已具备同步资格 |

`AuthUser` 出参：`{ openid, phone, phoneBound, loginMethods, nickname, avatar, nicknameConsent, lastLoginAt }`。`phone` 为脱敏串（`138****8000`），不向客户端暴露完整号码。`nickname` 为微信昵称，未同意时为空串；登录成功后端上把昵称镜像到 `useUserStore.profile`，「我的」页据此展示微信昵称。

**昵称确认交互（用户主动同意/跳过）**：`getUserProfile` 已被微信回收（仅返回匿名占位「微信用户」，不再弹授权框），因此不再调用。点击「微信授权登录」直接进入确认步骤，页面放 `input type="nickname"`：用户点输入框 → 微信拉起官方「使用微信昵称」入口 → 用户在微信确认弹窗点同意后真昵称回填，可手动修改；点「同意并登录」时以 `nicknameConsent: true` 调 `login`。用户不想提供昵称则点「跳过，仅本机使用」，以 `nicknameConsent: false` 调 `login`，用默认昵称「面试备考者」展示，登录成功但不执行首次 `syncNow()`，后续同步也被客户端与云端双重拦截。昵称/头像由微信控制弹窗，开发者不能自定义其文案。

**账户写入幂等**：`users` / `phone_codes` / `phone_bindings` 统一用 `doc(_id).set()` 的 upsert 语义写入，不再回退到 `collection.add({ data: { _id } })`。后者在文档已存在时会抛 `-502001 DuplicateWrite`（端上表现为登录页红色错误框），是首次登录偶发失败的根源。`doc().set()` 的 data 不携带 `_id`，由 `doc(id)` 指定主键。

**云端集合**：

| 集合 | 文档 `_id` | 内容 |
| --- | --- | --- |
| `users` | openid | 账户记录：`openid`、`phone`、`loginMethods`（`wechat` / `phone`）、`nickname`、`nicknameConsent`、`createdAt`、`lastLoginAt` 等。存在即代表已登录；`nicknameConsent` 为 `false` 时该账户仅本机使用，云端同步读写均拒绝 |
| `phone_codes` | 手机号 | 验证码哈希、过期时间、发送次数、校验尝试次数；校验成功或过期后失效 |
| `phone_bindings` | 手机号 | `{ openid, boundAt }`，保证一个手机号只绑定一个账户 |
| `user_knowledge_state` | openid | 见 §5.2；`saveUserState` 现在额外要求 `users` 中存在该 openid，未登录直接拒绝 |

**短信下发**：优先读环境变量 `SMS_WEBHOOK_URL`，以 `POST { phone, code, scene }` 交给任意短信网关；未配置且处于开发态（`NODE_ENV !== 'production'` 或 `ADMIN_DEV_BYPASS=1` 或 `SMS_DEV_MODE=1`）时只在云函数日志打印验证码并在出参返回 `devCode` 供本机联调；生产态既无网关又非开发模式则直接报错，杜绝「点了没收到」的静默失败。

**客户端存储与状态**：`app:auth-state`（`{ schemaVersion, user: AuthUser }`）为登录态唯一持久化键，坏数据归一化后回退未登录。登录成功后同步镜像到 `useUserStore.openid`，使阅读记录的 `ownerKey` 从 `local` 切换为 openid；登出只清登录态，不清 `app:knowledge-state` 与 `app:sync-meta`。

**退出登录的昵称/头像处理（不可回退约束）**：微信登录会把昵称/头像**镜像写入** `user:profile`（供「我的」页展示），因此退出登录必须**撤回这份镜像**，否则微信昵称在退出后残留显示。实现约定（`src/store/user.ts`）：

- 登录写入走 `applyAccountProfile`：昵称/头像入资料并打来源标记（`nicknameFromAccount` / `avatarFromAccount`）；
- 退出登录调 `revokeAccountProfile`：**只回退带来源标记的字段**到默认值（昵称 → `面试备考者`，头像 → 默认头像），用户手动编辑过的字段（无标记）原样保留，避免退出抹掉个人资料；
- 用户手动编辑昵称/头像时清除对应镜像标记：此后退出登录不再回退该字段；
- 「我的」页未登录分支显示 `profile.nickname || '面试备考者'`，与撤回逻辑配合实现「退出后昵称恢复默认值」。

这一约定保证：退出后不残留微信昵称/头像，同时不误伤用户手动设置的资料。

**未登录与未授权昵称行为**：本地读写、收藏与阅读进度照常工作并持续标脏；自动同步与「立即同步」不发起云端请求，界面提示「登录后开启跨设备同步」并提供登录入口。已登录但 `nicknameConsent === false`（微信登录时跳过昵称）时同样不发起云端请求，提示「请授权昵称后再同步」并给出补授权入口；云端 `getUserState` / `saveUserState` 也以该字段为守卫，防止绕过客户端。手机号登录用户与该字段无关，放行同步。微信登录同意昵称后立即执行一次 `syncNow()`：上传本机完整快照 → 云端按 §5.2 规则合并 → 用合并态覆盖本机，完成本机数据与账户的绑定；同步失败不阻断登录，数据留在本地暂存区由后续触发继续上传。授权失败、验证码错误/过期、请求频繁、网络异常均在登录页就地展示中文提示。

---

## 6. 云端存储

云端分两层：**骨架**与**正文**。骨架保存目录结构与条目元信息，正文按方向分片单独保存；**读取按条目精确返回**，不再整片返回。

**骨架只保存元信息**：条目在骨架里只有 `id / categoryId / title / summary / tags / order / minutes / updatedAt / source / sourceHash / directionId / sectionId / sectionTitle / timeBudget / referenceCategoryId`。**正文 `answer`、通用内容块 `blocks` 与构建期产物 `diagrams` / `highlightedBlocks` 一律不写入骨架**，只存于 `knowledge_entries` 分片。原因是骨架是 `getCatalog` 的单一返回体：实测构建期 `highlight.json` 达 2MB，灌进骨架会让 `getCatalog` 响应体超过云函数 **1MB 返回上限**（端上表现为 `errCode -501000 EXCEED_MAX_RESPONSE_SIZE`，只能回退本地目录）。瘦身后骨架约 49KB，余量充足。产物在落库前由 `splitAnswersByDirection` 校验形状与体积（非法 svg 地址、重复 index、超限产物直接丢弃，端上按源码降级展示）。

**正文分片按方向存储、按条目读取（不可回退约束）**：`knowledge_entries` 的一个文档保存一个方向的全部条目正文，但该文档**不作为云函数返回体**。`getEntries`（整片返回）曾导致真机详情页正文区恒定失败：内容增长后 backend 分片达 1.74MB、scenario 1.08MB，均超过 `callFunction` 返回体 1MB 上限，真机基础库直接 reject，而开发者工具对大返回体更宽松，故模拟器正常、真机失败。修复后端上统一走 `getEntry`（入参 `directionId + entryId`），云函数只从分片中取单条返回（当前最大单条约 81KB），返回体积与方向内容总量解耦。**禁止改回按整方向返回正文**：内容只会继续增长，整片返回必然再次触发 `-501000`。分片文档本身可达数 MB，数据库文档上限（16MB）不是瓶颈，瓶颈只在 `callFunction` 返回体。

集合 `knowledge_catalog` 只有一个文档，保存骨架：

```json
{
  "_id": "main",
  "meta": { "title": "…", "description": "…", "updatedAt": "2026-11-25", "schemaVersion": "1.0.0" },
  "categories": [],
  "entries": [],
  "directions": [],
  "sections": [],
  "publishedAt": 1764000000000
}
```

集合 `knowledge_entries` 按方向保存正文分片，文档 `_id` 即方向 ID：

```json
{
  "_id": "ai",
  "directionId": "ai",
  "entries": {
    "13f4861e1b8b69": {
      "answer": "**答案：** …\n追问正文…",
      "blocks": [
        { "id": "body-3-a1b2", "type": "body", "sourceLine": 3, "body": "**答案：** …", "codeStartIndex": 0, "diagramStartIndex": 0 },
        { "id": "followup-9-c3d4", "type": "followup", "sourceLine": 9, "meta": { "title": "为什么不是 0.5？" }, "body": "追问正文…", "codeStartIndex": 0, "diagramStartIndex": 0 }
      ],
      "diagrams": [],
      "highlightedBlocks": []
    }
  },
  "publishedAt": 1764000000000
}
```

动作契约：

| action | 权限 | 说明 |
| --- | --- | --- |
| `getCatalog` | 公开 | 读取骨架（不含 `_id`），条目 `answer` 为空串 |
| `getEntry` | 公开 | **端上正文读取的唯一入口**：入参 `directionId + entryId`，只返回该条正文载荷；未发布/未找到时 `entry: null` |
| `getEntries` | 公开 | 按 `directionId` 读取整片正文；**仅供管理/诊断**，端上禁止使用（超 1MB 会在真机失败） |
| `replaceCatalog` | 管理员 | 校验后整包覆盖骨架，并把包内正文按方向写入分片 |
| `replaceDirection` | 管理员 | 只替换指定方向的分类、章节、条目与正文分片，其余方向原样保留 |
| `clearCatalog` | 管理员 | 一键清空：删除骨架与全部方向分片；必须带 `confirm: true`，无论成败写 `admin_audit` 审计 |

- `replaceCatalog` 兼容旧版整包入参：条目中的正文会被剥离并写入对应方向分片。
- `replaceDirection` 是「单独更新某个方向」的入口：控制台按方向分别导出的数据包可直接发布，无需先合并成整包。
- **集合自动创建**：云函数写入前会 `ensureCollections` 自动补建缺失集合（`createCollection` 幂等，已存在视为成功），首次部署无需在控制台手动建表；读路径（`getCatalog` / `getEntries`）对集合缺失做了兜底，返回 `null` / 空映射而非 -502005 报错。
- 云数据库不构成权威 schema 的唯一来源；端上 `services/knowledge.ts` 的 `normalizeCatalog` 是运行时闸门。

### 6.0 四方向与章节（v2 主层级）

主分类来自管理员上传时选定的四方向：`frontend / backend / ai / scenario`，不是参考站写死的 25 类。章节由源文档标题自动解析，如 `第一部分：Java基础（40-50分钟）`，保留 `timeBudget`。条目同时携带 `directionId / sectionId / sectionTitle`；参考站 25 类仅写入可选 `referenceCategoryId` 作对齐标签。

目录结构同时保留旧版 `categories / entries.categoryId` 以兼容现有云函数：构建数据集时 `categoryId` 取 `sectionId`（或参考分类 ID），新字段随条目透传。桌面数据集的 `catalog` 作为 `src/mock/knowledge-catalog.json` 本地种子的来源，为控制主包体积裁掉了 UI 不消费的字段：「答案：…」式自动摘要、`ref:` 对齐标签、`referenceCategoryId` 与条目上重复的 `timeBudget`（章节对象仍保留）；`answer / title / directionId / sectionId / sourceHash` 等原文与回溯字段逐字保留。

### 6.1 本地种子瘦身（主包体积）

本地种子是小程序主包的静态依赖，仅在云端目录不可用时作为离线兜底。完整种子（299 条、含全部图表与代码高亮产物）约 1261KB，会把主包 `common.js` 撑到 1613KB，逼近小程序主包 2MB 上限。正文与构建期产物已随目录按方向发布到云端，种子无需携带全量内容。

`npm run dataset:slim-seed`（加 `--write` 才写回）按以下口径瘦身：

1. 保留全部章节（`sections`）与分类（`categories`），保证四方向与章节层级结构完整；
2. 每个章节只保留 2 条代表性条目（正文最短者），保证列表、详情与上下篇导航链路可走通；
3. 剔除 `diagrams` 与 `highlightedBlocks`：这两类构建期产物体积占比最高（约 66KB + 409KB），且端上缺失时按源码降级展示，不影响可读性；
4. 保留条目的 `answer / blocks / sourceHash / sectionTitle / directionId / sectionId` 等回溯字段：通用内容块属于原文语义分区，不是构建期产物，必须随种子保留，否则离线兜底会丢失追问。

瘦身后种子约 166KB，主包 `common.js` 降至约 270KB，主包总体积约 1418KB（上限 2048KB）。`npm run dataset:seed` 只更新种子内已有条目的图表与高亮产物，不会误删未参与本次构建的条目产物。

契约测试不依赖种子携带构建期产物：图表与高亮能力改用固定 fixture 验证渲染器本身，种子只校验结构完整性（章节齐全、每章节有条目、四方向都有内容、体积在预算内）。

正文与骨架分离存储的原因：正文总量远大于骨架，合并进单个文档会超出云函数 1MB 返回上限。按方向分片后每个分片独立可发布，「只更新某个方向」也不再需要整包合并。端上 `getCatalog` 只取骨架，详情页进入时按 `directionId + entryId` 调 `getEntry` 懒加载**单条**正文，结果按条目缓存（`loadEntryAnswer`），列表跳转前用同一份缓存预取当前条（`prefetchEntryAnswer`），目录刷新时清缓存（`clearAnswersCache`）。按条返回保证响应体恒定小（当前最大单条约 81KB），不随方向内容量增长——这是真机可读取正文的前提。本地种子是结构完整的最小样本（整包形态、含正文），`normalizeCatalog` 对两种形态都接受。控制台构建的单包数据集也只包含 `manifest + catalog`，旧版数据集中的 `packages` 字段在导入时被忽略。

稳定发布链路在解析与打包之间增加 `npm run dataset:diagrams`：扫描 `answer` 中的 mermaid 围栏，生成 `scripts/_gen/diagrams.json`（按条目 ID 索引），由 `build-dataset.mjs` 合并为 `entries[].diagrams`；代码高亮由 `npm run dataset:highlight`（`render-highlight.mjs`）生成 `scripts/_gen/highlight.json`，合并为 `entries[].highlightedBlocks`。控制台解析成功后会自动串联完整链路：`render-mermaid → render-highlight → build-dataset`（`tools/console/server.mjs`），任何一步缺失都会导致数据包丢图表或丢高亮、端上代码块退回源码展示。两个渲染脚本对产物文件做**合并写入**而非整体覆盖：解析只处理勾选文件（可能是单一方向），整体覆盖会清掉其它方向此前生成的产物。本地种子可用 `npm run dataset:seed` 单独刷新。渲染器只支持 §4 声明的 flowchart 子集，无法解析的片段不生成产物，端上直接显示源码；产物带 `rendererVersion`，版本不匹配时同样降级，因此旧目录与新端上版本可以安全共存。

控制台按方向分别导出多个数据集包时，各包的分类 `order` 与条目 `order` 独立编号、条目 ID 存在重叠。**推荐做法是直接导入发布**：管理台「批量导入数据包」支持一次选择多个文件（`chooseMessageFile` 的 `count` 上限 100），逐个文件独立解析后按方向发布——单方向包走 `replaceDirection` 增量更新（其它方向的线上内容保持不变），四方向齐全的整包走 `replaceCatalog` 整包发布。导入单方向包时，该方向的分类、章节与条目整体替换，不会影响其它方向。

批量导入的容错与覆盖语义：

- 每个文件独立解析与发布，单个文件损坏（JSON 非法、字段缺失）不影响其它文件，失败原因汇总展示；
- 同一方向出现多个文件时，**后选者覆盖先选者**（与逐个导入的语义一致）；
- 发布成功后刷新目录缓存，统计与列表立即反映线上内容；
- 开发者工具模拟器弹出的系统文件对话框**只能单选**（微信工具的已知限制，`count` 参数不生效）：导入单个文件成功后弹窗询问是否继续导入下一个，形成连续导入；真机一次多选时不打扰，导入完即结束。

`npm run dataset:merge` 保留为可选的离线整包工具（用于备份、比对或一次性全量发布）：

- **全量合并**：`npm run dataset:merge -- <输出文件> <目录> [目录...]`。按分类 ID / 条目 ID 去重（同一 ID 以 `manifest.generatedAt` 较新的包为准，缺失时退回文件修改时间）、按方向重排分类与章节 `order`、重排条目 `order` 为分类内连续序号、回填四方向的 `entryCount / sectionCount`，并裁掉 §6.0 上述端上不消费的字段（含大纲标记 `hasOutline`）。
- **按方向增量更新**：`MERGE_DIRECTIONS=ai npm run dataset:merge -- --base <现有整包.json> <输出文件> <新包目录>`。以现有整包为底，只把新包中指定方向（或新包实际涉及的方向）的分类、章节与条目整体替换，其余方向原样保留。分类与章节一一对应（`categoryId` 取 `sectionId`），因此条目按所属分类判定归属，避免出现悬空分类引用。

两种模式都会先过一遍与端上 `normalizeCatalog`、云函数 `validateCatalog` 等价的校验再落盘，并报告体积与云函数 1MB 返回上限的余量。合并后的整包可由管理台「导入数据集文件」直接发布；`packages` 字段在导入时忽略。

---

## 7. 用户反馈（feedback 集合 + 本机镜像）

用户反馈同时存两份：云端 `feedback` 集合为权威数据源，本机镜像（`app:feedback`）用于离线兜底与历史展示。

### 7.1 字段

| 字段 | 类型 | 约束 |
| --- | --- | --- |
| `id` | string | 云端 `_id`；本机兜底记录为本地生成（`fb-local-<ts>-<n>`） |
| `category` | `'content' \| 'feature' \| 'ui' \| 'other'` | 问题分类，与端上 `FEEDBACK_CATEGORIES` 一致 |
| `description` | string | 10–500 字，云函数与端上同口径校验 |
| `contact` | string | 选填，≤60 字；**仅管理员端可见** |
| `status` | `'pending' \| 'processing' \| 'resolved'` | 提交默认 `pending`，仅管理员可改 |
| `note` | string | 处理记录，≤200 字，管理员标记状态时写入，用户端可见 |
| `createdAt` / `updatedAt` | number | Unix 毫秒；`updatedAt` 在管理员处理时刷新 |
| `openid` | string | 仅云端存储；自查按它隔离，客户端不可见他人记录 |
| `entryId` | string | 可选；题目反馈关联的知识点 ID，≤128 字 |
| `entryTitle` | string | 可选；提交时的题目标题快照，≤200 字，避免后续改名丢失上下文 |
| `images` | string[] | 可选；截图 fileID 列表，最多 3 张，必须是 `cloud://` 开头的微信云存储地址 |

### 7.2 存储与同步

- **云端**：`feedback` 集合逐条存储，云函数首次写入自动建集合（幂等）。
- **本机镜像**：提交成功（或云端失败兜底）后立即写入 `app:feedback`，最多 50 条、按 `createdAt` 倒序；记录带 `source: 'cloud' | 'local'` 标记。**镜像格式必须是数组**：`writeMirror` 写数组，`readMirror` 同时兼容数组与早期按 id 索引的对象格式。两者格式不一致会让 `loadFeedback()` 恒为空、提交后历史不显示，属于不可回退约束（由 `tests/feedback-history.test.mjs` 运行时守卫）。
- **同步**：帮助页每次进入与「同步状态」触发 `getMyFeedback`，按 `id` 合并——云端状态与处理记录覆盖本机，本机独有（离线暂存）记录保留。从题目反馈弹窗提交后跳转帮助页同样依赖进入时的自动同步。
- **截图**：端上先经 `Taro.chooseMedia` 选图并压缩，再用 `Taro.cloud.uploadFile` 上传到云存储 `feedback/` 路径，拿到 fileID 后随反馈记录一起提交；云函数只存 fileID，不存图片二进制。单张上限 10MB，上传失败只影响截图，文本反馈仍可提交。
- **展示**：管理端与用户自查历史通过 `Taro.cloud.getTempFileURL` 把 fileID 批量换成临时 URL；解析失败显示占位块，不阻断列表。云存储默认「所有用户可读、仅创建者可写」，反馈记录的读取仍需云函数管理员鉴权。

### 7.3 权限与隐私

- 公开白名单仅 `submitFeedback`（提交）与 `getMyFeedback`（自查本人记录，无 openid 时返回空）。
- `getFeedback`（管理端列表，含联系方式）与 `updateFeedbackStatus`（状态标记 + 处理记录）不在白名单，云函数侧以 `ADMIN_OPENID` 二次鉴权，前端 `AdminGate` 仅做体验层拦截。
- 联系方式用途在提交页明示：仅用于处理反馈时联系，不展示给其他用户；管理端入口二次鉴权 + 会话级校验。

### 7.4 开发者获知渠道

- **主渠道（应用内）**：提交成功即写入云端 `feedback` 集合；开发者进入小程序「我的 → 管理台」，「反馈管理」入口以角标显示待处理条数（进入与前后台切换时刷新），页内每 30 秒静默轮询新提交；点入后查看题目关联、描述、截图与联系方式，标记状态并填写处理记录。用户回到「帮助与反馈 → 反馈历史」（进入即自动同步云端）即可读到处理结果。
- **备用渠道（云开发控制台）**：可直接在微信开发者工具云开发控制台查询 `feedback` 集合与 `feedback/` 存储目录；落库后输出的可检索结构化日志 `[FEEDBACK][NEW]`（只含 id / 分类 / 题目 ID / openid 后四位 / 时间）可从日志检索定位每一次新提交，适合排查推送未配置或管理端不可用的情况。
- **推送渠道（群机器人）**：`submitFeedback` 落库成功后由 `actions/webhook.js` 推送到开发者群机器人（企业微信 / 飞书），只需配置一个地址即可即时感知，详见 §7.5.5；与邮件互相独立。
- **推送渠道（QQ 邮箱）**：`submitFeedback` 落库成功后由 `actions/notify.js` 发送邮件到开发者配置的地址，详见 §7.5；管理台仍是查看截图、联系方式与处理状态的权威入口。
- **微信官方渠道**：小程序管理后台提供「功能 → 客服消息」，可在页面放置客服按钮（`open-type="contact"`）让用户发消息，开发者在公众平台网页客服工具或「客服小助手」小程序接收；企业主体还可绑定同主体的微信客服。官方渠道的消息会混入客服队列，但**没有题目 ID/标题关联、状态流转与截图归档能力**，因此题目级反馈仍以应用内通道为准，官方客服只作为补充人工沟通渠道。

### 7.5 邮件推送与推送策略

推送由云函数 `admin` 的 `actions/notify.js` 实现，**不引入第二个后端入口**。所有配置通过 `admin` 云函数环境变量设置，敏感项不进代码库、不进前端、不进日志。

#### 7.5.1 收件地址与邮件格式

| 环境变量 | 示例 | 说明 |
| --- | --- | --- |
| `FEEDBACK_MAIL_ENABLED` | `1` | 总开关；非 `1` 时完全跳过发送，不影响提交 |
| `FEEDBACK_SMTP_HOST` | `smtp.qq.com` | QQ 邮箱 SMTP 服务器 |
| `FEEDBACK_SMTP_PORT` | `465` | `465` → SSL；`587` → STARTTLS |
| `FEEDBACK_SMTP_SECURE` | `1` | 与端口配对；`465` 用 `1`，`587` 用 `0` |
| `FEEDBACK_SMTP_USER` | `<QQ 邮箱>` | 登录账号 |
| `FEEDBACK_SMTP_PASS` | `<授权码>` | QQ 邮箱 SMTP 授权码，非登录密码 |
| `FEEDBACK_MAIL_FROM` | `<QQ 邮箱>` | 须与 `SMTP_USER` 一致或其别名 |
| `FEEDBACK_MAIL_TO` | `a@x.com,b@y.com` | 收件人，逗号分隔，支持多人 |
| `FEEDBACK_MAIL_SHOW_CONTACT` | `1` | `1` 时联系方式进正文；`0` 时只提示「有/无」 |

- **Subject**：单条为 `[tech-buddy] 新反馈 · <分类> · <题目标题>`；汇总为 `[tech-buddy] 反馈汇总 · N 条 · <题目标题>`，便于收件箱检索。
- **正文**：`multipart/alternative` 同时给纯文本与 HTML；固定含反馈 ID、分类、题目快照、描述、联系方式（按开关）、截图表述（只写张数，不附二进制与 fileID）、北京时间与「我的 → 管理台 → 反馈管理」处理入口。用户描述一律 HTML 转义。
- **触发条件**：仅在 `submitFeedback` 成功写入 `feedback` 集合后；状态更新、管理端操作、自查读取均不触发。邮件失败不回滚、不重试阻塞主流程。

#### 7.5.2 免打扰时段

- **配置**：`FEEDBACK_QUIET_HOURS=22:00-08:00`，`HH:mm-HH:mm`，按**北京时间（UTC+8）**；空值或起止相同视为不启用。云函数环境可能是 UTC，代码用 `Date.now() + 8h` 后取 UTC 值换算，不依赖进程时区。
- **跨天**：`start > end` 表示跨天，拆成 `[start,24h) ∪ [0,end)`；`start < end` 为当天区间。
- **时段内策略**：不丢弃、不即时发。反馈正常落库、管理台立即可见；同时写入 `feedback_notify_queue` 置 `pending`，由定时器在窗口结束后发一封汇总邮件（Subject 标注条数），成功后写 `sentAt` 幂等防重。定时器未生效时最坏退化为「次日进管理台查看」，数据不丢。

#### 7.5.3 同题节流

- **同一主题判定**：题目反馈以 `entryId` 为 `topicKey`（`entry:<id>`）；普通反馈以 `category + openid` 为 `topicKey`（`general:<category>:<openid>`）。不做描述文本相似度判定。
- **时间窗口**：`FEEDBACK_THROTTLE_MINUTES` 默认 30 分钟，自该 `topicKey` 第一条反馈起算，采用**固定窗口**；`FEEDBACK_THROTTLE_MAX_MERGE` 默认 20，限制单封汇总的摘要条数。
- **超限处理**：窗口内第一条即时发单条；后续同题只累加计数与摘要，不另发邮件；窗口结束后发一封汇总（`N 条 · 最多 3 条摘要 + 总数`），超过合并上限的仅保留计数与前 3 条摘要，其余提示到管理台查看。**所有反馈始终独立落库，节流只影响邮件**。
- **策略叠加**：免打扰优先于节流——时段内一律入队；队列按 `topicKey` 分组，flush 时同一 `topicKey` 只发一封，不重复投递。
- **失败处理**：发送失败保留 `pending` 等待下次 flush 重试，连续 3 次标记 `failed` 并告警，防止无限重试。

#### 7.5.4 定时触发器

`cloudfunctions/admin/config.json` 配置一个 timer（微信云开发仅支持一个触发器，汇总任务合入其中）：

```json
{ "triggers": [{ "name": "feedbackMailFlush", "type": "timer", "config": "0 */15 * * * * *" }] }
```

入口通过 `event.Type === 'Timer'` 识别，在鉴权与 action 路由之前转发给 `notify.flush`。触发事件形如 `{ Type: 'Timer', TriggerName, Time, Message }`。新增依赖 `nodemailer` 于 `cloudfunctions/admin/package.json`。

#### 7.5.5 群机器人即时通知

邮件通道需要 5 个 SMTP 变量且默认关闭，未配置时开发者完全无感。为此增加独立的群机器人通道，由 `actions/webhook.js` 实现，使用 Node 内置 `https`/`http` 发请求，**不新增依赖、不经过定时器**。

| 环境变量 | 示例 | 说明 |
| --- | --- | --- |
| `FEEDBACK_WEBHOOK_URL` | `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...` | 群机器人地址；留空即静默跳过，不影响提交 |
| `FEEDBACK_WEBHOOK_TYPE` | `wecom` / `feishu` | 消息体格式，默认 `wecom`；飞书用 `feishu` |

- **消息内容**：分类、题目标题快照、描述前 200 字、北京时间与管理台入口提示；**不含联系方式、截图 fileID 与完整正文**，避免敏感信息扩散到群聊。
- **触发时机**：仅在 `submitFeedback` 成功落库后；状态更新与自查不触发。与邮件通道并行，任一失败只告警、不阻断提交，也不影响另一通道。
- **配置方式**：与邮件变量一同在微信开发者工具中右键 `cloudfunctions/admin` →「上传并部署」前设置；改环境变量后需重新部署云函数。未配置任何推送时，仍可通过管理台角标、轮询与云开发控制台日志感知新反馈。

---

## 8. 派生视图（不持久化）

| 名称 | 计算方式 | 消费方 |
| --- | --- | --- |
| `categoryStats` | 按 `categoryId` 统计条目数，另含 `directionCounts / sectionCount` | 首页 / 我的页 |
| `recentEntries` | 按 `updatedAt` 倒序取前 N 条 | 首页「最近更新」 |
| `orderedEntries(categoryId)` | 按 `order` 升序 | 章节详情页 |
| `directionViews` | 按 `directions + sections` 汇总每方向的章节与条目 | 首页方向卡片 / 专题页方向筛选 |
| `sectionViews(directionId)` | 章节 + 所属方向 + 章节条目 | 专题页章节分组 |
| `searchEntries(keyword, categoryId, directionId)` | 标题 / 摘要 / 标签 / 章节名匹配（不区分大小写、子串匹配），可按方向与分类收窄；命中后按相关性排序 | 专题页 / 收藏页 / 桌面搜索 |

**搜索相关性与展示约定**：`searchEntries` 的命中集合由 `haystack.includes(key)` 决定——把标题、摘要、章节名、标签拼成一大串做**不区分大小写的子串匹配**（两边都 `toLowerCase()`），因此搜 `jdk` 会命中答案正文里提到「JDK 8+」的 HashMap 等条目，这是全文搜索的预期行为。但命中后必须按**相关性降序**展示（见 `src/utils/search-relevance.ts`），权重为**标题(100) > 标签(30) > 章节(20) > 摘要(10)**，且标题权重大于其它字段之和，保证「标题即关键词」的条目一定排在最前、仅在摘要里顺带提到的沉底。排序只改顺序、不改匹配集合，同分保持目录原顺序；空关键词原样返回（章节浏览/收藏页默认态不受影响）。专题页搜索框**仅在首页搜索入口透传 `focus=1` 且无关键词时自动聚焦**（`focus={autoFocus}`），用户可直接打字；直接点底部 tab 进入、带关键词跳转或通过方向/最近更新入口进入均不抢焦点弹键盘。
| `displaySummary / displayTags` | 隐藏「答案：…」自动摘要与 `ref:` 对齐标签 | 列表项 |
| `readingProgress` | 去重已读条目数，按方向统计 `read/total` | 首页进度轨道 / 详情页进度 / 我的页 |

---

## 9. 与旧模型的迁移

| 旧实体 | 去向 |
| --- | --- |
| `BankUnit` | 映射为 `Entry`（`title` / `stem` / `answer` 保留，题型字段丢弃） |
| `QuizItem` / `QuizOption` | 删除；其中的知识点表述人工并入 `Entry.answer` |
| `DailyQuiz` / `PracticeSession` / `AnswerRecord` | 删除；仅保留阅读历史 |
| `UserState.favorites` | 迁移为 `UserKnowledgeState.favorites`（仅条目） |
| `documents` / `questions` 集合 | 停用，内容人工导入 `knowledge_catalog` |

迁移不需要兼容旧版本：发现旧存储键 `app:user-state` 时直接忽略，按新模型重新初始化。
