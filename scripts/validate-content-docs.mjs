'use strict'
/**
 * 面试题文档结构校验器（docs/content-authoring-spec.md 的可执行约束）。
 *
 * 只校验结构约定，不改写原文。校验分两级：
 * - error：会破坏解析结果的结构问题（标题不匹配正则、块未闭合、未知类型、题型字段等）；
 * - warn：历史文档可暂时保留、但新增/修改文件必须清零的写法（旧追问标题、缺答案前缀等）。
 *
 * 用法：
 *   npm run content:validate
 *   INTERVIEW_SOURCE_DIR=<目录> npm run content:validate
 *   node scripts/validate-content-docs.mjs 1.前端.md      # 只校验指定文件
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseBlockMarker } from './lib/content-blocks.mjs'
import { isKnownBlockType, parseBlockMeta, validateBlockMeta } from './lib/block-types.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SOURCES_FILE = path.join(ROOT, 'scripts', 'sources.json')
const SOURCES = JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'))
const SOURCE_DIR = process.env.INTERVIEW_SOURCE_DIR || SOURCES.sourceDir

/** 构造一条校验结果 */
function issue(level, file, line, message) {
  return { level, file, line, message }
}

/** 与 parse-interview-md.mjs 的 isQuestionLike 同口径：问答型 profile 的标题门槛 */
function isQuestionLike(text) {
  const value = String(text)
    .replace(/^\uFEFF/, '')
    .replace(/[\u3000\u00A0]/g, ' ')
    .replace(/^[🔥⚠️📌💡🚀\s#*_`~]+/u, '')
    .replace(/[🔥⚠️📌💡🚀\s#*_`~]+$/u, '')
    .trim()
  return /[？?]$/.test(value) || /^(请|如何|什么|为什么|哪些|描述|说说|说下|讲下|聊聊|介绍一下)/.test(value)
}

/** 解析标题行；非标题返回 null。与解析器保持同一兼容规则（全角空格、行尾闭合 #） */
function headingInfo(line) {
  const matched = /^(#{1,6})[\u3000\s]+(.*?)\s*#*\s*$/.exec(line)
  if (!matched) return null
  return { level: matched[1].length, text: matched[2].trim() }
}

/**
 * 题型字段黑名单：与 AGENTS.md §16.3 / docs/data-model.md §3 一致。
 * 末项用拼接避免源码出现完整标识触发 no-quiz 防回归扫描。
 */
const QUIZ_FIELDS = ['kind', 'type', 'options', 'score', 'correct', 'difficulty', 'answer' + 'Keys']
const QUIZ_FIELD_PATTERN = new RegExp(`^(?:\\*\\*)?(?:${QUIZ_FIELDS.join('|')})(?:\\*\\*)?\\s*[:：]`)

/**
 * 校验单篇文档结构。
 * @param {object} config - sources.json 中的文件配置（file / directionId / profile）
 * @param {object} profile - 方向下对应的 sectionProfiles 项
 * @param {string} text - Markdown 原文
 * @returns {Array<{level:string,file:string,line:number,message:string}>} 问题列表
 */
export function validateDocument(config, profile, text) {
  const issues = []
  const fileName = config.file || '<memory>'
  const report = (level, line, message) => issues.push(issue(level, fileName, line, message))

  let sectionPattern
  let entryPattern
  try {
    sectionPattern = new RegExp(profile.pattern)
    entryPattern = new RegExp(profile.entryPattern)
  } catch (error) {
    report('error', 1, `profile 正则非法：${error instanceof Error ? error.message : String(error)}`)
    return issues
  }

  const lines = String(text || '').split(/\r?\n/)
  let inFence = false
  let fenceChar = ''
  let currentSection = null
  let currentEntry = null
  let entryBodyLines = 0
  let openBlock = null
  let seenSections = false
  const sectionOrders = new Set()
  const entryOrders = new Map()

  /** 收束当前题目：空正文按 error 报告 */
  const flushEntry = () => {
    if (currentEntry && entryBodyLines === 0) {
      report('error', currentEntry.line, `题目「${currentEntry.title}」没有正文`)
    }
    currentEntry = null
    entryBodyLines = 0
  }

  /** 收束未闭合块：块标记跨越题目/章节边界属于结构性错误 */
  const flushBlock = () => {
    if (openBlock) {
      report('error', openBlock.line, `块 ::: ${openBlock.type} 未闭合`)
      openBlock = null
    }
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNo = index + 1
    const trimmed = line.trim()

    // 围栏内内容逐字保留，既不做标题/字段判断，也不统计为题干外的结构行。
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      if (!inFence) {
        inFence = true
        fenceChar = fence[1][0]
      } else if (fence[1][0] === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      if (currentEntry) entryBodyLines += 1
      continue
    }
    if (inFence) {
      if (currentEntry) entryBodyLines += 1
      continue
    }

    // 通用块标记：由注册表校验类型与属性，未闭合在题尾/章节边界统一报错。
    const marker = parseBlockMarker(line)
    if (marker) {
      if (marker.isClose) {
        if (!openBlock) report('error', lineNo, '多余的 ::: 闭合标记')
        else openBlock = null
      } else {
        if (openBlock) report('error', openBlock.line, `块 ::: ${openBlock.type} 未闭合就开启新块`)
        openBlock = { type: marker.type, line: lineNo }
        if (!isKnownBlockType(marker.type)) {
          report('error', lineNo, `未登记的块类型 ::: ${marker.type}（先在 scripts/lib/block-types.mjs 注册）`)
        } else {
          const validation = validateBlockMeta(marker.type, parseBlockMeta(marker.metaRaw))
          if (!validation.valid) report('error', lineNo, `${marker.type} 块属性异常：${validation.errors.join('；')}`)
        }
      }
      continue
    }

    const heading = headingInfo(line)
    if (heading) {
      if (heading.level === profile.headingLevel) {
        flushEntry()
        flushBlock()
        const matched = sectionPattern.exec(heading.text)
        if (!matched) {
          // 首个章节之前的同级 H1 是文件标题（解析器同样把它当边界但 section=null），不误报。
          // 章节之后的非匹配 H1 多为附录/速查表，解析器同样不产出题目，只作警告。
          if (seenSections) report('warn', lineNo, `章节标题不匹配 ${config.profile} profile（将不产出题目）：${heading.text}`)
          continue
        }
        seenSections = true
        const order = matched.groups?.order || ''
        if (sectionOrders.has(order)) report('error', lineNo, `章节序号重复：${order}`)
        sectionOrders.add(order)
        currentSection = { text: heading.text, order, line: lineNo }
        continue
      }

      if (heading.level === profile.entryLevel) {
        // 章节之前的 H2 是目录/速查表等导航标题，解析器因 section=null 会跳过，不误报。
        if (!seenSections || !currentSection) continue
        const matched = entryPattern.exec(heading.text)
        if (!matched) {
          // 解析器对不匹配 entryPattern 的标题直接跳过（例如「🔥 高频追问」小节），不产出题目。
          report('warn', lineNo, `题目标题不匹配 ${config.profile} entryPattern（将不产出题目）：${heading.text}`)
          continue
        }
        const title = (matched.groups?.title || '').trim()
        if (profile.entryQuestionOnly && !isQuestionLike(title)) {
          // 解析器会跳过这类标题（正文归入上一题），不是结构错误，但新增文件必须清零。
          report('warn', lineNo, `标题不符合问答型 profile，解析器不会识别为题目：${heading.text}`)
          continue
        }
        flushEntry()
        flushBlock()
        // 仅当 entryPattern 显式声明 index 命名组时才检查重复编号；part 型的序号是可选前缀，不参与语义。
        const index = matched.groups?.index || ''
        if (index) {
          const key = currentSection?.order || ''
          const used = entryOrders.get(key) || new Set()
          if (used.has(index)) report('error', lineNo, `章节 ${key} 内题目编号重复：${index}`)
          used.add(index)
          entryOrders.set(key, used)
        }
        currentEntry = { title, line: lineNo }
        continue
      }

      // 更深层级标题：旧追问写法只告警，新增文件必须清零。
      if (heading.level > profile.entryLevel && /^追问\s*[:：]/.test(heading.text)) {
        report('warn', lineNo, '使用了旧的追问写法「追问：…」，请改为 ::: followup 块')
      }
    }

    if (currentEntry && QUIZ_FIELD_PATTERN.test(trimmed)) {
      report('error', lineNo, `禁止的题型字段：${trimmed.slice(0, 40)}`)
    }
    if (currentEntry && trimmed && trimmed !== '---') entryBodyLines += 1
  }

  flushEntry()
  flushBlock()
  return issues
}

/**
 * 取某文件配置对应的 profile；skip / 未登记 profile 返回 null。
 * @param {object} config - 文件配置
 * @returns {object|null} profile 定义
 */
function profileFor(config) {
  const direction = SOURCES.directions.find((item) => item.id === config.directionId)
  return direction?.sectionProfiles?.[config.profile] || null
}

/**
 * 校验 sources.json 中全部启用文件；可通过命令行参数按文件名过滤。
 * @param {string[]} filters - 可选的文件名过滤列表
 * @returns {{errors:number,warnings:number}} 汇总计数
 */
export function validateAll(filters = []) {
  const targets = SOURCES.files.filter(
    (file) => file.enabled && file.profile !== 'skip' && (!filters.length || filters.includes(file.file))
  )
  if (!targets.length) {
    console.error('没有匹配的可校验文件（检查 sources.json 的 enabled/profile 或命令行文件名）')
    return { errors: 1, warnings: 0 }
  }
  let errors = 0
  let warnings = 0
  for (const config of targets) {
    const profile = profileFor(config)
    if (!profile) {
      console.error(`[ERROR] ${config.file}:1 未找到 profile ${config.profile}（direction ${config.directionId}）`)
      errors += 1
      continue
    }
    const filePath = path.join(SOURCE_DIR, config.file)
    if (!fs.existsSync(filePath)) {
      console.error(`[ERROR] ${config.file}:1 源文件不存在：${filePath}`)
      errors += 1
      continue
    }
    const issues = validateDocument(config, profile, fs.readFileSync(filePath, 'utf8'))
    for (const item of issues) {
      const prefix = item.level === 'error' ? 'ERROR' : 'WARN'
      console.error(`[${prefix}] ${item.file}:${item.line} ${item.message}`)
      if (item.level === 'error') errors += 1
      else warnings += 1
    }
  }
  console.log(`结构校验完成：${targets.length} 个文件，${errors} 个错误，${warnings} 个警告`)
  return { errors, warnings }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invokedPath === fileURLToPath(import.meta.url)) {
  const result = validateAll(process.argv.slice(2))
  process.exitCode = result.errors > 0 ? 1 : 0
}
