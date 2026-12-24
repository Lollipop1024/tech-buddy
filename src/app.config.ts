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
    // 与 app.scss 的 page 背景一致，避免切页瞬间露出异色底
    backgroundColor: '#fafafa',
    // 允许手机/安卓平板随设备旋转（resizable 仅对 iPad 生效，安卓平板旋转靠此字段）。
    // 横屏后 windowWidth 变为长边（如 KJR-W09 从 600 → 1000），命中 WIDE_MIN_WIDTH=960 的双栏布局；
    // 手机横屏（通常 ≤932）达不到 960，仍保持单栏。
    pageOrientation: 'auto'
  },
  // 声明自定义 tabBar 以启用 wx.switchTab 复用 tab 页面实例：
  // 此前未注册 tabBar 只能用 reLaunch 切 tab，销毁并重建页面导致白屏帧与骨架屏二次闪烁。
  // custom: true 表示不绘制微信原生底栏，由 src/custom-tab-bar 提供空壳组件，
  // 实际底栏仍由 AppShell 自绘（支持三主题、毛玻璃与响应式断点）。
  // list 顺序与 TAB_ROUTES / TAB_KEYS 保持一致，不可增删或换序。
  tabBar: {
    custom: true,
    color: '#6b7280',
    selectedColor: '#4f46e5',
    backgroundColor: '#ffffff',
    list: [
      { pagePath: 'pages/home/index', text: '首页' },
      { pagePath: 'pages/categories/index', text: '专题' },
      { pagePath: 'pages/favorites/index', text: '收藏' },
      { pagePath: 'pages/mine/index', text: '我的' }
    ]
  },
  // iPad 支持旋转横屏，桌面端（Windows/Mac）窗口可自由缩放。
  // resizable 是 AppConfig 顶层字段（不在 window 内），仅对 iPad 生效；
  // 安卓/鸿蒙平板与手机的旋转由 window.pageOrientation: 'auto' 控制。
  // 横屏后逻辑宽度达到长边（iPad ≥1024、KJR-W09 等安卓平板约 1000），
  // 命中 WIDE_MIN_WIDTH=960 的双栏断点（AppShell 切桌面导航、详情页双栏）。
  resizable: true,
  // 开启组件按需注入：只注入当前页面用到的自定义组件，缩减启动时代码量。
  // 微信代码质量检查项，需与分包结构保持一致（admin 分包页面不受影响）。
  lazyCodeLoading: 'requiredComponents'
})
