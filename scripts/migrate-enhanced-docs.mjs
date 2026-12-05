'use strict'
/**
 * 增强版题库文档迁移：把旧写法转成符合 docs/content-authoring-spec.md 的结构。
 *
 * 转换只改结构标记与标题层级，不改任何一句正文：
 * - `### 追问：xxx` / `#### 追问：xxx` → `::: followup { "title": "xxx" }`
 * - 紧随其后的 `**追问答案：**` 标签行删除（正文从下一行开始）
 * - 下一个标题或题尾分隔线之前补独立 `:::` 闭合
 * - 案例型 H2 标题补问号，使其被问答型 profile 正确识别为题目
 * - 导航/附录/子节标题降级到非题目层级，消除「看似题目但解析跳过」的层级混乱
 *
 * 原文先备份到 scripts/_gen/enhanced-backup，便于逐字比对与回滚。
 * 用法：node scripts/migrate-enhanced-docs.mjs [--write]
 * 不带 --write 时只做演练并输出统计，不改动源文件。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SOURCE_DIR = process.env.INTERVIEW_SOURCE_DIR || 'C:/Users/Lollipop/Nutstore/1/Lollipop/面试'
const BACKUP_DIR = path.join(ROOT, 'scripts', '_gen', 'enhanced-backup')
const WRITE = process.argv.includes('--write')

const TARGETS = [
  { file: '1.前端-增强版.md', profile: 'part' },
  { file: '2.后端-增强版.md', profile: 'part' },
  { file: '3.AI-增强版.md', profile: 'chapter' },
  { file: '4.场景题-增强版.md', profile: 'part' }
]

/** 追问标题：兼容 3~6 级标题、中文/英文冒号、可选空白 */
const FOLLOWUP_TITLE = /^(#{3,6})\s+追问\s*[:：]\s*(.+?)\s*$/
/** 旧写法的答案标签：只在追问块开头跳过空行后的第一条 */
const ANSWER_LABEL = /^\*\*追问答案\s*[：:]\*\*\s*$/
/** 任意标题行：追问块的硬边界 */
const ANY_HEADING = /^#{1,6}\s+/
/** 围栏：内部标题与分隔线不参与块边界判断 */
const FENCE = /^\s{0,3}(`{3,}|~{3,})/
/** 题尾分隔线：独占一行时先闭合追问块 */
const DIVIDER = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/

/** 与解析器 isQuestionLike 同口径：判断标题是否会被问答型 profile 识别为题目 */
function isQuestionLike(text) {
  const value = String(text)
    .replace(/^\uFEFF/, '')
    .replace(/[\u3000\u00A0]/g, ' ')
    .replace(/^[🔥⚠️📌💡🚀\s#*_`~]+/u, '')
    .replace(/[🔥⚠️📌💡🚀\s#*_`~]+$/u, '')
    .trim()
  return /[？?]$/.test(value) || /^(请|如何|什么|为什么|哪些|描述|说说|说下|讲下|聊聊|介绍一下)/.test(value)
}

/**
 * 按 profile 规范化标题层级，只处理会被解析器误判或跳过的标题。
 * - part：文档标题保留；附录/索引 H1 降为 H3；案例型 H2 补问号；非题目 H2 降为 H3
 * - chapter：目录/附录 H2 与无编号 H3 降为 H4，避开题目层级 entryLevel=3
 * @param {string} line - 标题行
 * @param {'part'|'chapter'} profile - 文档 profile
 * @param {object} state - 转换状态（是否已见到文档标题/章节）
 * @returns {string} 规范化后的标题行
 */
function normalizeHeading(line, profile, state) {
  const matched = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
  if (!matched) return line
  const level = matched[1].length
  const text = matched[2]

  if (profile === 'part') {
    if (level === 1) {
      if (/^第[一二三四五六七八九十百]+部分[：:]/.test(text)) {
        state.seenSection = true
        return line
      }
      if (!state.seenDocumentTitle) {
        state.seenDocumentTitle = true
        return line
      }
      return `### ${text}`
    }
    if (level === 2 && state.seenSection && !isQuestionLike(text)) {
      // 带序号的是案例题，补问号即可成为题目；无序号的是导航节，降级到正文层级。
      return /^\d+[.、]/.test(text) ? `## ${text}？` : `### ${text}`
    }
    return line
  }

  if (profile === 'chapter') {
    if (level === 2) {
      if (/^[一二三四五六七八九十百]+、/.test(text)) {
        state.seenSection = true
        return line
      }
      return `#### ${text}`
    }
    if (level === 3 && state.seenSection && !/^\d+(?:\.\d+)+\s/.test(text)) {
      return `#### ${text}`
    }
  }
  return line
}

/**
 * 转换单篇文档的追问写法与标题层级。
 * @param {string} text - Markdown 原文
 * @param {'part'|'chapter'} profile - 文档 profile，决定题目层级
 * @returns {{ text: string, converted: number, headings: number }} 转换后文本、追问块数、标题调整数
 */
export function convertEnhancedDocument(text, profile = 'part') {
  const lines = String(text).split(/\r?\n/)
  const output = []
  let inFence = false
  let fenceChar = ''
  let inFollowup = false
  let justOpened = false
  let converted = 0
  let headings = 0
  const state = { seenDocumentTitle: false, seenSection: false }

  /** 统一出口：标题按 profile 规范化，其余行逐字保留 */
  const push = (line) => {
    const normalized = normalizeHeading(line, profile, state)
    if (normalized !== line) headings += 1
    output.push(normalized)
  }

  for (const line of lines) {
    const trimmed = line.trim()

    // 围栏内逐字保留：代码块里的 ### / --- 不是结构标记。
    const fence = FENCE.exec(line)
    if (fence) {
      if (!inFence) {
        inFence = true
        fenceChar = fence[1][0]
      } else if (fence[1][0] === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      output.push(line)
      continue
    }
    if (inFence) {
      output.push(line)
      continue
    }

    const followup = FOLLOWUP_TITLE.exec(line)
    if (followup && !inFollowup) {
      inFollowup = true
      justOpened = true
      converted += 1
      // 用标准 JSON 承载 meta，标题含引号时也能被 parseBlockMeta 正确解析。
      output.push(`::: followup { "title": ${JSON.stringify(followup[2].trim())} }`)
      continue
    }

    // 块开头跳过空行后的旧答案标签；其余正文逐字保留。
    if (inFollowup && justOpened) {
      if (!trimmed) {
        push(line)
        continue
      }
      justOpened = false
      if (ANSWER_LABEL.test(trimmed)) continue
    }

    // 标题或分隔线意味着追问正文结束，先闭合再处理当前行。
    if (inFollowup && (ANY_HEADING.test(line) || DIVIDER.test(line))) {
      output.push(':::')
      inFollowup = false
    }
    push(line)
  }
  if (inFollowup) output.push(':::')

  return { text: output.join('\n'), converted, headings }
}

function main() {
  if (WRITE) fs.mkdirSync(BACKUP_DIR, { recursive: true })
  for (const { file, profile } of TARGETS) {
    const filePath = path.join(SOURCE_DIR, file)
    if (!fs.existsSync(filePath)) {
      console.error(`[SKIP] 源文件不存在：${filePath}`)
      continue
    }
    const before = fs.readFileSync(filePath, 'utf8')
    const { text, converted, headings } = convertEnhancedDocument(before, profile)
    const oldBlocks = (before.match(/^#{3,6}\s+追问\s*[:：]/gm) || []).length
    const newBlocks = (text.match(/^::: followup /gm) || []).length
    const closes = (text.match(/^:::$/gm) || []).length
    console.log(`${file}: 追问 ${oldBlocks} → 块 ${newBlocks}，闭合 ${closes}，标题调整 ${headings}`)
    if (!WRITE) continue
    fs.writeFileSync(path.join(BACKUP_DIR, file.replace(/\.md$/, '.md.bak')), before)
    fs.writeFileSync(filePath, text)
  }
  console.log(WRITE ? `已写入源文件；备份位于 ${BACKUP_DIR}` : '演练模式（未写入，加 --write 生效）')
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) main()
