import { View, Text, Button, Input } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import AdminGate from '@/components/AdminGate'
import { SafeAreaTop, designStyles as ds } from '@/components/design'
import { uploadDocument } from '@/services/admin.api'
import styles from './index.module.scss'

export default function AdminUploadPage() {
  return (
    <AdminGate>
      <AdminUploadForm />
    </AdminGate>
  )
}

function AdminUploadForm() {
  const [docId, setDocId] = useState('')
  const [filePath, setFilePath] = useState('')
  const [busy, setBusy] = useState(false)

  const choose = async () => {
    try {
      const res = await Taro.chooseMessageFile({ count: 1, type: 'file', extension: ['md'] })
      setFilePath(res.tempFiles[0].path)
    } catch {
      Taro.showToast({ title: '未选择文件', icon: 'none' })
    }
  }

  const submit = async () => {
    if (!docId || !filePath) {
      Taro.showToast({ title: '请先选文件并填 docId', icon: 'none' })
      return
    }
    setBusy(true)
    try {
      const res = await uploadDocument(filePath, docId)
      Taro.showToast({ title: `上传成功 ${res.bytes} 字节`, icon: 'success' })
      Taro.navigateTo({ url: '/pages/admin/documents/index' })
    } catch {
      Taro.showToast({ title: '上传失败（单份 ≤1MB）', icon: 'none' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className={`${ds.page} ${styles.adminUpload}`}>
      <SafeAreaTop />
      <View className={ds.section}>
        <Text className={ds.sectionTitle}>上传文档</Text>
      </View>
      <View className={ds.card}>
        <Text className={styles.title}>上传面试题文档（.md）</Text>
        <Text className={styles.hint}>docId（英文/数字，唯一）：</Text>
        <Input
          className={styles.input}
          value={docId}
          onInput={(e) => setDocId(e.detail.value)}
          placeholder='例如 java-fullstack'
        />
        <Button onClick={choose}>选择文件</Button>
        <Text className={styles.file}>{filePath ? filePath : '未选择'}</Text>
        <Button type='primary' disabled={busy} onClick={submit}>
          {busy ? '上传中…' : '上传'}
        </Button>
      </View>
    </View>
  )
}
