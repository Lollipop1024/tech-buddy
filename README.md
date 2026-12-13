# Tech Buddy — 面试知识库

> Taro 4 + React 18 + 微信云开发构建的面试知识库：一套代码编译为微信小程序与 H5，按「四方向 → 章节 → 编号知识点 → 原文」组织内容。
> 支持检索、阅读、收藏、阅读历史与阅读位置恢复，以及可关闭的跨设备同步；**不提供出题、刷题、判分、组卷或结构化大纲**。

## 系统架构图

![Tech Buddy 系统架构](docs/tech-buddy-architecture.svg)

> 静态图随 README 直接渲染；[打开交互式 HTML 版本](docs/tech-buddy-architecture.html) 可查看节点源码证据、图例与动画路径。

## 项目简介

Tech Buddy 面向技术面试备考者，把分散的面试知识点整理成可检索、可阅读、可收藏的长文知识库。内容唯一事实源是本机 Markdown 正本，经确定性解析后发布到云端；端上只展示原文，不生成派生讲解。

**核心工作流**：浏览方向 → 检索章节 → 阅读原文 → 收藏 / 记录位置 → （可选）跨设备同步。

| 维度 | 说明 |
| --- | --- |
| 定位 | 面试知识点长文知识库，而非刷题 / 考试系统 |
| 端 | 微信小程序（主包 8 页 + admin 分包 2 页）、H5（手机 / 桌面响应式）、本机内容控制台 |
| 内容 | 四方向 `frontend / backend / ai / scenario`，章节来自原文标题，正文逐字保留 |
| 后端 | 单一 `admin` 云函数（鉴权 + action 路由），云数据库骨架 + 按方向正文分片 |
| 边界 | 无题型 / 选项 / 判分 / 错题本；端上不引入 Mermaid 运行时 |

## 功能特性

### 读者端

- **首页**：四方向导航、14 天阅读日历、7 天内阅读位置恢复、每日问候。
- **专题**：方向筛选 + 关键词检索 + 章节分组，支持按章节 / 按更新时间浏览。
- **章节 / 详情**：章节元信息与备考时长；受限 Markdown 原文、预渲染 Mermaid 图、代码高亮、收藏、上下篇导航。
- **收藏与历史**：方向与关键词过滤；清空历史同时清理阅读位置与阅读日历。
- **我的**：阅读统计、6 种视觉风格 × 明暗模式 × 跟随系统、数据同步开关与档位、管理台入口。
- **帮助与反馈**：FAQ、反馈提交（含截图）、本机反馈历史，云端状态按 id 合并。
- **登录**：微信授权登录或手机号验证码登录；未登录仍可完整使用本地知识库。

> **截图占位 · 首页（手机 · 日间）**：`docs/screenshots/01-home-mobile.png`
> 用途：展示四方向入口、阅读日历与「继续阅读」卡片，用于说明首页信息架构。建议微信开发者工具 iPhone 14 模拟器、cartoon 主题、日间模式截取。

> **截图占位 · 详情页（正文与高亮）**：`docs/screenshots/02-entry-markdown.png`
> 用途：展示标题面包屑、受限 Markdown 原文、代码块高亮与 Mermaid 预渲染图，用于说明正文渲染能力。

> **截图占位 · 我的（主题与同步）**：`docs/screenshots/03-mine-settings.png`
> 用途：展示阅读统计、主题风格切换与「数据同步」区块，用于说明外观配置与同步开关入口。

### 管理端（小程序 `pages/admin` 分包）

- **批量导入发布**：一次选择多个数据集 JSON，逐文件解析；单方向包走 `replaceDirection` 增量更新，整包走 `replaceCatalog` 发布。
- **反馈管理**：列表与筛选、状态标记（`pending / processing / resolved`）、处理记录；联系方式仅管理员可见。

> **截图占位 · 管理台导入**：`docs/screenshots/04-admin-import.png`
> 用途：展示「批量导入数据包」入口与导入结果反馈，用于说明内容发布流程。

> **截图占位 · 反馈管理**：`docs/screenshots/05-admin-feedback.png`
> 用途：展示反馈列表、待处理角标与状态操作，用于说明管理员处理链路。

### 内容工具链

- **本机 Web 控制台**：勾选 Markdown → 解析预览 → 自动构建 → 下载数据集 JSON；只监听 `127.0.0.1`，不保存密钥。
- **确定性脚本**：切题去重、章节归属、`sourceHash`、Mermaid / 代码高亮预渲染、单包数据集构建。
- **稳定发布路径**：控制台下载 → 小程序管理台导入 → 云端目录即时生效；失败文件不影响其他文件。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 端 | Taro 4.3.2、React 18、TypeScript strict、SCSS、zustand 4 |
| 构建 | Vite runner、ESLint + `@typescript-eslint`、Prettier、Node 内置测试运行器 |
| 云端 | 微信云开发（云函数 `admin`、云数据库、云存储），`wx-server-sdk`、`nodemailer` |
| 本机工具 | Node `.mjs` 脚本、Vite 控制台 |
| 正文渲染 | 受限 Markdown 自研渲染 + `highlight.js` 运行时高亮；Mermaid 构建期预渲染 SVG |

## 系统架构

```text
pages（页面 / 交互）
  ↓
hooks（useKnowledge / useReadingTracker / useSyncScheduler）+ store（UI / 用户态）
  ↓
services（knowledge / auth / sync / feedback；cloud.ts = 唯一网络出口 callCloud）
  ↓
cloudfunctions/admin（OPENID 身份、公开白名单、action 路由、审计）
  ↓
云数据库：knowledge_catalog（骨架）+ knowledge_entries（按方向正文）
          users / phone_codes / phone_bindings / user_knowledge_state / feedback
```

- 目录走云端优先：`getCatalog` 取骨架（不含正文），详情页按 `directionId` 调 `getEntries` 懒加载正文分片；正文与骨架分离用于绕开云函数 **1MB 返回上限**。
- 云端不可用或校验失败时回退本地种子 `src/mock/knowledge-catalog.json`，页面标注「本地示例」而非白屏。
- 服务端内容不进 zustand；收藏、历史、阅读位置与按日阅读计数属本地用户态，存于 `app:knowledge-state`。
- 跨设备同步默认关闭；开启后由前台轮询 + `App.onShow` 触发，云端按 openid 字段级合并后覆盖本机，失败退避 1 / 5 / 15 分钟。

## 目录结构

```text
src/
  app.tsx / app.config.ts      应用装配（错误边界 / 主题 / 同步调度）与路由表
  pages/                       home / categories / category / entry / favorites /
                               mine / help / login / admin/*
  components/                  layout / knowledge / design / ui 复用组件
  hooks/                       useKnowledge / useReadingTracker / useSyncScheduler 等
  services/                    cloud.ts（唯一出口）与领域服务
  store/                       zustand：auth / user / sync / theme
  types/                       knowledge.ts 权威领域模型
  utils/                       纯函数、常量与格式化
  theme/                       主题变量表、模式解析、图标映射
  mock/knowledge-catalog.json  本地种子（结构完整的最小样本）
cloudfunctions/admin/          唯一后端入口：index.js + actions/*.js
scripts/                       内容解析 / 图表与高亮渲染 / 数据集构建 / 种子瘦身
tools/console/                 本机 Web 控制台（解析预览、构建、下载）
tests/                         node:test 契约与逻辑测试
docs/                          规划、数据模型、内容规范、架构图
```

## 安装与运行

### 环境要求

- Node.js（建议 18 LTS 或更高）与 npm
- 微信开发者工具（运行小程序、上传云函数时需要）

### 本地启动

```bash
npm install
npm run dev:h5        # H5：浏览器访问，手机 / 桌面断点均可用
npm run dev:weapp     # 小程序：构建后用微信开发者工具打开 dist/weapp
```

### 构建与校验

```bash
npm run type-check    # tsc --noEmit，strict
npm run lint          # ESLint
npm test              # node --test tests
npm run build:weapp   # 小程序产物 → dist/weapp
npm run build:h5      # H5 产物 → dist/h5
```

### 云端部署

1. 微信开发者工具打开项目，导入 `dist/weapp`。
2. 右键 `cloudfunctions/admin` →「上传并部署」到运行时云环境 `tech-buddy`。
3. 配置云函数环境变量（见「配置项说明」），二选一设置 `ADMIN_DEV_BYPASS` 或 `ADMIN_OPENID`。
4. 首次进入管理台导入数据集并发布；未发布时前端自动回退本地种子。

> **不要**使用 tcb CLI / CloudBase MCP 部署小程序运行时云函数——它们连接的是另一套云环境，小程序调不到。

## 使用说明

### 读者

1. 打开首页，从四方向入口进入专题页；或使用顶部搜索直接检索知识点。
2. 在专题页按章节 / 更新时间浏览，进入章节后选择编号条目阅读原文。
3. 详情页可收藏、查看上下篇；滚动位置由「继续阅读」记录，7 天内可在首页恢复。
4. 「我的」可切换主题风格、明暗模式与毛玻璃效果，并开启跨设备同步。
5. 未登录可完整使用本地知识库；需要同步时在「我的 → 登录」完成微信授权或手机号登录。

### 内容维护者

1. `npm run console` 启动本机控制台（`http://127.0.0.1:8787`）。
2. 选择方向 → 勾选 Markdown 文件 → 解析 → 预览原文 → 自动构建 → 下载数据集 JSON。
3. 进入小程序「我的 → 管理台 → 批量导入数据包」选择文件发布；单方向包增量更新，整包全量发布。
4. 在管理台「反馈管理」查看并处理用户反馈；联系方式仅管理员可见。

## 配置项说明

### 端上配置

| 配置 | 位置 | 说明 |
| --- | --- | --- |
| 云环境 ID | `src/config/cloud.ts` | 固定为 `tech-buddy-d8geywwv03a755155`，勿改为腾讯云侧环境 |
| 构建输出 | `config/index.ts` | 小程序 → `dist/weapp`，H5 → `dist/h5`，按 `TARO_ENV` 区分 |
| 主题外观 | `src/theme/themes.ts` | 6 种风格 × 明暗模式 × 跟随系统；持久化键 `app_theme_v1` |
| 源文档登记 | `scripts/sources.json` | Markdown 正本 / 派生 / 索引分类与方向关键词 |

### 云函数环境变量（`cloudfunctions/admin`）

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `ADMIN_DEV_BYPASS` | 二选一 | 设为 `1` 时跳过管理员鉴权，仅开发期使用 |
| `ADMIN_OPENID` | 二选一 | 生产环境管理员 openid；与上一项不可同时生效 |
| `SMS_WEBHOOK_URL` | 否 | 手机号验证码短信网关；未配置时开发态返回 `devCode`，生产态报错 |
| `SMS_DEV_MODE` | 否 | 设为 `1` 时强制开发态短信输出 |
| `FEEDBACK_MAIL_ENABLED` | 否 | 设为 `1` 开启反馈邮件通知 |
| `FEEDBACK_SMTP_HOST` / `PORT` / `SECURE` | 否 | SMTP 服务器、端口（465 → SSL，587 → STARTTLS）与加密开关 |
| `FEEDBACK_SMTP_USER` / `PASS` / `FEEDBACK_MAIL_FROM` | 否 | 邮箱账号、授权码与发件人 |
| `FEEDBACK_MAIL_TO` | 否 | 收件人，逗号分隔 |
| `FEEDBACK_MAIL_SHOW_CONTACT` | 否 | 设为 `1` 时联系方式进入邮件正文 |
| `FEEDBACK_QUIET_HOURS` | 否 | 免打扰时段（北京时间），如 `22:00-08:00`；时段内反馈入队，批量汇总发送 |
| `FEEDBACK_THROTTLE_MINUTES` / `MAX_MERGE` | 否 | 同题节流窗口（默认 30 分钟）与单封汇总上限（默认 20） |
| `FEEDBACK_WEBHOOK_URL` / `TYPE` | 否 | 群机器人地址与格式（`wecom` / `feishu`） |

### 本机控制台配置

`tools/console/console-config.json`：页面标题与副标题、`sourcesFile`、`sourceDir`、`previewLimit`、`refreshIntervalMs`、`jobHistoryLimit`、`jobLogLines`。可通过控制台「运行参数」面板编辑，即时生效。

## 贡献指南

欢迎通过 Issue 与 Pull Request 改进本项目。提交前请阅读 [`AGENTS.md`](AGENTS.md)，其中定义了完整的命名、注释、分层、提交与审查规范。

### 开发约定

- 分支：`feat/<描述>`、`fix/<描述>`、`docs/<描述>`、`refactor/<描述>` 等，全部 kebab-case。
- 提交：遵循 Conventional Commits，如 `feat(services): 新增目录批量拉取`、`fix(weapp): 修复真机正则兼容`。
- 代码：TypeScript strict，无 `any`；组件使用 Hooks；网络请求统一经 `services/cloud.ts`。
- 内容：新增知识点须按 [`docs/content-authoring-spec.md`](docs/content-authoring-spec.md) 编写 Markdown 正本，并执行 `npm run content:validate`。

### 质量门槛

PR 合并前必须通过：`npm run type-check`、`npm run lint`、`npm test`；涉及端上产物时还需验证 `npm run build:weapp` 与 `npm run build:h5`。禁止 `--no-verify` 跳过钩子。

## 许可证

本项目当前**未指定开源许可证**。未经维护者书面许可，不得复制、修改或再分发本项目代码。如需在项目中使用或参与贡献，请先联系维护者确认授权方式；若后续补充 LICENSE 文件，本节将同步更新。

## 相关文档

- [技术与实施方案](docs/tech-buddy-plan.md)
- [数据模型与契约](docs/data-model.md)
- [内容编写规范](docs/content-authoring-spec.md)
- [UI 设计规范](docs/ui-design-spec.md)
