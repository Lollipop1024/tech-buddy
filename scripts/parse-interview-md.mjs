'use strict'
/**
 * 确定性解析面试题 Markdown：逐字保留原文，不做任何内容改写。
 * v2：以四方向为权威分类，从文档标题自动抽取考察领域/章节，保留题目粒度与来源。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkFileDirection, resolveDirection } from './keyword-match.mjs'
import { splitContentBlocks } from './lib/content-blocks.mjs'
import { isKnownBlockType, validateBlockMeta } from './lib/block-types.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const SOURCES_FILE = process.env.SOURCES_FILE || path.join(__dirname, 'sources.json')
const SOURCES = JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'))
const REFERENCE_CATEGORY_MAP = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'reference-category-map.json'), 'utf8')
)
const GEN_DIR = path.join(ROOT, 'scripts', '_gen')
const SOURCE_DIR = process.env.INTERVIEW_SOURCE_DIR || SOURCES.sourceDir
const ROLE_RANK = { canonical: 0, derived: 1, index: 2, reference: 3 }
const CN_DIGITS = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

/** 中文序号转数字，支持“十一”“二十三”这类简单组合 */
function cnToNumber(text) {
  if (!text) return 0
  const normalized = String(text).replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
  if (/^\d+$/.test(normalized)) return Number(normalized)
  if (text === '十') return 10
  if (text.startsWith('十')) return 10 + (CN_DIGITS[text[1]] || 0)
  if (text.includes('十')) {
    const [tens, ones] = text.split('十')
    return (CN_DIGITS[tens] || 0) * 10 + (ones ? CN_DIGITS[ones] || 0 : 0)
  }
  return CN_DIGITS[text] || 0
}

/** cyrb53：输出 14 位十六进制，与 shared/src/hash 保持一致 */
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < str.length; i += 1) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
}

const hash = (text) => cyrb53(text)
const norm = (text) => String(text).trim().replace(/\s+/g, '').toLowerCase()
function trimHeading(text) {
  return String(text)
    .replace(/^\uFEFF/, '')
    .replace(/[\u3000\u00A0]/g, ' ')
    .replace(/^[🔥⚠️📌💡🚀\s#*_`~]+/u, '')
    .replace(/[🔥⚠️📌💡🚀\s#*_`~]+$/u, '')
    .trim()
}

/** 判断 H2/H3 是否像一道面试题；问答型 profile 必须满足 */
function isQuestionLike(text) {
  const value = trimHeading(text)
  return /[？?]$/.test(value) || /^(请|如何|什么|为什么|哪些|描述|说说|说下|讲下|聊聊|介绍一下)/.test(value)
}

/** 配置文件里的正则可能写错，解析失败时返回 null 由调用方给出警告，而不是中断整批解析 */
function matchPattern(pattern, text) {
  try {
    return new RegExp(pattern).exec(trimHeading(text))
  } catch {
    return null
  }
}

/** 预检 profile 正则与命名分组，避免异常配置让整批解析崩溃 */
function profileErrors(profile) {
  const problems = []
  for (const key of ['pattern', 'entryPattern']) {
    const value = profile[key]
    if (typeof value !== 'string' || !value) {
      problems.push(`${key} 缺失`)
      continue
    }
    try {
      new RegExp(value)
    } catch {
      problems.push(`${key} 不是合法正则`)
      continue
    }
    if (!/\(\?<[^>]+>/.test(value)) problems.push(`${key} 缺少命名分组`)
  }
  return problems
}

/** 兼容 ``` 与 ~~~ 围栏，围栏内的标题不参与切题 */
function isFenceLine(line) {
  return /^\s{0,3}(`{3,}|~{3,})/.test(line)
}

function parseSection(text, profile) {
  const matched = matchPattern(profile.pattern, text)
  if (!matched || !matched.groups) return null
  const title = trimHeading(matched.groups.title || '')
  if (!title) return null
  return {
    sourceOrder: cnToNumber(matched.groups.order),
    title,
    timeBudget: matched.groups.timeBudget ? trimHeading(matched.groups.timeBudget) : '',
    tier: matched.groups.tier ? trimHeading(matched.groups.tier) : ''
  }
}

function parseEntry(text, profile) {
  const matched = matchPattern(profile.entryPattern, text)
  if (!matched || !matched.groups) return null
  const title = trimHeading(matched.groups.title || matched[0] || '')
  if (!title) return null
  if (profile.entryQuestionOnly && !isQuestionLike(title)) return null
  return {
    title,
    sourceIndex: matched.groups.index || '',
    sourceKind: matched.groups.kind ? trimHeading(matched.groups.kind) : ''
  }
}

/** 用标题+关键词命中参考站分类；结果只作为可选对齐标签 */
function matchReferenceCategory(text) {
  const value = norm(text)
  let best = null
  for (const category of REFERENCE_CATEGORY_MAP) {
    const score = category.keywords.reduce(
      (sum, keyword) => sum + (value.includes(norm(keyword)) ? 1 : 0),
      0
    )
    if (score > 0 && (!best || score > best.score)) best = { id: category.id, score }
  }
  return best
}

/** 估算阅读分钟数：按 400 字/分钟，范围 1～30 */
function estimateMinutes(text) {
  return Math.min(30, Math.max(1, Math.ceil(String(text).replace(/\s/g, '').length / 400)))
}

function parseMarkdown(fileConfig, direction, allDirections, warnings) {
  const filePath = path.join(SOURCE_DIR, fileConfig.file)
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
  const lines = raw.split(/\r?\n/)
  const profile = direction.sectionProfiles?.[fileConfig.profile]
  if (!profile) {
    warnings.push(`${fileConfig.file}: 未知解析 profile ${fileConfig.profile}，已跳过`)
    return []
  }
  const invalid = profileErrors(profile)
  if (invalid.length) {
    warnings.push(`${fileConfig.file}: profile ${fileConfig.profile} 配置异常（${invalid.join('；')}），已跳过`)
    return []
  }

  const drafts = []
  /** 所有“章节级”标题的 0-based 行号（含不匹配 profile 的标题），用作题目正文的硬边界 */
  const sectionStartLines = []
  const fileStat = fs.statSync(filePath)
  const updatedAt = fileStat.mtime.toISOString().slice(0, 10)
  let section = null
  let inFence = false

  lines.forEach((line, index) => {
    if (isFenceLine(line)) {
      inFence = !inFence
      return
    }
    if (inFence) return

    // 支持全角空格、行尾闭合 # 与常见 Markdown 强调符
    const heading = /^(#{1,6})[\u3000\s]+(.*?)\s*#*\s*$/.exec(line)
    if (!heading) return
    const level = heading[1].length
    const text = heading[2]

    if (level === profile.headingLevel) {
      // 无论标题是否匹配 profile，都记为章节边界：
      // 不匹配 profile 的章节（如文件内的「第三部分：React」）同样必须切断上一题正文，
      // 否则其标题与说明会被错误吞进上一道题的 answer。
      sectionStartLines.push(index)
      const parsed = parseSection(text, profile)
      if (parsed) {
        const resolved = resolveDirection(parsed.title, direction, allDirections)
        if (resolved.id !== direction.id) {
          warnings.push(`${fileConfig.file}: 章节「${parsed.title}」按标题归入 ${resolved.id}（命中 ${resolved.matched?.join('、') || '关键词'}）`)
        } else if (resolved.reason === 'weak-evidence') {
          warnings.push(`${fileConfig.file}: 章节「${parsed.title}」方向证据冲突，沿用文件方向 ${direction.name}`)
        }
        section = {
          ...parsed,
          directionId: resolved.id,
          sourceDirectionId: direction.id,
          sourcePath: fileConfig.file,
          sourceHash: hash(`${fileConfig.file}:${parsed.title}`)
        }
      } else {
        section = null
      }
      return
    }

    if (level !== profile.entryLevel || !section) return
    const parsed = parseEntry(text, profile)
    if (!parsed) return
    drafts.push({
      ...parsed,
      directionId: section.directionId || direction.id,
      sourceDirectionId: direction.id,
      section: { ...section },
      sourcePath: fileConfig.file,
      sourceLine: index + 1,
      updatedAt,
      role: fileConfig.role
    })
  })

  if (!drafts.length) {
    warnings.push(`${fileConfig.file}: 未识别到符合 ${fileConfig.profile} profile 的章节或题目`)
  }

  return drafts.map((draft, index) => {
    // sourceLine 是题目标题的 1-based 行号，正好等于其正文首行的 0-based 下标。
    // 正文结束边界取「下一道题标题」与「后续任一章节标题」中较早者：
    // 章节标题（即使不匹配 profile）及其说明属于新章节，不能混入上一道题的 answer。
    const startLine = draft.sourceLine
    const nextEntryLine = drafts[index + 1]?.sourceLine ?? lines.length + 1
    const nextSectionLine =
      sectionStartLines.find((line) => line + 1 > startLine) ?? lines.length + 1
    // 两种边界都转成「正文切片的 0-based 结束下标」后取最小
    const endLine = Math.min(nextEntryLine, nextSectionLine + 1)
    const chunkLines = lines.slice(startLine, Math.max(startLine, endLine - 1))
    // 原文逐字保留：代码块、表格、图片、列表等标记交由端上渲染器处理。
    // splitContentBlocks 只剔除通用的 ::: 标记行，并按围栏顺序算出产物偏移。
    const { answer: chunkText, blocks } = splitContentBlocks(lines, startLine, startLine + chunkLines.length, {
      sourcePath: draft.sourcePath,
      warnings,
      hashFn: hash
    })
    // 块类型告警数据驱动：注册表说不清的类型与属性问题都进解析报告，
    // 控制台状态区直接展示 warnings，不需要为每种新类型改解析器或告警代码。
    for (const block of blocks) {
      const location = `${draft.sourcePath}:${block.sourceLine}`
      if (!isKnownBlockType(block.type)) {
        warnings.push(`${location}: 未登记的块类型 ::: ${block.type}，端上将按原文平铺展示`)
        continue
      }
      const validation = validateBlockMeta(block.type, block.meta ?? {})
      if (!validation.valid) {
        warnings.push(`${location}: ${block.type} 块属性异常（${validation.errors.join('；')}）`)
      }
    }
    const chunkId = `${draft.directionId}-${hash(chunkText).slice(0, 10)}`
    const reference = matchReferenceCategory(`${draft.title} ${draft.section.title} ${chunkText.slice(0, 600)}`)
    const resolvedDirection = allDirections.find((item) => item.id === draft.directionId) || direction
    const tags = [resolvedDirection.name, draft.section.title]
    if (draft.section.tier) tags.push(draft.section.tier)
    if (draft.sourceKind) tags.push(draft.sourceKind)
    if (reference) tags.push(`ref:${reference.id}`)

    const normalizedTitle = norm(draft.title)
    const id = hash(`${draft.directionId}|${draft.sourcePath}|${draft.section.title}|${normalizedTitle}`)
    return {
      id,
      directionId: draft.directionId,
      sourceDirectionId: draft.sourceDirectionId,
      sectionId: hash(`${draft.directionId}|${draft.sourcePath}|${draft.section.title}`),
      sectionTitle: draft.section.title,
      sectionOrder: draft.section.sourceOrder,
      timeBudget: draft.section.timeBudget,
      tier: draft.section.tier,
      title: draft.title,
      rawTitle: draft.sourceIndex ? `${draft.sourceIndex} ${draft.title}` : draft.title,
      sourceKind: draft.sourceKind,
      answer: chunkText,
      blocks,
      tags: [...new Set(tags.filter(Boolean))],
      minutes: estimateMinutes(chunkText),
      updatedAt: draft.updatedAt,
      source: draft.sourcePath,
      sourcePath: draft.sourcePath,
      sourceHash: hash(`${draft.sourcePath}:${draft.sourceLine}:${normalizedTitle}:${chunkText}`),
      sourceLine: draft.sourceLine,
      role: draft.role,
      referenceCategoryId: reference?.id || '',
      order: index + 1,
      chunks: [{ id: chunkId, text: chunkText, sourceLine: draft.sourceLine }]
    }
  })
}

function main() {
  const directionById = new Map(SOURCES.directions.map((item) => [item.id, item]))
  const allDrafts = []
  const skipped = []
  const warnings = []

  const totalFiles = SOURCES.files.length
  for (const [fileIndex, config] of SOURCES.files.entries()) {
    const progress = `[${fileIndex + 1}/${totalFiles}] ${config.file}`
    console.log(`[parse] 开始 ${progress}`)
    const direction = directionById.get(config.directionId)
    if (!direction) {
      warnings.push(`${config.file}: 未知方向 ${config.directionId}`)
      console.log(`[parse] 跳过 ${progress}：未知方向`)
      continue
    }
    if (!config.enabled || config.profile === 'skip') {
      skipped.push({ file: config.file, role: config.role, reason: config.profile === 'skip' ? 'profile=skip' : 'disabled' })
      console.log(`[parse] 跳过 ${progress}：${config.profile === 'skip' ? 'profile=skip' : 'disabled'}`)
      continue
    }
    const filePath = path.join(SOURCE_DIR, config.file)
    if (!fs.existsSync(filePath)) {
      warnings.push(`${config.file}: 文件不存在`)
      console.log(`[parse] 失败 ${progress}：文件不存在`)
      continue
    }
    try {
      const preview = `${config.file} ${fs.readFileSync(filePath, 'utf8').slice(0, 3000)}`
      // 文件级关键词为空时回退到方向关键词；只有出现其他方向证据才提示人工确认。
      const keywordCheck = checkFileDirection(preview, config, direction, SOURCES.directions)
      if (!keywordCheck.ok) {
        const rivals = keywordCheck.competing.map((item) => `${item.id}:${item.keyword}`).join('、')
        warnings.push(`${config.file}: 与所选方向 ${direction.name} 的关键词不匹配（其他方向命中 ${rivals}），请人工确认`)
      }
      const before = allDrafts.length
      allDrafts.push(...parseMarkdown(config, direction, SOURCES.directions, warnings))
      console.log(`[parse] 完成 ${progress}：切出 ${allDrafts.length - before} 题`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      warnings.push(`${config.file}: 读取或解析失败（${detail}），已跳过`)
      console.log(`[parse] 失败 ${progress}：${detail}`)
    }
  }

  const groups = new Map()
  for (const entry of allDrafts) {
    const key = `${entry.directionId}|${norm(entry.title)}`
    const existing = groups.get(key)
    if (!existing || ROLE_RANK[entry.role] < ROLE_RANK[existing.role]) {
      if (existing) {
        existing.aliases = [...new Set([...(existing.aliases || []), existing.sourcePath, entry.sourcePath])]
        entry.aliases = existing.aliases
      }
      groups.set(key, entry)
    } else {
      existing.aliases = [...new Set([...(existing.aliases || []), entry.sourcePath])]
    }
  }

  const entries = [...groups.values()]
    .sort((a, b) => {
      const directionDelta = (directionById.get(a.directionId)?.order || 0) - (directionById.get(b.directionId)?.order || 0)
      if (directionDelta !== 0) return directionDelta
      const sectionDelta = a.sectionOrder - b.sectionOrder || a.sectionTitle.localeCompare(b.sectionTitle, 'zh-CN')
      if (sectionDelta !== 0) return sectionDelta
      return a.order - b.order
    })
    .map((entry, index) => ({ ...entry, order: index + 1 }))

  const sectionMap = new Map()
  for (const entry of entries) {
    if (!sectionMap.has(entry.sectionId)) {
      sectionMap.set(entry.sectionId, {
        id: entry.sectionId,
        directionId: entry.directionId,
        sourceDirectionId: entry.sourceDirectionId,
        title: entry.sectionTitle,
        order: entry.sectionOrder,
        timeBudget: entry.timeBudget,
        tier: entry.tier,
        sourcePath: entry.sourcePath,
        sourceHash: entry.sourceHash
      })
    }
  }

  const sections = [...sectionMap.values()]
    .sort((a, b) => {
      const directionDelta =
        (directionById.get(a.directionId)?.order || 0) - (directionById.get(b.directionId)?.order || 0)
      if (directionDelta !== 0) return directionDelta
      return a.order - b.order || a.title.localeCompare(b.title, 'zh-CN')
    })
    .map((section, index, all) => {
      const directionOrder = directionById.get(section.directionId)?.order || 0
      const sameDirection = all.filter((item) => item.directionId === section.directionId)
      return {
        ...section,
        order: sameDirection.findIndex((item) => item.id === section.id) + 1,
        directionOrder
      }
    })

  const sectionOrderById = new Map(sections.map((section) => [section.id, section.order]))
  for (const entry of entries) {
    entry.sectionOrder = sectionOrderById.get(entry.sectionId) || entry.sectionOrder
  }

  const directions = SOURCES.directions.map((direction) => ({
    id: direction.id,
    name: direction.name,
    order: direction.order,
    summary: direction.summary,
    entryCount: entries.filter((entry) => entry.directionId === direction.id).length,
    sectionCount: sections.filter((section) => section.directionId === direction.id).length
  }))

  // 局部范围解析（控制台勾选少量文件）会覆盖 scripts/_gen 的完整产物。
  // 当 SOURCES_FILE 指向非默认 sources.json 时，显式告警，避免误以为题丢了。
  if (SOURCES_FILE !== path.join(__dirname, 'sources.json')) {
    const enabledFiles = SOURCES.files.filter((item) => item.enabled && item.profile !== 'skip')
    const message = `本次使用局部源 ${path.basename(SOURCES_FILE)}，仅解析 ${enabledFiles.length} 个文件（${enabledFiles.map((item) => item.file).join('、')}）；产物为局部范围，会覆盖 scripts/_gen 的完整结果。如需全量请用默认 sources.json 重新解析`
    warnings.push(message)
    console.warn(`[parse] 警告：${message}`)
  }

  const report = {
    generatedAt: new Date().toISOString(),
    sourceDir: SOURCE_DIR,
    rawCount: allDrafts.length,
    uniqueCount: entries.length,
    duplicateCount: allDrafts.length - entries.length,
    directions,
    sections,
    skipped,
    warnings
  }

  fs.mkdirSync(GEN_DIR, { recursive: true })
  fs.writeFileSync(
    path.join(GEN_DIR, 'parsed-entries.json'),
    JSON.stringify({ version: '2.0.0', directions, sections, entries }, null, 2)
  )
  fs.writeFileSync(path.join(GEN_DIR, 'parse-report.json'), JSON.stringify(report, null, 2))
  console.log(
    `parsed ${allDrafts.length} -> ${entries.length} unique entries (${directions.map((d) => `${d.name}:${d.entryCount}`).join(', ')})`
  )
}

main()
