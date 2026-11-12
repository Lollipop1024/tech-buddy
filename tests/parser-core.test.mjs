import assert from 'node:assert'
import test from 'node:test'
import {
  parseDocument,
  extractQuestions,
  planUpsert,
  normalizeDocId,
  buildId,
  MAX_BYTES
} from '../scripts/parser-core.mjs'

const parse = (md, fileName = 'A-test.md', extra = {}) =>
  parseDocument(md, { fileName, ...extra })

// ——— 5 类文档家族 ———

test('家族 A 编号题库：索引表格不产题，编号题与答案正确分离', () => {
  const md = [
    '# 📌 面试重点速查索引',
    '| 考点 | 章节 | 核心内容 |',
    '|---|---|---|',
    '| HashMap | 9 | 数组+链表 |',
    '',
    '# 第一部分：Java基础',
    '## 9. HashMap的底层原理？',
    '答案：数组+链表+红黑树。',
    '## 10. ConcurrentHashMap的实现原理？',
    '答：CAS + synchronized。'
  ].join('\n')
  const { questions, report } = parse(md)
  assert.strictEqual(questions.length, 2)
  assert.strictEqual(report.qaCount, 2)
  assert.strictEqual(questions[0].title, 'HashMap的底层原理？')
  assert.strictEqual(questions[0].answer, '数组+链表+红黑树。')
  assert.strictEqual(questions[0].part, '第一部分：Java基础')
  assert.strictEqual(questions[0].status, 'draft')
  assert.strictEqual(questions[0].kind, 'essay')
  assert.ok(questions[0].content.includes('答案：'))
})

test('家族 B 索引抽取版：无索引标题时按编号题摊平提取', () => {
  const md = ['## 1. 什么是 JVM？', '答：虚拟机。', '## 2. 什么是 GC？', '答：回收。', '## 3. 类加载机制？', '答：双亲委派。', '## 4. 线程池参数？', '答：七个。'].join('\n')
  const { questions, report } = parse(md, 'A-索引抽取.md')
  assert.strictEqual(questions.length, 4)
  assert.strictEqual(report.family, 'B 索引抽取版')
})

test('家族 C1 宝典式：内嵌 **Qn：** + 参考答，⚠️陷阱 bullet 归为 trap', () => {
  const md = [
    '## 第 1 章 智能体基础',
    '### 1.1 知识正文',
    'ReAct = Reason + Act。',
    '### 🔥 第 1 章高频追问',
    '**Q1：ReAct 循环什么时候该停？**',
    '参考答：三道护栏。',
    '**Q2：模型乱调工具怎么排查？**',
    '答：先查 description。',
    '### ⚠️ 第 1 章易错陷阱',
    '- 把 ReAct 说成思维链',
    '- 说工具执行在模型内部'
  ].join('\n')
  const { questions, report } = parse(md, 'A-AI智能体手册.md')
  assert.strictEqual(report.family, 'C1 宝典式')
  const qa = questions.filter((q) => q.type === 'qa')
  const traps = questions.filter((q) => q.type === 'trap')
  assert.strictEqual(qa.length, 2)
  assert.strictEqual(traps.length, 2)
  assert.strictEqual(qa[0].title, 'ReAct 循环什么时候该停？')
  assert.strictEqual(qa[0].answer, '三道护栏。')
  assert.strictEqual(qa[1].answer, '先查 description。')
  assert.strictEqual(qa[0].part, '第 1 章 智能体基础')
  assert.ok(qa[0].tags.includes('追问'))
})

test('家族 C2 问答式：### Qn. + **参考要点** 提取答案，专题标题不误判', () => {
  const md = [
    '## 一、基础概念',
    '### Q1. 什么是 ReAct？',
    '- **考察点**：Agent 范式',
    '- **参考要点**：ReAct = Reason+Act。',
    '## 二、项目架构',
    '### Q2. 用 90 秒讲清架构？',
    '- **参考要点**：分层。'
  ].join('\n')
  const { questions, report } = parse(md, 'A-全栈AI应用开发岗.md')
  assert.strictEqual(report.family, 'C2 问答式')
  assert.strictEqual(questions.length, 2)
  assert.strictEqual(questions[0].title, '什么是 ReAct？')
  assert.strictEqual(questions[0].answer, 'ReAct = Reason+Act。')
  assert.strictEqual(questions[1].part, '二、项目架构')
})

test('家族 C3 拆解式：无标准题时按章节降级 knowledge，不丢内容', () => {
  const md = [
    '## 一、ReAct Agent 引擎',
    '### A. 技术深度拆解',
    '#### 1. 整体架构（ReAct 推理循环）',
    '引擎只做发请求 → 看结果 → 回填。',
    '## 二、RAG 混合检索',
    '### B. 面试口述讲解',
    '双索引保一致。'
  ].join('\n')
  const { questions, report } = parse(md, 'A-简历技术点深度拆解.md')
  assert.ok(questions.length >= 1)
  assert.ok(questions.every((q) => q.type === 'knowledge'))
  assert.ok(questions.some((q) => q.content.includes('引擎只做发请求')))
  assert.ok(questions.some((q) => q.content.includes('双索引保一致')))
  assert.strictEqual(report.skipped, false)
  assert.ok(report.warnings.some((w) => w.includes('降级')))
})

// ——— 结构差异与 detector 覆盖 ———

test('代码块隔离：围栏内 # 不算标题，且内容原样保真', () => {
  const md = [
    '## 1. 如何写 Markdown 标题？',
    '答：见下。',
    '```markdown',
    '# 这不是标题',
    '## 99. 这也不是题？',
    '```',
    '## 2. 下一题？',
    '答：好。'
  ].join('\n')
  const { questions } = parse(md)
  assert.strictEqual(questions.length, 2)
  assert.ok(questions[0].content.includes('```markdown'))
  assert.ok(questions[0].content.includes('# 这不是标题'))
})

test('未闭合代码围栏：告警且内容不丢', () => {
  const md = ['## 1. 代码示例？', '```java', '# 未闭合', 'class A {}'].join('\n')
  const { questions, report } = parse(md)
  assert.strictEqual(questions.length, 1)
  assert.ok(report.warnings.some((w) => w.includes('未闭合')))
  assert.ok(questions[0].content.includes('class A {}'))
})

test('列表项题 / 引用题 / 表格 Q&A 行题均可识别', () => {
  const md = [
    '## 一、混合形态',
    '- Q1. 列表里的题目？',
    '> 引用里的题目？',
    '| 问题 | 答案 |',
    '|---|---|',
    '| 表格里的题？ | 表格答案 |'
  ].join('\n')
  const { questions } = parse(md)
  const titles = questions.map((q) => q.title)
  assert.ok(titles.some((t) => t.includes('列表里的题目')))
  assert.ok(titles.some((t) => t.includes('引用里的题目')))
  assert.ok(titles.some((t) => t.includes('表格里的题')))
})

test('中文编号专题标题、小数编号小节不被误判为题目', () => {
  const md = [
    '## 一、基础概念',
    '### 1.1 Agent 定义',
    '正文。',
    '### Q1. 什么是 Agent？',
    '- **参考要点**：能自主行动的系统。'
  ].join('\n')
  const { questions } = parse(md)
  assert.strictEqual(questions.length, 1)
  assert.strictEqual(questions[0].title, '什么是 Agent？')
})

// ——— 边界与容错 ———

test('边界：空字符串 / null / 非字符串均收敛为 skipped，不抛异常', () => {
  for (const input of ['', '   \n  ', null, undefined, 42, {}]) {
    const { questions, report } = parse(input)
    assert.strictEqual(questions.length, 0)
    assert.strictEqual(report.skipped, true)
    assert.ok(report.warnings.length > 0)
  }
})

test('边界：BOM 与 CRLF 归一化', () => {
  const md = '\uFEFF## 1. BOM 与 CRLF 能正确处理？\r\n答：能。\r\n'
  const { questions } = parse(md)
  assert.strictEqual(questions.length, 1)
  assert.strictEqual(questions[0].title, 'BOM 与 CRLF 能正确处理？')
  assert.strictEqual(questions[0].answer, '能。')
})

test('边界：frontmatter 提供 jobRole / tags', () => {
  const md = ['---', 'title: 测试手册', 'jobRole: 资深后端', 'tags: Java, 并发', '---', '## 1. 线程池参数？', '答：七个。'].join('\n')
  const { questions } = parse(md)
  assert.strictEqual(questions[0].jobRole, '资深后端')
  assert.ok(questions[0].tags.includes('Java'))
  assert.ok(questions[0].tags.includes('并发'))
})

test('边界：未闭合 frontmatter 按正文处理并告警', () => {
  const md = ['---', 'title: 没闭合', '## 1. 仍能解析？', '答：能。'].join('\n')
  const { questions, report } = parse(md)
  assert.strictEqual(questions.length, 1)
  assert.ok(report.warnings.some((w) => w.includes('frontmatter')))
})

test('边界：超过字节上限的文档被拒绝', () => {
  const md = '## 1. 大文档？\n' + 'x'.repeat(MAX_BYTES + 1)
  const { questions, report } = parse(md)
  assert.strictEqual(questions.length, 0)
  assert.strictEqual(report.skipped, true)
  assert.ok(report.warnings.some((w) => w.includes('上限')))
})

test('边界：重复题按内容哈希合并并告警', () => {
  const md = ['## 1. 同一道题？', '答：相同。', '## 2. 同一道题？', '答：相同。'].join('\n')
  const { questions, report } = parse(md)
  assert.strictEqual(questions.length, 1)
  assert.ok(report.warnings.some((w) => w.includes('重复题')))
})

test('边界：扩展语法（mermaid/脚注/公式/directive）仅标注不改写', () => {
  const md = [
    '## 1. 架构图怎么画？',
    '```mermaid',
    'flowchart TD; A-->B',
    '```',
    '脚注[^1] 与公式 $$x^2$$。',
    ':::note',
    '提示',
    ':::',
    '> [!NOTE] 告警'
  ].join('\n')
  const { questions, report } = parse(md)
  assert.strictEqual(questions.length, 1)
  assert.ok(questions[0].content.includes('flowchart TD'))
  const w = report.warnings.join('|')
  assert.ok(w.includes('Mermaid'))
  assert.ok(w.includes('脚注'))
  assert.ok(w.includes('数学公式'))
  assert.ok(w.includes('directive'))
})

test('幂等：同输入两次解析的 id 完全一致', () => {
  const md = ['## 一、章节', '## 1. 题一？', '## 2. 题二？'].join('\n')
  const a = parse(md).questions
  const b = parse(md).questions
  assert.deepStrictEqual(a.map((q) => q.id), b.map((q) => q.id))
  assert.strictEqual(new Set(a.map((q) => q.id)).size, a.length)
})

test('工具函数：normalizeDocId 与 buildId 稳定', () => {
  assert.strictEqual(normalizeDocId('A-Java全栈工程师面试题.md'), 'java全栈工程师面试题')
  assert.strictEqual(buildId('d', 'p', 1), buildId('d', 'p', 1))
  assert.notStrictEqual(buildId('d', 'p', 1), buildId('d', 'p', 2))
})

test('兼容：extractQuestions 仍返回题目数组', () => {
  const items = extractQuestions('## 1. 兼容性？\n', { fileName: 'A-compat.md' })
  assert.ok(Array.isArray(items))
  assert.strictEqual(items.length, 1)
})

// ——— upsert 计划（纯逻辑） ———

test('planUpsert：新增 / 更新 / 保留 三分且被覆盖项回 draft', () => {
  const fresh = [
    { id: 'a', title: '题A', status: 'draft' },
    { id: 'b', title: '题B', status: 'draft' }
  ]
  const existing = [
    { id: 'a', _id: 'r1', title: '旧A', status: 'published' },
    { id: 'c', _id: 'r3', title: '旧C', status: 'published' }
  ]
  const plan = planUpsert(fresh, existing)
  assert.strictEqual(plan.toAdd.length, 1)
  assert.strictEqual(plan.toAdd[0].id, 'b')
  assert.strictEqual(plan.toUpdate.length, 1)
  assert.strictEqual(plan.toUpdate[0]._id, 'r1')
  assert.strictEqual(plan.toUpdate[0].data.status, 'draft')
  assert.deepStrictEqual(plan.toKeep, ['c'])
})

test('planUpsert：空既有集合时全部为新增', () => {
  const plan = planUpsert([{ id: 'x' }], [])
  assert.strictEqual(plan.toAdd.length, 1)
  assert.strictEqual(plan.toKeep.length, 0)
})
