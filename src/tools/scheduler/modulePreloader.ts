import type {
  ModulePreloadScheduler,
  ModulePreloadSchedulerOptions,
  ModulePreloadStatus,
  PreloadModuleOptions,
} from './types'
import { scheduleBrowserIdleTask } from './browserIdle'

const DEFAULT_QUIET_WINDOW_MS = 120

/**
 * 创建主线程空闲 + 业务网络空闲双感知的串行模块预加载调度器
 *
 * - 后台队列每次最多下载并编译 1 个模块，落定后重新等待「网络静默 + 主线程空闲」再推进下一个
 * - 显式调用 `preload(key)`（如悬停预取）复用同一份去重 Promise，不会重复发请求，也不会打破后台队列单并发约束
 * - 队列排空或调用 `dispose()` 时自动解绑外部网络状态订阅，避免常驻空转监听
 *
 * @example
 * ```ts
 * const preloader = createModulePreloadScheduler({
 *   modules: [
 *     { key: 'editor', load: () => import('./Editor') },
 *     { key: 'settings', load: () => import('./Settings') },
 *   ],
 *   shouldSkip: () => isConstrainedNetwork(),
 *   isNetworkBusy: () => activeRequestCount > 0,
 * })
 *
 * // 首屏渲染后启动后台低优串行预热
 * preloader.start()
 *
 * // 用户悬停按钮时插队预热
 * preloader.preload('settings')
 * ```
 */
export function createModulePreloadScheduler<K extends string = string>(
  options: ModulePreloadSchedulerOptions<K> = {},
): ModulePreloadScheduler<K> {
  const {
    modules = [],
    quietWindowMs = DEFAULT_QUIET_WINDOW_MS,
    timeoutMs,
    fallbackDelayMs,
    isNetworkBusy = () => false,
    onNetworkActivityChange,
    shouldSkip = () => false,
    onError,
    scheduleIdle = scheduleBrowserIdleTask,
  } = options

  const entries = new Map<K, InternalModuleEntry<K>>()
  const order: K[] = []

  let started = false
  let disposed = false
  let pumping = false
  let quietTimer: ReturnType<typeof setTimeout> | null = null
  let cancelIdleTask: (() => void) | null = null
  let unsubscribeNetwork: (() => void) | null = null

  for (const item of modules) {
    registerEntry(item.key, item.load)
  }

  function registerEntry(key: K, load: () => Promise<unknown>) {
    if (entries.has(key)) return
    entries.set(key, {
      key,
      load,
      status: 'idle',
      inFlight: null,
    })
    order.push(key)
  }

  function executeLoad(entry: InternalModuleEntry<K>, notifyError: boolean): Promise<boolean> {
    if (entry.status === 'loaded') return Promise.resolve(true)
    if (entry.inFlight) return entry.inFlight

    entry.status = 'loading'
    const task = Promise.resolve()
      .then(() => entry.load())
      .then(() => {
        if (!disposed) entry.status = 'loaded'
        return true
      })
      .catch((error) => {
        if (!disposed) {
          entry.status = 'failed'
          if (notifyError) onError?.(entry.key, error)
        }
        return false
      })
      .finally(() => {
        if (entry.inFlight === task) entry.inFlight = null
      })

    entry.inFlight = task
    return task
  }

  function clearScheduledStep() {
    if (quietTimer !== null) {
      globalThis.clearTimeout(quietTimer)
      quietTimer = null
    }
    if (cancelIdleTask !== null) {
      cancelIdleTask()
      cancelIdleTask = null
    }
  }

  function detachNetworkSubscription() {
    if (unsubscribeNetwork !== null) {
      unsubscribeNetwork()
      unsubscribeNetwork = null
    }
  }

  function ensureNetworkSubscription() {
    if (disposed || unsubscribeNetwork !== null || !onNetworkActivityChange) return
    unsubscribeNetwork = onNetworkActivityChange(() => {
      if (disposed || !started) return
      if (isNetworkBusy()) {
        /** 新业务请求发起时立即撤销尚未触发的后台空闲预取，优先保障业务接口与渲染 */
        clearScheduledStep()
        return
      }
      scheduleNextPump()
    })
  }

  function hasActiveInFlight(): Promise<boolean> | null {
    for (const key of order) {
      const entry = entries.get(key)
      if (entry?.inFlight) return entry.inFlight
    }
    return null
  }

  function findNextCandidate(): InternalModuleEntry<K> | null {
    for (const key of order) {
      const entry = entries.get(key)
      if (!entry) continue
      if (entry.status === 'loaded' || entry.status === 'failed') continue
      if (shouldSkip({ key })) continue
      return entry
    }
    return null
  }

  function hasRemainingPendingEntries(): boolean {
    for (const key of order) {
      const entry = entries.get(key)
      if (entry && (entry.status === 'idle' || entry.status === 'loading')) {
        return true
      }
    }
    return false
  }

  function scheduleIdleRun() {
    if (disposed || pumping || cancelIdleTask !== null) return
    cancelIdleTask = scheduleIdle(
      () => {
        cancelIdleTask = null
        void runNextEntry()
      },
      { timeoutMs, fallbackDelayMs },
    )
  }

  function scheduleNextPump() {
    if (disposed || !started || pumping) return

    const activeInFlight = hasActiveInFlight()
    if (activeInFlight) {
      clearScheduledStep()
      void activeInFlight.finally(() => {
        if (!disposed) scheduleNextPump()
      })
      return
    }

    const candidate = findNextCandidate()
    if (!candidate) {
      clearScheduledStep()
      if (!hasRemainingPendingEntries()) detachNetworkSubscription()
      return
    }

    ensureNetworkSubscription()

    if (isNetworkBusy()) {
      clearScheduledStep()
      return
    }

    if (quietTimer !== null || cancelIdleTask !== null) return

    if (quietWindowMs > 0) {
      quietTimer = globalThis.setTimeout(() => {
        quietTimer = null
        if (disposed || !started || pumping) return
        if (isNetworkBusy() || hasActiveInFlight()) return
        scheduleIdleRun()
      }, quietWindowMs)
      return
    }

    scheduleIdleRun()
  }

  async function runNextEntry() {
    if (disposed || !started || pumping) return
    if (isNetworkBusy()) return
    if (hasActiveInFlight()) {
      scheduleNextPump()
      return
    }

    const candidate = findNextCandidate()
    if (!candidate) {
      if (!hasRemainingPendingEntries()) detachNetworkSubscription()
      return
    }

    pumping = true
    try {
      await executeLoad(candidate, true)
    }
    finally {
      pumping = false
      if (!disposed) scheduleNextPump()
    }
  }

  return {
    get isDisposed() {
      return disposed
    },

    register(key, load) {
      if (disposed) return
      registerEntry(key, load)
      if (started) scheduleNextPump()
    },

    preload(key, preloadOptions: PreloadModuleOptions = {}) {
      if (disposed) return Promise.resolve(false)
      const entry = entries.get(key)
      if (!entry) return Promise.resolve(false)

      const { respectSkip = false } = preloadOptions
      if (respectSkip && shouldSkip({ key })) {
        return Promise.resolve(false)
      }

      if (entry.status === 'failed') entry.status = 'idle'
      if (started && entry.status === 'idle') clearScheduledStep()

      const promise = executeLoad(entry, false)
      if (started) {
        void promise.finally(() => {
          if (!disposed) scheduleNextPump()
        })
      }
      return promise
    },

    start() {
      if (disposed || started) return
      started = true
      scheduleNextPump()
    },

    pause() {
      if (disposed || !started) return
      started = false
      clearScheduledStep()
      detachNetworkSubscription()
    },

    getSnapshot() {
      const snapshot = {} as Record<K, ModulePreloadStatus>
      for (const key of order) {
        const entry = entries.get(key)
        if (entry) snapshot[key] = entry.status
      }
      return snapshot
    },

    dispose() {
      if (disposed) return
      disposed = true
      clearScheduledStep()
      detachNetworkSubscription()
    },
  }
}

type InternalModuleEntry<K extends string> = {
  key: K
  load: () => Promise<unknown>
  status: ModulePreloadStatus
  inFlight: Promise<boolean> | null
}
