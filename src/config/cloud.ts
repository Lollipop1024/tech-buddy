/**
 * 云开发环境配置（集中管理，避免散落字面量；非敏感项，可进版本库）
 *
 * 环境说明：
 * - tech-buddy（微信体验版）为微信云开发环境，归属小程序 Marshmallow1024（wx64dfe9b78a74fea1），
 *   由微信开发者工具创建与管理，数据库为 NoSQL 文档库。
 * - 小程序 wx.cloud 只能调用自身 appid 名下的环境，因此必须使用本环境；
 *   腾讯云侧的 far-dragon 环境无法被小程序调用（两套账号体系），勿改回。
 * - admin 云函数需在开发者工具中部署到该环境（cloudfunctions/admin 右键上传）。
 */
export const CLOUD_ENV_ID = 'tech-buddy-d8geywwv03a755155'
