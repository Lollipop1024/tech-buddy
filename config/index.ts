import { defineConfig } from '@tarojs/cli'
import fs from 'node:fs'
import path from 'node:path'
import devConfig from './dev'
import prodConfig from './prod'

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
    const targetDir = path.resolve(__dirname, '..', 'dist', 'assets', 'images')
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
    outputRoot: 'dist',
    framework: 'react',
    compiler: {
      type: 'vite' as const,
      vitePlugins: [h5EntryFix, designAssetsCopy]
    },
    alias: {
      '@': path.resolve(__dirname, '..', 'src')
    },
    defineConstants: {},
    // 画布图片改由 designAssetsCopy 插件复制，这里保持空配置
    copy: { patterns: [], options: {} },
    mini: {
      postcss: {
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
