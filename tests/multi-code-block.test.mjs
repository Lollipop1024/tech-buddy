// 多代码块高亮端到端契约测试：构建期产物覆盖 → 顺序对齐 → 端上匹配 → 分片合并。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { extractCodeBlocks, highlightCodeBlock } from '../scripts/lib/code-highlight.mjs'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

/** 构造含 n 个代码块的 answer，混合有语言/无语言块与 mermaid 块 */
function makeAnswer(count) {
  const pieces = []
  for (let i = 0; i < count; i += 1) {
    if (i % 3 === 2) {
      pieces.push('```mermaid', 'graph TD', `  A --> B${i}`, '```')
    } else if (i % 2 === 0) {
      pieces.push('```js', `const v${i} = ${i};`, '```')
    } else {
      pieces.push('```', `plain output ${i}`, '```')
    }
  }
  return pieces.join('\n')
}

test('extractCodeBlocks 的 index 与围栏顺序一一对应，mermaid 占号不产出', () => {
  const answer = makeAnswer(7)
  const blocks = extractCodeBlocks(answer)
  // 7 个围栏里有 2 个 mermaid，故产出 5 块
  assert.equal(blocks.length, 5)
  assert.deepEqual(blocks.map((block) => block.index), [0, 1, 3, 4, 6])
  assert.ok(blocks.every((block) => block.lang.toLowerCase() !== 'mermaid'))
})

test('多代码块全部产出高亮：构建期不再因语言优先排序丢弃靠后的块', () => {
  const answer = makeAnswer(7)
  const blocks = extractCodeBlocks(answer)
  const produced = blocks.map((block) => highlightCodeBlock(block.code, block.lang))
  assert.ok(produced.every(Boolean), '每个代码块都必须产出高亮产物')
  // 产物 index 覆盖所有围栏号，端上按 codeIndex 查询时不会落空
  assert.deepEqual(
    blocks.map((block) => block.index),
    [0, 1, 3, 4, 6]
  )
})

test('构建期按文档顺序截取，超限时不牺牲无语言块', () => {
  const render = read('scripts/render-highlight.mjs')
  const source = makeAnswer(7)
  const blocks = extractCodeBlocks(source)
  assert.ok(blocks.some((block) => !block.lang), 'fixture 必须包含无语言块')
  assert.ok(
    render.includes('const blocks = allBlocks.slice(0, MAX_BLOCKS_PER_ENTRY)'),
    '构建期必须按文档顺序截取，不再做有语言优先排序'
  )
  assert.ok(!render.includes('leftDeclared'), '构建期仍残留有语言优先排序')
})

test('端上 highlightMap 保留首个重复 index，与校验闸门一致', () => {
  const answer = read('src/components/knowledge/AnswerContent.tsx')
  assert.ok(answer.includes('if (!map.has(item.index)) map.set(item.index, item)'), '去重语义未统一为保留首个')
  assert.ok(!answer.includes('new Map<number, HighlightedBlock>((highlightedBlocks'), '仍直接 new Map 覆盖重复项')
})

test('useEntry 合并正文分片的高亮与图表产物', () => {
  const hook = read('src/hooks/useKnowledge.ts')
  assert.ok(hook.includes('setAnswerArtifacts'), '未保存分片产物')
  assert.ok(hook.includes('highlightedBlocks: payload.highlightedBlocks'), '未读取分片高亮产物')
  assert.ok(hook.includes('diagrams: payload.diagrams'), '未读取分片图表产物')
  assert.ok(
    hook.includes('highlightedBlocks: answerArtifacts.highlightedBlocks ?? entry.highlightedBlocks'),
    '分片产物未优先于骨架合并'
  )
})

test('构建产物按 index 可被端上 codeIndex 完整命中', () => {
  // 模拟端上 parseAnswer 的 codeIndex 分配：所有围栏递增，mermaid 占号
  const answer = makeAnswer(7)
  const lines = answer.split('\n')
  const codeIndexes = []
  let inFence = false
  let codeIndex = 0
  let lang = ''
  for (const line of lines) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (!inFence) {
        inFence = true
        lang = fence[2].trim()
      } else {
        inFence = false
        if (lang.toLowerCase() !== 'mermaid') codeIndexes.push(codeIndex)
        codeIndex += 1
      }
    }
  }
  const blocks = extractCodeBlocks(answer)
  assert.deepEqual(codeIndexes, blocks.map((block) => block.index), '端上 codeIndex 必须与构建期 index 对齐')
  for (const idx of codeIndexes) {
    assert.ok(blocks.some((block) => block.index === idx), `codeIndex ${idx} 无对应高亮产物`)
  }
})
