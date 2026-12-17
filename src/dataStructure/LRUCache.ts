import { isObj } from '../shared'

/**
 * LRU（最近最少使用）缓存，继承自原生 `Map`
 *
 * 迭代顺序（`keys()` / `values()` / `entries()`）始终为从最旧（LRU）到最新（MRU），
 * 且原生迭代与 `has()`、`peek()` 均不会刷新访问顺序。
 *
 * @example
 * ```ts
 * const cache = new LRUCache<string, number>({
 *   maxSize: 100,
 *   canEvict: ({ key }) => !lockedKeys.has(key),
 *   onEvict: ({ key, reason }) => console.log('evicted', key, reason),
 * })
 * ```
 */
export class LRUCache<K, V> extends Map<K, V> {
  private _maxSize: number
  private readonly autoEvict: boolean
  private readonly canEvict?: (context: LRUEvictContext<K, V>) => boolean
  private readonly onEvict?: (context: LRUEvictContext<K, V>) => void

  /** 正在执行的淘汰上下文；非 null 时同时作为重入锁与本轮豁免集合 */
  private evictionProtected: Set<K> | null = null

  /** Map 结构与值变更版本号，用于在回调重入修改缓存时安全重扫 */
  private mutationVersion = 0

  /**
   * 创建 LRU 缓存实例
   * @param maxSize 最大缓存条目数
   * @default Infinity
   * @param options 扩展选项
   */
  constructor(maxSize?: number, options?: Omit<LRUCacheOptions<K, V>, 'maxSize'>)
  /**
   * 创建 LRU 缓存实例
   * @param options 缓存配置项
   */
  constructor(options: LRUCacheOptions<K, V>)
  constructor(
    maxSizeOrOptions?: number | LRUCacheOptions<K, V>,
    extraOptions?: Omit<LRUCacheOptions<K, V>, 'maxSize'>,
  ) {
    super()

    const options: LRUCacheOptions<K, V> = isObj(maxSizeOrOptions)
      ? maxSizeOrOptions
      : {
        ...extraOptions,
        maxSize: maxSizeOrOptions,
      }

    this._maxSize = normalizeNonNegativeLimit(options.maxSize ?? Infinity, 'maxSize')
    this.autoEvict = options.autoEvict ?? true
    this.canEvict = options.canEvict
    this.onEvict = options.onEvict
  }

  /**
   * 当前目标容量上限（软上限：存在受保护条目时允许暂时超出）
   */
  get maxSize(): number {
    return this._maxSize
  }

  /**
   * 获取值并将该 key 刷新为最新使用
   */
  override get(key: K): V | undefined {
    if (!super.has(key)) return undefined

    const value = super.get(key) as V
    // 删除重置，自动设置键的顺序
    super.delete(key)
    super.set(key, value)
    this.mutationVersion += 1
    return value
  }

  /**
   * 仅读取值，不刷新 LRU 顺序（适用于内部扫描、视图计算或调试）
   */
  peek(key: K): V | undefined {
    return super.get(key)
  }

  /**
   * 仅刷新已有 key 的 LRU 顺序到最新，不修改值也不触发淘汰
   * @returns key 存在并成功刷新返回 `true`，否则返回 `false`
   */
  touch(key: K): boolean {
    if (!super.has(key)) return false

    const value = super.get(key) as V
    super.delete(key)
    super.set(key, value)
    this.mutationVersion += 1
    return true
  }

  /**
   * 写入或更新键值对
   * @param key 键
   * @param value 值
   * @param options 写入行为控制
   */
  override set(key: K, value: V, options?: LRUSetOptions): this {
    const exists = super.has(key)
    const shouldTouch = options?.touch ?? true

    if (exists && shouldTouch) {
      super.delete(key)
      super.set(key, value)
    }
    else {
      super.set(key, value)
    }

    this.mutationVersion += 1

    /** 淘汰回调期间重入写入：豁免本次写入的 key 不在同一轮立刻被淘汰，并交由外层循环收敛 */
    if (this.evictionProtected !== null) {
      this.evictionProtected.add(key)
      return this
    }

    const shouldEvict = options?.evict ?? this.autoEvict
    if (shouldEvict && this.size > this._maxSize) {
      this.runEviction({
        hasCapacityPhase: true,
        hasProtectedKey: this._maxSize > 0,
        protectedKey: key,
        maxEvictions: Infinity,
      })
    }

    return this
  }

  /**
   * 显式删除指定键（不受 `canEvict` 限制，也不触发 `onEvict`）
   */
  override delete(key: K): boolean {
    const deleted = super.delete(key)
    if (deleted) {
      this.mutationVersion += 1
    }
    return deleted
  }

  /**
   * 清空全部缓存（不受 `canEvict` 限制，也不触发 `onEvict`）
   */
  override clear(): void {
    if (this.size > 0) {
      super.clear()
      this.mutationVersion += 1
    }
  }

  /**
   * 动态更新最大容量上限
   * @param maxSize 新的最大条目数
   * @param options 是否立即按新上限触发淘汰
   * @returns 本次淘汰的条目数
   */
  setMaxSize(maxSize: number, options?: LRUSetMaxSizeOptions): number {
    this._maxSize = normalizeNonNegativeLimit(maxSize, 'maxSize')
    const shouldEvict = options?.evict ?? this.autoEvict
    if (!shouldEvict || this.size <= this._maxSize) return 0

    return this.runEviction({
      hasCapacityPhase: true,
      maxEvictions: Infinity,
    })
  }

  /**
   * 主动执行淘汰（可按容量回收、按自定义条件清理或限制单次淘汰上限）
   * @param options 裁剪选项
   * @returns 本次实际淘汰的条目数
   */
  prune(options: LRUPruneOptions<K, V> = {}): number {
    const maxEvictions = normalizeNonNegativeLimit(options.maxEvictions ?? Infinity, 'maxEvictions')
    if (maxEvictions <= 0 || this.size === 0) return 0

    const hasExplicitMaxSize = options.maxSize !== undefined
    const explicitTargetMaxSize = hasExplicitMaxSize
      ? normalizeNonNegativeLimit(options.maxSize!, 'maxSize')
      : undefined

    const hasCapacityPhase = !options.shouldEvict || hasExplicitMaxSize

    return this.runEviction({
      shouldEvict: options.shouldEvict,
      hasCapacityPhase,
      explicitTargetMaxSize,
      maxEvictions,
    })
  }

  private runEviction(params: RunEvictionParams<K, V>): number {
    if (this.evictionProtected !== null) return 0

    const {
      shouldEvict,
      hasCapacityPhase,
      explicitTargetMaxSize,
      hasProtectedKey = false,
      protectedKey,
      maxEvictions,
    } = params

    if (maxEvictions <= 0) return 0

    /** 无任何回调且只需容量淘汰时走零分配快路径 */
    if (!shouldEvict && hasCapacityPhase && !this.canEvict && !this.onEvict) {
      const targetMaxSize = explicitTargetMaxSize ?? this._maxSize
      if (this.size <= targetMaxSize) return 0

      let evicted = 0
      for (const key of this.keys()) {
        if (this.size <= targetMaxSize || evicted >= maxEvictions) break
        if (hasProtectedKey && sameValueZero(key, protectedKey)) continue

        super.delete(key)
        this.mutationVersion += 1
        evicted += 1
      }
      return evicted
    }

    const protectedKeys = new Set<K>()
    if (hasProtectedKey) {
      protectedKeys.add(protectedKey as K)
    }

    this.evictionProtected = protectedKeys
    let totalEvicted = 0

    try {
      if (shouldEvict) {
        totalEvicted += this.evictPhase({
          reason: 'prune',
          shouldEvict,
          remainingBudget: maxEvictions - totalEvicted,
          protectedKeys,
        })
      }

      if (hasCapacityPhase && totalEvicted < maxEvictions) {
        const getTargetMaxSize = explicitTargetMaxSize !== undefined
          ? () => explicitTargetMaxSize
          : () => this._maxSize

        totalEvicted += this.evictPhase({
          reason: 'capacity',
          getTargetMaxSize,
          remainingBudget: maxEvictions - totalEvicted,
          protectedKeys,
        })
      }
    }
    finally {
      this.evictionProtected = null
    }

    return totalEvicted
  }

  private evictPhase(params: EvictPhaseParams<K, V>): number {
    const {
      reason,
      shouldEvict,
      getTargetMaxSize,
      remainingBudget,
      protectedKeys,
    } = params

    if (remainingBudget <= 0) return 0

    const skipped = new Set<K>()
    let evicted = 0

    outer: while (evicted < remainingBudget) {
      if (getTargetMaxSize && this.size <= getTargetMaxSize()) break

      for (const [key, value] of this) {
        if (evicted >= remainingBudget) break outer

        if (getTargetMaxSize && this.size <= getTargetMaxSize()) break outer

        if (protectedKeys.has(key) || skipped.has(key)) continue

        let mutatedBeforeDelete = false

        if (shouldEvict) {
          const versionBeforePredicate = this.mutationVersion
          const matched = shouldEvict({ key, value })
          const mutated = this.mutationVersion !== versionBeforePredicate

          if (!matched) {
            skipped.add(key)
            if (mutated) continue outer
            continue
          }

          if (mutated) {
            if (protectedKeys.has(key) || !super.has(key)) continue outer
            mutatedBeforeDelete = true
          }
        }

        if (this.canEvict) {
          const currentValue = super.get(key) as V
          const versionBeforeGuard = this.mutationVersion
          const allowed = this.canEvict({ key, value: currentValue, reason })
          const mutated = this.mutationVersion !== versionBeforeGuard

          if (!allowed) {
            skipped.add(key)
            if (mutated) continue outer
            continue
          }

          if (mutated) {
            if (protectedKeys.has(key) || !super.has(key)) continue outer
            mutatedBeforeDelete = true
          }
        }

        /** 先从 Map 删除再通知外部：保证回调内看到的状态一致，且抛错时不会漏通知后续条目 */
        const latestValue = super.get(key) as V
        if (!super.delete(key)) continue

        this.mutationVersion += 1
        evicted += 1

        if (this.onEvict) {
          const versionBeforeNotify = this.mutationVersion
          this.onEvict({ key, value: latestValue, reason })
          if (this.mutationVersion !== versionBeforeNotify) continue outer
        }

        if (mutatedBeforeDelete) continue outer
      }

      break
    }

    return evicted
  }
}

function normalizeNonNegativeLimit(value: number, fieldName: string): number {
  if (Number.isNaN(value)) {
    throw new RangeError(`LRUCache ${fieldName} must not be NaN`)
  }
  if (value <= 0) return 0
  return Number.isFinite(value)
    ? Math.floor(value)
    : Infinity
}

function sameValueZero(a: unknown, b: unknown): boolean {
  return a === b || (Number.isNaN(a) && Number.isNaN(b))
}

/** 触发淘汰的原因 */
export type LRUEvictReason = 'capacity' | 'prune'

/** 传给淘汰筛选回调的条目上下文 */
export interface LRUEntryContext<K, V> {
  key: K
  value: V
}

/** 传给 `canEvict` 与 `onEvict` 的淘汰上下文 */
export interface LRUEvictContext<K, V> {
  key: K
  value: V
  /** 触发本次淘汰的原因 */
  reason: LRUEvictReason
}

/** `LRUCache` 构造配置项 */
export interface LRUCacheOptions<K, V> {
  /**
   * 最大缓存条目数（软上限：存在受保护条目时允许暂时超出）
   * 负数按 `0` 处理，`NaN` 会抛出 `RangeError`
   * @default Infinity
   */
  maxSize?: number

  /**
   * 是否在 `set()` 与 `setMaxSize()` 时自动触发容量淘汰
   * 设为 `false` 时仅维护 LRU 顺序，由调用方按需调用 `prune()`
   * @default true
   */
  autoEvict?: boolean

  /**
   * 判断条目当前是否允许被淘汰（保护底线）
   * 返回 `false` 时跳过该条目且不改变其 LRU 顺序，仅作用于淘汰，不影响显式 `delete()` / `clear()`
   */
  canEvict?: (context: LRUEvictContext<K, V>) => boolean

  /**
   * 条目被淘汰后的通知回调（在从 Map 中删除之后调用）
   * 仅在容量淘汰或 `prune()` 淘汰时触发，显式 `delete()` / `clear()` / 同键覆写不触发
   */
  onEvict?: (context: LRUEvictContext<K, V>) => void
}

/** `set()` 写入控制选项 */
export interface LRUSetOptions {
  /**
   * 当 key 已存在时，是否刷新其 LRU 顺序到最新
   * 设为 `false` 时原地更新值，不刷新访问顺序
   * @default true
   */
  touch?: boolean

  /**
   * 本次写入后是否执行容量淘汰
   * 未指定时继承实例的 `autoEvict` 配置
   */
  evict?: boolean
}

/** `setMaxSize()` 配置选项 */
export interface LRUSetMaxSizeOptions {
  /**
   * 更新上限后是否立即执行容量淘汰
   * 未指定时继承实例的 `autoEvict` 配置
   */
  evict?: boolean
}

/** `prune()` 主动裁剪选项 */
export interface LRUPruneOptions<K, V> {
  /**
   * 本次裁剪的目标容量上限（不会修改实例本身的 `maxSize` 配置）
   * 未传 `shouldEvict` 时默认使用实例当前 `maxSize`；传了 `shouldEvict` 且未显式传 `maxSize` 时仅淘汰命中条件的条目
   */
  maxSize?: number

  /**
   * 自定义淘汰条件（如 gcTime 闲置超时判断），命中的条目仍受 `canEvict` 保护约束
   */
  shouldEvict?: (context: LRUEntryContext<K, V>) => boolean

  /**
   * 本次最多淘汰的条目数（用于分片清理）
   * @default Infinity
   */
  maxEvictions?: number
}

interface RunEvictionParams<K, V> {
  /** 第一阶段（`prune`）的自定义淘汰条件；未传时跳过条件淘汰阶段 */
  shouldEvict?: (context: LRUEntryContext<K, V>) => boolean

  /** 是否执行第二阶段（`capacity`）的容量淘汰 */
  hasCapacityPhase: boolean

  /** 本次显式指定的临时容量上限；未传时动态读取实例当前的 `_maxSize` */
  explicitTargetMaxSize?: number

  /** 是否存在需要在本轮豁免的初始键（用于区分 `protectedKey` 为合法键 `undefined` 与“未指定”两种情况） */
  hasProtectedKey?: boolean

  /** 本轮淘汰中豁免的初始键（例如 `maxSize > 0` 时刚由 `set()` 写入的键） */
  protectedKey?: K

  /** 本次淘汰允许删除的条目总数上限（两个阶段共享同一预算） */
  maxEvictions: number
}

/** `evictPhase()` 单阶段淘汰扫描参数 */
interface EvictPhaseParams<K, V> {
  /** 本阶段传给 `canEvict` 与 `onEvict` 的淘汰原因 */
  reason: LRUEvictReason

  /** 本阶段的自定义筛选条件；未传时按容量上限从最旧条目开始淘汰 */
  shouldEvict?: (context: LRUEntryContext<K, V>) => boolean

  /** 获取当前目标容量上限的函数；用于容量淘汰阶段并在回调调用 `setMaxSize()` 时实时感知变化 */
  getTargetMaxSize?: () => number

  /** 本阶段剩余可淘汰条目预算 */
  remainingBudget: number

  /** 本轮淘汰期间豁免的键集合（含初始豁免键及回调内重入 `set()` 写入的键） */
  protectedKeys: Set<K>
}
