/**
 * 设计稿（Pixso 画布）驱动的 UI 数据类型定义。
 * 仅描述静态展示数据，不含云端领域模型；领域模型见 ./domain.ts。
 */

/** 底部 tabBar 的四个页面标识，与 app.config.ts 注册的 4 个页面一一对应 */
export type TabKey = 'home' | 'practice' | 'bank' | 'mine'

/** 通用「标题 + 右侧动作」区块头 */
export interface DesignSectionHeader {
  /** 区块主标题，17px / 20px Bold */
  title: string
  /** 右侧操作文案，如「查看周报」「换一批」 */
  action: string
}

/** 首页「学习概览」三列统计项 */
export interface DesignStat {
  /** 数值，如 1,286 / 76% / 9.4h */
  value: string
  /** 数值下方的说明 */
  label: string
}

/** 首页「每日刷题 / 错题本 / 学习报告」快捷入口 */
export interface DesignQuickEntry {
  /** 入口名称 */
  title: string
  /** 副标题，如「10 道 · 约 5 分钟」 */
  subtitle: string
  /** 图标文件名（src/assets/images 下） */
  icon: string
  /** 点击后跳转的目标 tab；为空时仅做轻提示 */
  target?: TabKey
}

/** 首页「面试高频」课程卡 */
export interface DesignRecommend {
  /** 课程标题 */
  title: string
  /** 章节与题数，如「第 3 章 · 12 道练习」 */
  meta: string
  /** 完成百分比（0-100） */
  percent: number
  /** 左侧色条 / 进度条颜色（设计稿蓝绿交替） */
  tone: 'blue' | 'green'
}

/** 小试牛刀「练习方式」列表项 */
export interface DesignPracticeMode {
  /** 方式名称 */
  title: string
  /** 方式说明 */
  subtitle: string
  /** 右侧标签文案 */
  badge: string
  /** 图标文件名 */
  icon: string
}

/** 小试牛刀「今日练习目标」分类进度 */
export interface DesignGoalRow {
  /** 分类名称 */
  title: string
  /** 已完成 / 总数，如 12/15 */
  value: string
  /** 完成百分比（0-100） */
  percent: number
}

/** 小试牛刀「最近练习记录」 */
export interface DesignRecord {
  /** 记录名称 */
  title: string
  /** 分数 */
  score: string
  /** 时间 */
  time: string
}

/** 题库列表条目 */
export interface DesignQuestionGroup {
  /** 题量 */
  count: number
  /** 题目标题 */
  title: string
  /** 分类标签 */
  category: string
  /** 题型标签 */
  type: string
  /** 难度标签 */
  difficulty: string
  /** 进度文案 */
  progress: string
  /** 已完成百分比（0-100），仅用于视觉进度条 */
  percent: number
}

/** 我的页「更多服务」行 */
export interface DesignServiceRow {
  /** 服务名称 */
  title: string
  /** 右侧说明；空字符串表示仅显示箭头 */
  extra: string
  /** 图标文件名 */
  icon: string
}
