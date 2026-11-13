# UI 设计规范：主题系统与交互效果

> 版本：v2.0 ｜ 日期：2026-11-09 ｜ 关联文档：`tech-buddy-plan.md`、`ui-skill-orchestration.md`
> 状态：规范（以 Pixso 画布为唯一视觉依据）｜ 适用范围：面试小程序全部页面

---

## 0. 范围声明（重要）

- **唯一视觉依据 = Pixso 画布**。页面布局、页面结构、路由、Tab 构成、各模块尺寸/间距/层级、文案排布、数据模型与接口契约等，**一律以 Pixso 画布为准**；本文档不重复定义，也不与之冲突。
- 本文档**只定义两类内容**：
  1. **主题**：颜色、字体；
  2. **交互效果**：状态（加载/空/错/无权限/超长超量/断网等）、动效、反馈。
- 若本文档与画布不一致，**以画布为准**。
- **不引入国际化 / 多语言方案**：全部文案为中文，设计与代码均不接入 i18n 框架，不预留语言切换能力。

---

## 1. 术语说明

| 术语 | 含义 |
|---|---|
| 主题（Theme） | 一组可切换的视觉风格，如卡通 / 简洁 / 酷炫 |
| 模式（Mode） | 同一主题下的明 / 暗变体（light / dark） |
| 设计令牌（Token） | 颜色、字号、圆角、阴影、字体等变量的单一来源，以 CSS 变量承载 |
| ThemeRoot | 统一包裹各页面的根容器组件，负责挂载主题 class 与 CSS 变量 |
| 边界态（Boundary State） | 加载、空、错误、无权限、超长/超量、断网/离线等非"正常有数据"的界面状态 |
| 埋点（Tracking） | 用户行为/系统事件的采集与上报 |

---

## 2. 设计原则

1. **令牌驱动**：所有颜色 / 字号 / 圆角 / 阴影经 CSS 变量消费，组件内禁止硬编码取值；暗夜模式与主题切换仅是变量的重新赋值。
2. **数据驱动主题**：主题定义为对象 registry，设置页列表由 registry 自动生成；新增主题不触及任何页面组件。
3. **架构兼容**：免费 API 内容须经云函数代理，前端仅 `callCloud`，不引入 `Taro.request` 直连（见 `tech-buddy-plan.md` §4.12）。
4. **动效轻盈**：交互反馈统一微动效；尊重 `prefers-reduced-motion` 与小程序性能（避免大范围重排）。
5. **画布为准**：一切布局 / 结构 / 尺寸疑问以 Pixso 画布为唯一依据，本文不定义。
6. **无多语言**：不引入 i18n，文案固定中文。

---

## 3. 主题系统设计（颜色 / 字体）

### 3.1 架构

```
src/theme/
  themes.ts        # 主题 registry：{ cartoon:{light,dark}, minimal:{light,dark}, cool:{light,dark} }
  tokens.ts        # 令牌键名定义（TS 类型，避免拼写漂移）
src/store/useThemeStore.ts   # Zustand：持久化 theme + mode 到 storage
src/components/ThemeRoot.tsx # 根容器：<View className={`theme-${theme} ${mode}`}>{children}</View>
src/app.scss       # 各 .theme-x.light / .theme-x.dark 选择器下定义 --var
```

- **挂载方式**：所有页面统一用 `<ThemeRoot>` 包裹（建议封装为 `<PageContainer>` 布局组件）。主题 class 落在根 View 上，CSS 变量经层叠作用于全部后代。
- **持久化**：`useThemeStore` 将 `theme` 与 `mode` 写入 `Taro.setStorageSync`；`app.tsx` 启动时读取并初始化。
- **切换即时性**：切换即更新 store → `<ThemeRoot>` className 变化 → 全树变量重算，无需刷新页面。
- **设置入口**：主题与暗夜切换落在「设置」页（具体页结构与路由以画布/工程为准），由 registry 自动生成主题卡片列表。

### 3.2 令牌清单（键名）

| 类别 | 键名示例 | 说明 |
|---|---|---|
| 品牌 | `--primary` `--primary-soft` `--accent` | 主色 / 浅主色 / 辅助强调 |
| 表面 | `--bg` `--surface` `--border` | 页面底 / 卡片面 / 分隔线 |
| 文本 | `--text` `--text-sub` `--text-weak` | 主 / 次 / 弱 |
| 语义 | `--success` `--warning` `--danger` `--checkin` | 打卡绿等语义色（`--checkin` 默认 `#34C759`，随主题可调） |
| 形态 | `--radius` `--radius-lg` `--shadow` `--font-family` | 圆角 / 大圆角 / 阴影 / 字体 |

> 所有组件仅消费以上变量；新增主题只需为这些键提供取值。

### 3.3 三种风格定义（取值示例，可微调）

| 令牌 | 卡通 cartoon（默认） | 简洁 minimal | 酷炫 cool |
|---|---|---|---|
| 定位 | 圆润、暖色、童趣 | 克制、留白、中性 | 高对比、渐变、霓虹 |
| `--primary`(light) | `#FF8A65` 珊瑚 | `#1989FA` 蓝 | `#7C4DFF` 紫 |
| `--accent`(light) | `#4FC3F7` 天蓝 | `#1989FA` | `#00E5FF` 青 |
| `--bg`(light) | `#FFF7F0` 暖白 | `#F5F6F8` | `#ECEFFB`（浅色态） |
| `--radius` | `32rpx` 大圆角 | `16rpx` 小圆角 | `24rpx` + 玻璃拟态 |
| `--shadow` | 暖色柔影 | 极淡阴影 | 霓虹辉光 |
| 字体 | 圆体 / 稍粗 | 标准无衬线 | 科技感字体 |

### 3.4 暗夜模式

- 每种主题内置 `light` 与 `dark` 两套取值：`themes.cartoon.light` / `themes.cartoon.dark` 等。
- 暗夜态核心变化：背景转近黑 / 深灰，文本转亮，`--primary` 保持色相但重算对比度；`--checkin` 绿在暗底下调亮以保证可见。
- 切换为「主题 × 模式」二维：当前组合如 `cartoon + dark`、`cool + light` 均合法。

### 3.5 设置页与切换交互

- 设置页展示**主题卡片列表**（由 registry 生成，每张卡含风格名 + 配色预览块），点击即切换；暗夜开关为独立 `Switch`。
- 切换时有主题过渡（见 §4.3）：根容器加 `transition: background-color/color` 短时缓动，避免硬切。

### 3.6 扩展性（新增主题步骤）

1. 在 `themes.ts` 增加 `myTheme: { light:{...}, dark:{...} }`，补齐 §3.2 全部键。
2. 在 `app.scss` 增加 `.theme-myTheme.light` / `.theme-myTheme.dark` 变量块。
3. （可选）在设置页增加预览文案——若列表由 registry 自动生成则无需此步。
4. 组件层**无需任何改动**。

---

## 4. 交互效果（状态 / 动效 / 反馈）

> 本节为交互效果的唯一权威定义；具体"哪些区块出现在哪页、尺寸多少"以画布为准。

### 4.1 通用状态规范（边界态）

| 状态 | 触发条件 | 表现规则 | 恢复 |
|---|---|---|---|
| **加载中 Loading** | 异步取数（`isLoading`/`isFetching`） | 首屏/列表用**骨架屏**（与画布区块同形）；按钮内操作用 **Spinner + 禁用**；>300ms 才显示骨架，避免闪烁 | 数据返回自动消失 |
| **空态 Empty** | 数据为空 / 筛选无结果 | 居中图标 + 一句说明 + 主操作（如"去练习"/"清除筛选"）；不显示报错红字 | 用户改变条件 / 有新数据 |
| **错误 Error** | 云函数失败 / 超时 | 非阻断提示（Toast 或 inline）+「重试」；关键路径提供「重试」按钮，不白屏 | 重试成功 |
| **无权限 No Permission** | 功能受限 | 普通用户**不渲染**受限入口（如管理控制台），不显示"无权限"红字；受限页经 `AdminGate` 拦截引导 | — |
| **超长 / 超量 Overflow** | 文本超长 / 列表超量 / 达上限 | 文本按画布规则截断 / 省略号 / 换行（不溢出卡片）；列表超量→分页 / 「加载更多」（虚拟滚动）；达上限→禁用新增并提示 | 内容变化 / 用户操作 |
| **断网 / 离线 Offline** | `getNetworkType` / `onNetworkStatusChange` 无网 | 顶部轻量离线条（不打断）；优先读本地缓存（storage）呈现；写操作排队/禁用并提示"恢复网络后重试" | 网络恢复自动重试 |
| **弱网 / 超时 Timeout** | 云函数 >8s | 转错误态 + 重试入口 | 重试 |

### 4.2 逐页边界态映射

> 页面标识：`home`=首页、`practice`=小试牛刀、`question_bank`=题库、`mine`=我的。

| 页面 | 加载中 | 空态 | 错误 | 无权限 | 超长/超量 | 断网/离线 |
|---|---|---|---|---|---|---|
| `home` | 招呼语骨架→失败降级本地问候；其余本地数据一般不加载 | 续读 / 高频无记录时显示空态卡 | 招呼语云函数失败→降级本地，不报错 | — | 高频列表超量→「换一批 / 加载更多」 | 招呼语降级本地；其余读本地 |
| `practice` | 开始练习 Spinner | 最近练习无记录→空态 | 抽题云函数失败→Toast + 重试 | — | 题型/难度选择不涉及超量 | 抽题失败提示重试 |
| `question_bank` | 列表骨架屏 | 搜索 / 筛选无结果→空态 + 清除筛选 | 拉题失败→inline 错误 + 重试 | — | 列表超量→分页 / 加载更多（虚拟滚动） | 断网→读本地缓存 + 离线条 |
| `mine` | 数据加载骨架 | 学习记录无数据→空态 | 统计拉取失败→Toast + 重试 | 管理入口非 admin **不渲染** | 列表超长→滚动 | 统计失败降级缓存 |

### 4.3 动效规范

- 统一缓动：`cubic-bezier(.22,.61,.36,1)`；时长 `--dur-fast 160ms` / `--dur 280ms` / `--dur-slow 420ms`。
- 支持 `prefers-reduced-motion`：检测到时关闭非必要位移动效，仅保留透明度。
- 实现手段：以 CSS `@keyframes` + `transition` 为主；复杂编排可用 `Taro.createAnimation` 或 NutUI `Popup`/`Dialog` 内置过渡。

| 交互 | 动效 |
|---|---|
| 主题 / 暗夜切换 | 根容器 `background-color/color` 短时缓动（~280ms），避免硬切 |
| 页面 / tab 进入 | 淡入 + 轻微上移（8rpx） |
| 每日招呼 banner | 入场淡入 + 轻微缩放 |
| 打卡数字 | count-up（0→N）；连击图标脉冲 |
| 弹层 / Sheet | 底部上滑（translateY）+ 遮罩淡入；内容错峰淡入缩放 |
| 卡片 / 按钮按压 | `:active` 缩放至 .96 + 阴影变化 |
| 列表加载更多 | 底部 Spinner + 淡入新行 |

### 4.4 反馈规范

- **Toast**：成功 / 失败轻提示，2s 自动消失，不阻断操作。
- **Dialog**：确认类 / 危险操作二次确认（如删除、发布）——admin 页必带。
- **Sheet / Popup**：底部弹层承载次级操作（如分类明细、筛选）。
- **按压反馈**：统一 `:active` 缩放 + 阴影；关键操作（提交、开始练习）附加 `Taro.vibrateShort()` 轻震动。
- **骨架 / 离线条**：加载与断网态的轻量占位，不打断主流程。

---

## 5. 埋点事件清单

> 上报策略：以**即时上报**为主；离线时入队，网络恢复后补发（关键事件如 `practice_complete` 不丢）；敏感字段脱敏（不携带用户隐私原文）。

| 事件名 | 触发时机 | 关键属性 | 上报时机 |
|---|---|---|---|
| `page_view` | 页面 `useDidShow` | `page`(home/practice/question_bank/mine), `ts` | 即时 |
| `tap_tab` | 点击底部 Tab | `tab`, `from` | 即时 |
| `tap_category` | 点击方向分类 / 筛选标签 | `page`, `category`, `position` | 即时 |
| `tap_question` | 点击题目卡进入 | `question_id`, `category`, `type`(single/multi/judge), `difficulty` | 即时 |
| `exposure_question_card` | 题目卡进入可视区 | `question_id`, `category`, `index` | 曝光去抖后批量 |
| `tap_search` | 提交搜索 | `keyword`, `result_count` | 即时 |
| `tap_filter` | 切换筛选 / 难度 | `filter_key`, `value` | 即时 |
| `tap_start_practice` | 点击"开始练习" | `mode`(quick/random/type), `type`, `count` | 即时 |
| `practice_complete` | 练习结束 | `mode`, `count`, `correct_rate`, `duration_ms` | 结束即时 / 恢复补发 |
| `theme_change` | 切换主题 / 暗夜 | `theme`, `mode` | 即时 |
| `error_cloud` | 云函数失败 | `fn`, `code`, `msg`(脱敏) | 即时 / 批量 |
| `offline_banner_show` | 进入断网态 | `network_type` | 即时 |

---

## 6. 性能预算

| 指标 | 目标 / 阈值 | 说明 |
|---|---|---|
| 首屏 TTI（H5） | ≤ 1.5s（中端机） | `build:h5` 产物 |
| 小程序启动→首屏可见 | ≤ 2.0s | onLaunch → render |
| 主包体积 | ≤ 2MB（微信建议上限内） | `pages/admin/*` 已分包，不占主包 |
| H5 首屏 JS（gzip） | ≤ 200KB | 含框架 + 业务 |
| 单页云函数 P95 | ≤ 800ms | 超时转错误态（§4.1） |
| 首屏并行请求 | ≤ 2 个 | 非关键串行 / 合并 |
| 长列表渲染 | 虚拟滚动；单屏 DOM ≤ 60 节点 | 题库 / 历史 |
| 单图资源 | ≤ 50KB，优先 SVG / NutUI 内置图标 | 禁止大图 |
| 动画单帧 | ≤ 16ms，避免大列表整体动画 | 尊重 reduced-motion |
| 构建 & 测试 | `build:h5`/`build:weapp` 零报错；`npm test` 全绿 | CI 门槛 |

---

## 7. 验收 DoD（Definition of Done）

| 维度 | 可判定标准 |
|---|---|
| **功能** | 各页按画布实现，核心路径（浏览 / 练习 / 搜索 / 筛选）可走通；交互可达 |
| **视觉还原** | 配色 / 字号 / 圆角 **100% 命中主题 token**；间距 / 层级与画布偏差 ≤ 2px；无溢出 / 错位 |
| **边界态** | 空 / 错 / 断网 / 超长 / 无权限（见 §4）均有 UI 且可恢复 |
| **埋点校验** | §5 清单事件全部接入，属性正确；至少 `page_view` / `tap_*` / `practice_complete` / `error_cloud` 经真机验证上报 |
| **性能达标** | 达到 §6 预算；首屏 / 关键路径不超时；主包不超体积 |
| **质量门** | CI 绿、`npm test` 通过、构建通过、无新增 lint 错误、令牌单源无硬编码 |

---

## 8. Git 分支流程

### 8.1 分支模型

- `main`：保护分支，可发布状态。
- `develop`：集成分支，日常合入处。
- `feature/<type>/<desc>`：功能开发（如 `feature/ui/home-boundary-states`）。
- `fix/<desc>`：缺陷修复。
- `hotfix/<desc>`：线上紧急修复，直连 `main` 与 `develop`。
- `release/vX.Y.Z`：发布冻结分支。

> `type` ∈ `feat` / `fix` / `docs` / `style` / `refactor` / `test` / `chore` / `perf`。

### 8.2 提交规范

- 遵循 **Conventional Commits**：`<type>(<scope>): <subject>`（中/英文团队统一）。
- 正文说明 **why**；关联需求 / issue 编号。
- 单提交聚焦一个改动，禁止超大杂糅提交。
- 示例：`feat(ui): 题库空态与加载骨架`、`fix(practice): 抽题失败重试`。

### 8.3 合并与评审

- 经 **PR / MR** 合入 `develop`；**至少 1 名 reviewer approve**。
- CI（lint + test + build）全绿方可合并；默认 **squash merge**。
- 评审要点：视觉还原度（对照画布截图）、边界态覆盖、埋点接入、性能预算、测试覆盖、无硬编码（令牌单源）。
- `main` 仅通过 `release/*` 合入，不直接提交。

### 8.4 发布与回滚

- **发布**：从 `develop` 拉 `release/vX.Y.Z` → 冻结 → 打 tag → 小程序开发者工具上传预览 / 审核；H5 同步部署；附 Changelog。
- **回滚**：保留上一已发布版本；小程序可「回退到上一版本」或发 `hotfix`；H5 回滚到上一 tag。`hotfix` 同时合入 `main` 与 `develop`。

---

## 9. 注意事项与维护

1. **主题变量全覆盖**：新增组件必须消费 CSS 变量，禁止硬编码色值；新增令牌键需在 `themes.ts` 三主题双模式下同步补齐，否则出现「主题断层」。
2. **打卡绿可随主题**：`--checkin` 默认值 `#34C759`，暗夜 / 酷炫态需重算对比度，保证已打卡标记清晰。
3. **免费 API 稳定性**：招呼语必须含降级路径；云函数对第三方限流 / 超时做好兜底，避免白屏。
4. **动画性能**：小程序避免大列表整体动画；`prefers-reduced-motion` 分支不可省略。
5. **画布为准**：任何布局 / 结构 / 尺寸疑问以 Pixso 画布为唯一依据，本文不定义；本文与画布冲突时以画布为准。
6. **令牌单源**：所有颜色 / 间距来自 `_tokens.scss` 与 NutUI 变量，禁止组件内硬编码。
7. **不引入 i18n**：全中文文案，设计与代码均不接入多语言方案。
8. **埋点脱敏**：上报字段不得含用户隐私原文；离线事件恢复后补发不丢失。

---

---

## 10. Pixso 画布落地实现（2026-11-10 更新）

**权威地址（唯一视觉依据）**：https://pixso.cn/app/design/KOsa6pI9arhRMObUzGVsqw?showQuickFrame=true&new=1&icon_type=1&page-id=0%3A1&item-id=2%3A313

**工作流（设计优先）**：任何 UI 调整必须「先在 Pixso 画布完成修改，再同步到代码」；`src/mock/design-data.ts`、页面组件、`*.module.scss` 必须与画布保持一致，代码不得自行新增/改动视觉结构。本次新增的「管理台」分包页即按此流程：先在画布补帧，再落地代码（见 §10.1）。

画布文件 `KOsa6pI9arhRMObUzGVsqw`（页面 `0:1`），顶层 frame 共 4 个主包页 + 4 个管理台分包帧（聚合页 + 上传文档 / 文档管理 / 题目配置），与工程页面一一对应：

| 画布 frame | 页面路由 | 说明 |
| --- | --- | --- |
| `2:1` 首页 | `pages/home/index` | 学习概览 / 快捷入口 / 继续学习 / 为你推荐 |
| `2:188` 小试牛刀 | `pages/practice/index` | 推荐练习英雄卡 / 练习方式 / 今日目标 / 最近记录 |
| `2:340` 题库 | `pages/question-bank/index` | 搜索 / 题型分类 / 筛选 / 5 条题目卡 |
| `2:526` 我的 | `pages/mine/index` | 个人资料 / 学习数据 / 成就 / 更多服务（含「管理台」入口 15:184，位于通用设置下方） |
| `15:197` 管理台（聚合页） | `pages/admin/index` | 三个管理模块入口：上传文档 / 文档管理 / 题目配置 |
| `15:252` 上传文档 | `pages/admin/upload/index` | 选择 bundle JSON + 导入按钮 |
| `15:282` 文档管理 | `pages/admin/documents/index` | 文档列表（状态标签 + 重命名/解析/题目/发布/撤销/删除） |
| `15:335` 题目配置 | `pages/admin/questions/index` | 按 docId 列题目，题型切换 + 上/下架 |

### 10.1 管理台页面（已补入画布 2026-11-10）

管理台为管理员专用分包，已补入 Pixso 画布并与主包视觉规范一致（4 个帧：15:197 聚合页 + 15:252/282/335 三个功能页）：

- **入口位置**：「我的 → 更多服务」列表，**位于「通用设置」下方**（画布节点 `15:184`），图标为 2×2 网格（`grid.svg`，色值 `#5C6572`），与「通用设置（settings.svg）」不重复。
- **页面构成**（4 个 frame，均走分包路由）：
  0. `pages/admin/index` 管理台聚合页：三个模块入口卡（图标瓦片 + 标题 + 说明 + chevron），点击进入对应功能页。
  1. `pages/admin/upload/index` 导入题库 Bundle：选择 `bundle JSON` 文件 + 导入按钮（不再上传 `.md`）。
  2. `pages/admin/documents/index` 文档管理：文档列表（显示名/状态标签）、重命名、题目、发布、撤销、删除（不再有「解析」按钮，导入即覆盖）。
  3. `pages/admin/questions/index` 题目配置：按 docId 列出题目，题型切换（问答/单选/多选/判断）、上/下架。
- **视觉规范（与主包一致）**：
  - 顶部统一 `SafeAreaTop` 自绘状态栏占位；不注册系统导航栏（与主包一致）。
  - 区块标题复用 `design.module.scss` 的 `.section` / `.sectionTitle`（17/700）。
  - 配色 / 字号 / 圆角 / 间距**全部消费主题 token**（经 `d.r()` 由画布 px 换算 rpx），禁止硬编码 px 与色值（旧 admin scss 已整改为 token 驱动）。
  - 卡片圆角 / 分隔线 / 图标瓦片沿用 `.card` / `.divider` / `.iconTile`。
  - 删除 / 撤销等危险操作用 `Dialog` 二次确认（见 §4.4）。
- **画布已落地**：① 管理台入口行（网格图标 + 文案「管理台」+ 位于通用设置下方，节点 `15:184`）；② 上传文档页布局（`15:252`）；③ 文档管理列表行（状态标签 + 操作按钮组，`15:282`）；④ 题目配置列表行（题型切换 + 上/下架，`15:335`）；⑤ 状态标签配色与按钮样式与主包 `.tag` / 主按钮一致；聚合页 `15:197` 统一展示三入口。

约定：

1. **视觉基准**：画布 frame 宽 402px，工程 `designWidth=750`，换算系数 `750/402=1.8656716`。所有尺寸以设计稿 px 数值书写，经 `src/styles/design.scss` 的 `r()` 输出 rpx；色板（16 色）、卡片圆角/间距、字号字重集中在该文件与 `components/design/design.module.scss`。
2. **导航**：4 页均声明 `navigationStyle: 'custom'`，系统导航栏隐藏；状态栏由 `design/StatusBar` 自绘并按 `statusBarHeight` 适配刘海屏。微信原生 `tabBar` 不注册（否则与画布底栏叠加），由 `design/TabBar` 自绘图标、选中态与 Home indicator，跳转统一走 `router/goTab()` 的 `reLaunch`。
3. **资源**：图片取自下载代码目录 `D:\Java-Projects\react-设计文件\react\src\assets\images`，仅保留实际用到的 50 个，位于 `src/assets/images`，索引为 `src/assets/icons.ts`。因 Taro 4.3.2 在 Windows 上无法 `import` 本地图片（asset fileName 为绝对路径），改由 `config/index.ts` 的 `taro-design-assets-copy` 插件在构建收尾复制到产物 `/assets/images/`。SVG 已补 `preserveAspectRatio="none"`，符合微信 `image` 组件 `scaleToFill` 规范。
4. **数据**：画布未绑定接口，文案与数值集中在 `src/mock/design-data.ts`（类型见 `src/types/design.ts`），页面只做展示与交互编排；搜索、筛选、排序、换一批、柱状图高亮等交互不改变画布结构。
5. **契约测试**：`tests/design-pages.test.mjs` 校验 4 页齐全、自定义导航、无原生 tabBar、路由无死链、资源登记与换算系数。

*本文档为 UI 主题与交互效果的落地基线，与 `ui-skill-orchestration.md`（技能编排）、`tech-buddy-plan.md`（业务架构）配套使用。布局 / 结构 / 路由 / 数据模型以 Pixso 画布为唯一视觉依据。*
