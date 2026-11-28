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
    'pages/help/index'
  ],
  subPackages: [
    {
      root: 'pages/admin',
      pages: ['home/index', 'categories/index', 'entries/index', 'feedback/index', 'settings/index']
    }
  ],
  window: {
    navigationBarTitleText: 'Tech Buddy 面试知识库',
    navigationBarBackgroundColor: '#ffffff',
    navigationBarTextStyle: 'black',
    backgroundColor: '#f5f7fa'
  },
  // 开启组件按需注入：只注入当前页面用到的自定义组件，缩减启动时代码量。
  // 微信代码质量检查项，需与分包结构保持一致（admin 分包页面不受影响）。
  lazyCodeLoading: 'requiredComponents'
})
