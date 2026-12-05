'use strict'
/**
 * Tech Buddy 本机 Web 控制台服务端。
 * 只监听 127.0.0.1；负责文档导入、确定性解析、结果预览、单包数据集构建与下载。
 * 不调用任何模型服务，也不保存任何密钥。
 */
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseBlockMarker } from '../../scripts/lib/content-blocks.mjs'
import { isKnownBlockType, parseBlockMeta, validateBlockMeta } from '../../scripts/lib/block-types.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const GEN_DIR = path.join(ROOT, 'scripts', '_gen')
const DIST_DIR = path.join(__dirname, 'dist')
const CONSOLE_SOURCES = path.join(GEN_DIR, 'console-sources.json')
const UPLOAD_DIR = path.join(GEN_DIR, 'console-uploads')
const CONSOLE_CONFIG_FILE = path.join(__dirname, 'console-config.json')
const PORT = Number(process.env.CONSOLE_PORT || 8787)

/** 运行参数默认值；用户可在 console-config.json 或控制台「运行参数」面板覆盖 */
const DEFAULT_CONSOLE_CONFIG = {
  title: 'Tech Buddy 内容控制台',
  subtitle: '本地目录 / Markdown → 四方向解析 → 小程序可发布数据集',
  sourcesFile: 'scripts/sources.json',
  sourceDir: '',
  previewLimit: 20,
  refreshIntervalMs: 1500,
  jobHistoryLimit: 50,
  jobLogLines: 300
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
}

const jobs = new Map()
let jobSeq = 0

function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Content-Length': Buffer.byteLength(body) })
  res.end(body)
}

function readBody(req, maxBytes = 30 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve(text ? JSON.parse(text) : {})
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function readJsonFile(file, fallback) {
  if (!fs.existsSync(file)) return fallback
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
}

/**
 * 生成可读的数据集文件名：tech-buddy-{方向}-{类型}-{日期}.json
 * 方向取本次构建中有条目的方向；四方向齐全时用 all 保持文件名简短；全部为空用 empty 提醒。
 * 日期取数据集构建时间 generatedAt（而非下载时刻），保证同一批数据多次下载文件名一致。
 */
function datasetFileName(manifest) {
  const directions = Array.isArray(manifest?.directions) ? manifest.directions : []
  const withData = directions
    .filter((item) => item && item.id && Number(item.entryCount) > 0)
    .map((item) => String(item.id).replace(/[^a-z0-9-]/gi, '').toLowerCase())
  let scope = 'empty'
  if (withData.length === 4) scope = 'all'
  else if (withData.length) scope = withData.join('-')
  const rawDate = String(manifest?.generatedAt || '')
  const matched = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawDate)
  const date = matched ? `${matched[1]}${matched[2]}${matched[3]}` : new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return `tech-buddy-${scope}-dataset-${date}.json`
}

/** 将配置中的相对路径解析为工程根目录下的绝对路径 */
function resolveWorkspacePath(value) {
  const raw = String(value || '').trim()
  return raw ? path.resolve(ROOT, raw) : ''
}

/** 限制数值参数在安全区间内，避免误填 0 或负数造成轮询风暴 */
function clampNumber(value, fallback, min, max) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.trunc(parsed))) : fallback
}

/** 读取并归一化运行参数；每次请求重新读取，保存后无需重启 */
function loadConsoleConfig() {
  const stored = readJsonFile(CONSOLE_CONFIG_FILE, {})
  return {
    title: typeof stored.title === 'string' && stored.title.trim() ? stored.title.trim() : DEFAULT_CONSOLE_CONFIG.title,
    subtitle: typeof stored.subtitle === 'string' && stored.subtitle.trim() ? stored.subtitle.trim() : DEFAULT_CONSOLE_CONFIG.subtitle,
    sourcesFile: typeof stored.sourcesFile === 'string' && stored.sourcesFile.trim()
      ? stored.sourcesFile.trim()
      : DEFAULT_CONSOLE_CONFIG.sourcesFile,
    sourceDir: typeof stored.sourceDir === 'string' ? stored.sourceDir.trim() : '',
    previewLimit: clampNumber(stored.previewLimit, DEFAULT_CONSOLE_CONFIG.previewLimit, 1, 100),
    refreshIntervalMs: clampNumber(stored.refreshIntervalMs, DEFAULT_CONSOLE_CONFIG.refreshIntervalMs, 500, 60000),
    jobHistoryLimit: clampNumber(stored.jobHistoryLimit, DEFAULT_CONSOLE_CONFIG.jobHistoryLimit, 10, 500),
    jobLogLines: clampNumber(stored.jobLogLines, DEFAULT_CONSOLE_CONFIG.jobLogLines, 50, 2000)
  }
}

function safeBasename(name) {
  return path.basename(String(name || '')).replace(/[\\/:*?"<>|]/g, '_')
}

function isInside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function inferProfile(directionId, fileName) {
  const name = fileName.toLowerCase()
  if (directionId === 'ai') return name.includes('模拟') || name.includes('mock') ? 'mock' : 'chapter'
  return 'part'
}

/** 用户配置的 sources 文件路径，兼容相对工程根目录与绝对路径 */
function userSourcesFile() {
  const configured = resolveWorkspacePath(loadConsoleConfig().sourcesFile)
  return fs.existsSync(configured) ? configured : path.join(ROOT, 'scripts', 'sources.json')
}

/** 读取用户登记的源配置（方向与文件角色），不受控制台临时文件影响 */
function sourceConfig() {
  return readJsonFile(userSourcesFile(), { sourceDir: '', directions: [], files: [] })
}

/** 当前生效的源目录：运行参数中的 sourceDir 优先，留空时回退 sources 配置 */
function effectiveSourceDir() {
  return resolveWorkspacePath(loadConsoleConfig().sourceDir) || String(sourceConfig().sourceDir || '')
}

/** 当前用于解析的 sources 文件：控制台临时配置优先，否则使用用户配置的路径 */
function currentSourcesFile() {
  if (fs.existsSync(CONSOLE_SOURCES)) return CONSOLE_SOURCES
  return userSourcesFile()
}

/** 用上传文件生成一份临时 sources 配置，解析器无需感知 Web 控制台 */
function writeConsoleSources(sourceDir, directionId, fileNames, roles = {}) {
  const configured = new Map(sourceConfig().files.map((file) => [file.file, file]))
  const direction = sourceConfig().directions.find((item) => item.id === directionId)
  const files = fileNames.map((rawName) => {
    const name = safeBasename(rawName)
    const registered = configured.get(name)
    const role = roles[name] || registered?.role || 'canonical'
    // 已登记文件保留其真实方向与 profile：批量导入多方向文档时，不能被当前选中的单一方向覆盖，
    // 否则后端/AI/场景文档会被当作前端 profile 解析而切不出题目，看起来像“只解析了一个”。
    const fileDirection = registered?.directionId || directionId
    const fileDirectionConfig = sourceConfig().directions.find((item) => item.id === fileDirection) || direction
    // 继承用户 sources.json 中同名文件的关键词与 profile；新上传文件回退到方向级配置。
    const matchKeywords = Array.isArray(registered?.matchKeywords)
      ? registered.matchKeywords
      : (fileDirectionConfig?.matchKeywords || []).slice()
    return {
      file: name,
      role,
      directionId: fileDirection,
      profile: registered?.profile || inferProfile(fileDirection, name),
      matchKeywords,
      enabled: registered?.enabled !== false
    }
  })
  writeJsonFile(CONSOLE_SOURCES, {
    version: '2.0.0',
    sourceDir,
    directions: sourceConfig().directions,
    files
  })
  return files.length
}

/**
 * 为本次解析生成范围受限的 sources 文件：严格只包含勾选的文件，逐一处理。
 * 配置来源取「用户主 sources.json + 控制台临时配置」的并集：临时配置可能只保留最近一次导入的
 * 文件，若只以它为注册表，之前导入但仍勾选的文档会被误过滤，导致“只解析一个”。
 * @param {string[]} fileNames 勾选的文件名列表
 * @returns {{file:string, selected:Array, missing:string[]}|null} scope 文件与命中/缺失清单；无有效文件时返回 null
 */
function createScopedSourcesFile(fileNames) {
  const base = readJsonFile(currentSourcesFile(), { sourceDir: '', directions: [], files: [] })
  const main = sourceConfig()
  // 合并两处配置，同名以临时配置（较新）为准。
  const registered = new Map()
  for (const file of [...(main.files || []), ...(base.files || [])]) {
    if (file && file.file) registered.set(file.file, file)
  }
  const requested = [...new Set(fileNames.map(safeBasename).filter(Boolean))]
  const directions = main.directions || base.directions || []
  const fallbackDirection = directions[0]?.id || 'backend'
  const sourceDir = effectiveSourceDir()
  const selected = []
  const missing = []
  for (const name of requested) {
    const known = registered.get(name)
    if (known) {
      selected.push(known)
      continue
    }
    // 主配置与临时配置都未登记：若文件确实存在于源目录，用保存的源目录与方向构造最小配置，
    // 保证勾选文件仍被解析，而不是静默丢弃。
    if (sourceDir && fs.existsSync(path.join(sourceDir, name))) {
      selected.push({
        file: name,
        role: 'derived',
        directionId: fallbackDirection,
        profile: inferProfile(fallbackDirection, name),
        matchKeywords: (directions.find((item) => item.id === fallbackDirection)?.matchKeywords || []).slice(),
        enabled: true
      })
    } else {
      missing.push(name)
    }
  }
  if (!selected.length) return null
  const scoped = {
    ...base,
    directions: directions.length ? directions : (base.directions || []),
    sourceDir: sourceDir || base.sourceDir,
    files: selected,
    scopedAt: new Date().toISOString()
  }
  const file = path.join(GEN_DIR, 'parse-scope.json')
  writeJsonFile(file, scoped)
  return { file, selected: selected.map((item) => item.file), missing }
}

/**
 * 上传即时校验：扫描 Markdown 里的通用块标记，按注册表报告未知类型与属性问题。
 * 只读扫描，不改写原文；告警与解析报告同源，管理员在上传后即可发现拼写或属性错误。
 * @param {string} text - Markdown 原文
 * @param {string} fileName - 文件名，用于告警定位
 * @returns {string[]} 中文告警列表
 */
function scanBlockMarkers(text, fileName) {
  const warnings = []
  let inFence = false
  const lines = String(text || '').split(/\r?\n/)
  for (const [index, line] of lines.entries()) {
    // 围栏内的 ::: 是 Mermaid 样式类或代码内容，不参与块标记扫描。
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const marker = parseBlockMarker(line)
    if (!marker || marker.isClose) continue
    const location = `${fileName}:${index + 1}`
    if (!isKnownBlockType(marker.type)) {
      warnings.push(`${location}: 未登记的块类型 ::: ${marker.type}，端上将按原文平铺展示`)
      continue
    }
    const validation = validateBlockMeta(marker.type, parseBlockMeta(marker.metaRaw))
    if (!validation.valid) warnings.push(`${location}: ${marker.type} 块属性异常（${validation.errors.join('；')}）`)
  }
  return warnings
}

/** 启动一个可追踪的子任务；解析成功后自动串联渲染与构建，形成完整产物链路 */
function runJob(type, command, args, env = {}, onDone = null) {
  jobSeq += 1
  const id = `job-${String(jobSeq).padStart(4, '0')}`
  const runtime = loadConsoleConfig()
  const job = {
    id,
    type,
    status: 'running',
    startedAt: new Date().toISOString(),
    endedAt: null,
    logs: [],
    exitCode: null
  }
  jobs.set(id, job)
  if (jobs.size > runtime.jobHistoryLimit) jobs.delete(jobs.keys().next().value)

  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env } })
  const append = (text) => {
    for (const line of String(text).split(/\r?\n/)) {
      if (line.trim()) job.logs.push(line)
    }
    if (job.logs.length > runtime.jobLogLines) job.logs = job.logs.slice(-runtime.jobLogLines)
  }
  child.stdout.on('data', append)
  child.stderr.on('data', append)
  child.on('close', (code) => {
    job.status = code === 0 ? 'done' : 'failed'
    job.exitCode = code
    job.endedAt = new Date().toISOString()
    // 只在成功时执行完成回调；解析成功后在这里串联完整链路：
    // mermaid 图表渲染 → 代码高亮渲染 → 数据集构建。
    // 缺少前两步时，构建读到的是空的或过期的 diagrams/highlight.json，
    // 打出的包就没有图表与高亮产物，端上只能按源码展示。
    if (job.status === 'done' && typeof onDone === 'function') onDone()
    if (type === 'parse' && job.status === 'done') {
      runJob('render-mermaid', process.execPath, ['scripts/render-mermaid.mjs'], {}, () => {
        runJob('render-highlight', process.execPath, ['scripts/render-highlight.mjs'], {}, () => {
          runJob('build', process.execPath, ['scripts/build-dataset.mjs'])
        })
      })
    }
  })
  child.on('error', (error) => {
    job.status = 'failed'
    job.logs.push(error.message)
    job.endedAt = new Date().toISOString()
  })
  return job
}

function statusSnapshot() {
  const parseReport = readJsonFile(path.join(GEN_DIR, 'parse-report.json'), null)
  // 前端统计区按标量渲染：sections 在报告里是对象数组，直接透传会被当成 React 子节点导致整页白屏。
  // 这里收敛为标量统计字段，同时保留原报告供其他消费者使用。
  const parse = parseReport && typeof parseReport === 'object'
    ? {
        ...parseReport,
        entries: Number.isFinite(parseReport.rawCount) ? parseReport.rawCount : (Array.isArray(parseReport.entries) ? parseReport.entries.length : 0),
        uniqueEntries: Number.isFinite(parseReport.uniqueCount) ? parseReport.uniqueCount : 0,
        sections: Array.isArray(parseReport.sections) ? parseReport.sections.length : (Number.isFinite(parseReport.sections) ? parseReport.sections : 0),
        warnings: Array.isArray(parseReport.warnings) ? parseReport.warnings : []
      }
    : null
  return {
    parse,
    dataset: readJsonFile(path.join(GEN_DIR, 'manifest.json'), null),
    consoleSources: fs.existsSync(CONSOLE_SOURCES)
  }
}

/** 预览列表：只读取解析产物，不产生任何文件 */
function previewList(params) {
  const parsed = readJsonFile(path.join(GEN_DIR, 'parsed-entries.json'), { entries: [], sections: [], directions: [] })
  const direction = params.get('direction') || ''
  const section = params.get('section') || ''
  const keyword = (params.get('q') || '').trim().toLowerCase()
  const limit = Math.min(100, Math.max(1, Number(params.get('limit') || loadConsoleConfig().previewLimit)))
  const offset = Math.max(0, Number(params.get('offset') || 0))
  const filtered = (parsed.entries || []).filter((entry) => {
    if (direction && entry.directionId !== direction) return false
    if (section && entry.sectionId !== section) return false
    if (!keyword) return true
    return `${entry.title} ${entry.sectionTitle} ${entry.tags?.join(' ') || ''} ${entry.source || ''}`
      .toLowerCase()
      .includes(keyword)
  })
  return {
    total: filtered.length,
    limit,
    offset,
    directions: parsed.directions || [],
    sections: (parsed.sections || []).filter((item) => !direction || item.directionId === direction),
    items: filtered.slice(offset, offset + limit).map((entry) => ({
      id: entry.id,
      directionId: entry.directionId,
      sectionId: entry.sectionId,
      sectionTitle: entry.sectionTitle,
      title: entry.title,
      source: entry.source,
      sourceLine: entry.sourceLine,
      timeBudget: entry.timeBudget || '',
      tags: entry.tags || [],
      minutes: entry.minutes,
      sourceHash: entry.sourceHash,
      answerPreview: String(entry.answer || '').slice(0, 260)
    }))
  }
}

/** 预览详情：返回完整原文；字段缺失时收窄为安全值，避免界面白屏 */
function previewDetail(entryId) {
  const parsed = readJsonFile(path.join(GEN_DIR, 'parsed-entries.json'), { entries: [] })
  const entry = (parsed.entries || []).find((item) => item.id === entryId)
  if (!entry) return null
  return {
    ...entry,
    answerPreview: String(entry.answer || '').slice(0, 260),
    tags: Array.isArray(entry.tags) ? entry.tags : [],
    minutes: Number.isFinite(entry.minutes) ? entry.minutes : 0,
    source: String(entry.source || '')
  }
}

/** 重置内容产物：保留运行参数，只清空解析/构建结果与任务历史 */
function resetConsoleArtifacts() {
  const cleared = []
  const reset = (file, value, label) => {
    writeJsonFile(file, value)
    cleared.push(label)
  }
  reset(path.join(GEN_DIR, 'parsed-entries.json'), { version: '2.0.0', entries: [], sections: [], directions: [], warnings: [] }, '解析结果')
  reset(path.join(GEN_DIR, 'parse-report.json'), null, '解析报告')
  reset(path.join(GEN_DIR, 'catalog-index.json'), null, '目录索引')
  reset(path.join(GEN_DIR, 'manifest.json'), null, '构建清单')
  reset(path.join(GEN_DIR, 'dataset-bundle.json'), null, '下载数据集')
  for (const name of ['dataset-entry-packages', 'entry-packages']) {
    const dir = path.join(GEN_DIR, name)
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true })
      cleared.push('旧版分包残留')
    }
  }
  if (fs.existsSync(CONSOLE_SOURCES)) {
    try {
      fs.unlinkSync(CONSOLE_SOURCES)
    } catch {
      writeJsonFile(CONSOLE_SOURCES, { version: '2.0.0', sourceDir: '', directions: sourceConfig().directions, files: [] })
    }
    cleared.push('临时源配置')
  }
  jobs.clear()
  cleared.push('任务历史')
  return cleared
}

function listSourceFiles() {
  const sourceDir = effectiveSourceDir()
  if (!sourceDir || !fs.existsSync(sourceDir)) return []
  const configured = new Map(sourceConfig().files.map((file) => [file.file, file]))
  return fs.readdirSync(sourceDir)
    .filter((name) => /\.md$/i.test(name))
    .map((name) => {
      const stat = fs.statSync(path.join(sourceDir, name))
      const current = configured.get(name)
      return {
        name,
        size: stat.size,
        directionId: current?.directionId || '',
        profile: current?.profile || inferProfile(current?.directionId || 'backend', name),
        role: current?.role || 'derived'
      }
    })
}

function serveStatic(res, url) {
  const requested = decodeURIComponent(url.split('?')[0])
  const relative = requested === '/' ? 'index.html' : requested.replace(/^\/+/, '')
  const target = path.resolve(DIST_DIR, relative)
  if (!isInside(DIST_DIR, target) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    const fallback = path.join(DIST_DIR, 'index.html')
    if (!fs.existsSync(fallback)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('console dist not found; run npm run console:build')
      return
    }
    fs.createReadStream(fallback).pipe(res)
    return
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(target)] || 'application/octet-stream' })
  fs.createReadStream(target).pipe(res)
}

async function handleApi(req, res, url) {
  const pathOnly = url.split('?')[0]
  const params = new URLSearchParams(url.split('?')[1] || '')

  if (pathOnly === '/api/preview' && req.method === 'GET') {
    sendJson(res, 200, previewList(params))
    return
  }

  const detailMatch = /^\/api\/preview\/(.+)$/.exec(pathOnly)
  if (detailMatch && req.method === 'GET') {
    const detail = previewDetail(decodeURIComponent(detailMatch[1]))
    sendJson(res, detail ? 200 : 404, detail || { message: 'entry not found' })
    return
  }

  if (pathOnly === '/api/config' && req.method === 'GET') {
    sendJson(res, 200, {
      sourceDir: effectiveSourceDir(),
      directions: sourceConfig().directions,
      console: loadConsoleConfig(),
      status: statusSnapshot()
    })
    return
  }

  if (pathOnly === '/api/console-config' && req.method === 'GET') {
    sendJson(res, 200, loadConsoleConfig())
    return
  }

  if (pathOnly === '/api/console-config' && req.method === 'POST') {
    const body = await readBody(req)
    const current = loadConsoleConfig()
    const next = {
      ...current,
      title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : current.title,
      subtitle: typeof body.subtitle === 'string' && body.subtitle.trim() ? body.subtitle.trim() : current.subtitle,
      sourcesFile: typeof body.sourcesFile === 'string' && body.sourcesFile.trim() ? body.sourcesFile.trim() : current.sourcesFile,
      sourceDir: typeof body.sourceDir === 'string' ? body.sourceDir.trim() : current.sourceDir,
      previewLimit: clampNumber(body.previewLimit ?? current.previewLimit, current.previewLimit, 1, 100),
      refreshIntervalMs: clampNumber(body.refreshIntervalMs ?? current.refreshIntervalMs, current.refreshIntervalMs, 500, 60000),
      jobHistoryLimit: clampNumber(body.jobHistoryLimit ?? current.jobHistoryLimit, current.jobHistoryLimit, 10, 500),
      jobLogLines: clampNumber(body.jobLogLines ?? current.jobLogLines, current.jobLogLines, 50, 2000)
    }
    writeJsonFile(CONSOLE_CONFIG_FILE, next)
    console.log(`[console] 运行参数已更新：sourceDir=${effectiveSourceDir() || '未设置'}`)
    sendJson(res, 200, { success: true, console: loadConsoleConfig() })
    return
  }

  if (pathOnly === '/api/files' && req.method === 'GET') {
    sendJson(res, 200, { files: listSourceFiles() })
    return
  }

  if (pathOnly === '/api/import' && req.method === 'POST') {
    const body = await readBody(req)
    const directionId = String(body.directionId || '')
    if (!sourceConfig().directions.some((item) => item.id === directionId)) {
      sendJson(res, 400, { success: false, message: '请先选择有效方向' })
      return
    }
    if (!Array.isArray(body.files) || body.files.length === 0) {
      sendJson(res, 400, { success: false, message: '没有上传文件' })
      return
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = path.join(UPLOAD_DIR, stamp)
    fs.mkdirSync(dir, { recursive: true })
    const names = []
    const blockWarnings = []
    for (const item of body.files) {
      const name = safeBasename(item?.name)
      if (!name.endsWith('.md')) continue
      const content = String(item?.content || '')
      fs.writeFileSync(path.join(dir, name), content)
      blockWarnings.push(...scanBlockMarkers(content, name))
      names.push(name)
    }
    const count = writeConsoleSources(dir, directionId, names)
    sendJson(res, 200, { success: true, count, sourceDir: dir, directionId, blockWarnings })
    return
  }

  if (pathOnly === '/api/import/path' && req.method === 'POST') {
    const body = await readBody(req)
    const directionId = String(body.directionId || '')
    if (!sourceConfig().directions.some((item) => item.id === directionId)) {
      sendJson(res, 400, { success: false, message: '请先选择有效方向' })
      return
    }
    const names = Array.isArray(body.files) ? body.files.map(safeBasename).filter((name) => name.endsWith('.md')) : []
    if (!names.length) {
      sendJson(res, 400, { success: false, message: '请至少选择一个 Markdown 文件' })
      return
    }
    const sourceDir = effectiveSourceDir()
    if (!sourceDir) {
      sendJson(res, 400, { success: false, message: '请先在运行参数中配置源目录' })
      return
    }
    for (const name of names) {
      if (!isInside(sourceDir, path.resolve(sourceDir, name))) {
        sendJson(res, 400, { success: false, message: `非法路径：${name}` })
        return
      }
    }
    const roles = Object.fromEntries(sourceConfig().files.map((file) => [file.file, file.role]))
    const count = writeConsoleSources(sourceDir, directionId, names, roles)
    sendJson(res, 200, { success: true, count, sourceDir, directionId })
    return
  }

  if (pathOnly === '/api/sources/reset' && req.method === 'POST') {
    if (fs.existsSync(CONSOLE_SOURCES)) fs.rmSync(CONSOLE_SOURCES)
    sendJson(res, 200, { success: true, sourceFile: userSourcesFile() })
    return
  }

  if (pathOnly === '/api/parse' && req.method === 'POST') {
    const body = await readBody(req)
    const requested = Array.isArray(body.files) ? [...new Set(body.files.map(safeBasename).filter(Boolean))] : []
    let sourcesFile = currentSourcesFile()
    let scope = []
    let missing = []
    if (requested.length) {
      const scoped = createScopedSourcesFile(requested)
      if (!scoped) {
        sendJson(res, 400, {
          success: false,
          message: `所选 ${requested.length} 个文档均不在已登记列表或源目录中，请先导入或重新勾选`,
          scope: [],
          missing: requested
        })
        return
      }
      sourcesFile = scoped.file
      scope = scoped.selected
      missing = scoped.missing
    }
    const job = runJob('parse', process.execPath, ['scripts/parse-interview-md.mjs'], {
      SOURCES_FILE: sourcesFile
    })
    sendJson(res, 200, { success: true, job, scope, missing })
    return
  }

  if (pathOnly === '/api/build' && req.method === 'POST') {
    const job = runJob('build', process.execPath, ['scripts/build-dataset.mjs'])
    sendJson(res, 200, { success: true, job })
    return
  }

  if (pathOnly === '/api/status' && req.method === 'GET') {
    sendJson(res, 200, statusSnapshot())
    return
  }

  if (pathOnly === '/api/jobs' && req.method === 'GET') {
    sendJson(res, 200, { jobs: [...jobs.values()].reverse() })
    return
  }

  const jobMatch = /^\/api\/job\/(.+)$/.exec(pathOnly)
  if (jobMatch && req.method === 'GET') {
    const job = jobs.get(jobMatch[1])
    sendJson(res, job ? 200 : 404, job ? job : { message: 'job not found' })
    return
  }

  if (pathOnly === '/api/reset' && req.method === 'POST') {
    const body = await readBody(req)
    if (body.confirm !== true) {
      sendJson(res, 400, { success: false, message: '重置需要显式确认，请传入 confirm: true' })
      return
    }
    sendJson(res, 200, { success: true, cleared: resetConsoleArtifacts() })
    return
  }

  if (pathOnly === '/api/download/bundle' && req.method === 'GET') {
    const bundleFile = path.join(GEN_DIR, 'dataset-bundle.json')
    let body = ''
    let manifest = null
    if (fs.existsSync(bundleFile)) {
      body = fs.readFileSync(bundleFile, 'utf8')
      const bundle = readJsonFile(bundleFile, null)
      manifest = bundle?.manifest || null
    } else {
      const catalog = readJsonFile(path.join(GEN_DIR, 'catalog-index.json'), null)
      manifest = readJsonFile(path.join(GEN_DIR, 'manifest.json'), null)
      if (!catalog || !manifest) {
        sendJson(res, 404, { message: '请先构建数据集' })
        return
      }
      body = JSON.stringify({ version: '1.0.0', manifest, catalog })
    }
    const fileName = datasetFileName(manifest)
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Content-Length': Buffer.byteLength(body)
    })
    res.end(body)
    return
  }

  sendJson(res, 404, { message: 'not found' })
}

const server = http.createServer(async (req, res) => {
  const url = req.url || '/'
  if (url.startsWith('/api/')) {
    try {
      await handleApi(req, res, url)
    } catch (error) {
      sendJson(res, 500, { message: error instanceof Error ? error.message : String(error) })
    }
    return
  }
  serveStatic(res, url)
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。请先关闭旧进程，或使用 CONSOLE_PORT=其他端口 npm run console:start。`)
  } else {
    console.error(error instanceof Error ? error.message : String(error))
  }
  process.exitCode = 1
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Tech Buddy console API: http://127.0.0.1:${PORT}`)
})
