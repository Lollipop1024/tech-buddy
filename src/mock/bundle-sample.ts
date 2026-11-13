/**
 * 契约样本（docs/data-model.md v1.0 的可执行示例）。
 *
 * 用途：
 * 1. 存储访问层的校验规则用本样本做回归断言；
 * 2. 业务逻辑层与页面在数据未接入前，全部以本样本驱动，避免「字段对不上」返工；
 * 3. 真实 Bundle 产出后，只需替换数据源，不改任何下游结构。
 *
 * 约束：本样本必须通过 validateBundle 的全部规则（唯一、引用、保真、题型、媒体、计数）。
 * 说明：hash 字段为合法格式的样例值，真实数据由独立解析器计算。
 */
import type { Bundle, CategoryKey } from '@/types'

/** 分类键顺序，与 Pixso 画布「方向分类」四卡一致 */
export const CATEGORY_ORDER: readonly CategoryKey[] = ['frontend', 'backend', 'ai', 'scenario']

/** 样例哈希：64 位 hex，仅为格式占位，真实值由解析器计算 */
const HASH_A = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0'
const HASH_B = 'b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff001'
const HASH_C = 'c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00112'
const HASH_D = 'd4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff0011223'

/**
 * 完整 Bundle 样本：4 一级分类 / 3 二级分类 / 4 保真题 / 3 选择题 / 1 跳过单元。
 * 覆盖全部 ContentBlock 类型（text / code / table / image / chart / unknown）与三种题型。
 */
export const BUNDLE_SAMPLE: Bundle = {
  schemaVersion: '1.0.0',
  docId: 'java-fullstack-interview',
  sourceFile: 'A-Java全栈工程师面试题.md',
  sourceHash: HASH_A,
  parserVersion: '1.0.0',
  generatedAt: '2026-11-12T09:00:00.000Z',
  mediaBase: 'media/',
  generator: {
    model: 'skill:quiz-generator@1',
    promptVersion: 'quiz-v1',
    temperature: 0,
    seed: 20261112
  },
  counts: {
    units: 4,
    quiz: 3,
    skipped: 1,
    dropped: 2,
    media: 2,
    topics: 3
  },
  categories: [
    { key: 'frontend', name: '前端', order: 1 },
    { key: 'backend', name: '后端', order: 2 },
    { key: 'ai', name: 'AI', order: 3 },
    { key: 'scenario', name: '场景题', order: 4 }
  ],
  topics: [
    { id: 'topic:java-fullstack-interview:java-basic', name: 'Java基础', categoryKey: 'backend', partOrder: 2, docId: 'java-fullstack-interview' },
    { id: 'topic:java-fullstack-interview:concurrency', name: '并发编程', categoryKey: 'backend', partOrder: 3, docId: 'java-fullstack-interview' },
    { id: 'topic:java-fullstack-interview:vue', name: 'Vue前端', categoryKey: 'frontend', partOrder: 12, docId: 'java-fullstack-interview' }
  ],
  media: [
    {
      assetId: 'c4ca4238a0b923820dcc509a6f75849b',
      path: 'hashmap-structure.png',
      mime: 'image/png',
      width: 1200,
      height: 720,
      bytes: 184320,
      variants: {
        '2x': { path: 'hashmap-structure@2x.png', width: 2400, height: 1440 },
        '3x': { path: 'hashmap-structure@3x.png', width: 3600, height: 2160 }
      },
      sourceUrl: 'https://example.invalid/hashmap.png'
    },
    {
      assetId: 'c81e728d9d4c2f636f067f89cc14862c',
      path: 'resize-flow.png',
      mime: 'image/png',
      width: 1600,
      height: 900,
      bytes: 245760
    }
  ],
  bank: [
    {
      unitId: 'unit-0001',
      docId: 'java-fullstack-interview',
      topicId: 'topic:java-fullstack-interview:java-basic',
      categoryKey: 'backend',
      order: 9,
      group: null,
      title: 'HashMap的底层原理？',
      stem: 'HashMap的底层原理？',
      answer: '数组+链表+红黑树，负载因子 0.75，超过阈值才扩容。',
      analysis: '树化还需链表长度 ≥ 8 且容量 ≥ 64。',
      difficulty: 'medium',
      tags: ['Java', '集合'],
      sourceHash: HASH_B,
      sourceRange: { startLine: 638, endLine: 866 },
      blocks: [
        {
          blockId: 'unit-0001-b0',
          kind: 'text',
          order: 0,
          raw: 'JDK 1.8 起采用数组 + 链表 + 红黑树。',
          hash: HASH_C,
          text: 'JDK 1.8 起采用数组 + 链表 + 红黑树。'
        },
        {
          blockId: 'unit-0001-b1',
          kind: 'code',
          order: 1,
          raw: '```java\nstatic final float LOAD_FACTOR = 0.75f;\n```',
          hash: HASH_D,
          lang: 'java',
          code: 'static final float LOAD_FACTOR = 0.75f;',
          fence: '```',
          lineCount: 1
        },
        {
          blockId: 'unit-0001-b2',
          kind: 'table',
          order: 2,
          raw: '| 特性 | JDK 1.7 | JDK 1.8 |\n|---|---|---|\n| 结构 | 数组+链表 | 数组+链表+红黑树 |',
          hash: HASH_A,
          rows: [
            ['特性', 'JDK 1.7', 'JDK 1.8'],
            ['结构', '数组+链表', '数组+链表+红黑树']
          ],
          align: ['left', 'left', 'left'],
          hasHeader: true
        },
        {
          blockId: 'unit-0001-b3',
          kind: 'image',
          order: 3,
          raw: '![](hashmap-structure.png)',
          hash: HASH_B,
          assetId: 'c4ca4238a0b923820dcc509a6f75849b',
          alt: 'HashMap 结构图',
          width: 1200,
          height: 720,
          mime: 'image/png'
        },
        {
          blockId: 'unit-0001-b4',
          kind: 'chart',
          order: 4,
          raw: '```mermaid\nflowchart TD\nA[put] --> B{size > threshold?}\n```',
          hash: HASH_C,
          syntax: 'mermaid',
          source: 'flowchart TD\nA[put] --> B{size > threshold?}',
          assetId: 'c81e728d9d4c2f636f067f89cc14862c',
          width: 1600,
          height: 900
        }
      ]
    },
    {
      unitId: 'unit-0002',
      docId: 'java-fullstack-interview',
      topicId: 'topic:java-fullstack-interview:concurrency',
      categoryKey: 'backend',
      order: 23,
      group: null,
      title: 'CountDownLatch和CyclicBarrier的区别？',
      stem: 'CountDownLatch和CyclicBarrier的区别？',
      answer: 'CountDownLatch 一次性不可重用，CyclicBarrier 可 reset 重用并支持 BrokenBarrierException。',
      analysis: 'CountDownLatch 由主线程等待，CyclicBarrier 是线程间互相等待。',
      difficulty: 'medium',
      tags: ['并发', 'JUC'],
      sourceHash: HASH_C,
      sourceRange: { startLine: 1767, endLine: 2153 },
      blocks: [
        {
          blockId: 'unit-0002-b0',
          kind: 'table',
          order: 0,
          raw: '| 特性 | CountDownLatch | CyclicBarrier |\n|---|---|---|\n| 可重用 | 否 | 是 |',
          hash: HASH_D,
          rows: [
            ['特性', 'CountDownLatch', 'CyclicBarrier'],
            ['可重用', '否', '是']
          ],
          align: ['left', 'left', 'left'],
          hasHeader: true
        }
      ]
    },
    {
      unitId: 'unit-0003',
      docId: 'java-fullstack-interview',
      topicId: 'topic:java-fullstack-interview:concurrency',
      categoryKey: 'backend',
      order: 231,
      group: 'CountDownLatch和CyclicBarrier的区别？',
      title: '并发编程的三大特性？',
      stem: '并发编程的三大特性？',
      answer: '原子性、可见性、有序性。',
      analysis: 'volatile 保证可见性与有序性，不保证复合操作原子性。',
      difficulty: 'easy',
      tags: ['并发', 'JMM'],
      sourceHash: HASH_D,
      sourceRange: { startLine: 2154, endLine: 2256 },
      blocks: [
        {
          blockId: 'unit-0003-b0',
          kind: 'unknown',
          order: 0,
          raw: '[^1] 详见 JMM 规范',
          hash: HASH_A
        }
      ]
    },
    {
      unitId: 'unit-0004',
      docId: 'java-fullstack-interview',
      topicId: 'topic:java-fullstack-interview:vue',
      categoryKey: 'frontend',
      order: 120,
      group: null,
      title: '请描述一次完整的项目重构实践',
      stem: '请描述一次完整的项目重构实践',
      answer: '',
      analysis: '',
      difficulty: 'hard',
      tags: ['前端', '工程化'],
      sourceHash: HASH_A,
      sourceRange: { startLine: 8652, endLine: 8700 },
      blocks: []
    }
  ],
  quiz: [
    {
      id: 'unit-0001',
      unitId: 'unit-0001',
      topicId: 'topic:java-fullstack-interview:java-basic',
      categoryKey: 'backend',
      kind: 'single',
      stem: '关于 HashMap 扩容，下列说法正确的是？',
      options: [
        { key: 'A', text: '元素个数等于容量时立即扩容', origin: 'llm', sourceRef: null },
        { key: 'B', text: '数组+链表+红黑树，负载因子 0.75，超过阈值才扩容。', origin: 'source', sourceRef: 'answer:0' },
        { key: 'C', text: '扩容后所有链表一定转为红黑树', origin: 'llm', sourceRef: null },
        { key: 'D', text: 'HashMap 本身是线程安全的', origin: 'llm', sourceRef: null }
      ],
      answerKeys: ['B'],
      analysis: '负载因子 0.75 时 size 超过 threshold 才触发 resize；树化还需链表长度 ≥ 8 且容量 ≥ 64。',
      difficulty: 'medium',
      tags: ['Java', '集合'],
      generation: {
        method: 'llm',
        model: 'skill:quiz-generator@1',
        promptVersion: 'quiz-v1',
        seed: 20261112,
        typeReason: '答案为单一结论句，可逐字摘录且可构造同域干扰项',
        distractorStrategy: ['反向', '数值微调', '同源概念'],
        confidence: 'high'
      }
    },
    {
      id: 'unit-0002',
      unitId: 'unit-0002',
      topicId: 'topic:java-fullstack-interview:concurrency',
      categoryKey: 'backend',
      kind: 'multiple',
      stem: '关于 CountDownLatch 与 CyclicBarrier，正确的有哪些？',
      options: [
        { key: 'A', text: 'CountDownLatch 一次性不可重用', origin: 'source', sourceRef: 'answer:0' },
        { key: 'B', text: 'CyclicBarrier 可 reset 重用', origin: 'source', sourceRef: 'answer:1' },
        { key: 'C', text: 'CountDownLatch 支持 BrokenBarrierException', origin: 'llm', sourceRef: null },
        { key: 'D', text: '两者都是所有线程互相等待', origin: 'llm', sourceRef: null }
      ],
      answerKeys: ['A', 'B'],
      difficulty: 'medium',
      tags: ['并发', 'JUC'],
      generation: {
        method: 'llm',
        model: 'skill:quiz-generator@1',
        promptVersion: 'quiz-v1',
        seed: 20261112,
        typeReason: '答案含两个并列要点，可拆为多个正确项',
        distractorStrategy: ['同源概念', '反向'],
        confidence: 'high'
      }
    },
    {
      id: 'unit-0003',
      unitId: 'unit-0003',
      topicId: 'topic:java-fullstack-interview:concurrency',
      categoryKey: 'backend',
      kind: 'judge',
      stem: 'volatile 能保证复合操作的原子性。',
      // §4.4 判断题例外：两选项为规范化标签，origin 允许 llm；
      // 正确项靠 sourceRef 指向原文、analysis 含原文结论来承载保真。
      options: [
        { key: 'A', text: '正确', origin: 'llm', sourceRef: null },
        { key: 'B', text: '错误', origin: 'llm', sourceRef: 'analysis:0' }
      ],
      answerKeys: ['B'],
      analysis: 'volatile 保证可见性与有序性，不保证复合操作原子性。',
      difficulty: 'easy',
      tags: ['并发', 'JMM'],
      generation: {
        method: 'llm',
        model: 'skill:quiz-generator@1',
        promptVersion: 'quiz-v1',
        seed: 20261112,
        typeReason: '开放式简答改为判断题：可提炼单一可判真伪的命题',
        distractorStrategy: ['反向'],
        confidence: 'medium'
      }
    }
  ],
  skipped: [
    { unitId: 'unit-0004', reason: '开放式简答，无可判定结论且无法提炼单一命题' }
  ]
}
