import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { Icon, designStyles as ds } from '@/components/design'
import { importBundle } from '@/services/admin.api'
import styles from './index.module.scss'

/**
 * 管理台「上传题库」页：选择 admin-tool 导出的 bundle JSON，整包覆盖题库。
 * 上传后为草稿（uploaded），需在「题库管理」发布后才对用户生效。
 *
 * 错误处理原则：页面只给「可理解的结论 + 排查建议」，原始信息（CloudError.message / stage /
 * errMsg / stack）一律 console 输出，便于在开发者工具 Console 或云开发控制台日志中定位。
 */

/** 页面展示用的结构化错误 */
interface ImportErrorView {
  /** 友好标题（结论） */
  title: string
  /** 具体原因（可含原始信息） */
  detail: string
  /** 排查建议 */
  hint?: string
}

/**
 * 把底层异常翻译成用户可读的错误视图，并把原始信息打到控制台。
 * @param err - 捕获到的异常（CloudError / Taro 调用错误 / 其他）
 * @param docId - 本次 bundle 的 docId，用于定位问题
 * @returns 供页面渲染的结构化错误
 */
function describeImportError(err: unknown, docId?: string): ImportErrorView {
  const e = err as {
    name?: string
    message?: string
    stage?: string
    errMsg?: string
    code?: number
    stack?: string
  }
  // eslint-disable-next-line no-console
  console.error('[upload] importBundle failed', {
    name: e?.name,
    message: e?.message,
    errMsg: e?.errMsg,
    code: e?.code,
    stage: e?.stage,
    docId,
    stack: e?.stack
  })

  const msg = e?.message || e?.errMsg || ''

  if (e?.name === 'CloudError') {
    // 云函数鉴权失败时返回 { success:false }（无 message），callCloud 会兜底成该文案
    if (!msg || msg === 'cloud action rejected') {
      return {
        title: '没有上传权限',
        detail: '云端拒绝了本次写入：当前微信身份未识别为管理员。',
        hint: '到「云开发 → 云函数 admin → 函数配置」，设置 ADMIN_DEV_BYPASS=1（开发期）或 ADMIN_OPENID=<你的 openid>（生产期），改完需重新部署。'
      }
    }
    if (msg === 'invalid bundle') {
      return {
        title: '题库数据结构不合法',
        detail: '文件缺少 sourceHash / quiz，或题目缺少 options、answerKeys，或仍包含未生成的占位题。',
        hint: '请在 admin-tool 先完成「生成练习题」再导出 bundle；占位题（method=placeholder）不允许落库。'
      }
    }
    if (msg === 'invalid docId') {
      return {
        title: 'docId 不合法',
        detail: `bundle.docId 未通过字符集校验${docId ? `（收到：${docId}）` : ''}。`,
        hint: '请用 admin-tool 重新导出；docId 建议使用英文字母 / 数字 / 短横线。'
      }
    }
    if (msg === 'action failed') {
      return {
        title: '云端处理异常',
        detail: '云函数执行过程中抛出错误，本次写入未完成。',
        hint: '到「云开发 → 云函数 admin → 日志」按时间查看 [admin] action failed 的堆栈信息。'
      }
    }
    return {
      title: '导入失败',
      detail: msg,
      hint: '可到云开发控制台 admin 函数日志中查看详细原因。'
    }
  }

  if (/callFunction:fail|FUNCTION_NOT_FOUND|not\s*found|env/i.test(msg)) {
    return {
      title: '云函数调用失败',
      detail: msg || '未能连接到 admin 云函数。',
      hint: '确认 admin 已部署到 tech-buddy 微信云环境，且 src/config/cloud.ts 的 CLOUD_ENV_ID 与之一致。'
    }
  }

  return {
    title: '导入失败',
    detail: msg || '发生未知错误，请查看控制台日志。',
    hint: '打开微信开发者工具的 Console 面板，查看 [upload] 前缀的详细日志。'
  }
}

export default function AdminUploadPage() {
  return (
    <AdminGate>
      <AdminUploadForm />
    </AdminGate>
  )
}

function AdminUploadForm() {
  const [filePath, setFilePath] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    docId: string
    added: number
    removed: number
    failed: number
  } | null>(null)
  const [error, setError] = useState<ImportErrorView | null>(null)

  /** 仅展示文件名，避免临时路径过长撑破布局 */
  const fileName = filePath ? filePath.split('/').pop() || filePath : ''

  /** 从微信会话选择 JSON 文件（需用户手势触发） */
  const choose = async () => {
    try {
      const res = await Taro.chooseMessageFile({ count: 1, type: 'file', extension: ['json'] })
      setFilePath(res.tempFiles[0].path)
      setResult(null)
      setError(null)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[upload] chooseMessageFile cancelled or failed', err)
      Taro.showToast({ title: '未选择文件', icon: 'none' })
    }
  }

  /** 读取文件 → 解析 JSON → 整包导入云端 */
  const submit = async () => {
    if (!filePath) {
      Taro.showToast({ title: '请先选择 bundle JSON', icon: 'none' })
      return
    }
    setBusy(true)
    setError(null)
    setResult(null)

    // ① 读取 + 解析：与云端错误分开处理，便于定位「文件问题」还是「服务问题」
    let bundle: unknown
    try {
      const content = Taro.getFileSystemManager().readFileSync(filePath, 'utf8') as string
      bundle = JSON.parse(content)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[upload] 文件读取或 JSON 解析失败', { fileName, path: filePath, err })
      setError({
        title: '文件无法解析',
        detail: '读取失败，或文件内容不是合法 JSON。',
        hint: '请确认选择的是 admin-tool 导出的 .json 文件（可先用文本编辑器打开检查是否以 { 开头）。'
      })
      setBusy(false)
      return
    }

    // ② 云端导入
    const meta = (bundle && typeof bundle === 'object' ? bundle : {}) as { docId?: string }
    // eslint-disable-next-line no-console
    console.log('[upload] 开始导入', {
      docId: meta.docId,
      fileName,
      quizCount: Array.isArray((bundle as { quiz?: unknown[] })?.quiz)
        ? (bundle as { quiz: unknown[] }).quiz.length
        : 0
    })

    try {
      const res = await importBundle(bundle)
      setResult({
        docId: res.docId || meta.docId || '',
        added: res.added,
        removed: res.removed,
        failed: res.failed
      })
      // eslint-disable-next-line no-console
      console.log('[upload] 导入成功', res)
      Taro.showToast({ title: '导入成功', icon: 'success' })
    } catch (err) {
      setError(describeImportError(err, meta.docId))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className={`${ds.page} ${styles.adminUpload}`}>
      <View className={ds.section}>
        <Text className={ds.sectionTitle}>导入题库 Bundle</Text>
      </View>
      <Text className={styles.subtitle}>上传后为草稿，需在「题库管理」发布后才会对用户生效</Text>

      <View className={styles.card}>
        <View className={styles.picker} onClick={choose}>
          <View className={styles.pickerIconTile}>
            <Icon name='upload.svg' className={styles.pickerIcon} />
          </View>
          <Text className={styles.pickerTitle}>选择 bundle JSON 文件</Text>
          <Text className={styles.pickerHint}>支持 admin-tool 导出的 .json 数据集</Text>
        </View>

        <View className={styles.fileRow}>
          <Icon name='filequestion.svg' className={styles.fileIcon} />
          <Text className={`${styles.fileName} ${fileName ? '' : styles.fileNameEmpty}`}>
            {fileName || '未选择文件'}
          </Text>
        </View>

        <Text className={styles.hint}>
          由 admin-tool「下载 bundle JSON」后，从微信会话发送给管理员，再在此上传即可整包覆盖题库。
        </Text>

        <View
          className={`${styles.btn} ${busy ? styles.btnDisabled : ''}`}
          onClick={() => {
            if (!busy) void submit()
          }}
        >
          <Text className={styles.btnText}>{busy ? '上传中…' : '导入题库'}</Text>
        </View>

        {error && (
          <View className={styles.errorCard}>
            <View className={styles.errorHead}>
              <Icon name='circlealert.svg' className={styles.errorIcon} />
              <Text className={styles.errorTitle}>{error.title}</Text>
            </View>
            <Text className={styles.errorDetail}>{error.detail}</Text>
            {error.hint ? <Text className={styles.errorHint}>{error.hint}</Text> : null}
            <View className={styles.errorActions}>
              <View className={styles.errorBtn} onClick={choose}>
                <Text className={styles.errorBtnText}>重新选择文件</Text>
              </View>
            </View>
          </View>
        )}

        {result && (
          <View className={styles.result}>
            <View className={styles.resultHead}>
              <Icon name='listchecks.svg' className={styles.resultIcon} />
              <Text className={styles.resultTitle}>上传成功</Text>
            </View>
            <View className={styles.resultRows}>
              <View className={styles.resultRow}>
                <Text className={styles.resultLabel}>题库 ID</Text>
                <Text className={styles.resultValue}>{result.docId}</Text>
              </View>
              <View className={styles.resultRow}>
                <Text className={styles.resultLabel}>新增题目</Text>
                <Text className={styles.resultValue}>{result.added}</Text>
              </View>
              <View className={styles.resultRow}>
                <Text className={styles.resultLabel}>移除题目</Text>
                <Text className={styles.resultValue}>{result.removed}</Text>
              </View>
              {result.failed > 0 && (
                <View className={styles.resultRow}>
                  <Text className={styles.resultLabel}>写入失败</Text>
                  <Text className={`${styles.resultValue} ${styles.resultValueWarn}`}>
                    {result.failed}
                  </Text>
                </View>
              )}
            </View>
            <Text className={styles.resultHint}>已上传为草稿，请在「题库管理」发布后生效。</Text>
            <View
              className={styles.ghostBtn}
              onClick={() => Taro.navigateTo({ url: '/pages/admin/documents/index' })}
            >
              <Text className={styles.ghostBtnText}>去题库管理发布</Text>
            </View>
          </View>
        )}
      </View>
    </View>
  )
}
