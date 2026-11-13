// defineAppConfig 为 Taro 编译期全局宏（与页面 definePageConfig 一致），无需 import
// Tab 构成以 Pixso 画布为唯一视觉依据：当前 4 页 = 首页 / 小试牛刀 / 题库 / 我的。
// 注意：不注册微信原生 tabBar，4 页统一由 components/design/TabBar.tsx 自绘，
// 以 1:1 还原画布的图标选中色、字重与底部 Home indicator（见 docs/ui-design-spec.md）。
export default defineAppConfig({
  pages: [
    'pages/home/index',
    'pages/practice/index',
    'pages/question-bank/index',
    'pages/question-bank/detail',
    'pages/mine/index'
  ],
  // 管理台独立分包（§4.12.1）：不占主包体积，且主包路由表不再明文列出 admin 页。
  // 分包后页面路径仍为 /pages/admin/*，导航 URL 无需改动。
  // 注意：根页用 home/index 而非 index，避免 Taro 对分包根 index 页生成错误的
  // usingComponents 相对路径（详见 pages/admin/home/index/index.tsx 头部注释）。
  subPackages: [
    {
      root: 'pages/admin',
      pages: ['home/index', 'upload/index', 'documents/index', 'questions/index', 'settings/index']
    }
  ],
  // 4 个设计稿页面各自在 definePageConfig 中声明 navigationStyle: 'custom'（隐藏系统导航栏）；
  // 模拟状态栏已移除；各页头部首元素为 design/SafeAreaTop，按「状态栏 + 胶囊按钮」高度留白，避免系统 UI 遮挡头部。
  // 管理台分包仍使用系统导航栏，故此处保留默认 window 配置。
  window: {
    navigationBarTitleText: '面试小程序',
    navigationBarBackgroundColor: '#ffffff',
    navigationBarTextStyle: 'black',
    backgroundColor: '#F5F7FA'
  }
})
