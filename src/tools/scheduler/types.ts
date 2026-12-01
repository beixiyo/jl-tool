/** 浏览器空闲回调调度配置 */
export type BrowserIdleTaskOptions = {
  /**
   * `requestIdleCallback` / `scheduler.postTask` 的最大超时兜底毫秒数
   * @default 1500
   */
  timeoutMs?: number
  /**
   * 浏览器既不支持 `requestIdleCallback` 也不支持 `scheduler.postTask` 时的定时器延迟毫秒数（如旧版 Safari）
   * @default 200
   */
  fallbackDelayMs?: number
}

/** 简化后的浏览器网络状态对象 */
export type NetworkInformationLike = {
  saveData?: boolean
  effectiveType?: string
}

/** 包含网络状态字段的 `Navigator` 子集 */
export type NavigatorLike = {
  connection?: NetworkInformationLike
}

/** 单个待预加载模块的定义项 */
export type ModulePreloadDefinition<K extends string = string> = {
  /** 模块唯一标识 */
  key: K
  /** 动态导入工厂函数 */
  load: () => Promise<unknown>
}

/** 模块当前预加载状态 */
export type ModulePreloadStatus = 'idle' | 'loading' | 'loaded' | 'failed'

/** 调度策略判断上下文 */
export type ModulePreloadGateContext<K extends string = string> = {
  /** 当前准备预加载的模块标识 */
  key: K
}

/** 模块空闲与网络感知预加载调度器配置 */
export type ModulePreloadSchedulerOptions<K extends string = string> = BrowserIdleTaskOptions & {
  /**
   * 初始注册的按序预加载模块列表
   * @default []
   */
  modules?: readonly ModulePreloadDefinition<K>[]
  /**
   * 网络从繁忙归零后需持续静默的窗口毫秒数，避免插入连续链式请求缝隙；传 `<= 0` 关闭静默等待
   * @default 120
   */
  quietWindowMs?: number
  /**
   * 判断当前是否有在途业务网络请求
   */
  isNetworkBusy?: () => boolean
  /**
   * 订阅业务网络活跃度变化，返回清理函数；队列排空或销毁时自动取消订阅
   */
  onNetworkActivityChange?: (listener: () => void) => () => void
  /**
   * 判断当前环境是否跳过自动后台预热（如 Web 端省流模式或 2G/3G 弱网）
   */
  shouldSkip?: (context: ModulePreloadGateContext<K>) => boolean
  /**
   * 单项后台预热失败时的旁路回调，不中断后续队列推进
   */
  onError?: (key: K, error: unknown) => void
  /**
   * 自定义空闲任务调度函数，便于测试或定制调度策略
   */
  scheduleIdle?: (task: () => void, options?: BrowserIdleTaskOptions) => () => void
}

/** 手动触发单个模块预加载时的可选配置 */
export type PreloadModuleOptions = {
  /**
   * 是否同样遵守 `shouldSkip` 弱网/省流门禁；默认用户显式意图触发时不跳过
   * @default false
   */
  respectSkip?: boolean
}

/** 模块预加载调度器实例 */
export type ModulePreloadScheduler<K extends string = string> = {
  /** 调度器是否已销毁 */
  readonly isDisposed: boolean
  /** 动态注册或补充一个待预热模块；若同名模块已存在则保持原条目幂等 */
  register: (key: K, load: () => Promise<unknown>) => void
  /** 立即按需预加载指定模块（如按钮悬停/聚焦），与后台队列共享同一份去重 Promise */
  preload: (key: K, options?: PreloadModuleOptions) => Promise<boolean>
  /** 启动或恢复后台低优串行预热队列；重复调用幂等 */
  start: () => void
  /** 幂等暂停后台预热并取消待触发的空闲/网络监听；已在途请求照常落定但不推进下一项，可再调 `start()` 恢复 */
  pause: () => void
  /** 读取各模块当前预加载状态快照 */
  getSnapshot: () => Record<K, ModulePreloadStatus>
  /** 幂等取消所有等待中的空闲/网络监听并停止后续后台预热 */
  dispose: () => void
}
