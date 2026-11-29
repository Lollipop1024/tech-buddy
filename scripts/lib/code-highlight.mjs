'use strict'
/**
 * 构建期代码高亮：用 highlight.js 把 answer 中的非 mermaid 代码块转成带内联样式的 HTML。
 *
 * 为什么在构建期做：小程序端没有稳定的富文本语法高亮运行时，引入 highlight.js 会显著增大主包；
 * 构建期生成带 inline style 的 span 后，端上只需 RichText 渲染，降级时仍展示原文代码块。
 * 产物随目录发布，与 Mermaid 预渲染共用「构建期生成 + 版本化 + 失败降级」的链路。
 */
import hljs from 'highlight.js/lib/common'

/** 高亮产物版本：版本变化时端上不使用旧产物 */
export const HIGHLIGHT_VERSION = '1.0.0'
/**
 * 单块源码体积上限（字符）：过长的代码块原始体积超过此值时才降级为源码展示。
 * 32000 字符可覆盖完整多文件 demo，是真正的源码级硬上限。
 */
const MAX_CODE_CHARS = 32000
/**
 * 单块高亮产物（token JSON）体积上限（字符）。
 * 与云端 MAX_HIGHLIGHT_TEXT_CHARS(64KB) 同口径：按 token 文本实际长度估算，
 * 不再用「每个 token +32 字符」的粗放算法（那会让 2000 token 必然爆表）。
 */
const MAX_HTML_CHARS = 64 * 1024
/**
 * 单块 token 数上限：与云函数 catalog.js、端上 knowledge.ts 的
 * MAX_HIGHLIGHT_TOKENS(2000) 三处对齐。
 * 超过上限时不再整块丢弃，而是截断 token 并保留剩余源码为单个 token，
 * 保证「所有代码块都有产物」——多代码块场景下靠后的长块不会突然失去高亮。
 */
const MAX_TOKENS = 2000
/** 兜底 token 颜色：高亮后被截断的剩余源码使用代码块默认前景色 */
const TAIL_TOKEN_COLOR = '#E2E8F0'
/** 未声明语言时参与自动识别的常见语言，限制候选以避免误判与性能浪费 */
const AUTO_DETECT_LANGUAGES = [
  'java',
  'javascript',
  'typescript',
  'python',
  'sql',
  'json',
  'xml',
  'bash',
  'go',
  'rust',
  'cpp',
  'css',
  'yaml',
  'markdown',
  'nginx',
  'properties',
  'lua',
  'dockerfile',
  'http'
]
/** 深色代码块上的高对比配色；原 One Dark 配色在此背景上偏暗，整体提亮一档 */
const TOKEN_COLORS = {
  'hljs-keyword': '#d19aff',
  'hljs-built_in': '#ffd085',
  'hljs-type': '#ffd085',
  'hljs-class': '#ffd085',
  'hljs-title': '#82cfff',
  'hljs-titleclass_': '#ffd085',
  'hljs-function': '#82cfff',
  'hljs-params': '#d8dfeb',
  'hljs-string': '#a8e6a1',
  'hljs-number': '#ffc078',
  'hljs-literal': '#ffc078',
  'hljs-comment': '#a6b1c4',
  'hljs-quote': '#a6b1c4',
  'hljs-attr': '#ffc078',
  'hljs-attribute': '#ffc078',
  'hljs-variable': '#ff9b9b',
  'hljs-template-variable': '#ff9b9b',
  'hljs-operator': '#7fe0e8',
  'hljs-punctuation': '#d8dfeb',
  'hljs-meta': '#82cfff',
  'hljs-tag': '#ff9b9b',
  'hljs-name': '#ff9b9b',
  'hljs-selector-tag': '#ff9b9b',
  'hljs-section': '#82cfff',
  'hljs-bullet': '#ffc078',
  'hljs-code': '#a8e6a1',
  'hljs-emphasis': '#d19aff',
  'hljs-strong': '#d8dfeb'
}
/** 未命中 token 映射时使用的默认文字色，与正文保持足够对比 */
const DEFAULT_TOKEN_COLOR = '#d8dfeb'

/**
 * 按围栏顺序提取非 mermaid 代码块。
 * index 与端上 parseAnswer 的 codeIndex 一致：mermaid 也占用序号但不产出高亮项。
 * @param {string} answer - 条目正文
 * @returns {Array<{index:number,lang:string,code:string}>}
 */
export function extractCodeBlocks(answer) {
  const blocks = []
  let marker = ''
  let lang = ''
  let buffer = []
  let index = 0
  for (const line of String(answer).split(/\r?\n/)) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (!marker) {
        marker = fence[1]
        lang = fence[2].trim()
        buffer = []
      } else if (fence[1][0] === marker[0]) {
        const currentIndex = index++
        if (lang.toLowerCase() !== 'mermaid' && buffer.length) {
          blocks.push({ index: currentIndex, lang, code: buffer.join('\n') })
        }
        marker = ''
        lang = ''
        buffer = []
      } else {
        buffer.push(line)
      }
      continue
    }
    if (marker) buffer.push(line)
  }
  return blocks
}

/** HTML 实体还原：端上 Text 直接渲染纯文本，必须把 highlight.js 的实体全部还原 */
function decodeEntities(text) {
  return text
    // 数字实体（highlight.js 会把单引号输出为 &#x27;，不还原就会显示成乱码）
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, decimal) => String.fromCodePoint(parseInt(decimal, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

/**
 * 把 highlight.js 的带 class HTML 解析为 token 数组。
 * 用颜色栈处理嵌套 span，输出 [{text,color}]；相邻同色 token 合并。
 * 缩进空格与换行原样保留在 text 中，由端上 Text 组件的 white-space:pre 负责排版，
 * 不再依赖 RichText 对 HTML 空白的折叠行为。
 * @param {string} html - highlight.js 输出的 HTML
 * @returns {Array<{text:string,color:string}>}
 */
function toTokens(html) {
  const tokens = []
  const stack = []
  const pattern = /<span class="([^"]+)">|<\/span>|[^<]+/g
  let match = pattern.exec(html)
  while (match !== null) {
    if (match[1]) {
      const name = String(match[1]).split(/\s+/).find((item) => TOKEN_COLORS[item])
      stack.push(name ? TOKEN_COLORS[name] : DEFAULT_TOKEN_COLOR)
    } else if (match[0] === '</span>') {
      stack.pop()
    } else {
      const text = decodeEntities(match[0])
      const color = stack[stack.length - 1] || DEFAULT_TOKEN_COLOR
      const last = tokens[tokens.length - 1]
      if (last && last.color === color) last.text += text
      else tokens.push({ text, color })
    }
    match = pattern.exec(html)
  }
  return tokens
}

/**
 * 高亮单个代码块。
 *
 * 关键修复：超出 token 上限时不再整块返回 null，而是保留前 MAX_TOKENS-1 个 token，
 * 把剩余源码拼成一个默认色 token。这样每个代码块都有产物，端上始终走 token 渲染，
 * 不会出现「同一个 answer 里前几块高亮、后几块突然变成纯文本」的割裂现象。
 * 产物 token 数恒 ≤ MAX_TOKENS，与云端/端上的闸门一致，不会被静默剔除。
 *
 * @param {string} code - 源码
 * @param {string} lang - 围栏语言标识，可为空；无法识别时自动检测
 * @returns {{lang:string,tokens:Array<{text:string,color:string}>}|null} 体积异常或高亮失败时返回 null
 */
export function highlightCodeBlock(code, lang = '') {
  if (typeof code !== 'string' || !code || code.length > MAX_CODE_CHARS) return null
  const declared = String(lang).trim().toLowerCase()
  try {
    let result
    if (declared && hljs.getLanguage(declared)) {
      result = hljs.highlight(code, { language: declared, ignoreIllegals: true })
    } else {
      result = hljs.highlightAuto(code, AUTO_DETECT_LANGUAGES)
    }
    const tokens = toTokens(result.value)
    if (!tokens.length) return null

    // 按「实际 token 文本总长」估算体积，避免每个 token 加 32 字符造成的假性超限；
    // 体积用真实 JSON 序列化长度核算，与云端 64KB 闸门同口径。
    const textLength = tokens.reduce((sum, token) => sum + token.text.length, 0)
    let finalTokens = tokens
    if (textLength > MAX_HTML_CHARS) {
      // 源码本身超过产物预算：整块降级为源码展示（这是唯一合理的降级场景）
      return null
    }
    const jsonSize = JSON.stringify(tokens).length
    if (jsonSize > MAX_HTML_CHARS) {
      // JSON 结构开销导致超限：按文本长度比例截断到预算内
      const keepRatio = MAX_HTML_CHARS / jsonSize
      const keepCount = Math.max(1, Math.floor(tokens.length * keepRatio))
      finalTokens = tokens.slice(0, keepCount)
      finalTokens.push({
        text: tokens.slice(keepCount).map((token) => token.text).join(''),
        color: TAIL_TOKEN_COLOR
      })
    }

    if (finalTokens.length > MAX_TOKENS) {
      // token 数超限：保留前段高亮，尾部源码合并为默认色 token，内容不丢失
      const kept = finalTokens.slice(0, MAX_TOKENS - 1)
      const tail = finalTokens.slice(MAX_TOKENS - 1).map((token) => token.text).join('')
      kept.push({ text: tail, color: TAIL_TOKEN_COLOR })
      finalTokens = kept
    }
    return { lang: declared || result.language || 'text', tokens: finalTokens }
  } catch {
    return null
  }
}
