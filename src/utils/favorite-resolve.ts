/**
 * 收藏解析纯逻辑：把「本地收藏的 entryId 集合」对齐到「当前目录里的真实条目」。
 *
 * 背景（bug 根因）：条目 ID 由内容派生（方向 + 源文件名 + 章节 + 标题的哈希），
 * 源文件改名、内容重新发布或换用增强版文档都会让 ID 变化，而收藏只存 ID。
 * 结果是收藏页计数显示 N、列表却一条都渲染不出来：ID 全都指向已不存在的条目。
 *
 * 解决思路：收藏时额外记录标题快照（见 types/knowledge.ts 的 FavoriteSnapshot），
 * 解析时对每个收藏依次尝试：
 * 1. 按 entryId 直接命中当前目录 —— 最快且最精确；
 * 2. ID 未命中时按「方向 + 标题」在当前目录里找回同一条目 —— 容忍 ID 漂移；
 * 3. 两条都不命中则判定为失效收藏，交由界面提示并允许用户清理。
 *
 * 本模块是纯函数，不依赖 Taro 与运行时，便于单测（tests/favorite-resolve.test.mjs）。
 */
import type {
  DirectionId,
  FavoriteSnapshot,
  KnowledgeCatalog,
  KnowledgeEntry
} from '../types/knowledge'

/* ===== 遗留别名表开始（由 scripts/gen-legacy-aliases.mjs 生成） ===== */
export const LEGACY_FAVORITE_ALIASES: Record<string, { title: string; directionId?: DirectionId }> = {
  "14399d3307b046": { title: "Vue Router的路由模式？", directionId: "frontend" },
  "1593a52cd55f70": { title: "Vue组件间通信方式？", directionId: "frontend" },
  "135a87b4f2db2c": { title: "深拷贝与浅拷贝的区别？", directionId: "backend" },
  "0acb9ea4349864": { title: "== 和 equals() 的区别？", directionId: "backend" },
  "00668f3470c87e": { title: "什么是CAS？ABA问题如何解决？", directionId: "backend" },
  "008504c430dd7c": { title: "ReentrantLock与synchronized的区别？", directionId: "backend" },
  "141480f59825dd": { title: "垃圾回收算法有哪些？", directionId: "backend" },
  "1ce48edc03e994": { title: "垃圾收集器有哪些？", directionId: "backend" },
  "0662789b4e7bb7": { title: "Spring Boot启动流程？", directionId: "backend" },
  "0965697b7ac604": { title: "Spring Bean的作用域？", directionId: "backend" },
  "1a7bd9f9ff2fbb": { title: "Spring Cloud Alibaba核心组件？", directionId: "backend" },
  "0b21eb8dc5c58f": { title: "Sentinel的限流规则？", directionId: "backend" },
  "0ddfd2e02ff396": { title: "Redis缓存穿透、击穿、雪崩？", directionId: "backend" },
  "0ac149d5630740": { title: "MySQL的隔离级别？", directionId: "backend" },
  "0471d3745856ca": { title: "RabbitMQ的消息确认机制？", directionId: "backend" },
  "1f622b0ba5b256": { title: "RabbitMQ的核心概念？", directionId: "backend" },
  "0e517a3a022e40": { title: "MyBatis的延迟加载原理？", directionId: "backend" },
  "18c00450797286": { title: "MyBatis的缓存机制？", directionId: "backend" },
  "0b9f26f2c6ac6a": { title: "Dockerfile常用指令？", directionId: "backend" },
  "11ae206dfb5f98": { title: "Docker的核心概念？", directionId: "backend" },
  "14d4b3fc59f0cd": { title: "ElasticSearch的倒排索引？", directionId: "backend" },
  "0615ac47bb6957": { title: "ElasticSearch的核心概念？", directionId: "backend" },
  "023099281ec5a6": { title: "工厂模式与抽象工厂模式？", directionId: "backend" },
  "19fe4414794f60": { title: "策略模式的实现？", directionId: "backend" },
  "0df2ced0f0c797": { title: "微服务拆分的原则？", directionId: "backend" },
  "1253de79ca204a": { title: "如何处理分布式事务？", directionId: "backend" },
  "14bbb6a6d8121e": { title: "技术选型的方法论和原则是什么？", directionId: "backend" },
  "002dd62977de17": { title: "微服务框架如何选型？Spring Cloud vs Dubbo vs gRPC？", directionId: "backend" },
  "0d16df1bbe98c1": { title: "电子病历系统的特点？", directionId: "backend" },
  "1a3b3e4f463b1b": { title: "SPD物资管理平台的核心价值？", directionId: "backend" },
  "0e4f0e697c8132": { title: "工作中遇到过最难的问题是什么？如何解决的？", directionId: "backend" },
  "06d1ab35edf3c3": { title: "为什么离开上一家公司？", directionId: "backend" },
  "0542dbd5eb86db": { title: "你的职业规划是什么？", directionId: "backend" },
  "1624d7265c4404": { title: "你使用过哪些AI编程工具？如何利用它们提升开发效率？", directionId: "backend" },
  "1ad721ebe428f6": { title: "什么是Prompt Engineering？在Java开发中如何应用？", directionId: "backend" },
  "03de9230e92a32": { title: "GraalVM原生镜像是什么？Spring Boot如何支持？", directionId: "backend" },
  "0d73848d442001": { title: "虚拟线程（Virtual Thread）是什么？如何使用？", directionId: "backend" },
  "13f4861e1b8b69": { title: "什么是 Agent（智能体）", directionId: "ai" },
  "0bedbb77ff7611": { title: "Tool Calling 机制细节", directionId: "ai" },
  "18e3cce36c1a0b": { title: "你设置了最大 10 轮、180 秒、重复调用阈值 3、Token 20 万、成本 5000 分等多重终止条件。为什么不用单一的最大轮数？重复调用是怎么检测的？", directionId: "ai" },
  "0a35280dd84c96": { title: "模型幻觉出一个不存在的工具名、同轮某个工具超时、某工具返回超长文本、触发了需要审批的工具——分别怎么处理？", directionId: "ai" },
  "0a12a000a62fa3": { title: "多智能体的争议与反方观点（高分点）", directionId: "ai" },
  "070f33668ce9cb": { title: "选型决策树（直接背）", directionId: "ai" },
  "16a4429843d950": { title: "为什么用 RRF 做融合而不是把两路相似度分数加权？k=60 和 0.5/0.5 权重怎么理解？", directionId: "ai" },
  "1a85bffd329183": { title: "你的纯 Java BM25 词法索引是怎么实现的？CJK bigram 分词解决什么问题？", directionId: "ai" },
  "1a58cd64c17ae9": { title: "两种编排模式分别是什么？Supervisor 动态编排的完整链路讲一下。", directionId: "ai" },
  "11f7674ab70e85": { title: "为什么面试业务没有使用编排器而是直接调 AgentEngine？\"三级降级\"为什么改说\"两级\"？fallback-agent 为什么要强制配置？", directionId: "ai" },
  "18acff2d4ad055": { title: "Plan-and-Execute", directionId: "ai" },
  "13a7d599dde0d0": { title: "Debate / 辩论-角色扮演", directionId: "ai" },
  "19fe1bb2946e1e": { title: "Redis Stream 消费组模型是怎么工作的？为什么用它而不是 Kafka / RabbitMQ？", directionId: "ai" },
  "19a3ecd98a4654": { title: "为什么只有题库生成链路做了 `Future.get(timeout)` 任务级超时？看门狗为什么只把任务置 FAILED 而不重投？", directionId: "ai" },
  "1088c66c87e8e5": { title: "全链路八步", directionId: "ai" },
  "048dee16decf6b": { title: "进阶模式", directionId: "ai" },
  "0b8d100900bc87": { title: "StructuredOutputService` 的完整校验链路是什么？为什么说\"反馈式重试\"优于\"盲重试\"？", directionId: "ai" },
  "05bbd9404b6f70": { title: "模型输出带 Markdown 围栏、字段类型漂移（如数组变成字符串）、甚至整体解析失败，分别怎么兜底？为什么\"单条异常不拖垮整批\"只能部分成立？", directionId: "ai" },
  "091422fc57c572": { title: "是什么与核心矛盾", directionId: "ai" },
  "1dd7669a34a1d7": { title: "两个必知失效现象", directionId: "ai" },
  "0f9a91168cf89a": { title: "记忆流水线", directionId: "ai" },
  "0ff5d2285ab9f3": { title: "记忆分类（CoALA 2023 框架）", directionId: "ai" },
  "1280dd992a7eac": { title: "RBAC 的菜单与按钮级权限是怎么动态下发的？为什么菜单真源放在 SQL 种子表而不是能力目录？", directionId: "ai" },
  "1eb9cf38ef1af8": { title: "SA-Token 的租户上下文是怎么从登录传到请求再传到异步线程的？为什么不直接用 ORM 全局租户插件？", directionId: "ai" },
  "0fa893af65b01f": { title: "Agent 级工具权限（最小权限）", directionId: "ai" },
  "1b3276947b6f5c": { title: "A2A（Agent-to-Agent）", directionId: "ai" },
  "153e2d0cd190ac": { title: "分层安全要点", directionId: "ai" },
  "1c2db41b940da0": { title: "OWASP LLM Top 10（2025 版，必背）", directionId: "ai" },
  "1950edbfd8cdcc": { title: "指标体系", directionId: "ai" },
  "0ae10278501e24": { title: "LLM-as-Judge（必考 + 必考其坑）", directionId: "ai" },
  "1745320bd86b6a": { title: "性能与成本三维度", directionId: "ai" },
  "0d6287be73707d": { title: "限流、并发与幂等", directionId: "ai" },
  "076f09861c1e51": { title: "何时微调 vs RAG vs 提示", directionId: "ai" },
  "13fde0d9da0640": { title: "数据与方法要点", directionId: "ai" },
  "1424207382215c": { title: "架构与模块化", directionId: "ai" },
  "01a64b013ce04f": { title: "结构化输出\"三板斧\"（重要必答）", directionId: "ai" },
  "18ec0d410a7481": { title: "十维能力清单（S1–S11 速记）", directionId: "ai" },
  "1fee2845270254": { title: "十大固有技术难点（D1–D10 速记）", directionId: "ai" },
  "1291d29f49a746": { title: "STAR 框架（行为/项目题）", directionId: "ai" },
  "09556fad85e7e5": { title: "诚实边界（防击穿）", directionId: "ai" },
  "17a87186c6f6ee": { title: "微服务拆分的原则？", directionId: "scenario" },
  "02d4aad53af731": { title: "如何处理分布式事务？", directionId: "scenario" },
  "0badf048fbcbf0": { title: "技术选型的方法论和原则是什么？", directionId: "scenario" },
  "1e1374c83f921a": { title: "微服务框架如何选型？Spring Cloud vs Dubbo vs gRPC？", directionId: "scenario" },
  "1e2eee3a8df95c": { title: "工作中遇到过最难的问题是什么？如何解决的？", directionId: "scenario" },
  "00f00acb33ee69": { title: "你还有什么问题想问？", directionId: "scenario" },
  "0e61b1c428bfda": { title: "为什么离开上一家公司？", directionId: "scenario" }
}
/* ===== 遗留别名表结束 ===== */

/**
 * 标题归一化：用于「同一条目」的宽松匹配。
 *
 * 为什么归一化：同一道题在源文档里可能带编号前缀（「1. Vue 的生命周期？」）、
 * 行内代码标记或全角空格差异；直接比较原标题会把同一条目判成两条。
 * 归一化只做「去掉空白 + 转小写」，不改写任何可见文本。
 */
export function normalizeFavoriteTitle(title: string): string {
  return String(title ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase()
}

/**
 * 收藏解析结果。
 */
export interface ResolvedFavorites {
  /** 命中的条目：与当前目录中的条目一一对应，可直接渲染 */
  entries: KnowledgeEntry[]
  /**
   * 每条命中收藏的来源 ID。
   *
   * 为什么需要：ID 漂移后收藏里存的仍是旧 ID，而条目用的是新 ID。
   * 取消收藏必须删掉「旧 ID」这条记录，删新 ID 会变成「又收藏了一次」。
   */
  sourceIds: string[]
  /**
   * 失效的收藏：原始 entryId + 快照。
   * 这些收藏在当前目录里找不到对应条目（内容被移除或改名且标题也对不上）。
   */
  stale: Array<{ entryId: string; snapshot: FavoriteSnapshot | null }>
  /**
   * 失效收藏中可按标题找回的条目数。
   * 用于区分「内容确实没了」与「只是 ID 变了」两种提示口径。
   */
  recoveredCount: number
}

/**
 * 建立「方向 + 归一化标题」→ 条目的索引。
 *
 * 同一组合命中多个条目时保留第一个：解析产物已按方向 + 标题去重，
 * 冲突只可能来自用户态与目录同时存在同名的历史条目，取先出现的即可。
 * @param catalog - 当前生效目录
 * @returns 索引表；目录为 null 时返回空表
 */
export function buildTitleIndex(catalog: KnowledgeCatalog | null): Map<string, KnowledgeEntry> {
  const index = new Map<string, KnowledgeEntry>()
  if (!catalog) return index
  for (const entry of catalog.entries) {
    const title = normalizeFavoriteTitle(entry.title)
    if (!title) continue
    const key = `${entry.directionId ?? ''}|${title}`
    if (!index.has(key)) index.set(key, entry)
  }
  return index
}

/**
 * 解析收藏：把收藏 ID 对齐到当前目录的真实条目。
 *
 * 查找顺序：
 * 1. 按 entryId 直接命中当前目录 —— 最快且最精确；
 * 2. ID 未命中时按快照的「方向 + 标题」在当前目录里找回同一条目 —— 容忍 ID 漂移；
 * 3. 快照缺失时按内置遗留别名表（历史种子的 ID → 标题）找回 —— 覆盖本地上次升级前
 *    收藏的老用户：那些收藏没有快照，只能靠这份静态表自愈；
 * 4. 三条都不命中则判定为失效收藏，交由界面提示并允许用户清理。
 *
 * @param catalog - 当前生效目录；为 null 时全部收藏判为失效
 * @param favorites - 本地收藏的 entryId 列表
 * @param snapshots - entryId → 标题快照；旧版用户态可能没有此字段
 * @returns 解析结果：命中条目、失效收藏与可找回数量
 */
export function resolveFavorites(
  catalog: KnowledgeCatalog | null,
  favorites: string[],
  snapshots: Record<string, FavoriteSnapshot> = {}
): ResolvedFavorites {
  const entries: KnowledgeEntry[] = []
  const sourceIds: string[] = []
  const stale: ResolvedFavorites['stale'] = []
  const byId = new Map<string, KnowledgeEntry>()
  if (catalog) {
    for (const entry of catalog.entries) byId.set(entry.id, entry)
  }
  const titleIndex = buildTitleIndex(catalog)
  // 同一条目可能被多个 ID 命中（旧 ID 与新 ID 同时存在于收藏中），
  // 去重后只保留一条，保证计数与列表条目数严格一致。
  const seenEntryIds = new Set<string>()
  let recoveredCount = 0

  for (const entryId of favorites) {
    const direct = byId.get(entryId)
    if (direct) {
      if (!seenEntryIds.has(direct.id)) {
        seenEntryIds.add(direct.id)
        entries.push(direct)
        sourceIds.push(entryId)
      }
      continue
    }
    // ID 未命中：按快照或遗留别名表的「方向 + 标题」回退查找，容忍内容重新发布导致的 ID 变化。
    const snapshot = snapshots[entryId] ?? legacyAliasFor(entryId)
    const title = snapshot ? normalizeFavoriteTitle(snapshot.title) : ''
    const found = title
      ? titleIndex.get(`${snapshot?.directionId ?? ''}|${title}`)
      : undefined
    if (found) {
      if (!seenEntryIds.has(found.id)) {
        seenEntryIds.add(found.id)
        entries.push(found)
        sourceIds.push(entryId)
      }
      recoveredCount += 1
      continue
    }
    stale.push({ entryId, snapshot })
  }

  return { entries, stale, sourceIds, recoveredCount }
}

/**
 * 找出「同一条目在收藏里的所有 ID」：ID 漂移后旧 ID 与新 ID 可能同时存在于收藏中。
 *
 * 取消收藏必须整组删除，否则旧 ID 会留在收藏里，下次又「复活」成已收藏。
 * @param favorites - 本地收藏的 entryId 列表
 * @param entryId - 目标条目的当前 ID
 * @param snapshots - entryId → 标题快照
 * @param entry - 目标条目，用于按标题反查旧 ID
 * @returns 需要一并删除的 entryId 列表（目标 ID 一定包含在内）
 */
export function findFavoriteIdsForEntry(
  favorites: string[],
  entryId: string,
  snapshots: Record<string, FavoriteSnapshot>,
  entry: KnowledgeEntry
): string[] {
  const matched = favorites.filter((id) => id === entryId || isFavoriteEntry([id], snapshots, entry))
  return matched.length ? matched : [entryId]
}

/**
 * 查遗留别名表：把历史种子的条目 ID 映射回标题与方向。
 *
 * 为什么需要这张表：条目 ID 由「方向 + 源文件名 + 章节 + 标题」派生，源文件改名
 * （如 `1.前端.md` → `1.前端-增强版.md`）就会让全部 ID 变化。存量用户的收藏只存了
 * 老 ID 且没有快照，只能靠这张静态表按标题找回条目，否则收藏会整体「消失」。
 *
 * @param entryId - 收藏记录里的条目 ID
 * @returns 别名快照；不在表中时返回 null
 */
export function legacyAliasFor(entryId: string): FavoriteSnapshot | null {
  const alias = LEGACY_FAVORITE_ALIASES[entryId]
  if (!alias || typeof alias.title !== 'string' || !alias.title) return null
  return alias
}

/**
 * 找出收藏条目在当前目录里的失效 ID，用于「清理失效收藏」操作。
 * @param catalog - 当前生效目录
 * @param favorites - 本地收藏的 entryId 列表
 * @param snapshots - entryId → 标题快照
 * @returns 失效收藏的 entryId 列表
 */
export function findStaleFavoriteIds(
  catalog: KnowledgeCatalog | null,
  favorites: string[],
  snapshots: Record<string, FavoriteSnapshot> = {}
): string[] {
  return resolveFavorites(catalog, favorites, snapshots).stale.map((item) => item.entryId)
}

/**
 * 判断某个条目是否已被收藏。
 *
 * 口径与收藏页计数一致：先按 ID 命中，再按快照或遗留别名表回退，
 * 避免「详情页显示未收藏、收藏页却列着它」这类自相矛盾的状态。
 * @param favorites - 本地收藏的 entryId 列表
 * @param snapshots - entryId → 标题快照
 * @param entry - 待判断的条目
 * @returns 已收藏返回 true
 */
export function isFavoriteEntry(
  favorites: string[],
  snapshots: Record<string, FavoriteSnapshot>,
  entry: KnowledgeEntry
): boolean {
  if (favorites.includes(entry.id)) return true
  const title = normalizeFavoriteTitle(entry.title)
  if (!title) return false
  for (const entryId of favorites) {
    const snapshot = snapshots[entryId] ?? legacyAliasFor(entryId)
    if (!snapshot) continue
    if (normalizeFavoriteTitle(snapshot.title) !== title) continue
    // 方向未知时不按方向收窄，避免旧数据因方向缺失而漏判。
    if (!snapshot.directionId || !entry.directionId) return true
    if (snapshot.directionId === entry.directionId) return true
  }
  return false
}

/**
 * 生成收藏快照：写入收藏时调用，把标题与方向一并记录。
 * @param entry - 被收藏的条目
 * @returns 可直接写入 titleSnapshots 的快照
 */
export function buildFavoriteSnapshot(entry: KnowledgeEntry): FavoriteSnapshot {
  const snapshot: FavoriteSnapshot = { title: entry.title }
  if (entry.directionId) snapshot.directionId = entry.directionId as DirectionId
  return snapshot
}
