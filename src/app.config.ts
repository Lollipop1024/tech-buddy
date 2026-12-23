// 路由表：主包为面向读者的知识库页面，admin 为独立分包（管理端不占首屏体积）。
// 主包页面均使用自定义导航（各页 definePageConfig 声明 navigationStyle: 'custom'），
// 顶部导航与底部 tab 由 components/layout/AppShell.tsx 统一渲染。
export default defineAppConfig({
  pages: [
    'pages/home/index',
    'pages/categories/index',
    'pages/category/index',
    'pages/entry/index',
    'pages/favorites/index',
    'pages/mine/index',
    'pages/help/index',
    'pages/login/index'
  ],
  subPackages: [
    {
      root: 'pages/admin',
      pages: ['home/index', 'feedback/index']
    }
  ],
  window: {
    navigationBarTitleText: 'Tech Buddy 面试知识库',
    navigationBarBackgroundColor: '#ffffff',
    navigationBarTextStyle: 'black',
    backgroundColor: '#f5f7fa'
  },
  // iPad 支持旋转横屏，桌面端（Windows/Mac）窗口可自由缩放。
  // resizable 是 AppConfig 顶层字段（不在 window 内）；iPad 横屏逻辑宽度 ≥1024px，
  // 直接命中现有桌面断点（AppShell 切桌面导航、内容区限宽/双栏），无需新增平板样式；
  // 竖屏（744~834px）仍走手机布局。
  resizable: true,
  // 开启组件按需注入：只注入当前页面用到的自定义组件，缩减启动时代码量。
  // 微信代码质量检查项，需与分包结构保持一致（admin 分包页面不受影响）。
  lazyCodeLoading: 'requiredComponents'
})
