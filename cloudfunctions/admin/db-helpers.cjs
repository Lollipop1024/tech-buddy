'use strict'
// 云函数共享 DB 辅助（抽离自原 parse-handler，供 replaceBundle 等 action 复用）
// docId 字符集：与 docs/data-model.md §1.1 契约一致，允许 ASCII 与中文方向名。
// 新导出约定优先使用 ASCII 类型编码（CategoryKey：frontend/backend/ai/scenario），
// 但保留对历史中文 docId 的兼容，确保新旧数据集方案均可上传、可展示（新旧衔接）。
const DOC_ID_RE = /^[A-Za-z0-9\u4e00-\u9fa5_-]{1,64}$/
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

module.exports = { DOC_ID_RE, BATCH_SIZE, PAGE_SIZE, MAX_PAGES, fetchExisting, runBatch }
