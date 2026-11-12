// 画布页采用自定义导航：系统导航栏隐藏；头部经 design/SafeAreaTop 预留安全区，避免系统 UI 遮挡。
export default definePageConfig({
  navigationBarTitleText: '我的',
  navigationStyle: 'custom'
})
