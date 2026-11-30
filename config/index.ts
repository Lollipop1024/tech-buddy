import { defineConfig } from '@tarojs/cli'
import fs from 'node:fs'
import path from 'node:path'
import devConfig from './dev'
import prodConfig from './prod'
import { downgradeUnicodePropertyRegex } from './weapp-regex-compat.mjs'

// 小程序与 H5 共用同一仓库但产物互不兼容：H5 输出为浏览器 ESM，若写入同一目录会覆盖
// 小程序 CJS 产物，导致开发者工具把 H5 的 import 语法当成小程序代码解析，报
// "Cannot use import statement outside a module" 并整页白屏。因此按平台分目录输出，
// 避免互相覆盖；miniprogramRoot 需同步指向 dist/weapp（见 project.config.json）。
// Taro 在加载本配置前会注入 process.env.TARO_ENV，据此区分平台。
const OUTPUT_ROOT = process.env.TARO_ENV === 'h5' ? 'dist/h5' : 'dist/weapp'

// Taro 4.3.2 虽在 vite-h5-entry / genRouterResource / getHtmlScript 中加入了
// normalizePath，但本机 Windows 下 Vite 解析出的入口 id 与 app.configPath 仍不相等
// （盘符大小写/路径规范化差异），入口会被当作普通配置模块编译，产物只剩 defineAppConfig。
// 这里把显式声明的 /app.config.ts 直接映射为 Taro 约定的虚拟入口模块；
// 4.0.0 时期的 transform 路径归一化补丁已不再需要（4.3.2 已修复生成代码路径）。
const h5EntryFix = {
  name: 'taro-h5-entry-fix',
  enforce: 'pre' as const,
  resolveId(source: string) {
    return source === '/app.config.ts' ? '\0taro-h5-entry?taro-entry-loader=true' : null
  }
}

/**
 * 把 Pixso 画布图片复制到产物 /assets/images/。
 * 为什么不用 import：Taro 4.3.2 的 taro:vite-assets 在 Windows 上会把本地图片的
 * 绝对路径当作 rollup asset fileName，导致小程序构建失败；
 * 为什么不用 Taro copy.patterns：vite-plugin-static-copy 会把 Taro 生成的
 * rename='/' 当作固定文件名，50 张图互相覆盖成同名文件。
 * 因此在构建收尾阶段直接做一次幂等的文件复制，两端产物路径完全一致。
 */
const designAssetsCopy = {
  name: 'taro-design-assets-copy',
  apply: 'build' as const,
  closeBundle() {
    const sourceDir = path.resolve(__dirname, '..', 'src', 'assets', 'images')
    const targetDir = path.resolve(__dirname, '..', OUTPUT_ROOT, 'assets', 'images')
    // 兼容历史产物：若同名路径曾是文件（旧 copy 配置留下的），先删除再建目录
    if (fs.existsSync(targetDir) && !fs.statSync(targetDir).isDirectory()) {
      fs.unlinkSync(targetDir)
    }
    fs.mkdirSync(targetDir, { recursive: true })
    for (const file of fs.readdirSync(sourceDir)) {
      fs.copyFileSync(path.join(sourceDir, file), path.join(targetDir, file))
    }
  }
}

/**
 * 小程序端 Unicode 正则兼容插件（真机白屏修复）。
 *
 * 为什么放在构建期而非源码：违规正则来自第三方依赖 highlight.js 的
 * xml/python 语言模块，源码仓库不维护这些文件，运行时也无法拦截模块顶层执行。
 * 用 Vite transform 在依赖进入产物前改写；closeBundle 再兜底扫描已生成的 JS，
 * 覆盖 transform 未命中的场景（如依赖预打包）。
 */
const weappUnicodeRegexCompat = {
  name: 'taro-weapp-unicode-regex-compat',
  apply: 'build' as const,
  /** 仅在小程序构建生效；H5 跑在浏览器上，无需降级 */
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (process.env.TARO_ENV !== 'weapp') return null
    // 只处理 highlight.js 的语言模块，避免误改其它源码
    if (!id.includes('highlight.js') || !id.includes('languages')) return null
    const next = downgradeUnicodePropertyRegex(code)
    return next === code ? null : { code: next, map: null }
  },
  closeBundle() {
    if (process.env.TARO_ENV !== 'weapp') return
    // 兜底：扫描产物内所有 JS，确保没有遗留的属性转义
    const outputDir = path.resolve(__dirname, '..', OUTPUT_ROOT)
    const walk = (dir: string): void => {
      if (!fs.existsSync(dir)) return
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          walk(full)
        } else if (entry.name.endsWith('.js')) {
          const source = fs.readFileSync(full, 'utf8')
          const next = downgradeUnicodePropertyRegex(source)
          if (next !== source) fs.writeFileSync(full, next, 'utf8')
        }
      }
    }
    walk(outputDir)
  }
}

// 构建模式仅由 process.env.NODE_ENV 决定，无需接收 command / mode 参数
export default defineConfig(async (merge) => {
  const baseConfig = {
    projectName: 'tech-buddy',
    date: '2026-11-08',
    designWidth: 750,
    deviceRatio: {
      640: 2.34,
      750: 1,
      828: 1.81
    },
    sourceRoot: 'src',
    outputRoot: OUTPUT_ROOT,
    framework: 'react',
    compiler: {
      type: 'vite' as const,
      vitePlugins: [h5EntryFix, designAssetsCopy, weappUnicodeRegexCompat]
    },
    alias: {
      '@': path.resolve(__dirname, '..', 'src')
    },
    defineConstants: {},
    // 画布图片改由 designAssetsCopy 插件复制，这里保持空配置
    copy: { patterns: [], options: {} },
    mini: {
      postcss: {
        // 新页面统一按 CSS px 编写；Taro 默认会把 px 转成 rpx（750 设计稿），
        // 在 375pt 屏上 1rpx≈0.5px，导致字号与间距全部减半、文字无法阅读。
        pxtransform: { enable: false },
        autoprefixer: { enable: true },
        cssModules: {
          enable: true,
          config: { namingPattern: '[name]__[local]___[hash:base64:5]' }
        }
      }
    },
    h5: {
      publicPath: '/',
      staticDirectory: 'static',
      postcss: {
        // H5 同样保留源码 px，与小程序端字号一致；遗留 rpx 组件仍由 app.tsx 的根字号逻辑换算。
        pxtransform: { enable: false },
        autoprefixer: { enable: true },
        cssModules: {
          enable: true,
          config: { namingPattern: '[name]__[local]___[hash:base64:5]' }
        }
      }
    }
  }

  if (process.env.NODE_ENV === 'development') {
    return merge({}, baseConfig, devConfig)
  }
  return merge({}, baseConfig, prodConfig)
})
