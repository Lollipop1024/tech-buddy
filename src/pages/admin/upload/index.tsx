import { View, Text, Button } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { SafeAreaTop, designStyles as ds } from '@/components/design'
import { importBundle } from '@/services/admin.api'
import styles from './index.module.scss'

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

  const choose = async () => {
    try {
      const res = await Taro.chooseMessageFile({ count: 1, type: 'file', extension: ['json'] })
      setFilePath(res.tempFiles[0].path)
    } catch {
      Taro.showToast({ title: '未选择文件', icon: 'none' })
    }
  }

  const submit = async () => {
    if (!filePath) {
      Taro.showToast({ title: '请先选择 bundle JSON', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      const content = Taro.getFileSystemManager().readFileSync(filePath, 'utf8') as string
      const bundle = JSON.parse(content)
      const res = await importBundle(bundle)
      if (res && res.success) {
        Taro.showToast({
          title: `导入成功 新增${res.data.added}/移除${res.data.removed}`,
          icon: 'success'
        })
        Taro.navigateTo({ url: '/pages/admin/documents/index' })
      } else {
        Taro.showToast({ title: (res && res.message) || '导入失败', icon: 'none' })
      }
    } catch {
      Taro.showToast({ title: '导入失败：文件非合法 bundle', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className={`${ds.page} ${styles.adminUpload}`}>
      <SafeAreaTop />
      <View className={ds.section}>
        <Text className={ds.sectionTitle}>导入题库 Bundle</Text>
      </View>
      <View className={ds.card}>
        <Text className={styles.title}>选择 admin-tool 导出的 bundle JSON</Text>
        <Text className={styles.hint}>
          由 admin-tool「下载 bundle JSON」后，从微信会话发送给管理员，再在此导入即可整包覆盖题库。
        </Text>
        <Button onClick={choose}>选择文件</Button>
        <Text className={styles.file}>{filePath ? filePath : '未选择'}</Text>
        <Button type='primary' disabled={busy} onClick={submit}>
          {busy ? '导入中…' : '导入'}
        </Button>
      </View>
    </View>
  )
}
