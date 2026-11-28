/**
 * 条目来源信息的清洗与结构化。
 *
 * 背景：目录条目的 `source` 字段是解析时写入的源文档文件名，格式并不统一——
 * 有的是「A-Java全栈工程师面试题.md」，有的是「1.前端.md」「3.AI.md」「4.场景题.md」，
 * 还可能带目录前缀（如「docs/1.前端.md」）或没有扩展名。首页「今日推荐」等位置
 * 需要直接展示来源，因此必须在展示层统一清洗，不能把文件名原样丢给用户。
 *
 * 清洗规则：
 * - 去掉路径前缀与 `.md` / `.markdown` 等扩展名；
 * - 去掉开头的章节序号（如「1.」「3.」「一、」）与其后紧跟的空白；
 * - 去掉「面试题」「面试文档」等后缀噪音，但保留有信息量的部分（如「模拟面试题」前的专有名词）；
 * - 清洗后为空时回退原值，保证来源行不消失。
 *
 * 该文件只做展示层处理，不改动目录数据与条目 ID。
 */

/** 来源标签的最大展示长度，超出时截断并加省略号 */
const MAX_SOURCE_LABEL = 24

/** 需要去掉的源文档扩展名 */
const SOURCE_EXTENSION = /\.(md|markdown|txt)$/i

/** 开头的章节序号：中英文数字 + 序号分隔符 */
const LEADING_ORDINAL = /^[\s#]*[0-9０-９一二三四五六七八九十]+\s*[.、．)）:：、-]\s*/

/** 结尾的通用噪音后缀，仅在这些词构成整个尾部时移除 */
const TRAILING_NOISE = /(?:面试题|面试文档|题库|文档)$/i

/**
 * 带限定词的尾缀不受噪音清理影响。
 * 「模拟面试题」「真题面试题」等去掉尾部会丢失语义，因此整条豁免。
 */
const QUALIFIED_TAIL = /(?:模拟|真题|专项|高频|经典|实战|面试实战)面试题$/i

/** 条目的来源信息 */
export interface EntrySourceInfo {
  /** 清洗后的来源名称，如「Java全栈工程师」「前端」 */
  label: string
  /** 来源文件原始名，用于长按/详情等场景 */
  raw: string
  /** 是否由引擎推断而非目录显式声明 */
  inferred: boolean
}

/**
 * 清洗单个来源文件名，得到可读标签。
 * @param raw - 原始来源字符串，可能为空、可能带路径或扩展名
 * @returns 清洗后的标签；入参为空时返回空串
 */
export function cleanSourceLabel(raw: string): string {
  if (typeof raw !== 'string') return ''
  let value = raw.trim()
  if (!value) return ''
  // 路径分隔符：只保留最后一段（文件名）
  value = value.split(/[\\/]/).pop() ?? ''
  value = value.replace(SOURCE_EXTENSION, '').trim()
  // 去掉开头序号，如「1.前端」「3.AI」「一、Java」
  value = value.replace(LEADING_ORDINAL, '').trim()
  // 去掉尾部通用噪音；仅当剩余部分仍有内容时才应用，避免把「面试题」整体删空
  if (
    !QUALIFIED_TAIL.test(value) &&
    TRAILING_NOISE.test(value) &&
    value.replace(TRAILING_NOISE, '').trim().length > 0
  ) {
    value = value.replace(TRAILING_NOISE, '').trim()
  }
  // 过长的文件名截断，保证卡片内一行可读
  if (value.length > MAX_SOURCE_LABEL) value = `${value.slice(0, MAX_SOURCE_LABEL)}…`
  return value || raw.trim()
}

/**
 * 构造条目的来源信息。
 *
 * `source` 为目录显式声明时使用其清洗结果；缺失时按「方向 + 章节」推断一个可读的
 * 来源名，保证不同类型的题目（含未显式声明来源的旧数据）都能显示来源行。
 * @param entry - 目录条目
 * @returns 来源信息；条目为空时返回 null
 */
export function entrySourceInfo(entry: {
  source?: string
  sectionTitle?: string
  directionId?: string
} | null | undefined): EntrySourceInfo | null {
  if (!entry) return null
  const raw = typeof entry.source === 'string' ? entry.source.trim() : ''
  if (raw) {
    return { label: cleanSourceLabel(raw), raw, inferred: false }
  }
  // 无显式来源：用章节名兜底，其次用方向名，保证来源行始终可见
  const fallback = (entry.sectionTitle || '').trim() || (entry.directionId || '').trim()
  if (!fallback) return null
  return { label: fallback, raw: '', inferred: true }
}
