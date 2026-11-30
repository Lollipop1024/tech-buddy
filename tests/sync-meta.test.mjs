// 同步配置纯逻辑测试：档位切换、到期判断、失败退避与相对时间格式化。
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SYNC_INTERVALS,
  defaultSyncMeta,
  isAutoSyncDue,
  nextRetryAt,
  normalizeSyncMeta,
  withDirty,
  withEnabled,
  withInterval
} from '../src/utils/sync-meta.ts'
import { formatRelativeTime, formatUntilTime } from '../src/utils/sync-format.ts'

const HOUR = 60 * 60 * 1000

test('默认配置：关闭、6 小时、从未同步', () => {
  const meta = defaultSyncMeta()
  assert.equal(meta.enabled, false)
  assert.equal(meta.intervalMs, 6 * HOUR)
  assert.equal(meta.lastSyncedAt, null)
  assert.equal(meta.nextSyncAt, null)
  assert.equal(meta.dirty, false)
})

test('档位包含 1/6/24 小时三档', () => {
  assert.deepEqual(SYNC_INTERVALS.map((item) => item.value), [HOUR, 6 * HOUR, 24 * HOUR])
  assert.deepEqual(SYNC_INTERVALS.map((item) => item.label), ['1 小时', '6 小时', '24 小时'])
})

test('开启同步重置下次时间但不立即同步，关闭清空下次时间保留 dirty', () => {
  const now = 1_000_000
  const opened = withEnabled({ ...defaultSyncMeta(), dirty: true }, true, now)
  assert.equal(opened.enabled, true)
  assert.equal(opened.nextSyncAt, now + 6 * HOUR)
  assert.equal(opened.dirty, true)
  assert.equal(isAutoSyncDue(opened, now), false, '刚开启时不应立即同步')
  assert.equal(isAutoSyncDue(opened, now + 6 * HOUR), true, '到期且有 dirty 时应同步')

  const closed = withEnabled(opened, false, now)
  assert.equal(closed.enabled, false)
  assert.equal(closed.nextSyncAt, null)
  assert.equal(closed.dirty, true, '关闭不应丢未上传变更')
})

test('切换档位立即重置下次同步，不改最后同步时间', () => {
  const now = 2_000_000
  const base = { ...defaultSyncMeta(), enabled: true, lastSyncedAt: now - HOUR, nextSyncAt: now + HOUR }
  const changed = withInterval(base, 24 * HOUR, now)
  assert.equal(changed.intervalMs, 24 * HOUR)
  assert.equal(changed.nextSyncAt, now + 24 * HOUR)
  assert.equal(changed.lastSyncedAt, base.lastSyncedAt)
  assert.equal(withInterval(base, 999, now), base, '非法档位原样返回')
})

test('isAutoSyncDue 三条件缺一不可', () => {
  const now = 3_000_000
  const base = { ...defaultSyncMeta(), enabled: true, dirty: true, nextSyncAt: now - 1 }
  assert.equal(isAutoSyncDue(base, now), true)
  assert.equal(isAutoSyncDue({ ...base, enabled: false }, now), false)
  assert.equal(isAutoSyncDue({ ...base, dirty: false }, now), false)
  assert.equal(isAutoSyncDue({ ...base, nextSyncAt: null }, now), false)
  assert.equal(isAutoSyncDue({ ...base, nextSyncAt: now + 1 }, now), false, '未到期不触发')
})

test('dirty 标记幂等', () => {
  const meta = defaultSyncMeta()
  const dirty = withDirty(meta)
  assert.equal(dirty.dirty, true)
  assert.equal(withDirty(dirty), dirty, '重复标记返回同一对象')
})

test('失败退避 1/5/15 分钟，超过上限返回 null', () => {
  const now = 5_000_000
  assert.equal(nextRetryAt(1, now), now + 60 * 1000)
  assert.equal(nextRetryAt(2, now), now + 5 * 60 * 1000)
  assert.equal(nextRetryAt(3, now), now + 15 * 60 * 1000)
  assert.equal(nextRetryAt(4, now), null)
  assert.equal(nextRetryAt(0, now), null)
})

test('normalizeSyncMeta 对坏数据逐项回退', () => {
  const meta = normalizeSyncMeta({
    enabled: 'yes', intervalMs: 999, lastSyncedAt: 'bad',
    dirty: 1, status: 'unknown', retryCount: -2
  })
  assert.equal(meta.enabled, false)
  assert.equal(meta.intervalMs, 6 * HOUR)
  assert.equal(meta.lastSyncedAt, null)
  assert.equal(meta.dirty, false)
  assert.equal(meta.status, 'idle')
  assert.equal(meta.retryCount, -2, '数字原样保留，由业务侧决定合法性')
  assert.deepEqual(normalizeSyncMeta('bad'), defaultSyncMeta())
})

test('相对时间格式化覆盖边界', () => {
  const now = 1_000_000_000_000
  assert.equal(formatRelativeTime(null, now), '')
  assert.equal(formatRelativeTime(now - 10_000, now), '刚刚')
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5 分钟前')
  assert.equal(formatRelativeTime(now - 3 * HOUR, now), '3 小时前')
  assert.equal(formatRelativeTime(now - 2 * 24 * HOUR, now), '2 天前')
  assert.equal(formatUntilTime(null, now), '')
  assert.equal(formatUntilTime(now + 30_000, now), '即将同步')
  assert.equal(formatUntilTime(now + 45 * 60_000, now), '约 45 分钟后')
  assert.equal(formatUntilTime(now + 5 * HOUR, now), '约 5 小时后')
  assert.equal(formatUntilTime(now + 2 * 24 * HOUR, now), '约 2 天后')
})
