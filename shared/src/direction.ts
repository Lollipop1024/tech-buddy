// 章节方向归属判定（跨端共用纯函数）。
// 设计目标：
//  1) 不硬编码具体章节名——后续文档按方向拆分、章节名变化也能工作；
//  2) 章节名有明确方向信号时直接采用，混合章节则逐题按「题干 + 答案 + 标签」内容判定；
//  3) 记录「文档声明方向 vs 实际判定方向」的不匹配并输出校正明细，供解析器页面展示；
//  4) 输出可解释的判定来源，LLM 审核环节据此做二次校验与修正。
//
// 本模块只做规则判定（可复现、零成本）；语义层的最终裁决交给 reviewQuiz.ts 的 LLM 审核。
import type { CategoryKey } from './types'

export const DIRECTIONS: CategoryKey[] = ['frontend', 'backend', 'ai', 'scenario']

export const DIRECTION_NAMES: Record<CategoryKey, string> = {
  frontend: '前端',
  backend: '后端',
  ai: 'AI',
  scenario: '场景题'
}

// 章节名的「明确方向信号」：命中即整节采用，优先级高于内容判定
const SECTION_SIGNALS: [RegExp, CategoryKey][] = [
  [/(?:前端|Vue|React|Angular|CSS|HTML5?|浏览器|小程序(?:开发)?|DOM)/i, 'frontend'],
  [/(?:AI|Agent|智能体|大模型|Prompt|RAG|MCP|向量数据库|机器学习)/i, 'ai'],
  [/(?:场景题|综合场景|场景设计|情景题)/, 'scenario'],
  [/(?:Java|JVM|并发|线程|Spring|MySQL|Redis|数据库|消息队列|MyBatis|Docker|后端|服务端|运维|ElasticSearch|设计模式|算法)/i, 'backend']
]

// 混合章节特征：章节名本身不含方向、题目跨方向，需逐题按内容判定。
// 用特征词而非列举「架构与技术选型 / 难题攻克与经验总结 / 2026年新增高频考点」三个名字，
// 保证后续文档出现新的混合章节名时同样生效。
const MIXED_SECTION_RE =
  /(综合|架构|选型|经验|总结|新增|高频|热点|其他|杂项|补充|进阶|扩展|专题|混合|考点|难点|精选|合集|202\d|年度)/

// 内容关键词按权重打分：越具体、越能代表该方向的词权重越高
const CONTENT_SIGNALS: Record<CategoryKey, [RegExp, number][]> = {
  frontend: [
    [/\b(?:Vue|React|Angular|Vuex|Pinia|Vue\s?Router|JSX|TypeScript|ES6|Webpack|Vite)\b/i, 3],
    [/(生命周期|组件(?:间)?通信|虚拟\s?DOM|响应式|路由模式|浏览器渲染|CSS|HTML|DOM|前端|跨端)/, 2]
  ],
  ai: [
    [/\b(?:AI|Agent|RAG|MCP|LLM|Prompt|Embedding|Transformer|Token|AIGC)\b|大模型|向量数据库|智能体|幻觉/, 3],
    [/(流式输出|提示词|检索增强|多模态|模型微调|推理成本)/, 2]
  ],
  scenario: [
    // 「如何选型」不在此列：技术选型（Spring Cloud vs Dubbo）属于具体技术考点，
    // 误判为场景题会导致该题被原样保留、既不生成选择题也不进入 LLM 审核，方向错误无法修正。
    [/(如何设计|如何保证|如何排查|如何处理|如何解决|怎么设计|设计一个|线上(?:服务|接口|故障)|秒杀|超卖|服务雪崩|灰度发布|容灾|全链路)/, 3],
    [/(高并发|幂等|分布式事务|缓存一致性|热点\s?Key|消息堆积|限流|降级|熔断|容量规划|故障定位|OOM\s?定位)/, 2]
  ],
  backend: [
    [/\b(?:Java|JVM|Spring|MySQL|Redis|MyBatis|Nacos|Sentinel|Seata|RabbitMQ|Kafka|Docker|Nginx|GC|CAS|AQS| synchronized)\b/i, 3],
    [/(线程|锁|事务|索引|垃圾回收|类加载|反射|泛型|集合框架|消息队列|主从复制|慢查询|内存淘汰|自动配置|Bean\s?作用域)/, 2]
  ]
}

export interface DirectionScore {
  key: CategoryKey
  score: number
}

/** 按题目内容给四个方向打分（用于混合章节的逐题判定） */
export function scoreDirectionByContent(text: string): DirectionScore[] {
  const input = String(text ?? '')
  return DIRECTIONS.map((key) => ({
    key,
    score: CONTENT_SIGNALS[key].reduce((sum, [re, weight]) => sum + (re.test(input) ? weight : 0), 0)
  })).sort((a, b) => b.score - a.score)
}

/** 章节名是否含明确方向信号 */
export function inferSectionDirection(part: string, section = ''): CategoryKey | null {
  const name = `${part} ${section}`
  for (const [re, key] of SECTION_SIGNALS) if (re.test(name)) return key
  return null
}

/** 是否属于需要逐题内容判定的混合章节 */
export function isMixedSection(part: string, section = ''): boolean {
  const name = `${part} ${section}`
  // 有明确方向信号的章节不需要逐题判定
  if (inferSectionDirection(part, section)) return false
  return MIXED_SECTION_RE.test(name)
}

export type DirectionSource = 'section' | 'content' | 'declared' | 'fallback'

export interface DirectionAssignment {
  categoryKey: CategoryKey
  /** 判定来源：section=章节名 / content=混合章节逐题内容 / declared=文档声明兜底 / fallback=默认后端 */
  source: DirectionSource
  /** 是否为混合章节（需要 LLM 审核二次校验） */
  mixed: boolean
  /** 与文档声明方向不一致，已按章节/内容校正 */
  mismatch: boolean
  /** 人类可读依据 */
  reason: string
}

export interface ResolveDirectionInput {
  part?: string
  section?: string
  title?: string
  content?: string
  tags?: string[]
  /** 文档声明方向（由 jobRole / 文件名推断，按方向拆分的文档应与此一致） */
  declared?: CategoryKey
  /** 显式章节映射，优先级最高（供人工兜底） */
  categoryByPart?: Record<string, CategoryKey>
}

/**
 * 判定单题方向归属。
 * 优先级：显式映射 > 章节名明确信号 > 混合章节逐题内容 > 文档声明 > 后端兜底。
 * 若最终方向与 declared 不同，标记 mismatch（即「文档方向不匹配，已校正」）。
 */
export function resolveUnitDirection(input: ResolveDirectionInput): DirectionAssignment {
  const part = String(input.part ?? '')
  const section = String(input.section ?? '')
  const declared = input.declared ?? 'backend'

  const explicit = input.categoryByPart?.[part]
  if (explicit && DIRECTIONS.includes(explicit)) {
    return {
      categoryKey: explicit,
      source: 'declared',
      mixed: false,
      mismatch: explicit !== declared,
      reason: `按显式章节映射指定为「${DIRECTION_NAMES[explicit]}」`
    }
  }

  const sectionDir = inferSectionDirection(part, section)
  if (sectionDir) {
    return {
      categoryKey: sectionDir,
      source: 'section',
      mixed: false,
      mismatch: sectionDir !== declared,
      reason: `章节名「${part}」含明确方向信号 → ${DIRECTION_NAMES[sectionDir]}`
    }
  }

  const mixed = isMixedSection(part, section)
  if (mixed) {
    const haystack = [input.title, input.content, (input.tags ?? []).join(' ')].filter(Boolean).join('\n')
    const ranked = scoreDirectionByContent(haystack)
    const top = ranked[0]
    if (top.score > 0 && top.score > (ranked[1]?.score ?? 0)) {
      return {
        categoryKey: top.key,
        source: 'content',
        mixed: true,
        mismatch: top.key !== declared,
        reason: `混合章节逐题内容判定 → ${DIRECTION_NAMES[top.key]}（得分 ${top.score}）`
      }
    }
    // 内容信号不足或并列：退到文档声明，但标记 mixed 供 LLM 审核复核
    return {
      categoryKey: declared,
      source: 'declared',
      mixed: true,
      mismatch: false,
      reason: '混合章节且内容信号不足，暂用文档声明方向，待 LLM 审核复核'
    }
  }

  return {
    categoryKey: declared,
    source: 'fallback',
    mixed: false,
    mismatch: false,
    reason: `章节无方向信号，沿用文档声明方向「${DIRECTION_NAMES[declared]}」`
  }
}

export interface DirectionCorrection {
  unitId: string
  title: string
  part: string
  declared: CategoryKey
  final: CategoryKey
  source: DirectionSource
  reason: string
}

/** 生成「文档方向不匹配」校正明细（供 report / UI 展示） */
export function buildDirectionCorrection(
  unitId: string,
  title: string,
  part: string,
  declared: CategoryKey,
  a: DirectionAssignment
): DirectionCorrection | null {
  if (!a.mismatch) return null
  return {
    unitId,
    title,
    part,
    declared,
    final: a.categoryKey,
    source: a.source,
    reason: a.reason
  }
}
