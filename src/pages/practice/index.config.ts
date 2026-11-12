// 画布 2:188「小试牛刀」：自定义导航（系统导航栏隐藏），底栏由 design 组件自绘；头部经 SafeAreaTop 预留安全区。
// 配置放在独立文件而非 TSX 内联宏，避免 H5 产物中出现未定义的 definePageConfig 调用。
export default definePageConfig({
  navigationBarTitleText: '小试牛刀',
  navigationStyle: 'custom'
})
