/**
 * 管理端整包草稿：所有编辑页基于同一份目录副本工作，保存时按方向校验发布。
 * 草稿只在页面生命周期内存在，不写入本地存储；发布成功后强制刷新目录缓存。
 */
import { useCallback, useEffect, useState } from 'react'
import { publishCatalog, publishDirection } from '@/services/admin.api'
import { loadDirectionAnswers, normalizeCatalog } from '@/services/knowledge'
import { invalidateCatalogCache, useCatalog } from './useKnowledge'
import type { DirectionAnswers, DirectionId, KnowledgeCatalog } from '@/types/knowledge'

/** 深拷贝目录，避免直接修改 useCatalog 缓存中的对象 */
function cloneCatalog(catalog: KnowledgeCatalog): KnowledgeCatalog {
  return JSON.parse(JSON.stringify(catalog)) as KnowledgeCatalog
}

/**
 * 把方向正文填回目录条目。
 * 管理台需要看到并编辑完整正文，发布时才能带上原文。
 * @param catalog - 目录骨架
 * @param answersByDirection - 各方向正文映射
 * @returns 填充正文的目录
 */
function fillAnswers(
  catalog: KnowledgeCatalog,
  answersByDirection: Map<DirectionId, DirectionAnswers>
): KnowledgeCatalog {
  const entries = catalog.entries.map((entry) => {
    const directionId = entry.directionId
    if (!directionId) return entry
    const payload = answersByDirection.get(directionId)?.[entry.id]
    if (!payload) return entry
    return {
      ...entry,
      answer: payload.answer,
      diagrams: payload.diagrams ?? entry.diagrams,
      highlightedBlocks: payload.highlightedBlocks ?? entry.highlightedBlocks
    }
  })
  return { ...catalog, entries }
}

/**
 * 推断草稿涉及的方向。
 * 草稿来自云端骨架时条目没有正文，方向仍由 directionId 给出；
 * 旧版整包或本地种子则同样按 directionId 推断。
 * @param catalog - 草稿目录
 * @returns 涉及的方向 ID 列表
 */
function detectDirections(catalog: KnowledgeCatalog): DirectionId[] {
  const found = new Set<DirectionId>()
  for (const entry of catalog.entries) {
    if (entry.directionId) found.add(entry.directionId)
  }
  return [...found]
}

/** 管理端草稿读写与发布 */
export function useAdminCatalogDraft() {
  const { catalog, info, refresh } = useCatalog()
  const [draft, setDraft] = useState<KnowledgeCatalog | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!catalog) {
      setDraft(null)
      return
    }
    let active = true
    // 云端骨架不含正文，管理台需要完整原文才能编辑与发布，因此逐方向拉取正文。
    const directions = detectDirections(catalog)
    const withoutAnswer = catalog.entries.some((entry) => !entry.answer)
    if (!withoutAnswer || !directions.length) {
      setDraft(cloneCatalog(catalog))
      return () => {
        active = false
      }
    }
    void Promise.all(
      directions.map((directionId) =>
        loadDirectionAnswers(directionId)
          .then((answers) => [directionId, answers] as const)
          .catch(() => [directionId, {}] as const)
      )
    ).then((pairs) => {
      if (!active) return
      const answersByDirection = new Map(pairs)
      setDraft(cloneCatalog(fillAnswers(catalog, answersByDirection)))
    })
    return () => {
      active = false
    }
  }, [catalog])

  /** 局部更新草稿；传入函数为纯函数 */
  const updateDraft = useCallback((updater: (current: KnowledgeCatalog) => KnowledgeCatalog) => {
    setDraft((current) => (current ? updater(current) : current))
  }, [])

  /**
   * 校验并发布草稿。
   *
   * 发布策略：逐方向发布（`replaceDirection`），每个方向只覆盖自己的内容，
   * 其它方向的线上数据保持不变；无法判定方向时才退回整包 `replaceCatalog`。
   * 可传入刚计算出的目录，避免 setState 异步导致发布旧草稿。
   */
  const save = useCallback(async (override?: KnowledgeCatalog): Promise<boolean> => {
    const target = override ?? draft
    if (!target) return false
    setSaving(true)
    setMessage('')
    try {
      const validated = normalizeCatalog(target)
      const directions = detectDirections(validated)
      if (!directions.length) {
        const result = await publishCatalog(validated)
        setMessage(`已发布：${result.categories} 个专题 / ${result.entries} 个知识点`)
      } else {
        let total = 0
        for (const directionId of directions) {
          const result = await publishDirection(validated, directionId)
          total = result.totalEntries
        }
        setMessage(`已发布 ${directions.length} 个方向 / ${validated.entries.length} 个知识点（云端共 ${total} 个）`)
      }
      // 发布后清除用户端目录缓存，避免其它页面继续显示旧数据
      invalidateCatalogCache()
      refresh()
      return true
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '发布失败，请检查目录内容')
      return false
    } finally {
      setSaving(false)
    }
  }, [draft, refresh])

  return { draft, setDraft, updateDraft, save, saving, message, setMessage, info, refresh }
}
