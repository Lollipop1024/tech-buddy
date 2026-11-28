'use strict'
/**
 * 轻量 Mermaid flowchart 渲染器（构建期使用）。
 *
 * 为什么自绘而不是引入 mermaid npm 包：
 * - 小程序端没有 DOM，Mermaid 运行时必须依赖 web-view 或 jsdom；jsdom 缺少真实布局引擎，
 *   实测会把节点宽度算错（viewBox 膨胀到数万像素），产物不可用。
 * - 本项目的 9 张图全部是 flowchart TD，语法子集固定；在构建期生成自包含 SVG 后，
 *   端上只需 Image 组件即可展示，主包零图表运行时依赖。
 *
 * 支持的语法（仅此子集）：flowchart/graph TD|TB|LR|RL、节点形状 rect/round/stadium/diamond/
 * cylinder/parallelogram、边 --> / -.-> / --- / ==> 与 |"标签"|、:::class 与 classDef、
 * 节点文本中的 <br/> 换行。任何无法识别的源码返回 null，调用方降级为源码代码块。
 */
/** 渲染器版本：产物中的版本与端上期望值不一致时，端上不使用该产物 */
export const RENDERER_VERSION = '1.0.0'
/** 单张 SVG data URI 的体积上限（字节），超出视为异常产物并降级 */
const MAX_DIAGRAM_CHARS = 256 * 1024

/** 节点形状：open/close 顺序影响匹配，长定界符必须排在短定界符之前 */
const SHAPES = [
  { open: '([', close: '])', type: 'stadium' },
  { open: '[(', close: ')]', type: 'cylinder' },
  { open: '[/', close: '/]', type: 'parallelogram' },
  { open: '{', close: '}', type: 'diamond' },
  { open: '[', close: ']', type: 'rect' },
  { open: '(', close: ')', type: 'round' }
]

/** 内置样式类：与数据集中出现的 root/classic/react/modern/future 对应 */
const BUILTIN_STYLES = {
  root: { fill: '#eef4ff', stroke: '#2f6bff', color: '#1a2233' },
  classic: { fill: '#f5f7fa', stroke: '#94a3b8', color: '#334155' },
  react: { fill: '#e9fbf4', stroke: '#2bd9a0', color: '#14532d' },
  modern: { fill: '#f3ecff', stroke: '#7c4dff', color: '#4c1d95' },
  future: { fill: '#fff2e8', stroke: '#ff9f0a', color: '#7c2d12' }
}
/** 未声明 class 的节点样式 */
const DEFAULT_STYLE = { fill: '#ffffff', stroke: '#94a3b8', color: '#334155' }
/** 箭头与边标签配色 */
const EDGE_COLOR = '#64748b'

/**
 * 计算源码稳定哈希（FNV-1a 32 位）。
 * 与解析脚本的 cyrb53 sourceHash 用途不同：本哈希只作为图表产物的缓存键。
 * @param {string} text - Mermaid 源码
 * @returns {string} 8 位十六进制哈希
 */
export function hashSource(text) {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** XML 文本转义：节点标签来自原文，必须先转义再写入 SVG */
function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 估算文本像素宽度：中文按 14px、其余按 8px，与 SVG 中 13px 字号留有余量 */
function measureText(text) {
  let width = 0
  for (const char of String(text)) width += /[^\x00-\xff]/.test(char) ? 14 : 8
  return width
}

/**
 * 按 answer 中的围栏顺序提取 mermaid 源码；与端上 parseAnswer 的分隔符规则一致。
 * @param {string} answer - 条目正文
 * @returns {string[]} 每个元素是一个 mermaid 块的源码
 */
export function extractMermaidBlocks(answer) {
  const blocks = []
  let marker = ''
  let isMermaid = false
  let buffer = []
  for (const line of String(answer).split(/\r?\n/)) {
    const fence = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (!marker) {
        marker = fence[1]
        isMermaid = fence[2].trim().toLowerCase() === 'mermaid'
        buffer = []
      } else if (fence[1][0] === marker[0]) {
        if (isMermaid) blocks.push(buffer.join('\n').trim())
        marker = ''
        isMermaid = false
        buffer = []
      } else {
        buffer.push(line)
      }
      continue
    }
    if (marker) buffer.push(line)
  }
  return blocks.filter((block) => block.length > 0)
}

/**
 * 从行首位置解析一个节点 token。
 * @param {string} line - 已去掉边标签的源码行
 * @param {number} start - 起始下标
 * @returns {{id:string,label:string,shape:string,cssClass:string,end:number}|null}
 */
function parseNodeToken(line, start) {
  const idMatch = /^[A-Za-z0-9_]+/.exec(line.slice(start))
  if (!idMatch) return null
  const id = idMatch[0]
  let cursor = start + id.length
  while (/\s/.test(line[cursor] || '')) cursor += 1
  for (const shape of SHAPES) {
    if (!line.startsWith(shape.open, cursor)) continue
    const labelStart = cursor + shape.open.length
    const labelEnd = line.indexOf(shape.close, labelStart)
    if (labelEnd < labelStart) continue
    let label = line.slice(labelStart, labelEnd).trim()
    if (label.startsWith('"') && label.endsWith('"')) label = label.slice(1, -1)
    let end = labelEnd + shape.close.length
    const classMatch = /^:::([\w-]+)/.exec(line.slice(end))
    const cssClass = classMatch ? classMatch[1] : ''
    if (classMatch) end += classMatch[0].length
    return { id, label, shape: shape.type, cssClass, end, hasShape: true }
  }
  // 仅出现 ID（多数是边的端点）时按默认矩形节点处理；hasShape=false 表示不得覆盖已有声明
  const classMatch = /^:::([\w-]+)/.exec(line.slice(cursor))
  if (classMatch) cursor += classMatch[0].length
  return { id, label: id, shape: 'rect', cssClass: classMatch ? classMatch[1] : '', end: cursor, hasShape: false }
}

/** 解析 classDef 的 key:value 列表 */
function parseStyle(text) {
  const style = {}
  for (const part of String(text).split(',')) {
    const [key, value] = part.split(':').map((item) => item.trim())
    if (key && value) style[key] = value
  }
  return style
}

/**
 * 解析 flowchart 源码为节点/边/样式图。
 * @param {string} code - Mermaid 源码
 * @returns {{direction:string,nodes:Map,edges:Array,styles:Map}|null} 无法识别时返回 null
 */
export function parseFlowchart(code) {
  const lines = String(code)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('%%'))
  if (!lines.length) return null
  const header = /^(flowchart|graph)\s+(TD|TB|LR|RL)\b/i.exec(lines[0])
  if (!header) return null

  const direction = header[2].toUpperCase()
  const nodes = new Map()
  const edges = []
  const styles = new Map()
  const ensureNode = (id) => {
    if (!nodes.has(id)) nodes.set(id, { id, label: id, shape: 'rect', cssClass: '' })
    return nodes.get(id)
  }

  for (const line of lines.slice(1)) {
    const classDef = /^classDef\s+([\w-]+)\s+(.+)$/i.exec(line)
    if (classDef) {
      styles.set(classDef[1], parseStyle(classDef[2]))
      continue
    }
    const classLine = /^class\s+([\w,]+)\s+([\w-]+)/i.exec(line)
    if (classLine) {
      for (const id of classLine[1].split(',')) ensureNode(id.trim()).cssClass = classLine[2]
      continue
    }
    if (/^(linkStyle|subgraph|end|direction)\b/i.test(line)) continue

    // 边标签中可能出现英文单词，扫描节点前先把 |"..."| 整段屏蔽，避免误识别为节点 ID。
    const nodeScanLine = line.replace(/\|"[^"]*"\|/g, (match) => ' '.repeat(match.length))
    const spans = []
    let cursor = 0
    while (cursor < nodeScanLine.length) {
      while (cursor < nodeScanLine.length && /\s/.test(nodeScanLine[cursor])) cursor += 1
      if (cursor >= nodeScanLine.length) break
      const start = cursor
      const token = parseNodeToken(nodeScanLine, start)
      if (!token || token.end <= start) {
        cursor += 1
        continue
      }
      const node = ensureNode(token.id)
      // 只有显式形状声明才覆盖标签/形状；边的端点引用保持首次声明，否则循环图会丢失原文。
      if (token.hasShape) {
        if (token.label) node.label = token.label
        node.shape = token.shape
      }
      if (token.cssClass) node.cssClass = token.cssClass
      spans.push({ start, end: token.end, id: token.id })
      cursor = token.end
    }

    // 把节点形状（含标签文本）压缩成裸 ID，得到「骨架行」后再匹配边；
    // 骨架取自原行而非屏蔽后的行，因此 |"标签"| 仍可被 edgePattern 捕获。
    let skeleton = line
    for (const span of spans.sort((left, right) => right.start - left.start)) {
      skeleton = skeleton.slice(0, span.start) + span.id + skeleton.slice(span.end)
    }
    const edgePattern = /([A-Za-z0-9_]+)\s*(-->|-\.->|---|==>)\s*(?:\|"([^"]*)"\|)?\s*([A-Za-z0-9_]+)/g
    let match = edgePattern.exec(skeleton)
    let matchedEdges = 0
    while (match !== null) {
      matchedEdges += 1
      edges.push({
        from: match[1],
        to: match[4],
        label: match[3] || '',
        dashed: match[2].includes('-.')
      })
      ensureNode(match[1])
      ensureNode(match[4])
      match = edgePattern.exec(skeleton)
    }
    // 出现箭头却一条边都解析不出来，说明是本渲染器不支持的语法，整图降级为源码。
    if (/(-->|-\.->|==>)/.test(skeleton) && matchedEdges === 0) return null
  }
  return nodes.size > 0 ? { direction, nodes, edges, styles } : null
}

/** 计算节点尺寸：文本行数与最长行决定宽高，形状额外补偿内边距 */
function nodeSize(node) {
  const lines = String(node.label)
    .replace(/<br\s*\/?>/gi, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const safeLines = lines.length ? lines : [node.id]
  const textWidth = Math.max(...safeLines.map(measureText), 40)
  const extra = node.shape === 'diamond' ? 44 : node.shape === 'parallelogram' ? 24 : 0
  return {
    lines: safeLines,
    width: Math.max(76, textWidth + 32 + extra),
    height: Math.max(40, safeLines.length * 20 + 20)
  }
}

/**
 * DFS 标记回边（指向仍处在访问栈中的节点）。
 * 为什么必须剔除回边：ReAct/Debate 等图含循环，直接按全部边做拓扑分层会让所有节点
 * 因环而入度不为零，最终被压到同一层，图表退化成一行。
 */
function findBackEdges(ids, edges) {
  const color = new Map(ids.map((id) => [id, 0]))
  const back = new Set()
  const visit = (id) => {
    color.set(id, 1)
    for (const edge of edges) {
      if (edge.from !== id) continue
      const state = color.get(edge.to) || 0
      if (state === 1) back.add(edge)
      else if (state === 0) visit(edge.to)
    }
    color.set(id, 2)
  }
  for (const id of ids) if (color.get(id) === 0) visit(id)
  return back
}

/**
 * 分层布局：先剔除回边，入度为 0 的节点从第 0 层开始沿前向边逐层下推；
 * 环中剩余节点放到最后一层。同层节点按首次出现顺序排列并在画布内居中。
 */
function layoutGraph(graph) {
  const ids = [...graph.nodes.keys()]
  const backEdges = findBackEdges(ids, graph.edges)
  const forwardEdges = graph.edges.filter((edge) => !backEdges.has(edge))
  const indegree = new Map(ids.map((id) => [id, 0]))
  for (const edge of forwardEdges) indegree.set(edge.to, (indegree.get(edge.to) || 0) + 1)

  const level = new Map()
  const queue = ids.filter((id) => indegree.get(id) === 0)
  for (const id of queue) level.set(id, 0)
  while (queue.length) {
    const current = queue.shift()
    for (const edge of forwardEdges.filter((item) => item.from === current)) {
      level.set(edge.to, Math.max(level.get(edge.to) || 0, (level.get(current) || 0) + 1))
      indegree.set(edge.to, (indegree.get(edge.to) || 0) - 1)
      if (indegree.get(edge.to) === 0) queue.push(edge.to)
    }
  }
  const maxLevel = Math.max(0, ...level.values())
  for (const id of ids) if (!level.has(id)) level.set(id, maxLevel + 1)

  const groups = new Map()
  for (const id of ids) {
    const key = level.get(id)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(id)
  }
  const gapX = 36
  const gapY = 64
  const levels = [...groups.keys()].sort((a, b) => a - b)
  const sized = new Map()
  const canvasWidth = Math.max(
    ...levels.map((key) => {
      const list = groups.get(key).map((id) => {
        const size = nodeSize(graph.nodes.get(id))
        sized.set(id, size)
        return size
      })
      return list.reduce((sum, item) => sum + item.width, 0) + gapX * (list.length - 1)
    })
  ) + 40

  const positioned = new Map()
  let cursorY = 20
  for (const key of levels) {
    const list = groups.get(key)
    const rowWidth = list.reduce((sum, id) => sum + sized.get(id).width, 0) + gapX * (list.length - 1)
    let cursorX = (canvasWidth - rowWidth) / 2
    let rowHeight = 0
    for (const id of list) {
      const size = sized.get(id)
      positioned.set(id, { id, x: cursorX, y: cursorY, width: size.width, height: size.height, lines: size.lines })
      cursorX += size.width + gapX
      rowHeight = Math.max(rowHeight, size.height)
    }
    cursorY += rowHeight + gapY
  }
  return { positioned, canvasWidth: Math.ceil(canvasWidth), canvasHeight: Math.ceil(cursorY - gapY + 20) }
}

/** 取节点的填充/描边/文字颜色：classDef 覆盖内置样式，内置样式覆盖默认值 */
function resolveStyle(graph, node) {
  const custom = graph.styles.get(node.cssClass)
  const builtin = BUILTIN_STYLES[node.cssClass] || {}
  return { ...DEFAULT_STYLE, ...builtin, ...custom }
}

/** 绘制一个节点：不同 shape 用不同图元，文本统一居中多行排版 */
function drawNode(node, graph) {
  const { x, y, width, height, lines } = node
  const style = resolveStyle(graph, graph.nodes.get(node.id))
  const common = `fill="${style.fill}" stroke="${style.stroke}" stroke-width="1.6"`
  let shape = ''
  if (node.shape === 'stadium') {
    shape = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${height / 2}" ${common}/>`
  } else if (node.shape === 'round') {
    shape = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="10" ${common}/>`
  } else if (node.shape === 'diamond') {
    const cx = x + width / 2
    const cy = y + height / 2
    shape = `<path d="M ${cx} ${y} L ${x + width} ${cy} L ${cx} ${y + height} L ${x} ${cy} Z" ${common}/>`
  } else if (node.shape === 'cylinder') {
    shape =
      `<rect x="${x}" y="${y + 8}" width="${width}" height="${height - 16}" ${common}/>` +
      `<ellipse cx="${x + width / 2}" cy="${y + 8}" rx="${width / 2}" ry="8" ${common}/>` +
      `<ellipse cx="${x + width / 2}" cy="${y + height - 8}" rx="${width / 2}" ry="8" ${common}/>`
  } else if (node.shape === 'parallelogram') {
    shape = `<path d="M ${x + 14} ${y} L ${x + width} ${y} L ${x + width - 14} ${y + height} L ${x} ${y + height} Z" ${common}/>`
  } else {
    shape = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="6" ${common}/>`
  }
  const startY = y + height / 2 - ((lines.length - 1) * 18) / 2
  const tspans = lines
    .map(
      (line, index) =>
        `<tspan x="${x + width / 2}" dy="${index === 0 ? 0 : 18}">${escapeXml(line)}</tspan>`
    )
    .join('')
  const text =
    `<text x="${x + width / 2}" y="${startY}" text-anchor="middle" dominant-baseline="middle" ` +
    `font-size="13" font-family="PingFang SC, Microsoft YaHei, sans-serif" fill="${style.color}">${tspans}</text>`
  return shape + text
}

/** 绘制一条边：默认从源节点底部到目标节点顶部，环回边走右侧绕行曲线 */
function drawEdge(edge, positioned) {
  const from = positioned.get(edge.from)
  const to = positioned.get(edge.to)
  if (!from || !to) return ''
  const startX = from.x + from.width / 2
  const startY = from.y + from.height
  const endX = to.x + to.width / 2
  const endY = to.y
  const isBackward = endY <= startY
  const path = isBackward
    ? `M ${startX} ${from.y + from.height / 2} C ${startX + 90} ${from.y + from.height / 2}, ${endX + 90} ${to.y + to.height / 2}, ${endX} ${to.y + to.height / 2}`
    : `M ${startX} ${startY} C ${startX} ${startY + 32}, ${endX} ${endY - 32}, ${endX} ${endY}`
  const dash = edge.dashed ? ' stroke-dasharray="5 4"' : ''
  const line = `<path d="${path}" fill="none" stroke="${EDGE_COLOR}" stroke-width="1.5"${dash} marker-end="url(#arrowhead)"/>`
  if (!edge.label) return line
  // 标签放在曲线近似中点，白底避免与连线重叠导致不可读
  const labelX = (startX + endX) / 2
  const labelY = (startY + endY) / 2 - 8
  const labelWidth = Math.max(28, measureText(edge.label) + 12)
  const background = `<rect x="${labelX - labelWidth / 2}" y="${labelY - 9}" width="${labelWidth}" height="18" rx="4" fill="#ffffff"/>`
  const text =
    `<text x="${labelX}" y="${labelY}" text-anchor="middle" dominant-baseline="middle" ` +
    `font-size="11" font-family="PingFang SC, Microsoft YaHei, sans-serif" fill="${EDGE_COLOR}">${escapeXml(edge.label)}</text>`
  return line + background + text
}

/**
 * 把 flowchart 源码渲染成可直接交给小程序 Image 的 SVG data URI。
 * @param {string} code - Mermaid 源码
 * @returns {{svg:string,width:number,height:number,sourceHash:string,rendererVersion:string}|null}
 *   无法解析或产物过大时返回 null，调用方按源码展示。
 */
export function renderMermaid(code) {
  const graph = parseFlowchart(code)
  if (!graph) return null
  const { positioned, canvasWidth, canvasHeight } = layoutGraph(graph)
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}" role="img">`,
    '<defs><marker id="arrowhead" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><path d="M0,0 L8,3 L0,6 z" fill="' +
      EDGE_COLOR +
      '"/></marker></defs>',
    `<rect width="100%" height="100%" fill="#ffffff"/>`
  ]
  for (const edge of graph.edges) parts.push(drawEdge(edge, positioned))
  for (const node of positioned.values()) parts.push(drawNode(node, graph))
  parts.push('</svg>')
  const svg = parts.join('')
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  if (uri.length > MAX_DIAGRAM_CHARS) return null
  return {
    svg: uri,
    width: canvasWidth,
    height: canvasHeight,
    sourceHash: hashSource(code.trim()),
    rendererVersion: RENDERER_VERSION
  }
}
