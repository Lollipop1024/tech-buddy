import assert from 'node:assert'
import test from 'node:test'
import {
  parseDocument,
  extractQuestions,
  planUpsert,
  normalizeDocId,
  buildId,
  MAX_BYTES,
  classifyNonQuizUnit,
  markdownToBundle,
  resolveUnitDirection,
  isMixedSection,
  scoreDirectionByContent,
  DIRECTIONS
} from '../scripts/_gen/shared.mjs'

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

// ——— 非面试题内容过滤 ———

test('过滤：自我介绍 / 自我优势等求职材料章节不进入题库', () => {
  const md = [
    '# Java 全栈工程师面试题',
    '## 二、自我优势介绍',
    '### 1. 技术全面，全栈发展',
    '- 后端：Java核心、Spring全家桶',
    '- 前端：Vue2/Vue3',
    '### 2. 医疗信息化领域深耕8年',
    '- 熟悉医院HIS系统业务流程',
    '## 第二部分：Java基础',
    '### 1. Java中的基本数据类型有哪些？',
    '答案：8种基本类型。'
  ].join('\n')
  const { questions, report } = parse(md)
  assert.deepStrictEqual(questions.map((q) => q.title), ['Java中的基本数据类型有哪些？'])
  assert.strictEqual(report.filteredNonQuiz.length, 2)
  assert.ok(report.filteredNonQuiz.every((x) => x.reason.includes('非技术题章节')))
  assert.ok(report.warnings.some((w) => w.includes('已过滤 2 条')))
})

test('过滤：答案内小标题（模式 / 案例 / 对比 / 总结）不进入题库', () => {
  const md = [
    '## 第一部分：分布式事务',
    '### 1. Seata的分布式事务模式？',
    '答案：AT、TCC、SAGA、XA。',
    '### 2. AT模式（Automatic Transaction，推荐）',
    '**核心原理**：基于两阶段提交 + undo_log 自动回滚',
    '### 3. 案例一：水表数据采集服务内存溢出崩溃问题',
    '**S（情境）**：服务运行一段时间后频繁 OOM',
    '### 4. Redisson vs 基本实现对比',
    '| 维度 | 说明 |',
    '|---|---|',
    '| 可重入 | 支持 |',
    '### 5. 解决问题的通用思路总结',
    '五步法：定位、分析、方案、验证、复盘'
  ].join('\n')
  const { questions, report } = parse(md)
  assert.deepStrictEqual(questions.map((q) => q.title), ['Seata的分布式事务模式？'])
  assert.strictEqual(report.filteredNonQuiz.length, 4)
  assert.ok(report.filteredNonQuiz.every((x) => x.reason.includes('答案内小标题')))
})

test('过滤：示例代码中的提示词伪题被剔除', () => {
  const md = [
    '## 第一部分：AI应用开发',
    '### 1. 什么是MCP协议？在Java中如何应用？',
    '答案：Model Context Protocol。',
    '> 请思考下一步应该做什么？',
    '> ```java',
    '> public class Tool {',
    '>   private String name;',
    '>   public String execute() { return "ok"; }',
    '> }',
    '> ```'
  ].join('\n')
  const { questions, report } = parse(md)
  assert.deepStrictEqual(questions.map((q) => q.title), ['什么是MCP协议？在Java中如何应用？'])
  assert.ok(report.filteredNonQuiz.some((x) => x.reason.includes('提示词')))
})

test('过滤：HR / 行为面 / 反问面试官题被移除，技术场景题保留', () => {
  const hrTitles = [
    '为什么离开上一家公司？',
    '你的职业规划是什么？',
    '团队目前的技术栈是什么？',
    '团队规模和分工如何？',
    '公司对新人的培养机制是怎样的？',
    '目前团队面临的主要技术挑战是什么？',
    '公司未来的技术发展方向？',
    '请做一下自我介绍？',
    '你的期望薪资是多少？',
    '工作中遇到过最难的问题是什么？如何解决的？',
    '你有什么想问我们的？',
    '你为什么选择我们公司？'
  ]
  for (const title of hrTitles) {
    const r = classifyNonQuizUnit({ type: 'qa', title, answer: '参考答案：……' })
    assert.ok(r && r.includes('非技术题'), `${title} 应被过滤，实际=${r}`)
  }
  const techTitles = [
    '如何设计一个高并发的秒杀系统？',
    '线上服务CPU飙升如何排查？',
    '微服务框架如何选型？Spring Cloud vs Dubbo vs gRPC？',
    'Redis缓存与数据库数据不一致如何处理？',
    'Spring Boot自动配置原理？',
    '团队如何保障服务的高可用？',
    'MySQL慢查询如何优化？'
  ]
  for (const title of techTitles) {
    assert.strictEqual(classifyNonQuizUnit({ type: 'qa', title }), null, `${title} 应保留`)
  }
})

test('过滤：HR 题目可单独关闭（keepNonTechnicalContent）', () => {
  const md = ['## 第一部分：Java基础', '### 1. 为什么离开上一家公司？', '答案：寻求更大平台。', '### 2. HashMap的底层原理？', '答案：数组+链表。'].join('\n')
  const kept = parse(md)
  assert.deepStrictEqual(kept.questions.map((q) => q.title), ['HashMap的底层原理？'])
  const all = parse(md, 'A-test.md', { keepNonTechnicalContent: true })
  assert.strictEqual(all.questions.length, 2)
})

test('过滤：不误伤无问号真题 / trap / knowledge / 带问号题', () => {
  // 无问号但有真实答案的真题（fixture 的 Q1 形态）必须保留
  assert.strictEqual(
    classifyNonQuizUnit({ type: 'qa', title: '请说明 HashMap 的底层结构与扩容机制', answer: '数组+链表+红黑树。' }),
    null
  )
  assert.strictEqual(classifyNonQuizUnit({ type: 'qa', title: 'HashMap的底层原理？' }), null)
  assert.strictEqual(classifyNonQuizUnit({ type: 'trap', title: '把 ReAct 说成思维链', part: '二、自我优势介绍' }), null)
  assert.strictEqual(classifyNonQuizUnit({ type: 'knowledge', title: '技术全面，全栈发展' }), null)
  // 中文编号专题 / 小数编号小节等结构仍由 detector 负责，不在此处误判
  assert.strictEqual(classifyNonQuizUnit({ type: 'qa', title: '1.1 Agent 定义', answer: '能自主行动的系统。' }), null)
})

test('过滤：开关与自定义章节关键词可配置，且 markdownToBundle 透传生效', () => {
  const md = ['## 二、自我优势介绍', '### 1. 技术全面，全栈发展', '- 后端：Java核心'].join('\n')
  // 默认：全部过滤，且不降级为 knowledge 块把内容绕回来
  const off = parse(md)
  assert.strictEqual(off.questions.length, 0)
  assert.strictEqual(off.report.filteredNonQuiz.length, 1)
  assert.ok(!off.report.warnings.some((w) => w.includes('降级')))
  // 关闭过滤后保留
  const on = parse(md, 'A-test.md', { keepNonQuizContent: true })
  assert.strictEqual(on.questions.length, 1)
  assert.strictEqual(on.report.filteredNonQuiz.length, 0)
  // 自定义章节关键词
  const custom = parse(['## 第十八部分：面试常见问题', '### 1. 为什么离开上一家公司？', '答案：寻求更大平台。'].join('\n'), 'A-test.md', {
    extraNonQuizSectionKeywords: ['面试常见问题']
  })
  assert.strictEqual(custom.questions.length, 0)
  // markdownToBundle 需把 options 透传给 parseDocument
  const viaAdapter = markdownToBundle(md, { fileName: 'A-test.md', keepNonQuizContent: true })
  assert.strictEqual(viaAdapter.questions.length, 1)
})

// ——— 章节方向归属判定 ———

test('方向：章节名明确信号优先，4 方向均可命中', () => {
  assert.strictEqual(resolveUnitDirection({ part: '第十二部分：Vue前端', declared: 'backend' }).categoryKey, 'frontend')
  assert.strictEqual(resolveUnitDirection({ part: '第十九部分：AI应用开发', declared: 'backend' }).categoryKey, 'ai')
  assert.strictEqual(resolveUnitDirection({ part: '第十四部分：综合场景题', declared: 'backend' }).categoryKey, 'scenario')
  assert.strictEqual(resolveUnitDirection({ part: '第二部分：Java基础', declared: 'frontend' }).categoryKey, 'backend')
})

test('方向：三类混合章节按内容逐题判定，且不硬编码章节名', () => {
  const mixed = ['第十五部分：架构与技术选型', '第十七部分：难题攻克与经验总结', '第二十部分：2026年新增高频考点']
  for (const part of mixed) assert.strictEqual(isMixedSection(part), true, `${part} 应识别为混合章节`)
  assert.strictEqual(isMixedSection('全新未见过的高级专题合集'), true, '新文档的混合章节名也应识别')
  assert.strictEqual(isMixedSection('第二部分：Java基础'), false)

  const cases = [
    ['如何设计一个高并发的秒杀系统？', 'scenario'],
    ['什么是RAG（检索增强生成）？如何在Java项目中实现？', 'ai'],
    ['Spring Boot自动配置原理？', 'backend'],
    ['Vue组件间通信方式？', 'frontend']
  ]
  for (const [title, expected] of cases) {
    const a = resolveUnitDirection({ part: mixed[0], title, content: '', declared: 'backend' })
    assert.strictEqual(a.categoryKey, expected, `${title} 应判为 ${expected}，实际 ${a.categoryKey}`)
    assert.strictEqual(a.source, 'content')
  }
})

test('方向：技术选型题不误判为场景题（否则会被保留而不进生成/审核）', () => {
  const a = resolveUnitDirection({
    part: '第十五部分：架构与技术选型',
    title: '微服务框架如何选型？Spring Cloud vs Dubbo vs gRPC？',
    declared: 'backend'
  })
  assert.strictEqual(a.categoryKey, 'backend')
})

test('方向：文档声明方向不匹配时按章节/内容校正并记录', () => {
  // 后续文档按方向拆分：声明为前端，但混入 Java 题 → 校正为 backend
  const a = resolveUnitDirection({ part: '补充：JVM调优参数', title: 'JVM调优参数有哪些？', declared: 'frontend' })
  assert.strictEqual(a.categoryKey, 'backend')
  assert.strictEqual(a.mismatch, true)
  assert.strictEqual(a.source, 'section')
  // 显式章节映射优先级最高
  const b = resolveUnitDirection({ part: 'X', declared: 'frontend', categoryByPart: { X: 'ai' } })
  assert.strictEqual(b.categoryKey, 'ai')
  assert.strictEqual(scoreDirectionByContent('Vue组件间通信方式？')[0].key, 'frontend')
  assert.deepStrictEqual([...DIRECTIONS], ['frontend', 'backend', 'ai', 'scenario'])
})

test('方向：buildBundle 逐题赋方向、场景题原样保留不生成选择题', () => {
  const md = [
    '# 混合方向文档',
    '## 第十二部分：Vue前端',
    '### 1. Vue组件间通信方式？',
    '答案：props / emit / provide。',
    '## 第十四部分：综合场景题',
    '### 2. 如何设计一个高并发的秒杀系统？',
    '答案：限流 + 削峰 + 缓存。',
    '## 第二部分：Java基础',
    '### 3. HashMap的底层原理？',
    '答案：数组+链表+红黑树。'
  ].join('\n')
  const { bundle, report } = markdownToBundle(md, { fileName: 'A-Java全栈.md' })
  const cats = {}
  bundle.bank.forEach((u) => { cats[u.categoryKey] = (cats[u.categoryKey] || 0) + 1 })
  assert.deepStrictEqual(cats, { frontend: 1, scenario: 1, backend: 1 })
  // 场景题保留在 bank（原文不丢），不进入 quiz
  assert.strictEqual(bundle.bank.find((u) => u.categoryKey === 'scenario').stem, '如何设计一个高并发的秒杀系统？')
  assert.ok(bundle.skipped.some((s) => s.reason === 'scenario-preserved'))
  assert.strictEqual(bundle.quiz.some((q) => q.categoryKey === 'scenario'), false)
  // topic 引用完整性：每个 unit.topicId 都能命中 topic，且方向一致
  const topicById = new Map(bundle.topics.map((t) => [t.id, t]))
  for (const u of bundle.bank) {
    assert.ok(topicById.has(u.topicId), `unit ${u.unitId} 的 topicId 应命中 topic`)
    assert.strictEqual(topicById.get(u.topicId).categoryKey, u.categoryKey)
  }
  assert.strictEqual(bundle.counts.topics, bundle.topics.length)
  assert.strictEqual(bundle.counts.units, bundle.bank.length)
  assert.strictEqual(bundle.counts.quiz, bundle.quiz.length)
  assert.strictEqual(bundle.counts.skipped, bundle.skipped.length)
  // report 方向明细
  assert.strictEqual(report.direction.declared, 'backend')
  assert.strictEqual(report.direction.scenarioPreserved, 1)
  assert.ok(report.direction.corrections.length >= 2, '前端/场景题相对 backend 应产生校正明细')
})

test('方向：LLM 审核修正落回 Bundle 后仍通过契约校验闸门', async () => {
  const { loadTs } = await import('../scripts/test-helpers/load-ts.mjs')
  const { applyDirectionCorrections } = loadTs(`
    export { applyDirectionCorrections } from './apps/admin-tool/src/llm/reviewQuiz'
  `)
  const { validateBundle } = loadTs(`
    export { validateBundle } from './shared/src/validate'
  `)
  const md = [
    '# 混合方向文档',
    '## 第十五部分：架构与技术选型',
    '### 1. Spring Boot自动配置原理？',
    '答案：@EnableAutoConfiguration 导入自动配置类。',
    '### 2. 什么是RAG（检索增强生成）？如何在Java项目中实现？',
    '答案：检索增强生成，结合向量库。'
  ].join('\n')
  const { bundle } = markdownToBundle(md, { fileName: 'A-Java全栈.md' })
  // 模拟 LLM 把混合章节里第 1 题从 backend 修正为 ai
  const target = bundle.bank[0]
  const { bundle: corrected, applied } = applyDirectionCorrections(bundle, [{
    id: target.unitId, stem: target.stem, part: '第十五部分：架构与技术选型',
    from: target.categoryKey, to: 'ai', reason: 'LLM 判定归属 AI 方向', applied: true
  }])
  assert.strictEqual(applied.length, 1)
  const changed = corrected.bank.find((u) => u.unitId === target.unitId)
  assert.strictEqual(changed.categoryKey, 'ai')
  // quiz / topics / counts 三者引用必须同步，否则导出闸门会拒
  assert.strictEqual(corrected.quiz.find((q) => q.id === target.unitId).categoryKey, 'ai')
  assert.ok(corrected.topics.some((t) => t.id === changed.topicId && t.categoryKey === 'ai'))
  assert.strictEqual(corrected.counts.topics, corrected.topics.length)
  const check = validateBundle(corrected)
  assert.deepStrictEqual(check.errors.filter((e) => /topic|category|counts/i.test(e)), [], check.errors.join('; '))
  // 无修正时返回同一对象，避免无谓重渲染
  const none = applyDirectionCorrections(bundle, [])
  assert.strictEqual(none.bundle, bundle)
})

test('方向：章节名含「高频考点」仍作为正文章节，不丢失 part 与方向', () => {
  const md = [
    '## 第十九部分：AI应用开发（2026年新增高频考点）（40-50分钟）',
    '### 1. 什么是MCP协议？在Java中如何应用？',
    '答案：模型上下文协议。',
    '## 第二十部分：2026年新增高频考点（20-30分钟）',
    '### 2. 虚拟线程（Virtual Thread）是什么？如何使用？',
    '答案：JDK 21 的轻量级线程。'
  ].join('\n')
  const { questions } = parse(md)
  assert.strictEqual(questions.length, 2)
  assert.ok(String(questions[0].part).includes('AI应用开发'), `part 应为 AI 章节，实际 ${questions[0].part}`)
  assert.ok(String(questions[1].part).includes('2026年新增高频考点'))
  const { bundle, report } = markdownToBundle(md, { fileName: 'A-Java全栈.md' })
  assert.strictEqual(report.direction.stats.ai, 1, 'AI 章节题应归入 ai')
  assert.ok(bundle.bank[0].categoryKey === 'ai')
})

test('工具函数：normalizeDocId 与 buildId 稳定', () => {
  // 中文方向名应被类型编码（CategoryKey）替换，整体为 ASCII，满足云端 DOC_ID_RE
  assert.strictEqual(normalizeDocId('1.前端.md'), '1-frontend')
  // 无方向中文名的文件：仅保留 ASCII 段，非 ASCII 折叠为分隔符
  assert.strictEqual(normalizeDocId('A-Java全栈工程师面试题.md'), 'java')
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
