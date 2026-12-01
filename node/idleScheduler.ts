import { performance } from 'node:perf_hooks'

const DEFAULT_SAMPLE_MS = 200
const DEFAULT_MAX_UTILIZATION = 0.1
const DEFAULT_IDLE_STREAK = 2
const DEFAULT_TIMEOUT_MS = 3000

/**
 * 基于 Node `eventLoopUtilization` 创建默认采样器，返回距离上次调用的事件循环利用率（`0 ~ 1`）
 */
function createDefaultUtilizationSampler(): () => number {
  let prev = performance.eventLoopUtilization()
  return () => {
    const next = performance.eventLoopUtilization()
    const delta = performance.eventLoopUtilization(next, prev)
    prev = next
    return delta.utilization
  }
}

/**
 * 在 Node 事件循环连续处于低利用率空闲状态时执行回调，带最大等待超时兜底以防饥饿
 *
 * @returns 幂等的取消函数
 *
 * @example
 * ```ts
 * const cancel = runWhenEventLoopIdle(() => {
 *   console.log('事件循环空闲，开始清理过期日志')
 * }, { maxUtilization: 0.1, idleStreak: 2, timeoutMs: 3000 })
 *
 * // 进程退出前可幂等取消
 * cancel()
 * ```
 */
export function runWhenEventLoopIdle(
  task: () => void,
  options: EventLoopIdleOptions = {},
): () => void {
  const {
    sampleMs = DEFAULT_SAMPLE_MS,
    maxUtilization = DEFAULT_MAX_UTILIZATION,
    idleStreak = DEFAULT_IDLE_STREAK,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    createSampler = createDefaultUtilizationSampler,
  } = options

  const requiredStreak = Math.max(1, idleStreak)
  const sampleUtilization = createSampler()

  let finished = false
  let streak = 0
  let sampleTimer: ReturnType<typeof setTimeout> | null = null
  let timeoutTimer: ReturnType<typeof setTimeout> | null = null

  const clearTimers = (): void => {
    if (sampleTimer !== null) {
      clearTimeout(sampleTimer)
      sampleTimer = null
    }
    if (timeoutTimer !== null) {
      clearTimeout(timeoutTimer)
      timeoutTimer = null
    }
  }

  const flush = (): void => {
    if (finished) return
    finished = true
    clearTimers()
    task()
  }

  const scheduleNextSample = (): void => {
    if (finished) return
    sampleTimer = setTimeout(() => {
      sampleTimer = null
      if (finished) return

      const utilization = sampleUtilization()
      streak = utilization <= maxUtilization
        ? streak + 1
        : 0

      if (streak >= requiredStreak) {
        flush()
        return
      }

      scheduleNextSample()
    }, sampleMs)
    sampleTimer.unref?.()
  }

  if (timeoutMs > 0) {
    timeoutTimer = setTimeout(flush, timeoutMs)
    timeoutTimer.unref?.()
  }

  scheduleNextSample()

  return () => {
    if (finished) return
    finished = true
    clearTimers()
  }
}

/**
 * 创建 Node 串行空闲任务队列：启动后每项任务均等待一次事件循环空闲窗口，且前一项异步完成后再探测下一轮空闲
 *
 * @example
 * ```ts
 * const queue = createIdleTaskQueue({
 *   onError: error => console.error('idle task failed:', error),
 * })
 *
 * queue.enqueue(() => pruneOldLogs())
 * queue.enqueue(() => warmupSecondaryWorker())
 * queue.start()
 * ```
 */
export function createIdleTaskQueue(options: IdleTaskQueueOptions = {}): IdleTaskQueue {
  const { onError, ...idleOptions } = options
  const queue: Array<() => void | Promise<void>> = []

  let started = false
  let running = false
  let disposed = false
  let cancelPendingWait: (() => void) | null = null

  const pump = (): void => {
    if (!started || running || disposed || queue.length === 0) return

    running = true
    cancelPendingWait = runWhenEventLoopIdle(() => {
      cancelPendingWait = null
      if (disposed) {
        running = false
        return
      }

      const nextTask = queue.shift()
      if (!nextTask) {
        running = false
        return
      }

      void (async () => {
        try {
          await nextTask()
        }
        catch (error) {
          onError?.(error)
        }
        finally {
          running = false
          if (!disposed) pump()
        }
      })()
    }, idleOptions)
  }

  return {
    get isDisposed() {
      return disposed
    },

    enqueue(task) {
      if (disposed) return
      queue.push(task)
      pump()
    },

    start() {
      if (disposed || started) return
      started = true
      pump()
    },

    pause() {
      if (disposed || !started) return
      started = false
      if (cancelPendingWait !== null) {
        cancelPendingWait()
        cancelPendingWait = null
        running = false
      }
    },

    dispose() {
      if (disposed) return
      disposed = true
      cancelPendingWait?.()
      cancelPendingWait = null
      queue.length = 0
    },
  }
}

/** Node 事件循环空闲检测配置 */
export type EventLoopIdleOptions = {
  /**
   * 单次观察事件循环利用率的窗口时长（毫秒）
   * @default 200
   */
  sampleMs?: number
  /**
   * 视为空闲的最大事件循环利用率阈值（`0 ~ 1`）
   * @default 0.1
   */
  maxUtilization?: number
  /**
   * 触发执行所需的连续空闲窗口次数
   * @default 2
   */
  idleStreak?: number
  /**
   * 最长等待兜底时间（毫秒），超时后即使持续繁忙也放行执行；传 `<= 0` 关闭兜底超时
   * @default 3000
   */
  timeoutMs?: number
  /**
   * 自定义利用率采样器工厂，默认使用 `node:perf_hooks` 的 `eventLoopUtilization`
   */
  createSampler?: () => () => number
}

/** Node 串行空闲任务队列配置 */
export type IdleTaskQueueOptions = EventLoopIdleOptions & {
  /** 单项后台任务抛错时的旁路回调，不中断后续队列任务 */
  onError?: (error: unknown) => void
}

/** Node 串行空闲任务队列实例 */
export type IdleTaskQueue = {
  /** 队列是否已销毁 */
  readonly isDisposed: boolean
  /** 追加一项同步或异步后台任务 */
  enqueue: (task: () => void | Promise<void>) => void
  /** 启动或恢复队列消费；重复调用幂等 */
  start: () => void
  /** 幂等暂停队列消费并取消等待中的空闲采样；正在执行中的异步任务照常完成但不推进下一项，可再调 `start()` 恢复 */
  pause: () => void
  /** 幂等取消等待中的定时器并清空未执行的任务 */
  dispose: () => void
}
