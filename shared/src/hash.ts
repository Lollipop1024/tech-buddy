/**
 * 同步字符串哈希（cyrb53）——浏览器 / Node 通用，替代 node:crypto。
 * 跨端共享的保真基准（sourceHash / contentHash）。契约只要求“稳定可复现”，
 * 不强制 sha256 长度；端上保真校验以字符串包含为主。
 * 权威源：tech-buddy/shared/src（scripts / apps/admin-tool / cloudfunctions/admin 共用）。
 */
export function cyrb53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0, ch = 0; i < str.length; i++) {
    ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const out = 4294967296 * (2097151 & h2) + (h1 >>> 0)
  return out.toString(16).padStart(14, '0')
}

/** 兼容别称，统一出口 */
export const sha256 = cyrb53
export const sha1 = (v: string) => cyrb53(v)
