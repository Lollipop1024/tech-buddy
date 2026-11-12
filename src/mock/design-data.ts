// ============================================================================
// Pixso 画布 4 个页面的静态展示数据（文案 / 数值 / 图标均按设计稿 1:1 抄录）
// 数据来源：Pixso 文件 KOsa6pI9arhRMObUzGVsqw（Frame 2:1 / 2:188 / 2:340 / 2:526）
// 说明：画布为视觉稿，未绑定接口；这里作为唯一数据源，避免在页面内散落硬编码。
// ============================================================================

import type {
  DesignGoalRow,
  DesignPracticeMode,
  DesignQuestionGroup,
  DesignQuickEntry,
  DesignRecommend,
  DesignRecord,
  DesignServiceRow,
  DesignStat,
  DesignSectionHeader
} from '@/types/design'

/** 首页（Frame 2:1，Java 全栈面试备考主题） */
export const HOME_DATA = {
  // 头部招呼：设计稿 2:28「早安，距面试还有 28 天」+ 昵称 2:29「林小满同学」
  greeting: '早安，距面试还有 28 天',
  nickname: '林小满同学',
  overview: { title: '备考概览', action: '查看周报' } satisfies DesignSectionHeader,
  // 学习概览卡：标签 2:51「今日练习进度」+ 进度 18/30 + 连续打卡
  todayLabel: '今日练习进度',
  todayDone: '18',
  todayTotal: '/ 30 题',
  checkin: '连续打卡 12 天',
  todayPercent: 60,
  // 三列统计：累计做题 / 正确率 / 本周时长（设计稿 2:62~2:69）
  stats: [
    { value: '1,286', label: '累计做题' },
    { value: '76%', label: '正确率' },
    { value: '9.4h', label: '本周时长' }
  ] satisfies DesignStat[],
  // 快捷入口：标题来自设计稿 2:78/2:87/2:97；图标沿用本地 svg
  quickEntries: [
    { title: '每日刷题', subtitle: '10 道 · 约 5 分钟', icon: 'filequestion.svg', target: 'practice' },
    { title: '错题本', subtitle: '24 道待复习', icon: 'layers.svg', target: 'bank' },
    { title: '学习报告', subtitle: '本周涨 12%', icon: 'chartcolumn.svg', target: 'mine' }
  ] satisfies DesignQuickEntry[],
  // 继续练习：标题 2:101，动作 2:103「全部练习」
  continueHeader: { title: '继续练习', action: '全部练习' } satisfies DesignSectionHeader,
  // 续练卡片：2:111「Java 基础 · 集合框架」+ 2:112「上次练习：昨天 21:30 · 已做 8/12 题」
  continueTitle: 'Java 基础 · 集合框架',
  continueMeta: '上次练习：昨天 21:30 · 已做 8/12 题',
  continueCover: '6db5e1e939f9e63771d3d6b7ab085a2d0219ddc0.png',
  continuePercent: 67,
  // 面试高频：标题 2:121，动作 2:123「换一批」
  recommendHeader: { title: '面试高频', action: '换一批' } satisfies DesignSectionHeader,
  // 3 张推荐卡（设计稿 2:131 / 2:142 / 2:153），色条 tone 取自矩形 2/3/4 填充
  recommends: [
    { title: 'HashMap 扩容机制与红黑树转换条件', meta: 'Java 基础 · 12 题', percent: 68, tone: 'blue' },
    { title: 'Spring Bean 的生命周期与循环依赖处理', meta: 'Spring · 8 题', percent: 42, tone: 'green' },
    { title: 'MySQL 索引失效的常见场景', meta: '数据库与 SQL · 15 题', percent: 85, tone: 'blue' }
  ] satisfies DesignRecommend[]
} as const

/** 小试牛刀（Frame 2:188） */
export const PRACTICE_DATA = {
  title: '小试牛刀',
  // 副标题 2:213「今天已刷 3 组 · 保持手感」
  subtitle: '今天已刷 3 组 · 保持手感',
  // 今日推荐英雄卡：eyebrow 2:220 / title 2:221 / meta 2:223 / action 2:227
  hero: {
    eyebrow: '随机 10 题快练',
    title: 'Java 全栈随机抽题 · 约 10 分钟',
    meta: '覆盖 Java 基础到框架核心考点',
    action: '开始练习',
    background: 'e629d5aeba30415386eb3e448458fefb2e7fe615.png'
  },
  // 练习方式：标题 2:230「按题目类型」
  modeHeader: { title: '按题目类型', action: '' } satisfies DesignSectionHeader,
  // 3 种题型（设计稿 2:237/2:250/2:264），图标沿用本地 svg
  modes: [
    { title: '单选题', subtitle: '基础概念 · 快速作答', badge: '5 分钟', icon: 'zap.svg' },
    { title: '多选题', subtitle: '进阶概念 · 多选作答', badge: '进阶', icon: 'timer.svg' },
    { title: '判断题', subtitle: '概念辨析 · 判断正误', badge: '重点', icon: 'repeat.svg' }
  ] satisfies DesignPracticeMode[],
  // 今日刷题目标：标题 2:272，动作 2:274「调整计划」
  goalHeader: { title: '今日刷题目标', action: '调整计划' } satisfies DesignSectionHeader,
  goalDone: '21',
  goalTotal: '/ 35 题',
  goalRemain: '还差 14 题',
  goalPercent: 60,
  // 3 条分类进度（设计稿 2:288/2:291/2:294）
  goalRows: [
    { title: 'Java 基础 · 集合框架', value: '12/15', percent: 80 },
    { title: 'JVM · 垃圾回收', value: '6/12', percent: 50 },
    { title: 'Spring · IoC 与 AOP', value: '3/8', percent: 38 }
  ] satisfies DesignGoalRow[],
  // 最近练习记录：标题 2:298，动作 2:300「全部记录」
  recordHeader: { title: '最近练习记录', action: '全部记录' } satisfies DesignSectionHeader,
  records: [
    { title: 'Java 基础综合', score: '82 分', time: '今天 09:12' },
    { title: '错题重练', score: '90 分', time: '昨天 21:30' }
  ] satisfies DesignRecord[]
} as const

/** 题库（Frame 2:340） */
export const BANK_DATA = {
  title: '题库',
  // 副标题 2:365「共 3,268 道面试题 · 10 个方向」
  subtitle: '共 3,268 道面试题 · 10 个方向',
  // 搜索占位 2:374
  placeholder: '搜索 Java 面试题、知识点或方向',
  // 方向分类：标题 2:378
  categoryHeader: { title: '方向分类', action: '' } satisfies DesignSectionHeader,
  // 4 个方向入口（设计稿 2:384/2:392/2:396/2:402），图标沿用本地 svg
  categories: [
    { title: '前端', icon: 'bookopen.svg' },
    { title: '后端', icon: 'listchecks.svg' },
    { title: 'AI', icon: 'star.svg' },
    { title: '场景题', icon: 'circlealert.svg' }
  ],
  // 筛选 chips：设计稿 2:406/2:408/2:410/2:412（按难度筛选）
  filters: ['全部方向', '简单', '中等', '困难'],
  sortLabel: '按热度排序',
  sortAction: '排序',
  // 题列表（设计稿 2:423~2:483）：count 为题量（展示时格式化为 1.2k 等），
  // category/type/difficulty 为 3 个标签，progress 为「收藏 N · 已练 X%」
  groups: [
    { count: 1200, title: 'ThreadLocal 内存泄漏成因', category: '并发编程', type: '单选题', difficulty: '简单', progress: '收藏 128 · 已练 64%', percent: 64 },
    { count: 860, title: 'Spring Boot 自动装配原理', category: 'Spring', type: '多选题', difficulty: '中等', progress: '收藏 86 · 已练 38%', percent: 38 },
    { count: 1500, title: 'Redis 缓存穿透与击穿的区别', category: '缓存与中间件', type: '单选题', difficulty: '简单', progress: '收藏 152 · 已练 72%', percent: 72 },
    { count: 640, title: 'MySQL 索引失效的常见场景', category: '数据库与 SQL', type: '判断题', difficulty: '困难', progress: '收藏 64 · 未开始', percent: 0 },
    { count: 470, title: 'HashMap 扩容机制与红黑树转换', category: 'Java 基础', type: '简答题', difficulty: '中等', progress: '收藏 47 · 已练 20%', percent: 20 }
  ] satisfies DesignQuestionGroup[]
} as const

/** 我的（Frame 2:526） */
export const MINE_DATA = {
  name: '林小满',
  // 昵称下的蓝色胶囊标签（设计稿 2:553/2:554），替换旧版 Lv.6 学霸
  role: 'Java 全栈工程师',
  // 副标题 2:555
  profile: 'Java 全栈方向 · 备考 46 天 · ID 88291',
  edit: '编辑资料',
  // 4 项统计（设计稿 2:560~2:569）
  stats: [
    { value: '1,286', label: '累计做题' },
    { value: '12', label: '连续天数' },
    { value: '76%', label: '正确率' },
    { value: '24', label: '错题数' }
  ] satisfies DesignStat[],
  dataHeader: { title: '学习数据', action: '详细报告' } satisfies DesignSectionHeader,
  // 学习数据卡：标签 2:582「本周练习时长」+ 数值 9.4 小时 + 涨幅 +18%
  weekLabel: '本周练习时长',
  weekValue: '9.4',
  weekUnit: '小时',
  weekGrowth: '+18%',
  weekDays: ['一', '二', '三', '四', '五', '六', '日'],
  // 7 根柱高度（设计稿 矩形14~20）：40/62/30/74/54/86/46，第 6 根（六）高亮蓝柱
  weekBars: [40, 62, 30, 74, 54, 86, 46],
  weekActiveIndex: 5,
  badgeHeader: { title: '我的成就', action: '全部徽章' } satisfies DesignSectionHeader,
  badges: [
    { title: '连学 7 天', icon: 'flame.svg' },
    { title: '百题达成', icon: 'target.svg' },
    { title: '高正确率', icon: 'award.svg' },
    { title: '深夜打卡', icon: 'medal.svg' }
  ],
  serviceHeader: { title: '更多服务', action: '' } satisfies DesignSectionHeader,
  services: [
    { title: '我的收藏', extra: '38', icon: 'bookmark.svg' },
    { title: '练习记录', extra: '查看全部', icon: 'history.svg' },
    { title: '学习提醒', extra: '每天 20:00', icon: 'bell.svg' },
    { title: '通用设置', extra: '', icon: 'settings.svg' },
    { title: '管理台', extra: '', icon: 'grid.svg' },
    { title: '帮助与反馈', extra: '', icon: 'circlehelp.svg' }
  ] satisfies DesignServiceRow[]
} as const

/** tabBar 文案（4 页一致） */
export const TAB_LABELS = ['首页', '小试牛刀', '题库', '我的'] as const
