import { useMemo, useState } from 'react'
import { useApp } from '../state/store'
import { Card, Button, Tag, Empty } from './ui'
import type { BankUnit, Category, CategoryKey, Difficulty, QuizItem } from '../../../../shared/src/types'

const CAT_LABEL: Record<CategoryKey, string> = {
  frontend: '前端',
  backend: '后端',
  ai: 'AI',
  scenario: '场景题'
}
const DIFF_LABEL: Record<Difficulty, string> = { easy: '简单', medium: '中等', hard: '困难' }
const DIFF_TONE: Record<Difficulty, 'pass' | 'warn' | 'fail'> = { easy: 'pass', medium: 'warn', hard: 'fail' }
const PAGE_SIZES = [10, 20, 50]

function makeUnit(docId: string, order: number, categories: Category[]): BankUnit {
  return {
    unitId: `manual-${Date.now().toString(36)}`,
    docId,
    topicId: '',
    categoryKey: categories[0]?.key ?? 'backend',
    order,
    group: null,
    title: '新增题目',
    stem: '',
    answer: '',
    analysis: '',
    difficulty: 'medium',
    tags: [],
    sourceHash: '',
    sourceRange: { startLine: 0, endLine: 0 },
    blocks: []
  }
}

export function QuestionBankStep() {
  const { parseResult, genResult, setStep, updateBankUnit, addBankUnit, deleteBankUnits, deleteQuizItems, updateCategories } = useApp()
  const bundle = parseResult?.bundle
  const bank = bundle?.bank ?? []
  const categories = bundle?.categories ?? []
  const quiz = (genResult?.bundle ?? bundle)?.quiz ?? []

  const [tab, setTab] = useState<'bank' | 'quiz'>('bank')
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<'all' | CategoryKey>('all')
  const [diff, setDiff] = useState<'all' | Difficulty>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [selected, setSelected] = useState<string[]>([])
  const [editing, setEditing] = useState<{ unit: BankUnit; mode: 'create' | 'edit' } | null>(null)
  const [showCat, setShowCat] = useState(false)
  const [toast, setToast] = useState('')

  const notify = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2400)
  }

  const filteredBank = useMemo(() => {
    const q = query.trim().toLowerCase()
    return bank.filter((u) => {
      if (cat !== 'all' && u.categoryKey !== cat) return false
      if (diff !== 'all' && u.difficulty !== diff) return false
      if (!q) return true
      return `${u.title} ${u.stem} ${u.tags.join(' ')}`.toLowerCase().includes(q)
    })
  }, [bank, query, cat, diff])

  const filteredQuiz = useMemo(() => {
    const q = query.trim().toLowerCase()
    return quiz.filter((x) => {
      if (cat !== 'all' && x.categoryKey !== cat) return false
      if (diff !== 'all' && x.difficulty !== diff) return false
      if (!q) return true
      return `${x.stem} ${x.tags.join(' ')}`.toLowerCase().includes(q)
    })
  }, [quiz, query, cat, diff])

  const list = tab === 'bank' ? filteredBank : filteredQuiz
  const total = list.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const currentPage = Math.min(page, totalPages)
  const pageStart = (currentPage - 1) * pageSize
  const pagedBank = filteredBank.slice(pageStart, pageStart + pageSize)
  const pagedQuiz = filteredQuiz.slice(pageStart, pageStart + pageSize)
  const pageIds = (tab === 'bank' ? pagedBank.map((u) => u.unitId) : pagedQuiz.map((q) => q.id)) as string[]
  const allPageChecked = pageIds.length > 0 && pageIds.every((id) => selected.includes(id))

  const resetPage = () => setPage(1)
  const resetFilters = () => {
    setQuery('')
    setCat('all')
    setDiff('all')
    resetPage()
  }

  const toggleSelect = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }
  const togglePage = () => {
    if (allPageChecked) {
      setSelected((prev) => prev.filter((id) => !pageIds.includes(id)))
    } else {
      setSelected((prev) => Array.from(new Set([...prev, ...pageIds])))
    }
  }

  const openCreate = () => {
    if (!bundle) return
    setEditing({ unit: makeUnit(bundle.docId, bank.length + 1, categories), mode: 'create' })
  }

  const saveEditor = (patch: Partial<BankUnit>) => {
    if (!editing) return
    if (editing.mode === 'create') {
      addBankUnit({ ...editing.unit, ...patch })
      notify('已新增题目')
    } else {
      updateBankUnit(editing.unit.unitId, patch)
      notify('修改已保存')
    }
    setEditing(null)
  }

  const removeOne = (id: string) => {
    if (tab === 'bank') {
      deleteBankUnits([id])
      setSelected((prev) => prev.filter((x) => x !== id))
      notify('已删除题目')
    } else {
      deleteQuizItems([id])
      setSelected((prev) => prev.filter((x) => x !== id))
      notify('已删除练习题')
    }
  }

  const bulkDelete = () => {
    if (!selected.length) return
    if (!window.confirm(`确认删除选中的 ${selected.length} 项？该操作不可撤销。`)) return
    if (tab === 'bank') deleteBankUnits(selected)
    else deleteQuizItems(selected)
    setSelected([])
    notify(`已删除 ${selected.length} 项`)
  }

  const bulkSetCategory = (key: CategoryKey) => {
    if (tab !== 'bank' || !selected.length) return
    selected.forEach((id) => updateBankUnit(id, { categoryKey: key }))
    notify(`已将 ${selected.length} 道题归类为「${CAT_LABEL[key]}」`)
  }

  if (!bundle) {
    return (
      <div className="step">
        <Empty hint="尚未解析题库。请先在「① 解析」上传 Markdown 并完成解析，再回到此处管理题目。" />
        <div className="row gap" style={{ marginTop: 12 }}>
          <Button onClick={() => setStep('parse')}>去解析</Button>
        </div>
      </div>
    )
  }

  return (
    <div className="step qbank">
      <Card
        title="② 题库管理"
        desc="浏览、检索与维护题库；改动会同步到生成/导出所用数据（parse 与 gen 两侧 bundle 保持一致）。"
        actions={
          <div className="row gap">
            <Button onClick={openCreate}>新增题目</Button>
            <Button variant="ghost" onClick={() => setShowCat(true)}>
              分类管理
            </Button>
            <Button variant="ghost" onClick={() => setStep('generate')}>
              去生成练习题
            </Button>
          </div>
        }
      >
        <div className="qstats">
          <div className="qstat">
            <div className="qstat__value">{bank.length}</div>
            <div className="qstat__label">题库单元</div>
          </div>
          <div className="qstat">
            <div className="qstat__value">{quiz.length}</div>
            <div className="qstat__label">练习题</div>
          </div>
          <div className="qstat">
            <div className="qstat__value">{categories.length}</div>
            <div className="qstat__label">分类</div>
          </div>
          <div className="qstat">
            <div className="qstat__value">{total}</div>
            <div className="qstat__label">当前筛选结果</div>
          </div>
        </div>

        <div className="qbar">
          <input
            className="input qbar__search"
            placeholder="搜索题干 / 标题 / 标签…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              resetPage()
            }}
          />
          <select
            className="input qbar__select"
            value={cat}
            onChange={(e) => {
              setCat(e.target.value as 'all' | CategoryKey)
              resetPage()
            }}
          >
            <option value="all">全部分类</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            className="input qbar__select"
            value={diff}
            onChange={(e) => {
              setDiff(e.target.value as 'all' | Difficulty)
              resetPage()
            }}
          >
            <option value="all">全部难度</option>
            <option value="easy">简单</option>
            <option value="medium">中等</option>
            <option value="hard">困难</option>
          </select>
          <div className="qbar__tabs">
            <button className={`qtab${tab === 'bank' ? ' qtab--active' : ''}`} onClick={() => { setTab('bank'); setSelected([]); resetPage() }}>
              题库 ({filteredBank.length})
            </button>
            <button className={`qtab${tab === 'quiz' ? ' qtab--active' : ''}`} onClick={() => { setTab('quiz'); setSelected([]); resetPage() }}>
              练习题 ({filteredQuiz.length})
            </button>
          </div>
          {(query || cat !== 'all' || diff !== 'all') && (
            <Button variant="ghost" onClick={resetFilters}>
              清除筛选
            </Button>
          )}
        </div>

        {selected.length > 0 && (
          <div className="bulkbar">
            <span>已选 {selected.length} 项</span>
            {tab === 'bank' && (
              <select
                className="input qbar__select"
                value=""
                onChange={(e) => {
                  if (e.target.value) bulkSetCategory(e.target.value as CategoryKey)
                  e.target.value = ''
                }}
              >
                <option value="">批量改分类…</option>
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <Button variant="danger" onClick={bulkDelete}>
              批量删除
            </Button>
            <Button variant="ghost" onClick={() => setSelected([])}>
              取消选择
            </Button>
          </div>
        )}

        {total === 0 ? (
          <Empty
            hint={
              query || cat !== 'all' || diff !== 'all'
                ? '没有匹配的题目，试试调整搜索或筛选条件。'
                : tab === 'bank'
                  ? '题库为空，点击「新增题目」开始录入。'
                  : '尚无练习题，请先在「③ 生成」产出练习题。'
            }
          />
        ) : (
          <div className="qtableWrap">
            <table className="qtable">
              <thead>
                <tr>
                  <th className="qtable__check">
                    <input type="checkbox" checked={allPageChecked} onChange={togglePage} aria-label="全选本页" />
                  </th>
                  <th className="qtable__no">#</th>
                  <th>{tab === 'bank' ? '题目' : '题干'}</th>
                  <th>分类</th>
                  <th>难度</th>
                  <th>标签</th>
                  <th className="qtable__ops">操作</th>
                </tr>
              </thead>
              <tbody>
                {tab === 'bank'
                  ? pagedBank.map((u) => (
                      <tr key={u.unitId}>
                        <td className="qtable__check" data-label="选择">
                          <input
                            type="checkbox"
                            checked={selected.includes(u.unitId)}
                            onChange={() => toggleSelect(u.unitId)}
                            aria-label={`选择 ${u.title}`}
                          />
                        </td>
                        <td className="qtable__no" data-label="序号">{u.order}</td>
                        <td data-label="题目">
                          <div className="qtitle">{u.title || '（无标题）'}</div>
                          <div className="qstem">{u.stem || '（空题干）'}</div>
                        </td>
                        <td data-label="分类">
                          <Tag tone="info">{CAT_LABEL[u.categoryKey] ?? u.categoryKey}</Tag>
                        </td>
                        <td data-label="难度">
                          <Tag tone={DIFF_TONE[u.difficulty]}>{DIFF_LABEL[u.difficulty] ?? u.difficulty}</Tag>
                        </td>
                        <td data-label="标签">
                          <div className="qtags">
                            {u.tags.length ? u.tags.slice(0, 4).map((t) => <Tag key={t}>{t}</Tag>) : <span className="muted">—</span>}
                            {u.tags.length > 4 && <span className="muted">+{u.tags.length - 4}</span>}
                          </div>
                        </td>
                        <td className="qtable__ops" data-label="操作">
                          <button className="linkBtn" onClick={() => setEditing({ unit: u, mode: 'edit' })}>
                            编辑
                          </button>
                          <button className="linkBtn linkBtn--danger" onClick={() => (window.confirm('确认删除该题目？') ? removeOne(u.unitId) : null)}>
                            删除
                          </button>
                        </td>
                      </tr>
                    ))
                  : pagedQuiz.map((q: QuizItem) => (
                      <tr key={q.id}>
                        <td className="qtable__check" data-label="选择">
                          <input
                            type="checkbox"
                            checked={selected.includes(q.id)}
                            onChange={() => toggleSelect(q.id)}
                            aria-label={`选择 ${q.id}`}
                          />
                        </td>
                        <td className="qtable__no" data-label="序号">{startNo(q.id)}</td>
                        <td data-label="题干">
                          <div className="qstem">{q.stem}</div>
                        </td>
                        <td data-label="分类">
                          <Tag tone="info">{CAT_LABEL[q.categoryKey] ?? q.categoryKey}</Tag>
                        </td>
                        <td data-label="难度">
                          <Tag tone={DIFF_TONE[q.difficulty]}>{DIFF_LABEL[q.difficulty] ?? q.difficulty}</Tag>
                        </td>
                        <td data-label="标签">
                          <div className="qtags">
                            {q.tags.length ? q.tags.slice(0, 4).map((t) => <Tag key={t}>{t}</Tag>) : <span className="muted">—</span>}
                          </div>
                        </td>
                        <td className="qtable__ops" data-label="操作">
                          <button className="linkBtn linkBtn--danger" onClick={() => (window.confirm('确认删除该练习题？') ? removeOne(q.id) : null)}>
                            删除
                          </button>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}

        {total > 0 && (
          <div className="pager">
            <div className="pager__size">
              每页
              <select
                className="input qbar__select"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  resetPage()
                }}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              条
            </div>
            <div className="pager__nav">
              <Button variant="ghost" onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))} disabled={currentPage <= 1}>
                上一页
              </Button>
              <span className="pager__info">
                {currentPage} / {totalPages}
              </span>
              <Button variant="ghost" onClick={() => setPage((p) => Math.min(totalPages, Math.min(p, totalPages) + 1))} disabled={currentPage >= totalPages}>
                下一页
              </Button>
            </div>
          </div>
        )}
      </Card>

      {editing && (
        <QuestionEditor
          unit={editing.unit}
          mode={editing.mode}
          categories={categories}
          onSave={saveEditor}
          onClose={() => setEditing(null)}
        />
      )}

      {showCat && (
        <CategoryManager
          categories={categories}
          onSave={(next) => {
            updateCategories(next)
            setShowCat(false)
            notify('分类已更新')
          }}
          onClose={() => setShowCat(false)}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )

  function startNo(id: string) {
    return Math.max(1, filteredQuiz.findIndex((x) => x.id === id) + 1)
  }
}

/* —— 编辑抽屉：新增/编辑题目 —— */
function QuestionEditor({
  unit,
  mode,
  categories,
  onSave,
  onClose
}: {
  unit: BankUnit
  mode: 'create' | 'edit'
  categories: Category[]
  onSave: (patch: Partial<BankUnit>) => void
  onClose: () => void
}) {
  const [title, setTitle] = useState(unit.title)
  const [stem, setStem] = useState(unit.stem)
  const [answer, setAnswer] = useState(unit.answer)
  const [analysis, setAnalysis] = useState(unit.analysis)
  const [difficulty, setDifficulty] = useState<Difficulty>(unit.difficulty)
  const [categoryKey, setCategoryKey] = useState<CategoryKey>(unit.categoryKey)
  const [tagsText, setTagsText] = useState(unit.tags.join(', '))
  const [error, setError] = useState('')

  const submit = () => {
    if (!title.trim() || !stem.trim()) {
      setError('标题与题干不能为空')
      return
    }
    onSave({
      title: title.trim(),
      stem,
      answer,
      analysis,
      difficulty,
      categoryKey,
      tags: tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    })
  }

  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label={mode === 'create' ? '新增题目' : '编辑题目'}>
      <div className="drawer__mask" onClick={onClose} />
      <div className="drawer__panel">
        <header className="drawer__head">
          <h3>{mode === 'create' ? '新增题目' : '编辑题目'}</h3>
          <button className="linkBtn" onClick={onClose} aria-label="关闭">
            关闭
          </button>
        </header>
        <div className="drawer__body">
          {error && <div className="errorbox">{error}</div>}
          <label className="field">
            <span className="field__label">标题</span>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="题目标题" />
          </label>
          <label className="field">
            <span className="field__label">题干</span>
            <textarea className="textarea" style={{ minHeight: 120 }} value={stem} onChange={(e) => setStem(e.target.value)} />
          </label>
          <div className="grid2">
            <label className="field">
              <span className="field__label">分类</span>
              <select className="input" value={categoryKey} onChange={(e) => setCategoryKey(e.target.value as CategoryKey)}>
                {categories.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field__label">难度</span>
              <select className="input" value={difficulty} onChange={(e) => setDifficulty(e.target.value as Difficulty)}>
                <option value="easy">简单</option>
                <option value="medium">中等</option>
                <option value="hard">困难</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span className="field__label">答案</span>
            <textarea className="textarea" style={{ minHeight: 90 }} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">解析</span>
            <textarea className="textarea" style={{ minHeight: 90 }} value={analysis} onChange={(e) => setAnalysis(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">标签（逗号分隔）</span>
            <input className="input" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="如：Java, 集合, 高频" />
          </label>
        </div>
        <footer className="drawer__foot">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={submit}>保存</Button>
        </footer>
      </div>
    </div>
  )
}

/* —— 分类管理：增删分类（key + 名称）—— */
function CategoryManager({
  categories,
  onSave,
  onClose
}: {
  categories: Category[]
  onSave: (next: Category[]) => void
  onClose: () => void
}) {
  const [list, setList] = useState<Category[]>(categories)
  const [newName, setNewName] = useState('')

  const add = () => {
    const name = newName.trim()
    if (!name) return
    const key = (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16) || `cat-${Date.now().toString(36)}`) as CategoryKey
    if (list.some((c) => c.key === key)) return
    setList([...list, { key, name, order: list.length + 1 }])
    setNewName('')
  }

  return (
    <div className="drawer" role="dialog" aria-modal="true" aria-label="分类管理">
      <div className="drawer__mask" onClick={onClose} />
      <div className="drawer__panel">
        <header className="drawer__head">
          <h3>分类管理</h3>
          <button className="linkBtn" onClick={onClose} aria-label="关闭">
            关闭
          </button>
        </header>
        <div className="drawer__body">
          <ul className="catmgr">
            {list.map((c) => (
              <li key={c.key} className="catmgr__item">
                <span className="catmgr__name">{c.name}</span>
                <span className="muted">{c.key}</span>
                <button className="linkBtn linkBtn--danger" onClick={() => setList(list.filter((x) => x.key !== c.key))}>
                  删除
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="muted">暂无分类</li>}
          </ul>
          <div className="row gap" style={{ marginTop: 12 }}>
            <input
              className="input"
              placeholder="新分类名称"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') add()
              }}
            />
            <Button variant="ghost" onClick={add}>
              添加
            </Button>
          </div>
        </div>
        <footer className="drawer__foot">
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button onClick={() => onSave(list)}>保存</Button>
        </footer>
      </div>
    </div>
  )
}
