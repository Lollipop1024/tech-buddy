// 流水线编排：解析 → 题目生成（LLM / 规则版） → LLM 审核 → 校验 → 导出两类 JSON。
import type { BundleManifest } from '../../../../shared/src/types'
import { markdownToBundle } from '../../../../shared/src/bundle-adapter'
import { selfCheck } from '../../../../shared/src/quiz-gen'
import { validateExportBundle } from '../../../../shared/src/validate'
import { generateQuizForBundle } from '../llm/generateQuiz'
import type { LLMError } from '../llm/client'
import { reviewQuizForBundle, applyDirectionCorrections, type ReviewItem, type DirectionReview } from '../llm/reviewQuiz'
import { isLLMConfigured, type LLMSettings } from '../llm/settings'

export interface ParseOutput {
  bundle: BundleManifest
  report: any
  questions: any[]
}

export function runParse(markdown: string, options: { fileName?: string; docId?: string; jobRole?: string } = {}): ParseOutput {
  const { bundle, report, questions } = markdownToBundle(markdown, options)
  return { bundle, report, questions }
}

export interface GenerateOutput {
  bundle: BundleManifest
  usedLLM: boolean
  errors: string[]
  // 结构化失败明细，供 UI 分类展示「错误类型 / 错误信息 / 相关上下文」
  errorsDetail: LLMError[]
}

export async function runGenerate(
  bundle: BundleManifest,
  settings: LLMSettings,
  onProgress?: (done: number, total: number) => void,
  onStream?: (unitId: string, content: string, reasoning: string) => void,
  onPartial?: (partialBundle: BundleManifest) => void,
  onLog?: (message: string, opts?: { level?: 'info' | 'warn' | 'error' | 'debug'; detail?: string }) => void
): Promise<GenerateOutput> {
  const res = await generateQuizForBundle(bundle, settings, onProgress, onStream, onPartial, onLog)
  const errs = selfCheck(res.bundle)
  return {
    bundle: res.bundle,
    usedLLM: res.usedLLM,
    errors: [...res.errors, ...errs.map((e) => `自检：${e}`)],
    // 生成层错误 + 自检错误合并为结构化明细；自检归入 validate 类型
    errorsDetail: [
      ...res.errorsDetail,
      ...errs.map((e) => ({ kind: 'validate' as const, message: e }))
    ]
  }
}

export interface ReviewOutput {
  reviews: ReviewItem[]
  usedLLM: boolean
  errors: string[]
  // 结构化失败明细，供 UI 分类展示「错误类型 / 错误信息 / 相关上下文」
  errorsDetail: LLMError[]
  /** LLM 对混合章节题的方向校验/修正明细 */
  directionReviews: DirectionReview[]
  /** 分级汇总（S1/S2/S3 处置计数） */
  summary?: {
    pass: number
    warn: number
    failFixable: number
    failBlocking: number
    autoFixed: number
    rolledBack: number
  }
  /** 导出闸门：存在未处理 S3 阻断时 canExport=false */
  gate?: { canExport: boolean; blockingIds: string[] }
  /** 应用方向修正后的 Bundle（无修正时与输入同一对象） */
  bundle: BundleManifest
}

export async function runReview(
  bundle: BundleManifest,
  settings: LLMSettings,
  onProgress?: (done: number, total: number) => void,
  onLog?: (message: string, opts?: { level?: 'info' | 'warn' | 'error' | 'debug'; detail?: string }) => void,
  onReasoning?: (text: string) => void
): Promise<ReviewOutput> {
  const res = await reviewQuizForBundle(bundle, settings, onProgress, onLog, onReasoning)
  const { bundle: corrected } = applyDirectionCorrections(bundle, res.directionReviews)
  return {
    reviews: res.reviews,
    usedLLM: res.usedLLM,
    errors: res.errors,
    errorsDetail: res.errorsDetail,
    directionReviews: res.directionReviews,
    summary: res.summary,
    gate: res.gate,
    bundle: corrected
  }
}

export interface ValidationOutput {
  valid: boolean
  errors: string[]
}

export function runValidate(bundle: BundleManifest): ValidationOutput {
  // ④ 是「校验与导出」步骤，走导出闸门：占位题（** / 固定 A）不得作为成品导出
  return validateExportBundle(bundle)
}

/** 导出两类数据：题库 JSON（保真阅读层）+ 练习题 JSON（生成层），对齐“云端接收两类数据”的契约 */
export function buildExports(bundle: BundleManifest) {
  const bankJson = {
    schemaVersion: bundle.schemaVersion,
    docId: bundle.docId,
    sourceFile: bundle.sourceFile,
    sourceHash: bundle.sourceHash,
    categories: bundle.categories,
    topics: bundle.topics,
    media: bundle.media,
    bank: bundle.bank,
    skipped: bundle.skipped,
    counts: {
      units: bundle.counts.units,
      skipped: bundle.counts.skipped,
      topics: bundle.counts.topics,
      media: bundle.counts.media,
      dropped: bundle.counts.dropped
    }
  }
  const quizJson = {
    schemaVersion: bundle.schemaVersion,
    docId: bundle.docId,
    quiz: bundle.quiz,
    counts: { quiz: bundle.counts.quiz }
  }
  return { bankJson, quizJson, bundleJson: bundle }
}

/**
 * 媒体资产解析：尝试下载 sourceUrl 探测 bytes / mime，回填到 media 资产元数据。
 * 容错：离线 / 网络不可达 / 非图片时保留 sourceUrl，不阻塞主流程。
 * 真实二进制由云端按 assetId 存储（见 docs/data-model.md §3 媒体层），本步仅完善元数据；
 * 图片原始宽高由云端在存储时回填（解析期无 IO，先给 1x1 占位过校验）。
 * @param bundle - 解析产出的 Bundle（含 media[] 与 sourceUrl）
 * @returns 回填元数据后的 Bundle
 */
export async function resolveBundleMedia(bundle: BundleManifest): Promise<BundleManifest> {
  if (!bundle.media || bundle.media.length === 0) return bundle
  const media = await Promise.all(
    bundle.media.map(async (m: any) => {
      if (m.sourceUrl && (m.bytes ?? 0) <= 0) {
        try {
          const res = await fetch(m.sourceUrl)
          if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer())
            const mime = res.headers.get('content-type') || m.mime
            return { ...m, bytes: buf.length, mime }
          }
        } catch {
          // 离线 / 网络不可达：保留 sourceUrl，运行时由云端按 assetId 提供
        }
      }
      return m
    })
  )
  return { ...bundle, media }
}
