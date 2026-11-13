---
name: quiz-generator
description: 从保真题库 Bundle 的 BankUnit 生成练习选择题 QuizItem，严格遵守题库保真约束；离线可用规则版，亦可接入 LLM 提升干扰项质量。
---

# 题生成 Skill（形态 C）

## 角色与目标

读取已解析的 `BundleManifest`（数据集 A：保真题库 `bank[]`），为每个**有答案**的单元生成 1 道练习选择题（`quiz[]`，数据集 B），经 `validateBundle` 校验后回写。

**铁律**：LLM 不改写 A 的任何字符；选择题只能**引用** A 的原文（正确项须为答案/解析的逐字子串，标注 `origin='source'` + `sourceRef`），干扰项可新增（`origin='llm'`）。

## 输入

- `BundleManifest.bank[]`：真题单元，含 `unitId` / `topicId` / `categoryKey` / `stem` / `answer` / `analysis` / `difficulty` / `tags`。
- `BundleManifest.skipped[]`：无答案单元，**不生成**选择题，保持 skipped。

## 输出

每个单元对应一个 `QuizItem`：

| 字段 | 规则 |
|---|---|
| `id` / `unitId` | 与 `BankUnit.unitId` 1:1 |
| `kind` | 默认 `single`；判断题（`analysis` 为结论句且题目为是非问）可用 `judge` |
| `options` | ≥2，正确项 `origin='source'`、`sourceRef` 指向 `answer:0` 或 `analysis:0`，文本为原文逐字；干扰项 `origin='llm'` |
| `answerKeys` | `single` ⇒ 1 个；`multiple` ⇒ ≥2 |
| `generation.method` | `llm`（真模型）或 `rule-based`（离线兜底）；禁止 `placeholder`（仅 L0 临时态） |
| `generation.confidence` | 真 LLM 按把握给 `high/medium/low`；规则版给 `medium` |
| `generation.distractorStrategy` | 非空，描述干扰项构造策略（如 `['同源干扰','反向说法']`） |

## 保真约束（入库闸门，违反即拒绝）

1. 正确项文本必须是 `BankUnit.answer` / `analysis` 的逐字子串。
2. 判断题按 `docs/data-model.md` §4.4 例外：选项为「正确/错误」，正确项 `sourceRef` 非 null 且 `analysis` 含原文结论。
3. 干扰项不得与正确项同义、选项文本互不重复、key 连续（A 起）。
4. `distractorStrategy` / `typeReason` 非空，`confidence` ∈ {high,medium,low}。

## 执行方式

- **离线规则版**（当前默认）：`scripts/quiz-gen.mjs`，干扰项取自同分类其他真题答案（`method='rule-based'`），确定可复现，无需 API。
- **真 LLM 版**：替换执行器内部 `enhanceQuizForUnit` 的干扰项构造，保留正确项直引逻辑与自检；`method` 置 `llm`，`model` 注明实际模型。

## 确定性自检（必跑）

`selfCheck(bundle)`：增强后无 `placeholder` 残留、干扰项不与正确项同义、选项不重复、≥2 选项。再通过 `validateBundle` 全量校验后方可 `replaceBundle` 注入。
