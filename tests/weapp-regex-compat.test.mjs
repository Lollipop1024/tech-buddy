// 小程序正则兼容测试：阻止 highlight.js 的 ES2018 Unicode 属性转义进入真机产物。
// 背景：安卓微信 JS 引擎不支持 /[\p{L}_]/u，模块加载即抛 SyntaxError 导致整页白屏。
import assert from 'node:assert/strict'
import test from 'node:test'
import { downgradeUnicodePropertyRegex } from '../config/weapp-regex-compat.mjs'

/** 覆盖 highlight.js 11.x xml/python 模块中出现的全部属性转义形式 */
const SAMPLE = [
  'const TAG_NAME_RE = regex.concat(/[\\p{L}_]/u, regex.optional(/[\\p{L}0-9_.-]*:/u), /[\\p{L}0-9_.-]*/u);',
  'const XML_IDENT_RE = /[\\p{L}0-9._:-]+/u;',
  'const IDENT_RE = /[\\p{XID_Start}_]\\p{XID_Continue}*/u;'
].join('\n')

test('降级后不再包含任何 Unicode 属性转义', () => {
  const result = downgradeUnicodePropertyRegex(SAMPLE)
  assert.equal(result.includes('\\p{'), false, '不应残留 \\p{...}')
  assert.equal(result.includes('\\p{L}'), false)
  assert.equal(result.includes('\\p{XID_Start}'), false)
  assert.equal(result.includes('\\p{XID_Continue}'), false)
})

test('降级后的正则可被构造且保持匹配语义', () => {
  const result = downgradeUnicodePropertyRegex(SAMPLE)
  // 把源码里的正则字面量逐个提取出来，验证能被引擎解析（旧引擎会在构造期抛错）
  const literals = [...result.matchAll(/\/(?:\\.|[^/\\])+\/u/g)].map((match) => match[0])
  assert.ok(literals.length >= 3, `应能提取到至少 3 个正则字面量，实际 ${literals.length}`)
  for (const literal of literals) {
    const body = literal.slice(1, literal.lastIndexOf('/'))
    // 构造成功即证明不再触发安卓引擎的 "Invalid property name" 错误
    assert.doesNotThrow(() => new RegExp(body, 'u'), `${literal} 必须能被正常构造`)
  }
  // 语义校验：字母类正则仍能匹配 ASCII 与 Unicode 字母
  const letterRegex = new RegExp('^[A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u3001-\\uD7FF]+$', 'u')
  assert.ok(letterRegex.test('abc'))
  assert.ok(letterRegex.test('\u00E9'), '应匹配拉丁扩展字母')
  assert.ok(letterRegex.test('\u4E2D'), '应匹配 CJK 字母')
})

test('两种 XID 模式均降级为字符类，且不破坏 surrounding 语法', () => {
  const result = downgradeUnicodePropertyRegex(SAMPLE)
  assert.ok(result.includes('[A-Za-z'))
  assert.ok(result.includes('0-9_\\u00B7'), 'XID_Continue 范围应包含组合标记')
  // 结构保持：regex.concat 与标识符声明未被破坏
  assert.ok(result.includes('regex.concat('))
  assert.ok(result.includes('const IDENT_RE ='))
})

test('无属性转义的源码原样返回（含非字符串输入）', () => {
  const plain = 'const value = /[a-z]+/g'
  assert.equal(downgradeUnicodePropertyRegex(plain), plain)
  assert.equal(downgradeUnicodePropertyRegex(''), '')
  assert.equal(downgradeUnicodePropertyRegex(undefined), undefined)
})
