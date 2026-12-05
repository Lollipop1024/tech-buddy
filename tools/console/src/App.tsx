import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MiniProgramPreview from './MiniProgramPreview'
import './styles.css'

interface Direction {
  id: string
  name: string
  summary?: string
  entryCount?: number
  matchKeywords?: string[]
}

interface SourceFile {
  name: string
  size: number
  directionId: string
  profile: string
  role: string
}

interface ConsoleConfig {
  title: string
  subtitle: string
  sourcesFile: string
  sourceDir: string
  previewLimit: number
  refreshIntervalMs: number
  jobHistoryLimit: number
  jobLogLines: number
}

interface PreviewItem {
  id: string
  directionId: string
  sectionId: string
  sectionTitle: string
  title: string
  source: string
  sourceLine: number
  timeBudget: string
  tags: string[]
  minutes: number
  sourceHash: string
  answerPreview: string
}

interface PreviewData {
  total: number
  limit: number
  offset: number
  directions: Direction[]
  sections: Array<{ id: string; title: string; directionId: string }>
  items: PreviewItem[]
}

interface Job {
  id: string
  type: string
  status: 'running' | 'done' | 'failed'
  startedAt: string
  endedAt: string | null
  logs: string[]
  exitCode: number | null
}

interface Status {
  parse: { generatedAt?: string; entries?: unknown; uniqueEntries?: unknown; sections?: unknown; warnings?: unknown } | null
  dataset: { generatedAt?: string; entries?: unknown; sections?: unknown; directions?: Direction[] } | null
  consoleSources: boolean
}

/** 统计值统一收窄为数字：后端报告字段可能是数组或对象，直接放进 JSX 会触发 React #31 白屏 */
const statNumber = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0

/** 预估下载文件名，规则与服务端 datasetFileName 一致：方向-类型-构建日期 */
const datasetFileName = (dataset: Status['dataset']): string => {
  const directions = Array.isArray(dataset?.directions) ? dataset.directions : []
  const withData = directions
    .filter((item) => Number((item as { entryCount?: unknown }).entryCount) > 0)
    .map((item) => String(item.id).replace(/[^a-z0-9-]/gi, '').toLowerCase())
  const scope = withData.length === 4 ? 'all' : (withData.length ? withData.join('-') : 'empty')
  const matched = /^(\d{4})-(\d{2})-(\d{2})/.exec(dataset?.generatedAt || '')
  const date = matched ? `${matched[1]}${matched[2]}${matched[3]}` : new Date().toISOString().slice(0, 10).replace(/-/g, '')
  return `tech-buddy-${scope}-dataset-${date}.json`
}

interface AppConfig {
  sourceDir: string
  directions: Direction[]
  console: ConsoleConfig
  status: Status
}

interface PreviewDetail extends PreviewItem {
  answer: string
  blocks?: { id: string; type: string; body: string; meta?: Record<string, string | number | boolean> }[]
  sectionOrder?: number
  timeBudget?: string
  tier?: string
  order?: number
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const data: unknown = await response.json()
  if (!response.ok) {
    const message = data && typeof data === 'object' && 'message' in data
      ? String((data as { message: unknown }).message)
      : `HTTP ${response.status}`
    throw new Error(message)
  }
  return data as T
}

const postJson = <T,>(url: string, body: unknown) => fetchJson<T>(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
})

/** 本机控制台：导入 → 解析 → 预览 → 构建 → 下载，全程不依赖模型服务 */
export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [files, setFiles] = useState<SourceFile[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [directionId, setDirectionId] = useState('')
  const [keyword, setKeyword] = useState('')
  const [sectionId, setSectionId] = useState('')
  const [preview, setPreview] = useState<PreviewData | null>(null)
  const [detail, setDetail] = useState<PreviewDetail | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [message, setMessage] = useState('')
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([])
  const [error, setError] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [configDraft, setConfigDraft] = useState<ConsoleConfig | null>(null)
  const [resetConfirm, setResetConfirm] = useState(false)

  const notify = (text: string) => {
    setMessage(text)
    setError('')
    window.setTimeout(() => setMessage(''), 4000)
  }
  const fail = (err: unknown) => {
    setError(err instanceof Error ? err.message : String(err))
    setMessage('')
  }

  /** 拉取配置、文件清单与任务状态 */
  const loadBase = useCallback(async () => {
    try {
      const [appConfig, fileData, jobData] = await Promise.all([
        fetchJson<AppConfig>('/api/config'),
        fetchJson<{ files: SourceFile[] }>('/api/files'),
        fetchJson<{ jobs: Job[] }>('/api/jobs')
      ])
      setConfig(appConfig)
      setConfigDraft((current) => current ?? appConfig.console)
      setFiles(fileData.files || [])
      setJobs(jobData.jobs || [])
      if (!directionId && appConfig.directions.length) setDirectionId(appConfig.directions[0].id)
    } catch (err) {
      fail(err)
    }
  }, [directionId])

  // 预览方向独立于“导入方向”：默认空表示全部方向，避免只看到某一个方向的文档而误以为解析不全。
  const [previewDirection, setPreviewDirection] = useState('')
  // 当前页码用 ref 保存：轮询刷新时必须沿用该页码，否则每隔几秒就被拉回第一页，翻页看起来“无效”。
  const previewOffsetRef = useRef(0)

  // 预览分页：offset 显式传入并同步到 ref；翻页与轮询都重新向服务端请求对应页。
  const loadPreview = useCallback(async (offset?: number) => {
    let nextOffset = Math.max(0, Math.trunc(offset ?? previewOffsetRef.current))
    try {
      const buildParams = (target: number) => {
        const params = new URLSearchParams()
        if (previewDirection) params.set('direction', previewDirection)
        if (sectionId) params.set('section', sectionId)
        if (keyword) params.set('q', keyword)
        params.set('offset', String(target))
        return params
      }
      let data = await fetchJson<PreviewData>(`/api/preview?${buildParams(nextOffset).toString()}`)
      // 边界修正：请求页码超过总数时回退到最后一页，避免停在空白页。
      if (data.total > 0 && data.offset >= data.total) {
        nextOffset = Math.max(0, Math.floor((data.total - 1) / data.limit) * data.limit)
        data = await fetchJson<PreviewData>(`/api/preview?${buildParams(nextOffset).toString()}`)
      }
      previewOffsetRef.current = nextOffset
      setPreview(data)
    } catch (err) {
      fail(err)
    }
  }, [previewDirection, sectionId, keyword])

  // 筛选条件变化时回到首页。
  useEffect(() => { void loadPreview(0) }, [loadPreview])
  useEffect(() => { void loadBase() }, [])
  useEffect(() => {
    // 轮询不带 offset，内部会从 ref 读取当前页码，从而不会覆盖用户翻页结果。
    const timer = window.setInterval(() => { void loadBase(); void loadPreview() }, config?.console.refreshIntervalMs || 3000)
    return () => window.clearInterval(timer)
  }, [config?.console.refreshIntervalMs, loadBase, loadPreview])

  const openDetail = async (entryId: string) => {
    try {
      setDetail(await fetchJson<PreviewDetail>(`/api/preview/${encodeURIComponent(entryId)}`))
    } catch (err) {
      fail(err)
    }
  }

  /** 上传 Markdown 到本机临时目录，并写入控制台临时源配置 */
  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(event.target.files || [])
    if (!list.length || !directionId) return
    try {
      const payload = await Promise.all(list.map(async (file) => ({
        name: file.name,
        content: await file.text()
      })))
      const result = await postJson<{ success: boolean; count: number; blockWarnings?: string[] }>('/api/import', { directionId, files: payload })
      setUploadWarnings(Array.isArray(result.blockWarnings) ? result.blockWarnings : [])
      notify(`已导入 ${result.count} 个文档`)
      await loadBase()
    } catch (err) {
      fail(err)
    } finally {
      event.target.value = ''
    }
  }

  /** 使用运行参数中的源目录导入已登记文件 */
  const handleImportPath = async () => {
    if (!selected.length || !directionId) {
      fail(new Error('请先选择方向与文档'))
      return
    }
    try {
      await postJson<{ success: boolean; count: number }>('/api/import/path', { directionId, files: selected })
      notify(`已导入 ${selected.length} 个文档`)
      await loadBase()
    } catch (err) {
      fail(err)
    }
  }

  const handleParse = async () => {
    try {
      const result = await postJson<{ success: boolean; scope?: string[]; missing?: string[] }>('/api/parse', { files: selected })
      const scope = result.scope || []
      const missing = result.missing || []
      const parts = [`已启动解析任务，逐一处理 ${scope.length} 个文档`]
      if (missing.length) parts.push(`未找到 ${missing.length} 个：${missing.join('、')}`)
      parts.push('完成后自动构建数据集，进度见任务日志')
      notify(parts.join('；'))
      await loadBase()
    } catch (err) {
      fail(err)
    }
  }

  const handleBuild = async () => {
    try {
      await postJson('/api/build', {})
      notify('数据集构建已启动')
      await loadBase()
    } catch (err) {
      fail(err)
    }
  }

  const handleReset = async () => {
    try {
      const result = await postJson<{ success: boolean; cleared: string[] }>('/api/reset', { confirm: true })
      notify(`已清理：${result.cleared.join('、')}`)
      setResetConfirm(false)
      setDetail(null)
      await loadBase()
      await loadPreview()
    } catch (err) {
      fail(err)
    }
  }

  const handleSaveConfig = async () => {
    if (!configDraft) return
    try {
      const result = await postJson<{ success: boolean; console: ConsoleConfig }>('/api/console-config', configDraft)
      setConfigDraft(result.console)
      notify('运行参数已保存')
      await loadBase()
    } catch (err) {
      fail(err)
    }
  }

  const restoreSources = async () => {
    try {
      await postJson('/api/sources/reset', {})
      notify('已恢复使用 sources.json，临时导入配置已清除')
      await loadBase()
    } catch (err) {
      fail(err)
    }
  }

  const toggleSelected = (name: string) => {
    setSelected((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name])
  }

  const directionName = useMemo(() => {
    const map = new Map((config?.directions || []).map((item) => [item.id, item.name]))
    return (id: string) => map.get(id) || id
  }, [config])

  const visibleSections = preview?.sections || []
  const running = jobs.some((job) => job.status === 'running')

  return (
    <div className='page'>
      <div className='header'>
        <div className='headerIntro'>
          <h1>{config?.console.title || 'Tech Buddy 内容控制台'}</h1>
          <p>{config?.console.subtitle || ''}</p>
          <div className='headerMeta'>
            <span>源目录：{config?.sourceDir || '未设置'}</span>
            <span>已解析：{config?.status.parse?.uniqueEntries ?? 0} 条</span>
            <span>数据集：{config?.status.dataset?.entries ?? 0} 条</span>
          </div>
        </div>
        <div className='headerTools'>
          <button className='headerButton' onClick={() => setDrawerOpen(true)}>运行参数</button>
          <a className='headerButton primary' href='/api/download/bundle'>下载数据集</a>
        </div>
      </div>

      {message ? <div className='notice inline ok'>{message}</div> : null}
      {error ? <div className='notice inline danger'>{error}</div> : null}

      <div className='pipeline'>
        <section className='card'>
          <div className='cardHead'><span className='step'>1</span><h2>选择方向</h2></div>
          <div className='directionGrid'>
            {(config?.directions || []).map((item) => (
              <button
                key={item.id}
                className={`direction ${directionId === item.id ? 'active' : ''}`}
                onClick={() => { setDirectionId(item.id); setSectionId('') }}
              >
                <strong>{item.name}</strong>
                <small>{item.summary || item.id}</small>
              </button>
            ))}
          </div>
        </section>

        <section className='card'>
          <div className='cardHead'><span className='step'>2</span><h2>导入文档</h2></div>
          <div className='importGrid'>
            <label className='fileButton'>
              上传 Markdown（多选）
              <input type='file' accept='.md' multiple hidden onChange={(event) => void handleUpload(event)} />
            </label>
            <button className='action' onClick={() => void handleImportPath()}>使用源目录中的勾选文件</button>
          </div>
          {uploadWarnings.length ? (
            <details className='details'>
              <summary>块标记告警（{uploadWarnings.length}）</summary>
              <ul>{uploadWarnings.slice(0, 20).map((line, index) => <li key={index}>{line}</li>)}</ul>
            </details>
          ) : null}
          <div className='fileList'>
            {files.length === 0 ? <div className='empty'>源目录暂无已登记文档</div> : files.map((file) => (
              <label key={file.name} className='fileRow'>
                <input
                  type='checkbox'
                  checked={selected.includes(file.name)}
                  onChange={() => toggleSelected(file.name)}
                />
                <span className='fileName'>{file.name}</span>
                <span className='fileMeta'>{directionName(file.directionId)} · {file.role}</span>
              </label>
            ))}
          </div>
          <button className='action subtle' onClick={() => void restoreSources()}>恢复默认 sources.json</button>
        </section>

        <section className='card'>
          <div className='cardHead'><span className='step'>3</span><h2>解析与构建</h2></div>
          <div className='actions'>
            <button className='action primary' disabled={running || !directionId} onClick={() => void handleParse()}>
              解析选中文档
            </button>
            <button className='action' disabled={running} onClick={() => void handleBuild()}>重新构建数据集</button>
          </div>
          <div className='stats'>
            <div><strong>{statNumber(config?.status.parse?.entries)}</strong><span>解析题目</span></div>
            <div><strong>{statNumber(config?.status.parse?.uniqueEntries)}</strong><span>去重后条目</span></div>
            <div><strong>{statNumber(config?.status.parse?.sections)}</strong><span>章节</span></div>
            <div><strong>{statNumber(config?.status.dataset?.entries)}</strong><span>数据集条目</span></div>
          </div>
          {Array.isArray(config?.status.parse?.warnings) && config.status.parse.warnings.length ? (
            <details className='details'>
              <summary>解析警告（{config.status.parse.warnings.length}）</summary>
              <ul>{config.status.parse.warnings.slice(0, 20).map((line, index) => <li key={index}>{String(line)}</li>)}</ul>
            </details>
          ) : null}
        </section>
      </div>

      <section className='card'>
        <div className='cardHead'><span className='step'>4</span><h2>解析结果预览</h2></div>
        <div className='previewFilters'>
          <select value={previewDirection} onChange={(event) => { setPreviewDirection(event.target.value); setSectionId('') }}>
            <option value=''>全部方向</option>
            {(config?.directions || []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <input
            placeholder='搜索标题、章节或标签'
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
          <select value={sectionId} onChange={(event) => setSectionId(event.target.value)}>
            <option value=''>全部章节</option>
            {visibleSections.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          <span className='previewMeta'>共 {preview?.total ?? 0} 条</span>
        </div>
        {preview && preview.items.length > 0 ? (
          <>
            <table className='previewTable'>
              <thead>
                <tr><th>标题</th><th>方向 / 章节</th><th>来源</th><th>行数</th></tr>
              </thead>
              <tbody>
                {preview.items.map((item) => (
                  <tr key={item.id} onClick={() => void openDetail(item.id)}>
                    <td><strong>{item.title}</strong><br /><small>{item.answerPreview}</small></td>
                    <td>{directionName(item.directionId)}<br /><small>{item.sectionTitle}</small></td>
                    <td>{item.source}</td>
                    <td>{item.sourceLine}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className='previewPager'>
              <button
                disabled={preview.offset <= 0}
                onClick={() => void loadPreview(Math.max(0, preview.offset - preview.limit))}
              >上一页</button>
              <span>{Math.floor(preview.offset / preview.limit) + 1} / {Math.max(1, Math.ceil(preview.total / preview.limit))}</span>
              <button
                disabled={preview.offset + preview.limit >= preview.total}
                onClick={() => void loadPreview(preview.offset + preview.limit)}
              >下一页</button>
            </div>
          </>
        ) : <div className='empty'>暂无解析结果，先导入文档并执行解析</div>}
      </section>

      <section className='card'>
        <div className='cardHead'><span className='step'>5</span><h2>任务与导出</h2></div>
        {jobs.length === 0 ? <div className='empty'>暂无任务记录</div> : jobs.map((job) => (
          <div key={job.id} className='job'>
            <div className='jobHead'>
              <strong>{job.type === 'parse' ? '解析' : '构建'} · {job.id}</strong>
              <span className={`badge ${job.status}`}>{job.status}</span>
            </div>
            <details className='details'>
              <summary>日志（{job.logs.length} 行）</summary>
              <pre>{job.logs.join('\n')}</pre>
            </details>
          </div>
        ))}
        <div className='actions'>
          <a className='headerButton primary' href='/api/download/bundle'>下载数据集 JSON</a>
          <button className='action danger' onClick={() => setResetConfirm(true)}>重置内容产物</button>
        </div>
        <p className='downloadHint'>保存文件名：{datasetFileName(config?.status.dataset ?? null)}（含方向、类型与构建日期）</p>
        {resetConfirm ? (
          <div className='notice inline danger'>
            仅清除解析结果、数据集与任务历史，不删除运行参数。
            <button className='action danger' onClick={() => void handleReset()}>确认重置</button>
            <button className='action' onClick={() => setResetConfirm(false)}>取消</button>
          </div>
        ) : null}
      </section>

      {detail ? (
        <div className='drawerBackdrop' onClick={() => setDetail(null)}>
          <aside className='drawer' onClick={(event) => event.stopPropagation()}>
            <div className='drawerHead'>
              <h3>{detail.title}</h3>
              <button onClick={() => setDetail(null)}>关闭</button>
            </div>
            <p className='drawerMeta'>
              {directionName(detail.directionId)} / {detail.sectionTitle} · 约 {detail.minutes} 分钟 · {detail.sourceHash?.slice(0, 10)}
            </p>
            <MiniProgramPreview
              answer={detail.answer}
              blocks={detail.blocks}
              title={detail.title}
              source={detail.source}
              minutes={detail.minutes}
              tags={detail.tags}
            />
          </aside>
        </div>
      ) : null}

      {drawerOpen && configDraft ? (
        <div className='drawerBackdrop' onClick={() => setDrawerOpen(false)}>
          <aside className='drawer' onClick={(event) => event.stopPropagation()}>
            <div className='drawerHead'>
              <h3>运行参数</h3>
              <button onClick={() => setDrawerOpen(false)}>关闭</button>
            </div>
            <div className='formGrid'>
              <label>标题<input value={configDraft.title} onChange={(e) => setConfigDraft({ ...configDraft, title: e.target.value })} /></label>
              <label>副标题<input value={configDraft.subtitle} onChange={(e) => setConfigDraft({ ...configDraft, subtitle: e.target.value })} /></label>
              <label>sources.json 路径<input value={configDraft.sourcesFile} onChange={(e) => setConfigDraft({ ...configDraft, sourcesFile: e.target.value })} /></label>
              <label>源目录<input value={configDraft.sourceDir} placeholder='留空则使用 sources.json 中的 sourceDir' onChange={(e) => setConfigDraft({ ...configDraft, sourceDir: e.target.value })} /></label>
              <label>预览每页条数<input type='number' value={configDraft.previewLimit} onChange={(e) => setConfigDraft({ ...configDraft, previewLimit: Number(e.target.value) })} /></label>
              <label>刷新间隔（毫秒）<input type='number' value={configDraft.refreshIntervalMs} onChange={(e) => setConfigDraft({ ...configDraft, refreshIntervalMs: Number(e.target.value) })} /></label>
            </div>
            <button className='action primary' onClick={() => void handleSaveConfig()}>保存</button>
          </aside>
        </div>
      ) : null}
    </div>
  )
}
