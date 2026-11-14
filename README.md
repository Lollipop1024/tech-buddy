# Tech Buddy — 个人免费版面试小程序

> 以 **Taro（React 模式）+ 微信云开发** 构建的面试刷题小程序：一套 React 代码编译到微信小程序与 H5；配套 **题库管理平面（admin-tool）** 完成 Markdown 解析、AI 出题/审题、导出与云端上传；解析核心 `shared` 跨端复用（小程序 / 管理平面 / 云函数）。

---

## 一、项目简介

Tech Buddy 是一个面向个人开发者、免费托管的面试题库应用。它把零散多样的面试题 Markdown 文档，经统一解析核心规范为结构化数据模型，再在前端以富内容（代码高亮、表格对齐、图片、引用）呈现，并提供练习、阅读、检索等能力。

**核心架构决策**

- 前端：**Taro 4.3.2（React 18 模式，Vite 编译）** + TypeScript（strict），一套代码编译到 `weapp` / `h5`。
- 后端：**微信云开发 CloudBase**（云函数 + 云数据库 + 云存储），免服务器、免备案、密钥不落前端。
- 解析核心：**`shared/`** 为 single source of truth，经 `scripts/sync-shared.mjs` 编译为 `scripts/_gen/shared.mjs` 后被管理平面、CLI 与测试复用。
- 管理平面：**`apps/admin-tool/`**（Vite + React）独立 Web 应用，完成「解析 → 生成题 → LLM 审核 → 导出 → 上传云端」。
- 仓库形态：npm **workspaces**（`apps/*` + `shared/*`），根目录 `npm install` 一次性安装所有子包。

---

## 二、主要功能

| 模块 | 说明 |
|---|---|
| 题库浏览与检索 | `pages/question-bank` 接入真实 `bank` 数据，列表 + 详情阅读。 |
| 场景题阅读详情 | `pages/question-bank/detail` 富内容渲染：代码块高亮、表格列对齐、图片 DPR 变体、引用块样式。 |
| 练习 / 答题 | `pages/practice`、`pages/interview` 基于 `quiz` 的答题流程（规划/迭代中）。 |
| 个人中心 | `pages/mine` 会话态、资料、设置。 |
| 题库管理平面 | `apps/admin-tool`：粘贴/导入 Markdown → 规则与 LLM 生成练习题 → LLM 审核 → 导出 `bank.json` / `quiz.json` → 上传云端 `replaceBundle`。 |
| 云端后端 | `cloudfunctions/admin`：鉴权 + `action` 路由 + `replaceBundle` 接收端 + 文档/题目管理。 |
| 跨端输出 | 同一份 React 代码编译为微信小程序与 H5。 |

---

## 三、环境与依赖要求

| 依赖 | 版本要求 | 用途 |
|---|---|---|
| **Node.js** | ≥ 20 | `node:test`、Taro 4 编译、ESM 语法。 |
| **npm** | ≥ 9 | workspaces 安装。 |
| **微信开发者工具** | 最新 | 小程序预览 / 上传（导入 `dist/weapp`）。 |
| 微信云开发账号（CloudBase） | — | 后端运行环境（可选，纯本地解析/前端开发不依赖）。 |
| `@cloudbase/cli`（tcb） | 最新 | 云端函数部署与题库上传（可选）。 |
| AI Provider API Key | — | SiliconFlow / DeepSeek / 智谱 GLM 等（密钥配置在**云函数环境变量**，不落前端）。 |

> 纯本地「前端开发 + Markdown 解析 + 测试」只需 Node ≥ 20 与 npm；只有「上传题库到云端」才需要 CloudBase 与 tcb。

---

## 四、安装步骤

```bash
# 1. 克隆仓库
git clone <repo-url>
cd tech-buddy

# 2. 安装全部依赖（workspaces：根 + apps/admin-tool + shared）
npm install
```

安装完成后，子包 `apps/admin-tool` 与 `shared` 的依赖已就位。

---

## 五、启动命令及运行方式

> 所有命令均在**仓库根目录**执行，除非特别说明。

### 5.1 小程序（微信 / H5）开发

```bash
# 微信小程序开发模式（watch，输出到 dist/weapp）
npm run dev:weapp

# H5 开发模式（watch，输出到 dist/h5）
npm run dev:h5
```

- 微信小程序：用**微信开发者工具**导入项目，目录选 `dist/weapp`，AppID 用测试号或自有小程序。
- H5：构建产物在 `dist/h5`，可用静态服务器或直接打开调试。

### 5.2 解析 Web 管理平面（admin-tool）

```bash
# 方式一：从仓库根（推荐，npm workspaces 语法）
npm run dev --workspace apps/admin-tool

# 方式二：进入子目录
cd apps/admin-tool
npm install
npm run dev
```

启动后打开 Vite 输出地址（默认 **http://localhost:5173**），进入解析台：
`Markdown 解析 → 生成练习题 → LLM 审核 → 导出 bank.json/quiz.json → 上传云端`。

> admin-tool 直接以相对路径引用 `shared/src` 源码（Vite 编译 TS），**启动 dev 无需先 `build:shared`**；若报 shared 解析错误，先跑 `npm run build:shared`。

### 5.3 解析器 CLI（离线批量）

解析核心在 `shared/`，经 `scripts/sync-shared.mjs` 编译为 `scripts/_gen/shared.mjs` 后被 CLI 与测试引用。

```bash
# 编译共享解析核心（改动 shared/ 后必须重跑）
npm run build:shared

# 新版 L0 解析：A-*.md → bundle-<docId>.json（默认扫描 ./fixtures/corpus）
node scripts/parse-to-bundle.mjs

# 自定义源 / 输出目录
SRC_DIR=/path/to/md OUT_DIR=/path/out node scripts/parse-to-bundle.mjs

# 旧版批量导入：A-*.md → questions.json（首次批量导入用）
npm run parse
```

### 5.4 测试 / 类型检查 / Lint

```bash
# 运行所有 node:test 用例（pretest 会自动 build:shared）
npm test

# TypeScript 类型检查（小程序 src）
npm run type-check

# ESLint 检查（src/config/scripts）
npm run lint
```

### 5.5 生产构建与云端部署

```bash
# 生产构建（一次性输出到 dist/weapp / dist/h5）
npm run build:weapp
npm run build:h5
```

#### 云端 admin 函数部署（小程序运行时环境 = tech-buddy 微信云）

小程序实际运行在 **tech-buddy（微信云开发）** 环境，云函数必须部署到该环境：

1. 打开**微信开发者工具**，加载本项目（目录选仓库根，`miniprogramRoot` 指向 `dist/weapp`）。
2. 在目录树右键 **`cloudfunctions/admin`** → **「上传并部署：云端安装依赖」**，把当前本地代码推到 tech-buddy。
3. 云开发控制台 → 云函数 `admin` → 函数配置 → 环境变量：
   - 开发期：`ADMIN_DEV_BYPASS = 1`（跳过身份校验，便于测试上传）；
   - 生产：`ADMIN_OPENID = <管理员微信 openid>`（仅放行指定管理员）。
   - 若两者都未设，上传类写操作会**静默失败**——务必二选一配置。

> ⚠️ **账号体系区别**：CloudBase MCP 与 `npm run deploy:admin`（`tcb` CLI）只能看到 **`far-dragon`（腾讯云）** 环境，小程序调不到它（两套账号体系，`src/config/cloud.ts` 的 `CLOUD_ENV_ID` 指向 tech-buddy）。因此小程序运行时请用**微信开发者工具**部署到 tech-buddy；`tcb` 路径仅在你有意改用 far-dragon 并把 `CLOUD_ENV_ID` 改过去时才适用。

### 5.6 开发期：微信模拟器实时同步

日常开发请使用 **watch 模式**而非一次性构建，才能实时同步：

```bash
# 监听模式：源码改动自动编译到 dist/weapp，微信开发者工具热重载模拟器
npm run dev:weapp
```

- 保持**微信开发者工具**打开本项目（导入 `dist/weapp`），`dev:weapp` 进程常驻。
- 此后改 `src/` 下任意 `.ts / .tsx / .scss`，Taro 自动重编译、模拟器自动刷新——保存即同步，无需手动点「编译」。
- `npm run build:weapp` 是**一次性**构建（无 watch），仅用于产出最终产物，不会实时同步。

**以下改动不会自动同步，需手动处理：**

| 改动类型 | 操作 |
|---|---|
| 云函数 `cloudfunctions/admin` | 模拟器不热更（云端代码在服务端）。改完需重新右键 → 上传并部署，再在小程序内重新触发调用。 |
| 新增 npm 依赖（改了 `package.json`） | 微信开发者工具 → 工具 → **构建 npm**，并重启 `dev:weapp`。 |

**常见坑：**

- 启动报 `dist/weapp/app.json 未找到`：通常是 Taro **编译失败**（如 SCSS 引用了 `src/styles/design.scss` 中未定义的变量 `$danger` 等），**不是** `miniprogramRoot` 配置问题。先修编译错误，`app.json` 会随构建自动生成。
- `project.config.json` 已设 `urlCheck:false`，本地联调云函数不受域名校验拦截。

---

## 六、目录结构概述

```
tech-buddy/
├─ config/                 # Taro 多端编译配置（weapp/h5 输出分目录、别名、Windows 构建补丁）
│  ├─ index.ts             #   主配置：OUTPUT_ROOT 按 TARO_ENV 分目录、@→src 别名
│  ├─ dev.ts / prod.ts     #   开发 / 生产环境差异
├─ src/                    # 小程序前端（Taro + React）
│  ├─ app.config.ts        #   ★路由表 + tabBar + subPackages（admin 独立分包）
│  ├─ app.tsx              #   ★App 根组件（QueryClientProvider 装配）
│  ├─ pages/               #   页面：home / question-bank / mine / interview / history / admin(分包)
│  ├─ components/          #   组件：content-block 富内容渲染、AdminGate 权限闸门、ui/ 基础件
│  ├─ hooks/               #   自定义 Hooks（useAppData 等）
│  ├─ store/               #   Zustand 跨页 UI/会话态
│  ├─ services/            #   cloud.ts 唯一云调用出口 + *.api.ts 按域封装
│  ├─ router/              #   语义化导航收口
│  ├─ types/               #   领域契约分层（domain / admin / index）
│  └─ styles/              #   tokens.scss / mixins.scss
├─ shared/                 # ★解析核心 single source of truth（TypeScript）
│  └─ src/                 #   parser-core / bundle-adapter / quiz-gen / validate / hash / index
├─ apps/
│  └─ admin-tool/          # ★题库管理平面（Vite + React）：解析→生成→审核→导出/上传
├─ scripts/                # 离线工具链
│  ├─ sync-shared.mjs      #   编译 shared → scripts/_gen/shared.mjs
│  ├─ parse-md.mjs         #   旧版批量导入 CLI（→ questions.json）
│  ├─ parse-to-bundle.mjs  #   新版 L0 解析（→ bundle-<docId>.json）
│  ├─ verify-parsing.mjs   #   真实题库回归校验
│  └─ verify-env.mjs       #   环境 / 架构边界断言
├─ cloudfunctions/admin/   # 云端：鉴权 + replaceBundle 接收端 + actions/（document / replaceBundle）
├─ tests/                  # node:test 用例（解析 / 契约 / 业务）
├─ fixtures/               # 测试语料（A-*.md 样例）
├─ docs/                   # 技术与实施方案、数据模型、UI 规范
└─ project.config.json / tsconfig.json / babel.config.js / package.json
```

> `scripts/_gen/shared.mjs` 由 `npm run build:shared` 自动生成，是 `shared` 的编译产物，**勿手改**（已在 `.gitignore`）。

---

## 七、配置项说明

### 7.1 多端构建（`config/index.ts`）

- **输出根目录分平台**：`OUTPUT_ROOT` 按 `process.env.TARO_ENV` 区分 `dist/weapp` 与 `dist/h5`，避免两种产物互相覆盖导致小程序端白屏。
- **路径别名**：`@` → `src`，代码中可用 `@/components/...` 引用。
- **Windows 构建补丁**：`taro-h5-entry-fix`（显式映射 `/app.config.ts` 为 Taro 虚拟入口）、`designAssetsCopy`（构建收尾幂等复制 Pixso 画布图片到产物）。非 Windows 或 Taro 修复后可移除。

### 7.2 环境差异（`config/dev.ts` / `config/prod.ts`）

开发 / 生产差异（如 `defineConstants`、调试开关）通过 `NODE_ENV` 自动合并到主配置，无需手动切换。

### 7.3 云端与环境变量

- **云开发环境 ID**（`src/config/cloud.ts` 的 `CLOUD_ENV_ID = tech-buddy-…`）、**AI Provider 密钥**（SiliconFlow / DeepSeek / 智谱等）均配置在**云函数运行环境变量**，前端不持有任何密钥。
- **admin 函数环境变量**：
  - `ADMIN_DEV_BYPASS = 1`：开发期跳过管理员身份校验（任何人可上传），上线前务必关闭。
  - `ADMIN_OPENID = <管理员 openid>`：生产期绑定具体管理员，与 `ADMIN_DEV_BYPASS` 二选一。
- **部署账号体系**：小程序运行时环境为 **tech-buddy（微信云开发）**，请用**微信开发者工具**右键 `cloudfunctions/admin` 上传部署；CloudBase MCP 与 `tcb` CLI 仅能操作 **far-dragon（腾讯云）** 环境，小程序调不到它（`CLOUD_ENV_ID` 未指向它）。
- `scripts/verify-env.mjs` 可做环境 / 架构边界断言（如依赖方向、契约一致性）。

---

## 八、使用示例

### 示例 1：把面试题 Markdown 解析为结构化 Bundle

```bash
# 1. 把 A-*.md 放入语料目录（默认 ./fixtures/corpus）
# 2. 编译解析核心 + 运行解析
npm run build:shared
node scripts/parse-to-bundle.mjs
# 产物：bundle-<docId>.json + report.json（含 media 资产登记与统计）
```

### 示例 2：通过管理平面解析并上传题库

```bash
# 1. 启动管理平面
npm run dev --workspace apps/admin-tool
# 2. 浏览器打开 http://localhost:5173
# 3. 粘贴 / 导入 Markdown → 点「解析」→ 预览富内容（代码/表格/图片/引用）
# 4. 「生成练习题」→ 「LLM 审核」→ 导出 bank.json / quiz.json
# 5. 「上传云端」→ 经 cloudfunctions/admin 的 replaceBundle 原子写入题库
```

### 示例 3：本地开发小程序并实时预览

```bash
# 微信端
npm run dev:weapp
# 用微信开发者工具导入 dist/weapp 即可实时热更新

# H5 端
npm run dev:h5
```

### 示例 4：回归校验与质量门禁

```bash
npm test            # 解析 / 契约 / 业务单测（prettest 自动 build:shared）
npm run type-check  # 类型零错误
npm run lint        # 规范检查
```

---

## 九、快速命令速查

| 目标 | 命令 |
|---|---|
| 安装依赖 | `npm install` |
| 小程序（微信）开发 | `npm run dev:weapp` |
| 小程序（H5）开发 | `npm run dev:h5` |
| 解析 Web 管理平面 | `npm run dev --workspace apps/admin-tool` |
| 编译解析核心 | `npm run build:shared` |
| 离线解析 Markdown | `node scripts/parse-to-bundle.mjs` |
| 运行测试 | `npm test` |
| 类型检查 | `npm run type-check` |
| Lint | `npm run lint` |
| 生产构建（微信 / H5） | `npm run build:weapp` / `npm run build:h5` |
| 部署云端函数（tech-buddy 微信云） | 微信开发者工具右键 `cloudfunctions/admin` → 上传并部署 |
| 部署云端函数（far-dragon 腾讯云，仅 tcb 路径） | `npm run deploy:admin` |

---

> ⚠️ 小程序运行时环境为 **tech-buddy（微信云开发）**，云函数请用**微信开发者工具**右键 `cloudfunctions/admin` 上传部署；`npm run deploy:admin`（`tcb` CLI）仅面向腾讯云 **far-dragon** 环境，小程序不直接调用，勿混用。

## 十、端到端数据流（上传 → 云端 → 小程序展示）

下图描述「题库从 Markdown 到用户端展示」的完整链路；任一环节缺失都会断链，开发 / 排错时按图定位：

```mermaid
flowchart LR
  A[管理平面 admin-tool<br/>Markdown 解析 → 生成题 → LLM 审核] -->|导出 bundle-&lt;docId&gt;.json| B[小程序管理台<br/>pages/admin/upload]
  B -->|importBundle| C[云函数 admin.replaceBundle<br/>管理员鉴权]
  C -->|整包覆盖写库| D[(微信云 tech-buddy<br/>documents + questions)]
  D -->|fetchPublishedBundle 公开只读| E[小程序用户页 useBundleIndex]
  E -->|replaceBundle 建索引| F[题库 / 今日精读 / 每日刷题 / 小试牛刀 / 首页 / 收藏]
  G[本地样本 BUNDLE_SAMPLE] -. 云端无数据 / 读取失败回退 .-> E
```

**分步说明：**

1. **产出 Bundle**：`apps/admin-tool` 把面试题 Markdown 经 `shared` 解析核心规范为结构化 `bundle-<docId>.json`（bank 单元 + quiz 题目 + 分类 / 主题）。
2. **上传落库**：小程序管理台 `pages/admin/upload` 选文件 → `importBundle()` → 云端 `admin` 函数的 `replaceBundle` action（需管理员鉴权）将整包覆盖写入 `documents` 集合；最新一条即线上数据集。
3. **公开读取**：小程序用户页 `useBundleIndex` 调 `fetchPublishedBundle()`（**公开只读**，无需管理员）取最新 bundle。
4. **契约复核 + 建索引**：`replaceBundle(bundle)` 先用 `validateBundle` 校验契约，再构建内存索引（`bankUnits / quizByUnitId / categories / topics`），驱动全部用户页。
5. **兜底**：云端无数据集 / 网络或鉴权异常时，`useBundleIndex` 回退到本地样本 `BUNDLE_SAMPLE`，保证离线、未配云端或开发期仍可端到端跑通。

**关键契约约定：**

- `docId` 字符集（`cloudfunctions/admin/db-helpers.cjs` 的 `DOC_ID_RE`）：允许 ASCII 与中文；新导出优先用 ASCII 类型编码（`frontend/backend/ai/scenario`），历史中文 `docId`（如 `1-前端`）仍兼容。
- 仅 `replaceBundle` 等写操作需管理员；`fetchPublishedBundle` 已加入 `PUBLIC_ACTIONS`，普通用户可读。

> 更详细的架构、数据模型与契约见 `docs/tech-buddy-plan.md`、`docs/data-model.md`、`docs/ui-design-spec.md`。
