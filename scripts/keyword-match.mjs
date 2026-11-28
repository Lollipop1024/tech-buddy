'use strict'
/**
 * 四方向关键词匹配：统一规范化、词边界感知、方向评分与文件级人工确认。
 * 权威配置是 sources.json 的 directions[].matchKeywords；
 * 文件级 matchKeywords 只用于「是否需要人工确认」的提示，不决定条目归类。
 */

/** CJK 基本区与扩展 A：用于区分短语匹配和英文 token 匹配 */
const CJK = /[\u3400-\u9fff]/

/**
 * 规范化文本：去 BOM、全角转半角、统一空白、去掉 Markdown 强调符，保留词间空格。
 * 保留空格是为了让英文短语（如 vue router）按 token 序列匹配。
 */
export function normalizeKeywordText(text) {
  return String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.codePointAt(0) - 0xFEE0))
    .replace(/[\u3000\u00A0]/g, ' ')
    .replace(/[`*_~]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 判断关键词是否命中文本。
 * 含中文的关键词按去空格子串匹配；纯英文/数字关键词按 token 序列匹配，
 * 避免 'ai' 误命中 'chain'、'vue' 误命中 'review' 这类子串假阳性。
 */
export function keywordMatches(text, keyword) {
  const source = normalizeKeywordText(text)
  const token = normalizeKeywordText(keyword)
  if (!source || !token) return false

  if (CJK.test(token)) {
    return source.replace(/\s/g, '').includes(token.replace(/\s/g, ''))
  }

  const sourceTokens = source.match(/[a-z0-9+#.-]+/g) || []
  const keywordTokens = token.match(/[a-z0-9+#.-]+/g) || []
  if (!keywordTokens.length || keywordTokens.length > sourceTokens.length) return false
  for (let start = 0; start <= sourceTokens.length - keywordTokens.length; start += 1) {
    if (keywordTokens.every((part, index) => sourceTokens[start + index] === part)) return true
  }
  return false
}

/**
 * 计算单个方向对文本的命中得分。长关键词加权；文件所属方向获得小幅先验，
 * 使弱证据不会随意改写管理员在导入时选定的方向。
 */
export function scoreDirection(text, direction, fileDirectionId = '') {
  const matched = []
  let score = 0
  for (const keyword of Array.isArray(direction.matchKeywords) ? direction.matchKeywords : []) {
    if (!keywordMatches(text, keyword)) continue
    matched.push(keyword)
    score += 1 + (normalizeKeywordText(keyword).replace(/\s/g, '').length >= 4 ? 0.5 : 0)
  }
  if (direction.id === fileDirectionId) score += 0.5
  return { id: direction.id, score, matched }
}

/**
 * 为章节选择方向。只有其他方向拿到足够强的证据（得分 >= 2 且领先 >= 1）才改写，
 * 否则沿用文件方向；平票同样沿用，保证结果稳定可解释。
 */
export function resolveDirection(text, fileDirection, directions) {
  const scores = directions
    .map((direction) => scoreDirection(text, direction, fileDirection.id))
    .sort((left, right) => right.score - left.score)
  const best = scores[0]
  const second = scores[1]
  if (!best || best.score < 1) return { id: fileDirection.id, reason: 'no-keyword', scores }
  if (best.id === fileDirection.id) return { id: best.id, reason: 'keyword', matched: best.matched, scores }
  const lead = best.score - (second?.score || 0)
  if (best.score >= 2 && lead >= 1) {
    return { id: best.id, reason: 'keyword', matched: best.matched, scores }
  }
  return { id: fileDirection.id, reason: 'weak-evidence', matched: best.matched, scores }
}

/**
 * 文件级方向人工确认：优先用文件自己的 matchKeywords，留空时回退到方向关键词。
 * 仅在「本方向无命中、且其他方向有明确命中」时才返回不通过，消除空关键词导致的误报。
 */
export function checkFileDirection(preview, fileConfig, direction, directions) {
  const ownKeywords = Array.isArray(fileConfig.matchKeywords) ? fileConfig.matchKeywords : []
  const keywords = ownKeywords.length ? ownKeywords : (direction.matchKeywords || [])
  const matched = keywords.filter((keyword) => keywordMatches(preview, keyword))
  if (matched.length) return { ok: true, matched }

  const competing = []
  for (const other of directions) {
    if (other.id === direction.id) continue
    for (const keyword of Array.isArray(other.matchKeywords) ? other.matchKeywords : []) {
      if (keywordMatches(preview, keyword)) competing.push({ id: other.id, keyword })
    }
  }
  return { ok: competing.length === 0, matched: [], competing }
}
