/**
 * 端上代码高亮：直接用 highlight.js 在运行时把源码转成 token 数组。
 *
 * 为什么不依赖构建期产物：
 * 原方案「构建生成 token → 写入数据集 → 云端分片 → 端上校验」有四个环节，
 * 任一环节数据未同步就会出现「部分代码块高亮、部分不高亮」。改为端上直接高亮后，
 * 所有代码块走同一条路径，无需重新解析/上传数据集即可生效，也不受云端旧数据影响。
 *
 * 体积控制：只注册数据集实际出现的语言，用 highlight.js/lib/core 按需引入，
 * 避免 common 全量包膨胀主包。新增语言标记时须同步此处注册与别名映射。
 */
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import http from 'highlight.js/lib/languages/http'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import lua from 'highlight.js/lib/languages/lua'
import nginx from 'highlight.js/lib/languages/nginx'
import properties from 'highlight.js/lib/languages/properties'
import python from 'highlight.js/lib/languages/python'
import sql from 'highlight.js/lib/languages/sql'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

/** 单个高亮 token：文本 + 内联颜色 */
export interface HighlightToken {
  text: string
  color: string
}

/** 深色代码块上的高对比配色，与构建期 code-highlight.mjs 保持一致 */
const TOKEN_COLORS: Record<string, string> = {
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

/** 兜底前景色：代码块默认文字色 */
const DEFAULT_TOKEN_COLOR = '#e2e8f0'
/** 语言别名 → 注册名 */
const LANGUAGE_ALIASES: Record<string, string> = {
  html: 'xml',
  vue: 'xml',
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  conf: 'nginx',
  yml: 'yaml',
  docker: 'dockerfile',
  htm: 'xml'
}

let registered = false
/** 延迟注册语言：只在首次高亮时执行，避免模块加载开销 */
function ensureLanguages(): void {
  if (registered) return
  hljs.registerLanguage('xml', xml)
  hljs.registerLanguage('javascript', javascript)
  hljs.registerLanguage('typescript', typescript)
  hljs.registerLanguage('java', java)
  hljs.registerLanguage('python', python)
  hljs.registerLanguage('sql', sql)
  hljs.registerLanguage('json', json)
  hljs.registerLanguage('bash', bash)
  hljs.registerLanguage('css', css)
  hljs.registerLanguage('nginx', nginx)
  hljs.registerLanguage('yaml', yaml)
  hljs.registerLanguage('properties', properties)
  hljs.registerLanguage('lua', lua)
  hljs.registerLanguage('dockerfile', dockerfile)
  hljs.registerLanguage('http', http)
  registered = true
}

/** 还原 highlight.js 输出的 HTML 实体，端上 Text 直接显示纯文本 */
function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_match, decimal) => String.fromCodePoint(parseInt(decimal, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

/** 把高亮 HTML 的 span class 转成带颜色的 token 数组，相邻同色合并 */
function toTokens(html: string): HighlightToken[] {
  const tokens: HighlightToken[] = []
  const stack: string[] = []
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
 * 运行时高亮源码。
 * @param code - 围栏内的源码原文
 * @param lang - 围栏语言标识，如 html / java / js；空值时按常见语言自动识别
 * @returns token 数组；源码为空或高亮失败时返回 null（调用方降级为原文展示）
 */
export function highlightCode(code: string, lang: string): HighlightToken[] | null {
  if (typeof code !== 'string' || !code) return null
  ensureLanguages()
  const declared = String(lang).trim().toLowerCase()
  const resolved = LANGUAGE_ALIASES[declared] ?? declared
  try {
    const result = resolved && hljs.getLanguage(resolved)
      ? hljs.highlight(code, { language: resolved, ignoreIllegals: true })
      : hljs.highlightAuto(code, [
          'xml', 'javascript', 'typescript', 'java', 'python', 'sql', 'json',
          'bash', 'css', 'nginx', 'yaml', 'properties', 'lua', 'dockerfile', 'http'
        ])
    const tokens = toTokens(result.value)
    return tokens.length ? tokens : null
  } catch {
    return null
  }
}
