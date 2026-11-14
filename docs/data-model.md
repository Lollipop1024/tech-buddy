# 数据模型定义（v1.0 · 唯一权威）

> 状态：已冻结，供存储访问层 / 业务逻辑层 / 功能对接层共同实现
> 最后更新：2026-11-12
> 依据：`docs/question-bank-fidelity-spec.md` §8（v2 定稿口径）、Pixso `21:949` v1.2 设计图板
> 原则：**单一事实源**。本文件定义实体、字段、约束与关联；`src/types/` 是其类型投影，
> 存储层、逻辑层、hooks 层一律从 `src/types/` 派生，任何一方不得私自增改字段。
> 变更流程：先改本文件 → 评估影响面 → 再改 `src/types/` 与各层，禁止边写页面边改结构。

---

## 0. 实体总览与分层

| 层 | 实体 | 数据集 | 生命周期 | 来源 |
|---|---|---|---|---|
| 交付层 | `BundleManifest` | Bundle | 只读、随包上传 | 独立解析器 |
| 分类层 | `Category`、`Topic` | Bundle | 只读、动态 | 文档大纲 + 映射表 |
| 内容层 | `BankUnit`、`ContentBlock`、`MediaAsset` | **A 保真题库** | 只读、不可变 | 独立解析器逐字解析 |
| 练习层 | `QuizItem`、`QuizOption`、`GenerationMeta` | **B 练习选择题** | 只读、不可变 | 题生成 Skill（形态 C） |
| 编排层 | `DailyQuiz`、`PracticeSession`、`AnswerRecord` | 派生 / 会话态 | 当日固定 / 临时 | 组卷逻辑 |
| 用户态 | `UserState`（`PracticeConfig`、`Favorite`、`PracticeRecordView`） | 本地持久化 | 可读写 | 小程序本地存储 |
| 派生视图 | `MasteryStat`、`HomeDashboard`、`BankOverview` | 计算得出 | 不持久化 | 业务逻辑层 |

**双数据集铁律**：A 是原文事实（阅读），B 是引用与新增（做题），通过 `unitId` 1:1 关联；
A 不带题型，B 不带富原文；LLM 不改写 A 的任何字符。

---

## 1. 交付层

### 1.1 `BundleManifest`

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `schemaVersion` | `string` | ✓ | — | 语义化版本 `^\d+\.\d+\.\d+$`，当前 `1.0.0` | 主版本不匹配时端上拒绝渲染 |
| `docId` | `string` | ✓ | ✓ | `^[A-Za-z0-9\u4e00-\u9fa5_-]{1,64}$` | 文档 slug，幂等键组成部分；**新导出约定优先用 ASCII 类型编码（CategoryKey：frontend/backend/ai/scenario）承载方向**，历史中文 docId（如 `1-前端`）仍被云端闸门 `db-helpers.cjs` 的 `DOC_ID_RE` 兼容接受，新旧数据集方案均可上传与展示 |
| `sourceFile` | `string` | ✓ | — | 非空 | 原文件名，溯源 |
| `sourceHash` | `string` | ✓ | — | SHA-256 hex(64) | 原文指纹，去重与保真基准 |
| `parserVersion` | `string` | ✓ | — | 非空 | 解析器版本，保证规则可复现 |
| `generatedAt` | `string` | ✓ | — | ISO 8601 | 生成时间 |
| `counts` | `BundleCounts` | ✓ | — | 各项 ≥ 0 整数 | `{ units, quiz, skipped, dropped, media, topics }` |
| `mediaBase` | `string` | ✓ | — | 相对路径，如 `media/` | 媒体根前缀 |
| `generator` | `GeneratorInfo` | — | — | — | LLM 元信息，便于复现 |
| `categories` | `Category[]` | ✓ | — | 长度 = 4，key 唯一 | 一级分类白名单 |
| `topics` | `Topic[]` | ✓ | — | id 唯一 | 二级分类，动态 |
| `media` | `MediaAsset[]` | ✓ | — | assetId 唯一 | 媒体清单 |
| `bank` | `BankUnit[]` | ✓ | — | unitId 唯一 | A 数据集 |
| `quiz` | `QuizItem[]` | ✓ | — | id 唯一、unitId 唯一 | B 数据集 |
| `skipped` | `SkippedUnit[]` | ✓ | — | 可为空数组 | LLM 判定不可出题的单元 |

**`BundleCounts`**：`{ units: number; quiz: number; skipped: number; dropped: number; media: number; topics: number }`，全部为非负整数，且 `counts.units === bank.length`、`counts.quiz === quiz.length`。

**`GeneratorInfo`**：`{ model: string; promptVersion: string; temperature: number; seed?: number }`，`temperature ∈ [0, 2]`。

**`SkippedUnit`**：`{ unitId: string; reason: string }`，`unitId` 必须存在于 `bank`，`reason` 非空。

---

## 2. 分类层

### 2.1 `Category`（一级，固定 4 类）

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `key` | `CategoryKey` | ✓ | ✓ | `'frontend' \| 'backend' \| 'ai' \| 'scenario'` | 固定枚举，不可扩展 |
| `name` | `string` | ✓ | — | `前端 / 后端 / AI / 场景题` | 展示名 |
| `order` | `number` | ✓ | — | 1–4 整数 | 展示顺序 |

### 2.2 `Topic`（二级，动态）

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `id` | `string` | ✓ | ✓ | `topic:<docId>:<part 归一化>` | 确定性 ID |
| `name` | `string` | ✓ | — | 非空，来自 `# 第N部分：XXX` | 如「Java基础」「并发编程」 |
| `categoryKey` | `CategoryKey` | ✓ | — | 必须命中 `categories[].key` | 由 `category-map.json` 映射，可人工覆盖 |
| `partOrder` | `number` | ✓ | — | ≥ 1 整数，docId 内唯一 | 原文「第N部分」序号 |
| `docId` | `string` | ✓ | — | 必须等于 `manifest.docId` | 归属文档 |

---

## 3. 内容层（A 保真题库）

### 3.1 `BankUnit`

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `unitId` | `string` | ✓ | ✓ | `hash(docId + topicId + partOrder + order)` 16 位 hex | 确定性、端到端幂等 |
| `docId` | `string` | ✓ | — | = `manifest.docId` | 归属文档 |
| `topicId` | `string` | ✓ | — | 必须命中 `topics[].id` | 二级分类外键 |
| `categoryKey` | `CategoryKey` | ✓ | — | 由 `topicId` 推导，冗余便于筛选 | 一级分类外键 |
| `order` | `number` | ✓ | — | ≥ 1 整数，docId 内唯一 | 原文顺序 |
| `group` | `string \| null` | ✓ | — | 父编号标题或 `null` | 子编号题归入父分组；父编号本身仍是独立题目 |
| `title` | `string` | ✓ | — | 非空 | 题干原文（逐字） |
| `stem` | `string` | ✓ | — | 非空 | 题干正文（逐字 Markdown） |
| `answer` | `string` | ✓ | — | 可为空串 | 答案原文（逐字，多行） |
| `analysis` | `string` | ✓ | — | 可为空串 | 解析原文（逐字，与答案分离） |
| `blocks` | `ContentBlock[]` | ✓ | — | 长度 ≥ 0，`order` 严格递增 | 富内容块，按需渲染 |
| `tags` | `string[]` | ✓ | — | 元素非空 | 解析器推断标签 |
| `difficulty` | `Difficulty` | ✓ | — | `'easy' \| 'medium' \| 'hard'` | 难度 |
| `sourceHash` | `string` | ✓ | — | SHA-256 hex(64) | 该单元原文指纹，保真校验基准 |
| `sourceRange` | `SourceRange` | ✓ | — | `startLine ≥ 1`, `endLine ≥ startLine` | 原文行号定位 |

**`SourceRange`**：`{ startLine: number; endLine: number }`。

### 3.2 `ContentBlock`（判别联合，按 `kind` 区分）

**公共字段**

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `blockId` | `string` | ✓ | ✓（Bundle 内） | 非空 | 块 ID |
| `kind` | `BlockKind` | ✓ | — | 见下表 | 决定端上组件 |
| `order` | `number` | ✓ | — | ≥ 0 整数 | 块顺序 |
| `raw` | `string` | ✓ | — | 逐字原文，不可改写 | **保真核心** |
| `hash` | `string` | ✓ | — | SHA-256 hex(64) | 原文切片指纹 |

**`BlockKind` 与专有字段**

| `kind` | 专有字段 | 类型 / 约束 | 端上呈现 |
|---|---|---|---|
| `text` | `text`、`listLevel?`、`quote?` | `string`；`listLevel ≥ 0`；`quote: boolean` | 段落 / 列表 / 引用 |
| `code` | `lang`、`code`、`fence`、`lineCount` | `lang: string \| null`；`code` 逐字含缩进空行；`fence: '\`\`\`' \| '~~~'`；`lineCount ≥ 1` | 高亮 + `scroll-x` 不折行 + 复制 |
| `table` | `rows`、`align`、`hasHeader` | `rows: string[][]`（各行列数一致且 ≥ 1）；`align: ('left'\|'center'\|'right'\|null)[]` 长度 = 列数 | 受控表格，可横滚 |
| `image` | `assetId`、`alt`、`width`、`height`、`mime`、`variants`、`caption?` | `assetId` 必须命中 `media[].assetId`；`width/height ≥ 1` 整数像素 | `widthFix` 等比 + 预览原图 |
| `chart` | `syntax`、`source`、`assetId`、`width`、`height`、`caption?` | `syntax: 'mermaid'\|'plantuml'\|'svg'\|'other'`；`source` 逐字；`assetId` 必须命中 `media[]` | 高清图等比缩放，源码可折叠 |
| `math` / `footnote` / `unknown` | — | 仅 `raw` | 纯文本 + 角标告警，不丢内容 |

### 3.3 `MediaAsset`

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `assetId` | `string` | ✓ | ✓ | `sha1(原始二进制)` 40 位 hex | 去重键 |
| `path` | `string` | ✓ | — | 相对 `mediaBase`，非空 | 文件路径 |
| `mime` | `string` | ✓ | — | `image/png\|jpeg\|webp\|svg+xml` | 格式 |
| `width` / `height` | `number` | ✓ | — | ≥ 1 整数（原始像素） | 等比缩放依据 |
| `bytes` | `number` | ✓ | — | ≥ 1 整数 | 原始大小 |
| `variants` | `Record<'2x'\|'3x', MediaVariant>` | — | — | 宽高 ≥ 原图 | 高倍图，保证清晰度 |
| `sourceUrl` | `string` | — | — | 仅审计，**端上禁止使用** | 原始外链 |

**`MediaVariant`**：`{ path: string; width: number; height: number }`。

---

## 4. 练习层（B 练习选择题）

### 4.1 `QuizItem`

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `id` | `string` | ✓ | ✓ | = `unitId` | 与 A 1:1 关联，端到端幂等 |
| `unitId` | `string` | ✓ | ✓ | 必须命中 `bank[].unitId` | 外键，指向原文 |
| `topicId` | `string` | ✓ | — | 与 `bank` 同名单元一致 | 冗余便于筛选 |
| `categoryKey` | `CategoryKey` | ✓ | — | 与 `bank` 同名单元一致 | 冗余便于筛选 |
| `kind` | `QuizKind` | ✓ | — | `'single' \| 'multiple' \| 'judge'` | 题型 |
| `stem` | `string` | ✓ | — | 非空 | 题干（可含行内代码） |
| `options` | `QuizOption[]` | ✓ | — | 长度 ≥ 2；`key` 连续不重复 | 选项 |
| `answerKeys` | `string[]` | ✓ | — | 见 §7.2 校验规则 | 判分唯一依据 |
| `analysis` | `string` | — | — | 可为空 | 判分后展示的解析摘要 |
| `difficulty` | `Difficulty` | ✓ | — | 与 `bank` 一致 | 难度 |
| `tags` | `string[]` | ✓ | — | 元素非空 | 标签 |
| `generation` | `GenerationMeta` | ✓ | — | 见 §4.3 | 生成追溯 |

> v2 口径：`status` 不承载审核语义；不存在 `draft/published` 闸门，结构化文件仅前端读取渲染。

### 4.2 `QuizOption`

| 字段 | 类型 | 必填 | 唯一 | 取值 / 约束 | 说明 |
|---|---|---|---|---|---|
| `key` | `string` | ✓ | ✓（题内） | `A`–`Z`，连续、按序 | 选项键 |
| `text` | `string` | ✓ | — | 非空 | 选项文本 |
| `origin` | `OptionOrigin` | ✓ | — | `'source' \| 'llm'` | 单选/多选：正确项必须 `source`、干扰项 `llm`；**判断题例外**：两选项均为「正确/错误」规范化标签，允许 `llm`，见 §4.4 |
| `sourceRef` | `string \| null` | ✓ | — | 单选/多选：`origin='source'` 时非 null；判断题：正确项非 null | 指向 `bank.answer`/`analysis` 的块 ID 或子串偏移 |

### 4.4 判断题的保真例外（`kind='judge'`，2026-11-12 修订）

判断题由开放式简答降级生成（§8.4 判定链），其选项固定为「正确 / 错误」两个规范化标签，
**不可能成为原文的逐字子串**，若沿用单选/多选的 `origin='source'` + 子串规则，会导致合法判断题全部被拒。

因此对 `judge` 单独约定：

| 项 | 规则 |
|---|---|
| 选项 | 恰 2 个，`text` 为「正确」「错误」规范化标签，`origin` 允许 `llm` |
| 正确项 | `answerKeys.length === 1`；其 `sourceRef` 非 null，指向 `bank.answer`/`analysis` 中支撑判定的原文片段 |
| 题干 | 为可判真伪的单一命题，与原文结论一致（或明确取反） |
| 分析 | `analysis` 必须包含原文结论文本，保真性由「原文结论 + `sourceRef`」共同承载 |
| 追溯 | `generation.typeReason` 说明「由开放式简答降级为判断题」的依据 |

> 该例外只放宽**选项文本的来源形式**，不放宽「题答对应、不偏离题意」：正确项仍须可追溯到原文，
> 且生成侧确定性自检器仍会校验题干与原文结论的一致性。

### 4.5 `GenerationMeta`

| 字段 | 类型 | 必填 | 取值 / 约束 | 说明 |
|---|---|---|---|---|
| `method` | `'llm'` | ✓ | 固定值 | 生成方式 |
| `model` | `string` | ✓ | 非空 | 模型标识 |
| `promptVersion` | `string` | ✓ | 非空 | 提示词版本 |
| `seed` | `number \| null` | ✓ | — | 复现用 |
| `typeReason` | `string` | ✓ | 非空 | 题型判定依据（可审计） |
| `distractorStrategy` | `DistractorStrategy[]` | ✓ | 长度 ≥ 1 | 干扰项策略枚举 |
| `confidence` | `Confidence` | ✓ | `'high' \| 'medium' \| 'low'` | 自检结果 |

**`DistractorStrategy`**：`'同源概念' | '反向' | '数值微调' | '常见误区'`。

---

## 5. 编排层（会话态，不上传、不改写 A/B）

### 5.1 `DailyQuiz`（每日卷，当日固定可复现）

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `date` | `string` | ✓ | `YYYY-MM-DD` | 当日键，同日重复进入返回同一份 |
| `quizIds` | `string[]` | ✓ | 元素命中 `quiz[].id`，不重复，长度 = 配置条数 | 题集 |
| `configSnapshot` | `PracticeConfig` | ✓ | — | 生成时配置快照，防止中途改配置导致题集漂移 |
| `createdAt` | `number` | ✓ | 毫秒时间戳 | 生成时间 |

### 5.2 `PracticeSession`（小试牛刀即时练习）

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `sessionId` | `string` | ✓ | 非空唯一 | 会话 ID |
| `mode` | `SessionMode` | ✓ | `'free' \| 'single' \| 'multiple' \| 'judge' \| 'wrong'` | 练习模式 |
| `filters` | `SessionFilters` | ✓ | 见下 | 抽题条件 |
| `quizIds` | `string[]` | ✓ | 元素命中 `quiz[].id`，不重复 | 每次重新随机 |
| `currentIndex` | `number` | ✓ | `0 ≤ currentIndex < quizIds.length` | 当前题序 |
| `answers` | `AnswerRecord[]` | ✓ | 一条对应一个 quizId | 作答记录 |
| `startedAt` | `number` | ✓ | 毫秒时间戳 | 开始时间 |

**`SessionFilters`**：`{ categoryKey?: CategoryKey; topicId?: string; difficulty?: Difficulty; kind?: QuizKind; count: number }`，`count ≥ 1`。

### 5.3 `AnswerRecord`

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `quizId` | `string` | ✓ | 命中 `quiz[].id` | 题目 |
| `selectedKeys` | `string[]` | ✓ | 元素命中该题 `options[].key`，不重复 | 用户选择 |
| `correct` | `boolean` | ✓ | 由判分逻辑写入 | 是否正确 |
| `answeredAt` | `number` | ✓ | 毫秒时间戳 | 作答时间 |

---

## 6. 用户态（本地持久化）

### 6.1 `UserState`（聚合根，单一存储键 `app:user-state`）

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `schemaVersion` | `string` | ✓ | = `manifest.schemaVersion` 主版本 | 版本协商，不匹配则重置为默认值 |
| `config` | `PracticeConfig` | ✓ | 见 §6.2 | 全局练习配置（管理台写入） |
| `favorites` | `Favorite[]` | ✓ | 元素不重复 | 多态收藏 |
| `sessions` | `PracticeSession[]` | ✓ | 最多保留最近 50 条 | 练习记录 |
| `dailyQuizzes` | `DailyQuiz[]` | ✓ | 最多保留最近 7 天 | 每日卷缓存 |
| `checkin` | `CheckinState` | ✓ | 见 §6.4 | 打卡 |

### 6.2 `PracticeConfig`（全局单例，管理台设置）

| 字段 | 类型 | 必填 | 取值范围 | 默认 | 说明 |
|---|---|---|---|---|---|
| `dailyQuizCount` | `number` | ✓ | 1–60 整数 | `15` | 首页每日刷题条数，两项**独立** |
| `sessionQuizCount` | `number` | ✓ | 1–60 整数 | `10` | 小试牛刀开始练习条数 |
| `dailyFixed` | `boolean` | ✓ | 固定 `true` | `true` | 每日卷当日固定可复现（D3） |
| `updatedAt` | `number` | ✓ | 毫秒时间戳 | — | 最后修改时间 |

### 6.3 `Favorite`（多态目标，二选一）

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `targetType` | `'quiz' \| 'bank'` | ✓ | 枚举 | 目标类型 |
| `targetId` | `string` | ✓ | 按 `targetType` 命中对应数据集 | 目标 ID |
| `topicId` | `string` | — | 命中 `topics[]` | 所属二级分类（便于分类内收藏） |
| `createdAt` | `number` | ✓ | 毫秒时间戳 | 收藏时间 |

唯一性约束：`(targetType, targetId)` 组合唯一。

### 6.4 `CheckinState`

| 字段 | 类型 | 必填 | 约束 | 说明 |
|---|---|---|---|---|
| `streakDays` | `number` | ✓ | ≥ 0 整数 | 连续打卡天数 |
| `lastActiveDate` | `string \| null` | ✓ | `YYYY-MM-DD` 或 null | 最近活跃日 |
| `activeDates` | `string[]` | ✓ | 元素为合法日期、不重复 | 活跃日集合 |

---

## 7. 派生视图（计算得出，不持久化）

| 视图 | 字段 | 来源 |
|---|---|---|
| `MasteryStat` | `{ categoryKey, total, mastered, percent }`，`percent ∈ [0,100]` | `quiz` + `sessions.answers` 按 `categoryKey` 聚合 |
| `BankOverview` | `{ totalUnits, totalTopics, categoryCounts }` | `bank` / `topics` 实时统计，供题库副标题动态展示 |
| `PracticeRecordView` | `{ sessionId, title, score, time }` | `sessions` 最近 2 条，`score ∈ [0,100]` |
| `WrongItemView` | `{ quizId, stem, wrongCount }`，`wrongCount ≥ 1` | `answers` 中 `correct=false` 聚合，供「待复习」 |
| `HomeDashboard` | `{ overview, todayRead, mastery, recentRecords, wrongItems, dueCount, stats }` | 首页全部模块的数据来源，见 §7.1 |
| `HomeOverviewStats` | `{ todayDone, todayTotal, todayPercent, streakDays, totalAnswered, accuracy, weekTopics }` | 备考概览与快捷入口的全部数值，见 §7.1 |

### 7.1 `HomeOverviewStats`（2026-11-12 新增，首页对接用派生视图）

页面只消费派生视图、不自行拼接数值，避免静态文案与管理台配置脱节（D4/D6）。

| 字段 | 类型 | 约束 | 来源 |
|---|---|---|---|
| `todayDone` | `number` | `0 ≤ todayDone ≤ todayTotal` | 当日 `daily-{date}` 会话的 `answers.length` |
| `todayTotal` | `number` | `1–60` | `UserState.config.dailyQuizCount` |
| `todayPercent` | `number` | `0–100` | `round(todayDone / todayTotal × 100)` |
| `streakDays` | `number` | `≥ 0` | `UserState.checkin.streakDays` |
| `totalAnswered` | `number` | `≥ 0` | 全部会话 `answers` 总数 |
| `accuracy` | `number` | `0–100` | 正确数 / 总作答数，无作答时为 0 |
| `weekTopics` | `number` | `≥ 0` | `BankOverview.totalTopics`（二级分类数） |

`HomeDashboard` 新增 `stats: HomeOverviewStats` 字段；`dueCount` 同时供「待复习」使用。
所有字段均由 `buildHomeDashboard(index, state, date)` 一次算出，页面不含任何计算逻辑。

---

## 8. 实体关联关系

```
BundleManifest 1 ──┬── 4 Category 1 ── N Topic 1 ── N BankUnit
                   ├── N MediaAsset 1 ←── N ContentBlock(image/chart).assetId
                   ├── N BankUnit 1 ── N ContentBlock
                   ├── N QuizItem 1 ── N QuizOption
                   │        └── 1 GenerationMeta
                   └── N SkippedUnit ──> BankUnit.unitId

BankUnit.unitId  1 ── 0..1 QuizItem.unitId        （1:1，未生成则进 skipped）
QuizItem.id      N ── M DailyQuiz.quizIds          （当日固定）
QuizItem.id      N ── M PracticeSession.quizIds    （每次随机）
PracticeSession  1 ── N AnswerRecord
UserState        1 ── 1 PracticeConfig
                 1 ── N Favorite  ──> QuizItem | BankUnit（二选一）
                 1 ── N PracticeSession
                 1 ── N DailyQuiz
```

| 关联 | 基数 | 外键 | 引用完整性 |
|---|---|---|---|
| `Topic.categoryKey → Category.key` | N:1 | `categoryKey` | 必须命中 4 类白名单 |
| `BankUnit.topicId → Topic.id` | N:1 | `topicId` | 必须命中 `topics[]` |
| `QuizItem.unitId → BankUnit.unitId` | 1:0..1 | `unitId` | 必须命中 `bank[]`，且全局唯一 |
| `ContentBlock.assetId → MediaAsset.assetId` | N:1 | `assetId` | image/chart 块必填且命中 |
| `QuizOption.key ∈ answerKeys` | — | `key` | `answerKeys` 元素必须命中本题 `options[].key` |
| `Favorite.targetId → QuizItem\|BankUnit` | N:1 | `targetId` | 按 `targetType` 命中 |
| `DailyQuiz.quizIds / Session.quizIds → QuizItem.id` | N:M | `quizIds[]` | 元素命中且不重复 |

---

## 9. 全局校验规则（存储层入库闸门）

| 类别 | 规则 |
|---|---|
| 版本 | `schemaVersion` 主版本匹配；不匹配拒绝加载并提示更新 |
| 唯一 | `unitId`、`QuizItem.id`、`Topic.id`、`MediaAsset.assetId`、`blockId` 在各自集合内唯一 |
| 引用 | §8 全部外键可解析；`skipped[].unitId` 命中 `bank[]` |
| 保真 | `BankUnit.sourceHash === hash(stem + answer + analysis)`；`ContentBlock.raw` 与原文切片一致；单选/多选 `origin='source'` 选项文本是 `answer`/`analysis` 逐字子串；**判断题按 §4.4 例外**（正确项 `sourceRef` 非 null + `analysis` 含原文结论） |
| 题型 | `single ⇒ answerKeys.length === 1`；`multiple ⇒ ≥ 2`；`judge ⇒ = 1 且 options.length = 2` |
| 选项 | `key` 连续（`A` 起）、不重复；单选/多选干扰项 `origin='llm'` 且与正确项不同义；`distractorStrategy` 非空 |
| 媒体 | `width/height ≥ 1`；`chart` 必须有 `assetId` 或 `syntax='svg'` |
| 配置 | `dailyQuizCount / sessionQuizCount ∈ [1,60]` 整数；`dailyFixed === true` |
| 计数 | `counts.*` 与各数组长度一致 |
| 失败 | 单条不合规写入 `validation.json.rejected[]`，不进入 `bank.json`/`quiz.json`，不阻断整批 |

---

## 9.1 解析管线（L0 适配层）

真实题库源文档（`A-*.md`）经两步产出 `BundleManifest`：

1. **解析**：既有 `scripts/parser-core.cjs`（`scripts/parser-core.mjs` 为 ESM 包装，也是云函数 `cloudfunctions/admin` 的同步副本）把 Markdown 解析为旧扁平 `questions[]`（含 `jobRole` / `part` / `partOrder` / `section` / `title` / `content` / `answer` / `tags` / `difficulty` / `order`）。该解析器零三方依赖、单文件为「单一源码」，云函数经 `scripts/sync-parser.mjs` 同步，不在此改动。
2. **适配**：`scripts/bundle-adapter.mjs` 把 `questions[]` 投影为新 `BundleManifest`，补齐旧解析器缺失的 `topics` / `categories` / `blocks` / `quiz` / `sourceHash` / `sourceRange`。CLI：`scripts/parse-to-bundle.mjs`（`SRC_DIR` 指向源仓，产出 `bundle-<docId>.json`）。测试：`tests/parser-to-bundle.test.mjs`。

### 9.1.1 映射规则

| 旧 `QuestionItem` 字段 | 新 `BundleManifest` 落点 | 说明 |
|---|---|---|
| `id` | `BankUnit.unitId` / `QuizItem.id`（L0 占位） | 单元与占位题共用 id 命名空间不冲突 |
| `docId` / `sourceFile` | 原样透传 | — |
| `jobRole` | `Category.key`（经映射） | 见下 |
| `part` + `partOrder` | `Topic`（二级分类） | `topicId = '{docId}::{part}'`，一个文档内按「部分/专题」去重 |
| `section` | 仅作章节上下文，不单独建 topic | 简化二级分类粒度 |
| `title` | `BankUnit.title` / `stem` | 阅读标题与题面同义 |
| `content` | `BankUnit.blocks[]` | 拆 `text` / `code` / `table`（见 §9.1.2） |
| `answer` | `BankUnit.answer` + `analysis` + 占位题正确项 | 旧解析器无独立 `analysis`，L0 复用 `answer`；占位题正确项 `origin='source'` 直引其首句 |
| `tags` / `difficulty` | 原样透传 | — |

**`jobRole → categoryKey` 映射**（一级分类由岗位决定；一份文档通常单一 jobRole，故仅该类有题，其余三类为空分类节点）：

| jobRole 特征 | `categoryKey` |
|---|---|
| 含「前端」 | `frontend` |
| 含「AI / Agent / 智能体」 | `ai` |
| 含「场景 / scenario」 | `scenario` |
| 含「Java」/ 通用 / 默认 | `backend` |

### 9.1.2 `blocks[]` 拆分规则

`splitContentBlocks(content, unitId)` 按行状态机产出严格递增 `order` 的块：

- 普通文本 → `text` 块（`text` 为纯文本，`raw` 为原切片，`hash` 为 sha256）；
- ```` ``` ```` 围栏 → `code` 块（`text` 为代码内容，`raw` 含围栏）；
- `| 列 |` 连续行（含表头 + 分隔 + 数据行）→ `table` 块（`table = { headers, rows }`）；不足「表头+数据」的伪表格回退为 `text` 不丢数据。

> `image` / `chart` 块在 L0 阶段**不产出**：真实尺寸（width/height/bytes）需解析器或外部计算，相关片段保留在 `text` 块中并标「图片 / 图表归一化待处理」，避免引入非法 `media` 或缺 `assetId` 的块。该能力归第 3 项「`blocks[]` 渲染组件族」，已由 `src/components/content-block/ContentBlockView` 落地（按 kind 分发 text/code/table/image/chart；行内 `**粗体**` 与 `` `行内代码` `` 解析；代码块横滚 + 复制；表格超宽横滚），组件只负责数据→UI，版式编排留由真题详情 / 今日精读页面决定。

### 9.1.3 `quiz` 占位策略（过渡态，待 L1 替换）

L0 阶段每个有 `answer` 的单元生成**保真占位单选题**（`kind='single'`，2 选项）：

- 正确项 `A`：`origin='source'`、`sourceRef='answer:0'`、文本为 `answer` 首句（满足保真逐字约束）；
- 干扰项 `B`：`origin='llm'`、文本标注「待 AI 生成」，明确非真实题；
- `generation.method='placeholder'`、`confidence='low'`、`distractorStrategy=['待生成']`，便于 L1「题生成 Skill（形态 C）」按 `method` 识别并整体替换为 LLM 高质量题。

无 `answer` 的单元（`knowledge` 类）**不生成 quiz**，留在 `bank[]` 供阅读，同时进 `skipped[]` 标记 `reason:'no-answer'`。契约不强制「bank 全覆盖 quiz」（仅反向校验 quiz→bank），故此处理合规。

**占位题由 L1「题生成 Skill（形态 C）」替换**：`scripts/quiz-gen.mjs`（离线规则版，`method='rule-based'`）把占位题增强为真实可玩单选题——正确项直引原文、干扰项确定性取自同分类其他真题答案；`scripts/quiz-gen.SKILL.md` 定义形态 C 的输入/输出/保真/自检，预留真 LLM 接入（`method='llm'`）。增强后须通过 `selfCheck` + `validateBundle` 方可注入。

### 9.1.4 占位字段与后续补全

| 字段 | L0 占位 | 真实值来源（后续项） |
|---|---|---|
| `BankUnit.sourceRange` | `{ startLine: order, endLine: order }` | 扩展 `parser-core` 记录题单元起止行 |
| `BankUnit.analysis` | 复用 `answer` | 解析器/人工补充独立解析 |
| `media[]` | 空 | 图片/图表归一化管线（第 3 项） |
| `quiz[]` 质量为占位 | `method='placeholder'` | L1 Skill 形态 C 生成 |

---

## 10. 追溯矩阵（保证各环节不返工）

> 下表为**实际落地路径**（v1.0）。所有类型统一在 `src/types/model.ts` 并经 `src/types/index.ts` 导出；
> 所有 hooks 统一在 `src/hooks/useAppData.ts`；表内 `useXxx` 为该文件中导出的 hook 名。

| 实体 | 类型定义 | 存储访问层 | 业务逻辑层 | 功能对接层（hook） | 消费页面 |
|---|---|---|---|---|---|
| `BundleManifest` | `types/model.ts` | `services/repository/bundle.ts` | — | `useBundleIndex` | 全部（经各 hook 间接） |
| `BundleIndex` | `types/model.ts` | `services/repository/bundle.ts` `buildIndex` | `services/logic/*` 全部 | `useBundleIndex` | 全部 |
| `Category` / `Topic` | `types/model.ts` | `bundle.ts` 索引 `categoryByKey/topicById` | `services/logic/catalog.ts` | `useCatalog` | 题库页（副标题动态统计）、管理台设置页说明 |
| `BankUnit` + `ContentBlock` | `types/model.ts` | `bundle.ts` 索引 | `catalog.ts` `queryBankUnits/getBankUnit` | `useBankUnits` | 题库详情、今日精读（待 v1.2 版式） |
| `MediaAsset` | `types/model.ts` | `bundle.ts` `mediaByAssetId` | — | `useMedia` | 详情渲染组件（待接） |
| `QuizItem` / `QuizOption` | `types/model.ts` | `bundle.ts` 索引 | `services/logic/quiz-engine.ts` | `useDailyQuiz` / `usePracticeSession` | 每日刷题、答题页（待接） |
| `PracticeConfig` | `types/model.ts` | `services/repository/state.ts` | `quiz-engine.ts` 组卷读取 | `usePracticeConfig` | **管理台练习设置页**、**首页**（题量文案） |
| `UserState` / `Favorite` | `types/model.ts` | `state.ts` | `services/logic/progress.ts` | `useUserState`（模块级共享）/ `useFavorites` | 首页、我的、收藏（待接） |
| 派生视图 `HomeOverviewStats` / `HomeDashboard` | `types/model.ts` | — | `progress.ts` `computeOverviewStats/buildHomeDashboard` | `useHomeDashboard` | **首页**（概览/打卡/统计/快捷入口/最近练习/掌握度） |
| 解析管线 | — | `shared/src`（唯一解析源码，经 `scripts/sync-shared.mjs` 编译为 `scripts/_gen/shared` 供 Node/测试引用） | `services/logic/*`（接收适配后的 Bundle） | `useBundleIndex`（`replaceBundle` 注入） | 真实题库 Markdown → 合规 Bundle → 全链路 |

**共享状态说明**：`useUserState` 采用模块级共享外部存储 + 订阅广播，
首页同时调用 `useHomeDashboard`、`usePracticeConfig` 时读写同一份 `UserState`，
管理台改配置后首页数值立即同步，不会出现同页多副本不一致。

---

## 11. 更新记录

| 日期 | 内容 |
|---|---|
| 2026-11-12 | 初版冻结：16 类实体、字段/类型/约束、8 类关联、9 类校验规则、追溯矩阵 |
| 2026-11-12 | 修订 §4.4：判断题选项为「正确/错误」规范化标签，无法成为原文逐字子串，补充保真例外（正确项 `sourceRef` + `analysis` 含原文结论）；同步 §9 保真规则 |
| 2026-11-12 | 落地四层：`src/types/model.ts` 类型投影、`src/mock/bundle-sample.ts` 契约样本、`src/services/repository/` 访问层、`src/services/logic/` 业务层、`src/hooks/useAppData.ts` 对接层；`BundleIndex` 上移类型层；`src/pages/admin/settings/` 练习设置页与题库页动态副标题接入。验证：type-check / lint / 61 例测试 / H5 构建通过 |
| 2026-11-12 | 修复 `verify-env` 头像直传断言（精确化为「文档上传」并保留头像白名单校验）；新增 §7.1 `HomeOverviewStats` 派生视图；`useUserState` 改模块级共享存储；**首页 4 模块全部接入真实派生数据**（概览/打卡/统计/快捷入口题量/最近练习/方向掌握度），版式零改动；新增 `tests/bundle-swap.test.mjs` 端到端替换闭环。追溯矩阵改为实际落地路径 |
| 2026-11-12 | **L0 解析管线适配层**：`scripts/bundle-adapter.mjs` 把既有 `parser-core` 旧 `questions[]` 适配为合规 `BundleManifest`（bank/topics/categories/media/blocks 拆分/quiz 占位）；`scripts/parse-to-bundle.mjs` CLI；`fixtures/corpus/A-sample-java.md` 样例语料；`tests/parser-to-bundle.test.mjs` 端到端（真实 Markdown → 校验 → replaceBundle → 下游 logic 全链路）。新增 §9.1 映射/拆分/占位/后续补全规则与追溯矩阵行 |
| 2026-11-12 | **L1 题生成 Skill（形态 C）**：`scripts/quiz-gen.mjs` 规则版执行器（占位题→真实单选题，正确项直引原文、干扰项取自同分类真题答案，`method='rule-based'`）+ `selfCheck` 确定性自检 + CLI；`scripts/quiz-gen.SKILL.md` 形态 C 定义（输入/输出/保真/自检，预留真 LLM 接入）；`tests/quiz-gen.test.mjs`（4 例）。§9.1.3 标注占位题由 L1 替换 |
| 2026-11-12 | **L3 `blocks[]` 渲染组件族**：`src/components/content-block/ContentBlockView.tsx`（+ `.module.scss` / `index.ts`）按 kind 分发渲染 text/code/table/image/chart，行内富文本解析、代码块横滚+复制、表格横滚；严格对齐 `model.ts` 的 ContentBlock 判别联合。同步修正 L0 adapter 的 code/table 块字段名（原 `text`/`table` → `code`/`rows`/`align`/`hasHeader`），并在 `validateBundle` 加 code/table/img/chart 载荷校验以捕获适配器字段漂移；`tests/parser-to-bundle.test.mjs` 同步修正 table 断言 |
