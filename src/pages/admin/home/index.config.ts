// definePageConfig 为 Taro 编译期全局宏，无需 import。
// 该页必须有 index.config.ts：缺失时 Taro 会自动生成 .json，
// 其中的 usingComponents: { comp: '...' } 相对路径会按源码层级错误计算，
// 导致微信开发者工具报「Couldn't found the '../../../comp.json'」。
// 其余 admin 子页（upload/documents/questions/settings）均带此文件，故正常。
export default definePageConfig({
  navigationBarTitleText: '管理台'
})
