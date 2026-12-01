import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createIdleTaskQueue, runWhenEventLoopIdle } from '#/idleScheduler'

describe('Node 事件循环空闲调度器', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('事件循环高占用时推迟执行，连续满足空闲窗口后触发', () => {
    const samples = [0.65, 0.04, 0.35, 0.05, 0.03]
    const task = vi.fn()

    runWhenEventLoopIdle(task, {
      sampleMs: 100,
      maxUtilization: 0.1,
      idleStreak: 2,
      timeoutMs: 2000,
      createSampler: () => () => samples.shift() ?? 0,
    })

    vi.advanceTimersByTime(400)
    expect(task).not.toHaveBeenCalled()

    vi.advanceTimersByTime(100)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('持续繁忙时在 timeoutMs 兜底放行且只执行一次', () => {
    const task = vi.fn()

    runWhenEventLoopIdle(task, {
      sampleMs: 100,
      maxUtilization: 0.1,
      idleStreak: 2,
      timeoutMs: 350,
      createSampler: () => () => 0.9,
    })

    vi.advanceTimersByTime(349)
    expect(task).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(task).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(500)
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('队列按前序异步任务完成 + 下一轮空闲窗口串行推进，dispose 幂等中断剩余任务', async () => {
    const events: string[] = []
    let finishFirst!: () => void

    const queue = createIdleTaskQueue({
      sampleMs: 50,
      idleStreak: 2,
      timeoutMs: 500,
      createSampler: () => () => 0.02,
    })

    queue.enqueue(
      () =>
        new Promise<void>((resolve) => {
          events.push('task1:start')
          finishFirst = () => {
            events.push('task1:done')
            resolve()
          }
        }),
    )
    queue.enqueue(() => {
      events.push('task2:run')
    })
    queue.enqueue(() => {
      events.push('task3:run')
    })

    vi.advanceTimersByTime(300)
    expect(events).toEqual([])

    queue.start()
    queue.start()

    vi.advanceTimersByTime(100)
    expect(events).toEqual(['task1:start'])

    vi.advanceTimersByTime(300)
    expect(events).toEqual(['task1:start'])

    finishFirst()
    await Promise.resolve()
    await Promise.resolve()

    vi.advanceTimersByTime(100)
    expect(events).toEqual(['task1:start', 'task1:done', 'task2:run'])

    queue.dispose()
    queue.dispose()
    vi.advanceTimersByTime(500)
    expect(events).toEqual(['task1:start', 'task1:done', 'task2:run'])
  })

  it('pause 支持在等待空闲期与异步任务执行中暂停，后续 start 可无缝恢复', async () => {
    const events: string[] = []
    let finishFirst!: () => void

    const queue = createIdleTaskQueue({
      sampleMs: 50,
      idleStreak: 2,
      timeoutMs: 500,
      createSampler: () => () => 0.02,
    })

    queue.enqueue(
      () =>
        new Promise<void>((resolve) => {
          events.push('task1:start')
          finishFirst = () => {
            events.push('task1:done')
            resolve()
          }
        }),
    )
    queue.enqueue(() => {
      events.push('task2:run')
    })

    /** 1. 等待空闲窗口期间暂停，不触发 task1 */
    queue.start()
    vi.advanceTimersByTime(50)
    queue.pause()
    queue.pause() // 幂等
    vi.advanceTimersByTime(500)
    expect(events).toEqual([])

    /** 2. 重新 start 后正常执行 task1，并在 task1 执行中暂停 */
    queue.start()
    vi.advanceTimersByTime(100)
    expect(events).toEqual(['task1:start'])

    queue.pause()
    queue.enqueue(() => {
      events.push('task3:run')
    })

    finishFirst()
    await Promise.resolve()
    await Promise.resolve()
    vi.advanceTimersByTime(500)
    expect(events).toEqual(['task1:start', 'task1:done'])

    /** 3. 再次 start 后继续消费 task2、task3 */
    queue.start()
    vi.advanceTimersByTime(100)
    expect(events).toEqual(['task1:start', 'task1:done', 'task2:run'])
    await Promise.resolve()
    vi.advanceTimersByTime(100)
    expect(events).toEqual(['task1:start', 'task1:done', 'task2:run', 'task3:run'])
  })
})
