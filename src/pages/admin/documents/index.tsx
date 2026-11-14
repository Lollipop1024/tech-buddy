import { View, Text, Input } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useCallback, useEffect, useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { Icon, designStyles as ds } from '@/components/design'
import {
  listDocuments,
  setDocumentStatus,
  removeDocument,
  renameDocument
} from '@/services/admin.api'
import type { DocumentMeta, DocumentStatus } from '@/types'
import styles from './index.module.scss'

/**
 * 题库管理页（原「文档管理」）：
 * - 上传对象为题库 bundle（数据集），此处查看已上传题库；
 * - 支持重命名（展示名）与添加备注（纯元数据），保存后本地即时回显；
 * - 发布门禁：仅「已发布」的题库才会被小程序题库查询使用；
 * - 下架：必须先「取消发布」（回到草稿），下架为删除且不可恢复，需二次确认；
 * - 点击卡片头部进入题目详情（只读预览）。
 */

/** 状态展示：仅 published 为「已发布」，其余历史值（uploaded/parsed/archived）统一视为「未发布」 */
function statusText(status: DocumentStatus): string {
  return status === 'published' ? '已发布' : '未发布'
}

/** 上传时间格式化：兼容秒 / 毫秒时间戳，输出 YYYY-MM-DD HH:mm */
function formatTime(ts: number): string {
  if (!ts) return ''
  const ms = ts < 1e12 ? ts * 1000 : ts
  const date = new Date(ms)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`
}

export default function AdminDocumentsPage() {
  return (
    <AdminGate>
      <AdminDocumentsContent />
    </AdminGate>
  )
}

function AdminDocumentsContent() {
  const [docs, setDocs] = useState<DocumentMeta[]>([])
  const [loading, setLoading] = useState(true)
  /** 编辑弹层：mode 区分重命名 / 备注 */
  const [editing, setEditing] = useState<{ doc: DocumentMeta; mode: 'rename' | 'note' } | null>(
    null
  )
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)

  const refresh = useCallback(() => {
    listDocuments()
      .then(setDocs)
      .catch(() => setDocs([]))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  /** 发布 / 取消发布：发布后题库查询才可使用；取消发布回退为草稿（未发布） */
  const onTogglePublish = async (doc: DocumentMeta) => {
    const next: DocumentStatus = doc.status === 'published' ? 'uploaded' : 'published'
    await setDocumentStatus(doc.docId, next)
    Taro.showToast({ title: next === 'published' ? '已发布' : '已取消发布', icon: 'none' })
    refresh()
  }

  /** 打开编辑弹层，并用当前值预填 */
  const openEdit = (doc: DocumentMeta, mode: 'rename' | 'note') => {
    setEditing({ doc, mode })
    setDraft(mode === 'rename' ? doc.displayName : doc.note ?? '')
  }

  const closeEdit = () => {
    if (saving) return
    setEditing(null)
    setDraft('')
  }

  /** 保存重命名 / 备注：写云端后用返回值式乐观更新，避免依赖列表刷新导致「不显示」 */
  const saveEdit = async () => {
    if (!editing || saving) return
    const { doc, mode } = editing
    const value = draft.trim()
    const displayName = mode === 'rename' ? value || doc.displayName : doc.displayName
    const note = mode === 'note' ? value : doc.note ?? ''

    setSaving(true)
    try {
      await renameDocument(doc.docId, displayName, doc.category, note)
      setDocs((prev) =>
        prev.map((x) => (x.docId === doc.docId ? { ...x, displayName, note } : x))
      )
      setEditing(null)
      setDraft('')
      Taro.showToast({ title: '已保存', icon: 'none' })
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[documents] 保存题库元数据失败', err)
      Taro.showToast({ title: '保存失败，请稍后重试', icon: 'none' })
    } finally {
      setSaving(false)
    }
  }

  /** 下架：必须先取消发布（未发布状态）方可下架；下架为删除且不可恢复，需二次确认 */
  const onTakeDown = async (doc: DocumentMeta) => {
    if (doc.status === 'published') {
      Taro.showToast({ title: '请先取消发布再下架', icon: 'none' })
      return
    }
    const r = await Taro.showModal({
      title: '确认下架',
      content: `下架后「${doc.displayName}」将从题库管理中移除且不可恢复，确认下架？`,
      confirmText: '下架',
      confirmColor: '#e5484d'
    })
    if (!r.confirm) return
    await removeDocument(doc.docId)
    setDocs((prev) => prev.filter((x) => x.docId !== doc.docId))
    Taro.showToast({ title: '已下架', icon: 'none' })
  }

  /** 进入题目详情（只读预览）：备注随参数带入，用于展示列表中被截断的完整备注 */
  const goDetail = (doc: DocumentMeta) => {
    Taro.navigateTo({
      url: `/pages/admin/questions/index?docId=${encodeURIComponent(
        doc.docId
      )}&name=${encodeURIComponent(doc.displayName)}&note=${encodeURIComponent(doc.note ?? '')}`
    })
  }

  return (
    <View className={`${ds.page} ${styles.adminDocs}`}>
      <View className={styles.header}>
        <View className={ds.section}>
          <Text className={ds.sectionTitle}>题库管理</Text>
          {docs.length > 0 && (
            <View className={styles.countChip}>
              <Text className={styles.countText}>{docs.length} 个题库</Text>
            </View>
          )}
        </View>
        <Text className={styles.headerSub}>
          {docs.length > 0
            ? '发布后用户可见，未发布仅在管理台显示'
            : '上传题库 bundle 后可在此发布给用户'}
        </Text>
      </View>

      {loading && (
        <View className={styles.list}>
          {[0, 1].map((i) => (
            <View key={i} className={styles.skeleton}>
              <View className={styles.skeletonHead}>
                <View className={styles.skeletonTile} />
                <View className={styles.skeletonLines}>
                  <View className={styles.skeletonLineWide} />
                  <View className={styles.skeletonLineNarrow} />
                </View>
              </View>
              <View className={styles.skeletonBtnRow}>
                <View className={styles.skeletonBtn} />
                <View className={styles.skeletonBtn} />
                <View className={styles.skeletonBtnWide} />
              </View>
            </View>
          ))}
        </View>
      )}

      {!loading && docs.length === 0 && (
        <View className={styles.empty}>
          <View className={styles.emptyVisual}>
            <View className={styles.emptyHalo} />
            <View className={styles.emptyTile}>
              <Icon name='filequestion.svg' className={styles.emptyIcon} />
            </View>
            <View className={styles.emptyDot} />
            <View className={styles.emptyDotSm} />
          </View>
          <Text className={styles.emptyTitle}>还没有题库</Text>
          <Text className={styles.emptyText}>
            上传题库 bundle 后，就能在这里查看、重命名、加备注，并一键发布给用户使用。
          </Text>
          <View
            className={styles.emptyBtn}
            onClick={() => Taro.navigateTo({ url: '/pages/admin/upload/index' })}
          >
            <Text className={styles.emptyBtnText}>去上传题库</Text>
          </View>
          <View className={styles.steps}>
            <View className={styles.step}>
              <Text className={styles.stepNo}>1</Text>
              <Text className={styles.stepText}>在 admin-tool 导出 bundle JSON</Text>
            </View>
            <View className={styles.step}>
              <Text className={styles.stepNo}>2</Text>
              <Text className={styles.stepText}>在「上传题库」选择文件并导入</Text>
            </View>
            <View className={styles.step}>
              <Text className={styles.stepNo}>3</Text>
              <Text className={styles.stepText}>回到这里点「发布」后对用户生效</Text>
            </View>
          </View>
        </View>
      )}

      {!loading && docs.length > 0 && (
        <View className={styles.list}>
          {docs.map((d) => {
            const published = d.status === 'published'
            return (
              <View key={d.docId} className={styles.doc}>
                <View className={styles.docHead} onClick={() => goDetail(d)}>
                  <View className={ds.iconTile}>
                    <Icon name='filequestion.svg' className={ds.icon} />
                  </View>
                  <View className={styles.docMain}>
                    <Text className={styles.docName}>{d.displayName}</Text>
                    <View className={styles.metaRow}>
                      <View className={styles.qtyTag}>
                        <Text className={styles.qtyText}>{d.questionCount} 题</Text>
                      </View>
                      {d.createdAt ? (
                        <>
                          <Text className={styles.metaDot}>·</Text>
                          <Text className={styles.meta}>{formatTime(d.createdAt)}</Text>
                        </>
                      ) : null}
                      {d.category ? (
                        <>
                          <Text className={styles.metaDot}>·</Text>
                          <Text className={styles.meta}>{d.category}</Text>
                        </>
                      ) : null}
                    </View>
                  </View>
                  <View className={`${styles.badge} ${published ? styles.badgeOn : styles.badgeOff}`}>
                    <View
                      className={`${styles.badgeDot} ${published ? styles.badgeDotOn : ''}`}
                    />
                    <Text className={`${styles.badgeText} ${published ? styles.badgeTextOn : ''}`}>
                      {statusText(d.status)}
                    </Text>
                  </View>
                  <Icon name='chevronright.svg' className={styles.chevron} />
                </View>

                {d.note ? (
                  <View
                    className={styles.noteRow}
                    hoverClass={styles.noteHover}
                    onClick={() => openEdit(d, 'note')}
                  >
                    <View className={styles.noteAccent} />
                    <Text className={styles.noteLabel}>备注</Text>
                    <Text className={styles.noteText}>{d.note}</Text>
                    <Icon name='pencilline.svg' className={styles.noteEditIcon} />
                  </View>
                ) : null}

                <View className={styles.divider} />

                <View className={styles.actions}>
                  <View className={styles.actionsLeft}>
                    <View
                      className={`${styles.btn} ${styles.btnGhost}`}
                      onClick={() => openEdit(d, 'rename')}
                    >
                      <Text className={styles.btnGhostText}>重命名</Text>
                    </View>
                  </View>
                  <View className={styles.actionsRight}>
                    {published ? (
                      <View
                        className={`${styles.btn} ${styles.btnSoft}`}
                        onClick={() => onTogglePublish(d)}
                      >
                        <Text className={styles.btnSoftText}>取消发布</Text>
                      </View>
                    ) : (
                      <>
                        <View
                          className={`${styles.btn} ${styles.btnDanger}`}
                          onClick={() => onTakeDown(d)}
                        >
                          <Text className={styles.btnDangerText}>下架</Text>
                        </View>
                        <View
                          className={`${styles.btn} ${styles.btnPrimary}`}
                          onClick={() => onTogglePublish(d)}
                        >
                          <Text className={styles.btnPrimaryText}>发布</Text>
                        </View>
                      </>
                    )}
                  </View>
                </View>
              </View>
            )
          })}
        </View>
      )}

      {editing && (
        <View className={styles.mask}>
          <View className={styles.backdrop} onClick={closeEdit} />
          <View className={styles.sheet}>
            <Text className={styles.sheetTitle}>
              {editing.mode === 'rename' ? '重命名题库' : '添加备注'}
            </Text>
            <Text className={styles.sheetDesc}>
              {editing.mode === 'rename'
                ? '仅修改管理台展示名称，不影响题库内容。'
                : '备注仅用于区分题库，不参与用户端检索与展示。'}
            </Text>
            <Input
              className={styles.input}
              value={draft}
              focus
              maxlength={editing.mode === 'rename' ? 40 : 80}
              placeholder={editing.mode === 'rename' ? '请输入题库名称' : '例如：9 月面试前端题合集'}
              onInput={(e) => setDraft(e.detail.value)}
            />
            <View className={styles.sheetActions}>
              <View className={`${styles.sheetBtn} ${styles.sheetCancel}`} onClick={closeEdit}>
                <Text className={styles.sheetCancelText}>取消</Text>
              </View>
              <View
                className={`${styles.sheetBtn} ${styles.sheetSave} ${
                  saving ? styles.sheetBtnDisabled : ''
                }`}
                onClick={() => {
                  if (!saving) void saveEdit()
                }}
              >
                <Text className={styles.sheetSaveText}>{saving ? '保存中…' : '保存'}</Text>
              </View>
            </View>
          </View>
        </View>
      )}
    </View>
  )
}
