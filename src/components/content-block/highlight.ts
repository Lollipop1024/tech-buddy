/**
 * 轻量代码高亮：把代码切分为带类型的 token，供小程序端按色渲染。
 *
 * 不依赖任何第三方高亮库（离线小程序体积敏感），覆盖通用语法：
 * 注释 / 字符串 / 数字 / 关键字 / 标点 / 普通文本。注释与字符串优先匹配，
 * 保证其内部的「关键字」不会被误高亮，逐字保真（含换行与缩进）。
 */

export type TokenType = 'keyword' | 'string' | 'comment' | 'number' | 'punct' | 'plain'

export interface CodeToken {
  text: string
  type: TokenType
}

/** 以 `#` 作为行注释的语言（其余默认 `//`） */
const HASH_LINE_COMMENT = new Set<string>([
  'py', 'python', 'rb', 'ruby', 'sh', 'bash', 'shell', 'zsh', 'yaml', 'yml', 'toml',
  'dockerfile', 'makefile', 'cfg', 'ini', 'nginx', 'perl', 'r', 'jl'
])

const KEYWORDS = [
  'const', 'let', 'var', 'function', 'fn', 'func', 'return', 'if', 'else', 'elif', 'for', 'while', 'do',
  'switch', 'case', 'default', 'break', 'continue', 'new', 'class', 'extends', 'implements', 'super', 'this',
  'self', 'import', 'export', 'from', 'as', 'try', 'catch', 'finally', 'throw', 'throws', 'typeof', 'instanceof',
  'in', 'of', 'void', 'yield', 'delete', 'await', 'async', 'def', 'pass', 'raise', 'with', 'lambda', 'and',
  'or', 'not', 'nil', 'null', 'undefined', 'true', 'false', 'public', 'private', 'protected', 'static', 'final',
  'interface', 'type', 'struct', 'enum', 'package', 'namespace', 'using', 'go', 'defer', 'chan', 'select',
  'fallthrough', 'map', 'range', 'echo', 'print', 'console', 'require', 'module', 'end', 'then', 'unless',
  'int', 'float', 'double', 'string', 'bool', 'boolean', 'byte', 'long', 'short', 'char'
]

const KW_SRC = KEYWORDS.join('|')

/**
 * 将代码切分为 token 序列（保留换行与缩进，逐字保真）。
 * @param code - 原始代码
 * @param lang - 围栏语言标识（用于选择行注释风格）
 * @returns 有序 token 数组，渲染端按顺序拼接即可还原原文
 */
export function tokenizeCode(code: string, lang?: string | null): CodeToken[] {
  const tokens: CodeToken[] = []
  const langKey = (lang || '').toLowerCase().trim()
  const lineComment = HASH_LINE_COMMENT.has(langKey) ? '#' : '\\/\\/'
  const re = new RegExp(
    '(\\/\\*[\\s\\S]*?\\*\\/|' + lineComment + '[^\\n]*)' + // 1 注释（块注释 / 行注释）
      '|("(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)' + // 2 字符串（含模板串）
      '|(\\b\\d+(?:\\.\\d+)?\\b)' + // 3 数字
      '|(\\b(?:' + KW_SRC + ')\\b)' + // 4 关键字
      '|([{}()\\[\\];,.<>=+\\-*/&|!?:@#%^~]+)' + // 5 标点
      '|([\\s\\S])', // 6 普通字符（含换行，保真）
    'g'
  )

  const push = (type: TokenType, text: string) => {
    const lastTok = tokens[tokens.length - 1]
    // 连续普通字符合并，减少节点数；其余类型各自成 token
    if (lastTok && lastTok.type === type && type === 'plain') lastTok.text += text
    else tokens.push({ type, text })
  }

  let m: RegExpExecArray | null
  while ((m = re.exec(code)) !== null) {
    if (m[1] !== undefined) push('comment', m[1])
    else if (m[2] !== undefined) push('string', m[2])
    else if (m[3] !== undefined) push('number', m[3])
    else if (m[4] !== undefined) push('keyword', m[4])
    else if (m[5] !== undefined) push('punct', m[5])
    else push('plain', m[6])
  }
  return tokens
}
