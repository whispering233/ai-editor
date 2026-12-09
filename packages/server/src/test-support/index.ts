// 服务端测试装配基座（唯一入口）
//
// 约定与边界见 `docs/design/build.md`「测试装配（test-support）」：
// - 只搬「与所测行为无关的装配不变量」；文件头契约注释、文档逐字键集表、端点点位清单、
//   用例内断言顺序留在用例文件里（DAMP，不是 DRY）。
// - 每个导出最多 2 个参数；变体传数据不传开关（出现 `{mode, force, skipX}` 即视为抽错）。
// - teardown 只有一条链（`lifecycle.ts` 的 LIFO 栈）：句柄先关、目录后删。

export { createTestApp } from "./app.js";
export { stubFakeDav } from "./cloud.js";
export type { FakeDav, FakeDavCall, FakeDavNode } from "./cloud.js";
export { createTestBook } from "./book.js";
export { HOST_HEADERS, JSON_HEADERS, readEnvelope, T0 } from "./http.js";
export type { TestEnvelope } from "./http.js";
export { apiRequest } from "./requests.js";
export { projectCycle } from "./project-cycle.js";
export type { TestProjectSeed } from "./book.js";
export { sandboxHome } from "./sandbox.js";
export { bootTestServer } from "./server.js";
export { openBareProject, writeTestProject } from "./book.js";
export { tempDirs } from "./temp.js";
