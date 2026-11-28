'use strict'
/**
 * 数据集合并：把控制台按方向分别导出的多个数据集包合并成一个可导入发布的整包目录。
 *
 * 背景：小程序管理台「导入数据集文件」只接受单个整包（{ meta, categories, entries, directions, sections }），
 * 而控制台会按方向分别导出 tech-buddy-{方向}-dataset-*.json，多包内容互有重叠。
 * 本脚本做四件事：
 * 1. 按分类 ID / 条目 ID 去重合并（同一 ID 以「构建时间较新」的包为准）；
 * 2. 重排分类与章节 order（各包独立编号，合并后必然重复）；
 * 3. 裁掉端上不消费且体积占比高的字段（自动摘要、ref 对齐标签等），控制整包体积；
 * 4. 复刻 src/services/knowledge.ts normalizeCatalog 与云函数 validateCatalog 的规则做发布前自检。
 *
 * 用法：
 *   node scripts/merge-datasets.mjs <输出文件> <目录> [目录...]
 *   node scripts/merge-datasets.mjs --base <现有整包.json> <输出文件> <目录> [目录...]
 *
 * --base 模式用于「按方向增量更新」：以现有整包为底，把新包中该方向的内容覆盖上去，
 * 其余方向原样保留，产出仍是一个完整整包（云端只有单文档，不支持只存一个方向）。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

/** 目录 schema 主版本，与端上 CATALOG_SCHEMA_VERSION 保持一致 */
const SCHEMA_VERSION = '1.0.0'
/** 云函数单次返回体积上限（微信云开发限制 1MB），留出安全余量 */
const CLOUD_PAYLOAD_BUDGET = 900 * 1024
/** 四方向的固定顺序，与端上 DIRECTION_IDS 保持一致 */
const DIRECTION_IDS = ['frontend', 'backend', 'ai', 'scenario']

/**
 * 端上不消费、且体积占比高的可裁字段（docs/data-model.md §6.0 已记录裁剪口径）。
 * hasOutline 是大纲标记，已被 AGENTS.md §16.3 明令禁止出现在目录字段中，一并清除。
 */
const DROPPABLE_ENTRY_FIELDS = ['summary', 'referenceCategoryId', 'timeBudget', 'hasOutline']

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const nonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0
const positiveInt = (value) => typeof value === 'number' && Number.isInteger(value) && value >= 1
const byteSize = (value) => Buffer.byteLength(JSON.stringify(value))

/**
 * 读取目录内的数据集包，兼容 { catalog } 包裹与裸目录两种结构。
 * @param {string} dir - 数据集包所在目录
 * @returns {{ file: string, catalog: Record<string, unknown>, builtAt: number }[]} 可解析的数据集包
 */
function loadPackages(dir) {
  const packages = []
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json')).sort()) {
    let parsed
    try {
      parsed = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    } catch (error) {
      console.warn(`跳过无法解析的文件：${file}`)
      continue
    }
    // 兼容整包（catalog 字段）与纯目录两种结构。
    const catalog = isRecord(parsed) && 'catalog' in parsed ? parsed.catalog : parsed
    if (!isRecord(catalog)) {
      console.warn(`跳过结构非法的文件：${file}`)
      continue
    }
    packages.push({ file, catalog, builtAt: readBuiltAt(path.join(dir, file), parsed) })
  }
  return packages
}

/**
 * 读取数据包的构建时间，用于判断同一 ID 的新旧版本。
 * 优先取 manifest.generatedAt，缺失时退回文件最后修改时间。
 * @param {string} filePath - 数据包文件路径
 * @param {unknown} parsed - 已解析的 JSON 内容
 * @returns {number} 毫秒时间戳；无法判断时返回 0
 */
function readBuiltAt(filePath, parsed) {
  const manifest = isRecord(parsed) && isRecord(parsed.manifest) ? parsed.manifest : null
  const rawTime = manifest && typeof manifest.generatedAt === 'string' ? manifest.generatedAt : ''
  const parsedTime = rawTime ? Date.parse(rawTime) : NaN
  if (Number.isFinite(parsedTime)) return parsedTime
  try {
    return fs.statSync(filePath).mtimeMs
  } catch (error) {
    return 0
  }
}

/**
 * 从多个目录收集数据包；目录不存在时跳过并告警。
 * @param {string[]} dirs - 待扫描的目录列表
 * @returns {{ file: string, catalog: Record<string, unknown>, builtAt: number }[]} 可解析的数据集包
 */
function loadPackagesFromDirs(dirs) {
  const packages = []
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      console.warn(`目录不存在，已跳过：${dir}`)
      continue
    }
    for (const item of loadPackages(dir)) {
      packages.push({ file: path.join(dir, item.file), catalog: item.catalog, builtAt: item.builtAt })
    }
  }
  return packages
}

/**
 * 复刻端上 normalizeCatalog / 云函数 validateCatalog 的校验规则。
 * @param {unknown} raw - 待校验的目录对象
 * @returns {string[]} 校验失败原因；空数组表示通过
 */
function validateCatalog(raw) {
  const errors = []
  if (!isRecord(raw)) return ['根节点必须是对象']
  const meta = raw.meta
  if (!isRecord(meta) || !nonEmptyString(meta.title) || !nonEmptyString(meta.description)) {
    errors.push('目录 meta 缺少标题或介绍')
  }
  if (meta?.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`目录版本不兼容：${String(meta?.schemaVersion)}`)
  }
  if (!Array.isArray(raw.categories) || !Array.isArray(raw.entries)) {
    errors.push('目录缺少 categories 或 entries 数组')
    return errors
  }
  const categoryIds = new Set()
  raw.categories.forEach((category, index) => {
    if (!isRecord(category) || !/^[a-z0-9-]+$/.test(String(category.id ?? ''))) {
      errors.push(`第 ${index + 1} 个分类 ID 非法`)
    } else if (categoryIds.has(String(category.id))) {
      errors.push(`分类 ID 重复：${category.id}`)
    } else {
      categoryIds.add(String(category.id))
    }
    if (!nonEmptyString(category.name) || !positiveInt(category.order)) {
      errors.push(`分类 ${String(category.id)} 缺少名称或顺序`)
    }
  })
  const entryIds = new Set()
  const orderByCategory = new Map()
  raw.entries.forEach((entry, index) => {
    if (!isRecord(entry) || !nonEmptyString(entry.id) || !nonEmptyString(entry.title)) {
      errors.push(`第 ${index + 1} 个条目缺少 ID 或标题`)
      return
    }
    if (!categoryIds.has(String(entry.categoryId))) {
      errors.push(`条目 ${entry.id} 引用了不存在的分类`)
    }
    if (!nonEmptyString(entry.answer)) {
      errors.push(`条目 ${entry.id} 缺少答案正文`)
    }
    if (!positiveInt(entry.order) || !positiveInt(entry.minutes)) {
      errors.push(`条目 ${entry.id} 的 order/minutes 非法`)
    }
    if (entryIds.has(String(entry.id))) {
      errors.push(`条目 ID 重复：${entry.id}`)
    }
    entryIds.add(String(entry.id))
    const categoryId = String(entry.categoryId)
    const orders = orderByCategory.get(categoryId) ?? new Set()
    if (orders.has(Number(entry.order))) {
      errors.push(`分类 ${categoryId} 内条目序号重复：${entry.order}`)
    }
    orders.add(Number(entry.order))
    orderByCategory.set(categoryId, orders)
  })
  return errors
}

/**
 * 合并多个数据集包为单一整包目录。
 *
 * 冲突处理策略：同一 ID 在多个包中出现时，以「构建时间较新」的包为准；
 * 构建时间缺失时以文件最后修改时间兜底。这是「按方向增量更新」的前提——
 * 旧批次产物必须让位给新批次产物。
 * @param {{ file: string, catalog: Record<string, unknown>, builtAt: number }[]} packages - 待合并的数据集包
 * @param {boolean} dropFields - 是否裁掉端上不消费的冗余字段
 * @returns {{ catalog: Record<string, unknown>, warnings: string[] }} 合并结果与告警
 */
function mergePackages(packages, dropFields) {
  const warnings = []
  const categories = new Map()
  const entries = new Map()
  const sections = new Map()
  let meta = null

  for (const { file, catalog, builtAt } of packages) {
    if (!meta && isRecord(catalog.meta)) meta = catalog.meta
    for (const category of Array.isArray(catalog.categories) ? catalog.categories : []) {
      if (!isRecord(category)) continue
      const id = String(category.id)
      const previous = categories.get(id)
      // 分类元信息冲突时保留较新者，仅告警不阻断（名称与顺序在重排后会统一）。
      if (previous && previous.name !== category.name) {
        warnings.push(`分类 ${id} 名称不一致（${previous.name} / ${category.name}），保留较新者`)
      }
      if (!previous || builtAt >= previous.builtAt) {
        categories.set(id, { ...category, builtAt })
      }
    }
    for (const section of Array.isArray(catalog.sections) ? catalog.sections : []) {
      if (!isRecord(section)) continue
      const id = String(section.id)
      const previous = sections.get(id)
      if (!previous || builtAt >= previous.builtAt) {
        sections.set(id, { ...section, builtAt })
      }
    }
    for (const entry of Array.isArray(catalog.entries) ? catalog.entries : []) {
      if (!isRecord(entry)) continue
      const id = String(entry.id)
      const previous = entries.get(id)
      if (previous) {
        // 重复条目只比对正文与标题，字段裁剪差异（hasOutline 等历史字段）不视为冲突。
        const same = previous.title === entry.title && previous.answer === entry.answer
        if (!same) {
          warnings.push(`条目 ${id} 在多个包中正文不一致（${file}），保留较新者`)
        }
        // 较新包的正文优先：直接覆盖旧批次内容。
        if (builtAt > previous.builtAt) {
          const next = { ...entry, builtAt }
          if (dropFields) {
            for (const field of DROPPABLE_ENTRY_FIELDS) delete next[field]
          }
          entries.set(id, next)
        }
        continue
      }
      const next = { ...entry, builtAt }
      if (dropFields) {
        for (const field of DROPPABLE_ENTRY_FIELDS) delete next[field]
      }
      entries.set(id, next)
    }
  }

  // 方向顺序固定为四方向；条目统计在合并后重新计算。
  const directions = []
  for (const [index, id] of DIRECTION_IDS.entries()) {
    const source = packages
      .map((item) => (Array.isArray(item.catalog.directions) ? item.catalog.directions : []))
      .flat()
      .find((item) => isRecord(item) && item.id === id)
    directions.push({
      id,
      name: source && nonEmptyString(source.name) ? String(source.name) : id,
      order: index + 1,
      summary: source && nonEmptyString(source.summary) ? String(source.summary) : '',
      entryCount: 0,
      sectionCount: 0
    })
  }

  // 章节按方向分组排序；同一章节 ID 只保留一条，避免跨包重复。
  const sectionList = [...sections.values()].sort((a, b) => {
    const directionDiff = DIRECTION_IDS.indexOf(String(a.directionId)) - DIRECTION_IDS.indexOf(String(b.directionId))
    return directionDiff || Number(a.order) - Number(b.order)
  })
  const sectionOrderByDirection = new Map()
  for (const section of sectionList) {
    const directionId = String(section.directionId)
    const nextOrder = (sectionOrderByDirection.get(directionId) ?? 0) + 1
    sectionOrderByDirection.set(directionId, nextOrder)
    section.order = nextOrder
  }

  // 分类与章节一一对应（categoryId 取 sectionId），按方向分组重排 order。
  const categoryOrderByDirection = new Map()
  for (const category of [...categories.values()].sort((a, b) => Number(a.order) - Number(b.order))) {
    const section = sections.get(String(category.id))
    const directionId = section ? String(section.directionId) : 'backend'
    const nextOrder = (categoryOrderByDirection.get(directionId) ?? 0) + 1
    categoryOrderByDirection.set(directionId, nextOrder)
    category.order = nextOrder
  }

  // 条目 order 在分类内唯一，重排为连续序号。
  const entriesByCategory = new Map()
  for (const entry of entries.values()) {
    const categoryId = String(entry.categoryId)
    if (!entriesByCategory.has(categoryId)) entriesByCategory.set(categoryId, [])
    entriesByCategory.get(categoryId).push(entry)
  }
  for (const list of entriesByCategory.values()) {
    list.sort((a, b) => Number(a.order) - Number(b.order))
    list.forEach((entry, index) => {
      entry.order = index + 1
    })
  }

  // 回填方向与章节的条目/章节统计。
  for (const entry of entries.values()) {
    const directionId = String(entry.directionId ?? '')
    const direction = directions.find((item) => item.id === directionId)
    if (direction) direction.entryCount += 1
  }
  for (const section of sectionList) {
    const direction = directions.find((item) => item.id === String(section.directionId))
    if (direction) direction.sectionCount += 1
  }

  const catalog = {
    meta: meta ?? {
      title: 'Tech Buddy 面试知识库',
      description: '按前端、后端、AI、场景四个方向整理的面试知识点',
      updatedAt: new Date().toISOString().slice(0, 10),
      schemaVersion: SCHEMA_VERSION
    },
    // builtAt 仅为合并期的新旧判定中间量，不属于领域契约，落盘前剔除。
    categories: [...categories.values()]
      .map(({ builtAt, ...category }) => category)
      .sort((a, b) => Number(a.order) - Number(b.order)),
    entries: [...entries.values()].map(({ builtAt, ...entry }) => entry),
    directions,
    sections: sectionList.map(({ builtAt, ...section }) => section)
  }
  return { catalog, warnings }
}

/**
 * 把底包与新包合并，只让新包覆盖指定方向的内容，其余方向沿用底包。
 *
 * 用途：只更新某一个方向时，避免重新准备其它方向的产物。
 * @param {Record<string, unknown>} baseCatalog - 底包目录（当前线上整包）
 * @param {{ file: string, catalog: Record<string, unknown>, builtAt: number }[]} packages - 新批次数据包
 * @param {string[]} targetDirections - 需要被新包覆盖的方向 id；为空表示全量覆盖
 * @returns {{ catalog: Record<string, unknown>, warnings: string[] }} 合并结果与告警
 */
function mergeByDirection(baseCatalog, packages, targetDirections) {
  const warnings = []
  const target = new Set(targetDirections)
  const merged = mergePackages(packages, true)
  warnings.push(...merged.warnings)

  const baseEntries = Array.isArray(baseCatalog.entries) ? baseCatalog.entries : []
  const baseCategories = Array.isArray(baseCatalog.categories) ? baseCatalog.categories : []
  const baseSections = Array.isArray(baseCatalog.sections) ? baseCatalog.sections : []

  // 新包覆盖的方向集合：显式指定时按指定；未指定时取新包实际涉及的方向。
  const newDirectionIds = new Set()
  for (const entry of merged.catalog.entries) {
    const directionId = String(entry.directionId ?? '')
    if (directionId) newDirectionIds.add(directionId)
  }
  const overridden = target.size ? target : newDirectionIds

  // 新批次内容只取被覆盖方向的部分，避免把新包里其它方向的内容误写入线上。
  const newSections = merged.catalog.sections.filter((section) => overridden.has(String(section.directionId)))
  const newSectionIds = new Set(newSections.map((section) => String(section.id)))
  const newCategories = merged.catalog.categories.filter((category) => newSectionIds.has(String(category.id)))
  const newCategoryIds = new Set(newCategories.map((category) => String(category.id)))
  const newEntries = merged.catalog.entries.filter((entry) => newCategoryIds.has(String(entry.categoryId)))

  // 底包中被覆盖方向的分类与章节整体移除：分类与章节一一对应（categoryId 取 sectionId）。
  const baseSectionDirection = new Map(baseSections.map((section) => [String(section.id), String(section.directionId)]))
  const removedCategoryIds = new Set(
    baseCategories
      .filter((category) => overridden.has(baseSectionDirection.get(String(category.id)) ?? ''))
      .map((category) => String(category.id))
  )
  const keptBaseCategories = baseCategories.filter((category) => !removedCategoryIds.has(String(category.id)))
  const keptBaseSections = baseSections.filter((section) => !overridden.has(String(section.directionId)))
  // 底包条目按所属分类判定，避免条目与分类的过滤口径不一致导致悬空引用。
  const keptBaseEntries = baseEntries.filter((entry) => !removedCategoryIds.has(String(entry.categoryId)))

  const sectionMap = new Map()
  for (const section of keptBaseSections) sectionMap.set(String(section.id), section)
  for (const section of newSections) sectionMap.set(String(section.id), section)
  const categoryMap = new Map()
  for (const category of keptBaseCategories) categoryMap.set(String(category.id), category)
  for (const category of newCategories) categoryMap.set(String(category.id), category)

  const entries = [...keptBaseEntries, ...newEntries]
  const result = {
    meta: merged.catalog.meta ?? baseCatalog.meta,
    categories: [...categoryMap.values()],
    entries,
    directions: merged.catalog.directions ?? baseCatalog.directions,
    sections: [...sectionMap.values()]
  }
  // 复用主合并流程的序号重排与统计回填，保证产物结构一致。
  const rebuilt = mergePackages(
    [
      {
        file: '<merged>',
        builtAt: Number.MAX_SAFE_INTEGER,
        catalog: result
      }
    ],
    false
  )
  return { catalog: rebuilt.catalog, warnings }
}

function main() {
  const rawArgs = process.argv.slice(2)
  const baseIndex = rawArgs.indexOf('--base')
  let baseFile = null
  if (baseIndex >= 0) {
    baseFile = rawArgs[baseIndex + 1]
    rawArgs.splice(baseIndex, 2)
  }
  const args = rawArgs.filter((item) => item !== '--')

  // 参数约定：<输出文件> [目录...]；输出文件以 .json 结尾判定。
  const dirs = []
  let output = null
  for (const arg of args) {
    const resolved = path.resolve(arg)
    if (!output && resolved.toLowerCase().endsWith('.json')) {
      output = resolved
      continue
    }
    dirs.push(resolved)
  }
  if (!output) {
    output = path.join(dirs[0] ?? path.join(ROOT, 'scripts', '_gen'), 'tech-buddy-dataset-merged.json')
  }
  if (!dirs.length) {
    dirs.push(path.join(ROOT, 'scripts', '_gen'))
  }

  const packages = loadPackagesFromDirs(dirs)
  if (!packages.length) {
    console.error(`目录内没有可解析的数据集包：${dirs.join('、')}`)
    process.exitCode = 1
    return
  }

  let catalog
  let warnings
  if (baseFile) {
    if (!fs.existsSync(baseFile)) {
      console.error(`底包不存在：${baseFile}`)
      process.exitCode = 1
      return
    }
    const baseRaw = JSON.parse(fs.readFileSync(baseFile, 'utf8'))
    const baseCatalog = isRecord(baseRaw) && 'catalog' in baseRaw ? baseRaw.catalog : baseRaw
    const directionArg = process.env.MERGE_DIRECTIONS
    const targetDirections = directionArg ? directionArg.split(',').map((item) => item.trim()).filter(Boolean) : []
    const merged = mergeByDirection(baseCatalog, packages, targetDirections)
    catalog = merged.catalog
    warnings = merged.warnings
    console.log(
      `增量模式：底包 ${baseFile}（${(baseCatalog.entries || []).length} 条）` +
      `${targetDirections.length ? `，覆盖方向 ${targetDirections.join('/')}` : '，覆盖方向取新包实际涉及方向'}`
    )
  } else {
    const merged = mergePackages(packages, true)
    catalog = merged.catalog
    warnings = merged.warnings
  }

  const errors = validateCatalog(catalog)
  if (errors.length) {
    console.error('合并结果未通过校验，未写出文件：')
    errors.slice(0, 20).forEach((error) => console.error(`  - ${error}`))
    process.exitCode = 1
    return
  }

  const bytes = byteSize(catalog)
  fs.writeFileSync(output, JSON.stringify(catalog))
  fs.writeFileSync(
    path.join(path.dirname(output), 'tech-buddy-dataset-merged-bundle.json'),
    JSON.stringify({ version: '1.0.0', manifest: { entries: catalog.entries.length }, catalog })
  )
  console.log(`合并完成：${catalog.entries.length} 条知识点 / ${catalog.categories.length} 个专题 / ${catalog.sections.length} 个章节`)
  console.log(`输出文件：${output}`)
  console.log(`体积：${(bytes / 1024).toFixed(0)} KB（云函数返回上限 1MB，余量 ${((CLOUD_PAYLOAD_BUDGET - bytes) / 1024).toFixed(0)} KB）`)
  if (bytes > CLOUD_PAYLOAD_BUDGET) {
    console.warn('体积超过安全预算，导入时可能被云函数 1MB 限制拦截，建议按方向分批发布或裁剪正文。')
  }
  warnings.slice(0, 10).forEach((warning) => console.warn(`告警：${warning}`))
  if (warnings.length > 10) console.warn(`其余 ${warnings.length - 10} 条告警省略`)
}

main()
