/**
 * 小程序端 Unicode 属性正则降级工具。
 *
 * 背景：highlight.js 11.x 的 xml / python 语言模块在模块顶层直接构造了
 * `/[\p{L}_]/u`、`/[\p{XID_Start}_]\p{XID_Continue}*` + `/u` 这类 ES2018 Unicode
 * 属性转义正则。PC 微信与开发者工具使用新版 V8 可以解析，但安卓微信内置的
 * JavaScript 引擎版本较旧，会在模块加载阶段抛出
 * "Invalid property name in character class"，导致 vendors.js 加载失败、
 * `taro.js` 依赖链断裂（表现为 `module 'taro.js' is not defined`），页面整页白屏。
 *
 * 处理方式：在构建期把属性转义替换为等价的显式 Unicode 范围（即 highlight.js
 * 源码注释中保留的旧版写法）。替换只改变字符集的表示方式，不改变正则语义与
 * 高亮结果；显式范围写法在所有支持 ES5 的 JS 引擎中均可解析。
 */

/**
 * `\p{L}` / `\p{XID_Start}` 的等价显式范围。
 * 取值来自 highlight.js xml.js 源码注释中的 NAME_START_CHAR 定义，
 * 覆盖拉丁扩展、希腊、西里尔、CJK 等常见 Unicode 字母区间。
 */
const LETTER_RANGE =
  'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF' +
  '\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD'

/**
 * `\p{XID_Continue}` 的等价显式范围：在 XID_Start 基础上补充数字、连接符与组合标记。
 */
const XID_CONTINUE_RANGE = `${LETTER_RANGE}0-9_\\u00B7\\u0300-\\u036F\\u203F-\\u2040`

/**
 * 把模块源码中的 Unicode 属性转义降级为显式字符范围。
 *
 * 三种模式需分别处理：`\p{L}` 与 `\p{XID_Start}` 出现在字符类内部，直接替换为范围；
 * `\p{XID_Continue}` 出现在字符类外部，需自行包裹一层 `[]` 以保持正则合法。
 *
 * @param {string} code - 待处理的模块源码文本
 * @returns {string} 降级后的源码；未命中任何属性转义时原样返回
 */
export function downgradeUnicodePropertyRegex(code) {
  if (typeof code !== 'string' || !code.includes('\\p{')) return code
  let next = code
  next = next.replaceAll('\\p{L}', LETTER_RANGE)
  next = next.replaceAll('\\p{XID_Start}', LETTER_RANGE)
  next = next.replaceAll('\\p{XID_Continue}', `[${XID_CONTINUE_RANGE}]`)
  return next
}
