// 受限 Markdown 渲染与构建期代码高亮契约。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import {
  HIGHLIGHT_VERSION,
  extractCodeBlocks,
  highlightCodeBlock
} from '../scripts/lib/code-highlight.mjs'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const seed = JSON.parse(read('src/mock/knowledge-catalog.json'))

test('围栏提取保留序号并跳过 mermaid，与端上 codeIndex 对齐', () => {
  const answer = [
    '正文',
    '```mermaid',
    'flowchart TD',
    'A --> B',
    '```',
    '```java',
    'int a = 1;',
    '```',
    '```',
    'x = 1',
    '```'
  ].join('\n')
  const blocks = extractCodeBlocks(answer)
  assert.deepEqual(
    blocks.map((item) => [item.index, item.lang, item.code]),
    [
      [1, 'java', 'int a = 1;'],
      [2, '', 'x = 1']
    ]
  )
})

test('显式语言与自动识别均产出安全的 token 数组', () => {
  const source = 'public class A { String s = "x"; }'
  const java = highlightCodeBlock(source, 'java')
  assert.ok(java)
  assert.equal(java.lang, 'java')
  assert.ok(java.tokens.length > 0)
  assert.ok(java.tokens.every((token) => typeof token.text === 'string' && /^#[\da-fA-F]{6}$/.test(token.color)))
  assert.equal(java.tokens.map((token) => token.text).join(''), source, 'token 拼接必须还原源码原文')

  // 单引号会被 highlight.js 输出为 &#x27;，必须还原，否则端上显示为乱码
  const quoted = highlightCodeBlock("const s = 'abc';", 'javascript')
  assert.equal(quoted.tokens.map((token) => token.text).join(''), "const s = 'abc';")

  const auto = highlightCodeBlock('SELECT * FROM users WHERE id = 1', '')
  assert.ok(auto, '自动识别应产出结果')
  assert.ok(auto.lang.length > 0)
})

test('换行与缩进保留在 token 文本中，超大代码块降级为源码展示', () => {
  const source = 'int a = 1;\n    int b = 2;'
  const multiline = highlightCodeBlock(source, 'java')
  assert.equal(multiline.tokens.map((token) => token.text).join(''), source)
  assert.ok(multiline.tokens.some((token) => token.text.includes('\n')), '换行必须原样保留')
  assert.ok(multiline.tokens.some((token) => token.text.includes('    ')), '缩进空格必须原样保留')
  // 32000 字符内的完整 demo（单块上限）必须能高亮，超过则降级
  assert.ok(highlightCodeBlock('x'.repeat(31000), 'java'), '31000 字符块应产出高亮产物')
  assert.equal(highlightCodeBlock('x'.repeat(33000), 'java'), null)
  assert.equal(highlightCodeBlock('', ''), null)
})

test('超长块截断为默认色尾 token，token 数不超上限且源码完整', () => {
  // 修复前：超过 2000 token 直接返回 null，端上整块降级为纯文本，
  // 多代码块条目里靠后的长块就表现为「高亮失效」。
  // 修复后：截断 token 并把剩余源码并入一个默认色 token，块仍然存在且内容完整。
  const dense = Array.from({ length: 900 }, (_, i) => `const v${i} = ${i};`).join('\n')
  const overTokens = highlightCodeBlock(dense, 'javascript')
  assert.ok(overTokens, '超过 2000 token 的块仍应产出高亮产物，不再整块丢弃')
  assert.ok(overTokens.tokens.length <= 2000, '产物 token 数不得超过云端上限')
  const restored = overTokens.tokens.map((token) => token.text).join('')
  assert.equal(restored, dense, '截断后必须完整保留源码，不能丢失尾部代码')
  assert.ok(
    overTokens.tokens.some((token) => /^#[0-9a-fA-F]{6}$/.test(token.color)),
    'token 颜色必须是合法 hex'
  )

  const sparse = Array.from({ length: 200 }, (_, i) => `const v${i} = ${i};`).join('\n')
  const underTokens = highlightCodeBlock(sparse, 'javascript')
  assert.ok(underTokens, '2000 token 以内的块应正常产出')
  assert.equal(underTokens.tokens.map((token) => token.text).join(''), sparse)
})

test('按真实体积估算，不再因每 token 加 32 字符而假性超限', () => {
  // 修复前 estimatedSize = Σ(text.length + 32)，2000 token 时仅固定开销就达 64000，
  // 必然超过 64KB，导致中等长度代码块也被整块丢弃。
  // 修复后按 token 文本实际长度与 JSON 序列化长度核算。
  const medium = Array.from({ length: 200 }, (_, i) => `const value${i} = ${i};`).join('\n')
  const result = highlightCodeBlock(medium, 'javascript')
  assert.ok(result, '中等长度代码块必须产出高亮产物')
  assert.ok(result.tokens.length > 100, '应生成足够的 token 体现高亮')
  assert.ok(result.tokens.every((token) => token.color && token.text.length >= 0))
})

test('高亮产物版本与 token 形状一致', () => {
  // 本地种子已瘦身为结构完整的最小样本，不再携带构建期高亮产物，
  // 因此这里用固定 fixture 验证高亮能力本身，而非依赖种子内容。
  const source = 'public class A {\n  int x = 1;\n}'
  const result = highlightCodeBlock(source, 'java')
  assert.ok(result, '高亮器未能产出结果')
  assert.equal(result.lang, 'java')
  assert.ok(Array.isArray(result.tokens) && result.tokens.length > 0)
  const indexes = new Set()
  for (const block of [{ index: 0, lang: result.lang, tokens: result.tokens, rendererVersion: HIGHLIGHT_VERSION }]) {
    assert.equal(block.rendererVersion, HIGHLIGHT_VERSION)
    assert.ok(Number.isInteger(block.index) && block.index >= 0)
    assert.ok(!indexes.has(block.index), '同一条目内 index 不得重复')
    indexes.add(block.index)
    assert.ok(block.lang.length > 0)
    assert.ok(Array.isArray(block.tokens) && block.tokens.length > 0)
    for (const token of block.tokens) {
      assert.equal(typeof token.text, 'string')
      assert.match(token.color, /^#[\da-fA-F]{6}$/)
    }
  }
  // token 文本拼回后必须与源码一致，避免内容被截断。
  assert.equal(result.tokens.map((token) => token.text).join(''), source)
})

test('端上正文渲染覆盖多级标题、分隔线、链接与表格行内解析', () => {
  const source = read('src/components/knowledge/AnswerContent.tsx')
  const style = read('src/components/knowledge/AnswerContent.module.scss')
  const types = read('src/types/knowledge.ts')
  assert.match(source, /\^\(#\{1,6\}\)\\s\+\(\.\+\)\$/, '未识别多级标题')
  assert.ok(source.includes("kind: 'divider'"), '未渲染分隔线')
  assert.ok(source.includes('orderNumber: Number(ordered[1])'), '有序列表未保留原文序号')
  assert.ok(source.includes('\\[([^\\]]+)\\]\\(([^)]+)\\)'), '未识别行内链接')
  assert.ok(source.includes('/^https?:\\/\\//i.test(url)'), '链接未做协议白名单')
  assert.ok(source.includes('renderInline(header'), '表头未复用行内解析')
  assert.ok(source.includes('renderInline(cell'), '表格单元格未复用行内解析')
  assert.ok(source.includes('const runtimeTokens = useMemo'), '未接入运行时 token 高亮')
  assert.ok(source.includes('styles.codeToken'), '未使用 Text 渲染 token')
  assert.ok(source.includes('HIGHLIGHT_RENDERER_VERSION'), '未校验高亮产物版本')
  assert.ok(style.includes('.subHeading'), '缺少多级标题样式')
  assert.ok(style.includes('.tokensCode'), '缺少高亮代码样式')
  assert.ok(style.includes('white-space: pre'), '未保留代码空白')
  assert.match(types, /export const HIGHLIGHT_RENDERER_VERSION = '([^']+)'/)
  const match = /export const HIGHLIGHT_RENDERER_VERSION = '([^']+)'/.exec(types)
  assert.equal(match[1], HIGHLIGHT_VERSION)
})

test('详情页上下篇导航视觉规范统一且缺省不占位', () => {
  const page = read('src/pages/entry/index.tsx')
  const style = read('src/pages/entry/index.module.scss')
  assert.ok(page.includes("className={styles.neighbors}"), '缺少上下篇容器')
  // 缺一篇时不再渲染占位块，剩余卡片经 flex:1 自动占满整行
  assert.ok(!page.includes('neighborPlaceholder'), '不应存在空占位块')
  assert.equal((page.match(/styles\.neighborLabel/g) || []).length, 2, '上一篇/下一篇标签未成对出现')
  assert.equal((page.match(/styles\.neighborTitle/g) || []).length, 2, '上一篇/下一篇标题未成对出现')
  assert.equal((page.match(/styles\.neighborArrowIcon/g) || []).length, 2, '方向箭头未成对出现')
  // 视觉规范：箭头独立徽标、标签弱化、标题两行截断、按压反馈、方向性位移
  assert.ok(style.includes('.neighborArrow'), '缺少方向箭头徽标样式')
  assert.ok(style.includes('.neighborNext'), '缺少下一篇样式')
  assert.ok(!style.includes('flex-direction: row-reverse'), '不应翻转布局，否则箭头会落到左侧')
  assert.ok(!/text-align:\s*right/.test(style), '导航文字不应右对齐，中文长标题需左起对齐')
  assert.ok(style.includes('-webkit-line-clamp: 2'), '标题未做两行截断')
  assert.ok(style.includes('word-break: break-word'), '标题缺少长词换行保护')
  assert.ok(style.includes('.neighbor:active'), '卡片缺少按压反馈')
  assert.ok(style.includes('translateX(-2px)'), '上一篇箭头缺少按压位移')
  assert.ok(style.includes('translateX(2px)'), '下一篇箭头缺少按压位移')
  assert.ok(style.includes('margin-top: 24px'), '与正文卡的间隔不符合规范')
  // 响应式：窄屏纵向堆叠（小程序全部机型），桌面端才并排（双轨 mixin 锚点）
  const breakpointAt = style.indexOf('@include bp.bp-wide')
  assert.ok(breakpointAt > 0, '桌面断点已改为 bp-wide 双轨 mixin')
  const narrow = style.slice(0, breakpointAt)
  const desktop = style.slice(breakpointAt)
  assert.ok(/\.neighbors\s*\{[^}]*flex-direction:\s*column/s.test(narrow), '窄屏应纵向堆叠避免标题被挤压')
  assert.ok(/\.neighbors\s*\{[^}]*flex-direction:\s*row/s.test(desktop), '桌面端应并排布局')
})

test('详情页展示章节内位置，可判断还剩多少篇', () => {
  const page = read('src/pages/entry/index.tsx')
  const style = read('src/pages/entry/index.module.scss')
  const service = read('src/services/knowledge.ts')
  const hook = read('src/hooks/useKnowledge.ts')
  // 服务层需返回位置与总数
  assert.ok(service.includes('position: number'), '邻居接口缺少位置字段')
  assert.ok(service.includes('total: number'), '邻居接口缺少总数字段')
  assert.ok(service.includes('position: index >= 0 ? index + 1 : 0'), '位置计算不正确')
  assert.ok(hook.includes('position: 0, total: 0'), '空值回退缺少位置字段')
  // 页面需渲染位置指示
  assert.ok(page.includes('第 {neighborPosition} / {neighborTotal} 篇'), '缺少位置指示文案')
  assert.ok(page.includes('styles.neighborsMeta'), '缺少位置指示容器')
  assert.ok(style.includes('.neighborsMeta'), '缺少位置指示样式')
})

test('连续阅读不累积页面栈，超阈值后替换当前页', () => {
  const router = read('src/router/index.ts')
  assert.ok(router.includes('MAX_DETAIL_STACK_DEPTH'), '缺少栈深阈值')
  assert.ok(router.includes('Taro.redirectTo({ url })'), '超阈值时未替换当前页')
  assert.ok(router.includes('getCurrentPages()'), '未读取页面栈深度')
  // 列表入口需显式重置计数，保留返回来源列表的路径
  assert.ok(router.includes('fromList = false'), 'goEntry 缺少 fromList 参数')
  for (const file of [
    'src/pages/home/index.tsx',
    'src/pages/categories/index.tsx',
    'src/pages/category/index.tsx',
    'src/pages/favorites/index.tsx'
  ]) {
    const source = read(file)
    assert.ok(
      source.includes('goEntry(entry.id, true, 0, entry.directionId)') ||
        source.includes('goEntry(lastRead.id, true)') ||
        source.includes('goEntry(dailyPick.id, true, 0, dailyPick.directionId)'),
      `${file} 的列表入口未标记 fromList 或未透传方向`
    )
  }
  // 详情页内的上下篇与轨道跳转不应重置计数
  const entry = read('src/pages/entry/index.tsx')
  assert.ok(!entry.includes('goEntry(entry.id, true)'), '详情页内跳转不应标记 fromList')
  assert.ok(entry.includes('goEntry(previous.id)'), '上一篇跳转未走连续阅读路径')
  assert.ok(entry.includes('goEntry(next.id)'), '下一篇跳转未走连续阅读路径')
})

test('详情页按来源 tab 高亮并支持返回，缺失来源时保守无高亮', () => {
  const entry = read('src/pages/entry/index.tsx')
  const shell = read('src/components/layout/AppShell.tsx')
  const tabBar = read('src/components/design/TabBar.tsx')
  const types = read('src/types/design.ts')
  const origin = read('src/utils/origin-tab.ts')
  const router = read('src/router/index.ts')
  assert.equal((entry.match(/active=\{originTab\}/g) || []).length, 2, '详情页两处导航都应高亮来源 tab')
  assert.equal((entry.match(/showBack/g) || []).length, 2, '详情页两处导航都应显示返回按钮')
  assert.ok(entry.includes('resolveOriginTab(Taro.getCurrentPages(), TAB_ROUTES)'), '未从页面栈推断来源 tab')
  assert.ok(origin.includes('export function resolveOriginTab'), '缺少来源 tab 推断纯函数')
  assert.ok(router.includes('export function goBack'), '路由层缺少返回上一页封装')
  assert.ok(shell.includes('showBack'), 'AppShell 未支持返回按钮')
  assert.ok(types.includes('export type NavActive = TabKey | null'), '缺少无高亮状态类型')
  assert.ok(shell.includes('active: NavActive'), 'AppShell 未支持无高亮')
  assert.ok(tabBar.includes('active: NavActive'), 'TabBar 未支持无高亮')
})
