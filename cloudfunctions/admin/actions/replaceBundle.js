'use strict'
/**
 * replaceBundle —— 整包替换某文档题库（解析收敛后：admin-tool 导出 bundle 上传）
 * 不依赖 wx-server-sdk，依赖通过 ctx 注入（docs, questions）。
 * 流程：校验 docId/bundle → 登记/更新文档（含整包 bundle）→ 删除旧 questions → 批量插入新 questions → 报告
 * 安全：写操作，由 index.js 统一鉴权（isAdmin）。
 *
 * 与已下线的 parse action 的区别：parse 走「下载 md → 云端解析 → 增量 upsert」；
 * replaceBundle 走「直接接收已解析的 bundle → 整包覆盖」，云端不再解析。
 */
const { fetchExisting, runBatch, DOC_ID_RE } = require('../db-helpers.cjs')

/**
 * bundle 结构轻量校验：确保可安全整包写库（详细契约校验在 admin-tool 端由 validateBundle 完成）
 * 导出闸门：解析产物里的占位题（method=placeholder，正确项常为 ** 且固定 A）不得落库，
 * 必须先在 admin-tool 执行②生成练习题替换，避免脏题进入正式题库。
 */
function isValidBundle(bundle) {
  if (!bundle || typeof bundle !== 'object') return false
  if (typeof bundle.sourceHash !== 'string') return false
  if (!Array.isArray(bundle.quiz)) return false
  return bundle.quiz.every(
    (q) =>
      q &&
      typeof q.id === 'string' &&
      typeof q.stem === 'string' &&
      Array.isArray(q.options) &&
      Array.isArray(q.answerKeys) &&
      !(q.generation && q.generation.method === 'placeholder')
  )
}

/** 把 bundle.quiz（练习题）映射为与云端 questions 集合兼容的扁平题目（保留 answer 文本便于展示/判分） */
function toQuestionItem(q, docId, index = 0) {
  const correct = q.options.find((o) => q.answerKeys.includes(o.key))
  return {
    id: q.id,
    docId,
    unitId: q.unitId,
    question: q.stem,
    // 与 QuestionItem 契约对齐：管理台详情页读 title/content/order，缺失会显示空白
    title: q.stem,
    content: q.stem,
    order: typeof q.order === 'number' ? q.order : index,
    options: q.options,
    answer: correct ? correct.text : '',
    answerKeys: q.answerKeys,
    kind: q.kind,
    type: q.kind, // 兼容旧字段
    difficulty: q.difficulty || 'medium',
    tags: q.tags || [],
    // 上传即草稿：题目与文档状态联动，发布后才公开（listPublishedQuestions 仅取 published）
    status: 'draft',
    generation: q.generation || null
  }
}

async function replaceBundle(event, ctx) {
  const bundle = event.bundle
  const docId = (bundle && bundle.docId) || event.docId
  if (typeof docId !== 'string' || !DOC_ID_RE.test(docId)) {
    return { success: false, message: 'invalid docId' }
  }
  if (!isValidBundle(bundle)) {
    return { success: false, message: 'invalid bundle' }
  }

  const { questions, docs } = ctx
  const now = Date.now()
  const items = bundle.quiz.map((q, i) => toQuestionItem(q, docId, i))

  // 1. 登记 / 更新文档元数据（含整包 bundle，便于完整回放与未来下载注入）
  const exist = await docs.where({ docId }).limit(1).get()
  const docUpdate = {
    fileName: bundle.sourceFile || `${docId}.md`,
    // 上传后为草稿（uploaded），需在题库管理「发布」后才被小程序题库查询使用
    status: 'uploaded',
    questionCount: items.length,
    sourceHash: bundle.sourceHash,
    bundle,
    lastReport: { counts: bundle.counts || null, questionCount: items.length, ts: now },
    updatedAt: now
  }
  if (exist.data.length) {
    await docs.doc(exist.data[0]._id).update({ data: docUpdate })
  } else {
    await docs.add({
      data: { docId, displayName: bundle.sourceFile || `${docId}.md`, category: '', ...docUpdate, createdAt: now }
    })
  }

  // 2. 整包替换：先删旧，再插入新（bundle 为某文档全部题目，不在 bundle 中的旧题应被移除）
  const existing = await fetchExisting(questions, docId)
  const failed = []
  if (existing.length) {
    await runBatch(existing, (item) => questions.doc(item._id).remove(), failed)
  }
  await runBatch(
    items.map(({ _id, ...q }) => q),
    (item) => questions.add({ data: item }),
    failed
  )

  return {
    success: true,
    data: {
      docId,
      sourceHash: bundle.sourceHash,
      removed: existing.length,
      added: items.length,
      failed: failed.length
    }
  }
}

module.exports = { replaceBundle, isValidBundle, toQuestionItem }
