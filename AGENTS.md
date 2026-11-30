# AGENTS 开发规范（`@jl-org/tool`）

## 入口与产物结构

- **通用 / 浏览器入口**：`src/index.ts` → `dist/index.js`（ESM）与 `dist/index.cjs`（CJS）
- **Node 入口**：`node/index.ts` → `dist/node/index.js` / `dist/node/index.cjs`（导出子路径 `@jl-org/tool/node`）
- **独立运行时脚本**：`src/sw/streamDownload.js`、`src/worklet/pcmCapture.js`（`package.json` 的 `sideEffects` 仅声明 `./dist/sw/**` 与 `./dist/worklet/**`）
- **核心定位**：零运行时依赖、框架无关、对消费端 tree-shaking 友好

## Tree-shaking 与零顶层副作用规范

由于主入口打包为单文件 `dist/index.js`，只要消费端引入任意一个导出（如 `import { clamp } from '@jl-org/tool'`），消费端 bundler 就会加载整个 `dist/index.js` 并做语句级裁剪。**任何模块顶层的非纯执行代码都会阻止裁剪，并拖入其依赖的整块代码。**

编写或修改 `src/`、`node/` 代码时必须遵守以下规则：

1. **模块顶层只放声明与纯字面量**
   - 允许：`function`、`class`（不含静态字段赋值）、纯对象/数组字面量、原始值常量
   - 禁止：在入口执行全局 polyfill 或修改内置原型（如 `Array.prototype.*`、`Promise.*`）
2. **禁止在模块顶层调用构造函数或计算函数**
   - 避免顶层直接写 `new Set(...)`、`new Map(...)`、`new RegExp(...)`、`new URL(...)`、`Object.keys(...).sort(...)` 等
   - 改为**纯对象字面量查表**，或包进**惰性初始化函数**（首次调用时创建并缓存）：
     ```ts
     let cachedRegex: RegExp | undefined
     function getTokenRegex() {
       cachedRegex ??= new RegExp(...)
       return cachedRegex
     }
     ```
3. **禁止在类上使用 `static prop = ...` 静态字段赋值**
   - 项目 `tsconfig` 编译目标为 `ES2020`，`static prop = ...` 会被降级为顶层属性赋值 `MyClass.prop = ...`，导致 bundler 保留整个类
   - 改为模块级常量 + `static get prop()`（外部读取方式不变，且无顶层赋值语句）
4. **避免导出对象字面量内部的自引用闭环**
   - 如对象方法内部直接引用自身导出对象（`export const obj = { a() { return obj.b() }, b() {} }`），会触发 bundler 保守保留整张对象表
   - 将相互调用的逻辑抽为独立顶层函数，再挂入导出对象
5. **浏览器独立脚本 URL 必须惰性构造**
   - `new URL('./sw/...', import.meta.url)` 等资源地址统一通过 getter 函数返回（见 `src/browserAssetUrls.ts`），不要在顶层直接求值
