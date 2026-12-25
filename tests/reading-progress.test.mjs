// 当前阅读记录契约测试：类型、持久化分键、保存时机、恢复入口与清除方式。
// 沿用仓库既有风格，以源码/文档文本断言守住跨文件约定，避免运行时依赖 Taro。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => fs.existsSync(path.join(root, rel))

test('领域类型包含当前阅读记录且不含作答字段', () => {
  const types = read('src/types/knowledge.ts')
  assert.ok(types.includes('export interface ReadingProgress'), '缺少 ReadingProgress 类型')
  assert.ok(types.includes('readingRecords: ReadingProgress[]'), '用户态未纳入当前阅读记录')
  for (const field of ['catalogKey', 'ownerKey', 'entryId', 'sectionId', 'scrollTop', 'updatedAt']) {
    assert.ok(types.includes(`${field}:`), `ReadingProgress 缺少字段 ${field}`)
  }
  for (const forbidden of ['answerKeys', 'score', 'correct', 'options']) {
    assert.ok(!types.includes(forbidden), `阅读记录不应包含作答字段 ${forbidden}`)
  }
})

test('服务层按用户与题库分键，实现读写、校验与容量裁剪', () => {
  const service = read('src/services/knowledge.ts')
  for (const fn of [
    'export function buildCatalogKey',
    'export function readingRecordKey',
    'export function findReadingProgress',
    'export function upsertReadingProgress',
    'export function clearReadingProgress',
    'export function clearAllReadingProgress'
  ]) {
    assert.ok(service.includes(fn), `服务层缺少 ${fn}`)
  }
  assert.ok(service.includes('const MAX_READING_RECORDS = 8'), '阅读记录容量上限缺失')
  assert.ok(service.includes("export const LOCAL_OWNER_KEY = 'local'"), '未登录作用域标识缺失')
  assert.ok(service.includes('function normalizeReadingProgress'), '缺少形状校验闸门')
  assert.ok(/readingRecords: dedupeReadingRecords/.test(service), '写入时未去重裁剪')
  assert.match(
    service,
    /export function clearHistory[\s\S]*?history: \[\][\s\S]*?readingRecords: \[\][\s\S]*?historyClearedAt: Date\.now\(\)/,
    '清空历史必须同时清理当前阅读记录并写入 tombstone'
  )
})

test('追踪 Hook 覆盖进入、滚动节流、隐藏落盘与恢复', () => {
  assert.ok(exists('src/hooks/useReadingTracker.ts'), '缺少阅读位置追踪 Hook')
  const hook = read('src/hooks/useReadingTracker.ts')
  for (const token of ['usePageScroll', 'useDidHide', 'useUnload', 'Taro.pageScrollTo', 'buildCatalogKey']) {
    assert.ok(hook.includes(token), `追踪 Hook 缺少 ${token}`)
  }
  assert.ok(hook.includes('const SCROLL_SAVE_THROTTLE_MS = 500'), '滚动写入缺少节流')
  assert.ok(hook.includes('useEffect(() => () => flush(), [flush])'), '组件卸载时未强制落盘')
  assert.ok(hook.includes('restoreScrollTop <= 0'), '未区分恢复进入与从头阅读')
})

test('路由可携带恢复位置，详情页消费并启动追踪', () => {
  const router = read('src/router/index.ts')
  assert.match(router, /goEntry = \([\s\S]*?entryId: string,[\s\S]*?resumeScrollTop = 0,[\s\S]*?directionId\?: DirectionId[\s\S]*?\)/)
  assert.ok(router.includes('&resume='), '路由未携带恢复参数')
  const entry = read('src/pages/entry/index.tsx')
  assert.ok(entry.includes('router.params.resume'), '详情页未读取恢复参数')
  assert.ok(entry.includes('useReadingTracker'), '详情页未启动位置追踪')
})

test('详情页跳转预取正文分片，目录与正文并行加载', () => {
  const router = read('src/router/index.ts')
  const service = read('src/services/knowledge.ts')
  const hook = read('src/hooks/useKnowledge.ts')
  const page = read('src/pages/entry/index.tsx')

  // 路由层：携带方向 hint 并在跳转前触发预取
  assert.ok(router.includes('directionId?: DirectionId'), 'goEntry 缺少方向参数')
  assert.ok(router.includes('&direction='), '路由未携带方向 hint')
  assert.ok(router.includes('prefetchEntryAnswer(directionId, entryId)'), '跳转前未按条预取正文')

  // 服务层：预取复用同一份 entryAnswerCache，失败静默不影响导航
  assert.ok(service.includes('export function prefetchEntryAnswer'), '缺少按条预取服务函数')
  assert.ok(service.includes('void loadEntryAnswer(directionId, entryId).catch('), '预取未吞掉失败')
  assert.ok(service.includes('export function asDirectionId'), '缺少方向参数守卫')
  assert.ok(!router.includes('prefetchDirectionAnswers'), '路由仍按整方向预取（真机会超 1MB）')

  // Hook 层：目录未就绪时可用 hint 并行加载，且按条拉取当前条目
  assert.ok(hook.includes('hintedDirectionId?: DirectionId'), 'useEntry 未接收方向 hint')
  assert.ok(hook.includes('entry?.directionId ?? hintedDirectionId'), '未优先使用目录真实方向')
  assert.ok(hook.includes('loadEntryAnswer(directionId, entryId)'), 'Hook 未按 entryId 拉取正文')

  // 页面层：外部参数经守卫收窄后传入 hook
  assert.ok(page.includes('asDirectionId(router.params.direction)'), '详情页未收窄方向参数')
  assert.ok(page.includes('useEntry(entryId, hintedDirectionId)'), '详情页未传入方向 hint')
})

test('阅读历史写入不因正文合并后的对象引用变化而重复触发', () => {
  const page = read('src/pages/entry/index.tsx')
  assert.ok(page.includes('const resolvedEntryId = entry?.id'), '缺少稳定的条目 ID 依赖')
  assert.ok(page.includes('[resolvedEntryId, markRead]'), 'markRead 依赖仍是 entry 对象')
})

test('首页提供记录入口、冷启动提示与继续/清除操作', () => {
  const home = read('src/pages/home/index.tsx')
  for (const token of [
    'ResumeReadingDialog',
    '当前阅读记录',
    'handleResume',
    'handleRestart',
    'handleClearRecord',
    'findReadingProgress'
  ]) {
    assert.ok(home.includes(token), `首页缺少 ${token}`)
  }
  // 卡片只保留「继续 / 清除」：「重来」与「继续」进同一条目、仅滚动位置不同，且误触会删记录
  assert.ok(!home.includes('>重来<'), '首页卡片仍残留「重来」按钮')
  const dialog = read('src/components/knowledge/ResumeReadingDialog.tsx')
  for (const label of ['继续上次阅读', '从头开始', '暂不提示']) {
    assert.ok(dialog.includes(label), `弹窗缺少操作 ${label}`)
  }
  assert.ok(exists('src/components/knowledge/ResumeReadingDialog.module.scss'), '弹窗缺少样式文件')
})

test('文档说明保存时机、清除方式与多设备/多题库边界', () => {
  const dataModel = read('docs/data-model.md')
  assert.ok(dataModel.includes('### 5.1 当前阅读记录'), '数据模型缺少阅读记录章节')
  assert.ok(dataModel.includes('**保存时机**'), '未明确保存时机')
  assert.ok(dataModel.includes('**恢复与清除**'), '未明确恢复与清除方式')
  assert.ok(dataModel.includes('跨设备同步由 §5.2 的可控同步机制完成'), '未说明多设备边界与同步机制')
  const plan = read('docs/tech-buddy-plan.md')
  assert.ok(plan.includes('阅读位置追踪'), '规划文档未同步详情页职责')
  const ui = read('docs/ui-design-spec.md')
  assert.ok(ui.includes('### 4.1.2 当前阅读记录与恢复提示'), '设计规范未同步展示位置')
})
