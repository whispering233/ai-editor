// @whispering233/ai-editor-shared 入口。硬约束：**禁止引入任何 Node.js 内置模块或服务端专用包**（客户端要打包）。
// 客户端打包安全：从根导入不包含任何 zod 运行时代码——`api.ts` 的运行时 schema 仅经 `@whispering233/ai-editor-shared/schemas` 子路径导出，供服务端使用。
export type * from "./types/index.js";
export * from "./constants/index.js";
export * from "./utils/index.js";
export * from "./authors/index.js";

export const SHARED_PKG_NAME = "@whispering233/ai-editor-shared";
