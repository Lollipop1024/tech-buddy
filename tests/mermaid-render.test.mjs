// Mermaid 预渲染契约：渲染器产物、种子数据、端上降级与云端校验保持一致。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import {
  RENDERER_VERSION,
  extractMermaidBlocks,
  hashSource,
  parseFlowchart,
  renderMermaid
} from '../scripts/lib/mermaid-lite.mjs'

const require = createRequire(import.meta.url)
const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const seed = JSON.parse(read('src/mock/knowledge-catalog.json'))
const catalogActions = require('../cloudfunctions/admin/actions/catalog.js')
const SVG_PREFIX = 'data:image/svg+xml;charset=utf-8,'
const SAMPLE = 'flowchart TD\n  U([用户]) --> A["LLM Agent<br/>思考 → 行动 循环"]\n  A --> F([最终答案])'

/** 解码产物的 SVG 正文，便于断言结构而非仅检查长度 */
function decodeSvg(diagram) {
  return decodeURIComponent(diagram.svg.slice(SVG_PREFIX.length))
}

test('渲染器版本在构建脚本与端上类型中一致', () => {
  const types = read('src/types/knowledge.ts')
  const match = /export const MERMAID_RENDERER_VERSION = '([^']+)'/.exec(types)
  assert.ok(match, '端上缺少渲染器版本常量')
  assert.equal(match[1], RENDERER_VERSION)
})

test('按围栏顺序提取 Mermaid 源码，普通代码块不混入', () => {
  const blocks = extractMermaidBlocks('```js\nconst a = 1\n```\n\n```mermaid\nflowchart TD\n  A --> B\n```')
  assert.deepEqual(blocks, ['flowchart TD\n  A --> B'])
  assert.deepEqual(extractMermaidBlocks('正文无围栏'), [])
})

test('flowchart 解析保留形状、class、边标签与回边', () => {
  const graph = parseFlowchart(
    'flowchart TD\n  A([用户]) -->|"调用工具"| B["Agent<br/>循环"]:::react\n  B -.->|"反馈"| A\n  classDef react fill:#e9fbf4,stroke:#2bd9a0\n'
  )
  assert.ok(graph)
  assert.equal(graph.direction, 'TD')
  assert.equal(graph.nodes.get('A').shape, 'stadium')
  assert.equal(graph.nodes.get('B').shape, 'rect')
  assert.equal(graph.nodes.get('B').cssClass, 'react')
  assert.equal(graph.styles.get('react').fill, '#e9fbf4')
  assert.equal(graph.edges.length, 2)
  assert.equal(graph.edges[0].label, '调用工具')
  assert.equal(graph.edges[1].dashed, true)
})

test('渲染产物是自包含 SVG data URI，中文换行与样式类均落地', () => {
  const diagram = renderMermaid(SAMPLE)
  assert.ok(diagram)
  assert.ok(diagram.svg.startsWith(SVG_PREFIX))
  assert.ok(diagram.width > 0 && diagram.height > 0)
  assert.equal(diagram.sourceHash, hashSource(SAMPLE.trim()))
  const svg = decodeSvg(diagram)
  assert.match(svg, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg, /marker-end="url\(#arrowhead\)"/)
  assert.match(svg, /<tspan/)
  assert.ok(svg.includes('思考 → 行动 循环'), '中文标签不应丢失')
  assert.ok(svg.includes('&lt;br/&gt;') === false, '<br/> 应拆成 tspan 而非转义显示')
})

test('不支持的语法返回 null，交由端上按源码展示', () => {
  assert.equal(renderMermaid('这是一段普通文本'), null)
  assert.equal(renderMermaid('flowchart TD\n  A -->|未闭合 B'), null)
  assert.equal(renderMermaid('sequenceDiagram\n  A->>B: hi'), null)
})

test('渲染结果确定：相同源码的哈希与 SVG 完全一致', () => {
  const first = renderMermaid(SAMPLE)
  const second = renderMermaid(SAMPLE)
  assert.equal(first.sourceHash, second.sourceHash)
  assert.equal(first.svg, second.svg)
})

test('图表产物与 answer 的 mermaid 围栏一一对应', () => {
  // 本地种子已瘦身为结构完整的最小样本，不再携带构建期图表产物，
  // 因此这里用固定 fixture 验证渲染能力本身，而非依赖种子内容。
  const answer = ['说明文字', '```mermaid', SAMPLE, '```'].join('\n')
  const blocks = extractMermaidBlocks(answer)
  assert.equal(blocks.length, 1, '未从围栏中提取到 mermaid 源码')
  const diagram = renderMermaid(blocks[0])
  assert.ok(diagram, '渲染器未能产出图表')
  assert.equal(diagram.sourceHash, hashSource(blocks[0].trim()))
  assert.equal(diagram.rendererVersion, RENDERER_VERSION)
  assert.ok(diagram.svg.startsWith(SVG_PREFIX))
  assert.ok(diagram.svg.length <= 256 * 1024)
  assert.match(decodeSvg(diagram), /<svg /)
  assert.ok(answer.includes('```mermaid'), 'answer 原文未被图表替代')
})

test('云端校验保留合法图表，丢弃重复 index、非法地址与超大产物', () => {
  const answer = ['```mermaid', SAMPLE, '```'].join('\n')
  const blocks = extractMermaidBlocks(answer)
  const rendered = renderMermaid(blocks[0])
  assert.ok(rendered, '渲染器未能产出图表')
  const valid = { index: 0, ...rendered }
  const oversized = { ...valid, index: 1, svg: SVG_PREFIX + 'x'.repeat(256 * 1024) }
  const invalidUri = { ...valid, index: 2, svg: 'javascript:alert(1)' }
  const duplicate = { ...valid, index: 0 }
  const base = seed.entries[0]
  const entry = { ...base, diagrams: [valid, duplicate, invalidUri, oversized] }
  // 骨架不再承载构建期产物（否则 getCatalog 响应体会超云函数 1MB 上限），
  // 产物闸门因此落在正文分片拆分处：非法与超限产物在落库前被丢弃。
  const validated = catalogActions.validateCatalog({
    ...seed,
    entries: [entry]
  })
  assert.ok(!('diagrams' in validated.entries[0]), '骨架条目仍携带图表产物')
  const shard = catalogActions.splitAnswersByDirection([entry])
  const payload = shard[entry.directionId][entry.id]
  assert.equal(payload.diagrams.length, 1)
  assert.equal(payload.diagrams[0].index, valid.index)
})

test('端上正文、图表组件与构建脚本已形成闭环', () => {
  const answer = read('src/components/knowledge/AnswerContent.tsx')
  const block = read('src/components/knowledge/MermaidBlock.tsx')
  const build = read('scripts/build-dataset.mjs')
  const page = read('src/pages/entry/index.tsx')
  // 分块渲染时 mermaid 序号要加上块之前的围栏偏移，才能命中按全文序号生成的图表产物。
  assert.match(answer, /diagramIndex: isMermaid \? diagramOffset \+ mermaidIndex\+\+ : undefined/)
  assert.ok(answer.includes('<MermaidBlock'), '正文未接入图表组件')
  assert.ok(answer.includes('<CodePiece'), '缺少源码降级渲染')
  assert.ok(block.includes('mode=\'widthFix\''), '缺少适配宽度的图表模式')
  assert.ok(block.includes('scrollX'), '原图模式缺少横向滚动')
  assert.ok(block.includes('MERMAID_RENDERER_VERSION'), '图表组件未校验版本')
  assert.ok(build.includes('diagrams: diagramMap.get(entry.id) || undefined'), '构建脚本未合并图表产物')
  assert.ok(page.includes('diagrams={entry.diagrams}'), '详情页未传递图表产物')
})

test('正文与小程序的全局排版约束已收敛', () => {
  const app = read('src/app.scss')
  const shell = read('src/components/layout/AppShell.tsx')
  const shellStyle = read('src/components/layout/AppShell.module.scss')
  const design = read('src/styles/design.scss')
  const answerStyle = read('src/components/knowledge/AnswerContent.module.scss')
  assert.ok(app.includes('font-size: 28rpx'), '全局字号未改为可缩放单位')
  assert.match(app, /line-height: 1\.6/)
  assert.ok(shell.includes('<SafeAreaTop />'), '移动端头部未接入安全区')
  assert.ok(shellStyle.includes('env(safe-area-inset-bottom, 0px)'), '底部留白未包含安全区')
  assert.match(design, /@mixin text\(\$size, \$weight: 400, \$color: \$text, \$line-height: 1\.6\)/)
  assert.ok(!/^\.content\s*\{[^}]*max-width:\s*72ch/s.test(answerStyle), '小程序正文仍依赖 ch 单位')

  const listStyle = read('src/components/knowledge/EntryListItem.module.scss')
  const homeStyle = read('src/pages/home/index.module.scss')
  const directionStyle = read('src/components/knowledge/DirectionCard.module.scss')
  assert.ok(listStyle.includes('max-width: 140px'), '列表徽标/标签缺少截断')
  assert.ok(listStyle.includes('padding: 14px 16px'), '列表项内边距与内容卡不一致')
  assert.ok(listStyle.includes('font-size: 15px'), '列表标题字号与卡片排版不一致')
  const iconBlock = homeStyle.match(/\.updateIcon\s*\{([\s\S]*?)\}/)
  assert.ok(iconBlock, '最近更新入口缺少图标槽')
  assert.ok(iconBlock[1].includes('width: 36px') && iconBlock[1].includes('--primary-soft'), '图标槽尺寸/底色不符合规范')
  assert.ok(homeStyle.includes('gap: 12px;\n  margin-top: 24px;'), '图标与文字间距未统一为 12px')
  const homePage = read('src/pages/home/index.tsx')
  assert.ok(homePage.includes("<ThemeIcon name='history' size='md' state='active' />"), '最近更新未使用主题图标')
  const uiSpec = read('docs/ui-design-spec.md')
  assert.ok(uiSpec.includes('列表项图标决策'), '列表项图标决策未沉淀到规范')
  assert.ok(homeStyle.includes('.dailyCard {\n  @include ui.surface-card;'), '今日推荐卡未使用统一白卡样式')
  assert.ok(homeStyle.indexOf('max-width: 72ch') > homeStyle.indexOf('@media (min-width: 1024px)'), '首页 ch 限宽应只出现在桌面断点内')
  assert.ok(directionStyle.includes('font-size: 12px'), '方向卡片辅助文字未提升字号')
  // 底栏高度随视口缩放，留白必须同步缩放：H5 用 rem，小程序用 rpx；
  // 安卓真机会丢弃 calc(rpx + env())，必须保留一条无 calc 的纯 rpx 兜底。
  assert.ok(shellStyle.includes('padding-bottom: calc(3.75rem'), 'H5 底部留白未随根字号缩放')
  assert.ok(shellStyle.includes('padding-bottom: 150rpx;'), '安卓真机缺少纯 rpx 底部留白兜底')
  assert.ok(shellStyle.includes('padding-bottom: calc(150rpx'), 'iOS 安全区留白缺失')
  assert.ok(shellStyle.includes('padding-bottom: 0;'), '桌面端仍需归零底部留白')
})
