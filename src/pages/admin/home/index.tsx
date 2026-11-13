import { View, Text } from '@tarojs/components'
import Taro from '@tarojs/taro'
import AdminGate from '@/components/AdminGate'
import { Icon, SafeAreaTop, designStyles as ds } from '@/components/design'
import styles from './index.module.scss'

/**
 * 管理台聚合页（pages/admin/home/index）：「我的 → 更多服务 → 管理台」的统一入口。
 * 集中展示三个管理模块，每个模块跳转对应独立分包页；视觉沿用主包 ds 设计 token（与画布一致）。
 * 源码目录刻意保持为 src/pages/admin/home/index.tsx（即 <分包根>/<页名>/index.tsx），
 * 不要再在 home 下多套一层 index/ 子目录，否则 Taro 按源码层级计算 usingComponents
 * 相对路径会多算一级，产物里 comp 引用变成 '../../../../comp' 越过 dist 找不到 comp.json。
 */
interface AdminModule {
  /** 模块唯一标识，用作列表 key */
  key: string
  /** 模块标题 */
  title: string
  /** 模块一句话说明 */
  desc: string
  /** 图标资源名（见 src/assets/icons.ts） */
  icon: string
  /** 点击进入的独立分包页路由 */
  url: string
}

const MODULES: AdminModule[] = [
  { key: 'upload', title: '上传文档', desc: '上传并解析 .md 题库', icon: 'upload.svg', url: '/pages/admin/upload/index' },
  { key: 'documents', title: '文档管理', desc: '查看 / 发布 / 下架题库', icon: 'filequestion.svg', url: '/pages/admin/documents/index' },
  { key: 'questions', title: '题目配置', desc: '切换题型 / 上下架题目', icon: 'listchecks.svg', url: '/pages/admin/questions/index' },
  { key: 'settings', title: '练习设置', desc: '每日刷题 / 开始练习条数', icon: 'settings.svg', url: '/pages/admin/settings/index' }
]

export default function AdminHubPage() {
  /** 进入具体模块：分包内 navigateTo，沿用 AdminGate 鉴权链路 */
  const go = (url: string): void => {
    void Taro.navigateTo({ url })
  }

  return (
    <AdminGate>
      <View className={`${ds.page} ${styles.page}`}>
        <SafeAreaTop />
        <View className={ds.section}>
          <Text className={ds.sectionTitle}>管理台</Text>
        </View>
        <Text className={styles.subtitle}>管理员专用 · 面试题库维护</Text>
        <View className={styles.list}>
          {MODULES.map((m) => (
            <View key={m.key} className={styles.card} onClick={() => go(m.url)}>
              <View className={`${ds.iconTile} ${ds.iconTileRound}`}>
                <Icon name={m.icon} className={ds.icon} />
              </View>
              <View className={styles.info}>
                <Text className={styles.title}>{m.title}</Text>
                <Text className={styles.desc}>{m.desc}</Text>
              </View>
              <Icon name='chevronright.svg' className={ds.chevron} />
            </View>
          ))}
        </View>
      </View>
    </AdminGate>
  )
}
