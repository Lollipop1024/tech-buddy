// 设计稿页面契约测试：保证 4 个画布页面、资源、路由与自定义底栏不会被后续改动破坏。
// 与仓库其它测试一致，使用 node:test + node:assert/strict，纯静态读取源码。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

// dir 为 app.config 中的路由路径，srcDir 为源码目录
const PAGES = [
  { key: 'home', dir: 'pages/home', srcDir: 'src/pages/home', title: '首页', texts: ['林小满同学', '学习概览', '面试高频'] },
  { key: 'practice', dir: 'pages/practice', srcDir: 'src/pages/practice', title: '小试牛刀', texts: ['随机 10 题快练', '按题目类型', '最近练习记录'] },
  { key: 'bank', dir: 'pages/question-bank', srcDir: 'src/pages/question-bank', title: '题库', texts: ['方向分类', '按热度排序', 'ThreadLocal 内存泄漏成因'] },
  { key: 'mine', dir: 'pages/mine', srcDir: 'src/pages/mine', title: '我的', texts: ['Java 全栈工程师', '我的成就', '更多服务'] }
]

test('画布 4 个页面均已实现，且启用自定义导航、顶部安全区与自绘 tabBar', () => {
  for (const page of PAGES) {
    const tsx = read(`${page.srcDir}/index.tsx`)
    const scss = read(`${page.srcDir}/index.module.scss`)
    // 模拟状态栏已移除（2026-11 起改为 SafeAreaTop 预留「状态栏+胶囊」安全区，避免系统 UI 遮挡头部）
    assert.ok(tsx.includes('SafeAreaTop'), `${page.title} 缺少顶部安全区占位`)
    assert.ok(tsx.includes('TabBar'), `${page.title} 缺少自绘底栏`)
    assert.ok(tsx.includes(`active='${page.key}'`), `${page.title} 底栏选中态不正确`)
    assert.ok(scss.includes("use '../../styles/design.scss'"), `${page.title} 未使用设计基准`)
    for (const text of page.texts) {
      assert.ok(tsx.includes(text) || read('src/mock/design-data.ts').includes(text), `${page.title} 缺少画布文案：${text}`)
    }
  }
})

test('4 页均在独立 config 中声明自定义导航，且 TSX 不含运行时页面宏', () => {
  for (const page of PAGES) {
    assert.match(read(`${page.srcDir}/index.config.ts`), /navigationStyle: 'custom'/, `${page.title} 缺少自定义导航`)
    assert.ok(!read(`${page.srcDir}/index.tsx`).includes('definePageConfig'), `${page.title} 内联宏会导致 H5 报错`)
  }
})

test('app.config 注册 4 页且不叠加微信原生 tabBar', () => {
  const config = read('src/app.config.ts')
  for (const page of PAGES) {
    assert.ok(config.includes(`${page.dir}/index`), `未注册 ${page.title}`)
  }
  assert.ok(!/tabBar\s*:/.test(config), '不得声明原生 tabBar，否则会与自绘底栏叠加')
})

test('路由全部指向已注册页面，历史遗留死链已修复', () => {
  const router = read('src/router/index.ts')
  assert.ok(router.includes('TAB_ROUTES'), '缺少统一 tab 路由表')
  assert.ok(router.includes('reLaunch'), '自绘底栏需使用 reLaunch')
  assert.ok(!router.includes('/pages/interview/index'), 'interview 死链未修复')
  assert.ok(!router.includes('/pages/history/index'), 'history 死链未修复')
  const adminGate = read('src/components/AdminGate.tsx')
  assert.ok(!adminGate.includes('/pages/interview/index'), 'AdminGate 重定向死链未修复')
})

test('画布图片资源已登记且文件真实存在', () => {
  const icons = read('src/assets/icons.ts')
  const names = [...icons.matchAll(/'([^']+\.(?:svg|png))': '\/assets\/images\//g)].map((m) => m[1])
  assert.ok(names.length >= 50, `登记资源数量不足：${names.length}`)
  for (const name of names) {
    assert.ok(fs.existsSync(path.join(root, 'src/assets/images', name)), `缺少图片：${name}`)
  }
  assert.match(read('config/index.ts'), /taro-design-assets-copy/, '缺少构建期资源复制插件')
})

test('设计基准使用 402px → 750rpx 换算与画布色板', () => {
  const design = read('src/styles/design.scss')
  assert.ok(design.includes('1.8656716'), '换算系数被改动')
  assert.ok(design.includes('#f5f7fa') && design.includes('#2f6bff'), '画布主色被改动')
  assert.ok(design.includes('@function r('), '缺少 r() 换算函数')
})
