# 更新日志

## 6.3.1 - 2026-12-27

### 修复

- `createStreamDownloader` 传入空字符串或空白 `mimeType` 时不再覆盖默认 `'application/octet-stream'`，避免 `showSaveFilePicker` 触发 `Invalid type`
- `filePickerDownload` 清洗传给 `showSaveFilePicker` 的 MIME（去除 `;charset=...` 等参数并校验合法性）
- `createStreamDownloader` 在 `showSaveFilePicker` 失败（非用户主动取消 `AbortError`）时降级为 `blobDownload`，不再直接抛错

### 变更

- `downloadByUrl` 释放 `blob:` URL 的默认延时从 `500ms` 调整为 `60000ms`，新增可选 `revokeDelayMs`

## 6.3.0 - 2026-12-16

### 破坏性改动

- `LRUCache` 移除 `maxCacheLen` 实例属性，改为只读 `maxSize` 与 `setMaxSize()`

### 新增

- `LRUCache` 支持配置对象构造，新增 `maxSize`、`autoEvict`、`canEvict`、`onEvict` 选项（支持软上限与重入安全）
- `LRUCache` 新增 `peek()`、`touch()`、`setMaxSize()`、`prune()`，以及 `set(key, value, { touch, evict })` 控制项

## 6.2.0 - 2026-11-30

### 破坏性改动

- 入口不再自动补齐 `Array.prototype.at` `Promise.withResolvers`

### 新增

- 浏览器端新增 `scheduleBrowserIdleTask`、`isConstrainedNetwork` 与 `createModulePreloadScheduler`（主线程与网络空闲双感知串行模块预加载调度器）
- `@jl-org/tool/node` 新增 `runWhenEventLoopIdle` 与 `createIdleTaskQueue`（基于事件循环利用率的空闲调度与串行任务队列）

### 优化

- ESM 裁剪未使用的顶层副作用

## 6.0.0 - 2026-11-05

### 破坏性改动

- 移除 `splitWorkerTask` 改用 `createWorkerTask`
- 完整示例见 `src/tools/workerTask/README.md`

### 新增

- `isPromiseLike`

## 5.4.0 - 2026-10-20

### 新增

- `typewriterEffect` 支持流式文本：新增 `streaming` 选项与返回值 `update(content)` / `end()` / `flush()`
  `streaming: true` 时追上已收到的文本也不结束，`update` 追加后接着打（空闲很久再追加也不会一次蹦出），
  `end()` 后打完剩余字符 `promise` 才完成，`flush()` 立即显示全部；新文本不是旧文本延续时回退到相同前缀
- `typewriterEffect` 新增 `maxLag`（默认 `200`，仅流式模式生效）：已收到但未打出的字符超过该值时直接跳过多余部分，
  避免服务端出字比打字快时越落越远；设为 `Infinity` 关闭，固定文本不受影响

### 修复

- `typewriterEffect` 在 `continueFromIndex` 不小于文本长度或文本为空时抛 `ReferenceError`
  （首次 `update` 在 `interval` 初始化前就执行了 `clearInterval`），现已立即完成

### 变更

- `typewriterEffect` 的 `onUpdate` 只在进度变化时回调，不再每个 tick 都重复回调相同文本

## 5.3.2 - 2026-10-19

### 新增

- `requestDisplayAudio` 新增 `keepSharingWithoutAudio`（默认 `false`）：用户选了来源但没勾选分享音频时让屏幕共享继续
  （保留视频轨维持共享，不用于录制），直到调用方停止或用户在提示条上停止，便于如实展示「正在共享画面但没有声音」；分享了声音时行为不变，仍立即停掉视频轨

## 5.3.0 - 2026-10-15

### 修复

- **Safari 下 Canvas 压缩图片失效。** Safari 不支持通过 Canvas 编码 WebP，
  `toBlob` / `toDataURL` 传入 `image/webp` 会静默回退为 PNG，且 `quality` 被完全忽略，
  照片类图片的 PNG 结果几乎必然比原图更大，导致“越压越大”甚至永远压不到目标体积
  现在 `getCvsImg` 在不支持 WebP 编码的环境自动降级为 `image/jpeg`，
  `compressImg` / `cutImg` / `resizeImg` 全部受益

### 新增

- 新增 `compressImgToMaxSize`，把图片压缩到不超过指定字节数：
  先从 `quality` 逐级降到 `minQuality`，仍超限时按 `scaleStep` 缩小分辨率重试，
  直到 `minScale` 下限；图片只解码一次，同一分辨率下只绘制一次、逐级降质只重新编码；
  质量与分辨率都用尽仍超限时返回 `null`
- 新增 `supportsWebpEncode`，检测当前浏览器能否通过 Canvas 编码 WebP（结果缓存）

## 5.2.0 - 2026-09-26

### 破坏性改动

- **`Recorder.stop()` 可能被拒绝。** 此前 `stop()` 不会拒绝；现在原生 `MediaRecorder` 报错、
  `finalizeBlob` 失败或原生 `stop()` 同步抛错时，`stop()` 会拒绝并通知 `onError`
  `await recorder.stop()` 后紧跟 `destroy()` 的代码需要改成 `try { ... } finally { await recorder.destroy() }`，
  否则 `stop()` 被拒绝时执行不到 `destroy()`，麦克风会一直开着

### 新增

- 新增 `AudioLaneRecorder`，录制 AudioContext 里的固定目标节点，输入源可在录制中通过
  `setSource()` 随时替换或拔掉（拔掉时写入静音），换设备、中途补上另一路声音都不必重启录制；
  输出默认单声道，可通过 `channelCount` 改为双声道
- 新增 `MicrophoneInput`，持有麦克风流并在音轨 ended 后自动接回系统默认麦克风；接不回时等待
  `devicechange` 重试，通过 `onStreamChange` / `onEvent` 通知调用方，`acquire()` 失败不抛错
- 新增 `requestDisplayAudio` / `isDisplayAudioSupported`，通过屏幕共享只取声音（标签页 / 系统声音），
  拿到后立即停掉视频轨，默认不把焦点切到被共享的页面；取消、系统拒绝、不支持分别归类
- `AudioLaneRecorder` 支持 `setInput(id, source)` 多路输入，在目标节点处混成一路
- 新增 `queryMediaPermission` / `watchMediaPermission` / `hasMediaInputDevice` /
  `classifyMediaAccessError`，读取与订阅站点媒体权限，并把 getUserMedia 失败归为系统拒绝、
  站点已拒绝、刚被拒绝、关闭授权窗口、无设备、设备占用等类别
- 媒体 API 支持完整原生配置：对象在快捷字段生成的默认值上浅合并，函数接收默认值并返回完整配置；
  新增公共导出 `resolveMediaOptions`、`MediaOptions`、`NativeRecorderOptions`
- `Recorder` 新增 `audio`（完整音频约束）、`recorderOptions`、`timesliceMs` / `start(timesliceMs)`、
  `retainChunks`、`requestData()`、`result`，以及 `onDataAvailable` / `onStart` / `onPause` /
  `onResume` / `onStateChange` / `onStop` 事件；`source` 可借用已有 `MediaStream`（默认不停止其轨道），
  `environment` 可注入 getUserMedia、MediaRecorder 工厂、MIME 检测和时钟
- `AudioLaneRecorder` 新增 `recorderOptions`、`onError` / `onStateChange` / `onStop`、`getResult()`、
  `requestData()` 与 `retainChunks`（默认 false，保持只交付分片的内存占用）
- `ScreenRecorder` 的 `video` 支持完整约束，新增 `displayMediaOptions`、`recorderOptions`、
  `onResult` / `getResult()`
- `requestDisplayAudio` 新增 `displayMediaOptions`、`monitorTypeSurfaces`、
  `suppressLocalAudioPlayback` 与 `windowAudio`（默认 `'window'`）
- `Speaker` 新增 `utteranceOptions`、start/end/pause/resume/boundary/mark/error 事件回调、
  `onVoicesChanged`、`environment` 注入和幂等 `destroy()`；构造时立即读取已加载的声音列表
- `SpeakToTxt` 新增 `recognitionOptions`、`maxAlternatives`、`grammars`、错误/nomatch/音频/声音/
  语音生命周期回调、`environment` 注入、`abort()` 与幂等 `destroy()`
- 三种录制器新增可选 `finalizeBlob` 最终文件处理器与 `finalizeRecording()`，并交付不含暂停时间的
  有效时长 `durationMs`。库不内置 WebM 时长修复，也不引入第三方依赖；需要补写 Duration 时由应用
  自行安装修复库并注入，见 `docs/media-apis.md`
- `MicrophoneInput` 新增 `setConstraints()`，运行中按新约束重新获取（如手动选择设备），失败时保留原来的流；
  新增 `muted` 以及 `muted` / `unmuted` 事件，Safari 中麦克风被其他标签页占用时音轨只是被静音而不结束，
  调用方可据此提示用户
- 新增 `EchoCancellationMode` / `AudioTrackConstraints` / `MicrophoneConstraints` 类型，`echoCancellation`
  可直接写 `'all'` / `'remote-only'`；新增 `getEchoCancellationValues` / `isEchoCancellationModeSupported`
  从音轨或 `InputDeviceInfo` 的能力中检测支持的模式
- `classifyDisplayMediaError` 新增 `activation-required` 归类：不在用户操作中发起、页面在后台或没有焦点时
  返回该值，调用方可提示用户回到页面再点一次
- DOM 测试应用新增媒体总览、音频工作台、共享声音、麦克风与权限等页面

### 变更

- `Recorder.stop()` 现在等待最后分片与 `finalizeBlob` 完成后才返回
- `Recorder.updateConfig()` 新增的采集配置在录制中或最终输出尚未交付时不打断当前轮，在下一轮
  `start()` 生效
- `ScreenRecorder` 构造时复制配置对象，`updateConfig()` 不再修改调用方传入的对象；录制自然停止
  （如用户结束共享）同样释放采集资源

### 修复

- 修复 `Recorder.updateConfig()` 未把新的采集配置传给采集层的问题
- 修复 `Recorder` / `ScreenRecorder` 在初始化或采集尚未完成时销毁，迟到的流和结果仍被使用或发布的问题
- 修复 `AudioLaneRecorder` 停止时未停止内部输出音轨的问题
- 修复 `MicrophoneInput.acquire()` 并发调用时各自请求 getUserMedia、后返回的流把先返回的流停掉的问题，
  同时进行的调用现在合并为一次请求；请求期间调用 `release()` 时，晚到的流会被停掉而不再成为当前流

## 5.1.0 - 2026-09-02

### 破坏性改动

- **`createStreamDownloader` 删除 `swPath`，改用 `serviceWorker` 配置。** Service Worker
  现在默认启用并使用包内置脚本；需要自定义脚本时传入
  `serviceWorker: { scriptUrl: '/sw.js' }`，需要保持文件选择器与 Blob 回退路径时传入
  `serviceWorker: false`

### 新增

- 新增 `PcmCapture`，基于 AudioWorklet 实时输出 PCM 帧，支持麦克风、已有
  `MediaStream` 和 `AudioNode` 输入，以及 `s16le` / `f32le`、单/双声道、帧长和音量计配置
- `PcmCapture` 提供成对的 `prepare()` / `start()` / `stop()` / `destroy()` 生命周期，停止时会
  等待 Worklet 交出最后一个不足整帧的 buffer，并返回本轮帧数、字节数与音频时长
- 包内置 PCM AudioWorklet 和流式下载 Service Worker 构建产物；流式下载 Worker 另可通过
  `@jl-org/tool/stream-download-sw` 直接引用
- DOM 测试应用新增 PCM 采集页面，用于检查真实浏览器输入、音量和逐帧 PCM 数据

### 变更

- 重构 `createStreamDownloader`，按 Service Worker、File System Access API 和 Blob 回退拆分职责
- Service Worker 下载改为每个任务使用独立 `MessageChannel`，逐块确认写入以提供背压，并为
  Worker 激活、握手、分块写入和完成确认增加超时与资源清理
- Service Worker 下载不再依赖宿主页面当前的 `controller`，也不再强制申请根 scope；调用方可
  注入既有 `ServiceWorkerRegistration` 或覆盖注册选项

### 修复

- 修复流式下载过早暴露 downloader、没有等待浏览器开始读取、下游消费速度无法约束上游写入，
  以及 Worker 更新期间可能向旧 active 实例发送新协议消息的问题

## 5.0.1 - 2026-08-13

### 新增

- 新增 `isRecord`，用于判断普通记录对象，并排除数组、内建对象与自定义类实例
- `disableDebug` 新增调试暂停与窗口尺寸检测、检测回调、可配置空白页跳转及解锁存储策略
- 新增独立的 SolidJS DOM 测试项目，集中提供动画、媒体、调度与浏览器 API 的交互测试页面
- 新增终端覆盖率命令，并为核心工具、DOM 工具与浏览器 API 补充行为测试

### 变更

- 单元测试目录由 `test/test` 迁移到 `tests`，测试配置独立为 `vitest.config.ts`
- 工作区改为 pnpm workspace，DOM 测试项目由根目录的原始脚本迁移到 `apps/dom-test`
- 构建前执行独立类型检查，发布前统一运行类型检查、lint、单元测试与构建
- 强化深拷贝、深比较、深合并、事件总线、LRU 缓存、滚动触发器及常用工具的边界行为

### 修复

- 修复 `scheduleTask` 在取消、超时、任务异常与动态追加任务时的调度和清理问题
- 修复屏幕录制、摄像头、扬声器及录音相关 API 的资源释放和错误处理边界
- 修复 URL、颜色、主题、元素尺寸和运行环境判断的异常输入与兼容性问题

## 5.0.0 - 2026-07-20

### 破坏性改动

- **`connect()` 返回 `WS` 实例，不再返回原生 `WebSocket`。** `WS` 自身就是事件目标，
  且跨重连保持有效，因此不再需要单独持有一个 socket 对象。把返回值标注为 `WebSocket`、
  或传给期望 `WebSocket` 的 API 的代码将无法通过类型检查

  ```ts
  // 旧写法
  const socket = ws.connect()
  socket.addEventListener('message', onMessage)

  // 新写法：处理器跨重连始终有效，无需重新绑定
  ws.addEventListener('message', onMessage)
  ws.connect()
  ```

- **`onVisible` 不再接收 `socket` 参数。** 确实需要底层连接时改用 `socket` getter
- **连接不可用时 `send()` 由丢弃改为入队。** 这是一处静默的投递语义变化，既不抛错也不告警
  断线期间发送的消息会在重连后补发，对聊天类流量是改进，但对不可重放的业务指令
  （下单、撤单等）是风险。需要保持 4.x 的丢弃语义时设置 `queueMessages: false`

  ```ts
  new WS({ url, queueMessages: false })
  ```

- **删除 `StreamSingleXmlParser`，由 `StreamXmlParser` 取代。** 新解析器是旧的功能超集，
  唯一的行为差异在畸形标签名：`<user name>` 旧版产出键 `'user name'`，新版按 XML 语义
  解析为标签 `user` 加属性 `name`（属性默认忽略），即 `{ user: '张三' }`

  ```ts
  // 旧写法
  const parser = new StreamSingleXmlParser()

  // 新写法
  const parser = new StreamXmlParser()
  ```

- **`append()` 不再返回解析结果，返回值改为 `void`。** 结果由 `getResult()` 或 `end()` 取
  这处变化不抛错也没有类型以外的提示，旧写法只会静默拿到 `undefined`，
  升级时需要全局检索 `append(` 的返回值用法

  ```ts
  // 旧写法
  const result = parser.append(chunk)

  // 新写法：序列化是整棵树的深拷贝，改为按需付费而不是每个 chunk 强制付费
  parser.append(chunk)
  const result = parser.getResult()
  ```

### 新增

- **待发队列**，默认开启，容量 100、TTL 10 秒，可通过 `maxQueuedMessages` 和
  `queuedMessageTTL` 调整。过期条目在访问时惰性清理，不涉及定时器或轮询
  它只覆盖短暂断线窗口，不提供 ACK、持久化或 exactly-once 保证
- **有限指数退避重连**，由 `autoReconnect`、`maxReconnectAttempts`、`reconnectBaseDelay`
  和 `reconnectMaxDelay` 控制，并新增 `onReconnectAttempt` 与 `onReconnectExhausted`
  回调。网络恢复 `online` 和页面恢复可见会重置退避周期
- **close 事件的 `superseded` 标记。** 底层连接被内部替换时，合成的 close 事件带
  `superseded: true`，供调用方区分真实断开与内部换连接
- **`createWebSocket` 工厂选项**，用于在 Node、Electron 或测试中注入实现
- **`logger` 选项。** 默认不向控制台输出任何内容，需要诊断信息时传入 `logger: console`
- 对齐原生的成员：`readyState`、`url`、`protocol`、`extensions`、`bufferedAmount`、
  `binaryType`、`CONNECTING` / `OPEN` / `CLOSING` / `CLOSED` 常量，以及与
  `addEventListener` 并存的 `onopen` / `onclose` / `onerror` / `onmessage` 属性处理器
- `close(code?, reason?)` 支持参数并按原生规则校验；新增显式别名 `dispose()`
- **`StreamXmlParser`**，支持嵌套与数组的流式 XML 解析器，取代原先只能解析单层的实现
  分词器与语法层分离，只在 token 完整时才产出，残缺尾部留在缓冲区等待后续数据
- **`arrayTags` 与 `isArray` 数组声明。** 流式场景无法预知某个标签后续是否会重复出现，
  若等到第二次出现才升级为数组，结果形状会在流中途由字符串变成数组，破坏增量渲染的消费方
  声明后该标签从第一次出现即为数组，全程稳定。`isArray(tagName, tagStack)` 可按所处路径
  区分同名标签，与 `arrayTags` 是或的关系
- **`parseAttrs` 属性解析**，默认关闭。开启后属性以 `attrPrefix`（默认 `@`）为前缀，
  文本落在 `textKey`（默认 `#text`），命名跟随 `fast-xml-parser` 的事实标准
- **`maxDepth` 深度上限**，默认 100，超出的子树整体丢弃，防止畸形输入撑爆内存
- **`end()`**，结束流并返回最终结果，自动闭合所有未闭合标签，
  并把缓冲区残留的半截标签作为文本吐出而非静默丢弃
- **`logger` 选项，默认输出到 `console`。** 同类告警每个实例只提示一次，畸形输入不会刷屏
  传 `logger: null` 可完全静音
- 注释、CDATA、DOCTYPE 与处理指令的处理，以及中文标签名支持

### 变更

- **逻辑连接模型。** 一个 `WS` 实例代表一条逻辑连接，其生命周期横跨多个物理 socket
  被替换 socket 的迟到事件会被忽略，且 `close` → `open` 的顺序保证永不倒置
- `send()` 返回 `boolean`（原为 `void`），消息已发送或已入队时为 `true`。仅在
  `CONNECTING` 且关闭队列时抛 `InvalidStateError`，与原生一致；`CLOSING` / `CLOSED`
  静默丢弃
- 就绪状态常量取自平台 `WebSocket`，非浏览器环境回退到字面量
- `WS` 从 `src/net/WS.ts` 迁移到 `src/net/WS/` 并按职责拆分（`EnvironmentEvents`、
  `Heartbeat`、`MessageQueue`、`ReconnectCycle`、`EventHandlerTarget`）
  `@jl-org/tool` 的导入路径不变

### 修复

- 已被替换的 socket 上迟到的事件不再泄漏到当前逻辑连接
- 替换连接时，若旧 socket 仍在关闭中，待发的 `close` 事件不再被吞掉
- close 处理器内先 `connect()` 后 `close()` 不再无限递归，close 派发在单个同步栈内加了护栏
- XML 解析器遇到顶层游离的结束标签（如 `</foo>`）不再陷入死循环。AI 流式输出出现失配的
  结束标签是常态，此前会直接挂死线程
- chunk 边界切开结束标签时内容不再重复累加。`'<a>hi</'` 加 `'a>'` 此前产出 `'hihi'`，
  原因是文本并入后没有截断缓冲区，下次 `append` 重复消费同一段。LLM 流式 chunk
  通常只有 10~30 字符，正好落在这条路径上
- 属性值中未转义的 `>` 不再截断标签。XML 规范只要求转义 `<` 与 `&`，
  `<cond expr="a > b">yes</cond>` 属于合规输入，此前会被解析成残缺结果
- XML 解析器不再无条件向控制台输出调试日志，改由 `logger` 选项控制

### 说明

- 页面恢复可见触发的重连**刻意不受** `autoReconnect` 约束。隐藏时的挂起是 `WS` 主动发起的，
  恢复与之成对，否则挂起过一次的连接将永久无法恢复。需要完全禁止自动建连时，
  请同时设置 `stopOnHidden: false`
- **同一版本里 `WS` 与 `StreamXmlParser` 的 `logger` 默认值刻意相反。** `WS` 默认静音，
  它的日志是连接状态的诊断信息，缺了不影响数据正确性；`StreamXmlParser` 默认输出，
  它的每条告警都对应数据丢失或结构被改写（标签覆盖、超深度丢弃、游离结束标签），
  静默会让使用者拿到残缺结果而不自知
- `StreamXmlParser` 未声明为数组的标签重复出现时后者覆盖前者，这是有意的默认行为，
  但会告警并提示改用 `arrayTags`。含子节点的父节点其裸文本会被丢弃，混合内容只保留结构

## 4.0.2 - 2026-06-02

### 修复

- **计时工具在浏览器外不再崩溃。** `debounce`、`throttle` 和 `FakeProgress` 调用了 `window.setTimeout` / `window.setInterval`，在非浏览器运行时（Node.js、Electron 主进程、Web Workers）中抛出 `ReferenceError: window is not defined`。现在它们使用原生的 `setTimeout` / `setInterval` 全局对象——在浏览器、Node 和 Worker 中都可用——所以标准构建真正可移植了
- 计时器句柄类型从硬编码的 `number` 改为 `ReturnType<typeof setTimeout>`，在 DOM 和 Node 类型定义下都能正确解析

### 变更

- **`rafThrottle` 在非浏览器环境中优雅降级。** 当 `requestAnimationFrame` 不可用时，回退到约 16ms 的 `setTimeout` 而不是抛错。动画语义仍假设浏览器环境；回退只保证不会崩溃

### 说明

- 天然仅限浏览器的模块（`WS`、`autoUpdate`、`domTools/*`、`fileTool/*`、`webApi/*`、`ScrollTrigger`、`theme` 等）不变——它们合理地依赖 DOM / 浏览器 API。在 Node 中导入包仍然安全：没有顶层浏览器全局访问，只有 `typeof window` 防护

## 4.0.1 - 2026-05-29

### 修复

- **`getLocalStorage` 不再对非 JSON 值抛错。** `setLocalStorage` 按字面存储 `string` 值（不带 JSON 引号），但 `getLocalStorage` 对所有值运行 `JSON.parse` 并对纯字符串抛错。现在它在 `JSON.parse` 失败时回退到原始字符串，所以字符串能正确往返且格式不当 / 遗留值不再导致调用方崩溃：
  - `'-created_time'` — 原为 `SyntaxError: No number after minus sign`，现返回 `'-created_time'`
  - `''`（空字符串）— 原为 `SyntaxError: Unexpected end of JSON input`，现返回 `''`
- **`getLocalStorage` 对缺失的键明确返回 `null`**，而不是依赖 `JSON.parse(null)` 的副作用

### 说明

- 因为字符串按字面存储，JSON 样式的字符串（`'123'`、`'true'`、`'{"a":1}'`）在读取时仍会解析到对应的 JSON 类型。传入 `autoParseJSON = false` 到 `getLocalStorage` 来保持原始字符串
- 为 `setLocalStorage` / `getLocalStorage` 添加了回归测试套件（`tests/tools/localStorage.test.ts`）

## 4.0.0 - 2026-05-29

### `formatDate` 重写——通用 LDML 风格令牌

`formatDate` 现在使用单遍令牌解析器，使格式字符串完全通用（任何令牌、任意位置、任意次数），
而非固定的硬编码模式集合

#### 新增

- **可变宽度令牌** — 每个字段现在都有填充和非填充形式：
  `M`/`MM`、`d`/`dd`、`H`/`HH`、`m`/`mm`、`s`/`ss`、`S`/`SSS`
- **两位数年份** `yy`（例如 `2026` → `26`）
- **全局替换** — 令牌在每处出现都会被替换，不仅仅是第一处
  （`'yyyy yyyy'` → `'2026 2026'`）
- **单引号字面量转义**（Unicode LDML 风格）— 用单引号包裹的文本原样输出，`''` 产生单引号：
  - `"yyyy年MM月dd日 'at' HH:mm"` → `2026年03月05日 at 09:08`
  - `"'it''s' yyyy"` → `it's 2026`

#### 变更

- **`getLocaleDateInfo` 时间处理** — 从 `hour12: false` 改为 `hourCycle: 'h23'`，
  所以午夜在所有地域都可靠地表示为 `00`/`0`（不再是 `24`）
- **内部日期信息**现在携带原始数字；填充在令牌解析时发生

#### 修复

- **本地时区毫秒填充** — `ms`/`SSS` 现在一致地填充到 3 位
  （之前本地路径填充到 2 位：`5ms` → `05`，现在 → `005`），与自定义时区路径一致

#### ⚠️ 破坏性改动

1. **`DateInfo` 回调对象形状改变**，从填充字符串改为原始数字：
   - 前：`{ yyyy, MM, dd, HH, mm, ss, ms }`（字符串，零填充）
   - 后：`{ year, month, day, hour, minute, second, millisecond }`（数字）
   - 任何使用旧字段名的自定义格式化器必须更新：
     ```ts
     // 前
     formatDate((info) => `${info.yyyy}`)
     // 后
     formatDate((info) => `${info.year}`)
     ```

2. **单字母令牌现在有效**，所以格式字符串中的字面字母被解释为令牌，必须用单引号转义：
   - `formatDate('day')` → `5ay`（`d` = 日）
   - 使用 `formatDate("'day'")` → `day`

3. **全局替换** — 重复的令牌都会被替换
   （`'yyyy yyyy'`：原为 `'2026 yyyy'`，现为 `'2026 2026'`）

4. **本地时区毫秒宽度改变**从 2 位改为 3 位（见上文 _修复_）

5. **自定义时区午夜小时**现在是 `00`/`0` 而非某些地域可能的 `24`（见上文 _变更_）

#### 说明

- `yyyy`/`MM`/`dd`/`HH`/`mm`/`ss`（常见的填充形式）不变——大多数不含字面字母的格式字符串无需迁移
- 非标准令牌 `YYYY`（= `yyyy`）和 `ms`（= `SSS`）在运行时仍被接受以保持向后兼容，
  但 **不再被** `DateFormat` 类型建议，新代码中不推荐使用
