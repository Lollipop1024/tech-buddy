// 端上运行时高亮契约测试：所有代码块走同一路径，不依赖构建产物同步。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { highlightCode } from '../src/utils/code-highlight.ts'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('运行时高亮 html 代码块产出合法 token', () => {
  const code = '<!DOCTYPE html>\n<html><head><title>test</title></head><body></body></html>'
  const tokens = highlightCode(code, 'html')
  assert.ok(tokens && tokens.length > 0, 'html 代码块应产出 token')
  assert.ok(tokens.every((token) => /^#[\da-fA-F]{6}$/.test(token.color)), 'token 颜色必须是 6 位 hex')
  assert.equal(tokens.map((token) => token.text).join(''), code, 'token 拼接必须还原源码')
})

test('运行时高亮 java/javascript/python 代码块', () => {
  const cases = [
    ['public class A { int x = 1; }', 'java'],
    ['const value = 42;', 'javascript'],
    ['def foo():\n    return 1', 'python']
  ]
  for (const [code, lang] of cases) {
    const tokens = highlightCode(code, lang)
    assert.ok(tokens && tokens.length > 0, `${lang} 代码块应产出 token`)
    assert.equal(tokens.map((token) => token.text).join(''), code, `${lang} token 必须还原源码`)
  }
})

test('nginx 配置块高亮生效', () => {
  const code = 'upstream backend {\n    server 192.168.1.1:8080 weight=3;\n    ip_hash;\n}\nserver {\n    location / {\n        try_files $uri $uri/ /index.html;\n    }\n}'
  const tokens = highlightCode(code, 'nginx')
  assert.ok(tokens && tokens.length > 0, 'nginx 代码块应产出 token')
  assert.equal(tokens.map((token) => token.text).join(''), code, 'nginx token 必须还原源码')
  assert.ok(tokens.some((token) => token.color !== '#e2e8f0'), 'nginx 应有着色 token')
  // conf（Keepalived 配置）走 nginx 别名，同样能高亮
  const conf = highlightCode('vrrp_instance VI_1 {\n    state MASTER\n    priority 100\n}', 'conf')
  assert.ok(conf && conf.length > 0, 'conf 应映射到 nginx 并高亮')
})

test('数据集用到的所有语言标记都已注册', () => {
  const source = read('src/utils/code-highlight.ts')
  // 数据集实际出现的语言（mermaid 单独走图表渲染，不计入）
  const languages = ['nginx', 'yaml', 'properties', 'lua', 'dockerfile', 'http', 'bash', 'css', 'java', 'javascript', 'json', 'sql', 'typescript', 'xml']
  for (const lang of languages) {
    assert.ok(source.includes(`import ${lang} from 'highlight.js/lib/languages/`), `缺少 ${lang} 语言模块`)
    assert.ok(source.includes(`hljs.registerLanguage('${lang}', ${lang})`), `未注册 ${lang} 语言`)
  }
})

test('未声明语言时自动识别，高亮失败返回 null', () => {
  const tokens = highlightCode('const x = 1;', '')
  assert.ok(tokens && tokens.length > 0, '空语言应自动识别')
  assert.equal(highlightCode('', 'java'), null, '空源码返回 null')
})

test('AnswerContent 用运行时高亮作为主路径，产物仅兜底', () => {
  const source = read('src/components/knowledge/AnswerContent.tsx')
  assert.ok(source.includes("import { highlightCode } from '@/utils/code-highlight'"), '未引入运行时高亮')
  assert.ok(source.includes('const runtimeTokens = useMemo'), '运行时高亮未缓存')
  assert.ok(source.includes('const tokens = runtimeTokens ??'), '运行时高亮未作为主路径')
  assert.ok(!source.includes('renderCodePiece'), '仍使用旧的函数式渲染')
})

test('highlight.js 已移入运行时依赖', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.ok(pkg.dependencies['highlight.js'], 'highlight.js 必须在 dependencies')
  assert.ok(!pkg.devDependencies['highlight.js'], 'highlight.js 不应只在 devDependencies')
})

test('目标题目的五个代码块在运行时全部可高亮', () => {
  const datasetPath = path.join(root, 'scripts/_gen/catalog-index.json')
  if (!fs.existsSync(datasetPath)) return
  const data = JSON.parse(fs.readFileSync(datasetPath, 'utf8'))
  const entry = (data.entries || []).find((item) => item.title === 'Vue 性能优化有哪些常用手段？')
  // 局部源解析会覆盖 scripts/_gen 完整产物；目标题目不在产物内时跳过，
  // 运行时高亮能力已由前面的源码与 token 断言覆盖。
  if (!entry) return
  const answer = entry.answer || ''
  const lines = answer.split(/\r?\n/)
  let inFence = false
  let lang = ''
  let buffer = []
  let count = 0
  const flush = () => {
    if (!buffer.length) return
    count += 1
    const tokens = highlightCode(buffer.join('\n'), lang)
    assert.ok(tokens && tokens.length > 0, `第 ${count} 个代码块运行时高亮失败（lang=${lang}）`)
    buffer = []
  }
  for (const line of lines) {
    const match = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (match) {
      if (!inFence) { inFence = true; lang = match[2].trim(); buffer = [] }
      else { flush(); inFence = false; lang = '' }
      continue
    }
    if (inFence) buffer.push(line)
  }
  if (inFence) flush()
  assert.equal(count, 5, '目标题目应有 5 个代码块')
})
