'use strict'
/**
 * parse-handler.cjs —— parse action 的纯逻辑层（不依赖 wx-server-sdk，可离线测试）
 * 依赖通过参数注入：{ docId, docs, questions, downloadFile, parser, now }
 * 流程：校验 → 查文档 → 下载原文 → 解析 → 幂等 upsert → 报告 → 回写状态
 * 错误处理：任一阶段失败返回 { success:false, stage }，不抛异常、不泄漏堆栈。
 */
const DOC_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const BATCH_SIZE = 20
const PAGE_SIZE = 100
const MAX_PAGES = 10

/** 云数据库单次 limit 上限 100，分页取全，避免漏掉既有题目导致重复插入 */
async function fetchExisting(questions, docId) {
  const out = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await questions.where({ docId }).skip(page * PAGE_SIZE).limit(PAGE_SIZE).get()
    out.push(...res.data)
    if (res.data.length < PAGE_SIZE) break
  }
  return out
}

/** 分批写入；单条失败记录后继续，不中断整批（§3.2 容错） */
async function runBatch(items, handler, failed) {
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    await Promise.all(
      items.slice(i, i + BATCH_SIZE).map(async (item) => {
        try {
          await handler(item)
        } catch (e) {
          failed.push(String((e && e.message) || e))
        }
      })
    )
  }
}

async function handleParse({
  docId,
  docs,
  questions,
  downloadFile,
  parser,
  now = Date.now
}) {
  // —— 1. 输入校验：docId 只接受白名单字符，防止路径/注入式取值 ——
  if (typeof docId !== 'string' || !DOC_ID_RE.test(docId)) {
    return { success: false, stage: 'validate', message: 'invalid docId' }
  }

  // —— 2. 文档必须已由 registerDocument 登记，且带 fileID ——
  const docRes = await docs.where({ docId }).limit(1).get()
  if (!docRes.data.length) {
    return { success: false, stage: 'lookup', message: 'document not found' }
  }
  const doc = docRes.data[0]
  if (!doc.fileID) {
    return { success: false, stage: 'lookup', message: 'fileID missing' }
  }

  // —— 3. 下载原文（只按登记的 fileID，不接受客户端传路径）——
  let markdown
  try {
    const fileRes = await downloadFile({ fileID: doc.fileID })
    markdown = fileRes.fileContent.toString('utf8')
  } catch (e) {
    await docs.doc(doc._id).update({
      data: { lastError: 'download failed', updatedAt: now() }
    })
    return { success: false, stage: 'download', message: 'download failed' }
  }

  if (Buffer.byteLength(markdown, 'utf8') > parser.MAX_BYTES) {
    return { success: false, stage: 'size', message: 'document too large' }
  }

  // —— 4. 解析（异常已被 parser 收敛进 report）+ 契约校验 ——
  const { questions: parsed, report } = parser.parseDocument(markdown, {
    fileName: doc.fileName || `${docId}.md`,
    docId
  })

  // 前后端共享 QUESTION_SCHEMA：不合规题目不写库，避免脏数据污染题库
  const valid = []
  const invalid = []
  for (const item of parsed) {
    const check = parser.validateQuestionItem
      ? parser.validateQuestionItem(item)
      : { valid: true }
    if (check.valid) valid.push(item)
    else invalid.push({ id: item.id, errors: check.errors })
  }
  if (invalid.length) {
    report.warnings.push(`契约校验淘汰 ${invalid.length} 条非法题目`)
    console.warn('[parse] invalid items', invalid.slice(0, 5))
  }

  if (report.skipped || valid.length === 0) {
    await docs.doc(doc._id).update({
      data: { status: 'uploaded', questionCount: 0, lastReport: report, updatedAt: now() }
    })
    return { success: false, stage: 'parse', message: 'no questions extracted', data: report }
  }

  // —— 5. 幂等 upsert：命中 id 则更新并回 draft，新增则插入，未出现则保留 ——
  const existing = await fetchExisting(questions, docId)
  const plan = parser.planUpsert(valid, existing)
  const failed = []
  await runBatch(plan.toAdd, (item) => questions.add({ data: item }), failed)
  await runBatch(plan.toUpdate, (item) => questions.doc(item._id).update({ data: item.data }), failed)

  // —— 6. 报告与状态回写 ——
  const finalReport = {
    ...report,
    questionCount: valid.length + plan.toKeep.length,
    contract: { valid: valid.length, invalid: invalid.length },
    upsert: {
      added: plan.toAdd.length,
      updated: plan.toUpdate.length,
      kept: plan.toKeep.length,
      failed: failed.length
    },
    warnings: [
      ...report.warnings,
      ...(failed.length ? [`写入失败 ${failed.length} 条`] : [])
    ]
  }
  await docs.doc(doc._id).update({
    data: {
      status: 'parsed',
      questionCount: finalReport.questionCount,
      lastReport: finalReport,
      lastError: null,
      updatedAt: now()
    }
  })

  return { success: true, data: finalReport }
}

module.exports = { handleParse, fetchExisting, runBatch, DOC_ID_RE, BATCH_SIZE }
