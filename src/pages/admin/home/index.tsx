import { Text, Textarea, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { useAdminCatalogDraft } from '@/hooks/useAdminCatalogDraft'
import { goAdminCategories, goAdminEntries, goAdminFeedback, goHome } from '@/router'
import { clearCatalog, publishCatalog, publishDirection } from '@/services/admin.api'
import { normalizeCatalog } from '@/services/knowledge'
import { invalidateCatalogCache } from '@/hooks/useKnowledge'
import type { DirectionId, KnowledgeCatalog } from '@/types/knowledge'
import styles from '../admin.module.scss'

/**
 * 从导入包的条目中推断主方向。
 * 控制台按方向分别导出数据包，单个包只覆盖一个方向；
 * 四方向齐全的整包则走整包发布。
 * @param entries - 归一化后的条目列表
 * @returns 该包涉及的方向；为空表示无法判定
 */
function detectDirections(entries: { directionId?: DirectionId }[]): DirectionId[] {
  const found = new Set<DirectionId>()
  for (const entry of entries) {
    if (entry.directionId) found.add(entry.directionId)
  }
  return [...found]
}

/**
 * 读取并归一化一个数据集文件。
 * 兼容控制台整包文件（含 catalog 字段）与纯目录 JSON。
 * @param filePath - 文件在小程序沙箱中的临时路径
 * @returns 归一化后的目录
 * @throws 文件读取或 JSON 解析失败时抛出 Error
 */
async function readCatalogFile(filePath: string): Promise<KnowledgeCatalog> {
  const text = await new Promise<string>((resolve, reject) => {
    Taro.getFileSystemManager().readFile({
      filePath,
      encoding: 'utf8',
      success: (result) => {
        if (typeof result.data === 'string') resolve(result.data)
        else reject(new Error('文件内容不是文本'))
      },
      fail: () => reject(new Error('读取文件失败'))
    })
  })
  const parsed: unknown = JSON.parse(text)
  const raw = parsed && typeof parsed === 'object' && 'catalog' in parsed
    ? (parsed as { catalog: unknown }).catalog
    : parsed
  return normalizeCatalog(raw)
}

/** 单个数据集文件的解析结果 */
interface ImportedFile {
  /** 文件名，用于展示与定位问题 */
  name: string
  /** 归一化后的目录 */
  catalog: KnowledgeCatalog
  /** 该文件涉及的方向 */
  directions: DirectionId[]
}

/** 管理台首页：内容概览 + 整包 JSON 导入/导出 + 发布 */
function AdminHomeContent() {
  const { draft, setDraft, save, saving, message, setMessage, info, refresh } = useAdminCatalogDraft()
  const [jsonText, setJsonText] = useState('')
  const [importing, setImporting] = useState(false)

  /** 粘贴 JSON 后整包校验；失败给出中文原因，不覆盖当前草稿 */
  const handleImport = () => {
    try {
      const parsed: unknown = JSON.parse(jsonText)
      setDraft(normalizeCatalog(parsed))
      Taro.showToast({ title: '导入成功，请检查后发布', icon: 'none' })
    } catch (error) {
      Taro.showToast({ title: error instanceof Error ? error.message : 'JSON 解析失败', icon: 'none' })
    }
  }

  /** 导出当前草稿，便于备份或离线编辑 */
  const handleExport = () => {
    if (!draft) return
    void Taro.setClipboardData({ data: JSON.stringify(draft, null, 2) })
      .then(() => Taro.showToast({ title: '目录 JSON 已复制', icon: 'none' }))
      .catch(() => Taro.showToast({ title: '复制失败', icon: 'none' }))
  }

  /**
   * 解析并发布一批数据集文件。
   *
   * 每个文件独立解析，单个文件损坏不影响其它文件；同一方向出现多个文件时后选者
   * 覆盖先选者（与逐个导入的语义一致）；单方向文件走 replaceDirection，只替换该
   * 方向（其余方向线上内容保持不变）；四方向齐全的整包走 replaceCatalog。
   * @param files - 待导入的文件（path 与 name 来自 chooseMessageFile）
   * @returns 成功发布的内容数（方向数 + 整包数）；全部失败时为 0
   */
  const importFiles = async (files: { path: string; name?: string }[]): Promise<number> => {
    setMessage(`正在解析 ${files.length} 个文件…`)
    const imported: ImportedFile[] = []
    const failures: string[] = []
    for (const file of files) {
      try {
        const catalog = await readCatalogFile(file.path)
        imported.push({
          name: file.name ?? '未命名文件',
          catalog,
          directions: detectDirections(catalog.entries)
        })
      } catch (error) {
        failures.push(`${file.name ?? '未命名文件'}：${error instanceof Error ? error.message : '解析失败'}`)
      }
    }

    if (!imported.length) {
      setMessage(`全部文件导入失败：${failures[0] ?? '未知原因'}`)
      return 0
    }

    // 同一方向以最后一个文件为准：先移除该方向旧内容，再写入新内容。
    const latestByDirection = new Map<DirectionId, ImportedFile>()
    const wholePackages: ImportedFile[] = []
    for (const item of imported) {
      if (item.directions.length === 1) {
        latestByDirection.set(item.directions[0], item)
      } else {
        wholePackages.push(item)
      }
    }

    const details: string[] = []
    let total = 0
    for (const [directionId, item] of latestByDirection) {
      try {
        const result = await publishDirection(item.catalog, directionId)
        total = result.totalEntries
        details.push(`${directionId} ${result.entries} 条`)
      } catch (error) {
        failures.push(`${item.name}：${error instanceof Error ? error.message : '发布失败'}`)
      }
    }
    for (const item of wholePackages) {
      try {
        const result = await publishCatalog(item.catalog)
        total = result.entries
        details.push(`整包 ${result.entries} 条`)
      } catch (error) {
        failures.push(`${item.name}：${error instanceof Error ? error.message : '发布失败'}`)
      }
    }

    const okText = details.length ? `已发布 ${details.join('、')}` : '没有可发布的文件'
    const failText = failures.length ? `；${failures.length} 个失败：${failures[0]}` : ''
    setMessage(`${okText}（云端共 ${total} 条）${failText}`)
    return details.length
  }

  /**
   * 批量导入数据集文件。
   *
   * 真机支持一次选择多个文件（count 上限 100）；开发者工具模拟器弹出的系统文件
   * 对话框为单选，因此导入单个文件后会主动询问是否继续导入下一个，免去反复点按钮。
   */
  const handleImportDatasetFiles = () => {
    Taro.chooseMessageFile({
      count: 100,
      type: 'file',
      extension: ['json'],
      success: (chooseResult) => {
        const files = chooseResult.tempFiles ?? []
        if (!files.length) return
        void (async () => {
          setImporting(true)
          const okCount = await importFiles(files)
          setImporting(false)
          if (okCount === 0) return
          // 发布后清除用户端目录缓存：否则小程序进程内其它页面仍用旧目录，
          // 表现为「云端已更新但首页/专题页还是旧数据」，必须重启才生效。
          invalidateCatalogCache()
          // 刷新管理草稿，让统计与列表立即反映线上内容。
          refresh()
          // 模拟器的文件对话框只能单选：导入成功后询问是否继续，形成连续导入。
          // 真机一次多选（files.length > 1）时不打扰，导入完即结束。
          if (files.length === 1) {
            try {
              const modal = await Taro.showModal({
                title: '导入成功',
                content: '是否继续导入下一个数据包？',
                confirmText: '继续导入',
                cancelText: '完成'
              })
              if (modal.confirm) handleImportDatasetFiles()
            } catch {
              // showModal 异常不阻断导入流程
            }
          }
        })()
      },
      fail: () => setMessage('未选择文件')
    })
  }

  /**
   * 一键清空云端全部数据集。
   *
   * 破坏性操作：删除骨架与四个方向正文分片，清空后小程序回退展示本地种子。
   * 二次确认后才执行；文案明确说明影响，避免误触。
   */
  const handleClearCatalog = () => {
    void Taro.showModal({
      title: '清空云端数据集',
      content: '将删除全部专题、知识点与四个方向的正文，且不可恢复。清空后小程序临时展示本地示例内容，需重新导入数据包。确定清空？',
      confirmText: '全部清空',
      confirmColor: '#ef4444',
      cancelText: '取消'
    })
      .then((modal) => {
        if (!modal.confirm) return
        setImporting(true)
        return clearCatalog()
          .then((result) => {
            const dirs = result.removed.directions
            setMessage(`云端数据已清空${dirs.length ? `（含 ${dirs.length} 个方向分片）` : ''}，当前展示本地示例目录`)
            // 清空后同步清除用户端缓存，避免其它页面继续显示清空前的目录
            invalidateCatalogCache()
            refresh()
          })
          .catch((error: unknown) => {
            setMessage(error instanceof Error ? error.message : '清空失败，请重试')
          })
          .finally(() => setImporting(false))
      })
      .catch(() => {
        // showModal 异常不阻断流程
      })
  }

  return (
    <View className={styles.page}>
      <Text className={styles.title}>内容管理台</Text>
      <Text className={styles.subtitle}>整包维护专题与知识点；保存前会做字段校验</Text>

      <View className={styles.stats}>
        <View className={styles.stat}>
          <Text className={styles.statValue}>{draft?.categories.length ?? 0}</Text>
          <Text className={styles.statLabel}>专题</Text>
        </View>
        <View className={styles.stat}>
          <Text className={styles.statValue}>{draft?.entries.length ?? 0}</Text>
          <Text className={styles.statLabel}>知识点</Text>
        </View>
        <View className={styles.stat}>
          <Text className={styles.statValue}>{info.source === 'cloud' ? '云端' : '本地'}</Text>
          <Text className={styles.statLabel}>当前来源</Text>
        </View>
      </View>

      {message ? <Text className={styles.message}>{message}</Text> : null}

      <View className={styles.actions}>
        <View className={styles.button} onClick={goAdminCategories}>维护专题</View>
        <View className={styles.button} onClick={goAdminEntries}>编辑条目</View>
        <View className={styles.button} onClick={goAdminFeedback}>反馈管理</View>
        <View className={styles.button} onClick={handleExport}>导出 JSON</View>
        <View
          className={styles.button}
          onClick={() => {
            if (!importing) handleImportDatasetFiles()
          }}
        >
          {importing ? '导入中…' : '批量导入数据包'}
        </View>
        <View className={`${styles.button} ${styles.primary}`} onClick={() => void save()}>
          {saving ? '发布中…' : '保存并发布'}
        </View>
        <View
          className={`${styles.button} ${styles.danger}`}
          onClick={() => {
            if (!importing && !saving) handleClearCatalog()
          }}
        >
          一键清空
        </View>
      </View>

      <View className={styles.section}>
        <Text className={styles.sectionTitle}>整包导入</Text>
        <Text className={styles.hint}>粘贴目录 JSON 后载入草稿；批量导入支持多选（模拟器单选，导完可继续导入下一个）</Text>
        <Textarea
          className={styles.textarea}
          placeholder='粘贴 knowledge-catalog.json 的完整内容'
          value={jsonText}
          onInput={(event) => setJsonText(event.detail.value)}
        />
        <View className={styles.button} onClick={handleImport}>校验并载入草稿</View>
      </View>

      <Text className={styles.back} onClick={goHome}>返回首页</Text>
    </View>
  )
}

/** 管理台首页入口：统一经 AdminGate 鉴权 */
export default function AdminHome() {
  return <AdminGate><AdminHomeContent /></AdminGate>
}
