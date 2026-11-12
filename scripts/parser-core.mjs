// ESM 适配层：本地 CLI / 测试继续 import 'parser-core.mjs'，
// 实际源码只有 scripts/parser-core.cjs 一份（云函数直接 require 同一份）。
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const core = require('./parser-core.cjs')

export const {
  MAX_BYTES,
  PATTERNS,
  normalizeDocId,
  buildId,
  inferJobRole,
  preprocess,
  classify,
  detectQuestionLine,
  parseDocument,
  extractQuestions,
  planUpsert,
  QUESTION_SCHEMA,
  validateQuestionItem
} = core
