import { LRUCache } from '@/dataStructure/LRUCache'
import type { LRUEvictContext } from '@/dataStructure/LRUCache'
import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('lRUCache', () => {
  let cache: LRUCache<number, string>

  beforeEach(() => {
    cache = new LRUCache<number, string>(3)
  })

  it('should set and get values correctly', () => {
    cache.set(1, 'a')
    cache.set(2, 'b')
    expect(cache.get(1)).toBe('a')
    expect(cache.get(2)).toBe('b')
  })

  it('should update the order of keys based on usage', () => {
    cache.set(1, 'a')
    cache.set(2, 'b')
    cache.set(3, 'c')
    cache.get(1)
    cache.set(4, 'd')

    expect(cache.get(1)).toBe('a')
    expect(cache.get(2)).toBeUndefined()
    expect(cache.get(3)).toBe('c')
    expect(cache.get(4)).toBe('d')
  })

  it('should evict the least recently used item when cache is full', () => {
    cache.set(1, 'a')
    cache.set(2, 'b')
    cache.set(3, 'c')
    cache.set(4, 'd')
    expect(cache.get(1)).toBeUndefined()
    expect(cache.get(2)).toBe('b')
    expect(cache.get(3)).toBe('c')
    expect(cache.get(4)).toBe('d')
  })

  it('should evict a falsy key', () => {
    cache = new LRUCache<number, string>(2)
    cache.set(0, 'zero')
    cache.set(1, 'one')
    cache.set(2, 'two')

    expect(cache.size).toBe(2)
    expect(cache.has(0)).toBe(false)
  })

  it('should refresh recency for a falsy value', () => {
    cache = new LRUCache<number, string>(2)
    cache.set(1, '')
    cache.set(2, 'two')
    cache.get(1)
    cache.set(3, 'three')

    expect(cache.has(1)).toBe(true)
    expect(cache.has(2)).toBe(false)
  })

  it('should handle maxLen of 0', () => {
    const zeroLenCache = new LRUCache<number, string>(0)
    zeroLenCache.set(1, 'a')
    expect(zeroLenCache.get(1)).toBeUndefined()
  })

  it('should handle negative maxLen', () => {
    const negativeLenCache = new LRUCache<number, string>(-1)
    negativeLenCache.set(1, 'a')
    expect(negativeLenCache.get(1)).toBeUndefined()
  })

  it('should handle deleting non-existent keys', () => {
    cache.delete(1)
    expect(cache.get(1)).toBeUndefined()
  })

  it('should handle deleting and re-adding keys', () => {
    cache.set(1, 'a')
    cache.delete(1)
    cache.set(1, 'b')
    expect(cache.get(1)).toBe('b')
  })

  it('should handle getting non-existent keys', () => {
    expect(cache.get(1)).toBeUndefined()
  })

  it('should handle setting and getting multiple keys', () => {
    cache.set(1, 'a')
    cache.set(2, 'b')
    cache.set(3, 'c')
    expect(cache.get(1)).toBe('a')
    expect(cache.get(2)).toBe('b')
    expect(cache.get(3)).toBe('c')
  })

  it('should handle setting and getting the same key multiple times', () => {
    cache.set(1, 'a')
    expect(cache.get(1)).toBe('a')
    cache.set(1, 'b')
    expect(cache.get(1)).toBe('b')
    cache.set(1, 'c')
    expect(cache.get(1)).toBe('c')
  })

  describe('构造配置与兼容性', () => {
    it('无参构造默认容量为 Infinity', () => {
      const unbounded = new LRUCache<string, number>()
      expect(unbounded.maxSize).toBe(Infinity)

      unbounded.set('a', 1)
      unbounded.set('b', 2)
      unbounded.set('c', 3)
      expect(unbounded.size).toBe(3)
    })

    it('支持 options 对象构造与 (maxSize, options) 双参构造', () => {
      const evictedA: string[] = []
      const cacheA = new LRUCache<string, number>({
        maxSize: 2,
        onEvict: ({ key }) => evictedA.push(key),
      })
      cacheA.set('a', 1).set('b', 2).set('c', 3)
      expect(evictedA).toEqual(['a'])

      const evictedB: string[] = []
      const cacheB = new LRUCache<string, number>(2, {
        onEvict: ({ key }) => evictedB.push(key),
      })
      cacheB.set('x', 1).set('y', 2).set('z', 3)
      expect(evictedB).toEqual(['x'])
    })

    it('规范化 maxSize 并拒绝 NaN', () => {
      expect(new LRUCache(2.9).maxSize).toBe(2)
      expect(new LRUCache(-5).maxSize).toBe(0)
      expect(new LRUCache(Infinity).maxSize).toBe(Infinity)
      expect(() => new LRUCache(Number.NaN)).toThrow(RangeError)
      expect(() => new LRUCache({ maxSize: Number.NaN })).toThrow(RangeError)
    })

    it('正确处理 undefined 与 NaN 作为 Map 键', () => {
      const c = new LRUCache<unknown, string>({
        maxSize: 1,
        canEvict: ({ key }) => key !== 'locked',
      })
      c.set('locked', 'v1')
      c.set(undefined, 'v2')
      expect(c.has(undefined)).toBe(true)
      expect(c.peek(undefined)).toBe('v2')

      c.set(Number.NaN, 'v3')
      expect(c.has(undefined)).toBe(false)
      expect(c.peek(Number.NaN)).toBe('v3')
    })
  })

  describe('peek、touch 与 set 控制选项', () => {
    it('peek 读取值但不刷新 LRU 顺序', () => {
      const c = new LRUCache<string, number>(2)
      c.set('a', 0).set('b', 1)

      expect(c.peek('a')).toBe(0)
      expect(c.peek('missing')).toBeUndefined()

      c.set('c', 2)
      expect(c.has('a')).toBe(false)
      expect(Array.from(c.keys())).toEqual(['b', 'c'])
    })

    it('touch 仅刷新已存在键的顺序，不存在时返回 false', () => {
      const c = new LRUCache<string, number>(2)
      c.set('a', 1).set('b', 2)

      expect(c.touch('missing')).toBe(false)
      expect(c.size).toBe(2)

      expect(c.touch('a')).toBe(true)
      c.set('c', 3)
      expect(Array.from(c.keys())).toEqual(['a', 'c'])
    })

    it('set(..., { touch: false }) 原地更新值且不刷新 LRU 顺序', () => {
      const c = new LRUCache<string, number>(2)
      c.set('a', 1).set('b', 2)

      c.set('a', 100, { touch: false })
      expect(c.peek('a')).toBe(100)
      expect(Array.from(c.keys())).toEqual(['a', 'b'])

      c.set('c', 3)
      expect(c.has('a')).toBe(false)
      expect(Array.from(c.keys())).toEqual(['b', 'c'])
    })

    it('set(..., { evict: false }) 与 autoEvict: false 支持延迟到 prune 统一淘汰', () => {
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        autoEvict: false,
        onEvict: ({ key }) => evicted.push(key),
      })

      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)
      expect(c.size).toBe(4)
      expect(evicted).toEqual([])

      expect(c.prune()).toBe(2)
      expect(evicted).toEqual(['a', 'b'])
      expect(Array.from(c.keys())).toEqual(['c', 'd'])

      /** 单次写入也可临时跳过淘汰 */
      const c2 = new LRUCache<string, number>(2)
      c2.set('a', 1).set('b', 2).set('c', 3, { evict: false })
      expect(c2.size).toBe(3)
      expect(c2.prune()).toBe(1)
      expect(Array.from(c2.keys())).toEqual(['b', 'c'])
    })
  })

  describe('canEvict 保护与软上限', () => {
    it('跳过受保护的最旧条目并淘汰次旧条目，不改变受保护条目顺序', () => {
      const locked = new Set(['a'])
      const evicted: LRUEvictContext<string, number>[] = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        canEvict: ({ key }) => !locked.has(key),
        onEvict: (ctx) => evicted.push(ctx),
      })

      c.set('a', 1).set('b', 2).set('c', 3)

      expect(Array.from(c.keys())).toEqual(['a', 'c'])
      expect(evicted).toEqual([{ key: 'b', value: 2, reason: 'capacity' }])
    })

    it('全部条目都受保护时允许暂时超过 maxSize，解除保护后可由 prune 回收', () => {
      const locked = new Set(['a', 'b'])
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        canEvict: ({ key }) => !locked.has(key),
        onEvict: ({ key }) => evicted.push(key),
      })

      c.set('a', 1).set('b', 2)
      /** maxSize > 0 时，不会在 set('c') 当次立刻把刚写入的 'c' 淘汰 */
      c.set('c', 3)
      expect(Array.from(c.keys())).toEqual(['a', 'b', 'c'])
      expect(evicted).toEqual([])

      /** 再写入 'd' 时，可淘汰未被锁定的 'c' */
      c.set('d', 4)
      expect(Array.from(c.keys())).toEqual(['a', 'b', 'd'])
      expect(evicted).toEqual(['c'])

      /** 解除 'a' 的保护后，prune 按 LRU 顺序回收 'a' */
      locked.delete('a')
      expect(c.prune()).toBe(1)
      expect(Array.from(c.keys())).toEqual(['b', 'd'])
      expect(evicted).toEqual(['c', 'a'])
    })

    it('maxSize 为 0 且条目受保护时保留该条目；未受保护时立即淘汰', () => {
      const locked = new Set(['keep'])
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 0,
        canEvict: ({ key }) => !locked.has(key),
        onEvict: ({ key }) => evicted.push(key),
      })

      c.set('keep', 1)
      c.set('drop', 2)

      expect(Array.from(c.keys())).toEqual(['keep'])
      expect(evicted).toEqual(['drop'])
    })
  })

  describe('onEvict 通知边界', () => {
    it('onEvict 触发时条目已从 Map 删除，且显式 delete / clear / 同键覆写不触发 onEvict', () => {
      const events: Array<{ key: string; value: number; reason: string; existsInCache: boolean }> = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        canEvict: () => false,
        onEvict: ({ key, value, reason }) => {
          events.push({ key, value, reason, existsInCache: c.has(key) })
        },
      })

      c.set('a', 1).set('a', 2)
      expect(c.delete('a')).toBe(true)
      c.set('b', 3)
      c.clear()
      expect(events).toEqual([])

      const c2 = new LRUCache<string, number>({
        maxSize: 1,
        onEvict: ({ key, value, reason }) => {
          events.push({ key, value, reason, existsInCache: c2.has(key) })
        },
      })
      c2.set('x', 10).set('y', 20)
      expect(events).toEqual([
        { key: 'x', value: 10, reason: 'capacity', existsInCache: false },
      ])
    })
  })

  describe('setMaxSize 与 prune', () => {
    it('setMaxSize 更新上限并按需立即淘汰', () => {
      const evicted: LRUEvictContext<string, number>[] = []
      const c = new LRUCache<string, number>({
        maxSize: 4,
        onEvict: (ctx) => evicted.push(ctx),
      })

      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)

      expect(c.setMaxSize(2)).toBe(2)
      expect(c.maxSize).toBe(2)
      expect(Array.from(c.keys())).toEqual(['c', 'd'])
      expect(evicted).toEqual([
        { key: 'a', value: 1, reason: 'capacity' },
        { key: 'b', value: 2, reason: 'capacity' },
      ])

      expect(c.setMaxSize(1, { evict: false })).toBe(0)
      expect(c.maxSize).toBe(1)
      expect(c.size).toBe(2)
      expect(c.prune()).toBe(1)
      expect(Array.from(c.keys())).toEqual(['d'])
    })

    it('prune({ maxSize }) 临时收缩但不修改实例 maxSize', () => {
      const c = new LRUCache<string, number>(5)
      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)

      expect(c.prune({ maxSize: 2 })).toBe(2)
      expect(c.maxSize).toBe(5)
      expect(Array.from(c.keys())).toEqual(['c', 'd'])
    })

    it('prune({ shouldEvict }) 按自定义条件清理并遵守 canEvict，不额外触发容量淘汰', () => {
      const locked = new Set(['b'])
      const evicted: LRUEvictContext<string, { idleMs: number }>[] = []
      const c = new LRUCache<string, { idleMs: number }>({
        maxSize: 1,
        autoEvict: false,
        canEvict: ({ key }) => !locked.has(key),
        onEvict: (ctx) => evicted.push(ctx),
      })

      c.set('a', { idleMs: 100 })
      c.set('b', { idleMs: 1000 })
      c.set('c', { idleMs: 900 })

      const count = c.prune({
        shouldEvict: ({ value }) => value.idleMs >= 500,
      })

      expect(count).toBe(1)
      expect(evicted).toEqual([{ key: 'c', value: { idleMs: 900 }, reason: 'prune' }])
      /** 未显式传 maxSize 时，未命中的 'a' 不会被容量阶段误删 */
      expect(Array.from(c.keys())).toEqual(['a', 'b'])
    })

    it('prune 同时传 shouldEvict 与 maxSize 时先按条件再按容量淘汰', () => {
      const evicted: LRUEvictContext<string, { expired: boolean }>[] = []
      const c = new LRUCache<string, { expired: boolean }>({
        maxSize: 5,
        onEvict: (ctx) => evicted.push(ctx),
      })

      c.set('a', { expired: false })
      c.set('b', { expired: false })
      c.set('c', { expired: true })
      c.set('d', { expired: false })

      const count = c.prune({
        shouldEvict: ({ value }) => value.expired,
        maxSize: 2,
      })

      expect(count).toBe(2)
      expect(evicted).toEqual([
        { key: 'c', value: { expired: true }, reason: 'prune' },
        { key: 'a', value: { expired: false }, reason: 'capacity' },
      ])
      expect(Array.from(c.keys())).toEqual(['b', 'd'])
    })

    it('prune({ maxEvictions }) 支持分片上限并校验 NaN', () => {
      const c = new LRUCache<string, number>({ maxSize: 1, autoEvict: false })
      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)

      expect(c.prune({ maxEvictions: 0 })).toBe(0)
      expect(c.prune({ maxEvictions: -2 })).toBe(0)
      expect(() => c.prune({ maxEvictions: Number.NaN })).toThrow(RangeError)

      expect(c.prune({ maxEvictions: 2 })).toBe(2)
      expect(Array.from(c.keys())).toEqual(['c', 'd'])

      expect(c.prune({ maxEvictions: 2 })).toBe(1)
      expect(Array.from(c.keys())).toEqual(['d'])
    })
  })

  describe('回调抛错与重入修改安全性', () => {
    it('canEvict 抛错时不删除该条目，且不锁死后续操作', () => {
      let shouldThrow = true
      const c = new LRUCache<string, number>({
        maxSize: 2,
        canEvict: ({ key }) => {
          if (shouldThrow && key === 'a') {
            throw new Error('canEvict boom')
          }
          return true
        },
      })

      c.set('a', 1).set('b', 2)
      expect(() => c.set('c', 3)).toThrow('canEvict boom')
      /** 'a' 未被删除，'c' 已写入 */
      expect(Array.from(c.keys())).toEqual(['a', 'b', 'c'])

      /** 锁已释放，恢复正常后可继续淘汰 */
      shouldThrow = false
      expect(c.prune()).toBe(1)
      expect(Array.from(c.keys())).toEqual(['b', 'c'])
    })

    it('onEvict 抛错时已删条目不会重复淘汰，后续未通知条目保留在缓存中', () => {
      const notified: string[] = []
      let shouldThrow = true
      const c = new LRUCache<string, number>({
        maxSize: 1,
        autoEvict: false,
        onEvict: ({ key }) => {
          notified.push(key)
          if (shouldThrow && key === 'a') {
            throw new Error('onEvict boom')
          }
        },
      })

      c.set('a', 1).set('b', 2).set('c', 3)
      expect(() => c.prune()).toThrow('onEvict boom')

      /** 'a' 已删除，但 'b' 与 'c' 尚未删除，不会漏通知 */
      expect(Array.from(c.keys())).toEqual(['b', 'c'])
      expect(notified).toEqual(['a'])

      shouldThrow = false
      expect(c.prune()).toBe(1)
      expect(Array.from(c.keys())).toEqual(['c'])
      expect(notified).toEqual(['a', 'b'])
    })

    it('onEvict 中重新写回被淘汰的键或持续写入新键，不会发生无限循环或爆栈', () => {
      let seq = 0
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        onEvict: ({ key, value }) => {
          evicted.push(key)
          if (key === 'a') {
            /** 恢复刚被淘汰的键 */
            c.set(key, value)
          }
          else {
            /** 每次淘汰都插入一个全新键 */
            c.set(`new:${++seq}`, seq)
          }
        },
      })

      c.set('a', 1).set('b', 2)
      c.set('c', 3)

      /** 最多只处理本轮原有非豁免键 ('a', 'b')，必然终止 */
      expect(evicted).toEqual(['a', 'b'])
      expect(c.has('a')).toBe(true)
      expect(c.has('c')).toBe(true)
      expect(c.has('new:1')).toBe(true)
    })

    it('onEvict 中插入一次兜底键时，外层循环仍会继续淘汰其他原有键收敛到 maxSize', () => {
      const evicted: string[] = []
      let insertedFallback = false
      const c = new LRUCache<string, number>({
        maxSize: 2,
        autoEvict: false,
        onEvict: ({ key }) => {
          evicted.push(key)
          if (!insertedFallback) {
            insertedFallback = true
            c.set('fallback', 999)
          }
        },
      })

      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)
      expect(c.prune()).toBe(3)
      expect(evicted).toEqual(['a', 'b', 'c'])
      expect(Array.from(c.keys())).toEqual(['d', 'fallback'])
    })

    it('onEvict 中级联 delete 或 clear 时，不会过度淘汰或重复通知', () => {
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        autoEvict: false,
        onEvict: ({ key }) => {
          evicted.push(key)
          if (key === 'a') {
            c.delete('b')
          }
        },
      })

      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)
      expect(c.prune()).toBe(1)
      expect(evicted).toEqual(['a'])
      expect(Array.from(c.keys())).toEqual(['c', 'd'])

      const evicted2: string[] = []
      const c2 = new LRUCache<string, number>({
        maxSize: 1,
        autoEvict: false,
        onEvict: ({ key }) => {
          evicted2.push(key)
          c2.clear()
        },
      })
      c2.set('x', 1).set('y', 2).set('z', 3)
      expect(c2.prune()).toBe(1)
      expect(evicted2).toEqual(['x'])
      expect(c2.size).toBe(0)
    })

    it('onEvict 中嵌套调用 prune 返回 0，调用 setMaxSize 生效于当前收敛循环', () => {
      let nestedPruneResult = -1
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 2,
        onEvict: ({ key }) => {
          evicted.push(key)
          if (key === 'a') {
            nestedPruneResult = c.prune()
            c.setMaxSize(1)
          }
        },
      })

      c.set('a', 1).set('b', 2).set('c', 3)
      expect(nestedPruneResult).toBe(0)
      expect(evicted).toEqual(['a', 'b'])
      expect(Array.from(c.keys())).toEqual(['c'])
    })

    it('canEvict 内删改当前键或重排其他键时保持安全一致', () => {
      const evicted: string[] = []
      const c = new LRUCache<string, number>({
        maxSize: 1,
        autoEvict: false,
        canEvict: ({ key }) => {
          if (key === 'a') {
            c.delete('a')
            return true
          }
          if (key === 'b') {
            c.set('b', 200)
            return true
          }
          if (key === 'c') {
            c.get('d')
            return true
          }
          return true
        },
        onEvict: ({ key }) => evicted.push(key),
      })

      c.set('a', 1).set('b', 2).set('c', 3).set('d', 4)
      expect(c.prune()).toBe(2)
      /** 'a' 被 canEvict 自己 delete -> 不触发 onEvict；'b' 被重写入 -> 本轮豁免；'c' 和 'd' 正常淘汰，留下 'b' */
      expect(evicted).toEqual(['c', 'd'])
      expect(Array.from(c.entries())).toEqual([['b', 200]])
    })
  })

  describe('典型实体表 GC 场景集成验证', () => {
    it('外部实体表与 LRU 协同：受保护实体不淘汰、内部静默更新不污染顺序、gcTime 定期回收', () => {
      interface RowMeta {
        lastAccessAt: number
        unusedSince?: number
      }

      const entityStore = new Map<string, { title: string }>()
      const editingKeys = new Set<string>(['row:1'])
      const releaseLog = vi.fn()

      const accessOrder = new LRUCache<string, RowMeta>({
        maxSize: 2,
        canEvict: ({ key }) => !editingKeys.has(key),
        onEvict: ({ key, reason }) => {
          entityStore.delete(key)
          releaseLog(key, reason)
        },
      })

      const putRow = (id: string, title: string, now: number) => {
        entityStore.set(id, { title })
        accessOrder.set(id, { lastAccessAt: now })
      }

      putRow('row:1', '编辑中', 100)
      putRow('row:2', '列表项', 200)
      /** 后台标记 row:2 进入闲置，不污染 LRU 顺序 */
      const meta2 = accessOrder.peek('row:2')!
      accessOrder.set('row:2', { ...meta2, unusedSince: 300 }, { touch: false })

      /** 写入 row:3：row:1 受保护跳过，淘汰 row:2 */
      putRow('row:3', '新卡片', 400)
      expect(entityStore.has('row:1')).toBe(true)
      expect(entityStore.has('row:2')).toBe(false)
      expect(entityStore.has('row:3')).toBe(true)
      expect(releaseLog).toHaveBeenCalledWith('row:2', 'capacity')

      /** row:1 结束编辑并标记闲置，定时 GC 按 gcTime=500 回收 */
      editingKeys.delete('row:1')
      const meta1 = accessOrder.peek('row:1')!
      accessOrder.set('row:1', { ...meta1, unusedSince: 500 }, { touch: false })

      const gcNow = 1100
      const pruned = accessOrder.prune({
        shouldEvict: ({ value }) => value.unusedSince !== undefined && gcNow - value.unusedSince >= 500,
        maxSize: accessOrder.maxSize,
      })

      expect(pruned).toBe(1)
      expect(entityStore.has('row:1')).toBe(false)
      expect(releaseLog).toHaveBeenLastCalledWith('row:1', 'prune')
    })
  })
})
