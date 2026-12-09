# Tech Buddy — 面试知识库

> Taro 4（React 18 + TypeScript strict）+ 微信云开发实现的面试知识库：一套代码编译为微信小程序与 H5，内容按 **四方向 → 章节 → 编号知识点 → 原文** 组织。
> 支持检索、阅读、收藏、阅读历史与阅读位置恢复，以及可关闭的跨设备同步；**不提供出题、刷题、判分、组卷或结构化大纲**。

## 项目速览

| 维度 | 说明 |
| --- | --- |
| 定位 | 面试知识点长文知识库，而非刷题/考试系统 |
| 端 | 微信小程序（主包 8 页 + admin 分包 2 页）、H5（手机/桌面响应式）、本机内容控制台 |
| 内容 | 四方向 `frontend / backend / ai / scenario`，章节来自原文标题，正文逐字保留 |
| 后端 | 单一 `admin` 云函数（鉴权 + action 路由），云数据库骨架 + 按方向正文分片 |
| 扩展 | 用户可控跨设备同步、微信/手机号登录、反馈管理与邮件/群机器人通知 |
| 约束 | 无题型、选项、判分、错题本；端上不引入 Mermaid 运行时 |

## 系统架构图

![Tech Buddy 系统架构](docs/tech-buddy-architecture.svg)

> 上图为静态架构图，随 README 直接渲染；[打开交互式 HTML 版本](docs/tech-buddy-architecture.html) 可查看节点来源、图例与动画路径。

## 功能

### 读者端

- **首页**：四方向导航、阅读日历、继续阅读（7 天内位置恢复弹窗）、每日问候。
- **专题**：方向筛选 + 关键词检索 + 章节分组，支持按章节 / 按更新时间浏览。
- **章节 / 详情**：章节元信息与备考时长；受限 Markdown 原文、预渲染 Mermaid 图与代码高亮、收藏、上下篇导航。
- **收藏与历史**：方向与关键词过滤，清空历史同时清理阅读位置与阅读日历。
- **我的**：阅读统计、6 种视觉风格 × 明暗模式 × 跟随系统、数据同步开关与档位、管理台入口。
- **帮助与反馈**：FAQ、反馈提交（含截图）、本机反馈历史，云端状态按 id 合并。
- **登录**：微信授权登录或手机号验证码登录；未登录仍可完整使用本地知识库。

### 管理端（小程序 `pages/admin` 分包）

- **批量导入发布**：一次选择多个数据集 JSON，逐文件解析，单方向包走 `replaceDirection` 增量更新、整包走 `replaceCatalog` 发布。
- **反馈管理**：列表与筛选、状态标记（`pending / processing / resolved`）、处理记录；联系方式仅管理员可见。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 端 | Taro 4.3.2、React 18、TypeScript strict、SCSS、zustand 4 |
| 构建 | Vite runner、ESLint + `@typescript-eslint`、Prettier、Node 内置测试运行器 |
| 云端 | 微信云开发（云函数 `admin`、云数据库、云存储），`wx-server-sdk`、`nodemailer` |
| 本机工具 | Node `.mjs` 脚本、Vite 控制台（只监听 `127.0.0.1`） |
| 正文渲染 | 受限 Markdown 自研渲染 + `highlight.js` 运行时高亮；Mermaid 构建期预渲染 SVG |

## 架构与数据流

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

- 目录走云端优先：`getCatalog` 取骨架（不含正文），详情页按 `directionId` 调 `getEntries` 懒加载正文分片；正文与骨架分离是为了绕开云函数 **1MB 返回上限**。
- 云端不可用或校验失败时回退本地种子 `src/mock/knowledge-catalog.json`，页面标注「本地示例」而非白屏。
- 服务端内容不进 zustand；收藏、历史、阅读位置与按日阅读计数属本地用户态，存于 `app:knowledge-state`。
- 跨设备同步默认关闭；开启后由前台轮询 + `App.onShow` 触发，云端按 openid 字段级合并后覆盖本机，失败退避 1/5/15 分钟。
- 数据库权限由云函数鉴权保证：客户端不可伪造 openid，管理写操作需 `ADMIN_OPENID`。

完整契约见 [架构图](docs/tech-buddy-architecture.html)、[技术与实施方案](docs/tech-buddy-plan.md)、[数据模型](docs/data-model.md) 与 [内容规范](docs/content-authoring-spec.md)。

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

## 本地开发

```bash
npm install
npm run type-check        # tsc --noEmit，strict
npm run lint              # ESLint
npm test                  # node --test tests
npm run dev:h5            # H5（浏览器，手机/桌面断点）
npm run dev:weapp         # 微信小程序（需用微信开发者工具打开 dist/weapp）
```

完整构建：`npm run build:weapp`、`npm run build:h5`。提交前须保证 type-check / lint / test 全绿（见 `AGENTS.md`）。

## 内容生产与发布

内容事实源是本机 Markdown，不经过模型改写；链路单向、确定性：

```bash
npm run content:validate  # 源文档规范校验
npm run parse:entries     # 按 sources.json 登记的正本切题、去重、章节归属、sourceHash
npm run dataset:diagrams  # 预渲染 Mermaid（构建期 SVG，端上无运行时依赖）
npm run dataset:highlight # 预生成代码高亮 token
npm run dataset:build     # 构建单包数据集：manifest + catalog
npm run dataset:slim-seed # 可选：按口径瘦身本地种子
```

稳定发布路径：

1. `npm run console` 启动本机控制台（开发模式 HMR + API 自动重启，`127.0.0.1:8787`）。
2. 选方向 → 勾选文件 → 解析 → 预览原文 → 自动构建 → 下载数据集 JSON。
3. 小程序管理台「批量导入数据包」发布；单方向包走 `replaceDirection`，整包走 `replaceCatalog`。
4. 发布成功后刷新目录缓存，立即生效；失败文件不影响其它文件。

运行参数集中在 `tools/console/console-config.json`；控制台不保存密钥，Web 直传云端为后续扩展。

## 云端部署

1. 微信开发者工具打开项目，导入 `dist/weapp`。
2. 右键 `cloudfunctions/admin` →「上传并部署」到运行时云环境 `tech-buddy`（`CLOUD_ENV_ID=tech-buddy-d8geywwv03a755155`，appid `wx64dfe9b78a74fea1`）。
3. 云函数环境变量二选一：开发期 `ADMIN_DEV_BYPASS=1`（跳过鉴权）；生产 `ADMIN_OPENID=<管理员 openid>`。
4. 可选通知：`FEEDBACK_MAIL_*`（邮件 / 免打扰 / 同题节流）、`FEEDBACK_WEBHOOK_URL`（企业微信 / 飞书群机器人）、`SMS_WEBHOOK_URL`（短信）。敏感配置只在云函数环境变量中设置。
5. 首次进入管理台导入数据集发布目录；未发布时前端自动回退本地种子。

> **不要**使用 tcb CLI / CloudBase MCP 部署小程序运行时云函数——它们连接的是另一套云环境（如 `far-dragon-*`），小程序调不到。

## 约定与边界

- 开发规范、命名、注释、提交与审查要求见 [`AGENTS.md`](AGENTS.md)。
- 仅一种内容实体（知识点条目）；禁止引入题型、选项、判分、组卷、练习会话或 LLM 出题流水线。
- `answer` 原文逐字保留；端上不引入 Mermaid 运行时，图表由构建期预渲染。
- 真机兼容：安卓微信 JS 引擎不支持 ES2018 Unicode 属性转义正则，构建插件 `config/weapp-regex-compat.mjs` 会降解 highlight.js 的相关正则，禁止回退（详见 `docs/data-model.md` §4）。
