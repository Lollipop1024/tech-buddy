# Tech Buddy — 面试知识库

> Taro 4（React 18）+ 微信云开发实现的面试知识库，一套代码编译为微信小程序与 H5。
> 内容按四方向组织：前端 / 后端 / AI / 场景 → 章节 → 编号知识点 → 原文。
> 本地种子来自桌面数据集 `tech-buddy-dataset.json`：4 方向 / 32 章节 / 221 条知识点。
> **已彻底移除单选题/多选题/判断题、每日刷题、判分与错题本等出题功能；也不生成结构化大纲。**

## 功能

- 首页：方向总览、章节/知识点/已读统计、四方向进度卡片、继续阅读、快捷搜索、最近更新。
- 专题：方向筛选 + 章节分组索引，支持关键词检索与按章节 / 按更新时间浏览。
- 章节：方向/章节定位、备考时长与来源说明、按序号 / 按更新排序、同方向章节快捷跳转。
- 详情：方向/章节面包屑、本章节阅读进度、受限 Markdown 原文、收藏、同章节上一篇/下一篇；桌面端提供章节轨道连续阅读。
- 收藏与历史：方向与关键词过滤、清空历史。
- 我的：阅读进度按方向可视化、主题切换、管理台入口。
- 管理台（小程序分包）：整包 JSON 导入/导出、专题与知识点维护、站点设置、目录发布。
- 响应式：手机单列 + 底部 TabBar；桌面顶部导航 + 1180px 居中容器 + 详情双栏 / 多列卡片。

## 目录

```text
src/
  app.config.ts            路由（主包 6 页 + admin 分包 4 页）
  components/layout/       AppShell 响应式外壳
  components/knowledge/    方向卡片 / 条目列表 / 答案渲染
  hooks/                   useKnowledge / useAdminCatalogDraft
  services/knowledge.ts    目录校验、检索、收藏与历史
  services/cloud.ts        唯一云函数出口
  mock/knowledge-catalog.json  本地种子目录（唯一示例数据源）
  types/knowledge.ts       权威领域类型
  pages/                   home / categories / category / entry / favorites / mine / admin/*
cloudfunctions/admin/       checkAdmin / getCatalog / replaceCatalog
scripts/                    源文档解析、分类映射、单包数据集构建
docs/                      tech-buddy-plan.md、data-model.md
tests/                     node:test 契约测试
```

规范与约定见 `AGENTS.md`；架构见 `docs/tech-buddy-plan.md`；数据契约见 `docs/data-model.md`。

## 本地开发

```bash
npm install
npm run type-check
npm run lint
npm test
npm run dev:h5          # H5（浏览器，桌面/移动断点可用）
npm run dev:weapp       # 微信小程序
```

## 内容管线

```bash
npm run parse:entries   # 按四方向解析 sources.json 登记的正本 Markdown：切题、去重、章节归属、生成 sourceHash
npm run dataset:build   # 构建单包数据集：manifest + catalog（正文随目录一起发布）
```

解析产物写入 `scripts/_gen/`（已忽略）。下载完整数据集 JSON 后，由小程序管理台导入并发布目录。

## 本机 Web 控制台

```bash
npm run console        # 开发模式：前端 HMR + API 自动重启，浏览器访问 http://127.0.0.1:8787
npm run console:prod   # 生产模式：构建 dist 后由单进程服务，浏览器访问 http://127.0.0.1:8787
```

开发模式下，Vite 监听 8787 并代理 `/api` 到 8788；修改 `tools/console/src/` 会热更新，修改 `server.mjs` 或它导入的脚本会自动重启 API，不需要手动关停。若提示端口被占用，说明旧进程仍在运行，先关闭旧进程再启动。

控制台只监听 `127.0.0.1`，流程：

1. 先选择方向：前端 / 后端 / AI / 场景；
2. 批量上传 Markdown、选择文件夹，或从 `sources.json` 的源目录勾选文件；
3. 点击「解析选中文档」生成章节与条目，成功后自动构建数据集；在「解析结果预览」中按方向 / 章节 / 关键词筛选，点开条目查看原文；
4. 下载「完整数据集 JSON」，在小程序管理台点击「导入数据集文件」发布。

控制台不保存任何密钥；Web 直传云端入口后续接入，当前以「下载 + 小程序端导入」为稳定路径。

## 云端部署

1. 用微信开发者工具打开项目，导入 `dist/weapp`。
2. `cloudfunctions/admin` 右键「上传并部署」（运行时云环境 `tech-buddy`，CLOUD_ENV_ID `tech-buddy-d8geywwv03a755155`）。
3. 云函数环境变量二选一：开发期 `ADMIN_DEV_BYPASS=1`；生产 `ADMIN_OPENID=<管理员 openid>`。
4. 首次进入管理台导入数据集并发布目录；未发布时前端自动回退到本地种子 JSON。

> 不要使用 tcb CLI / CloudBase MCP 部署小程序运行时云函数——它们连接的是另一套云环境。
