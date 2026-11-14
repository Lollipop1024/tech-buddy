import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { ParseOutput, GenerateOutput, ReviewOutput, ValidationOutput } from '../core/pipeline'
import { runParse, runGenerate, runReview, runValidate } from '../core/pipeline'
import { loadSettings, saveSettings, isLLMConfigured, type LLMSettings } from '../llm/settings'
import type { BundleManifest, BankUnit, Category } from '../../../../shared/src/types'

export type StepKey = 'parse' | 'bank' | 'generate' | 'review' | 'export' | 'settings'

// —— 结构化运行日志 ——
// 每条日志带「阶段 / 级别 / 时间戳 / 可选详情」，便于在 LogPanel 按色调与分组快速定位问题，
// 替代原先的纯文本行。各阶段（解析/生成/审核/导出）均注入细粒度日志，生成/审核更细到单元/逐题。
export type LogPhase = 'parse' | 'generate' | 'review' | 'export' | 'system'
export type LogLevel = 'info' | 'warn' | 'error' | 'debug'
export interface LogEntry {
  id: number
  time: string
  phase: LogPhase
  level: LogLevel
  message: string
  detail?: string
}

// —— 工作区自动持久化（localStorage）——
// 开发期重启 dev server / 刷新 / 关闭标签页后重开，题数据都在；跨会话保留。
// 另提供「导出/导入进度文件」实现真落盘（见 App 侧边栏按钮），可带走、可断点续做。
// 注：logs 为运行期诊断信息，不纳入持久化（刷新后清空不影响题数据）。
const WS_KEY = 'wb-workspace-v1'
interface WorkspaceSnapshot {
  step: StepKey
  markdown: string
  fileName: string
  parseResult: ParseOutput | null
  genResult: GenerateOutput | null
  reviewResult: ReviewOutput | null
  validation: ValidationOutput | null
}
function loadWorkspace(): Partial<WorkspaceSnapshot> | null {
  try {
    const raw = localStorage.getItem(WS_KEY)
    return raw ? (JSON.parse(raw) as Partial<WorkspaceSnapshot>) : null
  } catch {
    return null
  }
}
function saveWorkspace(s: WorkspaceSnapshot) {
  try {
    localStorage.setItem(WS_KEY, JSON.stringify(s))
  } catch {
    // 题量大超出配额时静默忽略（至少配置不丢），仅控制台提示
    console.warn('[workspace] 进度持久化失败：可能超出存储配额，本次进度将不会在刷新后恢复')
  }
}
function clearWorkspace() {
  try {
    localStorage.removeItem(WS_KEY)
  } catch {
    /* ignore */
  }
}

// 题库管理会增删题目：统一重算派生统计，避免 counts 与实际数据漂移导致导出/展示不一致
function recalc(b: BundleManifest): BundleManifest {
  return {
    ...b,
    counts: {
      ...b.counts,
      units: b.bank.length,
      quiz: b.quiz.length,
      media: b.media.length,
      topics: b.topics.length
    }
  }
}

interface AppContextValue {
  step: StepKey
  setStep: (s: StepKey) => void
  markdown: string
  setMarkdown: (m: string, fileName?: string) => void
  fileName: string
  parseResult: ParseOutput | null
  genResult: GenerateOutput | null
  reviewResult: ReviewOutput | null
  validation: ValidationOutput | null
  reasoning: Record<string, string>
  reviewReasoning: string
  running: string | null
  logs: LogEntry[]
  settings: LLMSettings
  doParse: () => void
  doGenerate: (onProgress?: (d: number, t: number) => void) => Promise<void>
  doReview: (onProgress?: (d: number, t: number) => void) => Promise<void>
  doValidate: () => void
  // —— 题库管理（编辑/新增/删除题目、分类维护）——
  updateBankUnit: (unitId: string, patch: Partial<BankUnit>) => void
  addBankUnit: (unit: BankUnit) => void
  deleteBankUnits: (unitIds: string[]) => void
  deleteQuizItems: (ids: string[]) => void
  updateCategories: (categories: Category[]) => void
  updateSettings: (s: LLMSettings) => void
  reset: () => void
  exportProgress: () => WorkspaceSnapshot
  importProgress: (s: Partial<WorkspaceSnapshot>) => void
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: React.ReactNode }) {
  const savedWs = loadWorkspace()
  const [step, setStep] = useState<StepKey>(savedWs?.step ?? 'parse')
  const [markdown, setMd] = useState(savedWs?.markdown ?? '')
  const [fileName, setFileName] = useState(savedWs?.fileName ?? 'unknown.md')
  const [parseResult, setParseResult] = useState<ParseOutput | null>(savedWs?.parseResult ?? null)
  const [genResult, setGenResult] = useState<GenerateOutput | null>(savedWs?.genResult ?? null)
  const [reviewResult, setReviewResult] = useState<ReviewOutput | null>(savedWs?.reviewResult ?? null)
  const [validation, setValidation] = useState<ValidationOutput | null>(savedWs?.validation ?? null)
  const [reasoning, setReasoning] = useState<Record<string, string>>({})
  const [reviewReasoning, setReviewReasoning] = useState<string>('')
  const [running, setRunning] = useState<string | null>(null)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [settings, setSettings] = useState<LLMSettings>(() => loadSettings())

  // 结构化日志：自增 id 保证 key 稳定；函数式更新避免并发写入竞态；上限 200 条避免无限增长
  const logSeq = useRef(0)
  const addLog = useCallback(
    (message: string, opts?: { phase?: LogPhase; level?: LogLevel; detail?: string }) => {
      const entry: LogEntry = {
        id: ++logSeq.current,
        time: new Date().toLocaleTimeString(),
        phase: opts?.phase ?? 'system',
        level: opts?.level ?? 'info',
        message,
        detail: opts?.detail
      }
      setLogs((prev) => [entry, ...prev].slice(0, 200))
    },
    []
  )

  // 任意工作区态变化即写回 localStorage，刷新 / 重启 dev server / 关标签页重开都自动恢复
  useEffect(() => {
    saveWorkspace({ step, markdown, fileName, parseResult, genResult, reviewResult, validation })
  }, [step, markdown, fileName, parseResult, genResult, reviewResult, validation])

  const setMarkdown = (m: string, fn?: string) => {
    setMd(m)
    if (fn) setFileName(fn)
  }

  const doParse = useCallback(async () => {
    if (!markdown.trim()) {
      addLog('请先粘贴或上传 Markdown', { phase: 'parse', level: 'warn' })
      return
    }
    setRunning('解析中…')
    addLog(`开始解析：${fileName}`, { phase: 'parse' })
    // 让出一帧，使 running 状态与进度条先渲染（解析为同步 CPU 计算，避免按钮一闪而过无反馈）
    await new Promise((r) => setTimeout(r, 0))
    try {
      const r = runParse(markdown, { fileName })
      setParseResult(r)
      setGenResult(null)
      setReviewResult(null)
      setValidation(null)
      setReasoning({})
      setReviewReasoning('')
      const pb = r.bundle
      addLog(
        `解析完成：bank=${pb.counts.units} quiz=${pb.counts.quiz} skipped=${pb.counts.skipped}`,
        { phase: 'parse', level: pb.counts.skipped > 0 ? 'warn' : 'info' }
      )
      // bank → quiz 映射统计：多少单元成功生成练习题、多少跳过
      addLog(
        `bank→quiz 映射：${pb.counts.units} 个单元中 ${pb.counts.quiz} 个生成练习题、${pb.counts.skipped} 个跳过`,
        { phase: 'parse' }
      )
      // 逐 skipped 单元原因（便于定位为何没出题）；过多时只列前 30 条 + 汇总，避免刷屏
      if (pb.skipped.length) {
        const bankById = new Map(pb.bank.map((u) => [u.unitId, u]))
        const head = pb.skipped.slice(0, 30)
        for (const s of head) {
          const stem = bankById.get(s.unitId)?.stem
          addLog(`skipped 单元 ${s.unitId}：${s.reason}`, {
            phase: 'parse',
            level: 'warn',
            detail: stem ? `题干：${String(stem).split('\n')[0].slice(0, 80)}` : undefined
          })
        }
        if (pb.skipped.length > head.length) {
          addLog(
            `… 其余 ${pb.skipped.length - head.length} 个 skipped 单元省略（可在导出 JSON 的 bank.skipped 查看完整列表）`,
            { phase: 'parse', level: 'warn' }
          )
        }
      }
      // 解析后先进入「题库管理」，让用户确认/编辑题目后再生成练习题
      setStep('bank')
    } catch (e) {
      addLog(`解析失败：${(e as Error).message}`, { phase: 'parse', level: 'error' })
    } finally {
      setRunning(null)
    }
  }, [markdown, fileName, addLog])

  const doGenerate = useCallback(
    async (onProgress?: (d: number, t: number) => void) => {
      if (!parseResult) return
      setRunning('生成练习题…')
      setReasoning({})
      const total = parseResult.bundle.quiz.length
      addLog(
        `开始生成：${total} 题，并发上限 ${settings.concurrency || 6}，模式=${isLLMConfigured(settings) ? 'LLM' : '规则版'}`,
        { phase: 'generate' }
      )
      try {
        const r = await runGenerate(
          parseResult.bundle,
          settings,
          onProgress,
          // onStream：实时把推理写进 reasoning 状态（供 UI 实时展示）
          (unitId, _content, reason) => {
            setReasoning((prev) => ({ ...prev, [unitId]: reason }))
          },
          // onPartial：增量更新 genResult.bundle 预览（边生成边返回）
          (partialBundle) => {
            setGenResult((prev) =>
              prev
                ? { ...prev, bundle: partialBundle }
                : { bundle: partialBundle, usedLLM: true, errors: [], errorsDetail: [] }
            )
          },
          // onLog：生成层（逐单元）日志回调，自动带 generate 阶段标签
          (message, opts) => addLog(message, { phase: 'generate', ...opts })
        )
        setGenResult(r)
        addLog(`生成完成：模式=${r.usedLLM ? 'LLM' : '规则版'} 错误=${r.errors.length}`, {
          phase: 'generate',
          level: r.errors.length ? 'warn' : 'info'
        })
        r.errors.forEach((e) => addLog('  · ' + e, { phase: 'generate', level: 'warn' }))
        // 将各题推理摘要写入日志（debug 级，便于追踪模型判断依据但不刷屏）
        const rk = Object.entries(reasoning)
        if (rk.length) {
          const show = rk.length > 15 ? rk.slice(0, 10) : rk
          show.forEach(([uid, txt]) =>
            addLog(`推理·${uid}：${txt.slice(0, 120)}`, { phase: 'generate', level: 'debug' })
          )
          if (rk.length > 15) addLog(`… 其余 ${rk.length - 10} 题推理详见「模型推理过程」卡片`, { phase: 'generate' })
        }
        setStep('review')
      } catch (e) {
        const errName = e instanceof Error ? e.name : 'Error'
        addLog(`生成失败 [${errName}]：${(e as Error).message}`, { phase: 'generate', level: 'error' })
      } finally {
        setRunning(null)
      }
    },
    [parseResult, settings, addLog]
  )

  const doReview = useCallback(async (onProgress?: (d: number, t: number) => void) => {
    if (!genResult) return
    setRunning('LLM 审核中…')
    setReviewReasoning('')
    const total = genResult.bundle.quiz.length
    addLog(`开始审核：${total} 题`, { phase: 'review' })
    try {
      const r = await runReview(
        genResult.bundle,
        settings,
        onProgress,
        // onLog：审核层（逐题 verdict）日志回调，自动带 review 阶段标签
        (message, opts) => addLog(message, { phase: 'review', ...opts }),
        // onReasoning：审核层（整批）推理实时上屏
        (text) => setReviewReasoning(text)
      )
      setReviewResult(r)
      // 审核环节可能修正了混合章节题的方向归属：把修正后的 Bundle 写回，
      // 让④校验与导出使用同一份已修正数据（bank/quiz/topics 保持一致）
      if (r.bundle !== genResult.bundle) {
        setGenResult((prev) => (prev ? { ...prev, bundle: r.bundle } : prev))
        addLog(`方向归属已修正并回写：${r.directionReviews.filter((d) => d.applied).length} 题`, { phase: 'review' })
      }
      const pass = r.reviews.filter((x) => x.verdict === 'pass').length
      const warn = r.reviews.filter((x) => x.verdict === 'warn').length
      const fail = r.reviews.filter((x) => x.verdict === 'fail').length
      addLog(`审核完成：pass=${pass} warn=${warn} fail=${fail} 模式=${r.usedLLM ? 'LLM' : '跳过(未配置)'}`, {
        phase: 'review',
        level: fail > 0 ? 'warn' : 'info'
      })
      r.errors.forEach((e) => addLog('  · ' + e, { phase: 'review', level: 'warn' }))
      // 结构化明细同样进日志，便于定位（类型 + 信息）
      r.errorsDetail.forEach((e) => addLog(`  · [${e.kind}] ${e.message}`, { phase: 'review', level: 'warn' }))
    } catch (e) {
      // 记录错误类型 + 信息，便于定位（如 LLMRequestError / TypeError 等）
      const errName = e instanceof Error ? e.name : 'Error'
      addLog(`审核失败 [${errName}]：${(e as Error).message}`, { phase: 'review', level: 'error' })
    } finally {
      setRunning(null)
    }
  }, [genResult, settings, addLog])

  const doValidate = useCallback(async () => {
    if (!genResult) return
    setRunning('校验中…')
    // 让出一帧，使 running 状态与进度条先渲染（校验为同步计算）
    await new Promise((r) => setTimeout(r, 0))
    try {
      const v = runValidate(genResult.bundle)
      // 写回 state，④ 校验面板才能展示结果 / 错误明细（此前只写日志，面板恒为空）
      setValidation(v)
      addLog(`校验：${v.valid ? '通过' : `失败 ${v.errors.length} 项`}`, {
        phase: 'export',
        level: v.valid ? 'info' : 'warn'
      })
      v.errors.forEach((e) => addLog('  · ' + e, { phase: 'export', level: 'warn' }))
    } finally {
      setRunning(null)
    }
  }, [genResult, addLog])

  // —— 题库管理：同时作用于 parseResult 与 genResult 的 bundle，保证两侧数据一致 ——
  const mutateBundles = useCallback((fn: (b: BundleManifest) => BundleManifest) => {
    setParseResult((prev) => (prev ? { ...prev, bundle: fn(prev.bundle) } : prev))
    setGenResult((prev) => (prev ? { ...prev, bundle: fn(prev.bundle) } : prev))
    // 题目变更后校验结果失效，清空以免展示过期的「已通过」
    setValidation(null)
  }, [])

  const updateBankUnit = useCallback(
    (unitId: string, patch: Partial<BankUnit>) => {
      mutateBundles((b) =>
        recalc({ ...b, bank: b.bank.map((u) => (u.unitId === unitId ? { ...u, ...patch } : u)) })
      )
      addLog(`已更新题目 ${unitId}`, { phase: 'system' })
    },
    [mutateBundles, addLog]
  )

  const addBankUnit = useCallback(
    (unit: BankUnit) => {
      mutateBundles((b) => recalc({ ...b, bank: [...b.bank, unit] }))
      addLog(`已新增题目 ${unit.unitId}`, { phase: 'system' })
    },
    [mutateBundles, addLog]
  )

  const deleteBankUnits = useCallback(
    (unitIds: string[]) => {
      const set = new Set(unitIds)
      mutateBundles((b) =>
        recalc({
          ...b,
          bank: b.bank.filter((u) => !set.has(u.unitId)),
          // 题目删除后，其派生练习题与 skipped 记录一并清理，避免悬挂引用
          quiz: b.quiz.filter((q) => !set.has(q.unitId)),
          skipped: b.skipped.filter((s) => !set.has(s.unitId))
        })
      )
      addLog(`已删除 ${unitIds.length} 道题目`, { phase: 'system', level: 'warn' })
    },
    [mutateBundles, addLog]
  )

  const deleteQuizItems = useCallback(
    (ids: string[]) => {
      const set = new Set(ids)
      mutateBundles((b) => recalc({ ...b, quiz: b.quiz.filter((q) => !set.has(q.id)) }))
      addLog(`已删除 ${ids.length} 道练习题`, { phase: 'system', level: 'warn' })
    },
    [mutateBundles, addLog]
  )

  const updateCategories = useCallback(
    (categories: Category[]) => {
      mutateBundles((b) => ({ ...b, categories }))
      addLog('分类已更新', { phase: 'system' })
    },
    [mutateBundles, addLog]
  )

  const updateSettings = useCallback(
    (s: LLMSettings) => {
      setSettings(s)
      saveSettings(s)
      addLog('LLM 配置已保存', { phase: 'system' })
    },
    [addLog]
  )

  const reset = useCallback(() => {
    setParseResult(null)
    setGenResult(null)
    setReviewResult(null)
    setValidation(null)
    setReasoning({})
    setReviewReasoning('')
    setStep('parse')
    clearWorkspace()
    addLog('已重置流水线', { phase: 'system' })
  }, [addLog])

  // 导出当前工作区快照（供「保存进度」落盘为文件）
  const exportProgress = useCallback(
    (): WorkspaceSnapshot => ({
      step,
      markdown,
      fileName,
      parseResult,
      genResult,
      reviewResult,
      validation
    }),
    [step, markdown, fileName, parseResult, genResult, reviewResult, validation]
  )

  // 从进度文件恢复（导入后 useEffect 会自动写回 localStorage）
  const importProgress = useCallback(
    (s: Partial<WorkspaceSnapshot>) => {
      if (s.step) setStep(s.step)
      if (typeof s.markdown === 'string') setMd(s.markdown)
      if (typeof s.fileName === 'string') setFileName(s.fileName)
      if (s.parseResult !== undefined) setParseResult(s.parseResult)
      if (s.genResult !== undefined) setGenResult(s.genResult)
      if (s.reviewResult !== undefined) setReviewResult(s.reviewResult)
      if (s.validation !== undefined) setValidation(s.validation)
      addLog('已从进度文件恢复', { phase: 'system' })
    },
    [addLog]
  )

  const value: AppContextValue = {
    step,
    setStep,
    markdown,
    setMarkdown,
    fileName,
    parseResult,
    genResult,
    reviewResult,
    validation,
    reasoning,
    reviewReasoning,
    running,
    logs,
    settings,
    doParse,
    doGenerate,
    doReview,
    doValidate,
    updateBankUnit,
    addBankUnit,
    deleteBankUnits,
    deleteQuizItems,
    updateCategories,
    updateSettings,
    reset,
    exportProgress,
    importProgress
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp(): AppContextValue {
  const c = useContext(AppContext)
  if (!c) throw new Error('useApp must be used within AppProvider')
  return c
}
