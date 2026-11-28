// 本机 Web 控制台契约测试：只保留确定性解析、预览与单包下载链路。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => fs.existsSync(path.join(root, rel))

test('控制台入口与构建脚本齐全', () => {
  for (const file of [
    'tools/console/server.mjs',
    'tools/console/src/App.tsx',
    'tools/console/index.html',
    'tools/console/dev.mjs'
  ]) {
    assert.ok(exists(file), `缺少 ${file}`)
  }
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.scripts['console:build'], 'vite build --config tools/console/vite.config.ts')
  assert.equal(pkg.scripts['console:start'], 'node tools/console/server.mjs')
  assert.equal(pkg.scripts['console:dev'], 'node tools/console/dev.mjs')
  assert.equal(pkg.scripts.console, 'npm run console:dev')
})

test('服务端只暴露解析、预览、构建与下载接口', () => {
  const source = read('tools/console/server.mjs')
  for (const endpoint of [
    '/api/config',
    '/api/console-config',
    '/api/files',
    '/api/import',
    '/api/import/path',
    '/api/sources/reset',
    '/api/parse',
    '/api/build',
    '/api/status',
    '/api/jobs',
    '/api/reset',
    '/api/preview',
    '/api/download/bundle'
  ]) {
    assert.ok(source.includes(endpoint), `缺少接口 ${endpoint}`)
  }
  for (const dead of ['/api/llm', '/api/convert', '/api/review', '/api/config/llm', 'testLlmConnection', 'buildOutlinePrompt']) {
    assert.ok(!source.includes(dead), `废弃接口未清理：${dead}`)
  }
  assert.ok(source.includes('/api\\/preview\\/(.+)'), '缺少预览详情路由')
  assert.ok(source.includes("'127.0.0.1'"), '控制台必须只监听本机')
})

test('状态统计字段归一化为标量，避免对象渲染导致白屏', () => {
  const server = read('tools/console/server.mjs')
  assert.ok(server.includes('uniqueEntries:'), '缺少去重条目标量字段')
  assert.ok(server.includes('sections: Array.isArray(parseReport.sections)'), 'sections 未按数组长度归一化为数字')
  const app = read('tools/console/src/App.tsx')
  assert.ok(app.includes('const statNumber'), '前端缺少统计值数字守卫')
  assert.ok(app.includes('statNumber(config?.status.parse?.sections)'), '统计渲染未使用数字守卫')
})

test('批量解析覆盖全部勾选文件，预览翻页按 offset 重新请求', () => {
  const server = read('tools/console/server.mjs')
  assert.ok(server.includes('function createScopedSourcesFile'), '缺少解析范围生成')
  assert.ok(server.includes('const main = sourceConfig()'), '未合并主配置，多文件会被过滤')
  assert.ok(server.includes('fs.existsSync(path.join(sourceDir, name))'), '未对源目录文件兜底')
  assert.ok(server.includes('job, scope, missing'), '解析未返回缺失清单')
  assert.ok(server.includes('const fileDirection = registered?.directionId || directionId'), '导入多方向文档时被单一方向覆盖')
  const parse = read('scripts/parse-interview-md.mjs')
  assert.ok(parse.includes('[parse] 开始'), '解析脚本缺少逐文件进度')
  const app = read('tools/console/src/App.tsx')
  assert.ok(app.includes('const previewOffsetRef = useRef(0)'), '未保存当前页码，轮询会重置翻页')
  assert.ok(app.includes('void loadPreview() }, config?.console.refreshIntervalMs'), '轮询仍在重置页码')
  assert.ok(app.includes("params.set('offset'"), '翻页未向服务端传 offset')
  assert.ok(app.includes('void loadPreview(Math.max(0, preview.offset - preview.limit))'), '上一页未重新请求')
  assert.ok(app.includes('void loadPreview(preview.offset + preview.limit)'), '下一页未重新请求')
  assert.ok(app.includes("const [previewDirection, setPreviewDirection] = useState('')"), '预览默认未按全部方向展示')
  assert.ok(app.includes('未找到 ${missing.length} 个'), '缺少解析失败提示')
})

test('下载文件名含方向、类型与构建日期', () => {
  const server = read('tools/console/server.mjs')
  assert.ok(server.includes('function datasetFileName'), '缺少数据集文件名生成')
  assert.ok(server.includes("scope = 'all'"), '四方向齐全未用 all 标识')
  assert.ok(server.includes("scope = 'empty'"), '空数据未用 empty 标识')
  assert.ok(server.includes("`tech-buddy-${scope}-dataset-${date}.json`"), '文件名格式不含方向/类型/日期')
  assert.ok(!server.includes("tech-buddy-dataset-${Date.now()}"), '仍在使用旧的无信息文件名')
  const app = read('tools/console/src/App.tsx')
  assert.ok(app.includes('保存文件名：{datasetFileName'), '界面未提示保存文件名')
})

test('控制台产物不入库，且不再保存任何模型密钥', () => {
  const gitignore = read('.gitignore')
  assert.ok(gitignore.includes('tools/console/dist/'))
  assert.ok(!gitignore.includes('llm-config'))
  assert.ok(!exists('tools/console/llm-config.json'))
})

test('运行参数集中可配置，服务端不写死源目录', () => {
  const config = JSON.parse(read('tools/console/console-config.json'))
  for (const key of ['title', 'subtitle', 'sourcesFile', 'sourceDir', 'previewLimit', 'refreshIntervalMs', 'jobHistoryLimit', 'jobLogLines']) {
    assert.ok(key in config, `缺少运行参数 ${key}`)
  }
  const source = read('tools/console/server.mjs')
  assert.ok(source.includes('effectiveSourceDir()'))
  assert.ok(source.includes('loadConsoleConfig()'))
  assert.ok(!source.includes('BASE_SOURCES'))
})

test('临时 sources 继承用户关键词，解析范围绑定勾选文件', () => {
  const source = read('tools/console/server.mjs')
  assert.ok(!source.includes('matchKeywords: []'), '控制台仍写入空关键词')
  assert.ok(source.includes('registered?.matchKeywords'), '未继承文件级关键词')
  assert.ok(source.includes('createScopedSourcesFile'))
  assert.ok(source.includes('body.files'))
  assert.ok(source.includes('parse-scope.json'))
})

test('界面提供方向、导入、解析、预览、任务与下载', () => {
  const app = read('tools/console/src/App.tsx')
  for (const snippet of [
    '选择方向',
    'handleUpload',
    'handleParse',
    '解析结果预览',
    'download/bundle',
    'MiniProgramPreview',
    "postJson('/api/build'"
  ]) {
    assert.ok(app.includes(snippet), `界面缺少 ${snippet}`)
  }
  for (const dead of ['ENABLE_LLM_CONVERSION', 'testLlmConnection', 'conversionFeedback', 'openDrawer(\'llm\')']) {
    assert.ok(!app.includes(dead), `界面仍残留 ${dead}`)
  }
  assert.ok(read('tools/console/src/MiniProgramPreview.tsx').includes('MarkdownPreview'))
})

test('解析成功后自动构建，下载只包含权威单包', () => {
  const server = read('tools/console/server.mjs')
  assert.ok(server.includes("if (type === 'parse' && job.status === 'done')"), '解析成功未串联构建')
  assert.ok(server.includes('dataset-bundle.json'))
  assert.ok(!server.includes('fs.readdirSync(packageDir)'), '下载仍在扫描分包目录')
  const build = read('scripts/build-dataset.mjs')
  assert.ok(build.includes('dataset-bundle.json'), '构建未写出权威 bundle')
  assert.ok(build.includes('dataset-entry-packages'), '构建未清理旧分包残留')
})

test('解析后串联完整产物链路：图表渲染、代码高亮、数据集构建', () => {
  // 缺少渲染步骤时，构建读到空的 diagrams/highlight.json，
  // 打出的数据包没有图表与高亮产物，端上全部代码块按源码展示。
  const server = read('tools/console/server.mjs')
  const chain = ['render-mermaid', 'render-highlight', 'scripts/build-dataset.mjs']
  for (const step of chain) {
    assert.ok(server.includes(step), `解析后的产物链路缺少 ${step}`)
  }
  // 链路顺序：mermaid 在 highlight 之前、highlight 在 build 之前。
  const mermaidAt = server.indexOf("runJob('render-mermaid'")
  const highlightAt = server.indexOf("runJob('render-highlight'")
  const buildAt = server.indexOf("runJob('build'")
  assert.ok(mermaidAt >= 0 && highlightAt > mermaidAt && buildAt > highlightAt, '产物链路的串联顺序不正确')
})

test('渲染脚本合并写入产物，分方向解析不清掉其它方向的高亮', () => {
  // 整体覆盖会在按方向分批解析时清掉先前方向的产物。
  for (const script of ['scripts/render-mermaid.mjs', 'scripts/render-highlight.mjs']) {
    const source = read(script)
    assert.ok(source.includes('merged.entries'), `${script} 未合并既有产物`)
  }
})

test('重置显式确认且保留运行参数', () => {
  const server = read('tools/console/server.mjs')
  assert.ok(server.includes('body.confirm !== true'), '重置缺少显式确认')
  assert.ok(server.includes('resetConsoleArtifacts()'))
  const app = read('tools/console/src/App.tsx')
  assert.ok(app.includes('handleReset'))
  assert.ok(app.includes('仅清除解析结果'))
})

test('预览字段缺失时不会白屏', () => {
  const server = read('tools/console/server.mjs')
  assert.ok(server.includes("answerPreview: String(entry.answer || '').slice(0, 260)"))
  const mini = read('tools/console/src/MiniProgramPreview.tsx')
  assert.ok(mini.includes('Array.isArray(props.tags)'))
  assert.ok(mini.includes('typeof props.answer === \'string\''))
  assert.ok(!mini.includes('outlineSections'))
  const markdown = read('tools/console/src/MarkdownPreview.tsx')
  assert.ok(markdown.includes("String(content || '')"))
})
