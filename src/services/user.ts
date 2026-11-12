import Taro from '@tarojs/taro'

/**
 * 头像上传服务（编辑资料功能专用）。
 * 为什么独立成服务：头像二进制不适合走 callCloud 文本参数，云存储是小程序头像的标准归宿；
 * 上传失败（如 H5 未初始化云环境、配额超限）时降级为本地临时路径，保证编辑流程不中断。
 * @param tempPath - chooseImage 返回的本地临时文件路径
 * @returns 云存储 fileID；失败时为原临时路径
 */
export async function uploadAvatar(tempPath: string): Promise<string> {
  // H5 端无云存储直传能力，直接以临时路径预览（仅当前会话可见）
  if (process.env.TARO_ENV === 'h5') return tempPath
  try {
    const ext = tempPath.split('.').pop()?.toLowerCase() || 'png'
    const cloudPath = `avatars/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
    const res = await Taro.cloud.uploadFile({ cloudPath, filePath: tempPath })
    return res.fileID
  } catch (e) {
    console.warn('[user] avatar upload failed, fallback local temp', e)
    return tempPath
  }
}
