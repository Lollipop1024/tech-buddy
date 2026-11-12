// babel-preset-taro 更多选项参考：
// https://docs.taro.zone/docs/next/babel-config
// framework 必须显式声明：小程序端 vite-runner 走 Babel 转换时不会自动注入，
// 缺失会导致 babel-preset-taro 读取 options.framework.charAt 报错。
module.exports = {
  presets: [
    [
      'taro',
      {
        framework: 'react',
        ts: true
      }
    ]
  ],
  plugins: []
}
