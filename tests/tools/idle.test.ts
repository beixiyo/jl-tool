import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createModulePreloadScheduler, isConstrainedNetwork, scheduleBrowserIdleTask } from '@/tools/scheduler'

describe('browser idle & module preload scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('三级空闲调度在缺失 scheduler 与 requestIdleCallback 时自动回退 setTimeout 并支持取消', () => {
    vi.stubGlobal('scheduler', undefined)
    vi.stubGlobal('requestIdleCallback', undefined)

    const ran = vi.fn()
    const cancel = scheduleBrowserIdleTask(ran, { fallbackDelayMs: 150 })

    vi.advanceTimersByTime(100)
    expect(ran).not.toHaveBeenCalled()

    cancel()
    vi.advanceTimersByTime(200)
    expect(ran).not.toHaveBeenCalled()

    scheduleBrowserIdleTask(ran, { fallbackDelayMs: 150 })
    vi.advanceTimersByTime(150)
    expect(ran).toHaveBeenCalledTimes(1)
  })

  it('存在 requestIdleCallback 时优先走帧间空闲回调且取消调用 cancelIdleCallback', () => {
    let cb: ((deadline: IdleDeadline) => void) | undefined
    const cancelIdleCallback = vi.fn()
    vi.stubGlobal('requestIdleCallback', vi.fn((fn: (deadline: IdleDeadline) => void) => {
      cb = fn
      return 42
    }))
    vi.stubGlobal('cancelIdleCallback', cancelIdleCallback)

    const ran = vi.fn()
    const cancel = scheduleBrowserIdleTask(ran, { timeoutMs: 800 })
    cancel()
    expect(cancelIdleCallback).toHaveBeenCalledWith(42)

    cb?.({ didTimeout: false, timeRemaining: () => 10 })
    expect(ran).not.toHaveBeenCalled()
  })

  it('isConstrainedNetwork 识别 saveData 与 2g/3g，缺少 connection 时安全返回 false', () => {
    expect(isConstrainedNetwork(null)).toBe(false)
    expect(isConstrainedNetwork({})).toBe(false)
    expect(isConstrainedNetwork({ connection: { effectiveType: '4g', saveData: false } })).toBe(false)
    expect(isConstrainedNetwork({ connection: { effectiveType: '3g' } })).toBe(true)
    expect(isConstrainedNetwork({ connection: { effectiveType: 'slow-2g' } })).toBe(true)
    expect(isConstrainedNetwork({ connection: { effectiveType: '4g', saveData: true } })).toBe(true)
  })

  it('等待业务网络静默与主线程空闲后严格单并发串行预热，排空后自动解绑监听', async () => {
    let busy = true
    const listeners = new Set<() => void>()
    const unsubscribeSpy = vi.fn()
    const events: string[] = []

    let resolveFirst!: () => void
    const scheduler = createModulePreloadScheduler({
      quietWindowMs: 100,
      isNetworkBusy: () => busy,
      onNetworkActivityChange: (listener) => {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
          unsubscribeSpy()
        }
      },
      scheduleIdle: (task) => {
        const timer = setTimeout(task, 50)
        return () => clearTimeout(timer)
      },
      modules: [
        {
          key: 'first',
          load: () =>
            new Promise<void>((resolve) => {
              events.push('first:start')
              resolveFirst = () => {
                events.push('first:done')
                resolve()
              }
            }),
        },
        {
          key: 'second',
          load: async () => {
            events.push('second:start')
          },
        },
      ],
    })

    scheduler.start()
    await vi.advanceTimersByTimeAsync(500)
    expect(events).toEqual([])

    /** 网络短暂空闲 60ms 后又发起新请求（未满 100ms 静默窗），应撤销等待 */
    busy = false
    listeners.forEach(fn => fn())
    await vi.advanceTimersByTimeAsync(60)
    busy = true
    listeners.forEach(fn => fn())
    await vi.advanceTimersByTimeAsync(300)
    expect(events).toEqual([])

    /** 网络真正静默满 100ms + 空闲调度 50ms -> 仅启动第 1 个模块 */
    busy = false
    listeners.forEach(fn => fn())
    await vi.advanceTimersByTimeAsync(150)
    expect(events).toEqual(['first:start'])

    /** 第 1 个模块未 resolve 前，绝不并发启动第 2 个模块 */
    await vi.advanceTimersByTimeAsync(500)
    expect(events).toEqual(['first:start'])

    resolveFirst()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(150)
    expect(events).toEqual(['first:start', 'first:done', 'second:start'])
    expect(scheduler.getSnapshot()).toEqual({ first: 'loaded', second: 'loaded' })
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1)
  })

  it('显式 preload 插队复用同一 Promise，且不破坏后台队列单并发约束', async () => {
    let resolveManual!: () => void
    const firstSpy = vi.fn(async () => {})

    const scheduler = createModulePreloadScheduler({
      quietWindowMs: 0,
      scheduleIdle: (task) => {
        const timer = setTimeout(task, 50)
        return () => clearTimeout(timer)
      },
      modules: [
        { key: 'first', load: firstSpy },
        {
          key: 'second',
          load: () =>
            new Promise<void>((resolve) => {
              resolveManual = resolve
            }),
        },
      ],
    })

    scheduler.start()
    const p1 = scheduler.preload('second')
    const p2 = scheduler.preload('second')
    expect(scheduler.getSnapshot().second).toBe('loading')

    await vi.advanceTimersByTimeAsync(100)
    expect(firstSpy).not.toHaveBeenCalled()

    resolveManual()
    expect(await Promise.all([p1, p2])).toEqual([true, true])

    await vi.advanceTimersByTimeAsync(50)
    expect(firstSpy).toHaveBeenCalledTimes(1)
    expect(scheduler.getSnapshot()).toEqual({ first: 'loaded', second: 'loaded' })
  })

  it('pause 暂停后台预热与网络监听，在途加载落定后不推进，暂停期 register 后再 start 可恢复消费', async () => {
    const unsubscribeSpy = vi.fn()
    const events: string[] = []
    let resolveFirst!: () => void

    const scheduler = createModulePreloadScheduler<string>({
      quietWindowMs: 0,
      onNetworkActivityChange: () => unsubscribeSpy,
      scheduleIdle: (task) => {
        const timer = setTimeout(task, 50)
        return () => clearTimeout(timer)
      },
      modules: [
        {
          key: 'first',
          load: () =>
            new Promise<void>((resolve) => {
              events.push('first:start')
              resolveFirst = () => {
                events.push('first:done')
                resolve()
              }
            }),
        },
        {
          key: 'second',
          load: async () => {
            events.push('second:start')
          },
        },
      ],
    })

    scheduler.start()
    await vi.advanceTimersByTimeAsync(50)
    expect(events).toEqual(['first:start'])

    /** 在 first 在途期间暂停，应立即解绑网络监听 */
    scheduler.pause()
    scheduler.pause() // 幂等
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1)

    /** 暂停期间动态注册 third，不触发拉取 */
    scheduler.register('third', async () => {
      events.push('third:start')
    })

    /** 在途的 first 照常完成，但不继续推进 second / third */
    resolveFirst()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(300)
    expect(events).toEqual(['first:start', 'first:done'])
    expect(scheduler.getSnapshot()).toEqual({ first: 'loaded', second: 'idle', third: 'idle' })

    /** 重新 start 后按序继续消费 second、third */
    scheduler.start()
    await vi.advanceTimersByTimeAsync(50)
    expect(events).toEqual(['first:start', 'first:done', 'second:start'])
    await vi.advanceTimersByTimeAsync(50)
    expect(events).toEqual(['first:start', 'first:done', 'second:start', 'third:start'])
    expect(scheduler.getSnapshot()).toEqual({ first: 'loaded', second: 'loaded', third: 'loaded' })
  })
})
