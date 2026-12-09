// 用户态同步云函数契约：身份按服务端 openid 隔离、字段级合并、tombstone 防复活。
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const actions = require(path.join(import.meta.dirname, '../cloudfunctions/admin/actions/user-state.js'))

/**
 * 构造云数据库替身：每个集合独立存储，避免 users 与 user_knowledge_state 同 _id 冲突。
 * loggedIn=false 时不写 users 记录，用于验证「未登录不可云同步」的守卫。
 */
function fakeContext(openid = 'user-1', loggedIn = true, nicknameConsent = true) {
  const collections = new Map()
  const getStore = (name) => {
    if (!collections.has(name)) collections.set(name, new Map())
    return collections.get(name)
  }
  if (openid && loggedIn) {
    getStore('users').set(openid, { _id: openid, openid, nicknameConsent })
  }
  return {
    collections,
    docs: getStore('user_knowledge_state'),
    cloud: { getWXContext: () => ({ OPENID: openid }) },
    db: {
      collection: (name) => {
        const store = getStore(name)
        return {
          doc: (id) => ({
            get: async () => ({ data: store.get(id) || null }),
            set: async ({ data }) => { store.set(id, { ...data, _id: id }) },
            update: async ({ data }) => {
              if (store.has(id)) store.set(id, { ...store.get(id), ...data })
            }
          }),
          add: async ({ data }) => {
            if (!store.has(data._id)) store.set(data._id, data)
            return { _id: data._id }
          }
        }
      }
    },
    actions: { ensureCollections: async () => {} }
  }
}

/** 构造一条合法阅读记录 */
function record(updatedAt) {
  return {
    catalogKey: 'v1|库', ownerKey: 'user-1', entryId: 'e1',
    directionId: 'frontend', sectionId: 's1', sectionTitle: '章节',
    position: 1, total: 2, scrollTop: 10, updatedAt
  }
}

test('getUserState 未登录返回 null，登录后按 openid 隔离', async () => {
  const ctx = fakeContext('user-1')
  const saved = await actions.saveUserState({ state: { favorites: ['a'] } }, ctx)
  assert.equal(saved.success, true)

  const mine = await actions.getUserState({}, ctx)
  assert.deepEqual(mine.data.state.favorites, ['a'])

  const other = await actions.getUserState({}, fakeContext('user-2'))
  assert.equal(other.data.state, null)

  const anonymous = await actions.getUserState({}, fakeContext(''))
  assert.equal(anonymous.data.state, null)
})

test('未登录（users 无账户记录）时拒绝写入，读取回退空态', async () => {
  const anonymous = fakeContext('user-1', false)
  assert.equal((await actions.getUserState({}, anonymous)).data.state, null)
  await assert.rejects(
    () => actions.saveUserState({ state: { favorites: ['a'] } }, anonymous),
    /未登录/
  )
  assert.equal(anonymous.docs.size, 0, '未登录不得写入任何用户态文档')
})

test('已登录但跳过昵称授权时读取回退空态、写入被拒绝（手机号登录不受影响）', async () => {
  const skipped = fakeContext('user-1', true, false)
  assert.equal((await actions.getUserState({}, skipped)).data.state, null)
  await assert.rejects(
    () => actions.saveUserState({ state: { favorites: ['a'] } }, skipped),
    /请授权昵称后再同步/
  )
  assert.equal(skipped.docs.size, 0, '未授权账户不得写入任何用户态文档')

  // 手机号登录用户 nicknameConsent 恒为 true，同一守卫放行
  const phoneLogin = fakeContext('user-2', true, true)
  await actions.saveUserState({ state: { favorites: ['b'] } }, phoneLogin)
  assert.ok(phoneLogin.docs.has('user-2'))
})

test('saveUserState 忽略客户端传入的 ownerKey/openid，只用服务端身份', async () => {
  const ctx = fakeContext('user-1')
  await actions.saveUserState({
    ownerKey: 'attacker', openid: 'user-2',
    state: { favorites: ['x'], readingRecords: [record(1)] }
  }, ctx)
  assert.ok(ctx.docs.has('user-1'), '数据应写在服务端 openid 下')
  assert.ok(!ctx.docs.has('user-2'), '不应写入客户端伪造的 openid')
})

test('字段级合并：收藏并集、历史按 entryId、日历取最大值', async () => {
  const ctx = fakeContext()
  await actions.saveUserState({
    state: {
      favorites: ['a', 'b'],
      history: [{ entryId: 'e1', readAt: 100 }, { entryId: 'e2', readAt: 200 }],
      dailyReads: { '2026-11-30': 3 }
    }
  }, ctx)
  const merged = await actions.saveUserState({
    state: {
      favorites: ['b', 'c'],
      history: [{ entryId: 'e1', readAt: 300 }],
      dailyReads: { '2026-11-30': 5, '2026-12-01': 1 }
    }
  }, ctx)
  const state = merged.data.state
  assert.deepEqual(state.favorites.sort(), ['a', 'b', 'c'])
  assert.equal(state.history.find((item) => item.entryId === 'e1').readAt, 300)
  assert.equal(state.history.length, 2)
  assert.equal(state.dailyReads['2026-11-30'], 5)
  assert.equal(state.dailyReads['2026-12-01'], 1)
})

test('阅读记录按 ownerKey+catalogKey 保留最新，上限 8', async () => {
  const ctx = fakeContext()
  for (let i = 1; i <= 10; i += 1) {
    await actions.saveUserState({
      state: { readingRecords: [{ ...record(i), catalogKey: `v1|库${i}` }] }
    }, ctx)
  }
  const state = (await actions.getUserState({}, ctx)).data.state
  assert.equal(state.readingRecords.length, 8)
  assert.equal(state.readingRecords[0].updatedAt, 10, '应按更新时间保留最新 8 条')
})

test('tombstone 阻止清空前的历史被旧设备复活', async () => {
  const ctx = fakeContext()
  // 设备 A：清空历史，写入 tombstone 与空历史
  await actions.saveUserState({
    state: { history: [], dailyReads: {}, historyClearedAt: 1000 }
  }, ctx)
  // 设备 B：用清空前的旧快照同步，旧记录应被 tombstone 过滤
  const merged = await actions.saveUserState({
    state: {
      history: [{ entryId: 'old', readAt: 500 }],
      dailyReads: { '2026-01-01': 9 },
      historyClearedAt: 0
    }
  }, ctx)
  const state = merged.data.state
  assert.equal(state.history.length, 0, '清空前的历史不应复活')
  assert.equal(state.dailyReads['2026-01-01'], undefined, '清空前的日历不应复活')
  assert.equal(state.historyClearedAt, 1000)
})

test('mergeStates 是纯函数，不修改入参', () => {
  const local = { favorites: ['a'], history: [], readingRecords: [], dailyReads: {}, historyClearedAt: 0 }
  const remote = { favorites: ['b'], history: [], readingRecords: [], dailyReads: {}, historyClearedAt: 0 }
  const snapshot = JSON.stringify([local, remote])
  actions.mergeStates(local, remote)
  assert.equal(JSON.stringify([local, remote]), snapshot)
})
