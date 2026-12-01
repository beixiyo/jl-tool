import type { BrowserIdleTaskOptions, NavigatorLike } from './types'

const DEFAULT_IDLE_TIMEOUT_MS = 1500
const DEFAULT_FALLBACK_DELAY_MS = 200

/**
 * 在浏览器主线程空闲时执行低优回调（渐进增强三级回退，全浏览器兼容）
 *
 * 优先级回退链：
 * 1. `requestIdleCallback(..., { timeout })`（严格在浏览器完成布局与帧绘制后的帧间空闲期触发，不抢占首帧 FCP）
 * 2. `scheduler.postTask(..., { priority: 'background' })`（Chromium / Firefox / Safari 后台优先级任务）
 * 3. `setTimeout(..., fallbackDelayMs)`（旧版 Safari 与非标准环境兜底）
 *
 * @returns 幂等的取消函数
 *
 * @example
 * ```ts
 * const cancel = scheduleBrowserIdleTask(() => {
 *   console.log('主线程空闲时执行非关键任务')
 * }, { timeoutMs: 2000 })
 *
 * // 组件卸载或不再需要时取消
 * cancel()
 * ```
 */
export function scheduleBrowserIdleTask(
  task: () => void,
  options: BrowserIdleTaskOptions = {},
): () => void {
  const {
    timeoutMs = DEFAULT_IDLE_TIMEOUT_MS,
    fallbackDelayMs = DEFAULT_FALLBACK_DELAY_MS,
  } = options

  let finished = false
  const runOnce = () => {
    if (finished) return
    finished = true
    task()
  }

  const host = globalThis as GlobalWithIdleApis

  if (typeof host.requestIdleCallback === 'function') {
    const idleOptions = timeoutMs > 0
      ? { timeout: timeoutMs }
      : undefined
    const handle = host.requestIdleCallback(() => {
      runOnce()
    }, idleOptions)

    return () => {
      if (finished) return
      finished = true
      host.cancelIdleCallback?.(handle)
    }
  }

  if (typeof host.scheduler?.postTask === 'function' && typeof AbortController === 'function') {
    const controller = new AbortController()
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null

    if (timeoutMs > 0) {
      timeoutTimer = globalThis.setTimeout(() => {
        controller.abort()
        runOnce()
      }, timeoutMs)
    }

    host.scheduler
      .postTask(
        () => {
          if (timeoutTimer !== null) {
            globalThis.clearTimeout(timeoutTimer)
            timeoutTimer = null
          }
          runOnce()
        },
        { priority: 'background', signal: controller.signal },
      )
      .catch(() => {
        /** AbortError 或不支持 priority 时静默结束 */
      })

    return () => {
      if (finished) return
      finished = true
      if (timeoutTimer !== null) {
        globalThis.clearTimeout(timeoutTimer)
        timeoutTimer = null
      }
      controller.abort()
    }
  }

  const timer = globalThis.setTimeout(runOnce, Math.max(0, fallbackDelayMs))
  return () => {
    if (finished) return
    finished = true
    globalThis.clearTimeout(timer)
  }
}

/**
 * 检测当前设备是否开启省流模式或处于慢速移动网络（`slow-2g` / `2g` / `3g`）
 *
 * 不支持 `navigator.connection` 的浏览器（如 Safari / Firefox）安全返回 `false`
 *
 * @example
 * ```ts
 * if (!isConstrainedNetwork()) {
 *   import('./HeavyChart')
 * }
 * ```
 */
export function isConstrainedNetwork(nav?: NavigatorLike | null): boolean {
  const targetNav = nav === undefined
    ? (globalThis.navigator as NavigatorLike | undefined)
    : nav
  const connection = targetNav?.connection
  if (!connection) return false
  if (connection.saveData === true) return true
  const effectiveType = connection.effectiveType
  return effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g'
}

type BackgroundScheduler = {
  postTask: (
    callback: () => void,
    options?: { priority?: 'background' | 'user-visible' | 'user-blocking', signal?: AbortSignal },
  ) => Promise<void>
}

type GlobalWithIdleApis = typeof globalThis & {
  scheduler?: BackgroundScheduler
  requestIdleCallback?: (callback: (deadline: IdleDeadline) => void, options?: IdleRequestOptions) => number
  cancelIdleCallback?: (handle: number) => void
}
