// 数据集驱动的界面契约：本地种子、四方向导航与阅读进度均已接入页面。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const exists = (rel) => fs.existsSync(path.join(root, rel))
const catalog = JSON.parse(read('src/mock/knowledge-catalog.json'))

test('本地种子为结构完整的最小样本，四方向与章节齐全', () => {
  // 种子已瘦身：保留全部分类与章节，每个章节保留少量代表性条目，
  // 正文与构建期产物随目录发布到云端，不再打进小程序主包。
  assert.equal(catalog.directions.length, 4)
  assert.ok(catalog.sections.length > 0, '种子缺少章节')
  assert.ok(catalog.categories.length > 0, '种子缺少分类')
  assert.ok(catalog.entries.length > 0, '种子缺少条目')
  // 每个章节都至少有一条条目，保证离线兜底时列表与详情链路可走通。
  const perSection = new Map()
  for (const entry of catalog.entries) {
    perSection.set(entry.categoryId, (perSection.get(entry.categoryId) ?? 0) + 1)
  }
  for (const section of catalog.sections) {
    assert.ok((perSection.get(section.id) ?? 0) > 0, `章节 ${section.id} 没有任何条目`)
  }
  // 四方向都必须有内容，否则首页方向卡会缺项。
  for (const direction of catalog.directions) {
    const count = catalog.entries.filter((entry) => entry.directionId === direction.id).length
    assert.ok(count > 0, `方向 ${direction.id} 没有任何条目`)
  }
  assert.ok(catalog.entries.every((entry) => typeof entry.answer === 'string' && entry.answer.length > 0))
  assert.ok(catalog.entries.every((entry) => !('hasOutline' in entry) && !('outlineVersion' in entry)))
})

test('本地种子不携带构建期产物，避免主包体积膨胀', () => {
  // 图表与代码高亮产物体积占比最高，端上缺失时按源码降级展示。
  assert.ok(catalog.entries.every((entry) => !('diagrams' in entry)), '种子仍携带图表产物')
  assert.ok(catalog.entries.every((entry) => !('highlightedBlocks' in entry)), '种子仍携带高亮产物')
  // 种子体积需控制在主包预算内（约 200KB）。
  const bytes = Buffer.byteLength(JSON.stringify(catalog))
  assert.ok(bytes < 200 * 1024, `种子体积 ${(bytes / 1024).toFixed(0)}KB 超出预算`)
})

test('服务层提供方向/章节派生与面向读者的摘要清洗', () => {
  const service = read('src/services/knowledge.ts')
  for (const fn of [
    'buildDirectionViews',
    'buildSectionViews',
    'getDirectionEntries',
    'getSectionEntries',
    'findDirection',
    'findSection',
    'displayTitle',
    'displaySummary',
    'displayTags'
  ]) {
    assert.ok(service.includes(`export function ${fn}`), `缺少服务函数 ${fn}`)
  }
  assert.ok(service.includes('entry.sectionTitle ?? \'\''), '检索未覆盖章节名')
})

test('目录加载失败只向用户展示可理解文案，技术细节仅进日志', () => {
  const service = read('src/services/knowledge.ts')
  assert.ok(service.includes("return fallback('暂时无法连接云端，已显示本地内容')"))
  assert.ok(service.includes("console.warn('[catalog] 云端目录读取失败，已回退本地目录', error)"))
  assert.ok(!service.includes('已回退本地示例'), '技术回退文案不应出现在 UI 提示中')
  assert.ok(!service.includes('（${reason}）'), '不得把异常原始 message 拼进用户文案')
})

test('列表摘要清洗代码围栏、表格分隔行与图表源码', () => {
  const service = read('src/services/knowledge.ts')
  assert.ok(service.includes('function cleanSummaryText'), '缺少摘要清洗函数')
  assert.ok(service.includes('SUMMARY_DIAGRAM_MARK'), '缺少图表源码片段识别')
  assert.ok(service.includes('.replace(/<br\\s*\\/?>/gi'), '未处理 <br/> 标记')
  assert.ok(service.includes('.replace(/\\\\([|*-])/g'), '未还原 Markdown 转义符')
  const home = read('src/pages/home/index.module.scss')
  assert.ok(home.indexOf('max-width: 72ch') > home.indexOf('@media (min-width: 1024px)'), 'ch 限宽应只出现在桌面断点内')
})

test('纯文本标题位置统一走 displayTitle 清洗行内 Markdown 标记', () => {
  const service = read('src/services/knowledge.ts')
  // 清洗规则覆盖行内代码、粗体/斜体/删除线与链接/图片，只保留可读文本
  assert.ok(service.includes('.replace(/`([^`]+)`/g'), 'displayTitle 未剥离行内代码标记')
  assert.ok(service.includes('.replace(/\\*\\*([^*]+)\\*\\*/g'), 'displayTitle 未剥离粗体标记')
  assert.ok(service.includes('.replace(/\\[([^\\]]+)\\]\\([^)]*\\)/g'), 'displayTitle 未剥离链接标记')
  // 所有渲染 entry.title 的纯文本位置都必须经过 displayTitle，防止反引号直出
  const entryList = read('src/components/knowledge/EntryListItem.tsx')
  assert.ok(entryList.includes('displayTitle(entry.title)'), '列表项标题未清洗')
  const entryPage = read('src/pages/entry/index.tsx')
  for (const spot of ['displayTitle(entry.title)', 'displayTitle(previous.title)', 'displayTitle(next.title)', 'displayTitle(item.title)']) {
    assert.ok(entryPage.includes(spot), `详情页缺少标题清洗：${spot}`)
  }
  const home = read('src/pages/home/index.tsx')
  assert.ok(home.includes('displayTitle(resumeEntry.title)'), '首页当前阅读记录标题未清洗')
  assert.ok(home.includes('title={displayTitle('), '恢复弹窗标题未清洗')
})

test('构建配置保留 px 单位，方向卡宽度由具体类名控制', () => {
  const config = read('config/index.ts')
  assert.ok(
    (config.match(/pxtransform:\s*\{\s*enable:\s*false\s*\}/g) || []).length >= 2,
    'mini/h5 两端都必须关闭 px→rpx 转换，否则字号会减半'
  )
  const home = read('src/pages/home/index.module.scss')
  assert.ok(home.includes('.gridItem'), '卡片宽度必须通过具体类名控制')
  assert.ok(!/^\s*\.grid\s*>\s*\*\s*\{/m.test(home), '通配子选择器会被 Taro CSS Modules 丢弃')
  const card = read('src/components/knowledge/DirectionCard.tsx')
  assert.ok(card.includes('className ?'), '方向卡未接收页面传入的宽度类名')
})

test('Hooks 暴露方向视图、章节条目与阅读进度', () => {
  const hooks = read('src/hooks/useKnowledge.ts')
  for (const hook of ['useDirectionViews', 'useSectionViews', 'useDirectionEntries', 'useSectionEntries', 'useReadingProgress']) {
    assert.ok(hooks.includes(`export function ${hook}`), `缺少 Hook ${hook}`)
  }
  assert.match(hooks, /useSearchEntries\(keyword: string, categoryId = '', directionId = ''\)/, '检索 Hook 未支持方向筛选')
})

test('正文按条懒加载：详情页进入时只拉取当前条正文', () => {
  const hooks = read('src/hooks/useKnowledge.ts')
  const service = read('src/services/knowledge.ts')
  const entry = read('src/pages/entry/index.tsx')

  // 服务层提供按条拉正文与清缓存的能力；端上禁止再走整片 getEntries。
  assert.ok(service.includes('export async function loadEntryAnswer'), '服务层缺少按条拉正文')
  assert.ok(service.includes("callCloud<EntryAnswerResult>('getEntry'"), '服务层未调用 getEntry')
  assert.ok(service.includes('export function prefetchEntryAnswer'), '服务层缺少按条预取')
  assert.ok(service.includes('export function clearAnswersCache'), '服务层缺少正文缓存清理')
  assert.ok(service.includes('const answersCache = new Map<DirectionId'), '按方向缓存应仅保留给诊断用途')

  // Hook 在条目无正文时按条拉取，并暴露正文加载态与错误态。
  assert.ok(hooks.includes('loadEntryAnswer(directionId, entryId)'), 'Hook 未按条拉取正文')
  assert.ok(hooks.includes('isAnswerLoading'), 'Hook 未暴露正文加载态')
  assert.ok(hooks.includes("setAnswerError('network')"), 'Hook 未记录网络失败态')
  assert.ok(hooks.includes("setAnswerError('missing')"), 'Hook 未区分正文未发布')

  // 详情页区分「加载中 / 正文 / 未发布 / 加载失败」四种状态。
  assert.ok(entry.includes('isAnswerLoading'), '详情页未消费正文加载态')
  assert.ok(entry.includes('entry.answer ?'), '详情页未按正文是否就绪分支渲染')
  assert.ok(entry.includes("answerError === 'missing'"), '详情页未区分正文未发布')
})

test('管理台按方向自动路由：单方向包增量发布，多方向包整包发布', () => {
  const admin = read('src/pages/admin/home/index.tsx')
  const api = read('src/services/admin.api.ts')

  assert.ok(admin.includes('detectDirections'), '管理台未推断导入包的方向')
  assert.ok(admin.includes('publishDirection'), '管理台未使用按方向发布')
  assert.ok(admin.includes('publishCatalog'), '管理台未保留整包发布')
  assert.ok(api.includes("callCloud<PublishDirectionResult>('replaceDirection'"), '服务层未封装 replaceDirection')
  assert.ok(api.includes("callCloud<PublishCatalogResult>('replaceCatalog'"), '服务层未封装 replaceCatalog')
})

test('管理台支持一次选择多个数据集文件批量导入', () => {
  const admin = read('src/pages/admin/home/index.tsx')

  // chooseMessageFile 的 count 上限为 100，支持一次多选。
  assert.ok(admin.includes('count: 100'), '批量导入未开启多选')
  // 逐个文件独立解析，单个文件损坏不影响其它文件。
  assert.ok(admin.includes('for (const file of files)'), '批量导入未逐文件解析')
  assert.ok(admin.includes('failures.push'), '批量导入未收集失败文件')
  // 同一方向多个文件时后选者覆盖先选者。
  assert.ok(admin.includes('latestByDirection'), '批量导入未处理同方向多文件的覆盖语义')
  assert.ok(admin.includes('批量导入数据包'), '管理台未提供批量导入入口')
})

test('模拟器单选对话框下提供连续导入兜底', () => {
  const admin = read('src/pages/admin/home/index.tsx')

  // 开发者工具模拟器的系统文件对话框只能单选：导入单个文件成功后
  // 用 showModal 询问是否继续导入下一个，避免反复点按钮。
  assert.ok(admin.includes('继续导入下一个数据包'), '缺少连续导入的询问文案')
  assert.ok(admin.includes('showModal'), '未使用弹窗询问继续导入')
  // 只在单文件导入时询问；真机一次多选（files.length > 1）不打扰。
  assert.ok(admin.includes('if (files.length === 1)'), '未区分单文件与多文件场景')
})

test('管理台收敛为导入发布与反馈处理两个入口', () => {
  const admin = read('src/pages/admin/home/index.tsx')
  const config = read('src/app.config.ts')

  assert.ok(admin.includes('批量导入数据包'), '缺少导入入口')
  assert.ok(admin.includes('反馈管理'), '缺少反馈入口')
  assert.ok(admin.includes('goAdminFeedback'), '反馈入口未接路由')
  // 其余能力已移除：整包草稿、整包导入、清空、编辑页跳转。
  assert.ok(!admin.includes('useAdminCatalogDraft'), '仍残留草稿发布')
  assert.ok(!admin.includes('clearCatalog'), '仍残留一键清空')
  assert.ok(!admin.includes('整包导入'), '仍残留整包导入')
  assert.ok(!admin.includes('goAdminCategories'), '仍残留专题维护入口')
  assert.ok(!admin.includes('goAdminEntries'), '仍残留条目维护入口')
  assert.ok(config.includes("pages: ['home/index', 'feedback/index']"), '分包仍注册已删页面')
})

test('页面按数据集层级组织：首页方向卡、专题章节、详情轨道、我的进度', () => {
  const home = read('src/pages/home/index.tsx')
  const categories = read('src/pages/categories/index.tsx')
  const category = read('src/pages/category/index.tsx')
  const entry = read('src/pages/entry/index.tsx')
  const favorites = read('src/pages/favorites/index.tsx')
  const mine = read('src/pages/mine/index.tsx')

  assert.ok(home.includes('DirectionCard'), '首页缺少方向卡片')
  assert.ok(home.includes('ReadingCalendar'), '首页缺少阅读日历')
  assert.ok(home.includes('useDailyGreeting'), '首页缺少每日问候')
  assert.ok(mine.includes('useReadingProgress'), '阅读进度应收敛到我的页')
  assert.ok(categories.includes('useSectionViews'), '专题页未按章节分组')
  assert.ok(categories.includes('directionId'), '专题页缺少方向筛选')
  assert.ok(category.includes('useSectionEntries'), '章节页未使用章节 Hook')
  assert.ok(category.includes('timeBudget'), '章节页未展示备考时长')
  assert.ok(home.includes("onClick={() => goCategories('', '', 'section', true)}"), '首页搜索入口未透传聚焦标记跳转专题页')
  assert.ok(!home.includes('<Input'), '首页不应内嵌搜索输入框，避免与专题页重复')
  assert.ok(categories.includes('styles.sectionRow'), '专题索引未改为专题行导航')
  assert.ok(categories.includes("<ThemeIcon name='bookopen'"), '专题行缺少图标')
  assert.ok(!entry.includes('EntryOutline'), '详情页仍引用大纲组件')
  assert.ok(!entry.includes('useEntryDetail'), '详情页仍加载条目详情包')
  assert.ok(entry.includes('AnswerContent'), '详情页缺少原文视图')
  assert.ok(entry.includes('styles.rail'), '详情页缺少桌面章节轨道')
  assert.ok(favorites.includes('searchEntries'), '收藏页未复用检索')
  assert.ok(mine.includes('progress.byDirection'), '我的页缺少方向进度')
})

test('方向卡片与桌面搜索入口具备响应式样式', () => {
  assert.ok(exists('src/components/knowledge/DirectionCard.tsx'))
  assert.ok(exists('src/components/knowledge/DirectionCard.module.scss'))
  const shell = read('src/components/layout/AppShell.tsx')
  const shellStyles = read('src/components/layout/AppShell.module.scss')
  assert.ok(shell.includes('goCategories'), '桌面导航缺少搜索跳转')
  assert.ok(shellStyles.includes('.search'), '桌面导航缺少搜索样式')
})

test('专题跳转支持方向、关键词、组织方式与聚焦标记参数', () => {
  const router = read('src/router/index.ts')
  assert.match(router, /export function goCategories\(/, '路由缺少专题跳转函数')
  assert.match(router, /directionId = ''[\s\S]*?keyword = ''[\s\S]*?mode: 'section' \| 'updated' = 'section'[\s\S]*?focusSearch = false/, '路由缺少方向/关键词/组织方式/聚焦参数')
  assert.ok(router.includes('/pages/categories/index'), '专题路由缺失')
})

test('中文关键词跨端解码后可展示并可检索', () => {
  const router = read('src/router/index.ts')
  const page = read('src/pages/categories/index.tsx')
  assert.ok(router.includes('export function decodeQueryParam'), '缺少路由参数解码工具')
  assert.ok(router.includes('decodeURIComponent(decoded)'), '解码工具未调用 decodeURIComponent')
  assert.ok(page.includes('decodeQueryParam(router.params.keyword)'), '专题页未解码关键词')
  assert.ok(page.includes('decodeQueryParam(router.params.direction)'), '专题页未解码方向参数')
  // 数据侧确认关键词确实存在，避免把检索失败误判为路由问题
  const keyword = '线程池'
  const hits = catalog.entries.filter((entry) => JSON.stringify(entry).includes(keyword))
  assert.ok(hits.length > 0, '测试关键词应在种子中存在')
  assert.equal(encodeURIComponent(keyword), '%E7%BA%BF%E7%A8%8B%E6%B1%A0')
})

test('大纲与模型服务产物已全部移除', () => {
  const removed = [
    'src/types/outline.ts',
    'src/constants/outline.ts',
    'src/services/outline.ts',
    'src/services/entry-detail.ts',
    'src/components/knowledge/EntryOutline.tsx',
    'src/components/knowledge/OutlineBlock.tsx',
    'src/components/knowledge/OutlineNav.tsx',
    'cloudfunctions/admin/actions/entry.js',
    'scripts/outline-spec.json',
    'scripts/outline-tools.mjs',
    'scripts/generate-outlines.mjs',
    'scripts/validate-outline.mjs',
    'scripts/llm-output.mjs',
    'scripts/llm-endpoint.mjs',
    'tools/console/conversion-state.mjs',
    'docs/outline-spec.md',
    'docs/llm-outline-conversion.md',
    'tests/outline-contract.test.mjs',
    'tests/llm-endpoint.test.mjs'
  ]
  for (const file of removed) {
    assert.ok(!exists(file), `残留文件：${file}`)
  }
  const pkg = JSON.parse(read('package.json'))
  assert.ok(!('outline:generate' in pkg.scripts))
  assert.ok(!('outline:validate' in pkg.scripts))
  assert.ok(!read('src/types/index.ts').includes('./outline'))
  assert.ok(!read('src/services/index.ts').includes('./outline'))
})

test('管理台两页统一使用共享样式，编辑页已清理', () => {
  for (const page of ['home', 'feedback']) {
    const source = read(`src/pages/admin/${page}/index.tsx`)
    assert.ok(source.includes('../admin.module.scss'), `${page} 未使用共享样式`)
  }
  assert.ok(exists('src/pages/admin/admin.module.scss'))
  assert.ok(!exists('src/pages/admin/home/index.module.scss'))
  assert.ok(!exists('src/components/knowledge/CategoryCard.tsx'))
  for (const page of ['categories', 'entries', 'settings']) {
    assert.ok(!exists(`src/pages/admin/${page}/index.tsx`), `已删页面 ${page} 仍存在`)
  }
  assert.ok(!exists('src/hooks/useAdminCatalogDraft.ts'), '整包草稿 hook 未删除')
})

test('UI 规范文档已清除历史画布与出题页面描述', () => {
  const spec = read('docs/ui-design-spec.md')
  assert.ok(spec.includes('版本：v4.0'))
  assert.ok(!spec.includes('pixso.cn/app/design'))
  assert.ok(!spec.includes('2:188'))
  assert.ok(!spec.includes('每日招呼'))
})
