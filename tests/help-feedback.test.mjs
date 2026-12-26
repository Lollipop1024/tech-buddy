// 帮助与反馈契约测试：云端持久化、本机镜像、管理端查看与状态标记、隐私边界。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

const root = path.resolve(import.meta.dirname, '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('反馈字段、校验与容量上限集中定义', () => {
  const service = read('src/services/feedback.ts')
  for (const label of ['内容问题', '功能建议', '界面体验', '其他']) {
    assert.ok(service.includes(label), `缺少反馈分类 ${label}`)
  }
  for (const status of ['pending', 'processing', 'resolved']) {
    assert.ok(service.includes(status), `缺少状态 ${status}`)
  }
  assert.ok(service.includes('export const FEEDBACK_MIN_DESCRIPTION = 10'), '缺少描述最小长度')
  assert.ok(service.includes('export const FEEDBACK_MAX_DESCRIPTION = 500'), '缺少描述最大长度')
  assert.ok(service.includes('export const FEEDBACK_MAX_CONTACT = 60'), '缺少联系方式上限')
  assert.ok(service.includes('export const MAX_FEEDBACK = 50'), '缺少镜像容量上限')
  assert.ok(service.includes('validateFeedback'), '缺少提交校验')
  assert.ok(service.includes('export function getFeedbackFieldErrors'), '缺少字段级校验')
  assert.ok(service.includes('export interface FeedbackFieldErrors'), '缺少字段错误类型')
  assert.ok(/问题描述至少需要 \$\{FEEDBACK_MIN_DESCRIPTION\} 个字/.test(service), '描述过短未给出中文提示')
})

test('提交经云函数落库，失败时本机暂存兜底', () => {
  const service = read('src/services/feedback.ts')
  assert.ok(service.includes("callCloud<CloudFeedback>('submitFeedback'"), '提交未走云函数')
  assert.ok(service.includes("callCloud<{ items: CloudFeedback[]; total: number }>('getMyFeedback')"), '未提供云端状态刷新')
  assert.ok(service.includes("source: 'cloud'"), '云端记录缺少来源标记')
  assert.ok(service.includes("source: 'local'"), '离线兜底缺少来源标记')
  assert.ok(service.includes('writeMirror([item, ...readMirror()])'), '提交后未写入本机镜像')
})

test('反馈服务提供截图选择、上传与地址解析', () => {
  const service = read('src/services/feedback.ts')
  assert.ok(service.includes('export const FEEDBACK_MAX_IMAGES = 3'), '缺少截图数量上限')
  assert.ok(service.includes('export const FEEDBACK_MAX_IMAGE_BYTES'), '缺少截图体积上限')
  assert.ok(service.includes('Taro.chooseMedia'), '截图未走微信选图接口')
  assert.ok(service.includes("mediaType: ['image']"), '选图未限制为图片')
  assert.ok(service.includes("sizeType: ['compressed']"), '未压缩截图')
  assert.ok(service.includes('Taro.cloud.uploadFile'), '截图未上传到云存储')
  assert.ok(service.includes('Taro.cloud.getTempFileURL'), '缺少截图地址解析')
  assert.ok(service.includes('feedback/${Date.now()}'), '云存储路径未隔离，存在同名覆盖风险')
  assert.ok(service.includes('entryId?: string') && service.includes('images: string[]'), '反馈记录缺少题目关联与截图字段')
  assert.ok(service.includes("id.startsWith('cloud://')"), '截图 fileID 未做格式收窄')
})

test('题目反馈弹窗自动携带题目上下文并展示获知渠道', () => {
  const dialog = read('src/components/knowledge/EntryFeedbackDialog.tsx')
  assert.ok(dialog.includes('entryId') && dialog.includes('entryTitle'), '弹窗未携带题目上下文')
  assert.ok(dialog.includes("category: 'content' as const"), '题目反馈分类未固定为内容问题')
  assert.ok(dialog.includes('uploadFeedbackImage'), '弹窗未上传截图')
  assert.ok(dialog.includes('validateFeedback'), '提交前未做同口径校验')
  assert.ok(dialog.includes('开发者会在管理台「反馈管理」中查看'), '成功态未说明开发者获知渠道')
  assert.ok(dialog.includes('goHelp'), '缺少反馈历史入口')
  const entry = read('src/pages/entry/index.tsx')
  assert.ok(entry.includes('EntryFeedbackDialog'), '详情页未接入题目反馈弹窗')
  assert.ok(entry.includes("name='circlehelp'"), '反馈入口缺少主题图标')
  assert.ok(entry.includes('feedbackOpen'), '弹窗缺少开关状态')
})

test('管理端反馈页展示题目关联、截图与预览', () => {
  const admin = read('src/pages/admin/feedback/index.tsx')
  assert.ok(admin.includes('resolveFeedbackImageUrls'), '管理端未解析截图地址')
  assert.ok(admin.includes('item.entryTitle'), '未展示关联题目标题')
  assert.ok(admin.includes('item.images'), '未展示反馈截图')
  assert.ok(admin.includes('Taro.previewImage'), '截图未支持全屏预览')
  const help = read('src/pages/help/index.tsx')
  assert.ok(help.includes('resolveFeedbackImageUrls'), '用户历史未展示截图')
  assert.ok(help.includes('开发者会在管理台「反馈管理」查看'), '帮助页未说明获知渠道')
  const faq = read('src/mock/help-data.ts')
  assert.ok(faq.includes('微信官方有反馈接收渠道吗'), 'FAQ 未说明微信官方渠道')
  assert.ok(faq.includes('客服消息'), 'FAQ 未说明官方客服消息渠道')
})

test('数据与设计文档沉淀题目反馈契约与获知渠道', () => {
  const data = read('docs/data-model.md')
  assert.ok(data.includes('### 7.4 开发者获知渠道'), '数据模型缺少开发者获知渠道说明')
  assert.ok(data.includes('feedback 集合'), '未写明云端权威集合')
  assert.ok(data.includes('客服消息'), '未说明微信官方渠道')
  for (const field of ['entryId', 'entryTitle', 'images']) {
    assert.ok(data.includes(`| \`${field}\``), `数据模型缺少字段 ${field}`)
  }
  const ui = read('docs/ui-design-spec.md')
  assert.ok(ui.includes('#### 4.1.4.1 题目反馈弹窗'), '设计规范缺少题目反馈弹窗章节')
  assert.ok(ui.includes('最多 3 张'), '设计规范未写明截图上限')
})

test('帮助页包含 FAQ、提交表单、隐私说明与状态同步', () => {
  const help = read('src/pages/help/index.tsx')
  assert.ok(help.includes('HELP_CATEGORIES'), '缺少常见问题数据')
  assert.ok(help.includes('FEEDBACK_CATEGORIES'), '缺少分类选择')
  assert.ok(help.includes('问题描述'), '缺少问题描述字段')
  assert.ok(help.includes('联系方式'), '缺少联系方式字段')
  assert.ok(help.includes('联系方式仅用于处理反馈时联系你，仅管理员可见'), '缺少隐私说明')
  assert.ok(help.includes('submitFeedback'), '提交未调用反馈服务')
  assert.ok(help.includes('validateFeedback'), '提交前未做同口径校验')
  assert.ok(help.includes('getFeedbackFieldErrors'), '未使用字段级校验')
  assert.ok(help.includes('onBlur={() => validateFieldOnBlur'), '字段未做失焦校验')
  assert.ok(help.includes('styles.fieldError'), '缺少字段就地错误展示')
  assert.ok(help.includes('styles.errorSummary'), '缺少表单顶部错误摘要')
  assert.ok(help.includes('disabled={submitting}'), '提交按钮缺少禁用语义')
  assert.ok(help.includes('loading={submitting}'), '提交按钮缺少加载反馈')
  assert.ok(help.includes('refreshFeedback'), '未从云端同步状态')
  assert.ok(help.includes('已提交，当前状态：待处理'), '缺少提交后状态反馈')
  assert.ok(help.includes('反馈历史'), '缺少历史查看')
  assert.ok(help.includes('离线暂存'), '未标识离线兜底记录')
})

test('管理端反馈页提供筛选、状态标记与处理记录', () => {
  const admin = read('src/pages/admin/feedback/index.tsx')
  assert.ok(admin.includes('fetchFeedbackList'), '管理端未拉取反馈列表')
  assert.ok(admin.includes('updateFeedbackStatus'), '管理端未标记处理状态')
  assert.ok(admin.includes('AdminGate'), '管理端反馈页缺少鉴权守卫')
  assert.ok(admin.includes('statusFilter'), '缺少状态筛选')
  assert.ok(admin.includes('categoryFilter'), '缺少分类筛选')
  assert.ok(admin.includes('处理记录'), '缺少处理记录输入')
  const api = read('src/services/admin.api.ts')
  assert.ok(api.includes("callCloud<FeedbackListResult>('getFeedback'"), '管理端接口未封装')
  assert.match(api, /callCloud<\{ id: string; status: FeedbackStatus; note: string \}>\(\s*'updateFeedbackStatus'/s, '状态标记接口未封装')
})

test('帮助页与管理端反馈页注册路由并可从入口进入', () => {
  const config = read('src/app.config.ts')
  assert.ok(config.includes("'pages/help/index'"), '帮助页未注册')
  assert.ok(config.includes("'feedback/index'"), '管理端反馈页未注册')
  const router = read('src/router/index.ts')
  assert.ok(router.includes("'/pages/help/index'"), '缺少帮助页导航')
  assert.ok(router.includes("'/pages/admin/feedback/index'"), '缺少管理端反馈导航')
  const mine = read('src/pages/mine/index.tsx')
  assert.ok(mine.includes('goHelp'), '我的页未接入帮助入口')
  const adminHome = read('src/pages/admin/home/index.tsx')
  assert.ok(adminHome.includes('goAdminFeedback'), '管理台首页未接入反馈管理')
})

test('镜像读写格式一致，提交与进入帮助页都能刷新历史', () => {
  const service = read('src/services/feedback.ts')
  // 写入是数组，读取必须接受数组；只接受对象会让 loadFeedback 恒为空
  assert.ok(service.includes('Taro.setStorageSync(FEEDBACK_STORAGE_KEY, sorted)'), '镜像写入为数组')
  assert.ok(service.includes('Array.isArray(raw)\n      ? (raw as FeedbackItem[])'), '镜像读取未兼容数组格式')
  const help = read('src/pages/help/index.tsx')
  assert.ok(help.includes('void refreshFeedback().then(setHistory)'), '进入帮助页未自动同步云端历史')
})

test('管理端提供待处理角标与静默轮询，开发者可感知新反馈', () => {
  const api = read('src/services/admin.api.ts')
  assert.ok(api.includes('export async function fetchPendingFeedbackCount'), '缺少待处理数量查询')
  assert.ok(api.includes("status: 'pending'") && api.includes('limit: 1'), '角标查询未走轻量过滤')
  const home = read('src/pages/admin/home/index.tsx')
  assert.ok(home.includes('fetchPendingFeedbackCount'), '管理台首页未拉取待处理数量')
  assert.ok(home.includes('useDidShow'), '后台切回未刷新角标')
  assert.ok(home.includes('styles.badge'), '反馈管理入口缺少角标')
  const feedback = read('src/pages/admin/feedback/index.tsx')
  assert.ok(feedback.includes('setInterval(() => void load(true), 30000)'), '反馈页缺少静默轮询')
  assert.ok(feedback.includes('silent = false'), '轮询未与手动刷新区分')
})

test('云函数落库后输出结构化日志并支持群机器人通知', () => {
  const action = read('cloudfunctions/admin/actions/feedback.js')
  assert.ok(action.includes("require('./webhook')"), '未接入群机器人模块')
  assert.ok(action.includes('[FEEDBACK][NEW]'), '缺少可检索的新反馈结构化日志')
  assert.ok(action.includes('openidTail'), '日志未做 openid 脱敏')
  assert.ok(action.includes('webhookActions.notifyWebhook'), '落库后未触发群通知')
  const webhook = read('cloudfunctions/admin/actions/webhook.js')
  assert.ok(webhook.includes('FEEDBACK_WEBHOOK_URL'), '缺少 Webhook 地址配置')
  assert.ok(webhook.includes("msgtype: 'text'") && webhook.includes("msg_type: 'text'"), '未兼容企业微信与飞书')
})

test('收藏/历史/专题索引保留且有明确摘要说明', () => {
  const services = read('src/mock/design-data.ts')
  assert.ok(services.includes('我的收藏'), '缺少收藏入口')
  assert.ok(services.includes('阅读历史'), '缺少历史入口')
  assert.ok(services.includes('专题索引'), '缺少专题索引入口')
  const mine = read('src/pages/mine/index.tsx')
  // 收藏条数用解析后的收藏条目数，与收藏页计数同源，避免两处口径不一致。
  assert.ok(mine.includes('favoriteEntries.length'), '收藏入口未展示条数')
  assert.ok(mine.includes('${historyCount} 条'), '历史入口未展示条数')
  assert.ok(mine.includes('const historyCount = useMemo'), '历史条数未与当前目录对齐')
  assert.ok(mine.includes('按章节/更新'), '专题索引未说明组织方式')
})

test('帮助页底部展示原作者署名并与 NOTICE 声明一致', () => {
  const help = read('src/pages/help/index.tsx')
  assert.ok(help.includes('关于与署名'), '帮助页缺少署名区块')
  assert.ok(help.includes('https://github.com/Lollipop1024/tech-buddy'), '署名缺少项目来源')
  assert.ok(help.includes('Lollipop（@Lollipop1024）'), '署名缺少原作者')
  assert.ok(help.includes('MIT License'), '署名缺少许可说明')
  const style = read('src/pages/help/index.module.scss')
  assert.ok(style.includes('.aboutCard'), '署名区块缺少卡片样式')
  const notice = read('NOTICE')
  assert.ok(notice.includes('https://github.com/Lollipop1024/tech-buddy'), 'NOTICE 缺少来源链接')
  assert.ok(notice.includes('Lollipop（@Lollipop1024）'), 'NOTICE 缺少原作者署名')
  assert.ok(notice.includes('MIT 许可的法定条件'), 'NOTICE 未区分 MIT 法定条件与附加声明')
  const readme = read('README.md')
  assert.ok(readme.includes('[`NOTICE`](NOTICE)'), 'README 未引用署名声明文件')
})
