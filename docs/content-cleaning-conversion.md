# 内容解析、清洗、转换与展示方案

> 状态：设计定稿（待实现）
> 最后更新：2026-11-10
> 维护人：luodi
> 前置依据：`docs/tech-buddy-plan.md` §4（解析入库）/ §4.8–§4.9（渲染选型）/ §4.12（管理台题型配置）/ §5.2（`askAI`）

---

## 0. 目标与范围

以一份**含有无关内容的 Java 全栈面试题 Markdown** 为输入，构建三段式方案：

1. **清洗**：识别并剔除与面试题无关的段落（推广/版权/目录/作者介绍/寒暄等），保留题干、答案、分析、代码块、图表、图片等有效内容。
2. **无损渲染**：在当前小程序（H5 + 微信原生）中正确呈现代码块（语法高亮）、图表（清晰度无损）、图片（分辨率无损），保证排版、高亮、清晰度、分辨率均不失真。
3. **转换**：将文档中「一题一答（含分析）」结构抽取并转化为**单选题 / 多选题**，明确题型判定规则、题干与正确选项提取方式、干扰项生成原则，确保题答对应、干扰项合理且不偏离题意。

设计原则沿用 `docs/tech-buddy-plan.md` §4 的 **detect, don't assume**：不强改源文档，结构差异与噪声在解析期吸收；所有清洗/转换结果可追溯、可复核、可回滚。

> 与现有架构的关系：清洗是解析管线的新增前置阶段；渲染是 §4.9 遗留「原生渲染组件选型 + 归一化」的落地；转换在 §4.12.4 既有的 `kind/options/answerKeys` 字段之上，把「管理台手动配置题型」升级为「自动建议 + 人工复核」。

---

## 1. 阶段一：无关内容识别与剔除

### 1.1 需剔除的噪声类型（黑名单）

| 类别 | 典型特征 / 示例 | 命中信号 |
|---|---|---|
| 推广广告 | 「关注公众号」「扫码加群」「领取资料包」「课程限时优惠」「回复关键词获取」 | 营销动词 + 二维码/链接；含「关注/领取/免费送/优惠」且非知识点 |
| 版权/免责/转载 | 「本文转载自…」「版权所有…」「未经授权禁止…」「声明：…」 | 固定套话正则 |
| 目录/导航 | 「本文目录」「点击跳转到…」「一、二、三…（仅标题罗列）」「上/下一篇」 | 有序列表 + 锚点 `(#…)` 且无实质内容 |
| 作者/公众号互推 | 「作者：…」「关于我们」「往期精彩」「读者福利」 | 作者区块/互推模板 |
| 寒暄/鸡汤 | 开头「大家好」「今天给大家分享」「希望对你有帮助」等铺垫或结尾客套 | 位于首个题之前 / 末道题之后且无信息量 |
| 水印/分隔广告 | 重复的「————」「★推荐阅读★」独立短块 | 长度 < 阈值且为模板串 |

### 1.2 需保留的有效内容（白名单）

题干、答案、分析（含「参考答 / 解析 / 考点」等子段）、代码块（```…```）、图表（图片型 `![]()` 与 Mermaid/PlantUML 文本）、表格（GFM）、图片、必要的上下文段落。

### 1.3 检测与剔除规则（配置化、可扩展）

沿用 §4.8「模式配置化」思路，在 `config/patterns.ts` 新增 `NOISE_PATTERNS` 注册表：

- **块级判定**：噪声多为独立段落/列表块；对预处理后、提取前的块序列逐块打分（`isNoise(block, context)`）。
- **上下文启发式**：
  - 位于首个 `## N. 题` / `### Qn.` **之前**且非 frontmatter → 疑似前言寒暄。
  - 「目录」块特征：连续 ≥3 个有序列表项且每项文本与后文某标题文本高度相似（前缀匹配）。
  - 「广告」块：含营销关键词 + （外链 / 二维码描述 / 微信号）。
- **软删除而非改写**：匹配噪声的块仅**标记 `dropped:true` 并抽离**到 `report.json` 的 `droppedBlocks[]`，不在源文档上删除（detect, don't assume）；保留其前后边界，避免误吞相邻有效内容。
- **安全兜底**：命中置信度低（如仅单关键词）的块**不剔除**，降级保留为正文，由人工在管理台复核；绝不自动丢弃可能含考点的内容。

### 1.4 与现有解析管线的集成点

在 `docs/tech-buddy-plan.md` §4.3 管线中插入「①.5 噪声清洗」：

```
① 加载与预处理（去 BOM/换行/frontmatter/隔离代码围栏）
①.5 噪声清洗（NOISE_PATTERNS → 标记 droppedBlocks，保留有效块）
② 结构分类 → ③ 标题树切分 → ④ 题目提取 → ⑤ 规范化 → ⑥ 富化 → ⑦ 校验(含 dropped 统计) → ⑧ 输出
```

- 噪声规则写入 `config/patterns.ts`，**不改动 `parser-core` 主干**（与 §4.4 可扩展性一致）。
- 清洗**不影响** `id = hash(docId + 章节路径 + 序)` 的幂等性（章节路径取自未删块，dropped 块不参与题目边界）。
- `report.json` 新增字段：`droppedCount`、`droppedByCategory`、`droppedSamples`，供回归与人工抽检。
- 实测：需要清洗召回率 ≥ 95% 且不误删有效块（误删率 0）。

---

## 2. 阶段二：无损渲染（代码块 / 图表 / 图片）

### 2.1 渲染底座（延续 §4.8 / §4.9 结论）

| 端 | 方案 | 说明 |
|---|---|---|
| **H5** | `react-markdown` + `remark-gfm` + `rehype-highlight`（highlight.js） | 纯 React、可 sanitize、契合学 React |
| **微信原生** | **自研受控 Markdown 组件**（marked 产 token → 受控 React 组件树） | 不整块塞 `RichText`：`RichText` 对 `<img>` 缩放、代码高亮 class、表格支持有限，整块入坑会导致图片失真/代码无高亮 |

> 决议：**原生端放弃「marked → 整块 RichText」**，改为 `marked` 解析为结构化 token，再映射到受控组件（`CodeBlock` / `ImageBlock` / `ChartBlock` / `TableBlock`），以获得对图片缩放、代码高亮、表格的完全控制（解决 §4.9 遗留事项①）。包体通过仅引入必要 highlight.js 语言包控制。

### 2.2 代码块（语法高亮、排版无损）

- **内容保真**：预处理阶段已隔离围栏（§4.11.6），原始缩进、空行、换行 100% 保留，不做任何改写。
- **高亮**：
  - H5：`rehype-highlight` 注入 highlight.js class；主题色随 `styles/tokens.scss` 设计变量切换（深浅色）。
  - 原生：`highlight.js` 在渲染期生成带 class 的 `<span>`，受控 `CodeBlock` 用 `.module.scss` 映射配色（RichText 不支持外部 class 选择器，故走受控组件）。
- **排版**：等宽字体栈（`ui-monospace, SFMono-Regular, Menlo, Consolas`）+ 字号 ≥ `24rpx`；**横向滚动**（`scroll-x`，禁用自动折行截断），长行不丢内容。
- **元信息**：围栏信息串（如 ```java）保留为左上角「语言标签」；行内代码 `<code>` 用底色块区分。
- **复制**：`CodeBlock` 提供「复制」按钮（原生 `Taro.setClipboardData`），便于背题时搬运。

### 2.3 图片（分辨率无损）

**问题**：源 Markdown 图片多为公众号图床外链或本地相对路径；小程序 `RichText` 不支持缩放、外链需配域名白名单、分辨率不可控 → 必然失真。

**方案（解析期 + 渲染期两段）**：

1. **解析期（入库前）**：`parse` action 内新增 `media-extractor` 遍历图片链接 `![](url)`：
   - 下载原图 → 上传云存储 `questions-media/{hash}.{ext}`（保留原始分辨率，不压缩）→ 将 `content` 中链接替换为 `cloud://env/questions-media/{hash}.{ext}`。
   - 外链下载失败 → 保留原 URL 并标记 `mediaUnresolved`，渲染期走白名单兜底（见 2.5）。
2. **渲染期（客户端）**：
   - 原生：`Taro.cloud.getTempFileURL` 取 CDN 地址 → `<Image src mode='widthFix'>`（`widthFix` 保证**等比缩放、不拉伸、不裁剪**，宽度撑满容器、高度自适应）。
   - **高清/Retina**：云存储开启 CDN，按需 `?imageView2/...` 参数取 2x；列表缩略图用小图，详情/预览取原图。
   - **预览原图**：点击 `Taro.previewImage`（传入原图 URL 数组），支持双指放大看细节。
   - **体验**：骨架占位 + 懒加载（`Image` 的 `lazyLoad`），失败回退占位图 + 「图片加载失败」提示（不崩）。

### 2.4 图表（清晰度无损）

图表分两类处理：

- **图片型图表**（`![]()` 指向 png/jpg/svg）：同 §2.3 图片流程（下载→云存储→`widthFix` 渲染→可预览）。SVG：解析期**转 PNG**（或保留 SVG 但经 `getTempFileURL` 当图片渲染，避免 `RichText` 外链 SVG 限制）。
- **文本型图表（Mermaid / PlantUML）**：源文档（§4.1 五类家族）**当前未见**，但需预留：
  - **服务端转图**：渲染前（或解析期）将 Mermaid 文本发到云函数调用 `mermaid`/`puppeteer` 渲染为 PNG → 走 §2.3 图片流程；结果缓存到云存储，避免每次重渲染。
  - **降级**：转图不可用时，剥离为「图表源码折叠块」+ 告警（沿用 §4.9 遗留事项②），不丢内容。

**表格（GFM）**：H5 原生 `<table>`；原生端由受控 `TableBlock` 渲染（RichText 表格支持有限，行列对齐易崩）。

### 2.5 渲染归一化与安全防护

- **XSS 净化**：H5 `react-markdown` 配置 `urlTransform` 仅放行 `cloud://` 与白名单 https；原生受控组件只认 `cloud://` 与白名单域名，`javascript:` 等协议一律丢弃。
- **脚注/公式**：当前源文档未见，预留剥离 + `report` 告警（§4.9 遗留事项②），避免悬挂 `[^1]` 或 `RichText` 破裂。
- **媒体白名单兜底**：未解析成功的外链图，仅当命中配置白名单域名才渲染，否则占位（防未备案域名被拒）。

### 2.6 渲染组件落地（待办，对应 §4.9 遗留①）

新增组件族（建议路径）：

```
src/components/markdown/
  MarkdownRenderer.tsx   # 按 process.env.TARO_ENV 分支 H5/原生
  CodeBlock.tsx          # 高亮 + 横滚 + 复制 + 语言标签
  ImageBlock.tsx         # getTempFileURL + widthFix + previewImage
  ChartBlock.tsx         # 图片型直渲 / Mermaid 转图兜底
  TableBlock.tsx         # 受控表格
```

---

## 3. 阶段三：一题一答（含分析）→ 单选 / 多选转换

### 3.1 输入与定位

- 源结构：`### Qn. 题干` + 正文（可能含代码）+ `**参考答/分析：**...` + 解析要点。已由 `parser-core` 抽为 `QuestionItem { type:'qa', title, content, answer }`。
- **定位**：转换不是解析期的全自动动作，而是 §4.12.4 管理台「题型配置」的**自动化增强**——自动产出 `kind/options/answerKeys` **建议**，人工在 `pages/admin/questions` 复核后确认发布。避免全自动误判直接上线（呼应 `docs/ai-mock-interview-proposal.md` §3.3 对「B 方案自动转题」的质量担忧）。

### 3.2 题型判定规则（single / multiple / 不可转）

判定信号（按优先级，输出 `kind` + 置信度 `confidence: high|medium|low`）：

| 信号 | 判定 | 说明 |
|---|---|---|
| 题干/答案含「以下哪些」「正确的有几项」「多选」「不定项」 | `multiple` | 显式多选词 |
| 答案显式标注「正确答案：B」「选 C」「唯一正确」+ 单点结论 | `single` | 唯一解 |
| 答案逐条枚举多个并列要点（①②③ / A.B.C. 多项），且无「唯一」限定 | `multiple` 候选 | 多正确项 |
| 答案呈单一结论句（定义/原理/一句话） | `single` 候选 | 单正确项 |
| 属 `knowledge` / `trap` 块，或答案为开放式简答/代码阅读（无明确选项） | **不可转**（保持 `essay` 或人工） | 强行造选项质量不可控 |

- **不可转兜底**：开放式简答、代码阅读、`trap`/`knowledge` 类型 **不自动生成选项**，仅保留为问答/知识卡，不进入选择题池。
- **置信度阈值**：`low` 的建议默认折叠，强制人工确认；`high` 可批量确认。

### 3.3 题干（stem）提取

- `stem = title` + 必要上下文（`content` 中题干段）；剥离「答案 / 分析 / 解析」子段（用 §4 的 `answer` 正则分离）。
- 若题干引导语本身带选项特征（「下列说法正确的是」）**保留**；若题干为长文铺垫，截断/摘要到可选项呈现的粒度（保留核心设问句，不丢考点）。
- 题干中的代码块随 stem 透传（走 §2.2 高亮渲染）。

### 3.4 正确选项（answerKeys）提取

来源优先级（选项文本**一律取自原文，禁止改写**，保真 100%）：

1. **显式标注**：答案含「正确选项：B」「答案选 C」「正确：A、C」→ 直接取。
2. **逐条判定**：分析段形如「A 正确，因为…；B 错误，因为…；C 正确…」→ 遍历每个选项的对错结论抽取正确项。
3. **要点逆推**：无显式选项时，从答案要点（每条要点）逆推为正确项；此时 `kind` 多为 `multiple`，需人工确认。
4. 提取失败（无法定位正确项）→ 标记 `confidence: low`，不生成，转人工。

### 3.5 干扰项（distractor）生成原则

**核心约束**：干扰项须与考点同主题、合理、不偏离题意；正确项唯一正确、无歧义、无同义重复。

生成方式分两层：

- **规则法（首选，离线可控，不依赖 AI）**：
  - ① **同源概念干扰**：检索同 `tags` / 同 `part` 的其他 `qa` 要点、相近 API/方法（如 `HashMap` vs `Hashtable`、`ArrayList` vs `LinkedList`）。
  - ② **反向干扰**：把正确结论取反（「线程安全」↔「非线程安全」）。
  - ③ **常见误区**：直接从 `trap` 类型块（`⚠️易错陷阱`）负采样——陷阱天然是最佳干扰素材。
  - ④ **形似值干扰**：数值/参数微调（初始容量、负载因子、阈值、版本号）。
- **AI 辅助兜底（§5.2 `askAI`）**：规则法候选不足或置信度低时调用；AI **仅生成干扰项文本**，不改动正确项；输出经 `msgSecCheck` 后入库。

**数量与质量护栏**：

- 单选：3 个干扰项（共 4 项）；多选：2–3 个干扰项且正确项 ≥ 2。
- 干扰项长度/风格与正确项对齐，防止「长度/复杂度泄题」。
- **正确性复核**（生成后必做）：干扰集不含正确项；干扰项不与正确项同义；全部干扰项不满足题设（确保仅正确项成立）。
- 偏离检测：干扰项 `tags` 应与 stem 同域，跨域无关项剔除。

### 3.6 转换流程与落库

```
qa QuestionItem
  → 判定(kind?, confidence)            # 3.2
  → 提取 stem + 正确项(answerKeys)      # 3.3 / 3.4
  → 干扰项生成(规则负采样 / AI 兜底)    # 3.5
  → 组装 { kind, options:{key,text}[], answerKeys }
  → 写回 draft（不覆盖已 published）    # 复用 updateQuestion 白名单
  → 管理台复核确认 → published
```

- 复用既有 `updateQuestion` 字段白名单（`kind/options/answerKeys`，§4.12.2）。
- 新增云函数 `convert` action（需鉴权）：封装 3.2–3.5，输出 **suggestions** 供 `pages/admin/questions` 逐题/批量确认；支持「仅对 confidence: high 批量确认」。
- 转换不改变 `id`（幂等），重解析覆盖内容时重新建议但保留人工已确认结果。

### 3.7 数据结构扩展

复用 `QuestionItem.options{key,text}` 与 `answerKeys:string[]`；新增可选追溯字段（不破坏既有契约）：

```ts
interface ConversionMeta {
  sourceType: 'qa'                 // 由何种结构转换
  confidence: 'high' | 'medium' | 'low'
  method: 'rule' | 'ai'            // 干扰项生成方式
  distractorsFrom?: string[]       // 干扰项来源（同源 tag / trap id / ai）
}
// QuestionItem 增加可选：conversionMeta?: ConversionMeta
```

---

## 4. 端到端流程与集成

```
[含噪声的源 Markdown]
  → ① 预处理 → ①.5 噪声清洗(标记 dropped) → ② 分类
  → ③ 标题树 → ④ 题目提取(含代码/图/表隔离)
  → ⑤ 规范化 QuestionItem → ⑥ 富化(标签/难度) → ⑦ 校验(report: dropped/家族/id)
  → ⑧ 入库 questions(draft)
  ── 发布前 ──
  → media-extractor(图/图表 → 云存储, 链接改写)
  → convert(qa → single/multiple 建议) → 管理台人工复核
  → setDocumentStatus('published')
[客户端]
  → listPublishedQuestions → MarkdownRenderer(按 TARO_ENV)
       ├─ CodeBlock(高亮+横滚+复制)
       ├─ ImageBlock/ChartBlock(widthFix+预览)
       └─ TableBlock / 题目卡(按 kind 渲染选项+判分)
```

- **配置化**：噪声规则、题型判定信号、干扰项规则统一写入 `config/patterns.ts`（§4.8）。
- **测试**（`tests/` 新增）：① 含噪声文档 fixture（验证 dropped 召回 ≥95% 且误删 0）；② 含图/图表文档 fixture（验证链接改写与渲染 token 正确）；③ 可转 `qa` fixture（验证判定/正确项提取/干扰项护栏）；④ 契约：`conversionMeta` 与 `QUESTION_SCHEMA` 一致性断言。

---

## 5. 风险与待明确

1. **全自动转换质量**：采用「自动建议 + 人工复核」，不全自动上线（§3.1，呼应 `ai-mock-interview-proposal.md` §3.3）。
2. **图表转图依赖服务端渲染**：Mermaid 转图需云函数 `puppeteer` 能力，源文档未见，**暂缓**（降级为折叠源码 + 告警）。
3. **图片外链下载失败**：兜底保留原 URL（加白名单）或占位，不阻断入库。
4. **原生渲染组件最终验证**：`marked→受控组件` 选型需原型验证包体与协调开销（§4.9 遗留①）。
5. **干扰项偏离题意**：靠 `tags` 同域约束 + 正确性复核护栏降低风险；AI 生成仅作兜底并过 `msgSecCheck`。

---

## 6. 与现有 TODO / 章节对应

| 本方案 | 关联现有章节 | 落点 |
|---|---|---|
| 噪声清洗 | §4.3 管线、§4.4 容错 | 新增阶段 ①.5 + `config/patterns.ts` |
| 无损渲染 | §4.8 / §4.9 渲染选型与遗留①② | `components/markdown/*`、`media-extractor` |
| qa→单选/多选 | §4.12.4 题型配置、§5.2 `askAI` | `convert` action + `ConversionMeta` |
| 测试 | §4.4 / §4.9 | `tests/` 新增 fixture 与契约断言 |

---

## 7. 更新记录

| 日期 | 内容 |
|---|---|
| 2026-11-10 | 初版：内容清洗 / 无损渲染 / 一题一答转单选多选 三段式方案设计，集成进现有解析管线与管理台 |
