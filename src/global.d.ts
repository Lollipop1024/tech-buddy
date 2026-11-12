// 全局环境声明：CSS Module（*.module.scss）与全局样式（*.scss）的类型。
declare module '*.module.scss' {
  const classes: { readonly [key: string]: string }
  export default classes
}

declare module '*.scss' {
  const content: string
  export default content
}

// Pixso 画布导出的本地图片资源（svg 图标 / png 头像与封面）
declare module '*.svg' {
  const src: string
  export default src
}

declare module '*.png' {
  const src: string
  export default src
}
